import type { ChainConfig } from '../chains/types'
import type { SessionUser } from '../env'
import { documentTypeName, type Locale, type T } from '../i18n'
import type { DocumentTypeOption, RequestRow } from '../services/certifications'
import { CertificationRows, certificationMessages } from './CertificationList'
import { Layout } from './Layout'
import type { Notice } from './Notice'

type Props = {
  locale: Locale
  t: T
  user: SessionUser
  requests: RequestRow[]
  documentTypes: DocumentTypeOption[]
  chains: ChainConfig[]
  enabledChains: ChainConfig[]
  primaryWallet: string | null
  notice: Notice | null
}

function NewCertificationCard({ t, documentTypes, enabledChains, primaryWallet }: Pick<Props, 't' | 'documentTypes' | 'enabledChains' | 'primaryWallet'>) {
  if (enabledChains.length === 0) {
    return <div class="alert alert-warning">{t('No blockchain is available for certification at the moment.')}</div>
  }
  return (
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">{t('New certification')}</h3>
      </div>
      <form class="card-body" data-cert-form novalidate>
        <div class="mb-3">
          <label class="form-label" for="cert-file">
            {t('Document')}
          </label>
          <input type="file" class="form-control" id="cert-file" data-cert-file required />
          <div class="form-hint">{t('The file stays on your device: only its SHA-256 fingerprint is used.')}</div>
          <code class="d-block mt-2 text-break small" data-cert-hash></code>
        </div>
        <div class="mb-3">
          <label class="form-label" for="cert-title">
            {t('Title')}
          </label>
          <input type="text" class="form-control" id="cert-title" maxlength={255} required data-cert-title />
        </div>
        <div class="row g-3 mb-3">
          <div class="col-md-6">
            <label class="form-label" for="cert-type">
              {t('Document type')}
            </label>
            <select class="form-select" id="cert-type" data-cert-type>
              {documentTypes.map((type) => (
                <option value={String(type.id)}>{documentTypeName(t, type)}</option>
              ))}
            </select>
          </div>
          <div class="col-md-6">
            <label class="form-label" for="cert-chain">
              {t('Blockchain')}
            </label>
            <select class="form-select" id="cert-chain" data-cert-chain>
              {enabledChains.map((chain) => (
                <option value={chain.id}>{chain.name}</option>
              ))}
            </select>
          </div>
        </div>
        {primaryWallet && (
          <p class="text-secondary small mb-3">
            {t('Signing wallet')}: <code>{primaryWallet}</code>
          </p>
        )}
        <button type="submit" class="btn btn-primary" data-cert-submit>
          <i class="ti ti-certificate me-2"></i>
          {t('Certify')}
        </button>
        <div class="mt-3 small" data-cert-status role="status" aria-live="polite"></div>
      </form>
    </div>
  )
}

export function CertificationsPage(props: Props) {
  const { locale, t, user, requests, chains, notice } = props

  return (
    <Layout title={t('Dashboard')} active="certifications" locale={locale} t={t} user={user} notice={notice} scripts={['/js/certifications.js']}>
      <div
        data-cert
        {...certificationMessages(t)}
      >
        <div class="row g-3">
          <div class="col-lg-5">
            <NewCertificationCard {...props} />
          </div>
          <div class="col-lg-7">
            <div class="card">
              <div class="card-header">
                <h3 class="card-title">{t('Your certifications')}</h3>
              </div>
              {requests.length === 0 ? (
                <div class="card-body text-secondary">{t('No certifications yet.')}</div>
              ) : (
                <CertificationRows t={t} user={user} requests={requests} chains={chains} />
              )}
              <div class="card-footer small" data-cert-list-status role="status" aria-live="polite"></div>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  )
}
