import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { beforeEach, describe, expect, it } from 'vitest'
import { app } from '../src/index'
import { createTestD1 } from './helpers/d1'

const OWN = 'https://blockcert.test'
const IP = '203.0.113.9'
const user = privateKeyToAccount(generatePrivateKey())
const ctx = { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext

describe('POST /auth/verify rate limit', () => {
  let db: ReturnType<typeof createTestD1>
  let env: Record<string, unknown>
  let allowed: boolean
  let keys: string[]

  beforeEach(() => {
    db = createTestD1()
    allowed = true
    keys = []
    env = {
      DB: db,
      CHAINS: [],
      DEFAULT_LOCALE: 'en',
      ADMIN_ADDRESSES: '',
      NONCE_SECRET: 's'.repeat(32),
      LOGIN_RATE_LIMITER: {
        limit: async ({ key }: { key: string }) => {
          keys.push(key)
          return { success: allowed }
        },
      },
    }
  })

  const post = (path: string, body: unknown, extra: Record<string, string> = {}) =>
    app.fetch(
      new Request(`${OWN}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: OWN, 'cf-connecting-ip': IP, ...extra },
        body: JSON.stringify(body),
      }),
      env as never,
      ctx,
    )
  const count = async (table: 'audit_log' | 'user') => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n
  const signedLogin = async (account = user) => {
    const { message } = (await (await post('/auth/nonce', { address: account.address, chainId: 2118 })).json()) as { message: string }
    return { message, signature: await account.signMessage({ message }) }
  }

  it('signs in under the limit, counting by IP', async () => {
    const response = await post('/auth/verify', await signedLogin())
    expect(response.status).toBe(200)
    expect(keys).toEqual([IP])
    expect(await count('user')).toBe(1)
  })

  it('over the limit answers 429 and writes nothing, even with a valid signature', async () => {
    const login = await signedLogin()
    allowed = false
    const response = await post('/auth/verify', login)
    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('60')
    expect(await count('audit_log')).toBe(0)
    expect(await count('user')).toBe(0)
  })

  describe('Napay Wallet service credential (SIP-015)', () => {
    const TOKEN = 'w'.repeat(48)
    const bearer = (token: string) => ({ authorization: `Bearer ${token}` })
    const audits = async () =>
      (await db.prepare(`SELECT details FROM audit_log WHERE action IN ('auth.registered', 'auth.login')`).all<{ details: string }>()).results

    beforeEach(() => {
      env.NAPAY_WALLET_SERVICE_TOKEN = TOKEN
    })

    it('counts per signing address, not per IP, and marks the sign-in as coming from the wallet', async () => {
      const other = privateKeyToAccount(generatePrivateKey())
      expect((await post('/auth/verify', await signedLogin(), bearer(TOKEN))).status).toBe(200)
      expect((await post('/auth/verify', await signedLogin(other), bearer(TOKEN))).status).toBe(200)
      expect(keys).toEqual([`napay-wallet:${user.address.toLowerCase()}`, `napay-wallet:${other.address.toLowerCase()}`])
      expect((await audits()).every((row) => JSON.parse(row.details).client === 'napay-wallet')).toBe(true)
    })

    it('accepts the server-to-server call without an Origin header (JSON, not a form)', async () => {
      const login = await signedLogin()
      const response = await app.fetch(
        new Request(`${OWN}/auth/verify`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': IP, ...bearer(TOKEN) },
          body: JSON.stringify(login),
        }),
        env as never,
        ctx,
      )
      expect(response.status).toBe(200)
      expect(response.headers.get('set-cookie')).toMatch(/HttpOnly/i)
    })

    it('still checks the signature: a valid credential does not sign anyone in', async () => {
      const login = await signedLogin()
      const forged = { message: login.message, signature: await privateKeyToAccount(generatePrivateKey()).signMessage({ message: login.message }) }
      expect((await post('/auth/verify', forged, bearer(TOKEN))).status).toBe(401)
      expect(await count('user')).toBe(0)
    })

    it('over the per-address limit answers 429', async () => {
      const login = await signedLogin()
      allowed = false
      expect((await post('/auth/verify', login, bearer(TOKEN))).status).toBe(429)
      expect(await count('user')).toBe(0)
    })

    it('rejects a wrong credential with 401, counted per IP, and signs no one in', async () => {
      const response = await post('/auth/verify', await signedLogin(), bearer('x'.repeat(48)))
      expect(response.status).toBe(401)
      expect(((await response.json()) as { error: string }).error).toBe('Invalid service credential.')
      expect(keys).toEqual([IP])
      expect(await count('user')).toBe(0)
      expect(await count('audit_log')).toBe(0)
    })

    it('rejects malformed authorization headers', async () => {
      for (const authorization of [`Basic ${TOKEN}`, `Bearer ${TOKEN} extra`, `bearer ${TOKEN}`, 'Bearer ']) {
        expect((await post('/auth/verify', await signedLogin(), { authorization })).status).toBe(401)
      }
      expect(await count('user')).toBe(0)
    })

    it('service off (secret unset or too short): any credential is rejected, plain sign-in unchanged', async () => {
      for (const secret of [undefined, 'short']) {
        env.NAPAY_WALLET_SERVICE_TOKEN = secret
        expect((await post('/auth/verify', await signedLogin(), bearer(TOKEN))).status).toBe(401)
      }
      expect(await count('user')).toBe(0)
      keys = []
      expect((await post('/auth/verify', await signedLogin())).status).toBe(200)
      expect(keys).toEqual([IP])
    })
  })
})
