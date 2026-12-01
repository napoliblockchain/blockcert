import { toEventSelector, toFunctionSelector } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { describe, expect, it } from 'vitest'
import { decodeCertifyCalldata, evmAdapter } from '../src/chains/evm/adapter'
import { blockCertRegistryAbi, documentCertifiedEvent } from '../src/chains/evm/blockCertRegistryAbi'
import type { ChainConfig } from '../src/chains/types'

const chain: ChainConfig = {
  id: 'eip155:11155111',
  namespace: 'eip155',
  chainId: 11155111,
  name: 'Test',
  testnet: true,
  rpcSecret: 'RPC_URL_TEST',
  registryAddress: '0x1111111111111111111111111111111111111111',
  explorerTxUrl: 'https://example.test/tx/{tx}',
  minConfirmations: 1,
  enabled: true,
  walletRpcUrl: 'https://rpc.test',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
}
const hash = 'a'.repeat(64)
// Well-known Anvil/Hardhat test key #0. Never holds real funds.
const account = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80')

describe('evmAdapter.normalizeAddress', () => {
  it('lower-cases valid addresses', () => {
    expect(evmAdapter.normalizeAddress(' 0xAbCdEfabcdefABCDEFabcdefabcdefABCDEFabcd ')).toBe(
      '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
    )
  })
  it.each(['', '0x123', 'abcdefabcdefabcdefabcdefabcdefabcdefabcd', '0xZZcdefabcdefabcdefabcdefabcdefabcdefabcd'])(
    'rejects %s',
    (input) => expect(evmAdapter.normalizeAddress(input)).toBeNull(),
  )
})

describe('certify calldata', () => {
  it('uses the certify(bytes32) selector of the deployed contract', () => {
    const tx = evmAdapter.buildCertifyTx(chain, { from: account.address, documentHash: hash })
    expect(tx.data).toBe(`0x24c74c78${hash}`)
    expect(tx.to).toBe(chain.registryAddress)
    expect(tx.chainId).toBe('0xaa36a7')
    expect(tx.value).toBe('0x0')
    expect(tx.gasPrice).toBeUndefined()
  })
  it('forces a legacy zero-gas tx on zero-gas chains', () => {
    const tx = evmAdapter.buildCertifyTx({ ...chain, legacyGasPrice: '0x0' }, { from: account.address, documentHash: hash })
    expect(tx.type).toBe('0x0')
    expect(tx.gasPrice).toBe('0x0')
  })
  it('round-trips the document hash', () => {
    const tx = evmAdapter.buildCertifyTx(chain, { from: account.address, documentHash: hash })
    expect(decodeCertifyCalldata(tx.data)).toBe(hash)
  })
  it('returns null for non-certify calldata', () => {
    expect(decodeCertifyCalldata('0x')).toBeNull()
    expect(decodeCertifyCalldata(`0xdeadbeef${hash}`)).toBeNull()
    expect(decodeCertifyCalldata('not-hex')).toBeNull()
  })
  it('rejects invalid hashes and senders', () => {
    expect(() => evmAdapter.buildCertifyTx(chain, { from: account.address, documentHash: 'A'.repeat(64) })).toThrow()
    expect(() => evmAdapter.buildCertifyTx(chain, { from: '0x1', documentHash: hash })).toThrow()
  })
})

describe('wallet link signature', () => {
  const message = evmAdapter.buildLinkMessage({
    origin: 'https://blockcert.test',
    address: account.address.toLowerCase(),
    nonce: 'n'.repeat(32),
    expiresAt: 1_800_000_000,
  })

  it('accepts a signature from the claimed address', async () => {
    const signature = await account.signMessage({ message })
    await expect(evmAdapter.verifyLinkSignature({ address: account.address, message, signature })).resolves.toBe(true)
  })
  it('rejects a signature for another address', async () => {
    const signature = await account.signMessage({ message })
    const other = '0x2222222222222222222222222222222222222222'
    await expect(evmAdapter.verifyLinkSignature({ address: other, message, signature })).resolves.toBe(false)
  })
  it('rejects a tampered message', async () => {
    const signature = await account.signMessage({ message })
    await expect(
      evmAdapter.verifyLinkSignature({ address: account.address, message: `${message}x`, signature }),
    ).resolves.toBe(false)
  })
  it('rejects malformed signatures', async () => {
    await expect(evmAdapter.verifyLinkSignature({ address: account.address, message, signature: '0x1234' })).resolves.toBe(false)
  })
})

describe('registry ABI', () => {
  // Same values are asserted in contracts/test/BlockCertRegistry.t.sol.
  it.each([
    ['certify', '0x24c74c78'],
    ['isCertified', '0xf05f103e'],
    ['certifiedAt', '0x8fedfc77'],
    ['certificationIdByHashAndCertifier', '0xa5e5fe4d'],
  ])('%s selector is %s', (name, selector) => {
    const item = blockCertRegistryAbi.find((entry) => entry.type === 'function' && entry.name === name)
    expect(item?.type).toBe('function')
    expect(toFunctionSelector(item as Extract<typeof item, { type: 'function' }>)).toBe(selector)
  })
  it('DocumentCertified topic matches the deployed contract events', () => {
    expect(toEventSelector(documentCertifiedEvent)).toBe('0xa0e026bc4c72187909b9d5ed9bb8f9a247edf0c3c783ac935337637aec2a4229')
  })
})
