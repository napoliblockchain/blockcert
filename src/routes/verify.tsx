import { Hono } from 'hono'
import { chainsFromEnv, enabledChains, findEnabledChain } from '../chains'
import type { AppEnv } from '../env'
import { t, translator } from '../i18n'
import { claimCooldown, clientKey, cooldownSeconds } from '../services/cooldown'
import { FINAL_VERDICTS, verifyOnChain, type VerificationResult } from '../services/verification'
import { verifySchema } from '../validation'
import { VerifyPage } from '../views/VerifyPage'
import { jsonError, renderPage, validate } from './helpers'

const TX_HASH = /^0x[a-f0-9]{64}$/
const CACHE_TTL_SECONDS = 24 * 60 * 60
/** Bump when the verdict logic changes: cached results of the old logic are ignored. */
const CACHE_VERSION = 'v2'

/**
 * Public verification (SIP-007), no login.
 *   GET  /verify?chain=<caip2>&tx=<hash>  page, optionally prefilled (shareable link)
 *   POST /verify                          { documentHash, chainId, txHash } -> verdict
 * Only on-chain data is returned, never database records. One verification per client every
 * VERIFY_COOLDOWN_SECONDS (429 + Retry-After), plus a per-IP rate limit; final verdicts are
 * cached (a confirmed tx does not change).
 */
export const verifyRoutes = new Hono<AppEnv>()
  .get('/', (c) => {
    const locale = c.get('locale')
    const chains = enabledChains(chainsFromEnv(c.env))
    // Prefill only with values that pass validation (the page never echoes raw input).
    const chainParam = c.req.query('chain')
    const txParam = (c.req.query('tx') ?? '').toLowerCase()
    return renderPage(
      c,
      <VerifyPage
        locale={locale}
        t={translator(locale)}
        user={c.get('user')}
        chains={chains}
        prefillChain={chains.some((chain) => chain.id === chainParam) ? (chainParam as string) : null}
        prefillTx={TX_HASH.test(txParam) ? txParam : null}
      />,
    )
  })

  .post('/', validate('json', verifySchema), async (c) => {
    const locale = c.get('locale')
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown'
    const { success } = await c.env.VERIFY_RATE_LIMITER.limit({ key: ip })
    if (!success) {
      return jsonError(c, 'Too many verifications. Please wait a minute and try again.', 429)
    }

    const input = c.req.valid('json')
    // Invalid input and unknown chains do not start the cooldown (nothing was checked).
    if (findEnabledChain(input.chainId, chainsFromEnv(c.env)) === null) {
      return jsonError(c, 'This blockchain is not available.', 422)
    }

    // One verification per client every N seconds (server-side, atomic).
    const claim = await claimCooldown(
      c.env.DB,
      await clientKey(c.env.NONCE_SECRET ?? '', ip),
      cooldownSeconds(c.env.VERIFY_COOLDOWN_SECONDS),
    )
    if (!claim.ok) {
      c.header('Retry-After', String(claim.retryAfter))
      return c.json(
        {
          ok: false,
          error: t(locale, 'Please wait {seconds} seconds before a new verification.', { seconds: claim.retryAfter }),
          retryAfter: claim.retryAfter,
        },
        429,
      )
    }
    const cooldown = claim.seconds

    const cacheKey = new Request(`${new URL(c.req.url).origin}/__verify-cache/${CACHE_VERSION}/${input.chainId}/${input.txHash}/${input.documentHash}`)
    const cache = caches.default
    const cached = await cache.match(cacheKey)
    if (cached) {
      return c.json({ ok: true, ...((await cached.json()) as VerificationResult), cached: true, cooldown })
    }

    let outcome: Awaited<ReturnType<typeof verifyOnChain>>
    try {
      outcome = await verifyOnChain(c.env, input)
    } catch (error) {
      console.error('verify: RPC failure', String(error))
      return c.json({ ok: false, error: t(locale, 'The blockchain node is not reachable. Please try again later.'), retryAfter: cooldown }, 502)
    }
    if (!outcome.ok) {
      return jsonError(c, 'This blockchain is not available.', 422)
    }

    if (FINAL_VERDICTS.has(outcome.result.verdict)) {
      const response = new Response(JSON.stringify(outcome.result), {
        headers: { 'content-type': 'application/json', 'cache-control': `max-age=${CACHE_TTL_SECONDS}` },
      })
      c.executionCtx.waitUntil(cache.put(cacheKey, response))
    }
    return c.json({ ok: true, ...outcome.result, cached: false, cooldown })
  })
