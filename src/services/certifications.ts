import { adapterFor, chainsFromEnv, explorerTxLink, findEnabledChain, rpcEndpointFor } from '../chains'
import type { ChainConfig, WalletTxRequest } from '../chains/types'
import type { AppEnv } from '../env'
import { nowSeconds } from '../lib/time'
import { auditStatement } from './audit'
import { findExistingCertification, linkExistingTx } from './recovery'

/**
 * Hash-only certification requests (SIP-005).
 * The file never reaches the server: only its SHA-256, a title and a type.
 * Every query is scoped to the session user (record-level access).
 */

export type RequestStatus = 'awaiting_user_tx' | 'pending_confirmation' | 'confirmed' | 'failed'

export type RequestRow = {
  id: number
  walletId: number
  status: RequestStatus
  error: string | null
  chainId: string
  contractAddress: string
  createdAt: number
  title: string
  documentHash: string
  documentType: string
  /** 1 for system types (shown translated), 0 for the user's own. */
  documentTypeIsSystem: number
  walletAddress: string
  txHash: string | null
  blockNumber: number | null
  confirmedAt: number | null
}

const REQUEST_SELECT = `
  SELECT r.id, r.user_wallet_id AS walletId, r.status, r.error, r.chain_id AS chainId, r.contract_address AS contractAddress, r.created_at AS createdAt,
         d.title, d.hash_sha256 AS documentHash, dt.name AS documentType, dt.is_system AS documentTypeIsSystem, w.address AS walletAddress,
         t.tx_hash AS txHash, t.block_number AS blockNumber, t.confirmed_at AS confirmedAt
    FROM certification_request r
    JOIN document d ON d.id = r.document_id
    JOIN document_type dt ON dt.id = d.document_type_id
    JOIN user_wallet w ON w.id = r.user_wallet_id
    LEFT JOIN certification_tx t ON t.certification_request_id = r.id`

export async function listRequests(db: D1Database, userId: number): Promise<RequestRow[]> {
  const { results } = await db
    .prepare(`${REQUEST_SELECT} WHERE r.user_id = ? ORDER BY r.id DESC LIMIT 100`)
    .bind(userId)
    .all<RequestRow>()
  return results
}

export async function findRequest(db: D1Database, userId: number, id: number): Promise<RequestRow | null> {
  return db.prepare(`${REQUEST_SELECT} WHERE r.id = ? AND r.user_id = ?`).bind(id, userId).first<RequestRow>()
}

export const SEARCH_PAGE_SIZE = 20

export type SearchFilters = {
  /** Text contained in the title (case-insensitive for ASCII letters). */
  q?: string
  documentTypeId?: number
  status?: RequestStatus
  chainId?: string
  /** 64 lowercase hex chars: matches the document fingerprint or the tx hash. */
  hash?: string
  /** Request creation time range in unix seconds: from included, until excluded. */
  createdFrom?: number
  createdUntil?: number
  page: number
}

/** LIKE pattern for a literal substring: %, _ and the escape char are escaped. */
function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
}

/** Search of the user's certifications (SIP-014): filters are bound parameters, never SQL. */
export async function searchRequests(
  db: D1Database,
  userId: number,
  filters: SearchFilters,
): Promise<{ rows: RequestRow[]; total: number }> {
  const where = ['r.user_id = ?']
  const params: (string | number)[] = [userId]
  if (filters.q !== undefined) {
    where.push("d.title LIKE ? ESCAPE '\\'")
    params.push(containsPattern(filters.q))
  }
  if (filters.documentTypeId !== undefined) {
    where.push('d.document_type_id = ?')
    params.push(filters.documentTypeId)
  }
  if (filters.status !== undefined) {
    where.push('r.status = ?')
    params.push(filters.status)
  }
  if (filters.chainId !== undefined) {
    where.push('r.chain_id = ?')
    params.push(filters.chainId)
  }
  if (filters.hash !== undefined) {
    where.push('(d.hash_sha256 = ? OR t.tx_hash = ?)')
    params.push(filters.hash, `0x${filters.hash}`)
  }
  if (filters.createdFrom !== undefined) {
    where.push('r.created_at >= ?')
    params.push(filters.createdFrom)
  }
  if (filters.createdUntil !== undefined) {
    where.push('r.created_at < ?')
    params.push(filters.createdUntil)
  }
  const condition = where.join(' AND ')
  const offset = (filters.page - 1) * SEARCH_PAGE_SIZE
  const [rows, count] = await db.batch([
    db.prepare(`${REQUEST_SELECT} WHERE ${condition} ORDER BY r.id DESC LIMIT ? OFFSET ?`).bind(...params, SEARCH_PAGE_SIZE, offset),
    db
      .prepare(
        `SELECT COUNT(*) AS total FROM certification_request r
           JOIN document d ON d.id = r.document_id
           LEFT JOIN certification_tx t ON t.certification_request_id = r.id
          WHERE ${condition}`,
      )
      .bind(...params),
  ])
  return {
    rows: (rows?.results ?? []) as RequestRow[],
    total: ((count?.results?.[0] as { total?: number } | undefined)?.total ?? 0),
  }
}

