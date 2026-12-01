import { encodeFunctionData, serializeTransaction, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blockCertRegistryAbi } from '../src/chains/evm/blockCertRegistryAbi'
import { checkCertifyRawTx, MAX_CERTIFY_GAS } from '../src/chains/evm/rawTx'
import { parseChains } from '../src/chains/registry'
import type { ChainConfig } from '../src/chains/types'
import { app } from '../src/index'
import { isAllowedRpcOrigin, parseRpcRequest } from '../src/routes/rpc'
import { createTestD1 } from './helpers/d1'

const REGISTRY = '0x3c2193bcb75e56eeab984fcb61d205bda15986b6'
const TOKEN = 'k'.repeat(64)
const OWN = 'https://blockcert.test'
const EXTENSION = `chrome-extension://${'a'.repeat(32)}`
const chainEntry = {
  id: 'eip155:2118',
  namespace: 'eip155',
  chainId: 2118,
  name: 'Test chain',
  testnet: true,
  rpcSecret: 'RPC_URL_TEST',
  rpcAuthSecret: 'RPC_AUTH_TEST',
  rpcProxy: true,
  registryAddress: REGISTRY,
  explorerTxUrl: 'https://explorer.test/tx/{tx}',
  minConfirmations: 1,
  enabled: true,
  walletRpcUrl: `${OWN}/rpc/eip155:2118`,
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  legacyGasPrice: '0x0',
}
const chain = parseChains([chainEntry])[0] as ChainConfig
const certifyData = encodeFunctionData({ abi: blockCertRegistryAbi, functionName: 'certify', args: [`0x${'ab'.repeat(32)}`] })

const user = privateKeyToAccount(generatePrivateKey())
const stranger = privateKeyToAccount(generatePrivateKey())
type TxOverrides = { chainId?: number; to?: Hex; data?: Hex; value?: bigint; gas?: bigint }
const signCertify = (account = user, overrides: TxOverrides = {}) =>
  account.signTransaction({ type: 'legacy', chainId: 2118, to: REGISTRY, data: certifyData, gas: 200_000n, gasPrice: 0n, nonce: 0, value: 0n, ...overrides })

describe('checkCertifyRawTx', () => {
  it('accepts a signed certify() to the registry and recovers the sender', async () => {
    expect(await checkCertifyRawTx(chain, await signCertify())).toEqual({ ok: true, sender: user.address.toLowerCase(), documentHash: 'ab'.repeat(32) })
  })
  it.each<[string, TxOverrides]>([
    ['wrong_chain', { chainId: 1 }],
    ['not_certify', { to: `0x${'1'.repeat(40)}` }],
    ['not_certify', { data: '0xdeadbeef' }],
    ['value', { value: 1n }],
    ['gas', { gas: MAX_CERTIFY_GAS + 1n }],
  ])('refuses %s', async (reason, overrides) => {
    expect(await checkCertifyRawTx(chain, await signCertify(user, overrides))).toEqual({ ok: false, reason })
  })
  it('refuses a legacy tx without replay protection (no chainId)', async () => {
    const raw = await user.signTransaction({ type: 'legacy', to: REGISTRY, data: certifyData, gas: 200_000n, gasPrice: 0n, nonce: 0 })
    expect((await checkCertifyRawTx(chain, raw)).ok).toBe(false)
  })
  it.each([undefined, 42, 'nothex', '0x1234', `0x${'00'.repeat(3000)}`])('refuses malformed input %#', async (raw) => {
    expect(await checkCertifyRawTx(chain, raw)).toEqual({ ok: false, reason: 'malformed' })
  })
  it('refuses an unsigned tx', async () => {
    const unsigned = serializeTransaction({ type: 'legacy', chainId: 2118, to: REGISTRY, data: certifyData, gas: 200_000n, gasPrice: 0n, nonce: 0 })
    expect(await checkCertifyRawTx(chain, unsigned)).toEqual({ ok: false, reason: 'malformed' })
  })
})

