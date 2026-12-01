import { nowSeconds } from '../lib/time'

export type AuditEntry = {
  userId: number | null
  action: string
  entityType?: string
  entityId?: number
  /** Never put secrets, signatures or personal data here. */
  details?: Record<string, unknown>
  ipAddress?: string | null
}

export function auditStatement(db: D1Database, entry: AuditEntry): D1PreparedStatement {
  return db
    .prepare(
      'INSERT INTO audit_log (user_id, action, entity_type, entity_id, details, ip_address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      entry.userId,
      entry.action,
      entry.entityType ?? null,
      entry.entityId ?? null,
      entry.details ? JSON.stringify(entry.details) : null,
      entry.ipAddress ?? null,
      nowSeconds(),
    )
}

export async function audit(db: D1Database, entry: AuditEntry): Promise<void> {
  await auditStatement(db, entry).run()
}
