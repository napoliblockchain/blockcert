import { privateKeyToAccount } from 'viem/accounts'
import { describe, expect, it } from 'vitest'
import { buildSiweMessage, checkNonce, issueNonce, SIWE_TTL_SECONDS, verifySiweMessage, type SiweContext } from '../src/services/siwe'

// Well-known Anvil/Hardhat test keys. Never hold real funds.
const alice = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80')
const bob = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d')

const now = 1_800_000_000
const ctx: SiweContext = {
  domain: 'blockcert.test',
  origin: 'https://blockcert.test',
  secret: 's'.repeat(32),
  nowSeconds: now,
}
const statement = 'Sign in to BlockCert.'

async function signedLogin(overrides: Partial<SiweContext> = {}) {
  const message = await buildSiweMessage({ ...ctx, ...overrides }, { address: alice.address, chainId: 1, statement })
  const signature = await alice.signMessage({ message })
  return { message, signature }
}

describe('SIWE nonce', () => {
  it('accepts its own nonce for the same address', async () => {
    const { nonce, expiresAt } = await issueNonce(ctx.secret, alice.address, now)
    expect(nonce).toMatch(/^[a-f0-9]{104}$/)
    expect(await checkNonce(ctx.secret, nonce, alice.address, now)).toBe(expiresAt)
  })
  it('is bound to the address', async () => {
    const { nonce } = await issueNonce(ctx.secret, alice.address, now)
    expect(await checkNonce(ctx.secret, nonce, bob.address, now)).toBeNull()
  })
  it('expires', async () => {
    const { nonce } = await issueNonce(ctx.secret, alice.address, now)
    expect(await checkNonce(ctx.secret, nonce, alice.address, now + SIWE_TTL_SECONDS)).toBeNull()
  })
  it('rejects tampering and other secrets', async () => {
    const { nonce } = await issueNonce(ctx.secret, alice.address, now)
    const tampered = nonce.slice(0, 32) + 'ffffffff' + nonce.slice(40)
    expect(await checkNonce(ctx.secret, tampered, alice.address, now)).toBeNull()
    expect(await checkNonce('x'.repeat(32), nonce, alice.address, now)).toBeNull()
    expect(await checkNonce(ctx.secret, 'abc', alice.address, now)).toBeNull()
  })
  it('refuses a short secret', async () => {
    await expect(issueNonce('short', alice.address, now)).rejects.toThrow()
  })
})

describe('SIWE message verification', () => {
  it('accepts a valid signed message', async () => {
    const { message, signature } = await signedLogin()
    const result = await verifySiweMessage(ctx, { message, signature })
    expect(result?.address).toBe(alice.address.toLowerCase())
    expect(result?.chainId).toBe(1)
  })
  it('rejects a message for another domain (phishing site)', async () => {
    const { message, signature } = await signedLogin({ domain: 'evil.test', origin: 'https://evil.test' })
    expect(await verifySiweMessage(ctx, { message, signature })).toBeNull()
  })
  it('rejects a signature by another wallet', async () => {
    const { message } = await signedLogin()
    const signature = await bob.signMessage({ message })
    expect(await verifySiweMessage(ctx, { message, signature })).toBeNull()
  })
  it('rejects an expired message', async () => {
    const { message, signature } = await signedLogin()
    expect(await verifySiweMessage({ ...ctx, nowSeconds: now + SIWE_TTL_SECONDS + 1 }, { message, signature })).toBeNull()
  })
  it('rejects a modified message', async () => {
    const { message, signature } = await signedLogin()
    expect(await verifySiweMessage(ctx, { message: message.replace('Chain ID: 1', 'Chain ID: 2'), signature })).toBeNull()
  })
  it('rejects a message whose nonce was not issued by us', async () => {
    const forged = (await signedLogin()).message.replace(/Nonce: [a-f0-9]+/, `Nonce: ${'a'.repeat(104)}`)
    const signature = await alice.signMessage({ message: forged })
    expect(await verifySiweMessage(ctx, { message: forged, signature })).toBeNull()
  })
  it('rejects garbage', async () => {
    expect(await verifySiweMessage(ctx, { message: 'hello', signature: '0x00' })).toBeNull()
  })
})