describe('isAllowedRpcOrigin / parseRpcRequest', () => {
  it('allows wallets, own pages and native clients only', () => {
    expect(isAllowedRpcOrigin(undefined, OWN)).toBe(true)
    expect(isAllowedRpcOrigin(OWN, OWN)).toBe(true)
    expect(isAllowedRpcOrigin(EXTENSION, OWN)).toBe(true)
    expect(isAllowedRpcOrigin(`moz-extension://${'0'.repeat(8)}-${'0'.repeat(4)}-${'0'.repeat(4)}-${'0'.repeat(4)}-${'0'.repeat(12)}`, OWN)).toBe(true)
    expect(isAllowedRpcOrigin('https://evil.test', OWN)).toBe(false)
    expect(isAllowedRpcOrigin('null', OWN)).toBe(false)
  })
  it('checks the JSON-RPC shape', () => {
    expect(parseRpcRequest({ jsonrpc: '2.0', id: 1, method: 'eth_chainId' })).toEqual({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] })
    for (const bad of [null, [], { id: 1, method: 'x' }, { jsonrpc: '2.0', id: {}, method: 'x' }, { jsonrpc: '2.0', id: 1, method: 'x', params: {} }]) {
      expect(parseRpcRequest(bad)).toBeNull()
    }
  })
})

