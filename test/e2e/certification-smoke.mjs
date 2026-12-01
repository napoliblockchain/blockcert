// End-to-end smoke test of the certification flow (SIP-005) and receipt monitor (SIP-006)
// against a running `npm run dev` (with --test-scheduled) and the napay dev Besu (`npm run chain:up`).
// The browser wallet is simulated with viem (same tx params MetaMask receives).
// Fresh random wallets on every run (zero balance is enough on the zero-gas chain).
// Usage: node test/e2e/certification-smoke.mjs [baseUrl] [origin]
import { randomBytes } from 'node:crypto'
import { createWalletClient, defineChain, http } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

const base = process.argv[2] ?? 'http://127.0.0.1:30207'
const origin = process.argv[3] ?? 'https://blockcert.local'
const CHAIN_ID = 'eip155:2118'
const alice = privateKeyToAccount(generatePrivateKey())
const bob = privateKeyToAccount(generatePrivateKey())
const besu = defineChain({ id: 2118, name: 'napay dev', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } } })

let failures = 0
function check(name, condition, extra = '') {
  console.log(`${condition ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`)
  if (!condition) failures++
}
const newHash = () => randomBytes(32).toString('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(path, { method = 'GET', json, form, cookie, accept = 'application/json' } = {}) {
  const headers = { origin, accept }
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

const create = (cookie, documentHash, extra = {}) =>
  call('/certifications', { method: 'POST', cookie, json: { title: 'Smoke test document', documentTypeId: 1, documentHash, chainId: CHAIN_ID, ...extra } })

/** Sends exactly what the dashboard passes to eth_sendTransaction. */
async function walletSend(account, tx) {
  const client = createWalletClient({ account, chain: besu, transport: http() })
  return client.sendTransaction({ to: tx.to, data: tx.data, value: 0n, type: 'legacy', gasPrice: BigInt(tx.gasPrice) })
}

/** A certify(bytes32) tx signed by `account`, to forge mismatching submissions. */
async function certifyTx(account, documentHash) {
  const client = createWalletClient({ account, chain: besu, transport: http() })
  const data = `0x24c74c78${documentHash}`
  const registry = (await call('/api/chains')).data.chains[0].registryAddress
  return client.sendTransaction({ to: registry, data, value: 0n, type: 'legacy', gasPrice: 0n })
}

async function waitStatus(cookie, id, wanted, { viaCron = false, timeoutMs = 40000 } = {}) {
  const until = Date.now() + timeoutMs
  let status
  while (Date.now() < until) {
    if (viaCron) {
      await fetch(`${base}/__scheduled?cron=*+*+*+*+*`)
      const page = await call('/certifications', { cookie, accept: 'text/html' })
      const row = page.text.match(new RegExp(`data-request="${id}"[\\s\\S]*?badge [^"]*">([^<]+)<`))
      status = row ? row[1] : undefined
      if (status === wanted) return status
    } else {
      status = (await call(`/certifications/${id}/check`, { method: 'POST', cookie, json: {} })).data?.status
      if (status === wanted) return status
    }
    await sleep(2500)
  }
  return status
}

const aliceCookie = await login(alice)
const bobCookie = await login(bob)
check('logged in', aliceCookie.startsWith('__Host-bc_session=') && bobCookie.startsWith('__Host-bc_session='))

// --- dashboard
let r = await call('/certifications', { cookie: aliceCookie, accept: 'text/html' })
check('dashboard renders with the chain enabled', r.res.status === 200 && r.text.includes('data-cert-form') && r.text.includes('eip155:2118'))

// --- create + dedupe + invalid input
const h1 = newHash()
r = await create(aliceCookie, h1)
const r1 = r.data?.requestId
check('request created', r.res.status === 200 && Number.isInteger(r1), JSON.stringify(r.data))
r = await create(aliceCookie, h1)
check('same document again reuses the waiting request', r.data?.requestId === r1 && r.data?.deduplicated === true)
check('disabled chain rejected (422)', (await create(aliceCookie, newHash(), { chainId: 'eip155:1' })).res.status === 422)
check('unknown document type rejected (422)', (await create(aliceCookie, newHash(), { documentTypeId: 9999 })).res.status === 422)
check('uppercase / malformed hash rejected (422)', (await create(aliceCookie, newHash().toUpperCase())).res.status === 422)
check('empty title rejected (422)', (await create(aliceCookie, newHash(), { title: '   ' })).res.status === 422)

// --- prepare tx
r = await call(`/certifications/${r1}/tx`, { method: 'POST', cookie: aliceCookie, json: {} })
const tx1 = r.data?.tx
check('tx prepared for the request wallet', tx1?.from === alice.address.toLowerCase() && tx1?.data === `0x24c74c78${h1}`, JSON.stringify(r.data?.tx))
check('zero-gas legacy tx', tx1?.gasPrice === '0x0' && tx1?.type === '0x0')
check('wallet chain params', r.data?.chain?.chainId === '0x846' && r.data?.chain?.rpcUrls?.[0] === 'http://127.0.0.1:8545')

// --- IDOR: Bob on Alice's request
for (const [path, json] of [[`/certifications/${r1}/tx`, {}], [`/certifications/${r1}/submit`, { txHash: `0x${'1'.repeat(64)}` }], [`/certifications/${r1}/check`, {}]]) {
  check(`Bob cannot use ${path.split('/').pop()} on Alice's request (404)`, (await call(path, { method: 'POST', cookie: bobCookie, json })).res.status === 404)
}
check("Bob cannot delete Alice's request (404)", (await call(`/certifications/${r1}/delete`, { method: 'POST', cookie: bobCookie, form: {} })).res.status === 404)
r = await call('/certifications', { cookie: bobCookie, accept: 'text/html' })
check("Bob's dashboard does not show Alice's document", !r.text.includes(h1.slice(0, 10)))

// --- send + submit + on-demand confirmation
const t1 = await walletSend(alice, tx1)
r = await call(`/certifications/${r1}/submit`, { method: 'POST', cookie: aliceCookie, json: { txHash: t1 } })
check('tx hash saved', r.res.status === 200)
check('same tx hash again is idempotent', (await call(`/certifications/${r1}/submit`, { method: 'POST', cookie: aliceCookie, json: { txHash: t1 } })).res.status === 200)
check('another tx hash on the same request rejected (409)', (await call(`/certifications/${r1}/submit`, { method: 'POST', cookie: aliceCookie, json: { txHash: `0x${'2'.repeat(64)}` } })).res.status === 409)
check('tx cannot be prepared twice (409)', (await call(`/certifications/${r1}/tx`, { method: 'POST', cookie: aliceCookie, json: {} })).res.status === 409)
check('confirmed via on-demand check', (await waitStatus(aliceCookie, r1, 'confirmed')) === 'confirmed')
r = await call(`/certifications/${r1}/delete`, { method: 'POST', cookie: aliceCookie, form: {} })
check('certified request cannot be deleted', r.res.headers.get('location')?.endsWith('notice=request_confirmed'))

// --- PDF attestation data (SIP-013)
const attestation = (id, cookie, lang = 'it') =>
  fetch(`${base}/certifications/${id}/attestation`, { headers: { accept: 'application/json', 'accept-language': lang, ...(cookie ? { cookie } : {}) }, redirect: 'manual' })
let a = await attestation(r1, aliceCookie)
let aj = await a.json().catch(() => ({}))
check('attestation data for a confirmed request', a.status === 200 && aj.data?.documentHash === h1 && Number(aj.data?.certificationId) >= 1 && aj.data?.certifiedAt > 0, JSON.stringify(aj.data ?? aj))
check('attestation labels follow the interface language', aj.labels?.title === 'Attestato di certificazione su blockchain' && aj.labels?.fileName === 'blockcert-attestato')
check('attestation verify link points to the tx', aj.data?.verifyUrl?.endsWith(`/verify?chain=eip155%3A2118&tx=${t1}`))
a = await attestation(r1, aliceCookie, 'en')
aj = await a.json().catch(() => ({}))
check('attestation labels in English', aj.labels?.title === 'Blockchain certification attestation')
check("another user cannot get the attestation (404)", (await attestation(r1, bobCookie)).status === 404)
check('anonymous cannot get the attestation (401)', (await attestation(r1, null)).status === 401)
const rAwaiting = (await create(aliceCookie, newHash())).data.requestId
check('no attestation before confirmation (409)', (await attestation(rAwaiting, aliceCookie)).status === 409)
r = await call('/certifications', { cookie: aliceCookie, accept: 'text/html' })
check('dashboard shows the PDF button for confirmed requests', r.text.includes(`data-attestation="${r1}"`))
await call(`/certifications/${rAwaiting}/delete`, { method: 'POST', cookie: aliceCookie, form: {} })

// --- tx reuse on another request
const r2 = (await create(aliceCookie, newHash())).data.requestId
check('tx already linked to another request rejected (409)', (await call(`/certifications/${r2}/submit`, { method: 'POST', cookie: aliceCookie, json: { txHash: t1 } })).res.status === 409)

// --- mismatches detected by the monitor
const tWrongDoc = await certifyTx(alice, newHash()) // Alice certifies a different document
await call(`/certifications/${r2}/submit`, { method: 'POST', cookie: aliceCookie, json: { txHash: tWrongDoc } })
check('different document -> failed', (await waitStatus(aliceCookie, r2, 'failed')) === 'failed')
r = await call('/certifications', { cookie: aliceCookie, accept: 'text/html' })
check('failure reason shown', r.text.includes('The transaction certifies a different document.'))

const h3 = newHash()
const r3 = (await create(aliceCookie, h3)).data.requestId
const tBob = await certifyTx(bob, h3) // right document, wrong wallet
await call(`/certifications/${r3}/submit`, { method: 'POST', cookie: aliceCookie, json: { txHash: tBob } })
check('tx from another wallet -> failed', (await waitStatus(aliceCookie, r3, 'failed')) === 'failed')
r = await call('/certifications', { cookie: aliceCookie, accept: 'text/html' })
check('wrong sender reason shown', r.text.includes('The transaction was not sent by the wallet of this request.'))

// --- already certified: no new request (the registry accepts one certification per document and wallet)
const before = (await call('/certifications', { cookie: aliceCookie, accept: 'text/html' })).text.match(/data-request="/g).length
r = await create(aliceCookie, h1)
check('already certified document -> no new request (409)', r.res.status === 409 && r.data?.existingRequestId === r1, JSON.stringify(r.data))
check('409 explains it is already certified', /already certified/.test(r.data?.error ?? ''))
const after = (await call('/certifications', { cookie: aliceCookie, accept: 'text/html' })).text.match(/data-request="/g).length
check('no orphan request in the list', after === before, `${before} -> ${after}`)

// --- delete a waiting request
const r4 = (await create(aliceCookie, newHash())).data.requestId
r = await call(`/certifications/${r4}/delete`, { method: 'POST', cookie: aliceCookie, form: {} })
check('waiting request deleted', r.res.headers.get('location')?.endsWith('notice=request_deleted'))
check('deleted request is gone (404)', (await call(`/certifications/${r4}/check`, { method: 'POST', cookie: aliceCookie, json: {} })).res.status === 404)

// --- recovery: tx sent by the wallet but its hash never saved (the reported bug)
const hLost = newHash()
const lost1 = (await create(aliceCookie, hLost)).data.requestId
const prepLost = (await call(`/certifications/${lost1}/tx`, { method: 'POST', cookie: aliceCookie, json: {} })).data
const tLost = await walletSend(alice, prepLost.tx) // submit never happens
await sleep(4000)
await call(`/certifications/${lost1}/delete`, { method: 'POST', cookie: aliceCookie, form: {} })
const lost2 = (await create(aliceCookie, hLost)).data.requestId
r = await call(`/certifications/${lost2}/tx`, { method: 'POST', cookie: aliceCookie, json: {} })
check('recreated request links the existing certification', r.data?.recovered === true, JSON.stringify(r.data))
check('recovered request confirmed', (await waitStatus(aliceCookie, lost2, 'confirmed')) === 'confirmed')
r = await call('/certifications', { cookie: aliceCookie, accept: 'text/html' })
check('recovered request shows the original tx', r.text.includes(tLost.slice(0, 10)))
r = await create(aliceCookie, hLost)
check('recovered document cannot get another request (409)', r.res.status === 409 && r.data?.existingRequestId === lost2)

// --- recovery by the monitor: duplicate certify reverts, the original tx is linked
const hDup = newHash()
const dup = (await create(aliceCookie, hDup)).data.requestId
const prepDup = (await call(`/certifications/${dup}/tx`, { method: 'POST', cookie: aliceCookie, json: {} })).data
const tOriginal = await walletSend(alice, prepDup.tx) // hash not saved
await sleep(4000)
const client = createWalletClient({ account: alice, chain: besu, transport: http() })
const tDuplicate = await client.sendTransaction({ to: prepDup.tx.to, data: prepDup.tx.data, value: 0n, type: 'legacy', gasPrice: 0n, gas: 200000n })
await call(`/certifications/${dup}/submit`, { method: 'POST', cookie: aliceCookie, json: { txHash: tDuplicate } })
check('reverted duplicate -> confirmed with the original tx', (await waitStatus(aliceCookie, dup, 'confirmed')) === 'confirmed')
r = await call('/certifications', { cookie: aliceCookie, accept: 'text/html' })
check('request now points to the original tx', r.text.includes(tOriginal.slice(0, 10)) && !r.text.includes(tDuplicate.slice(0, 10)))

// --- no second tx while one is waiting for confirmation
const hPending = newHash()
const p1 = (await create(aliceCookie, hPending)).data.requestId
const prepP1 = (await call(`/certifications/${p1}/tx`, { method: 'POST', cookie: aliceCookie, json: {} })).data
await call(`/certifications/${p1}/submit`, { method: 'POST', cookie: aliceCookie, json: { txHash: await walletSend(alice, prepP1.tx) } })
r = await create(aliceCookie, hPending)
check('no new request while the first tx is pending (409)', r.res.status === 409 && r.data?.existingRequestId === p1, JSON.stringify(r.data))

// --- confirmation by the cron only (no on-demand check)
const h5 = newHash()
const r5 = (await create(aliceCookie, h5)).data.requestId
const prep5 = (await call(`/certifications/${r5}/tx`, { method: 'POST', cookie: aliceCookie, json: {} })).data
await call(`/certifications/${r5}/submit`, { method: 'POST', cookie: aliceCookie, json: { txHash: await walletSend(alice, prep5.tx) } })
check('confirmed by the cron (scheduled handler)', (await waitStatus(aliceCookie, r5, 'Certified', { viaCron: true })) === 'Certified')

console.log(failures === 0 ? '\nALL OK' : `\n${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
