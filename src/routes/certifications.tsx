import { Hono } from 'hono'
import { chainsFromEnv, enabledChains } from '../chains'
import type { AppEnv } from '../env'
import { documentTypeName, t, translator } from '../i18n'
import { nowSeconds } from '../lib/time'
import { findDueTxForRequest, processTx } from '../jobs/receiptMonitor'
import { requireUser } from '../middleware/session'
import {
  attestationData,
  availableDocumentTypes,
  createRequest,
  deleteRequest,
  findRequest,
  listRequests,
  SEARCH_PAGE_SIZE,
  searchRequests,
  prepareTx,
  primaryWallet,
  submitTx,
} from '../services/certifications'
import { createCertificationSchema, idParam, searchSchema, submitTxSchema } from '../validation'
import { CertificationsPage } from '../views/CertificationsPage'
import { noticeFromQuery } from '../views/Notice'
import { SearchPage } from '../views/SearchPage'
import { clientIp, jsonError, renderPage, validate } from './helpers'

/**
 * Certification flow (SIP-005). The file never reaches the server.
 *   GET  /certifications             dashboard
 *   POST /certifications             hash + title + type + chain -> request 'awaiting_user_tx'
 *   POST /certifications/:id/tx      unsigned certify() tx + chain params for the wallet
 *   POST /certifications/:id/submit  tx hash -> 'pending_confirmation'
 *   POST /certifications/:id/check   on-demand receipt check (same logic as the cron, SIP-006)
 *   POST /certifications/:id/delete  only if not confirmed
 *   GET  /certifications/:id/attestation  data + translated labels for the PDF built in the browser
 * Every action is scoped to the session user: foreign ids give 404.
 */
/** Unix seconds at 00:00 UTC of a validated YYYY-MM-DD day (dates are shown in UTC). */
function utcDayStart(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) / 1000
}

