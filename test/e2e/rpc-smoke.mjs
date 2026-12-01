// End-to-end smoke test of the wallet RPC proxy (SIP-012) against a running `npm run dev`
// and the napay dev Besu (`npm run chain:up`): a real certify() goes through /rpc/<chain>.
// Usage: node test/e2e/rpc-smoke.mjs [baseUrl] [origin]
import { randomBytes } from 'node:crypto'
import { createWalletClient, defineChain, http } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

const base = process.argv[2] ?? 'http://127.0.0.1:30207'
const origin = process.argv[3] ?? 'https://blockcert.local'
const CHAIN_ID = 'eip155:2118'
const proxyUrl = `${base}/rpc/${CHAIN_ID}`
const EXTENSION = `chrome-extension://${'a'.repeat(32)}`
const alice = privateKeyToAccount(generatePrivateKey())
const stranger = privateKeyToAccount(generatePrivateKey())

let failures = 0
function check(name, condition, extra = '') {
  console.log(`${condition ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`)
  if (!condition) failures++
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function call(path, { method = 'GET', json, cookie } = {}) {
  const headers = { origin, accept: 'application/json' }
  let body
  if (json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(json) }
  if (cookie) headers.cookie = cookie
  const res = await fetch(base + path, { method, headers, body, redirect: 'manual' })
  return { res, data: await res.json().catch(() => null) }
}
async function login(account) {
  const nonce = await call('/auth/nonce', { method: 'POST', json: { address: account.address, chainId: 2118 } })
  const message = nonce.data.message
  const verify = await call('/auth/verify', { method: 'POST', json: { message, signature: await account.signMessage({ message }) } })
  return (verify.res.headers.get('set-cookie') ?? '').split(';')[0]
}
/** Raw JSON-RPC call to the proxy, as a wallet extension does. */
async function rpc(method, params = [], extraHeaders = { origin: EXTENSION }) {
  const res = await fetch(proxyUrl, { method: 'POST', headers: { 'content-type': 'application/json', ...extraHeaders }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  return { res, data: await res.json().catch(() => null) }
}

// Reads
let r = await rpc('eth_chainId')
check('eth_chainId through the proxy', r.data?.result === '0x846', JSON.stringify(r.data))
check('CORS for the wallet extension', r.res.headers.get('access-control-allow-origin') === EXTENSION)
r = await rpc('eth_blockNumber')
check('eth_blockNumber', /^0x[0-9a-f]+$/.test(r.data?.result ?? ''))
check('eth_getLogs refused', (await rpc('eth_getLogs', [{}])).data?.error?.code === -32601)
check('admin_peers refused', (await rpc('admin_peers')).data?.error?.code === -32601)
check('other website refused (403)', (await rpc('eth_chainId', [], { origin: 'https://evil.test' })).res.status === 403)
check('native client without Origin allowed', (await rpc('eth_chainId', [], {})).data?.result === '0x846')

// A real certification through the proxy
const cookie = await login(alice)
const documentHash = randomBytes(32).toString('hex')
const requestId = (await call('/certifications', { method: 'POST', cookie, json: { title: 'RPC proxy smoke', documentTypeId: 1, documentHash, chainId: CHAIN_ID } })).data?.requestId
const prepared = (await call(`/certifications/${requestId}/tx`, { method: 'POST', cookie, json: {} })).data
const viaProxy = defineChain({ id: 2118, name: 'proxy', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [proxyUrl] } } })
const wallet = createWalletClient({ account: alice, chain: viaProxy, transport: http(proxyUrl) })
let txHash = null
try {
  txHash = await wallet.sendTransaction({ to: prepared.tx.to, data: prepared.tx.data, value: 0n, type: 'legacy', gasPrice: 0n })
} catch (error) {
  console.log(String(error).slice(0, 300))
}
check('certify() signed by a linked wallet relayed by the proxy', /^0x[0-9a-f]{64}$/.test(txHash ?? ''))
if (txHash) {
  await call(`/certifications/${requestId}/submit`, { method: 'POST', cookie, json: { txHash } })
  let status
  for (let i = 0; i < 16 && status !== 'confirmed'; i++) {
    await sleep(2500)
    status = (await call(`/certifications/${requestId}/check`, { method: 'POST', cookie, json: {} })).data?.status
  }
  check('certification confirmed', status === 'confirmed', status)
}

// Writes refused
const strangerWallet = createWalletClient({ account: stranger, chain: viaProxy, transport: http(proxyUrl) })
const strangerRaw = await strangerWallet.signTransaction({ to: prepared.tx.to, data: prepared.tx.data, value: 0n, type: 'legacy', gasPrice: 0n, gas: 200000n, nonce: 0 })
r = await rpc('eth_sendRawTransaction', [strangerRaw])
check('wallet not linked to BlockCert refused', r.data?.error?.code === -32003, JSON.stringify(r.data?.error))
const otherTx = await wallet.signTransaction({ to: alice.address, value: 0n, type: 'legacy', gasPrice: 0n, gas: 21000n, nonce: 5 })
r = await rpc('eth_sendRawTransaction', [otherTx])
check('transfer (not a certification) refused', r.data?.error?.code === -32003, JSON.stringify(r.data?.error))

console.log(failures === 0 ? '\nALL OK' : `\n${failures} FAILURE(S)`)
process.exit(failures === 0 ? 0 : 1)
