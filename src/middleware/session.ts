import { getCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../env'
import { t } from '../i18n'
import { findSessionUser, SESSION_COOKIE } from '../services/session'

/** Loads the current user (or null) from the session cookie. */
export const loadSession = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE) ?? ''
  c.set('user', token === '' ? null : await findSessionUser(c.env.DB, token))
  await next()
})

/** Denies access to anonymous users: 401 JSON for API calls, redirect for pages. */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get('user') === null) {
    if ((c.req.header('accept') ?? '').includes('application/json')) {
      return c.json({ ok: false, error: t(c.get('locale'), 'Authentication required.') }, 401)
    }
    return c.redirect('/login')
  }
  await next()
})

export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get('user')?.role !== 'admin') {
    return c.notFound()
  }
  await next()
})