export const certificationRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get('/', async (c) => {
    const user = c.get('user')!
    const locale = c.get('locale')
    const db = c.env.DB
    const chains = chainsFromEnv(c.env)
    const [requests, documentTypes, wallet] = await Promise.all([
      listRequests(db, user.id),
      availableDocumentTypes(db, user.id),
      primaryWallet(db, user.id),
    ])
    return renderPage(
      c,
      <CertificationsPage
        locale={locale}
        t={translator(locale)}
        user={user}
        requests={requests}
        documentTypes={documentTypes}
        chains={chains}
        enabledChains={enabledChains(chains)}
        primaryWallet={wallet?.address ?? null}
        notice={noticeFromQuery(c.req.query('notice'))}
      />,
    )
  })

  // Search (SIP-014): GET form, filters validated; invalid values are not echoed back.
  .get('/search', async (c) => {
    const user = c.get('user')!
    const locale = c.get('locale')
    const db = c.env.DB
    const parsed = searchSchema.safeParse(c.req.query())
    const documentTypes = await availableDocumentTypes(db, user.id)
    const page = (props: Omit<Parameters<typeof SearchPage>[0], 'locale' | 't' | 'user' | 'documentTypes' | 'chains'>) =>
      renderPage(
        c,
        <SearchPage locale={locale} t={translator(locale)} user={user} documentTypes={documentTypes} chains={chainsFromEnv(c.env)} {...props} />,
      )
    if (!parsed.success) {
      return page({ form: {}, invalid: true, result: null })
    }
    const { q, type, status, chain, hash, from, to } = parsed.data
    const current = parsed.data.page ?? 1
    const { rows, total } = await searchRequests(db, user.id, {
      q,
      documentTypeId: type,
      status,
      chainId: chain,
      hash,
      createdFrom: from === undefined ? undefined : utcDayStart(from),
      createdUntil: to === undefined ? undefined : utcDayStart(to) + 24 * 60 * 60,
      page: current,
    })
    return page({
      form: { q, type, status, chain, hash, from, to },
      invalid: false,
      result: { rows, total, page: current, pages: Math.max(1, Math.ceil(total / SEARCH_PAGE_SIZE)) },
    })
  })

  .post('/', validate('json', createCertificationSchema), async (c) => {
    const result = await createRequest(c.env, c.get('user')!.id, c.req.valid('json'), clientIp(c))
    if (!result.ok && 'requestId' in result) {
      const message =
        result.reason === 'already_certified'
          ? 'This document is already certified by this wallet: see your existing certification.'
          : 'A certification of this document is already waiting for confirmation.'
      return c.json({ ok: false, error: t(c.get('locale'), message), existingRequestId: result.requestId }, 409)
    }
    if (!result.ok) {
      const messages = {
        chain_not_enabled: 'This blockchain is not available.',
        no_wallet: 'Link a wallet before certifying.',
        invalid_document_type: 'Invalid document type.',
      } as const
      return jsonError(c, messages[result.reason], 422)
    }
    return c.json({ ok: true, requestId: result.requestId, deduplicated: result.deduplicated })
  })

  .post('/:id/tx', validate('param', idParam), async (c) => {
    let result: Awaited<ReturnType<typeof prepareTx>>
    try {
      result = await prepareTx(c.env, c.get('user')!.id, c.req.valid('param').id, clientIp(c))
    } catch (error) {
      console.error('prepare tx: RPC failure', String(error))
      return jsonError(c, 'The blockchain node is not reachable. Please try again later.', 502)
    }
    if (!result.ok) {
      switch (result.reason) {
        case 'not_found':
          return c.notFound()
        case 'not_awaiting_tx':
          return jsonError(c, 'This request already has a transaction.', 409)
        case 'chain_not_enabled':
          return jsonError(c, 'This blockchain is not available.', 422)
        case 'registry_changed':
          return jsonError(c, 'The certification contract has changed: delete this request and create a new one.', 409)
        case 'already_certified':
          return jsonError(c, 'This document is already certified by this wallet: see your existing certification.', 409)
        case 'already_pending':
          return jsonError(c, 'A certification of this document is already waiting for confirmation.', 409)
      }
    }
    if ('recovered' in result) {
      return c.json({ ok: true, recovered: true })
    }
    return c.json({ ok: true, chain: result.chain, tx: result.tx })
  })

  .post('/:id/submit', validate('param', idParam), validate('json', submitTxSchema), async (c) => {
    const user = c.get('user')!
    const result = await submitTx(c.env.DB, user.id, c.req.valid('param').id, c.req.valid('json').txHash, clientIp(c))
    if (!result.ok) {
      switch (result.reason) {
        case 'not_found':
          return c.notFound()
        case 'not_awaiting_tx':
          return jsonError(c, 'This request already has a transaction.', 409)
        case 'tx_already_used':
          return jsonError(c, 'This transaction is already linked to another request.', 409)
      }
    }
    return c.json({ ok: true })
  })

  .post('/:id/check', validate('param', idParam), async (c) => {
    const user = c.get('user')!
    const id = c.req.valid('param').id
    // Only when due: the backoff in next_check_at also limits RPC calls from the browser.
    const due = await findDueTxForRequest(c.env.DB, id, user.id, nowSeconds())
    if (due !== null) {
      await processTx(c.env, due)
    }
    const request = await findRequest(c.env.DB, user.id, id)
    if (request === null) {
      return c.notFound()
    }
    return c.json({ ok: true, status: request.status })
  })

  .get('/:id/attestation', validate('param', idParam), async (c) => {
    let result: Awaited<ReturnType<typeof attestationData>>
    try {
      result = await attestationData(c.env, c.get('user')!.id, c.req.valid('param').id, new URL(c.req.url).origin)
    } catch (error) {
      console.error('attestation: RPC failure', String(error))
      return jsonError(c, 'The blockchain node is not reachable. Please try again later.', 502)
    }
    if (!result.ok) {
      switch (result.reason) {
        case 'not_found':
          return c.notFound()
        case 'not_confirmed':
          return jsonError(c, 'The attestation is available only for confirmed certifications.', 409)
        case 'chain_not_enabled':
          return jsonError(c, 'This blockchain is not available.', 422)
        case 'not_on_chain':
          return jsonError(c, 'The certification contract does not confirm this certification.', 409)
      }
    }
    const locale = c.get('locale')
    const tr = (message: string, params?: Record<string, string | number>) => t(locale, message, params)
    // All PDF texts come from the catalog (English source, Italian translation).
    const labels = {
      title: tr('Blockchain certification attestation'),
      subtitle: tr('Proof of existence and integrity of a document'),
      sectionDocument: tr('Document'),
      documentTitle: tr('Title'),
      documentType: tr('Document type'),
      fingerprint: tr('SHA-256 fingerprint'),
      sectionCertification: tr('Certification'),
      certifiedAt: tr('Date and time (block)'),
      certificationId: tr('Certification number'),
      certifier: tr('Certifying wallet'),
      sectionBlockchain: tr('Blockchain record'),
      network: tr('Network'),
      contract: tr('Certification contract'),
      transaction: tr('Transaction'),
      block: tr('Block'),
      verifyTitle: tr('How to verify'),
      verifySteps: tr(
        'Scan the QR code or open the link, choose the original file and press Verify. The fingerprint is calculated on your device and compared with the blockchain.',
      ),
      noteTitle: tr('What this attestation certifies'),
      noteText: tr(
        'This attestation certifies that the document with the fingerprint above existed, unchanged, at the date and time of the block, and that it was registered by the wallet shown. The proof is the blockchain record: always verify it with the link.',
      ),
      generatedOn: tr('Generated on {date} by BlockCert.'),
      fileName: tr('blockcert-attestation'),
    }
    // System type names (e.g. "Generic") follow the interface language, like the labels.
    const { documentTypeIsSystem, ...data } = result.data
    const documentType = documentTypeName(translator(locale), { name: data.documentType, isSystem: documentTypeIsSystem })
    return c.json({ ok: true, locale, data: { ...data, documentType }, labels })
  })

  .post('/:id/delete', validate('param', idParam), async (c) => {
    const result = await deleteRequest(c.env.DB, c.get('user')!.id, c.req.valid('param').id, clientIp(c))
    if (!result.ok) {
      return result.reason === 'not_found' ? c.notFound() : c.redirect('/certifications?notice=request_confirmed')
    }
    return c.redirect('/certifications?notice=request_deleted')
  })