describe('POST /rpc/:chain', () => {
  let env: Record<string, unknown>
  let upstream: ReturnType<typeof vi.fn>
  let ipAllowed: boolean
  let txAllowed: boolean
  const ctx = { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext

  const rpc = (body: unknown, { origin = EXTENSION as string | undefined, path = '/rpc/eip155:2118', raw = undefined as string | undefined } = {}) =>
    app.fetch(
      new Request(`${OWN}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9', ...(origin ? { origin } : {}) },
        body: raw ?? JSON.stringify(body),
      }),
      env,
      ctx,
    )
  const call = (method: string, params: unknown[] = [], id: number | string = 1) => ({ jsonrpc: '2.0', id, method, params })

  beforeEach(async () => {
    ipAllowed = true
    txAllowed = true
    const db = createTestD1()
    const u = await db.prepare("INSERT INTO user (status, created_at, updated_at) VALUES ('active', 0, 0) RETURNING id").first<{ id: number }>()
    await db
      .prepare("INSERT INTO user_wallet (user_id, namespace, address, is_primary, verified_at, created_at, updated_at) VALUES (?, 'eip155', ?, 1, 0, 0, 0)")
      .bind(u!.id, user.address.toLowerCase())
      .run()
    env = {
      DB: db,
      CHAINS: [chainEntry],
      DEFAULT_LOCALE: 'en',
      RPC_URL_TEST: 'https://node.test',
      RPC_AUTH_TEST: TOKEN,
      RPC_RATE_LIMITER: { limit: async () => ({ success: ipAllowed }) },
      RPC_TX_RATE_LIMITER: { limit: async () => ({ success: txAllowed }) },
    }
    upstream = vi.fn(async (_url: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body))
      return Response.json({ jsonrpc: '2.0', id: request.id, result: request.method === 'eth_sendRawTransaction' ? `0x${'f'.repeat(64)}` : '0x846' })
    })
    vi.stubGlobal('fetch', upstream)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('forwards an allowed read with the bearer token, with CORS for the wallet', async () => {
    const response = await rpc(call('eth_chainId', [], 7))
    expect(response.status).toBe(200)
    expect(response.headers.get('access-control-allow-origin')).toBe(EXTENSION)
    expect(await response.json()).toEqual({ jsonrpc: '2.0', id: 7, result: '0x846' })
    const [url, init] = upstream.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://node.test')
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`)
  })

  it('answers the CORS preflight for wallets only', async () => {
    const preflight = (origin: string) => app.fetch(new Request(`${OWN}/rpc/eip155:2118`, { method: 'OPTIONS', headers: { origin } }), env, ctx)
    expect((await preflight(EXTENSION)).status).toBe(204)
    expect((await preflight('https://evil.test')).status).toBe(403)
  })

  it('refuses other websites and unknown or non-proxied chains', async () => {
    expect((await rpc(call('eth_chainId'), { origin: 'https://evil.test' })).status).toBe(403)
    expect((await rpc(call('eth_chainId'), { path: '/rpc/eip155:1' })).status).toBe(404)
    env.CHAINS = [{ ...chainEntry, rpcProxy: false }]
    expect((await rpc(call('eth_chainId'))).status).toBe(404)
    expect(upstream).not.toHaveBeenCalled()
  })

  it.each(['eth_getLogs', 'eth_sendTransaction', 'eth_accounts', 'debug_traceTransaction', 'admin_peers', 'txpool_content'])('refuses %s', async (method) => {
    const body = (await (await rpc(call(method))).json()) as { error: { code: number } }
    expect(body.error.code).toBe(-32601)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('relays a certify() tx signed by a linked wallet', async () => {
    const raw = await signCertify()
    const body = (await (await rpc(call('eth_sendRawTransaction', [raw]))).json()) as { result: string }
    expect(body.result).toBe(`0x${'f'.repeat(64)}`)
    expect(JSON.parse(String((upstream.mock.calls[0] as [string, RequestInit])[1].body)).params).toEqual([raw])
  })

  it('refuses txs from wallets not linked to BlockCert, other txs and too many txs', async () => {
    const errorOf = async (params: unknown[]) => ((await (await rpc(call('eth_sendRawTransaction', params))).json()) as { error: { code: number; message: string } }).error
    expect((await errorOf([await signCertify(stranger)])).message).toMatch(/Sign in to BlockCert/)
    expect((await errorOf([await signCertify(user, { to: `0x${'1'.repeat(40)}` })])).code).toBe(-32003)
    expect((await errorOf(['0x1234'])).code).toBe(-32602)
    txAllowed = false
    expect((await errorOf([await signCertify()])).code).toBe(-32005)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('handles small batches item by item', async () => {
    const response = await rpc([call('eth_chainId', [], 1), call('eth_getLogs', [], 2)])
    const body = (await response.json()) as { id: number; result?: string; error?: unknown }[]
    expect(body.map((item) => item.id)).toEqual([1, 2])
    expect(body[0]?.result).toBe('0x846')
    expect(body[1]?.error).toBeDefined()
    const tooMany = (await (await rpc(Array.from({ length: 11 }, (_, i) => call('eth_chainId', [], i)))).json()) as { error: { code: number } }
    expect(tooMany.error.code).toBe(-32600)
  })

  it('rate limits per IP, refuses large and invalid bodies', async () => {
    expect((await rpc(null, { raw: 'x'.repeat(17 * 1024) })).status).toBe(413)
    expect(((await (await rpc(null, { raw: '{not json' })).json()) as { error: { code: number } }).error.code).toBe(-32700)
    ipAllowed = false
    const limited = await rpc(call('eth_chainId'))
    expect(limited.status).toBe(429)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('hides node failures behind a generic error', async () => {
    upstream.mockImplementation(async () => new Response('bad gateway', { status: 502 }))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const body = (await (await rpc(call('eth_blockNumber'))).json()) as { error: { code: number; message: string } }
    spy.mockRestore()
    expect(body.error).toEqual({ code: -32603, message: 'The blockchain node is not reachable.' })
  })

  it('never calls the node without the declared token (fail secure)', async () => {
    delete env.RPC_AUTH_TEST
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const body = (await (await rpc(call('eth_chainId'))).json()) as { error: { code: number } }
    spy.mockRestore()
    expect(body.error.code).toBe(-32603)
    expect(upstream).not.toHaveBeenCalled()
  })
})
