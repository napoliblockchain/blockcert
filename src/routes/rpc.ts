import { Hono, type Context } from 'hono'
import { chainsFromEnv, findEnabledChain, rpcEndpointFor } from '../chains'
import { checkCertifyRawTx } from '../chains/evm/rawTx'
import type { ChainConfig } from '../chains/types'
import type { AppEnv } from '../env'

/**
 * Public JSON-RPC endpoint for the user's wallet (SIP-012), one per chain with rpcProxy: true:
 *   POST /rpc/<caip2 chain id>
 * The node stays closed: only the Worker reaches it (bearer token + IP allowlist in Caddy).
 * The chain has zero gas, so writes are restricted to certify() txs to the registry signed by a
 * wallet linked to an active BlockCert account; reads are an allowlist. Rate limited per IP and
 * per sending wallet. No cookies are used, so CORS needs no credentials.
 */

const READ_METHODS = new Set([
  'eth_chainId',
  'net_version',
  'net_listening',
  'web3_clientVersion',
  'eth_syncing',
  'eth_blockNumber',
  'eth_gasPrice',
  'eth_maxPriorityFeePerGas',
  'eth_feeHistory',
  'eth_getBlockByNumber',
  'eth_getBlockByHash',
  'eth_getBalance',
  'eth_getCode',
  'eth_getTransactionCount',
  'eth_getTransactionByHash',
  'eth_getTransactionReceipt',
  'eth_call',
  'eth_estimateGas',
])
const SEND_METHOD = 'eth_sendRawTransaction'
const MAX_BODY_BYTES = 16 * 1024
const MAX_BATCH = 10
const UPSTREAM_TIMEOUT_MS = 10_000

// JSON-RPC error codes (EIP-1474)
const INVALID_REQUEST = -32600
const METHOD_NOT_ALLOWED = -32601
const INVALID_PARAMS = -32602
const INTERNAL_ERROR = -32603
const TX_REJECTED = -32003
const LIMIT_EXCEEDED = -32005

type RpcId = string | number | null
type RpcRequest = { jsonrpc: '2.0'; id: RpcId; method: string; params: unknown[] }
type RpcResponse = { jsonrpc: '2.0'; id: RpcId; result?: unknown; error?: { code: number; message: string } }

const EXTENSION_ORIGIN = /^(chrome-extension:\/\/[a-p]{32}|moz-extension:\/\/[0-9a-f-]{36})$/

/** Wallet extensions, our own pages and native wallets (no Origin). Other websites: refused. */
export function isAllowedRpcOrigin(origin: string | undefined, ownOrigin: string): boolean {
  return origin === undefined || origin === ownOrigin || EXTENSION_ORIGIN.test(origin)
}

function corsHeaders(origin: string | undefined): Record<string, string> {
  return origin === undefined
    ? {}
    : {
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type',
        'access-control-max-age': '600',
        vary: 'Origin',
      }
}

function rpcError(id: RpcId, code: number, message: string): RpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

/** Shape check of one call; null = invalid request. */
export function parseRpcRequest(value: unknown): RpcRequest | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { jsonrpc, id, method, params } = value as Record<string, unknown>
  const validId = id === null || typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id))
  if (jsonrpc !== '2.0' || !validId || typeof method !== 'string' || method.length > 64) return null
  if (params !== undefined && !Array.isArray(params)) return null
  return { jsonrpc: '2.0', id: id as RpcId, method, params: (params as unknown[] | undefined) ?? [] }
}

