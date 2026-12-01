/** SHA-256 as 64 lower-case hex chars, as produced by the browser (crypto.subtle). */
export function isSha256Hex(value: string): boolean {
  return /^[a-f0-9]{64}$/.test(value)
}

/** SHA-256 hex of a string. Used for session tokens, never for documents. */
export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** URL-safe random token. */
export function randomToken(bytes = 32): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes))
  return btoa(String.fromCharCode(...buf)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
