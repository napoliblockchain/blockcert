import { z } from 'zod'

/**
 * Server-side input contract. Client-side checks are UX only.
 * Addresses are normalized/validated again by the chain adapter.
 */
const sha256Hex = z.string().regex(/^[a-f0-9]{64}$/)
const txHash = z.string().regex(/^0x[a-f0-9]{64}$/)
const caip2ChainId = z.string().regex(/^[a-z0-9-]{3,8}:[a-zA-Z0-9-_]{1,32}$/)
const address = z.string().trim().min(1).max(128)
const positiveId = z.coerce.number().int().positive()

export const idParam = z.object({ id: positiveId })

/** SIWE step 1: the wallet asks for a message to sign. */
export const siweNonceSchema = z.object({
  address,
  chainId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
})

/** SIWE step 2: signed message. Login if anonymous, wallet link if signed in. */
export const siweVerifySchema = z.object({
  message: z.string().min(1).max(2000),
  signature: z.string().regex(/^0x[a-fA-F0-9]+$/).max(1024),
})

/** The browser sends only the hash: the file never leaves the user's device. */
export const createCertificationSchema = z.object({
  title: z.string().trim().min(1).max(255),
  documentTypeId: positiveId,
  documentHash: sha256Hex,
  chainId: caip2ChainId,
})

export const submitTxSchema = z.object({ txHash })

export const verifySchema = z.object({
  documentHash: sha256Hex,
  chainId: caip2ChainId,
  txHash,
})

/** Type name: 1-120 characters, no control or invisible formatting characters. */
export const documentTypeSchema = z.object({
  name: z.string().trim().min(1).max(120).regex(/^[^\p{C}]+$/u),
})

/** Empty or blank form fields (GET search form) count as "no filter". */
const optional = <Schema extends z.ZodType>(schema: Schema) =>
  z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? undefined : value), schema.optional())

/** A real calendar day (2026-02-30 is refused). */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`)
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
  })

/** Search of the user's certifications (SIP-014), from the query string. */
export const searchSchema = z.object({
  q: optional(z.string().trim().min(1).max(255)),
  type: optional(positiveId),
  status: optional(z.enum(['awaiting_user_tx', 'pending_confirmation', 'confirmed', 'failed'])),
  chain: optional(caip2ChainId),
  // Document fingerprint or tx hash, with or without 0x, any case.
  hash: optional(
    z
      .string()
      .trim()
      .regex(/^(0x)?[a-fA-F0-9]{64}$/)
      .transform((value) => value.toLowerCase().replace(/^0x/, '')),
  ),
  // Request date range (UTC days, both included): YYYY-MM-DD as sent by <input type="date">.
  from: optional(isoDate),
  to: optional(isoDate),
  page: optional(z.coerce.number().int().min(1).max(1000)),
}).refine((filters) => filters.from === undefined || filters.to === undefined || filters.from <= filters.to)
