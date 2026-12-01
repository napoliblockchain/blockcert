import { describe, expect, it } from 'vitest'
import { evmAdapter } from '../../src/chains/evm/adapter'
import { parseChains } from '../../src/chains/registry'
import type { ChainConfig } from '../../src/chains/types'

/**
 * EVM adapter against the real napay development Besu (through the chain bridge).
 * Not part of `npm test`. Run: npm run test:integration
 * Needs: napay wallet-besu running, `npm run chain:up`, and the values printed by
 * contracts/script/deploy-napay-dev.sh in INTEGRATION_* env vars.
 */
const env = process.env
const rpc = { url: env.INTEGRATION_RPC_URL ?? 'http://127.0.0.1:8545', headers: {} }
const registry = env.INTEGRATION_REGISTRY ?? ''
const certifier = (env.INTEGRATION_CERTIFIER ?? '').toLowerCase()
const testHash = env.INTEGRATION_TEST_HASH ?? ''
const testTx = env.INTEGRATION_TEST_TX ?? ''
const configured = registry !== '' && certifier !== '' && testHash !== '' && testTx !== ''

const chain = parseChains([
  {
    id: 'eip155:2118',
    namespace: 'eip155',
    chainId: 2118,
    name: 'napay dev',
    testnet: true,
    rpcSecret: 'RPC_URL_TTS',
    registryAddress: registry || '0x0000000000000000000000000000000000000001',
    explorerTxUrl: 'https://explorer.local/tx/{tx}',
    minConfirmations: 1,
    enabled: true,
    walletRpcUrl: 'http://127.0.0.1:8545',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    legacyGasPrice: '0x0',
  },
])[0] as ChainConfig

describe.runIf(configured)('napay development Besu', () => {
  it('inspects the certification tx', async () => {
    const result = await evmAdapter.inspectTx(chain, rpc, testTx)
    expect(result.state).toBe('included')
    if (result.state !== 'included') return
    expect(result.success).toBe(true)
    expect(result.from).toBe(certifier)
    expect(result.to).toBe(chain.registryAddress)
    expect(result.documentHash).toBe(testHash)
    expect(result.confirmations).toBeGreaterThanOrEqual(1n)
  })

  it('reads the certification from the registry', async () => {
    const result = await evmAdapter.readCertification(chain, rpc, { documentHash: testHash, certifier })
    expect(result.certified).toBe(true)
    expect(result.certifiedAt).toBeGreaterThan(1_700_000_000)
    expect(result.certificationId).toBeGreaterThanOrEqual(1n)
  })

  it('finds the tx that recorded the certification (event search near the block)', async () => {
    const { certifiedAt } = await evmAdapter.readCertification(chain, rpc, { documentHash: testHash, certifier })
    const txHash = await evmAdapter.findCertificationTx(chain, rpc, { documentHash: testHash, certifier, certifiedAt: certifiedAt! })
    expect(txHash).toBe(testTx.toLowerCase())
  })

  it('finds nothing for another certifier', async () => {
    const { certifiedAt } = await evmAdapter.readCertification(chain, rpc, { documentHash: testHash, certifier })
    const other = '0x0000000000000000000000000000000000000001'
    expect(await evmAdapter.findCertificationTx(chain, rpc, { documentHash: testHash, certifier: other, certifiedAt: certifiedAt! })).toBeNull()
  })

  it('reports an uncertified hash as not certified', async () => {
    const result = await evmAdapter.readCertification(chain, rpc, { documentHash: 'f'.repeat(64), certifier })
    expect(result).toEqual({ certified: false, certifiedAt: null, certificationId: null })
  })

  it('reports an unknown tx as not found', async () => {
    expect((await evmAdapter.inspectTx(chain, rpc, `0x${'0'.repeat(64)}`)).state).toBe('not_found')
  })
})
