import { describe, expect, it, vi } from 'vitest'
import { enabledChains, explorerTxLink, findEnabledChain, parseChains, rpcEndpointFor, rpcUrlFor } from '../src/chains/registry'
import type { ChainConfig } from '../src/chains/types'

const valid = {
  id: 'eip155:2118',
  namespace: 'eip155',
  chainId: 2118,
  name: 'Test chain',
  testnet: true,
  rpcSecret: 'RPC_URL_TEST',
  registryAddress: '0x3C2193BCB75E56EEAB984FCB61D205BDA15986B6',
  explorerTxUrl: 'https://explorer.test/tx/{tx}',
  minConfirmations: 1,
  enabled: true,
  walletRpcUrl: 'https://rpc.test',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
}

function quiet<T>(fn: () => T): T {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    return fn()
  } finally {
    spy.mockRestore()
  }
}

describe('parseChains', () => {
  it('accepts a valid list and lower-cases the registry address', () => {
    const [chain] = parseChains([valid])
    expect(chain?.id).toBe('eip155:2118')
    expect(chain?.registryAddress).toBe('0x3c2193bcb75e56eeab984fcb61d205bda15986b6')
  })
  it.each([
    ['id not matching chainId', { ...valid, id: 'eip155:1' }],
    ['non-EVM namespace', { ...valid, namespace: 'solana' }],
    ['bad registry address', { ...valid, registryAddress: '0x123' }],
    ['http explorer', { ...valid, explorerTxUrl: 'http://explorer.test/tx/{tx}' }],
    ['explorer without {tx}', { ...valid, explorerTxUrl: 'https://explorer.test/tx/' }],
    ['bad secret name', { ...valid, rpcSecret: 'NONCE_SECRET' }],
    ['negative confirmations', { ...valid, minConfirmations: -1 }],
    ['http wallet RPC off loopback', { ...valid, walletRpcUrl: 'http://rpc.test' }],
    ['bad currency symbol', { ...valid, nativeCurrency: { name: 'Ether', symbol: 'E', decimals: 18 } }],
    ['bad gas price', { ...valid, legacyGasPrice: '0' }],
  ])('disables every chain on invalid config: %s', (_name, entry) => {
    expect(quiet(() => parseChains([valid, entry]))).toEqual([])
  })
  it('disables every chain on duplicate ids', () => {
    expect(quiet(() => parseChains([valid, valid]))).toEqual([])
  })
  it('disables every chain when CHAINS is not a list', () => {
    expect(quiet(() => parseChains('nope'))).toEqual([])
  })
})

describe('chain selection', () => {
  const chains = parseChains([
    { ...valid, id: 'eip155:1', chainId: 1, enabled: false },
    { ...valid, id: 'eip155:2', chainId: 2, registryAddress: '0x0000000000000000000000000000000000000000' },
    { ...valid, id: 'eip155:3', chainId: 3 },
  ])
  it('ignores disabled chains and chains without a deployed registry', () => {
    expect(enabledChains(chains).map((c) => c.id)).toEqual(['eip155:3'])
    expect(findEnabledChain('eip155:1', chains)).toBeNull()
    expect(findEnabledChain('eip155:2', chains)).toBeNull()
    expect(findEnabledChain('eip155:3', chains)?.id).toBe('eip155:3')
    expect(findEnabledChain('eip155:999', chains)).toBeNull()
  })
  it('builds explorer links with an encoded tx hash', () => {
    const chain = chains[2] as ChainConfig
    expect(explorerTxLink(chain, '0xabc')).toBe('https://explorer.test/tx/0xabc')
    expect(explorerTxLink(chain, '../x')).toBe('https://explorer.test/tx/..%2Fx')
  })
})

describe('rpcUrlFor', () => {
  const chain = parseChains([valid])[0] as ChainConfig
  it('requires the secret', () => {
    expect(() => rpcUrlFor(chain, {})).toThrow()
    expect(() => rpcUrlFor(chain, { RPC_URL_TEST: 'not a url' })).toThrow()
  })
  it('accepts https', () => {
    expect(rpcUrlFor(chain, { RPC_URL_TEST: 'https://rpc.example' })).toBe('https://rpc.example')
  })
  it('accepts plain http only on loopback (local chain bridge)', () => {
    expect(rpcUrlFor(chain, { RPC_URL_TEST: 'http://127.0.0.1:8545' })).toBe('http://127.0.0.1:8545')
    expect(rpcUrlFor(chain, { RPC_URL_TEST: 'http://localhost:8545' })).toBe('http://localhost:8545')
    expect(() => rpcUrlFor(chain, { RPC_URL_TEST: 'http://rpc.example' })).toThrow()
    expect(() => rpcUrlFor(chain, { RPC_URL_TEST: 'http://127.0.0.1.evil.test' })).toThrow()
    expect(() => rpcUrlFor(chain, { RPC_URL_TEST: 'ftp://127.0.0.1' })).toThrow()
  })
})

describe('rpcEndpointFor', () => {
  const token = 't'.repeat(64)
  it('adds no header when the chain has no auth secret', () => {
    const chain = parseChains([valid])[0] as ChainConfig
    expect(rpcEndpointFor(chain, { RPC_URL_TEST: 'https://rpc.example' })).toEqual({ url: 'https://rpc.example', headers: {} })
  })
  it('sends the bearer token when the chain declares one', () => {
    const chain = parseChains([{ ...valid, rpcAuthSecret: 'RPC_AUTH_TEST', rpcProxy: true }])[0] as ChainConfig
    expect(chain.rpcProxy).toBe(true)
    expect(rpcEndpointFor(chain, { RPC_URL_TEST: 'https://rpc.example', RPC_AUTH_TEST: token })).toEqual({
      url: 'https://rpc.example',
      headers: { authorization: `Bearer ${token}` },
    })
  })
  it('fails secure when the declared token is missing, short or not printable', () => {
    const chain = parseChains([{ ...valid, rpcAuthSecret: 'RPC_AUTH_TEST' }])[0] as ChainConfig
    const env = { RPC_URL_TEST: 'https://rpc.example' }
    expect(() => rpcEndpointFor(chain, env)).toThrow()
    expect(() => rpcEndpointFor(chain, { ...env, RPC_AUTH_TEST: 'short' })).toThrow()
    expect(() => rpcEndpointFor(chain, { ...env, RPC_AUTH_TEST: `${token}\r\nx-evil: 1` })).toThrow()
  })
  it('refuses an auth secret name outside the RPC_AUTH_ prefix', () => {
    expect(quiet(() => parseChains([{ ...valid, rpcAuthSecret: 'NONCE_SECRET' }]))).toEqual([])
  })
})
