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

  const post = (path: string, body: unknown) =>
    app.fetch(
      new Request(`${OWN}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: OWN, 'cf-connecting-ip': IP },
        body: JSON.stringify(body),
      }),
      env as never,
      ctx,
    )
  const count = async (table: 'audit_log' | 'user') => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n
  const signedLogin = async () => {
    const { message } = (await (await post('/auth/nonce', { address: user.address, chainId: 2118 })).json()) as { message: string }
    return { message, signature: await user.signMessage({ message }) }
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
})
