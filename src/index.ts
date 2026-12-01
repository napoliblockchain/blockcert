import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { trimTrailingSlash } from 'hono/trailing-slash'
import type { AppEnv } from './env'
import { t } from './i18n'
import { runReceiptMonitor } from './jobs/receiptMonitor'
import { detectLocale } from './middleware/locale'
import { csrfProtection, securityHeaders } from './middleware/security'
import { loadSession } from './middleware/session'
import { purgeExpired } from './services/session'
import { authRoutes } from './routes/auth'
import { certificationRoutes } from './routes/certifications'
import { chainRoutes } from './routes/chains'
import { documentTypeRoutes } from './routes/documentTypes'
import { rpcRoutes } from './routes/rpc'
import { verifyRoutes } from './routes/verify'
import { walletRoutes } from './routes/wallet'

const app = new Hono<AppEnv>()

app.use(securityHeaders)
app.use(trimTrailingSlash())
app.use(csrfProtection)
app.use(detectLocale)
app.use(loadSession)

app.get('/', (c) => c.redirect(c.get('user') ? '/certifications' : '/login'))
app.route('/', authRoutes)
app.route('/api/chains', chainRoutes)
app.route('/wallet', walletRoutes)
app.route('/certifications', certificationRoutes)
app.route('/verify', verifyRoutes)
app.route('/document-types', documentTypeRoutes)
app.route('/rpc', rpcRoutes)

app.notFound((c) => c.json({ ok: false, error: t(c.get('locale') ?? 'en', 'Page not found.') }, 404))

// Fail secure: log details server-side, return a generic message.
app.onError((err, c) => {
  // Expected HTTP errors (e.g. 403 from CSRF) keep their status.
  if (err instanceof HTTPException) {
    return err.getResponse()
  }
  console.error('unhandled error', err)
  return c.json({ ok: false, error: t(c.get('locale') ?? 'en', 'An unexpected error occurred.') }, 500)
})

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(Promise.all([runReceiptMonitor(env), purgeExpired(env.DB)]))
  },
} satisfies ExportedHandler<AppEnv['Bindings']>

export { app }
