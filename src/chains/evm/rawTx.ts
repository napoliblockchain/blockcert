import { isHex, parseTransaction, recoverTransactionAddress, type Hex, type TransactionSerialized } from 'viem'
import type { ChainConfig } from '../types'
import { decodeCertifyCalldata } from './adapter'

/** certify() uses ~150-165k gas: anything far above is not a certification. */
export const MAX_CERTIFY_GAS = 500_000n
/** A signed certify() tx is ~200 bytes; refuse large payloads before parsing. */
const MAX_RAW_TX_HEX_LENGTH = 4096

export type RawTxCheck =
  | { ok: true; sender: string; documentHash: string }
  | { ok: false; reason: 'malformed' | 'wrong_chain' | 'not_certify' | 'value' | 'gas' }

/**
 * Accepts only a signed certify(bytes32) to the chain's registry, with no value and bounded gas.
 * Used by the public RPC proxy (SIP-012): the zero-gas chain must not relay arbitrary txs.
 */
export async function checkCertifyRawTx(chain: ChainConfig, raw: unknown): Promise<RawTxCheck> {
  if (typeof raw !== 'string' || !isHex(raw) || raw.length > MAX_RAW_TX_HEX_LENGTH) {
    return { ok: false, reason: 'malformed' }
  }
  let tx: ReturnType<typeof parseTransaction>
  let sender: string
  try {
    tx = parseTransaction(raw as TransactionSerialized)
    sender = (await recoverTransactionAddress({ serializedTransaction: raw as TransactionSerialized })).toLowerCase()
  } catch {
    return { ok: false, reason: 'malformed' }
  }
  // Legacy txs without EIP-155 replay protection have no chainId: refused too.
  if (tx.chainId !== chain.chainId) {
    return { ok: false, reason: 'wrong_chain' }
  }
  const documentHash = tx.to?.toLowerCase() === chain.registryAddress ? decodeCertifyCalldata((tx.data ?? '0x') as Hex) : null
  if (documentHash === null) {
    return { ok: false, reason: 'not_certify' }
  }
  if ((tx.value ?? 0n) !== 0n) {
    return { ok: false, reason: 'value' }
  }
  if (tx.gas === undefined || tx.gas > MAX_CERTIFY_GAS) {
    return { ok: false, reason: 'gas' }
  }
  return { ok: true, sender, documentHash }
}
