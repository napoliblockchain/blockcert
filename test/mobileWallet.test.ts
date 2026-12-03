import { describe, expect, it } from 'vitest'
import { isPhone, metamaskLink } from '../public/js/mobileWallet.js'

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15'

describe('mobile wallet link', () => {
  it.each([
    ['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15', 5, true],
    ['Android', 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36', 5, true],
    ['iPad (desktop user agent)', MAC, 5, true],
    ['Mac', MAC, 0, false],
    ['Linux', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36', 0, false],
  ])('%s', (_name, userAgent, maxTouchPoints, expected) => {
    expect(isPhone({ userAgent, maxTouchPoints })).toBe(expected)
  })
  it('opens this site in the MetaMask browser', () => {
    expect(metamaskLink('blockcert.test')).toBe('https://link.metamask.io/dapp/blockcert.test')
  })
})
