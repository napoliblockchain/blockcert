import type { T } from '../i18n'

/**
 * One-shot messages after a redirect (?notice=<code>).
 * Only allowlisted codes are rendered: no user-controlled text reaches the page.
 */
const NOTICES = {
  wallet_linked: { type: 'success', message: 'Wallet linked to your account.' },
  wallet_already_linked: { type: 'info', message: 'This wallet is already linked to your account.' },
  primary_updated: { type: 'success', message: 'Primary wallet updated.' },
  wallet_disconnected: { type: 'success', message: 'Wallet disconnected.' },
  last_wallet: { type: 'danger', message: 'You cannot disconnect your only wallet: you would lose access to your account.' },
  in_use: { type: 'danger', message: 'This wallet is used by certification requests and cannot be disconnected.' },
  current_session_wallet: { type: 'danger', message: 'You are signed in with this wallet: sign in with another one to disconnect it.' },
  request_deleted: { type: 'success', message: 'Certification request deleted.' },
  certification_recovered: { type: 'info', message: 'This document was already certified by your wallet: the existing certification has been linked.' },
  request_confirmed: { type: 'danger', message: 'A certified request cannot be deleted: it is permanently on the blockchain.' },
  type_created: { type: 'success', message: 'Document type added.' },
  type_deleted: { type: 'success', message: 'Document type deleted.' },
  type_exists: { type: 'danger', message: 'A document type with this name already exists.' },
  type_limit: { type: 'danger', message: 'You have reached the maximum number of document types.' },
  type_in_use: { type: 'danger', message: 'This document type is used by your certifications and cannot be deleted.' },
} as const satisfies Record<string, { type: 'success' | 'info' | 'danger'; message: string }>

export type NoticeCode = keyof typeof NOTICES
export type Notice = (typeof NOTICES)[NoticeCode]

export function noticeFromQuery(code: string | undefined): Notice | null {
  return code !== undefined && Object.hasOwn(NOTICES, code) ? NOTICES[code as NoticeCode] : null
}

export function NoticeAlert({ notice, t }: { notice: Notice; t: T }) {
  return (
    <div class={`alert alert-${notice.type} mb-3 bc-animate-in`} role="alert">
      {t(notice.message)}
    </div>
  )
}
