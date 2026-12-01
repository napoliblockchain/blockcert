// End-to-end smoke test of the public verification (SIP-007) against `npm run dev` and the
// napay dev Besu (`npm run chain:up`). Fresh random wallets on every run (zero-gas chain).
// Each verification uses a random client IP (cf-connecting-ip; wrangler dev passes it through,
// Cloudflare overwrites it in production) so the per-client cooldown does not interfere.
// Usage: node test/e2e/verify-smoke.mjs [baseUrl] [origin]
import { randomBytes } from 'node:crypto'
import { createWalletClient, defineChain, http } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

const base = process.argv[2] ?? 'http://127.0.0.1:30207'
const origin = process.argv[3] ?? 'https://blockcert.local'
const CHAIN_ID = 'eip155:2118'
const alice = privateKeyToAccount(generatePrivateKey())
const besu = defineChain({ id: 2118, name: 'napay dev', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } } })
const wallet = createWalletClient({ account: alice, chain: besu, transport: http() })

let failures = 0
function check(name, condition, extra = '') {
  console.log(`${condition ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`)
  if (!condition) failures++
}
const newHash = () => randomBytes(32).toString('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const randomIp = () => `198.18.${randomBytes(1)[0]}.${randomBytes(1)[0]}`

async function call(path, { method = 'GET', json, cookie, accept = 'application/json', ip } = {}) {
  const headers = { origin, accept }
  if (ip) headers['cf-connecting-ip'] = ip
  let body
  if (json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(json) }
  if (cookie) headers.cookie = cookie
  const res = await fetch(base + path, { method, headers, body, redirect: 'manual' })
  const text = await res.text()
  let data = null
  try { data = JSON.parse(text) } catch {}
  return { res, data, text }
}
const verify = (documentHash, txHash, chainId = CHAIN_ID, ip = randomIp()) =>
  call('/verify', { method: 'POST', json: { documentHash, chainId, txHash }, ip })

// --- setup: a real certification through the app
const nonce = await call('/auth/nonce', { method: 'POST', json: { address: alice.address, chainId: 2118 } })
const login = await call('/auth/verify', { method: 'POST', json: { message: nonce.data.message, signature: await alice.signMessage({ message: nonce.data.message }) } })
const cookie = (login.res.headers.get('set-cookie') ?? '').split(';')[0]
const hash = newHash()
const title = `Private title ${newHash().slice(0, 8)}`
const requestId = (await call('/certifications', { method: 'POST', cookie, json: { title, documentTypeId: 1, documentHash: hash, chainId: CHAIN_ID } })).data.requestId
const { tx } = (await call(`/certifications/${requestId}/tx`, { method: 'POST', cookie, json: {} })).data
const txHash = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: 0n, type: 'legacy', gasPrice: 0n })
await call(`/certifications/${requestId}/submit`, { method: 'POST', cookie, json: { txHash } })
let status
for (let i = 0; i < 20 && status !== 'confirmed'; i++) {
  await sleep(2000)
  status = (await call(`/certifications/${requestId}/check`, { method: 'POST', cookie, json: {} })).data?.status
}
check('setup: certification confirmed', status === 'confirmed')

// other txs to verify against
const notCertifyTx = await wallet.sendTransaction({ to: alice.address, value: 0n, type: 'legacy', gasPrice: 0n })
const revertedTx = await wallet.sendTransaction({ to: tx.to, data: `0x24c74c78${'0'.repeat(64)}`, value: 0n, type: 'legacy', gasPrice: 0n, gas: 100000n })
await sleep(5000)

// --- anonymous verification (no cookie)
let r = await verify(hash, txHash)
check('authentic document verified', r.data?.verdict === 'verified', JSON.stringify(r.data))
check('certifier is the signing wallet', r.data?.details?.certifier === alice.address.toLowerCase())
check('certification date and number present', r.data?.details?.certifiedAt > 0 && Number(r.data?.details?.certificationId) >= 1)
check('no database data in the response', !r.text.includes(title) && !r.text.includes('Smoke') && !('title' in (r.data?.details ?? {})))
check('first answer not from cache', r.data?.cached === false)
r = await verify(hash, txHash)
check('second answer from cache', r.data?.verdict === 'verified' && r.data?.cached === true)

