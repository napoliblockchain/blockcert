import type { Locale } from './i18n'

/** Secrets set with `wrangler secret put` (prod) or `.dev.vars` (local). */
export type Secrets = {
  /** HMAC key for SIWE nonces (>= 32 chars). */
  NONCE_SECRET?: string
  /** One RPC URL per chain (name = rpcSecret in CHAINS). */
  RPC_URL_TTS?: string
  /**
   * Credential of the Napay Wallet server (SIP-015, >= 32 chars): `Authorization: Bearer <token>` on
   * /auth/verify counts the sign-in limit per address instead of per IP. Unset: the service is off.
   */
  NAPAY_WALLET_SERVICE_TOKEN?: string
}

export type Role = 'admin' | 'user'

export type SessionUser = {
  id: number
  /** Wallet used to sign in (lower-case). */
  walletAddress: string
  role: Role
}

export type AppEnv = {
  Bindings: CloudflareBindings & Secrets
  Variables: {
    user: SessionUser | null
    locale: Locale
  }
}
