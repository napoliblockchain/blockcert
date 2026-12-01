import type { Locale } from './i18n'

/** Secrets set with `wrangler secret put` (prod) or `.dev.vars` (local). */
export type Secrets = {
  /** HMAC key for SIWE nonces (>= 32 chars). */
  NONCE_SECRET?: string
  /** One RPC URL per chain (name = rpcSecret in CHAINS). */
  RPC_URL_TTS?: string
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