export type DocumentTypeOption = { id: number; name: string; isSystem: boolean }

/** System types (shared) + the user's own types. */
export async function availableDocumentTypes(db: D1Database, userId: number): Promise<DocumentTypeOption[]> {
  const { results } = await db
    .prepare(
      `SELECT id, name, is_system AS isSystem FROM document_type
        WHERE user_id IS NULL OR user_id = ? ORDER BY is_system DESC, name`,
    )
    .bind(userId)
    .all<{ id: number; name: string; isSystem: number }>()
  return results.map((t) => ({ ...t, isSystem: t.isSystem === 1 }))
}

export type PrimaryWallet = { id: number; address: string }

export async function primaryWallet(db: D1Database, userId: number): Promise<PrimaryWallet | null> {
  return db
    .prepare('SELECT id, address FROM user_wallet WHERE user_id = ? AND is_primary = 1')
    .bind(userId)
    .first<PrimaryWallet>()
}

export type CreateInput = { title: string; documentTypeId: number; documentHash: string; chainId: string }
export type CreateResult =
  | { ok: true; requestId: number; deduplicated: boolean }
  | { ok: false; reason: 'no_wallet' | 'chain_not_enabled' | 'invalid_document_type' }
  /** The wallet already certified this document (or its tx is waiting): no new request. */
  | { ok: false; reason: 'already_certified' | 'already_pending'; requestId: number }