r = await verify(newHash(), txHash)
check('different file -> different_document', r.data?.verdict === 'different_document' && r.data?.details?.certifiedHash === hash)
check('not a certify tx -> not_a_certification', (await verify(hash, notCertifyTx)).data?.verdict === 'not_a_certification')
check('reverted tx (zero hash) -> reverted', (await verify(hash, revertedTx)).data?.verdict === 'reverted')
const duplicateTx = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: 0n, type: 'legacy', gasPrice: 0n, gas: 200000n })
await sleep(4000)
r = await verify(hash, duplicateTx)
check('failed duplicate -> certified_in_other_tx with the original tx', r.data?.verdict === 'certified_in_other_tx' && r.data?.details?.originalTxHash === txHash.toLowerCase(), JSON.stringify(r.data?.details))
check('unknown tx -> tx_not_found', (await verify(hash, `0x${newHash()}`)).data?.verdict === 'tx_not_found')
check('disabled chain -> 422', (await verify(hash, txHash, 'eip155:1')).res.status === 422)
check('malformed hash -> 422', (await verify('xyz', txHash)).res.status === 422)

// --- page and shareable link
r = await call(`/verify?chain=${CHAIN_ID}&tx=${txHash}`, { accept: 'text/html' })
check('shareable link prefills the tx', r.res.status === 200 && r.text.includes(`value="${txHash}"`))
r = await call(`/verify?chain=${CHAIN_ID}&tx=${encodeURIComponent('"><script>alert(1)</script>')}`, { accept: 'text/html' })
check('invalid tx in link is not reflected', r.res.status === 200 && !r.text.includes('<script>alert(1)'))
r = await call('/certifications', { cookie, accept: 'text/html' })
check('dashboard shows the verification link', r.text.includes(`/verify?chain=eip155%3A2118&amp;tx=${txHash}`) || r.text.includes(`/verify?chain=eip155%3A2118&tx=${txHash}`))

// --- per-client cooldown (60 s)
const ipA = randomIp()
r = await verify(hash, txHash, CHAIN_ID, ipA)
check('a verification returns the cooldown', r.res.status === 200 && r.data?.cooldown === 60)
r = await verify(hash, txHash, CHAIN_ID, ipA)
check('same client again -> 429 with seconds to wait', r.res.status === 429 && r.data?.retryAfter > 0 && r.data?.retryAfter <= 60, JSON.stringify(r.data))
check('Retry-After header set', Number(r.res.headers.get('retry-after')) === r.data?.retryAfter)
check('cooldown message is clear', /Please wait \d+ seconds/.test(r.data?.error ?? ''))
check('another client is not blocked', (await verify(hash, txHash)).res.status === 200)
const ipB = randomIp()
check('invalid input -> 422 without starting the cooldown', (await verify('xyz', txHash, CHAIN_ID, ipB)).res.status === 422)
check('unknown chain -> 422 without starting the cooldown', (await verify(hash, txHash, 'eip155:1', ipB)).res.status === 422)
check('after invalid attempts the client can still verify', (await verify(hash, txHash, CHAIN_ID, ipB)).res.status === 200)
const ipC = randomIp()
const parallel = await Promise.all(Array.from({ length: 5 }, () => verify(hash, txHash, CHAIN_ID, ipC)))
check('parallel clicks: exactly one verification passes', parallel.filter((p) => p.res.status === 200).length === 1, parallel.map((p) => p.res.status).join(','))

// --- per-IP rate limit (backstop, applied before the cooldown)
const ipD = randomIp()
const statuses = []
for (let i = 0; i < 40; i++) statuses.push((await verify(hash, txHash, CHAIN_ID, ipD)).res.status)
r = await verify(hash, txHash, CHAIN_ID, ipD)
check('rate limit still answers 429 with its own message', r.res.status === 429 && /Too many verifications/.test(r.data?.error ?? ''), r.data?.error)

console.log(failures === 0 ? '\nALL OK' : `\n${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
