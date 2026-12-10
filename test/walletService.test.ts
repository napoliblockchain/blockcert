import { describe, expect, it } from 'vitest'
import { loginLimitKey, walletServiceCredential } from '../src/services/walletService'

const SECRET = 'k'.repeat(40)

describe('walletServiceCredential (SIP-015)', () => {
  it('no header: ordinary client', async () => {
    expect(await walletServiceCredential(undefined, SECRET)).toBe('none')
    expect(await walletServiceCredential('', SECRET)).toBe('none')
  })
  it('matching bearer token: valid', async () => {
    expect(await walletServiceCredential(`Bearer ${SECRET}`, SECRET)).toBe('valid')
  })
  it('different, longer, shorter or prefixed token: invalid', async () => {
    for (const token of ['k'.repeat(39), 'k'.repeat(41), `${SECRET}x`, 'K'.repeat(40)]) {
      expect(await walletServiceCredential(`Bearer ${token}`, SECRET)).toBe('invalid')
    }
  })
  it('service not configured or secret too short: invalid, never valid', async () => {
    expect(await walletServiceCredential(`Bearer ${SECRET}`, undefined)).toBe('invalid')
    expect(await walletServiceCredential('Bearer short', 'short')).toBe('invalid')
  })
  it('control characters or spaces in the token: invalid', async () => {
    expect(await walletServiceCredential(`Bearer ${SECRET}\n`, SECRET)).toBe('invalid')
    expect(await walletServiceCredential(`Bearer a b`, SECRET)).toBe('invalid')
  })
})

describe('loginLimitKey (SIP-015)', () => {
  const message = [
    'blockcert.test wants you to sign in with your Ethereum account:',
    '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01',
    '',
    'Sign in.',
    '',
    'URI: https://blockcert.test',
    'Version: 1',
    'Chain ID: 2118',
    'Nonce: abcdef0123456789',
    'Issued At: 2026-12-10T10:00:00.000Z',
  ].join('\n')
  it('per IP for ordinary clients and wrong credentials', () => {
    expect(loginLimitKey('203.0.113.9', 'none', message)).toBe('203.0.113.9')
    expect(loginLimitKey('203.0.113.9', 'invalid', message)).toBe('203.0.113.9')
  })
  it('per address (lower case) for the wallet service', () => {
    expect(loginLimitKey('203.0.113.9', 'valid', message)).toBe('napay-wallet:0xabcdef0123456789abcdef0123456789abcdef01')
  })
  it('unreadable message: one shared bucket, not the IP', () => {
    expect(loginLimitKey('203.0.113.9', 'valid', 'not a siwe message')).toBe('napay-wallet:unknown')
  })
})
