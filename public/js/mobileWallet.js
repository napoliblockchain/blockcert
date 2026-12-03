/** Phone helpers for the sign-in page (SIP-002). */

/** iPadOS reports itself as a Mac: the touch points tell them apart. */
export function isPhone({ userAgent = '', maxTouchPoints = 0 }) {
  return /Android|iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

/** MetaMask deep link: opens the site in the app's browser, or the store page if the app is missing. */
export function metamaskLink(host) {
  return `https://link.metamask.io/dapp/${host}`
}
