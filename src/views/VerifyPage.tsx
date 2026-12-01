import type { ChainConfig } from '../chains/types'
import type { SessionUser } from '../env'
import type { Locale, T } from '../i18n'
import { Layout } from './Layout'

type Props = {
  locale: Locale
  t: T
  user: SessionUser | null
  chains: ChainConfig[]
  prefillChain: string | null
  prefillTx: string | null
}

/** Public verification page. The result is rendered by /js/verify.js with textContent only. */
export function VerifyPage({ locale, t, user, chains, prefillChain, prefillTx }: Props) {
  return (
    <Layout title={t('Verify a document')} active="verify" locale={locale} t={t} user={user} scripts={['/js/verify.js']}>
      <div
        class="row g-3"
        data-verify
        data-msg-hashing={t('Calculating the fingerprint…')}
        data-msg-checking={t('Checking the blockchain…')}
        data-msg-wait={t('New check in {seconds} s')}
        data-msg-no-file={t('Choose the document to verify.')}
        data-msg-bad-tx={t('Enter a valid transaction hash (0x followed by 64 hexadecimal characters).')}
        data-msg-failed={t('Something went wrong. Please try again.')}
        data-msg-verified={t('Authentic: this document is certified on the blockchain.')}
        data-msg-certified-in-other-tx={t('Authentic: this transaction failed, but the same wallet certified this document in another transaction.')}
        data-label-original-tx={t('Certifying transaction')}
        data-msg-different-document={t('Not matching: this transaction certifies a different document.')}
        data-msg-not-a-certification={t('This transaction is not a document certification.')}
        data-msg-reverted={t('This transaction failed on the blockchain: nothing was certified.')}
        data-msg-not-registered={t('The certification contract does not confirm this certification.')}
        data-msg-pending={t('The transaction is not confirmed yet. Try again in a few seconds.')}
        data-msg-tx-not-found={t('Transaction not found on this blockchain.')}
        data-label-certifier={t('Certified by (wallet)')}
        data-label-date={t('Certified on')}
        data-label-id={t('Certification number')}
        data-label-block={t('Block')}
        data-label-chain={t('Blockchain')}
        data-label-file-hash={t('Fingerprint of your file')}
        data-label-certified-hash={t('Fingerprint in the transaction')}
        data-label-explorer={t('View the transaction')}
      >
        <div class="col-lg-5">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">{t('Verify a document')}</h3>
            </div>
            {chains.length === 0 ? (
              <div class="card-body">
                <div class="alert alert-warning mb-0">{t('No blockchain is available at the moment.')}</div>
              </div>
            ) : (
              <form class="card-body" data-verify-form novalidate>
                <p class="text-secondary">
                  {t('Anyone can check a certified document, without an account. The file stays on your device: only its SHA-256 fingerprint is compared with the blockchain.')}
                </p>
                <div class="mb-3">
                  <label class="form-label" for="verify-file">
                    {t('Document')}
                  </label>
                  <input type="file" class="form-control" id="verify-file" data-verify-file required />
                  <code class="d-block mt-2 text-break small" data-verify-hash></code>
                </div>
                <div class="mb-3">
                  <label class="form-label" for="verify-chain">
                    {t('Blockchain')}
                  </label>
                  <select class="form-select" id="verify-chain" data-verify-chain>
                    {chains.map((chain) => (
                      <option value={chain.id} selected={chain.id === prefillChain}>
                        {chain.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div class="mb-3">
                  <label class="form-label" for="verify-tx">
                    {t('Transaction hash')}
                  </label>
                  <input
                    type="text"
                    class="form-control font-monospace"
                    id="verify-tx"
                    placeholder="0x…"
                    maxlength={66}
                    autocomplete="off"
                    spellcheck={false}
                    value={prefillTx ?? ''}
                    data-verify-tx
                    required
                  />
                  <div class="form-hint">{t('You find it in the verification link or certificate you received.')}</div>
                </div>
                <button type="submit" class="btn btn-primary" data-verify-submit>
                  <i class="ti ti-shield-check me-2"></i>
                  <span data-verify-label>{t('Verify')}</span>
                </button>
                <div class="mt-3 small" data-verify-status role="status" aria-live="polite"></div>
              </form>
            )}
          </div>
        </div>
        <div class="col-lg-7">
          <div class="card d-none" data-verify-result>
            <div class="card-body">
              <div class="alert mb-3" data-verify-verdict role="alert"></div>
              <dl class="row mb-0" data-verify-details></dl>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  )
}
