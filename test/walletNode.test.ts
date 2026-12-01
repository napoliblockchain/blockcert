import { describe, expect, it } from 'vitest'
import { ensureRegistryNode } from '../public/js/walletNode.js'

const REGISTRY = '0x4dad24f7ff11668da3e367f3f79667d94eafcd9e'
const CHAIN = {
  chainId: '0x846',
  chainName: 'TTS POA',
  nativeCurrency: { name: 'TTS', symbol: 'TTS', decimals: 18 },
  rpcUrls: ['https://blockcert.example/rpc/eip155:2118'],
  blockExplorerUrls: ['https://blockcert.example'],
}

/** EIP-1193 fake: codes returned by eth_getCode in order; addEthereumChain outcome configurable. */
function fakeWallet(codes: string[], addError?: { code: number; message: string }) {
  const calls: { method: string; params?: unknown[] }[] = []
  const queue = [...codes]
  return {
    calls,
    request: async ({ method, params }: { method: string; params?: unknown[] }) => {
      calls.push({ method, params })
      if (method === 'eth_getCode') return queue.shift() ?? '0x'
      if (method === 'wallet_addEthereumChain') {
        if (addError) throw addError
        return null
      }
      throw new Error(`unexpected ${method}`)
    },
  }
}

describe('ensureRegistryNode', () => {
  it('accepts a node where the registry exists, without touching the network', async () => {
    const wallet = fakeWallet(['0x6080'])
    let updating = 0
    expect(await ensureRegistryNode(wallet, CHAIN, REGISTRY, () => updating++)).toBe(true)
    expect(wallet.calls.map((c) => c.method)).toEqual(['eth_getCode'])
    expect(wallet.calls[0]?.params).toEqual([REGISTRY, 'latest'])
    expect(updating).toBe(0)
  })

  it('offers our RPC on the wrong node and accepts it once the registry is visible', async () => {
    const wallet = fakeWallet(['0x', '0x6080'])
    let updating = 0
    expect(await ensureRegistryNode(wallet, CHAIN, REGISTRY, () => updating++)).toBe(true)
    expect(wallet.calls.map((c) => c.method)).toEqual(['eth_getCode', 'wallet_addEthereumChain', 'eth_getCode'])
    expect(wallet.calls[1]?.params).toEqual([CHAIN])
    expect(updating).toBe(1)
  })

  it('fails when the user rejects the network update', async () => {
    const wallet = fakeWallet(['0x'], { code: 4001, message: 'User rejected the request.' })
    expect(await ensureRegistryNode(wallet, CHAIN, REGISTRY)).toBe(false)
    expect(wallet.calls.map((c) => c.method)).toEqual(['eth_getCode', 'wallet_addEthereumChain'])
  })

  it('fails when the wallet keeps the other node after the update', async () => {
    const wallet = fakeWallet(['0x', '0x'])
    expect(await ensureRegistryNode(wallet, CHAIN, REGISTRY)).toBe(false)
  })

  it('treats 0x0 and non-string codes as missing', async () => {
    expect(await ensureRegistryNode(fakeWallet(['0x0', '0x0']), CHAIN, REGISTRY)).toBe(false)
    expect(await ensureRegistryNode(fakeWallet([null as unknown as string, '0x']), CHAIN, REGISTRY)).toBe(false)
  })

  it('does not call the wallet without an RPC to offer', async () => {
    const wallet = fakeWallet(['0x'])
    expect(await ensureRegistryNode(wallet, { ...CHAIN, rpcUrls: [] }, REGISTRY)).toBe(false)
    expect(wallet.calls.map((c) => c.method)).toEqual(['eth_getCode'])
  })
})
