import type { SessionUser } from '../env'
import { documentTypeName, type Locale, type T } from '../i18n'
import type { DocumentTypeRow } from '../services/documentTypes'
import { Layout } from './Layout'
import type { Notice } from './Notice'

type Props = { locale: Locale; t: T; user: SessionUser; types: DocumentTypeRow[]; maxTypes: number; notice: Notice | null }

export function DocumentTypesPage({ locale, t, user, types, maxTypes, notice }: Props) {
  return (
    <Layout title={t('Document types')} active="document-types" locale={locale} t={t} user={user} notice={notice}>
      <div class="row g-3">
        <div class="col-lg-8">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">{t('Document types')}</h3>
            </div>
            <div class="list-group list-group-flush">
              {types.map((type) => (
                <div class="list-group-item bc-request">
                  <div class="bc-request-main">
                    <span class="fw-medium text-break">{documentTypeName(t, type)}</span>
                    {type.isSystem && <span class="badge bg-secondary-lt ms-2">{t('System')}</span>}
                    <div class="text-secondary small mt-1">
                      {type.documents === 0
                        ? t('Not used yet')
                        : type.documents === 1
                          ? t('Used by 1 document')
                          : t('Used by {count} documents', { count: type.documents })}
                    </div>
                  </div>
                  {!type.isSystem && type.documents === 0 && (
                    <div class="bc-request-actions btn-list">
                      <form method="post" action={`/document-types/${type.id}/delete`}>
                        <button type="submit" class="btn btn-sm btn-outline-danger">
                          {t('Delete')}
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div class="col-lg-4">
          <div class="card">
            <div class="card-body">
              <h3 class="card-title">{t('New document type')}</h3>
              <p class="text-secondary">
                {t('Types help you organise your certifications. They are saved only in BlockCert, not on the blockchain.')}
              </p>
              <form method="post" action="/document-types">
                <div class="mb-3">
                  <label class="form-label" for="type-name">
                    {t('Name')}
                  </label>
                  <input class="form-control" id="type-name" name="name" type="text" required maxlength={120} autocomplete="off" />
                  <div class="form-hint">{t('Up to {max} types, 120 characters each.', { max: maxTypes })}</div>
                </div>
                <button type="submit" class="btn btn-primary w-100">
                  <i class="ti ti-plus me-1"></i>
                  {t('Add type')}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  )
}
