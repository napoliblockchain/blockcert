import type { ChainConfig } from '../chains/types'
import type { SessionUser } from '../env'
import { documentTypeName, type Locale, type T } from '../i18n'
import type { DocumentTypeOption, RequestRow, RequestStatus } from '../services/certifications'
import { CertificationRows, certificationMessages, STATUS } from './CertificationList'
import { Layout } from './Layout'

/** Filters as typed in the form (already validated): echoed back into the fields. */
export type SearchForm = { q?: string; type?: number; status?: RequestStatus; chain?: string; hash?: string; from?: string; to?: string }

type Props = {
  locale: Locale
  t: T
  user: SessionUser
  form: SearchForm
  invalid: boolean
  documentTypes: DocumentTypeOption[]
  chains: ChainConfig[]
  result: { rows: RequestRow[]; total: number; page: number; pages: number } | null
}

/** Query string for a results page, keeping the current filters. */
function pageLink(form: SearchForm, page: number): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(form)) {
    if (value !== undefined) params.set(key, String(value))
  }
  if (page > 1) params.set('page', String(page))
  const query = params.toString()
  return `/certifications/search${query ? `?${query}` : ''}`
}

export function SearchPage({ locale, t, user, form, invalid, documentTypes, chains, result }: Props) {
  return (
    <Layout title={t('Search certifications')} active="search" locale={locale} t={t} user={user} scripts={['/js/certifications.js']}>
      <div data-cert {...certificationMessages(t)}>
        <div class="card mb-3">
          <form class="card-body" method="get" action="/certifications/search">
            <div class="row g-3">
              <div class="col-md-6 col-xl-4">
                <label class="form-label" for="search-q">
                  {t('Title')}
                </label>
                <input type="search" class="form-control" id="search-q" name="q" maxlength={255} value={form.q ?? ''} placeholder={t('Text contained in the title')} />
              </div>
              <div class="col-md-6 col-xl-4">
                <label class="form-label" for="search-type">
                  {t('Document type')}
                </label>
                <select class="form-select" id="search-type" name="type">
                  <option value="">{t('All types')}</option>
                  {documentTypes.map((type) => (
                    <option value={String(type.id)} selected={form.type === type.id}>
                      {documentTypeName(t, type)}
                    </option>
                  ))}
                </select>
              </div>
              <div class="col-md-6 col-xl-4">
                <label class="form-label" for="search-status">
                  {t('Status')}
                </label>
                <select class="form-select" id="search-status" name="status">
                  <option value="">{t('All statuses')}</option>
                  {(Object.keys(STATUS) as RequestStatus[]).map((status) => (
                    <option value={status} selected={form.status === status}>
                      {t(STATUS[status].label)}
                    </option>
                  ))}
                </select>
              </div>
              <div class="col-md-6 col-xl-4">
                <label class="form-label" for="search-chain">
                  {t('Blockchain')}
                </label>
                <select class="form-select" id="search-chain" name="chain">
                  <option value="">{t('All blockchains')}</option>
                  {chains.map((chain) => (
                    <option value={chain.id} selected={form.chain === chain.id}>
                      {chain.name}
                    </option>
                  ))}
                </select>
              </div>
              <div class="col-md-6 col-xl-4">
                <label class="form-label" for="search-from">
                  {t('From')}
                </label>
                <input type="date" class="form-control" id="search-from" name="from" value={form.from ?? ''} />
              </div>
              <div class="col-md-6 col-xl-4">
                <label class="form-label" for="search-to">
                  {t('To')}
                </label>
                <input type="date" class="form-control" id="search-to" name="to" value={form.to ?? ''} />
                <div class="form-hint">{t('Request date (UTC), both days included.')}</div>
              </div>
              <div class="col-12">
                <label class="form-label" for="search-hash">
                  {t('Fingerprint or transaction hash')}
                </label>
                <input type="search" class="form-control font-monospace" id="search-hash" name="hash" maxlength={66} value={form.hash ?? ''} autocomplete="off" spellcheck={false} />
              </div>
            </div>
            <div class="mt-3 btn-list">
              <button type="submit" class="btn btn-primary">
                <i class="ti ti-search me-1"></i>
                {t('Search')}
              </button>
              <a href="/certifications/search" class="btn btn-outline-secondary">
                {t('Clear filters')}
              </a>
            </div>
          </form>
        </div>

        {invalid && <div class="alert alert-danger">{t('Check the search filters: some values are not valid.')}</div>}

        {result && (
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">
                {result.total === 1 ? t('1 certification found') : t('{count} certifications found', { count: result.total })}
              </h3>
            </div>
            {result.rows.length === 0 ? (
              <div class="card-body text-secondary">{t('No certifications match the filters.')}</div>
            ) : (
              <CertificationRows t={t} user={user} requests={result.rows} chains={chains} />
            )}
            {result.pages > 1 && (
              <div class="card-footer d-flex align-items-center gap-2 flex-wrap">
                <span class="text-secondary small me-auto">{t('Page {page} of {pages}', { page: result.page, pages: result.pages })}</span>
                {result.page > 1 && (
                  <a class="btn btn-sm btn-outline-secondary" href={pageLink(form, result.page - 1)}>
                    <i class="ti ti-chevron-left"></i>
                    {t('Previous')}
                  </a>
                )}
                {result.page < result.pages && (
                  <a class="btn btn-sm btn-outline-secondary" href={pageLink(form, result.page + 1)}>
                    {t('Next')}
                    <i class="ti ti-chevron-right"></i>
                  </a>
                )}
              </div>
            )}
            <div class="card-footer small" data-cert-list-status role="status" aria-live="polite"></div>
          </div>
        )}
      </div>
    </Layout>
  )
}
