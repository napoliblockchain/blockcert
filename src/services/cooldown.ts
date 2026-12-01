import { nowSeconds } from '../lib/time'

/**
 * Per-client cooldown for the public verification (SIP-007).
 * The client key is an HMAC of the IP: the raw IP is never stored.
 */

export const DEFAULT_COOLDOWN_SECONDS = 60

export function cooldownSeconds(raw: unknown): number {
  const value = Number(raw)
  return Number.isInteger(value) && value >= 1 && value <= 3600 ? value : DEFAULT_COOLDOWN_SECONDS
}

export async function clientKey(secret: string, ip: string): Promise<string> {
  if (secret.length < 32) {
    throw new Error('NONCE_SECRET must be at least 32 characters')
  }
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ])
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`verify-cooldown:${ip}`))
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('')
}

export type CooldownClaim = { ok: true; seconds: number } | { ok: false; retryAfter: number }

/**
 * Atomically starts a cooldown for the key, unless one is still running.
 * One statement (upsert guarded by the expiry): two parallel requests cannot both pass.
 */
export async function claimCooldown(db: D1Database, key: string, seconds: number, now = nowSeconds()): Promise<CooldownClaim> {
  const result = await db
    .prepare(
      `INSERT INTO verify_cooldown (key, until) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET until = excluded.until WHERE verify_cooldown.until <= ?`,
    )
    .bind(key, now + seconds, now)
    .run()
  if (result.meta.changes === 1) {
    return { ok: true, seconds }
  }
  const row = await db.prepare('SELECT until FROM verify_cooldown WHERE key = ?').bind(key).first<{ until: number }>()
  return { ok: false, retryAfter: Math.max(1, (row?.until ?? now + seconds) - now) }
}
