import { getCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../env'
import { isLocale, type Locale } from '../i18n'

/** Locale from "lang" cookie, then Accept-Language, then DEFAULT_LOCALE. */
export const detectLocale = createMiddleware<AppEnv>(async (c, next) => {
  const fromCookie = getCookie(c, 'lang')
  const fromHeader = (c.req.header('accept-language') ?? '').slice(0, 2).toLowerCase()
  const fallback = c.env.DEFAULT_LOCALE
  const locale: Locale = isLocale(fromCookie) ? fromCookie : isLocale(fromHeader) ? fromHeader : isLocale(fallback) ? fallback : 'en'
  c.set('locale', locale)
  await next()
})