export async function createRequest(
  env: AppEnv['Bindings'],
  userId: number,
  input: CreateInput,
  ipAddress: string | null,
): Promise<CreateResult> {
  const db = env.DB
  const chain = findEnabledChain(input.chainId, chainsFromEnv(env))
  if (chain === null) {
    return { ok: false, reason: 'chain_not_enabled' }
  }
  const wallet = await primaryWallet(db, userId)
  if (wallet === null) {
    return { ok: false, reason: 'no_wallet' }
  }
  const type = await db
    .prepare('SELECT id FROM document_type WHERE id = ? AND (user_id IS NULL OR user_id = ?)')
    .bind(input.documentTypeId, userId)
    .first<{ id: number }>()
  if (type === null) {
    return { ok: false, reason: 'invalid_document_type' }
  }

  // Same document, wallet and chain already in the app. The registry accepts one certification
  // per (document, wallet): a new request could never be certified, so none is created.
  // A request still waiting for its tx is reused (double click, reload).
  const existing = await db
    .prepare(
      `SELECT r.id, r.status FROM certification_request r JOIN document d ON d.id = r.document_id
        WHERE r.user_id = ? AND r.user_wallet_id = ? AND r.chain_id = ? AND d.hash_sha256 = ?
          AND r.status IN ('confirmed', 'pending_confirmation', 'awaiting_user_tx')
        ORDER BY CASE r.status WHEN 'confirmed' THEN 0 WHEN 'pending_confirmation' THEN 1 ELSE 2 END, r.id
        LIMIT 1`,
    )
    .bind(userId, wallet.id, chain.id, input.documentHash)
    .first<{ id: number; status: RequestStatus }>()
  if (existing !== null) {
    switch (existing.status) {
      case 'confirmed':
        return { ok: false, reason: 'already_certified', requestId: existing.id }
      case 'pending_confirmation':
        return { ok: false, reason: 'already_pending', requestId: existing.id }
      default:
        return { ok: true, requestId: existing.id, deduplicated: true }
    }
  }

  const now = nowSeconds()
  // One transaction: document and request are created together or not at all.
  const results = await db.batch([
    db
      .prepare(
        'INSERT INTO document (user_id, document_type_id, title, hash_sha256, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(userId, type.id, input.title, input.documentHash, now, now),
    db
      .prepare(
        `INSERT INTO certification_request (document_id, user_id, user_wallet_id, chain_id, contract_address, status, created_at, updated_at)
         VALUES (last_insert_rowid(), ?, ?, ?, ?, 'awaiting_user_tx', ?, ?) RETURNING id`,
      )
      .bind(userId, wallet.id, chain.id, chain.registryAddress, now, now),
  ])
  const requestId = (results[1]?.results?.[0] as { id?: number } | undefined)?.id
  if (typeof requestId !== 'number') {
    throw new Error('Certification request creation failed')
  }
  await auditStatement(db, {
    userId,
    action: 'certification.request_created',
    entityType: 'certification_request',
    entityId: requestId,
    details: { chain_id: chain.id, document_hash: input.documentHash },
    ipAddress,
  }).run()
  return { ok: true, requestId, deduplicated: false }
}

/** Parameters for wallet_addEthereumChain / wallet_switchEthereumChain. */
export type WalletChainParams = {
  chainId: `0x${string}`
  chainName: string
  rpcUrls: string[]
  nativeCurrency: ChainConfig['nativeCurrency']
  blockExplorerUrls: string[]
}

export type PrepareResult =
  | { ok: true; chain: WalletChainParams; tx: WalletTxRequest }
  | { ok: true; recovered: true }
  | {
      ok: false
      reason: 'not_found' | 'not_awaiting_tx' | 'chain_not_enabled' | 'registry_changed' | 'already_certified' | 'already_pending'
    }

export async function prepareTx(
  env: AppEnv['Bindings'],
  userId: number,
  requestId: number,
  ipAddress: string | null = null,
): Promise<PrepareResult> {
  const request = await findRequest(env.DB, userId, requestId)
  if (request === null) {
    return { ok: false, reason: 'not_found' }
  }
  if (request.status !== 'awaiting_user_tx' || request.txHash !== null) {
    return { ok: false, reason: 'not_awaiting_tx' }
  }
  const chain = findEnabledChain(request.chainId, chainsFromEnv(env))
  if (chain === null) {
    return { ok: false, reason: 'chain_not_enabled' }
  }
  // The registry may have been redeployed since the request was created.
  if (chain.registryAddress !== request.contractAddress.toLowerCase()) {
    return { ok: false, reason: 'registry_changed' }
  }

  // Another request for the same document and wallet already has a tx waiting for confirmation:
  // a second tx would revert (AlreadyCertified).
  const pending = await env.DB.prepare(
    `SELECT 1 FROM certification_request r JOIN document d ON d.id = r.document_id
      WHERE r.user_id = ? AND r.user_wallet_id = ? AND r.chain_id = ? AND d.hash_sha256 = ?
        AND r.status = 'pending_confirmation' AND r.id != ?`,
  )
    .bind(userId, request.walletId, request.chainId, request.documentHash, request.id)
    .first()
  if (pending !== null) {
    return { ok: false, reason: 'already_pending' }
  }

  // Already certified on chain (e.g. a tx whose hash was never saved): link that tx instead
  // of sending one that would revert. If it is linked to another request, refuse.
  const existing = await findExistingCertification(env, chain, request.documentHash, request.walletAddress)
  if (existing.certified) {
    if (
      existing.txHash !== null &&
      (await linkExistingTx(env.DB, { requestId, userId, chainId: chain.id, txHash: existing.txHash, ipAddress }))
    ) {
      return { ok: true, recovered: true }
    }
    return { ok: false, reason: 'already_certified' }
  }

  const adapter = adapterFor(chain)

  return {
    ok: true,
    chain: {
      chainId: `0x${chain.chainId.toString(16)}`,
      chainName: chain.name,
      rpcUrls: [chain.walletRpcUrl],
      nativeCurrency: chain.nativeCurrency,
      blockExplorerUrls: [new URL(chain.explorerTxUrl.replace('{tx}', '')).origin],
    },
    tx: adapter.buildCertifyTx(chain, { from: request.walletAddress, documentHash: request.documentHash }),
  }
}

export type SubmitResult =
  | { ok: true; alreadySubmitted: boolean }
  | { ok: false; reason: 'not_found' | 'not_awaiting_tx' | 'tx_already_used' }

export async function submitTx(
  db: D1Database,
  userId: number,
  requestId: number,
  txHash: string,
  ipAddress: string | null,
): Promise<SubmitResult> {
  const request = await findRequest(db, userId, requestId)
  if (request === null) {
    return { ok: false, reason: 'not_found' }
  }
  if (request.txHash !== null) {
    // Idempotent resubmission of the same hash (retry after a network error).
    return request.txHash === txHash ? { ok: true, alreadySubmitted: true } : { ok: false, reason: 'not_awaiting_tx' }
  }
  if (request.status !== 'awaiting_user_tx') {
    return { ok: false, reason: 'not_awaiting_tx' }
  }

  const used = await db
    .prepare('SELECT 1 FROM certification_tx WHERE chain_id = ? AND tx_hash = ?')
    .bind(request.chainId, txHash)
    .first()
  if (used !== null) {
    return { ok: false, reason: 'tx_already_used' }
  }

  const now = nowSeconds()
  await db.batch([
    db
      .prepare(
        `INSERT INTO certification_tx (certification_request_id, chain_id, tx_hash, status, next_check_at, created_at, updated_at)
         VALUES (?, ?, ?, 'submitted', ?, ?, ?)`,
      )
      .bind(requestId, request.chainId, txHash, now, now, now),
    db
      .prepare(
        `UPDATE certification_request SET status = 'pending_confirmation', error = NULL, updated_at = ?
          WHERE id = ? AND user_id = ? AND status = 'awaiting_user_tx'`,
      )
      .bind(now, requestId, userId),
    auditStatement(db, {
      userId,
      action: 'certification.tx_submitted',
      entityType: 'certification_request',
      entityId: requestId,
      details: { chain_id: request.chainId, tx_hash: txHash },
      ipAddress,
    }),
  ])
  return { ok: true, alreadySubmitted: false }
}

export type DeleteResult = { ok: true } | { ok: false; reason: 'not_found' | 'confirmed' }

/** Deletes a request that is not confirmed, and its document if no other request uses it. */
export async function deleteRequest(
  db: D1Database,
  userId: number,
  requestId: number,
  ipAddress: string | null,
): Promise<DeleteResult> {
  const row = await db
    .prepare('SELECT status, document_id AS documentId FROM certification_request WHERE id = ? AND user_id = ?')
    .bind(requestId, userId)
    .first<{ status: RequestStatus; documentId: number }>()
  if (row === null) {
    return { ok: false, reason: 'not_found' }
  }
  if (row.status === 'confirmed') {
    return { ok: false, reason: 'confirmed' }
  }
  await db.batch([
    db.prepare(`DELETE FROM certification_request WHERE id = ? AND user_id = ? AND status != 'confirmed'`).bind(requestId, userId),
    db
      .prepare(
        `DELETE FROM document WHERE id = ? AND user_id = ?
           AND NOT EXISTS (SELECT 1 FROM certification_request WHERE document_id = ?)`,
      )
      .bind(row.documentId, userId, row.documentId),
    auditStatement(db, {
      userId,
      action: 'certification.request_deleted',
      entityType: 'certification_request',
      entityId: requestId,
      details: { status: row.status },
      ipAddress,
    }),
  ])
  return { ok: true }
}

export type AttestationData = {
  requestId: number
  title: string
  documentType: string
  documentTypeIsSystem: boolean
  documentHash: string
  walletAddress: string
  chainId: string
  chainName: string
  numericChainId: number
  contractAddress: string
  txHash: string
  blockNumber: number | null
  certifiedAt: number
  certificationId: string
  verifyUrl: string
  explorerUrl: string
}

export type AttestationResult =
  | { ok: true; data: AttestationData }
  | { ok: false; reason: 'not_found' | 'not_confirmed' | 'chain_not_enabled' | 'not_on_chain' }

/**
 * Data for the PDF attestation (SIP-013). Owner only, confirmed requests only.
 * Date and certification number are read again from the registry (authoritative source).
 */
export async function attestationData(
  env: AppEnv['Bindings'],
  userId: number,
  requestId: number,
  origin: string,
): Promise<AttestationResult> {
  const request = await findRequest(env.DB, userId, requestId)
  if (request === null) {
    return { ok: false, reason: 'not_found' }
  }
  if (request.status !== 'confirmed' || request.txHash === null) {
    return { ok: false, reason: 'not_confirmed' }
  }
  const chain = findEnabledChain(request.chainId, chainsFromEnv(env))
  if (chain === null) {
    return { ok: false, reason: 'chain_not_enabled' }
  }
  const onChain = await adapterFor(chain).readCertification(chain, rpcEndpointFor(chain, env), {
    documentHash: request.documentHash,
    certifier: request.walletAddress,
  })
  if (!onChain.certified || onChain.certifiedAt === null || onChain.certificationId === null) {
    return { ok: false, reason: 'not_on_chain' }
  }
  const verifyPath = `/verify?${new URLSearchParams({ chain: chain.id, tx: request.txHash }).toString()}`
  return {
    ok: true,
    data: {
      requestId: request.id,
      title: request.title,
      documentType: request.documentType,
      documentTypeIsSystem: request.documentTypeIsSystem === 1,
      documentHash: request.documentHash,
      walletAddress: request.walletAddress,
      chainId: chain.id,
      chainName: chain.name,
      numericChainId: chain.chainId,
      contractAddress: request.contractAddress,
      txHash: request.txHash,
      blockNumber: request.blockNumber,
      certifiedAt: onChain.certifiedAt,
      certificationId: onChain.certificationId.toString(),
      verifyUrl: `${origin}${verifyPath}`,
      explorerUrl: explorerTxLink(chain, request.txHash),
    },
  }
}
