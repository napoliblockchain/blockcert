import { adapterFor, chainsFromEnv, findEnabledChain, rpcEndpointFor } from '../chains'
import type { ChainConfig, TxInspection } from '../chains/types'
import type { AppEnv } from '../env'
import { nowSeconds } from '../lib/time'
import { auditStatement } from '../services/audit'
import { findExistingCertification, relinkSubmittedTx } from '../services/recovery'

/**
 * Receipt monitor (SIP-006). Replaces yii2-queue + CertificationJob.
 *
 * A request is confirmed ONLY if its tx succeeded AND was sent by the request wallet,
 * to the registry recorded on the request, with the document hash in the calldata,
 * and has the chain's minimum confirmations. (The Yii2 job trusted any successful tx.)
 *
 * Runs from the cron (every minute) and on demand from the dashboard (check endpoint).
 * A short lease on next_check_at prevents the two from processing the same tx at once.
 */

export const MAX_CHECK_ATTEMPTS = 48
export const BATCH_SIZE = 10
const LEASE_SECONDS = 30

export type FailureReason =
  | 'reverted'
  | 'wrong_sender'
  | 'wrong_contract'
  | 'wrong_document'
  | 'expired'
  | 'already_certified'

export type Expected = {
  walletAddress: string
  contractAddress: string
  documentHash: string
  minConfirmations: number
}

export type Outcome =
  | { kind: 'confirm'; blockNumber: bigint; gasUsed: bigint }
  | { kind: 'fail'; reason: FailureReason }
  | { kind: 'wait' }

/** Pure decision on an inspected tx. */
export function evaluate(inspection: TxInspection, expected: Expected): Outcome {
  if (inspection.state !== 'included') {
    return { kind: 'wait' }
  }
  if (!inspection.success) {
    return { kind: 'fail', reason: 'reverted' }
  }
  if (inspection.from !== expected.walletAddress.toLowerCase()) {
    return { kind: 'fail', reason: 'wrong_sender' }
  }
  if (inspection.to !== expected.contractAddress.toLowerCase()) {
    return { kind: 'fail', reason: 'wrong_contract' }
  }
  if (inspection.documentHash !== expected.documentHash) {
    return { kind: 'fail', reason: 'wrong_document' }
  }
  if (inspection.confirmations < BigInt(expected.minConfirmations)) {
    return { kind: 'wait' }
  }
  return { kind: 'confirm', blockNumber: inspection.blockNumber, gasUsed: inspection.gasUsed }
}

/** Seconds before the next check: quick at first (fast feedback), then exponential up to 10 minutes. */
export function nextCheckDelay(attempts: number): number {
  if (attempts < 6) {
    return 5
  }
  return Math.min(600, 30 * 2 ** (attempts - 6))
}

export type DueTx = {
  txId: number
  requestId: number
  userId: number
  chainId: string
  txHash: string
  checkAttempts: number
  walletAddress: string
  contractAddress: string
  documentHash: string
}

const DUE_TX_SELECT = `
  SELECT t.id AS txId, r.id AS requestId, r.user_id AS userId, t.chain_id AS chainId, t.tx_hash AS txHash,
         t.check_attempts AS checkAttempts, w.address AS walletAddress, r.contract_address AS contractAddress,
         d.hash_sha256 AS documentHash
    FROM certification_tx t
    JOIN certification_request r ON r.id = t.certification_request_id
    JOIN user_wallet w ON w.id = r.user_wallet_id
    JOIN document d ON d.id = r.document_id
   WHERE t.status = 'submitted'`

export async function findDueTxs(db: D1Database, now: number, limit = BATCH_SIZE): Promise<DueTx[]> {
  const { results } = await db
    .prepare(`${DUE_TX_SELECT} AND t.next_check_at <= ? ORDER BY t.next_check_at LIMIT ?`)
    .bind(now, limit)
    .all<DueTx>()
  return results
}

export async function findDueTxForRequest(db: D1Database, requestId: number, userId: number, now: number): Promise<DueTx | null> {
  return db
    .prepare(`${DUE_TX_SELECT} AND t.next_check_at <= ? AND r.id = ? AND r.user_id = ?`)
    .bind(now, requestId, userId)
    .first<DueTx>()
}

/** Claims the tx for this run. False if another run got it first. */
async function claim(db: D1Database, tx: DueTx, now: number): Promise<boolean> {
  const result = await db
    .prepare(`UPDATE certification_tx SET next_check_at = ? WHERE id = ? AND status = 'submitted' AND next_check_at <= ?`)
    .bind(now + LEASE_SECONDS, tx.txId, now)
    .run()
  return result.meta.changes === 1
}