async function isLinkedWallet(db: D1Database, address: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS found FROM user_wallet w JOIN user u ON u.id = w.user_id
        WHERE w.namespace = 'eip155' AND w.address = ? AND u.status = 'active'`,
    )
    .bind(address)
    .first()
  return row !== null
}

async function forward(c: Context<AppEnv>, chain: ChainConfig, request: RpcRequest): Promise<RpcResponse> {
  try {
    const endpoint = rpcEndpointFor(chain, c.env)
    const response = await fetch(endpoint.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...endpoint.headers },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    })
    const data = (await response.json()) as Partial<RpcResponse>
    if (!response.ok || typeof data !== 'object' || data === null || (!('result' in data) && !('error' in data))) {
      throw new Error(`upstream status ${response.status}`)
    }
    // Node errors are passed through (e.g. nonce too low): the wallet shows them.
    return 'error' in data && data.error
      ? rpcError(request.id, Number(data.error.code) || INTERNAL_ERROR, String(data.error.message ?? 'Node error'))
      : { jsonrpc: '2.0', id: request.id, result: data.result }
  } catch (error) {
    console.error('rpc proxy: upstream failure', chain.id, String(error))
    return rpcError(request.id, INTERNAL_ERROR, 'The blockchain node is not reachable.')
  }
}

async function handle(c: Context<AppEnv>, chain: ChainConfig, value: unknown): Promise<RpcResponse> {
  const request = parseRpcRequest(value)
  if (request === null) {
    return rpcError(null, INVALID_REQUEST, 'Invalid request')
  }
  if (READ_METHODS.has(request.method)) {
    return forward(c, chain, request)
  }
  if (request.method !== SEND_METHOD) {
    return rpcError(request.id, METHOD_NOT_ALLOWED, 'Method not allowed on this endpoint')
  }
  const check = await checkCertifyRawTx(chain, request.params[0])
  if (!check.ok) {
    return check.reason === 'malformed'
      ? rpcError(request.id, INVALID_PARAMS, 'Invalid transaction')
      : rpcError(request.id, TX_REJECTED, 'Only BlockCert certifications can be sent through this endpoint')
  }
  if (!(await isLinkedWallet(c.env.DB, check.sender))) {
    return rpcError(request.id, TX_REJECTED, 'Sign in to BlockCert with this wallet before certifying')
  }
  const { success } = await c.env.RPC_TX_RATE_LIMITER.limit({ key: `${chain.id}:${check.sender}` })
  if (!success) {
    return rpcError(request.id, LIMIT_EXCEEDED, 'Too many certifications from this wallet, try again in a minute')
  }
  return forward(c, chain, { ...request, params: [request.params[0]] })
}

export const rpcRoutes = new Hono<AppEnv>()
  .options('/:chain', (c) => {
    const origin = c.req.header('origin')
    if (!isAllowedRpcOrigin(origin, new URL(c.req.url).origin)) return c.body(null, 403)
    return c.body(null, 204, corsHeaders(origin))
  })

  .post('/:chain', async (c) => {
    const origin = c.req.header('origin')
    if (!isAllowedRpcOrigin(origin, new URL(c.req.url).origin)) {
      return c.body(null, 403)
    }
    const headers = corsHeaders(origin)
    const chain = findEnabledChain(c.req.param('chain'), chainsFromEnv(c.env))
    if (chain === null || chain.rpcProxy !== true || chain.namespace !== 'eip155') {
      return c.json(rpcError(null, INVALID_REQUEST, 'Unknown chain'), 404, headers)
    }
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown'
    if (!(await c.env.RPC_RATE_LIMITER.limit({ key: ip })).success) {
      return c.json(rpcError(null, LIMIT_EXCEEDED, 'Too many requests'), 429, { ...headers, 'retry-after': '60' })
    }

    const text = await c.req.text()
    if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
      return c.json(rpcError(null, INVALID_REQUEST, 'Request too large'), 413, headers)
    }
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      return c.json(rpcError(null, -32700, 'Parse error'), 200, headers)
    }
    if (Array.isArray(body)) {
      if (body.length === 0 || body.length > MAX_BATCH) {
        return c.json(rpcError(null, INVALID_REQUEST, 'Invalid batch'), 200, headers)
      }
      return c.json(await Promise.all(body.map((item) => handle(c, chain, item))), 200, headers)
    }
    return c.json(await handle(c, chain, body), 200, headers)
  })
