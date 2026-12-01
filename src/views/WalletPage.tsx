import type { SessionUser } from '../env'
import type { Locale, T } from '../i18n'
import type { Wallet } from '../services/accounts'
import { Layout } from './Layout'
import type { Notice } from './Notice'
import { SiweButton } from './SiweButton'

type Props = { locale: Locale; t: T; user: SessionUser; wallets: Wallet[]; notice: Notice | null }

function formatDate(seconds: number): string {
  return `${new Date(seconds * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

export function WalletPage({ locale, t, user, wallets, notice }: Props) {
  return (
    <Layout title={t('Wallets')} active="wallet" locale={locale} t={t} user={user} notice={notice} scripts={['/js/siwe.js']}>
      <div class="row g-3">
        <div class="col-lg-8">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">{t('Linked wallets')}</h3>
            </div>
            <div class="list-group list-group-flush">
              {wallets.map((wallet) => (
                <div class="list-group-item bc-request">
                  <div class="bc-request-main">
                    <code class="text-break">{wallet.address}</code>
                    <div class="mt-1">
                      {wallet.isPrimary && <span class="badge bg-green-lt me-1">{t('Primary')}</span>}
                      {wallet.address === user.walletAddress && <span class="badge bg-blue-lt me-1">{t('Current session')}</span>}
                      {wallet.label && <span class="text-secondary">{wallet.label}</span>}
                    </div>
                    <div class="text-secondary small mt-1">
                      {t('Verified')}: {formatDate(wallet.verifiedAt)}
                    </div>
                  </div>
                  <div class="bc-request-actions btn-list">
                    {!wallet.isPrimary && (
                      <form method="post" action={`/wallet/${wallet.id}/primary`}>
                        <button type="submit" class="btn btn-sm btn-outline-primary">
                          {t('Set as primary')}
                        </button>
                      </form>
                    )}
                    <form method="post" action={`/wallet/${wallet.id}/disconnect`}>
                      <button type="submit" class="btn btn-sm btn-outline-danger">
                        {t('Disconnect')}
                      </button>
                    </form>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div class="col-lg-4">
          <div class="card">
            <div class="card-body">
              <h3 class="card-title">{t('Link another wallet')}</h3>
              <p class="text-secondary">
                {t('A second wallet lets you sign in even if you lose access to the first one.')}
              </p>
              <SiweButton
                t={t}
                label={t('Link wallet')}
                hint={t('Switch to the other account in your wallet first, then sign.')}
              />
            </div>
          </div>
        </div>
      </div>
    </Layout>
  )
}
