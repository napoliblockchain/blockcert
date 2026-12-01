import { zValidator } from '@hono/zod-validator'
import type { Context, ValidationTargets } from 'hono'
import { html } from 'hono/html'
import type { Child } from 'hono/jsx'
import type { ZodType } from 'zod'
import type { AppEnv } from '../env'
import { isLocale, t } from '../i18n'

export function jsonError(c: Context<AppEnv>, message: string, status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 502 = 422) {
  return c.json({ ok: false, error: t(c.get('locale'), message) }, status)
}

/** zod validation with a generic 422: no schema internals leaked to the client. */
export function validate<Target extends keyof ValidationTargets, Schema extends ZodType>(target: Target, schema: Schema) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) {
      const locale = (c.var as { locale?: unknown }).locale
      return c.json({ ok: false, error: t(isLocale(locale) ? locale : 'en', 'Invalid request data.') }, 422)
    }
  })
}

/** Client IP for the audit log (set by Cloudflare). */
export function clientIp(c: Context<AppEnv>): string | null {
  return c.req.header('cf-connecting-ip') ?? null
}

/** Renders a full HTML page with doctype (without it browsers use quirks mode). */
export function renderPage(c: Context<AppEnv>, node: Child) {
  return c.html(html`<!DOCTYPE html>${node}`)
}
