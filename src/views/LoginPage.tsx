import type { Locale, T } from '../i18n'
import { Head, Scripts } from './Head'
import { SiweButton } from './SiweButton'

export function LoginPage({ locale, t }: { locale: Locale; t: T }) {
  return (
    <html lang={locale} data-bs-theme="dark">
      <Head title={t('Sign in')} />
      <body class="bc-theme-dark">
        <div class="bc-auth-wrap">
          <div class="bc-auth-grid">
            <section class="bc-auth-hero bc-animate-in">
              <div>
                <img src="/img/blockcert-logo.svg" class="bc-auth-logo mb-4" alt="BlockCert" />
                <h1 class="h2 mb-2">{t('Blockchain document certification')}</h1>
                <p class="bc-page-subtitle">
                  {t('Certify the fingerprint of your documents on blockchain. The file never leaves your device.')}
                </p>
              </div>
              <ul class="bc-auth-points mt-4">
                <li>
                  <i class="ti ti-circle-check"></i>
                  <span>{t('No password: your wallet is your account.')}</span>
                </li>
                <li>
                  <i class="ti ti-circle-check"></i>
                  <span>{t('Non-custodial: you sign every transaction yourself.')}</span>
                </li>
                <li>
                  <i class="ti ti-circle-check"></i>
                  <span>{t('Anyone can verify a certified document, without an account.')}</span>
                </li>
              </ul>
            </section>

            <section class="bc-auth-card bc-animate-in bc-delay-1">
              <h2 class="h3 mb-2">{t('Sign in')}</h2>
              <p class="text-secondary mb-4">
                {t('Sign a message with your wallet. It does not send a transaction and costs no gas.')}
              </p>
              <SiweButton t={t} label={t('Sign in with your wallet')} openInWallet />
              <hr class="my-4" />
              <a href="/verify" class="btn btn-outline-secondary w-100">
                <i class="ti ti-shield-check me-2"></i>
                {t('Verify a document')}
              </a>
            </section>
          </div>
        </div>
        <Scripts scripts={['/js/siwe.js']} />
      </body>
    </html>
  )
}