async function inspect(env: AppEnv['Bindings'], tx: DueTx): Promise<{ chain: ChainConfig; inspection: TxInspection } | null> {
  const chain = findEnabledChain(tx.chainId, chainsFromEnv(env))
  if (chain === null) {
    return null // chain disabled meanwhile: retry later, expire eventually
  }
  const inspection = await adapterFor(chain).inspectTx(chain, rpcEndpointFor(chain, env), tx.txHash)
  return { chain, inspection }
}

async function apply(db: D1Database, tx: DueTx, outcome: Outcome, now: number): Promise<void> {
  if (outcome.kind === 'confirm') {
    await db.batch([
      db
        .prepare(
          `UPDATE certification_tx SET status = 'confirmed', block_number = ?, gas_used = ?, confirmed_at = ?,
                  check_attempts = check_attempts + 1, updated_at = ? WHERE id = ? AND status = 'submitted'`,
        )
        .bind(Number(outcome.blockNumber), outcome.gasUsed.toString(), now, now, tx.txId),
      db
        .prepare(`UPDATE certification_request SET status = 'confirmed', error = NULL, updated_at = ? WHERE id = ?`)
        .bind(now, tx.requestId),
      auditStatement(db, {
        userId: tx.userId,
        action: 'certification.confirmed',
        entityType: 'certification_request',
        entityId: tx.requestId,
        details: { tx_hash: tx.txHash, chain_id: tx.chainId, block_number: Number(outcome.blockNumber) },
      }),
    ])
    return
  }

  const attempts = tx.checkAttempts + 1
  const failure: FailureReason | null =
    outcome.kind === 'fail' ? outcome.reason : attempts >= MAX_CHECK_ATTEMPTS ? 'expired' : null

  if (failure === null) {
    await db
      .prepare(`UPDATE certification_tx SET check_attempts = ?, next_check_at = ?, updated_at = ? WHERE id = ? AND status = 'submitted'`)
      .bind(attempts, now + nextCheckDelay(attempts), now, tx.txId)
      .run()
    return
  }

  await db.batch([
    db
      .prepare(`UPDATE certification_tx SET status = ?, check_attempts = ?, updated_at = ? WHERE id = ? AND status = 'submitted'`)
      .bind(failure === 'expired' ? 'expired' : 'failed', attempts, now, tx.txId),
    db
      .prepare(`UPDATE certification_request SET status = 'failed', error = ?, updated_at = ? WHERE id = ?`)
      .bind(failure, now, tx.requestId),
    auditStatement(db, {
      userId: tx.userId,
      action: 'certification.failed',
      entityType: 'certification_request',
      entityId: tx.requestId,
      details: { tx_hash: tx.txHash, chain_id: tx.chainId, reason: failure },
    }),
  ])
}

/** Checks one due tx. RPC errors count as an attempt (backoff, then expiry). */
export async function processTx(env: AppEnv['Bindings'], tx: DueTx, now = nowSeconds()): Promise<void> {
  if (!(await claim(env.DB, tx, now))) {
    return
  }
  let outcome: Outcome
  try {
    const result = await inspect(env, tx)
    outcome =
      result === null
        ? { kind: 'wait' }
        : evaluate(result.inspection, {
            walletAddress: tx.walletAddress,
            contractAddress: tx.contractAddress,
            documentHash: tx.documentHash,
            minConfirmations: result.chain.minConfirmations,
          })
    // A certify() of an already certified (hash, wallet) reverts (AlreadyCertified): the document
    // is certified by an earlier tx. Link that tx instead of failing; the normal checks confirm it.
    if (result !== null && outcome.kind === 'fail' && outcome.reason === 'reverted') {
      const existing = await findExistingCertification(env, result.chain, tx.documentHash, tx.walletAddress)
      if (existing.certified) {
        if (
          existing.txHash !== null &&
          existing.txHash !== tx.txHash &&
          (await relinkSubmittedTx(env.DB, {
            txId: tx.txId,
            requestId: tx.requestId,
            userId: tx.userId,
            chainId: tx.chainId,
            fromTx: tx.txHash,
            toTx: existing.txHash,
          }))
        ) {
          return
        }
        outcome = { kind: 'fail', reason: 'already_certified' }
      }
    }
  } catch (error) {
    console.error('receipt monitor: inspection failed', { txId: tx.txId, error: String(error) })
    outcome = { kind: 'wait' }
  }
  await apply(env.DB, tx, outcome, now)
}

/** Cron entry point: a small batch per run, one failure does not stop the others. */
export async function runReceiptMonitor(env: AppEnv['Bindings']): Promise<void> {
  const now = nowSeconds()
  const due = await findDueTxs(env.DB, now)
  for (const tx of due) {
    try {
      await processTx(env, tx, now)
    } catch (error) {
      console.error('receipt monitor: update failed', { txId: tx.txId, error: String(error) })
    }
  }
}
