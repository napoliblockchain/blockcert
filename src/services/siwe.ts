import { getAddress, isAddress, isHex, verifyMessage, type Hex } from 'viem'
import { createSiweMessage, parseSiweMessage, validateSiweMessage } from 'viem/siwe'

/**
 * Sign-In with Ethereum (EIP-4361).
 *
 * Nonces are stateless: random || expiry || HMAC(random, expiry, address).
 * Nothing is written to the database before a valid signature arrives,
 * so anonymous nonce requests cannot fill D1. A consumed nonce is recorded
 * in used_siwe_nonce by the caller to block replays.
 */

export const SIWE_TTL_SECONDS = 5 * 60
const RAND_HEX = 32
const EXP_HEX = 8
const MAC_HEX = 64
export const SIWE_NONCE_LENGTH = RAND_HEX + EXP_HEX + MAC_HEX

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  if (secret.length < 32) {
    throw new Error('NONCE_SECRET must be at least 32 characters')
  }
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
}

function macPayload(rand: string, exp: string, address: string): Uint8Array {
  return new TextEncoder().encode(`${rand}${exp}${address.toLowerCase()}`)
}

export async function issueNonce(secret: string, address: string, nowSeconds: number) {
  const rand = bytesToHex(crypto.getRandomValues(new Uint8Array(RAND_HEX / 2)))
  const expiresAt = nowSeconds + SIWE_TTL_SECONDS
  const exp = expiresAt.toString(16).padStart(EXP_HEX, '0')
  const mac = await crypto.subtle.sign('HMAC', await hmacKey(secret), macPayload(rand, exp, address))
  return { nonce: `${rand}${exp}${bytesToHex(new Uint8Array(mac))}`, expiresAt }
}

/** Returns the nonce expiry if the nonce was issued by us, for this address, and is not expired. */
export async function checkNonce(secret: string, nonce: string, address: string, nowSeconds: number): Promise<number | null> {
  if (nonce.length !== SIWE_NONCE_LENGTH || !/^[a-f0-9]+$/.test(nonce)) {
    return null
  }
  const rand = nonce.slice(0, RAND_HEX)
  const exp = nonce.slice(RAND_HEX, RAND_HEX + EXP_HEX)
  const mac = nonce.slice(RAND_HEX + EXP_HEX)
  // crypto.subtle.verify is constant-time.
  const valid = await crypto.subtle.verify('HMAC', await hmacKey(secret), hexToBytes(mac), macPayload(rand, exp, address))
  const expiresAt = parseInt(exp, 16)
  return valid && expiresAt > nowSeconds ? expiresAt : null
}

export type SiweContext = {
  /** Host (with port) the user is on, e.g. "blockcert.example" — anti-phishing binding. */
  domain: string
  /** Origin, e.g. "https://blockcert.example". */
  origin: string
  secret: string
  nowSeconds: number
}

export async function buildSiweMessage(
  ctx: SiweContext,
  input: { address: string; chainId: number; statement: string },
): Promise<string> {
  if (!isAddress(input.address)) {
    throw new Error('Invalid address')
  }
  const { nonce, expiresAt } = await issueNonce(ctx.secret, input.address, ctx.nowSeconds)
  return createSiweMessage({
    domain: ctx.domain,
    address: getAddress(input.address),
    statement: input.statement,
    uri: ctx.origin,
    version: '1',
    chainId: input.chainId,
    nonce,
    issuedAt: new Date(ctx.nowSeconds * 1000),
    expirationTime: new Date(expiresAt * 1000),
  })
}

export type SiweVerified = {
  address: string
  chainId: number
  nonce: string
  nonceExpiresAt: number
}

/** Full server-side check. Returns null on any failure (fail secure). */
export async function verifySiweMessage(
  ctx: SiweContext,
  input: { message: string; signature: string },
): Promise<SiweVerified | null> {
  let fields: ReturnType<typeof parseSiweMessage>
  try {
    fields = parseSiweMessage(input.message)
  } catch {
    return null
  }
  const { address, nonce, chainId, uri, version, expirationTime } = fields
  if (!address || !nonce || !chainId || !expirationTime || version !== '1' || uri !== ctx.origin) {
    return null
  }
  if (!validateSiweMessage({ message: fields, domain: ctx.domain, time: new Date(ctx.nowSeconds * 1000) })) {
    return null
  }

  const nonceExpiresAt = await checkNonce(ctx.secret, nonce, address, ctx.nowSeconds)
  if (nonceExpiresAt === null) {
    return null
  }

  if (!isHex(input.signature)) {
    return null
  }
  let valid = false
  try {
    // EOA signature, recovered locally (no RPC).
    valid = await verifyMessage({ address, message: input.message, signature: input.signature as Hex })
  } catch {
    valid = false
  }
  if (!valid) {
    return null
  }

  return { address: address.toLowerCase(), chainId, nonce, nonceExpiresAt }
}
