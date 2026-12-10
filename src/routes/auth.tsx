import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { evmAdapter } from '../chains/evm/adapter'
import type { AppEnv } from '../env'
import { t, translator } from '../i18n'
import { nowSeconds } from '../lib/time'
import { consumeNonce, linkWallet, roleFor, signInOrRegister } from '../services/accounts'
import { audit } from '../services/audit'
import { createSession, destroySession, SESSION_COOKIE, SESSION_TTL_SECONDS } from '../services/session'
import { buildSiweMessage, verifySiweMessage, type SiweContext } from '../services/siwe'
import { loginLimitKey, walletServiceCredential } from '../services/walletService'
import { siweNonceSchema, siweVerifySchema } from '../validation'
import { LoginPage } from '../views/LoginPage'
import { clientIp, jsonError, renderPage, validate } from './helpers'

/** Domain and origin come from the request URL: a phishing site gets messages that we reject. */
function siweContext(c: Context<AppEnv>): SiweContext {
  const url = new URL(c.req.url)
  return { domain: url.host, origin: url.origin, secret: c.env.NONCE_SECRET ?? '', nowSeconds: nowSeconds() }
}

/**
 * Sign-In with Ethereum.
 *   POST /auth/nonce  -> EIP-4361 message to sign (nothing stored)
 *   POST /auth/verify -> anonymous: sign in / register; signed in: link the wallet to the account
 */
export const authRoutes = new Hono<AppEnv>()
  .get('/login', (c) => {
    if (c.get('user')) {
      return c.redirect('/certifications')
    }
    const locale = c.get('locale')
    return renderPage(c, <LoginPage locale={locale} t={translator(locale)} />)
  })

  .post('/auth/nonce', validate('json', siweNonceSchema), async (c) => {
    const { address, chainId } = c.req.valid('json')
    const normalized = evmAdapter.normalizeAddress(address)
    if (normalized === null) {
      return jsonError(c, 'Invalid wallet address.')
    }
    const statement = t(c.get('locale'), 'Sign in to BlockCert. This request does not send a transaction and costs no gas.')
    const message = await buildSiweMessage(siweContext(c), { address: normalized, chainId, statement })
    return c.json({ ok: true, message })
  })

  .post('/auth/verify', validate('json', siweVerifySchema), async (c) => {
    // Napay Wallet signs users in from its server (SIP-015): with its credential the limit counts per address.
    const service = await walletServiceCredential(c.req.header('authorization'), c.env.NAPAY_WALLET_SERVICE_TOKEN)
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown'
    // Before any work: a flood of bad signatures would fill the audit log. Wrong credentials count per IP.
    const { success } = await c.env.LOGIN_RATE_LIMITER.limit({ key: loginLimitKey(ip, service, c.req.valid('json').message) })
    if (!success) {
      c.header('Retry-After', '60')
      return jsonError(c, 'Too many sign-in attempts. Please wait a minute and try again.', 429)
    }
    if (service === 'invalid') {
      return jsonError(c, 'Invalid service credential.', 401)
    }
    const db = c.env.DB
    const verified = await verifySiweMessage(siweContext(c), c.req.valid('json'))
    if (verified === null) {
      await audit(db, { userId: c.get('user')?.id ?? null, action: 'auth.siwe_rejected', ipAddress: clientIp(c) })
      return jsonError(c, 'Signature verification failed.', 401)
    }
    if (!(await consumeNonce(db, verified.nonce, verified.nonceExpiresAt))) {
      return jsonError(c, 'This sign-in request was already used. Please try again.', 409)
    }

    const current = c.get('user')
    if (current !== null) {
      const result = await linkWallet(db, current.id, verified.address)
      if (!result.ok) {
        return jsonError(c, 'This wallet is already linked to another account.', 409)
      }
      if (result.linked) {
        await audit(db, {
          userId: current.id,
          action: 'wallet.linked',
          entityType: 'user_wallet',
          details: { address: verified.address, chain_id: verified.chainId },
          ipAddress: clientIp(c),
        })
      }
      return c.json({ ok: true, redirect: `/wallet?notice=${result.linked ? 'wallet_linked' : 'wallet_already_linked'}` })
    }

    const result = await signInOrRegister(db, verified.address)
    if (!result.ok) {
      return jsonError(c, 'This account is disabled.', 403)
    }
    const role = roleFor(verified.address, c.env.ADMIN_ADDRESSES)
    const token = await createSession(db, { userId: result.userId, walletAddress: verified.address, role })
    setCookie(c, SESSION_COOKIE, token, {
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
      maxAge: SESSION_TTL_SECONDS,
    })
    await audit(db, {
      userId: result.userId,
      action: result.created ? 'auth.registered' : 'auth.login',
      entityType: 'user',
      entityId: result.userId,
      details: { address: verified.address, chain_id: verified.chainId, ...(service === 'valid' ? { client: 'napay-wallet' } : {}) },
      ipAddress: clientIp(c),
    })
    return c.json({ ok: true, redirect: '/certifications' })
  })

  .post('/logout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE)
    if (token) {
      await destroySession(c.env.DB, token)
    }
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true })
    const user = c.get('user')
    if (user) {
      await audit(c.env.DB, { userId: user.id, action: 'auth.logout', ipAddress: clientIp(c) })
    }
    return c.redirect('/login')
  })
