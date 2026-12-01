import { explorerTxLink } from '../chains/registry'
import type { ChainConfig } from '../chains/types'
import type { SessionUser } from '../env'
import { documentTypeName, type T } from '../i18n'
import type { RequestRow, RequestStatus } from '../services/certifications'
import { shortAddress } from './Layout'

/**
 * Certification rows shared by the dashboard and the search page (SIP-014).
 * The buttons are wired by /js/certifications.js, which reads its messages from the
 * data-msg-* attributes of the [data-cert] container (see certificationMessages).
 */

export const STATUS: Record<RequestStatus, { label: string; badge: string }> = {
  awaiting_user_tx: { label: 'Waiting for the transaction', badge: 'bg-yellow-lt' },
  pending_confirmation: { label: 'Waiting for confirmation', badge: 'bg-blue-lt' },
  confirmed: { label: 'Certified', badge: 'bg-green-lt' },
  failed: { label: 'Failed', badge: 'bg-red-lt' },
}

/** Allowlisted failure reasons (stored as codes by the receipt monitor). */
const FAILURE: Record<string, string> = {
  reverted: 'The transaction was reverted on the blockchain.',
  wrong_sender: 'The transaction was not sent by the wallet of this request.',
  wrong_contract: 'The transaction was not sent to the certification contract.',
  wrong_document: 'The transaction certifies a different document.',
  expired: 'The transaction was not found on the blockchain in time.',
  already_certified: 'This document is already certified by this wallet in another transaction.',
}

function shortHash(value: string): string {
  return `${value.slice(0, 10)}…${value.slice(-6)}`
}

/** Public, shareable verification link: chain + tx only (the recipient has the file). */
function verifyLink(chainId: string, txHash: string): string {
  return `/verify?${new URLSearchParams({ chain: chainId, tx: txHash }).toString()}`
}

function formatDate(seconds: number): string {
  return `${new Date(seconds * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

/** Translated messages for /js/certifications.js, spread on the [data-cert] container. */
export function certificationMessages(t: T): Record<string, string> {
  return {
    'data-msg-no-wallet': t('No Ethereum wallet found. Install MetaMask or open this page in a wallet browser.'),
    'data-msg-rejected': t('Request rejected in the wallet.'),
    'data-msg-failed': t('Something went wrong. Please try again.'),
    'data-msg-hashing': t('Calculating the fingerprint…'),
    'data-msg-no-file': t('Choose a document first.'),
    'data-msg-no-title': t('Enter a title.'),
    'data-msg-creating': t('Creating the request…'),
    'data-msg-switching': t('Switching the wallet to the right blockchain…'),
    'data-msg-signing': t('Confirm the transaction in your wallet…'),
    'data-msg-saving': t('Saving the transaction…'),
    'data-msg-wrong-account': t('Select the account {address} in your wallet, then try again.'),
    'data-msg-copied': t('Link copied.'),
    'data-msg-generating': t('Generating the PDF attestation…'),
    'data-msg-saved-later': t('The transaction was sent but could not be saved yet: it will be saved automatically when you reload the page.'),
    'data-msg-updating-network': t('Your wallet uses another node for this blockchain: confirm the network update in your wallet…'),
    'data-msg-wrong-node': t('Your wallet is connected to a node where the certification contract does not exist. In the wallet network settings select the correct RPC for this blockchain.'),
  }
}

/** List rows instead of a table: content wraps, no horizontal scrolling. */
export function CertificationRows({ t, user, requests, chains }: { t: T; user: SessionUser; requests: RequestRow[]; chains: ChainConfig[] }) {
  const chainById = new Map(chains.map((chain) => [chain.id, chain]))
  return (
    <div class="list-group list-group-flush">
      {requests.map((request) => {
        const chain = chainById.get(request.chainId)
        const status = STATUS[request.status]
        return (
          <div
            class="list-group-item bc-request"
            data-request={String(request.id)}
            data-check={request.status === 'pending_confirmation' ? '1' : undefined}
          >
            <div class="bc-request-main">
              <div class="fw-semibold text-break">{request.title}</div>
              <div class="text-secondary small">
                {documentTypeName(t, { name: request.documentType, isSystem: request.documentTypeIsSystem === 1 })} · {chain?.name ?? request.chainId} · {formatDate(request.createdAt)}
              </div>
              <code class="small" title={request.documentHash}>
                {shortHash(request.documentHash)}
              </code>
              {request.walletAddress !== user.walletAddress && (
                <div class="text-secondary small">
                  {t('Wallet')}: {shortAddress(request.walletAddress)}
                </div>
              )}
            </div>
            <div class="bc-request-status">
              <span class={`badge ${status.badge}`}>{t(status.label)}</span>
              {request.status === 'failed' && request.error && (
                <div class="text-danger small mt-1">{t(FAILURE[request.error] ?? 'Unknown error.')}</div>
              )}
              {request.txHash && (
                <div class="small mt-1">
                  {chain ? (
                    <a href={explorerTxLink(chain, request.txHash)} target="_blank" rel="noopener noreferrer">
                      {shortHash(request.txHash)}
                    </a>
                  ) : (
                    <code>{shortHash(request.txHash)}</code>
                  )}
                </div>
              )}
              {request.status === 'confirmed' && request.txHash && (
                <div class="small mt-1 d-flex gap-2 align-items-center">
                  <a href={verifyLink(request.chainId, request.txHash)}>{t('Verification link')}</a>
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost-secondary py-0 px-1"
                    title={t('Copy link')}
                    aria-label={t('Copy link')}
                    data-copy-link={verifyLink(request.chainId, request.txHash)}
                  >
                    <i class="ti ti-copy"></i>
                  </button>
                </div>
              )}
              {request.status === 'confirmed' && request.txHash && (
                <button type="button" class="btn btn-sm btn-outline-secondary mt-2" data-attestation={String(request.id)}>
                  <i class="ti ti-file-certificate me-1"></i>
                  {t('PDF attestation')}
                </button>
              )}
            </div>
            {request.status !== 'confirmed' && (
              <div class="bc-request-actions btn-list">
                {request.status === 'awaiting_user_tx' && (
                  <button type="button" class="btn btn-sm btn-primary" data-send-tx={String(request.id)}>
                    {t('Send transaction')}
                  </button>
                )}
                <form method="post" action={`/certifications/${request.id}/delete`}>
                  <button type="submit" class="btn btn-sm btn-outline-danger">
                    {t('Delete')}
                  </button>
                </form>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
