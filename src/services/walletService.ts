import { parseSiweMessage } from 'viem/siwe'

/**
 * Napay Wallet as a trusted service (SIP-015, step B1).
 *
 * The wallet server signs users in on their behalf (the user's browser signs the SIWE message), so all its
 * requests come from one IP. With its secret credential the sign-in limit counts per wallet address instead
 * of per IP. Nothing else changes: the signature, nonce and session checks are the same as for MetaMask.
 * The credential is a Worker secret, never a header carrying an IP.
 */

/** Minimum length of NAPAY_WALLET_SERVICE_TOKEN; shorter values disable the service (fail secure). */
export const WALLET_SERVICE_TOKEN_MIN_LENGTH = 32

export type WalletServiceCredential = 'none' | 'valid' | 'invalid'

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
}

/** Compares fixed-length digests: the time does not depend on where the values differ. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([digest(a), digest(b)])
  let diff = 0
  for (let i = 0; i < x.length; i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  }
  return diff === 0
}

/**
 * Reads `Authorization: Bearer <token>`. No header: an ordinary client. A header that does not match the
 * configured secret, or any header while the service is not configured, is invalid: never a silent
 * fallback to the per-IP behaviour.
 */
export async function walletServiceCredential(
  authorization: string | undefined,
  secret: string | undefined,
): Promise<WalletServiceCredential> {
  if (authorization === undefined || authorization === '') {
    return 'none'
  }
  const token = /^Bearer ([\x21-\x7e]{1,256})$/.exec(authorization)?.[1]
  if (token === undefined || secret === undefined || secret.length < WALLET_SERVICE_TOKEN_MIN_LENGTH) {
    return 'invalid'
  }
  return (await sameSecret(token, secret)) ? 'valid' : 'invalid'
}

/**
 * Sign-in limit key. Per IP for ordinary clients; per claimed address for the wallet service. The address
 * is only a counter key: the signature is verified afterwards as usual.
 */
export function loginLimitKey(ip: string, credential: WalletServiceCredential, message: string): string {
  if (credential !== 'valid') {
    return ip
  }
  try {
    const address = parseSiweMessage(message).address
    return address ? `napay-wallet:${address.toLowerCase()}` : 'napay-wallet:unknown'
  } catch {
    return 'napay-wallet:unknown'
  }
}
