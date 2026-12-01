import { Hono } from 'hono'
import type { AppEnv } from '../env'
import { translator } from '../i18n'
import { requireUser } from '../middleware/session'
import { disconnectWallet, listWallets, setPrimaryWallet } from '../services/accounts'
import { audit } from '../services/audit'
import { idParam } from '../validation'
import { noticeFromQuery } from '../views/Notice'
import { WalletPage } from '../views/WalletPage'
import { clientIp, renderPage, validate } from './helpers'

/**
 * Wallet management. Linking a new wallet goes through SIWE (/auth/verify while signed in).
 * Every action is scoped to the session user (record-level access): foreign ids give 404.
 */
export const walletRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get('/', async (c) => {
    const user = c.get('user')!
    const locale = c.get('locale')
    const wallets = await listWallets(c.env.DB, user.id)
    return renderPage(c, 
      <WalletPage locale={locale} t={translator(locale)} user={user} wallets={wallets} notice={noticeFromQuery(c.req.query('notice'))} />,
    )
  })

  .post('/:id/primary', validate('param', idParam), async (c) => {
    const user = c.get('user')!
    const { id } = c.req.valid('param')
    if (!(await setPrimaryWallet(c.env.DB, user.id, id))) {
      return c.notFound()
    }
    await audit(c.env.DB, { userId: user.id, action: 'wallet.set_primary', entityType: 'user_wallet', entityId: id, ipAddress: clientIp(c) })
    return c.redirect('/wallet?notice=primary_updated')
  })

  .post('/:id/disconnect', validate('param', idParam), async (c) => {
    const user = c.get('user')!
    const { id } = c.req.valid('param')
    const result = await disconnectWallet(c.env.DB, user.id, id, user.walletAddress)
    if (!result.ok) {
      return result.reason === 'not_found' ? c.notFound() : c.redirect(`/wallet?notice=${result.reason}`)
    }
    await audit(c.env.DB, {
      userId: user.id,
      action: 'wallet.disconnected',
      entityType: 'user_wallet',
      entityId: id,
      details: { address: result.address },
      ipAddress: clientIp(c),
    })
    return c.redirect('/wallet?notice=wallet_disconnected')
  })
