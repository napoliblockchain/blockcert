import { Hono } from 'hono'
import type { AppEnv } from '../env'
import { systemTypeNames, translator } from '../i18n'
import { requireUser } from '../middleware/session'
import { createDocumentType, deleteDocumentType, listDocumentTypes, MAX_TYPES_PER_USER } from '../services/documentTypes'
import { documentTypeSchema, idParam } from '../validation'
import { DocumentTypesPage } from '../views/DocumentTypesPage'
import { noticeFromQuery } from '../views/Notice'
import { clientIp, renderPage, validate } from './helpers'

/**
 * Document types (SIP-008): system types (e.g. "Generic") are shared and read-only,
 * each user manages their own. Every action is scoped to the session user: foreign ids give 404.
 */
export const documentTypeRoutes = new Hono<AppEnv>()
  .use(requireUser)

  .get('/', async (c) => {
    const user = c.get('user')!
    const locale = c.get('locale')
    const types = await listDocumentTypes(c.env.DB, user.id)
    return renderPage(
      c,
      <DocumentTypesPage
        locale={locale}
        t={translator(locale)}
        user={user}
        types={types}
        maxTypes={MAX_TYPES_PER_USER}
        notice={noticeFromQuery(c.req.query('notice'))}
      />,
    )
  })

  .post('/', validate('form', documentTypeSchema), async (c) => {
    const user = c.get('user')!
    const { name } = c.req.valid('form')
    // System type names are shown translated: their translations are reserved too.
    const systemNames = (await listDocumentTypes(c.env.DB, user.id)).filter((type) => type.isSystem).flatMap((type) => systemTypeNames(type.name))
    const result = await createDocumentType(c.env.DB, { userId: user.id, name, reservedNames: systemNames, ipAddress: clientIp(c) })
    if (!result.ok) {
      return c.redirect(`/document-types?notice=${result.reason === 'duplicate' ? 'type_exists' : 'type_limit'}`)
    }
    return c.redirect('/document-types?notice=type_created')
  })

  .post('/:id/delete', validate('param', idParam), async (c) => {
    const user = c.get('user')!
    const { id } = c.req.valid('param')
    const result = await deleteDocumentType(c.env.DB, { userId: user.id, id, ipAddress: clientIp(c) })
    if (!result.ok) {
      return result.reason === 'not_found' ? c.notFound() : c.redirect('/document-types?notice=type_in_use')
    }
    return c.redirect('/document-types?notice=type_deleted')
  })
