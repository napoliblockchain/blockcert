import { z } from 'zod'
import type { ChainConfig, RpcEndpoint } from './types'

/**
 * Allowlist of chains, read from the CHAINS variable in wrangler.jsonc
 * (public data: addresses, explorer URLs). RPC URLs are secrets named by rpcSecret.
 * Each environment (local dev, production) has its own list, so the same chainId
 * can point to different registry deployments.
 *
 * To add an EVM chain: deploy contracts/src/BlockCertRegistry.sol on it, add an entry
 * to CHAINS with the deployed address, set the RPC secret, set enabled: true.
 */

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

/** https, or plain http on loopback only (local development node). */
function isAllowedRpcUrl(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))
}

const chainSchema = z
  .object({
    id: z.string().regex(/^eip155:[1-9][0-9]{0,15}$/),
    namespace: z.literal('eip155'),
    chainId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    name: z.string().min(1).max(80),
    testnet: z.boolean(),
    rpcSecret: z.string().regex(/^RPC_URL_[A-Z0-9_]{1,40}$/),
    rpcAuthSecret: z.string().regex(/^RPC_AUTH_[A-Z0-9_]{1,40}$/).optional(),
    rpcProxy: z.boolean().optional(),
    registryAddress: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
    explorerTxUrl: z.string().regex(/^https:\/\/[^\s]+\{tx\}[^\s]*$/),
    minConfirmations: z.number().int().min(0).max(1000),
    enabled: z.boolean(),
    walletRpcUrl: z.string().max(200).refine(isAllowedRpcUrl),
    nativeCurrency: z.object({
      name: z.string().min(1).max(40),
      symbol: z.string().regex(/^[A-Za-z0-9]{2,6}$/),
      decimals: z.number().int().min(0).max(36),
    }),
    legacyGasPrice: z.string().regex(/^0x[0-9a-f]{1,16}$/).optional(),
  })
  .refine((chain) => chain.id === `eip155:${chain.chainId}`, { error: 'id must match chainId' })

const chainsSchema = z.array(chainSchema).max(50)

/** Parses the CHAINS variable. Invalid configuration disables every chain (fail secure). */
export function parseChains(raw: unknown): ChainConfig[] {
  const result = chainsSchema.safeParse(raw)
  if (!result.success) {
    console.error('Invalid CHAINS configuration: all chains disabled', result.error.issues)
    return []
  }
  const ids = result.data.map((chain) => chain.id)
  if (new Set(ids).size !== ids.length) {
    console.error('Duplicate chain ids in CHAINS: all chains disabled')
    return []
  }
  return result.data.map((chain) => ({
    ...chain,
    registryAddress: chain.registryAddress.toLowerCase() as `0x${string}`,
    legacyGasPrice: chain.legacyGasPrice as `0x${string}` | undefined,
  }))
}

export function chainsFromEnv(env: { CHAINS?: unknown }): ChainConfig[] {
  return parseChains(env.CHAINS ?? [])
}

export function enabledChains(chains: readonly ChainConfig[]): ChainConfig[] {
  return chains.filter((chain) => chain.enabled && chain.registryAddress.toLowerCase() !== ZERO_ADDRESS)
}

/** Returns the chain only if it is enabled and has a deployed registry. */
export function findEnabledChain(id: string, chains: readonly ChainConfig[]): ChainConfig | null {
  return enabledChains(chains).find((chain) => chain.id === id) ?? null
}

/** Minimum length of an RPC bearer token (e.g. `openssl rand -hex 32` = 64 chars). */
const MIN_RPC_TOKEN_LENGTH = 32

/**
 * Resolves the RPC URL from Worker secrets. Throws if missing (fail secure).
 * https is required, except for loopback hosts (local development node behind the
 * chain bridge): a deployed Worker cannot reach loopback anyway.
 */
export function rpcUrlFor(chain: ChainConfig, env: object): string {
  const value = (env as Record<string, unknown>)[chain.rpcSecret]
  if (typeof value !== 'string') {
    throw new Error(`RPC secret ${chain.rpcSecret} is missing`)
  }
  if (!isAllowedRpcUrl(value)) {
    throw new Error(`RPC secret ${chain.rpcSecret} must be an https URL (http only on loopback)`)
  }
  return value
}

/**
 * URL plus auth header for the node. A chain that declares rpcAuthSecret without a valid
 * secret throws (fail secure: never call the node unauthenticated by mistake).
 */
export function rpcEndpointFor(chain: ChainConfig, env: object): RpcEndpoint {
  const url = rpcUrlFor(chain, env)
  if (chain.rpcAuthSecret === undefined) {
    return { url, headers: {} }
  }
  const token = (env as Record<string, unknown>)[chain.rpcAuthSecret]
  if (typeof token !== 'string' || token.length < MIN_RPC_TOKEN_LENGTH || !/^[\x21-\x7e]+$/.test(token)) {
    throw new Error(`RPC secret ${chain.rpcAuthSecret} is missing or too short`)
  }
  return { url, headers: { authorization: `Bearer ${token}` } }
}

export function explorerTxLink(chain: ChainConfig, txHash: string): string {
  return chain.explorerTxUrl.replace('{tx}', encodeURIComponent(txHash))
}
