import type { Child } from 'hono/jsx'
import type { SessionUser } from '../env'
import type { Locale, T } from '../i18n'
import { Head, Scripts } from './Head'
import { NoticeAlert, type Notice } from './Notice'

export type NavKey = 'certifications' | 'search' | 'wallet' | 'document-types' | 'verify'

type Props = {
  title: string
  active?: NavKey
  locale: Locale
  t: T
  user: SessionUser | null
  notice?: Notice | null
  /** Page scripts from /public/js. Inline scripts are blocked by the CSP. */
  scripts?: string[]
  children: Child
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

function NavItem({ href, icon, label, active }: { href: string; icon: string; label: string; active: boolean }) {
  return (
    <li class="nav-item">
      <a class={`nav-link${active ? ' active' : ''}`} href={href}>
        <span class="nav-link-icon d-md-none d-lg-inline-block">
          <i class={`ti ${icon}`}></i>
        </span>
        <span class="nav-link-title">{label}</span>
      </a>
    </li>
  )
}

export function Layout({ title, active, locale, t, user, notice, scripts = [], children }: Props) {
  return (
    <html lang={locale} data-bs-theme="dark">
      <Head title={title} />
      <body class="bc-theme-dark">
        <div class="page bc-page-layout">
          <aside class="navbar navbar-vertical navbar-expand-lg navbar-dark bc-sidebar">
            <div class="container-fluid">
              <button
                class="navbar-toggler"
                type="button"
                data-bs-toggle="collapse"
                data-bs-target="#bc-sidebar-menu"
                aria-controls="bc-sidebar-menu"
                aria-expanded="false"
                aria-label={t('Toggle navigation')}
              >
                <span class="navbar-toggler-icon"></span>
              </button>

              <a class="navbar-brand navbar-brand-autodark bc-brand" href="/">
                <img src="/img/blockcert-mark.svg" alt={t('BlockCert logo')} />
                <span>BLOCKCERT</span>
              </a>

              <div class="collapse navbar-collapse" id="bc-sidebar-menu">
                <ul class="navbar-nav pt-lg-3">
                  {user && (
                    <>
                      <NavItem href="/certifications" icon="ti-layout-dashboard" label={t('Dashboard')} active={active === 'certifications'} />
                      <NavItem href="/certifications/search" icon="ti-search" label={t('Search')} active={active === 'search'} />
                      <NavItem href="/wallet" icon="ti-wallet" label={t('Wallets')} active={active === 'wallet'} />
                      <NavItem href="/document-types" icon="ti-file-description" label={t('Document types')} active={active === 'document-types'} />
                    </>
                  )}
                  <NavItem href="/verify" icon="ti-shield-check" label={t('Verify')} active={active === 'verify'} />
                </ul>

                <div class="bc-sidebar-footer mt-auto pt-3 w-100">
                  {user ? (
                    <>
                      <div class="bc-user-chip mb-3" title={user.walletAddress}>
                        <i class="ti ti-wallet"></i>
                        <span>{shortAddress(user.walletAddress)}</span>
                      </div>
                      <form method="post" action="/logout" class="d-grid">
                        <button type="submit" class="btn btn-outline-secondary btn-sm">
                          <i class="ti ti-logout-2 me-1"></i>
                          {t('Logout')}
                        </button>
                      </form>
                    </>
                  ) : (
                    <a href="/login" class="btn btn-primary btn-sm w-100">
                      <i class="ti ti-login-2 me-1"></i>
                      {t('Sign in')}
                    </a>
                  )}
                </div>
              </div>
            </div>
          </aside>

          <div class="page-wrapper">
            <header class="navbar navbar-expand-md d-none d-lg-flex bc-topbar">
              <div class="container-xl">
                <h2 class="mb-0 h4">{title}</h2>
              </div>
            </header>

            <div class="page-body">
              <main class="container-xl py-4 py-md-5">
                {notice && <NoticeAlert notice={notice} t={t} />}
                <div class="bc-content-stack">{children}</div>
              </main>
            </div>
          </div>
        </div>
        <Scripts scripts={scripts} />
      </body>
    </html>
  )
}
