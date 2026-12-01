import type { Role } from '../env'
import { nowSeconds } from '../lib/time'

/**
 * Wallet-based accounts. A wallet (namespace + address) belongs to exactly one user.
 * Every query that touches a user's data is filtered by user_id (record-level access).
 */

const NAMESPACE = 'eip155'

export type Wallet = {
  id: number
  address: string
  label: string | null
  isPrimary: boolean
  verifiedAt: number
  inUse: boolean
}

export function roleFor(address: string, adminAddresses: string | undefined): Role {
  const admins = (adminAddresses ?? '')
    .split(',')
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a !== '')
  return admins.includes(address.toLowerCase()) ? 'admin' : 'user'
}

/** Records a consumed SIWE nonce. Returns false if it was already used (replay). */
export async function consumeNonce(db: D1Database, nonce: string, expiresAt: number): Promise<boolean> {
  const result = await db
    .prepare('INSERT INTO used_siwe_nonce (nonce, expires_at) VALUES (?, ?) ON CONFLICT (nonce) DO NOTHING')
    .bind(nonce, expiresAt)
    .run()
  return result.meta.changes === 1
}

type WalletOwner = { userId: number; status: string }

async function findWalletOwner(db: D1Database, address: string): Promise<WalletOwner | null> {
  return db
    .prepare(
      `SELECT w.user_id AS userId, u.status AS status
         FROM user_wallet w JOIN user u ON u.id = w.user_id
        WHERE w.namespace = ? AND w.address = ?`,
    )
    .bind(NAMESPACE, address)
    .first<WalletOwner>()
}

export type SignInResult = { ok: true; userId: number; created: boolean } | { ok: false; reason: 'disabled' }

/** Signs in the wallet owner, or creates a new user with this wallet as primary. */
export async function signInOrRegister(db: D1Database, address: string): Promise<SignInResult> {
  const owner = await findWalletOwner(db, address)
  if (owner !== null) {
    return owner.status === 'active' ? { ok: true, userId: owner.userId, created: false } : { ok: false, reason: 'disabled' }
  }

  const now = nowSeconds()
  // D1 batch = one transaction: user and wallet are created together or not at all.
  const [userInsert] = await db.batch([
    db.prepare('INSERT INTO user (status, created_at, updated_at) VALUES (?, ?, ?) RETURNING id').bind('active', now, now),
    db
      .prepare(
        `INSERT INTO user_wallet (user_id, namespace, address, is_primary, verified_at, created_at, updated_at)
         VALUES (last_insert_rowid(), ?, ?, 1, ?, ?, ?)`,
      )
      .bind(NAMESPACE, address, now, now, now),
  ])
  const userId = (userInsert?.results?.[0] as { id?: number } | undefined)?.id
  if (typeof userId !== 'number') {
    throw new Error('User creation failed')
  }
  return { ok: true, userId, created: true }
}

export type LinkResult = { ok: true; linked: boolean } | { ok: false; reason: 'owned_by_other_user' }

/** Links a freshly verified wallet to the signed-in user. */
export async function linkWallet(db: D1Database, userId: number, address: string): Promise<LinkResult> {
  const owner = await findWalletOwner(db, address)
  if (owner !== null) {
    return owner.userId === userId ? { ok: true, linked: false } : { ok: false, reason: 'owned_by_other_user' }
  }
  const now = nowSeconds()
  await db
    .prepare(
      `INSERT INTO user_wallet (user_id, namespace, address, is_primary, verified_at, created_at, updated_at)
       VALUES (?, ?, ?, NOT EXISTS (SELECT 1 FROM user_wallet WHERE user_id = ?), ?, ?, ?)`,
    )
    .bind(userId, NAMESPACE, address, userId, now, now, now)
    .run()
  return { ok: true, linked: true }
}

export async function listWallets(db: D1Database, userId: number): Promise<Wallet[]> {
  const { results } = await db
    .prepare(
      `SELECT w.id, w.address, w.label, w.is_primary AS isPrimary, w.verified_at AS verifiedAt,
              EXISTS (SELECT 1 FROM certification_request r WHERE r.user_wallet_id = w.id) AS inUse
         FROM user_wallet w
        WHERE w.user_id = ?
        ORDER BY w.is_primary DESC, w.id DESC`,
    )
    .bind(userId)
    .all<Omit<Wallet, 'isPrimary' | 'inUse'> & { isPrimary: number; inUse: number }>()
  return results.map((w) => ({ ...w, isPrimary: w.isPrimary === 1, inUse: w.inUse === 1 }))
}

/** Returns false if the wallet does not belong to the user. */
export async function setPrimaryWallet(db: D1Database, userId: number, walletId: number): Promise<boolean> {
  const now = nowSeconds()
  const owned = await db.prepare('SELECT 1 FROM user_wallet WHERE id = ? AND user_id = ?').bind(walletId, userId).first()
  if (owned === null) {
    return false
  }
  await db.batch([
    db.prepare('UPDATE user_wallet SET is_primary = 0, updated_at = ? WHERE user_id = ? AND is_primary = 1').bind(now, userId),
    db.prepare('UPDATE user_wallet SET is_primary = 1, updated_at = ? WHERE id = ? AND user_id = ?').bind(now, walletId, userId),
  ])
  return true
}

export type DisconnectResult =
  | { ok: true; address: string }
  | { ok: false; reason: 'not_found' | 'last_wallet' | 'in_use' | 'current_session_wallet' }

/**
 * Removes a wallet. Refused when it is the user's last wallet (account lock-out),
 * when it is used by certification requests, or when it is the wallet of the current session.
 */
export async function disconnectWallet(
  db: D1Database,
  userId: number,
  walletId: number,
  sessionWallet: string,
): Promise<DisconnectResult> {
  const wallets = await listWallets(db, userId)
  const wallet = wallets.find((w) => w.id === walletId)
  if (wallet === undefined) {
    return { ok: false, reason: 'not_found' }
  }
  if (wallets.length <= 1) {
    return { ok: false, reason: 'last_wallet' }
  }
  if (wallet.inUse) {
    return { ok: false, reason: 'in_use' }
  }
  if (wallet.address === sessionWallet) {
    return { ok: false, reason: 'current_session_wallet' }
  }

  const now = nowSeconds()
  const statements = [db.prepare('DELETE FROM user_wallet WHERE id = ? AND user_id = ?').bind(walletId, userId)]
  if (wallet.isPrimary) {
    const next = wallets.find((w) => w.id !== walletId)
    if (next !== undefined) {
      statements.push(
        db.prepare('UPDATE user_wallet SET is_primary = 1, updated_at = ? WHERE id = ? AND user_id = ?').bind(now, next.id, userId),
      )
    }
  }
  await db.batch(statements)
  return { ok: true, address: wallet.address }
}
