// End-to-end smoke test of the certification search (SIP-014) against a running `npm run dev`.
// Fresh random wallets; requests are created but no transaction is sent.
// Usage: node test/e2e/search-smoke.mjs [baseUrl] [origin]
import { randomBytes } from 'node:crypto'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

const base = process.argv[2] ?? 'http://127.0.0.1:30207'
const origin = process.argv[3] ?? 'https://blockcert.local'
const CHAIN_ID = 'eip155:2118'
const alice = privateKeyToAccount(generatePrivateKey())
const bob = privateKeyToAccount(generatePrivateKey())

let failures = 0
function check(name, condition, extra = '') {
  console.log(`${condition ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`)
  if (!condition) failures++
}

async function call(path, { method = 'GET', json, form, cookie, accept = 'application/json', lang = 'en' } = {}) {
  const headers = { origin, accept, 'accept-language': lang }
  let body
  if (json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(json) }
  if (form) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString() }
  if (cookie) headers.cookie = cookie
  const res = await fetch(base + path, { method, headers, body, redirect: 'manual' })
  const text = await res.text()
  let data = null
  try { data = JSON.parse(text) } catch {}
  return { res, data, text }
}

async function login(account) {
  const nonce = await call('/auth/nonce', { method: 'POST', json: { address: account.address, chainId: 2118 } })
  const message = nonce.data.message
  const verify = await call('/auth/verify', { method: 'POST', json: { message, signature: await account.signMessage({ message }) } })
  return (verify.res.headers.get('set-cookie') ?? '').split(';')[0]
}

const newHash = () => randomBytes(32).toString('hex')
const create = (cookie, title, documentTypeId = 1, documentHash = newHash()) =>
  call('/certifications', { method: 'POST', cookie, json: { title, documentTypeId, documentHash, chainId: CHAIN_ID } })
const search = (cookie, params = {}, lang = 'en') => call(`/certifications/search?${new URLSearchParams(params)}`, { cookie, accept: 'text/html', lang })
const rows = (html) => (html.match(/data-request="/g) ?? []).length
const found = (html) => html.match(/(\d+) certifications? found/)?.[1]

const a = await login(alice)
const b = await login(bob)
check('logged in', a.startsWith('__Host-bc_session=') && b.startsWith('__Host-bc_session='))
check('anonymous search is refused', [302, 401].includes((await search(null)).res.status))

// Alice: one own type, documents of two types
const typeName = `Score ${randomBytes(3).toString('hex')}`
await call('/document-types', { method: 'POST', cookie: a, form: { name: typeName } })
const typeId = Number((await call('/document-types', { cookie: a, accept: 'text/html' })).text.match(new RegExp(`>${typeName}</span>[\\s\\S]*?action="/document-types/(\\d+)/delete"`))?.[1])
check('type created', Number.isInteger(typeId))
const knownHash = newHash()
await create(a, 'Debussy Arabesque', typeId, knownHash)
await create(a, 'Satie Gymnopedie', typeId)
await create(a, 'Invoice 100% paid')
await create(b, 'Debussy Bob copy')

let r = await search(a)
check('page renders with all of alice\'s certifications', r.res.status === 200 && found(r.text) === '3' && rows(r.text) === 3, found(r.text))
check('search is in the menu', r.text.includes('href="/certifications/search"'))
check('row actions work on the page (script + messages)', r.text.includes('/js/certifications.js') && r.text.includes('data-msg-failed=') && r.text.includes('data-send-tx='))
check('own type in the filter', r.text.includes(`>${typeName}</option>`))

r = await search(a, { type: typeId })
check('filter by document type', found(r.text) === '2' && r.text.includes('Debussy Arabesque') && !r.text.includes('Invoice 100%'))
check('selected type is kept in the form', r.text.includes(`<option value="${typeId}" selected="">`) || r.text.includes(`<option value="${typeId}" selected>`))
r = await search(a, { q: 'debussy' })
check('title search ignores case, only own documents', found(r.text) === '1' && !r.text.includes('Bob copy'))
r = await search(a, { q: '%' })
check('% is taken literally', found(r.text) === '1' && r.text.includes('Invoice 100% paid'))
r = await search(a, { hash: `0x${knownHash.toUpperCase()}` })
check('search by fingerprint (0x, uppercase)', found(r.text) === '1' && r.text.includes('Debussy Arabesque'))
check('bob cannot find alice\'s document by hash', found((await search(b, { hash: knownHash })).text) === '0')
r = await search(a, { status: 'awaiting_user_tx', type: typeId, q: 'satie' })
check('combined filters', found(r.text) === '1' && r.text.includes('Satie'))
r = await search(a, { status: 'confirmed' })
check('no results message', found(r.text) === '0' && r.text.includes('No certifications match the filters.'))

// Date range (request date, UTC): the requests above were created today
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
check('today is included (from = to = today)', found((await search(a, { from: day(0), to: day(0) })).text) === '3')
check('range ending yesterday finds nothing', found((await search(a, { to: day(-1) })).text) === '0')
check('range starting tomorrow finds nothing', found((await search(a, { from: day(1) })).text) === '0')
r = await search(a, { from: day(-7), to: day(0), type: typeId })
check('date range combined with type, kept in the form', found(r.text) === '2' && r.text.includes(`value="${day(-7)}"`) && r.text.includes(`value="${day(0)}"`))
check('from after to is invalid', (await search(a, { from: day(0), to: day(-1) })).text.includes('Check the search filters'))
check('impossible date is invalid', (await search(a, { from: '2026-02-30' })).text.includes('Check the search filters'))

const markup = '<script>x</script>'
r = await search(a, { q: markup })
check('search text is escaped', !r.text.includes(markup) && r.text.includes('&lt;script&gt;x&lt;/script&gt;'))
r = await search(a, { status: 'deleted', q: 'echo-me' })
check('invalid filter: message, raw input not echoed', r.res.status === 200 && r.text.includes('Check the search filters') && !r.text.includes('echo-me'))
check('Italian labels', (await search(a, {}, 'it')).text.includes('Cerca certificazioni'))
check('dashboard still renders the rows', rows((await call('/certifications', { cookie: a, accept: 'text/html' })).text) === 3)

console.log(failures === 0 ? '\nALL OK' : `\n${failures} FAILURE(S)`)
process.exit(failures === 0 ? 0 : 1)
