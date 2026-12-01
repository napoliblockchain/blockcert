import { adapterFor, chainsFromEnv, explorerTxLink, findEnabledChain, rpcUrlFor } from '../chains'
import type { ChainConfig, OnChainCertification, TxInspection } from '../chains/types'
import type { AppEnv } from '../env'

/**
 * Public verification (SIP-007): file hash (computed in the browser) + chain + tx hash.
 * Only on-chain data is read and returned: never database records (title, type, account).
 */

export type Verdict =
  | 'verified'
  | 'certified_in_other_tx'
  | 'different_document'
  | 'not_a_certification'
  | 'reverted'
  | 'not_registered'
  | 'pending'
  | 'tx_not_found'

/** Verdicts that can no longer change for the same (chain, tx, hash): safe to cache. */
export const FINAL_VERDICTS: ReadonlySet<Verdict> = new Set([
  'verified',
  'certified_in_other_tx',
  'different_document',
  'not_a_certification',
  'reverted',
])

export type VerificationDetails = {
  chainId: string
  chainName: string
  txHash: string
  explorerUrl: string
  certifier: string | null
  certifiedHash: string | null
  certifiedAt: number | null
  certificationId: string | null
  blockNumber: string | null
  /** For 'certified_in_other_tx': the tx that really recorded the certification. */
  originalTxHash: string | null
  originalExplorerUrl: string | null
}

export type VerificationResult = { verdict: Verdict; details: VerificationDetails }

/** Pure decision. `onChain` is the registry state for (document hash, tx sender), when read. */
export function decideVerdict(
  inspection: TxInspection,
  documentHash: string,
  chain: Pick<ChainConfig, 'registryAddress' | 'minConfirmations'>,
  onChain: OnChainCertification | null,
): Verdict {
  if (inspection.state === 'not_found') return 'tx_not_found'
  if (inspection.state === 'pending') return 'pending'
  if (!inspection.success) return 'reverted'
  if (inspection.to !== chain.registryAddress.toLowerCase() || inspection.documentHash === null) return 'not_a_certification'
  if (inspection.documentHash !== documentHash) return 'different_document'
  if (inspection.confirmations < BigInt(chain.minConfirmations)) return 'pending'
  return onChain?.certified ? 'verified' : 'not_registered'
}

/** Whether the registry must be read to decide (only a matching, successful certify tx). */
export function needsRegistryRead(inspection: TxInspection, documentHash: string, chain: Pick<ChainConfig, 'registryAddress'>): boolean {
  return (
    inspection.state === 'included' &&
    inspection.success &&
    inspection.to === chain.registryAddress.toLowerCase() &&
    inspection.documentHash === documentHash
  )
}

/**
 * A failed certify() of this very document to the registry: typically a duplicate that reverted
 * (AlreadyCertified) because the same wallet had certified the document in an earlier tx.
 */
export function isFailedCertificationOf(
  inspection: TxInspection,
  documentHash: string,
  chain: Pick<ChainConfig, 'registryAddress'>,
): boolean {
  return (
    inspection.state === 'included' &&
    !inspection.success &&
    inspection.to === chain.registryAddress.toLowerCase() &&
    inspection.documentHash === documentHash
  )
}

export type VerifyInput = { documentHash: string; chainId: string; txHash: string }

export async function verifyOnChain(
  env: AppEnv['Bindings'],
  input: VerifyInput,
): Promise<{ ok: true; result: VerificationResult } | { ok: false; reason: 'chain_not_enabled' }> {
  const chain = findEnabledChain(input.chainId, chainsFromEnv(env))
  if (chain === null) {
    return { ok: false, reason: 'chain_not_enabled' }
  }
  const adapter = adapterFor(chain)
  const rpcUrl = rpcUrlFor(chain, env)

  const inspection = await adapter.inspectTx(chain, rpcUrl, input.txHash)
  const onChain = needsRegistryRead(inspection, input.documentHash, chain)
    ? await adapter.readCertification(chain, rpcUrl, {
        documentHash: input.documentHash,
        certifier: (inspection as Extract<TxInspection, { state: 'included' }>).from,
      })
    : null

  const included = inspection.state === 'included' ? inspection : null
  let verdict = decideVerdict(inspection, input.documentHash, chain, onChain)
  let certification = onChain
  let originalTxHash: string | null = null

  // Failed duplicate: look for the tx that certified the document for the same wallet.
  if (included !== null && isFailedCertificationOf(inspection, input.documentHash, chain)) {
    const existing = await adapter.readCertification(chain, rpcUrl, { documentHash: input.documentHash, certifier: included.from })
    if (existing.certified && existing.certifiedAt !== null) {
      originalTxHash = await adapter.findCertificationTx(chain, rpcUrl, {
        documentHash: input.documentHash,
        certifier: included.from,
        certifiedAt: existing.certifiedAt,
      })
      if (originalTxHash !== null) {
        verdict = 'certified_in_other_tx'
        certification = existing
      }
    }
  }

  return {
    ok: true,
    result: {
      verdict,
      details: {
        chainId: chain.id,
        chainName: chain.name,
        txHash: input.txHash,
        explorerUrl: explorerTxLink(chain, input.txHash),
        certifier: included?.from ?? null,
        certifiedHash: included?.documentHash ?? null,
        certifiedAt: certification?.certifiedAt ?? null,
        certificationId: certification?.certificationId?.toString() ?? null,
        blockNumber: included?.blockNumber.toString() ?? null,
        originalTxHash,
        originalExplorerUrl: originalTxHash ? explorerTxLink(chain, originalTxHash) : null,
      },
    },
  }
}
