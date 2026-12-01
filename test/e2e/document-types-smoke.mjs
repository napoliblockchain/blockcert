// End-to-end smoke test of document types (SIP-008) against a running `npm run dev`.
// Fresh random wallets on every run. No blockchain transaction is sent.
// Usage: node test/e2e/document-types-smoke.mjs [baseUrl] [origin]
import { randomBytes } from 'node:crypto'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

const base = process.argv[2] ?? 'http://127.0.0.1:30207'
const origin = process.argv[3] ?? 'https://blockcert.local'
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

const addType = (cookie, name) => call('/document-types', { method: 'POST', cookie, form: { name } })
const deleteType = (cookie, id) => call(`/document-types/${id}/delete`, { method: 'POST', cookie, form: {} })
const notice = (r) => new URL(r.res.headers.get('location') ?? '/', base).searchParams.get('notice')
const page = (cookie, lang = 'en') => call('/document-types', { cookie, accept: 'text/html', lang })
/** Id of the type with this name, from the delete form on the page (null if not deletable or missing). */
function typeId(html, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = html.match(new RegExp(`>${escaped}</span>[\\s\\S]*?action="/document-types/(\\d+)/delete"`))
  return match ? Number(match[1]) : null
}

const a = await login(alice)
const b = await login(bob)
check('logged in', a.startsWith('__Host-bc_session=') && b.startsWith('__Host-bc_session='))

// Access
check('anonymous page is refused', [302, 401].includes((await page(null)).res.status))
check('anonymous create is refused', [302, 401].includes((await addType(null, 'X')).res.status))
check('form without Origin is refused (CSRF)', (await fetch(`${base}/document-types`, { method: 'POST', headers: { cookie: a, 'content-type': 'application/x-www-form-urlencoded' }, body: 'name=X', redirect: 'manual' })).status === 403)

// Page and system type
const empty = await page(a)
check('page renders', empty.res.status === 200 && empty.text.includes('New document type'))
check('Generic is shown as a system type, without delete', empty.text.includes('>Generic</span>') && typeId(empty.text, 'Generic') === null)
check('Generic is translated in Italian', (await page(a, 'it')).text.includes('>Generico</span>'))

// Create
const name = `Invoice ${randomBytes(3).toString('hex')}`
check('create redirects with notice', notice(await addType(a, name)) === 'type_created')
const created = await page(a)
const id = typeId(created.text, name)
check('created type is listed with delete', id !== null)
check('notice is shown', (await call('/document-types?notice=type_created', { cookie: a, accept: 'text/html' })).text.includes('Document type added.'))
check('duplicate (case-insensitive) is refused', notice(await addType(a, name.toUpperCase())) === 'type_exists')
check('system name is refused', notice(await addType(a, 'generic')) === 'type_exists')
check('Italian system name is refused', notice(await addType(a, 'Generico')) === 'type_exists')
check('empty name gives 422', (await addType(a, '   ')).res.status === 422)
check('name over 120 characters gives 422', (await addType(a, 'x'.repeat(121))).res.status === 422)
check('control character gives 422', (await addType(a, 'bad\u0007name')).res.status === 422)
const markup = '<b>bold</b>'
await addType(a, markup)
const escapedPage = (await page(a)).text
check('name is escaped in the page', escapedPage.includes('&lt;b&gt;bold&lt;/b&gt;') && !escapedPage.includes(markup))

// Isolation
check('bob does not see alice\'s type', !(await page(b)).text.includes(name))
check('bob cannot delete alice\'s type (404)', (await deleteType(b, id)).res.status === 404)
check('nobody can delete Generic (404)', (await deleteType(a, 1)).res.status === 404)
check('unknown id gives 404', (await deleteType(a, 99999999)).res.status === 404)
check('invalid id gives 422', (await deleteType(a, 'abc')).res.status === 422)

// Use in certifications
const hash = randomBytes(32).toString('hex')
const cert = (cookie, documentTypeId) =>
  call('/certifications', { method: 'POST', cookie, json: { title: 'Typed document', documentTypeId, documentHash: hash, chainId: 'eip155:2118' } })
check('bob cannot certify with alice\'s type', (await cert(b, id)).res.status === 422)
const dashboard = await call('/certifications', { cookie: a, accept: 'text/html' })
check('new type is offered in the dashboard', dashboard.text.includes(`<option value="${id}">${name}</option>`))
const request = await cert(a, id)
check('alice certifies with her type', request.res.status === 200 || request.res.status === 201, String(request.res.status))
check('type in use cannot be deleted', notice(await deleteType(a, id)) === 'type_in_use')
const inUse = await page(a)
check('type in use shows the count, no delete', inUse.text.includes('Used by 1 document<') && typeId(inUse.text, name) === null)

// Delete an unused type
const spare = `Spare ${randomBytes(3).toString('hex')}`
await addType(a, spare)
const spareId = typeId((await page(a)).text, spare)
check('unused type is deleted', notice(await deleteType(a, spareId)) === 'type_deleted' && !(await page(a)).text.includes(spare))

console.log(failures === 0 ? '\nALL OK' : `\n${failures} FAILURE(S)`)
process.exit(failures === 0 ? 0 : 1)
