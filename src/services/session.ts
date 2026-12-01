import type { Role, SessionUser } from '../env'
import { randomToken, sha256Hex } from '../lib/hash'
import { nowSeconds } from '../lib/time'

export const SESSION_COOKIE = '__Host-bc_session'
export const SESSION_TTL_SECONDS = 8 * 60 * 60

/** Creates a session and returns the raw token for the cookie. Only its hash is stored. */
export async function createSession(
  db: D1Database,
  input: { userId: number; walletAddress: string; role: Role },
): Promise<string> {
  const token = randomToken()
  const now = nowSeconds()
  await db
    .prepare(
      'INSERT INTO session (token_hash, user_id, wallet_address, role, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(await sha256Hex(token), input.userId, input.walletAddress, input.role, now + SESSION_TTL_SECONDS, now)
    .run()
  return token
}

export async function findSessionUser(db: D1Database, token: string): Promise<SessionUser | null> {
  if (token === '' || token.length > 128) {
    return null
  }
  const row = await db
    .prepare(
      `SELECT s.user_id AS id, s.wallet_address AS walletAddress, s.role AS role
         FROM session s
         JOIN user u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'`,
    )
    .bind(await sha256Hex(token), nowSeconds())
    .first<SessionUser>()
  return row ?? null
}

export async function destroySession(db: D1Database, token: string): Promise<void> {
  await db.prepare('DELETE FROM session WHERE token_hash = ?').bind(await sha256Hex(token)).run()
}

/** Housekeeping for the cron: expired sessions, consumed SIWE nonces, verification cooldowns. */
export async function purgeExpired(db: D1Database): Promise<void> {
  const now = nowSeconds()
  await db.batch([
    db.prepare('DELETE FROM session WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM used_siwe_nonce WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM verify_cooldown WHERE until <= ?').bind(now),
  ])
}
