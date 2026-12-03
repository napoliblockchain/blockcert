/**
 * Sign-In with Ethereum widget (login and wallet linking).
 * Flow: eth_requestAccounts -> POST /auth/nonce -> personal_sign -> POST /auth/verify -> redirect.
 * Messages come from data-msg-* attributes (translated server-side).
 */
import { isPhone, metamaskLink } from './mobileWallet.js'

function toHexUtf8(text) {
  return '0x' + Array.from(new TextEncoder().encode(text), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.ok !== true) {
    throw new Error(typeof data.error === 'string' ? data.error : '')
  }
  return data
}

function setup(root) {
  const button = root.querySelector('[data-siwe-button]')
  const status = root.querySelector('[data-siwe-status]')
  const msg = root.dataset

  const show = (text, isError = false) => {
    status.textContent = text
    status.classList.toggle('text-danger', isError)
    status.classList.toggle('text-secondary', !isError)
  }

  button.addEventListener('click', async () => {
    const ethereum = window.ethereum
    if (!ethereum) {
      show(msg.msgNoWallet, true)
      return
    }
    button.disabled = true
    try {
      show(msg.msgConnecting)
      const [address] = await ethereum.request({ method: 'eth_requestAccounts' })
      const chainId = parseInt(await ethereum.request({ method: 'eth_chainId' }), 16)

      const { message } = await postJson('/auth/nonce', { address, chainId })

      show(msg.msgSigning)
      const signature = await ethereum.request({ method: 'personal_sign', params: [toHexUtf8(message), address] })

      const { redirect } = await postJson('/auth/verify', { message, signature })
      window.location.assign(redirect)
    } catch (error) {
      // 4001 = user rejected the request (EIP-1193).
      show(error && error.code === 4001 ? msg.msgRejected : (error && error.message) || msg.msgFailed, true)
      button.disabled = false
    }
  })
}

/** Phones: a normal browser has no wallet, so the button becomes a link that opens the site inside MetaMask. */
function setupOpenInWallet(root) {
  const link = root.querySelector('[data-siwe-open-wallet]')
  if (!link || !isPhone(navigator)) return
  const button = root.querySelector('[data-siwe-button]')
  link.href = metamaskLink(window.location.host)
  const update = () => {
    const hasWallet = Boolean(window.ethereum)
    button.classList.toggle('d-none', !hasWallet)
    link.classList.toggle('d-none', hasWallet)
  }
  update()
  // Wallet browsers may inject the provider after the page scripts.
  window.addEventListener('ethereum#initialized', update, { once: true })
}

document.querySelectorAll('[data-siwe]').forEach((root) => {
  setup(root)
  setupOpenInWallet(root)
})
