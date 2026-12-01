import { adapterFor, rpcEndpointFor } from '../chains'
import type { ChainConfig } from '../chains/types'
import type { AppEnv } from '../env'
import { isUniqueViolation } from '../lib/db'
import { nowSeconds } from '../lib/time'
import { auditStatement } from './audit'

/**
 * Recovery of certifications that exist on chain but are not linked in the app
 * (e.g. the wallet sent the tx but saving its hash failed, then the request was recreated).
 * The registry says whether (hash, wallet) is certified and when; the tx is found from its event.
 */

export type ExistingCertification = { certified: false } | { certified: true; txHash: string | null }

export async function findExistingCertification(
  env: AppEnv['Bindings'],
  chain: ChainConfig,
  documentHash: string,
  walletAddress: string,
): Promise<ExistingCertification> {
  const adapter = adapterFor(chain)
  const rpc = rpcEndpointFor(chain, env)
  const onChain = await adapter.readCertification(chain, rpc, { documentHash, certifier: walletAddress })
  if (!onChain.certified || onChain.certifiedAt === null) {
    return { certified: false }
  }
  const txHash = await adapter.findCertificationTx(chain, rpc, {
    documentHash,
    certifier: walletAddress,
    certifiedAt: onChain.certifiedAt,
  })
  return { certified: true, txHash }
}

/**
 * Points a submitted tx row to the tx that really recorded the certification.
 * The row stays 'submitted' and is due now: the normal checks (sender, contract, hash,
 * confirmations) then confirm it. False if that tx is already linked to another request.
 */
export async function relinkSubmittedTx(
  db: D1Database,
  input: { txId: number; requestId: number; userId: number; chainId: string; fromTx: string; toTx: string },
): Promise<boolean> {
  const now = nowSeconds()
  try {
    await db.batch([
      db
        .prepare(
          `UPDATE certification_tx SET tx_hash = ?, check_attempts = 0, next_check_at = ?, updated_at = ?
            WHERE id = ? AND status = 'submitted'`,
        )
        .bind(input.toTx, now, now, input.txId),
      auditStatement(db, {
        userId: input.userId,
        action: 'certification.recovered',
        entityType: 'certification_request',
        entityId: input.requestId,
        details: { chain_id: input.chainId, from_tx: input.fromTx, tx_hash: input.toTx },
      }),
    ])
    return true
  } catch (error) {
    if (isUniqueViolation(error)) return false
    throw error
  }
}

/**
 * Links an existing on-chain certification to a request still waiting for its tx.
 * False if the tx is already linked to another request.
 */
export async function linkExistingTx(
  db: D1Database,
  input: { requestId: number; userId: number; chainId: string; txHash: string; ipAddress: string | null },
): Promise<boolean> {
  const now = nowSeconds()
  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO certification_tx (certification_request_id, chain_id, tx_hash, status, next_check_at, created_at, updated_at)
           VALUES (?, ?, ?, 'submitted', ?, ?, ?)`,
        )
        .bind(input.requestId, input.chainId, input.txHash, now, now, now),
      db
        .prepare(
          `UPDATE certification_request SET status = 'pending_confirmation', error = NULL, updated_at = ?
            WHERE id = ? AND user_id = ? AND status = 'awaiting_user_tx'`,
        )
        .bind(now, input.requestId, input.userId),
      auditStatement(db, {
        userId: input.userId,
        action: 'certification.recovered',
        entityType: 'certification_request',
        entityId: input.requestId,
        details: { chain_id: input.chainId, tx_hash: input.txHash },
        ipAddress: input.ipAddress,
      }),
    ])
    return true
  } catch (error) {
    if (isUniqueViolation(error)) return false
    throw error
  }
}
