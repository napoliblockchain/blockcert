import type { T } from '../i18n'

/**
 * Wallet sign-in / link widget, driven by /js/siwe.js.
 * Translated messages are passed as data-* attributes (no strings hardcoded in JS).
 */
export function SiweButton({ t, label, hint }: { t: T; label: string; hint?: string }) {
  return (
    <div
      data-siwe
      data-msg-no-wallet={t('No Ethereum wallet found. Install MetaMask or open this page in a wallet browser.')}
      data-msg-rejected={t('Request rejected in the wallet.')}
      data-msg-connecting={t('Connecting to the wallet…')}
      data-msg-signing={t('Confirm the signature in your wallet…')}
      data-msg-failed={t('Sign-in failed. Please try again.')}
    >
      <button type="button" class="btn btn-primary w-100" data-siwe-button>
        <i class="ti ti-wallet me-2"></i>
        {label}
      </button>
      {hint && <div class="form-hint mt-2">{hint}</div>}
      <div class="mt-3 small" data-siwe-status role="status" aria-live="polite"></div>
    </div>
  )
}
