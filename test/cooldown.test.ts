import { describe, expect, it } from 'vitest'
import { clientKey, cooldownSeconds, DEFAULT_COOLDOWN_SECONDS } from '../src/services/cooldown'

describe('cooldownSeconds', () => {
  it('reads a valid configuration', () => {
    expect(cooldownSeconds(60)).toBe(60)
    expect(cooldownSeconds('30')).toBe(30)
  })
  it.each([undefined, null, 0, -5, 1.5, 'abc', 99999])('falls back to the default for %s', (raw) => {
    expect(cooldownSeconds(raw)).toBe(DEFAULT_COOLDOWN_SECONDS)
  })
})

describe('clientKey', () => {
  const secret = 's'.repeat(32)
  it('is a stable HMAC, never the raw IP', async () => {
    const key = await clientKey(secret, '203.0.113.7')
    expect(key).toMatch(/^[a-f0-9]{64}$/)
    expect(key).toBe(await clientKey(secret, '203.0.113.7'))
    expect(key).not.toContain('203.0.113.7')
  })
  it('differs per IP and per secret', async () => {
    expect(await clientKey(secret, '203.0.113.7')).not.toBe(await clientKey(secret, '203.0.113.8'))
    expect(await clientKey(secret, '203.0.113.7')).not.toBe(await clientKey('t'.repeat(32), '203.0.113.7'))
  })
  it('refuses a short secret', async () => {
    await expect(clientKey('short', '203.0.113.7')).rejects.toThrow()
  })
})
