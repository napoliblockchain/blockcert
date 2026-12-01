import { isForeignKeyViolation, isUniqueViolation } from '../lib/db'
import { nowSeconds } from '../lib/time'
import { auditStatement } from './audit'

/**
 * Document types (SIP-008): shared system types (read-only, e.g. "Generic") plus the user's own.
 * Every query is scoped to the session user (record-level access): foreign ids behave as missing.
 */

export const MAX_TYPES_PER_USER = 50

export type DocumentTypeRow = { id: number; name: string; isSystem: boolean; documents: number }

/** System types first, then the user's own; `documents` counts only the user's documents. */
export async function listDocumentTypes(db: D1Database, userId: number): Promise<DocumentTypeRow[]> {
  const { results } = await db
    .prepare(
      `SELECT dt.id, dt.name, dt.is_system AS isSystem,
              (SELECT COUNT(*) FROM document d WHERE d.document_type_id = dt.id AND d.user_id = ?) AS documents
         FROM document_type dt
        WHERE dt.user_id IS NULL OR dt.user_id = ?
        ORDER BY dt.is_system DESC, dt.name COLLATE NOCASE`,
    )
    .bind(userId, userId)
    .all<{ id: number; name: string; isSystem: number; documents: number }>()
  return results.map((row) => ({ ...row, isSystem: row.isSystem === 1 }))
}

export type CreateTypeResult = { ok: true; id: number } | { ok: false; reason: 'duplicate' | 'limit' }

/**
 * Creates a user type. Atomic: the limit and the clash with system names are checked in the INSERT;
 * the unique index (case-insensitive) catches duplicates of the user's own types.
 * `reservedNames` are extra names to refuse (e.g. translations of system types).
 */
export async function createDocumentType(
  db: D1Database,
  input: { userId: number; name: string; reservedNames: readonly string[]; ipAddress: string | null },
): Promise<CreateTypeResult> {
  const { userId, name } = input
  if (input.reservedNames.some((reserved) => reserved.toLowerCase() === name.toLowerCase())) {
    return { ok: false, reason: 'duplicate' }
  }
  const now = nowSeconds()
  let inserted: { id: number } | null
  try {
    inserted = await db
      .prepare(
        `INSERT INTO document_type (user_id, name, is_system, created_at, updated_at)
         SELECT ?, ?, 0, ?, ?
          WHERE NOT EXISTS (SELECT 1 FROM document_type WHERE user_id IS NULL AND name = ? COLLATE NOCASE)
            AND (SELECT COUNT(*) FROM document_type WHERE user_id = ?) < ?
         RETURNING id`,
      )
      .bind(userId, name, now, now, name, userId, MAX_TYPES_PER_USER)
      .first<{ id: number }>()
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, reason: 'duplicate' }
    throw error
  }
  if (inserted === null) {
    const system = await db
      .prepare('SELECT 1 AS found FROM document_type WHERE user_id IS NULL AND name = ? COLLATE NOCASE')
      .bind(name)
      .first()
    return { ok: false, reason: system === null ? 'limit' : 'duplicate' }
  }
  await auditStatement(db, {
    userId,
    action: 'document_type.created',
    entityType: 'document_type',
    entityId: inserted.id,
    details: { name },
    ipAddress: input.ipAddress,
  }).run()
  return { ok: true, id: inserted.id }
}

export type DeleteTypeResult = { ok: true } | { ok: false; reason: 'not_found' | 'in_use' }

/** Deletes one of the user's own types, only if no document uses it. System types are not found. */
export async function deleteDocumentType(
  db: D1Database,
  input: { userId: number; id: number; ipAddress: string | null },
): Promise<DeleteTypeResult> {
  const { userId, id } = input
  let deleted: { name: string } | null
  try {
    deleted = await db
      .prepare(
        `DELETE FROM document_type
          WHERE id = ? AND user_id = ? AND is_system = 0
            AND NOT EXISTS (SELECT 1 FROM document WHERE document_type_id = ?)
         RETURNING name`,
      )
      .bind(id, userId, id)
      .first<{ name: string }>()
  } catch (error) {
    // A document created between the check and the delete (ON DELETE RESTRICT).
    if (isForeignKeyViolation(error)) return { ok: false, reason: 'in_use' }
    throw error
  }
  if (deleted === null) {
    const own = await db
      .prepare('SELECT 1 AS found FROM document_type WHERE id = ? AND user_id = ? AND is_system = 0')
      .bind(id, userId)
      .first()
    return { ok: false, reason: own === null ? 'not_found' : 'in_use' }
  }
  await auditStatement(db, {
    userId,
    action: 'document_type.deleted',
    entityType: 'document_type',
    entityId: id,
    details: { name: deleted.name },
    ipAddress: input.ipAddress,
  }).run()
  return { ok: true }
}
