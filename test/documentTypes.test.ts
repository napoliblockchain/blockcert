import { beforeEach, describe, expect, it } from 'vitest'
import { documentTypeName, systemTypeNames, t } from '../src/i18n'
import { createDocumentType, deleteDocumentType, listDocumentTypes, MAX_TYPES_PER_USER } from '../src/services/documentTypes'
import { documentTypeSchema } from '../src/validation'
import { createTestD1 } from './helpers/d1'

let db: D1Database
const reservedNames = systemTypeNames('Generic')

async function addUser(): Promise<number> {
  const row = await db.prepare("INSERT INTO user (status, created_at, updated_at) VALUES ('active', 0, 0) RETURNING id").first<{ id: number }>()
  return row!.id
}
const create = (userId: number, name: string) => createDocumentType(db, { userId, name, reservedNames, ipAddress: null })
const remove = (userId: number, id: number) => deleteDocumentType(db, { userId, id, ipAddress: null })
async function addDocument(userId: number, typeId: number): Promise<void> {
  await db
    .prepare('INSERT INTO document (user_id, document_type_id, title, hash_sha256, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)')
    .bind(userId, typeId, 'Doc', 'a'.repeat(64))
    .run()
}

beforeEach(() => {
  db = createTestD1()
})

describe('listDocumentTypes', () => {
  it('shows the system type first, then only the user\'s own types', async () => {
    const alice = await addUser()
    const bob = await addUser()
    await create(alice, 'Invoice')
    await create(alice, 'contract')
    await create(bob, 'Bob type')
    const types = await listDocumentTypes(db, alice)
    expect(types.map((type) => [type.name, type.isSystem])).toEqual([
      ['Generic', true],
      ['contract', false],
      ['Invoice', false],
    ])
  })

  it('counts only the user\'s documents', async () => {
    const alice = await addUser()
    const bob = await addUser()
    await addDocument(alice, 1)
    await addDocument(bob, 1)
    await addDocument(bob, 1)
    expect((await listDocumentTypes(db, alice))[0]).toMatchObject({ name: 'Generic', documents: 1 })
  })
})

describe('createDocumentType', () => {
  it('creates a type and writes the audit log', async () => {
    const alice = await addUser()
    const result = await create(alice, 'Invoice')
    expect(result.ok).toBe(true)
    const log = await db.prepare("SELECT action, details FROM audit_log WHERE action = 'document_type.created'").first<{ details: string }>()
    expect(JSON.parse(log!.details)).toEqual({ name: 'Invoice' })
  })

  it.each(['Invoice', 'INVOICE', 'invoice'])('refuses a duplicate ignoring case (%s)', async (name) => {
    const alice = await addUser()
    await create(alice, 'Invoice')
    expect(await create(alice, name)).toEqual({ ok: false, reason: 'duplicate' })
  })

  it('lets two users use the same name', async () => {
    const alice = await addUser()
    const bob = await addUser()
    expect((await create(alice, 'Invoice')).ok).toBe(true)
    expect((await create(bob, 'Invoice')).ok).toBe(true)
  })

  it.each(['Generic', 'generic', 'Generico', 'GENERICO'])('refuses a system type name or its translation (%s)', async (name) => {
    const alice = await addUser()
    expect(await create(alice, name)).toEqual({ ok: false, reason: 'duplicate' })
  })

  it('refuses the system name even without reserved translations (checked in SQL)', async () => {
    const alice = await addUser()
    expect(await createDocumentType(db, { userId: alice, name: 'GENERIC', reservedNames: [], ipAddress: null })).toEqual({ ok: false, reason: 'duplicate' })
  })

  it(`stops at ${MAX_TYPES_PER_USER} types per user`, async () => {
    const alice = await addUser()
    for (let i = 0; i < MAX_TYPES_PER_USER; i++) expect((await create(alice, `Type ${i}`)).ok).toBe(true)
    expect(await create(alice, 'One more')).toEqual({ ok: false, reason: 'limit' })
    const bob = await addUser()
    expect((await create(bob, 'One more')).ok).toBe(true)
  })
})

describe('deleteDocumentType', () => {
  it('deletes an unused own type', async () => {
    const alice = await addUser()
    const created = await create(alice, 'Invoice')
    if (!created.ok) throw new Error('setup')
    expect(await remove(alice, created.id)).toEqual({ ok: true })
    expect((await listDocumentTypes(db, alice)).map((type) => type.name)).toEqual(['Generic'])
    expect(await db.prepare("SELECT 1 AS found FROM audit_log WHERE action = 'document_type.deleted'").first()).not.toBeNull()
  })

  it('refuses a type used by a document', async () => {
    const alice = await addUser()
    const created = await create(alice, 'Invoice')
    if (!created.ok) throw new Error('setup')
    await addDocument(alice, created.id)
    expect(await remove(alice, created.id)).toEqual({ ok: false, reason: 'in_use' })
  })

  it('treats another user\'s type, the system type and unknown ids as not found', async () => {
    const alice = await addUser()
    const bob = await addUser()
    const created = await create(bob, 'Bob type')
    if (!created.ok) throw new Error('setup')
    expect(await remove(alice, created.id)).toEqual({ ok: false, reason: 'not_found' })
    expect(await remove(alice, 1)).toEqual({ ok: false, reason: 'not_found' })
    expect(await remove(alice, 9999)).toEqual({ ok: false, reason: 'not_found' })
    expect((await listDocumentTypes(db, bob)).some((type) => type.id === created.id)).toBe(true)
  })
})

describe('documentTypeSchema', () => {
  it('trims and accepts a normal name', () => {
    expect(documentTypeSchema.parse({ name: '  Fattura  ' })).toEqual({ name: 'Fattura' })
  })
  it.each(['', '   ', 'x'.repeat(121), 'bad\u0000name', 'tab\tname', 'zero​width'])('refuses %j', (name) => {
    expect(documentTypeSchema.safeParse({ name }).success).toBe(false)
  })
})

describe('documentTypeName', () => {
  const it_ = (message: string) => t('it', message)
  it('translates system types only', () => {
    expect(documentTypeName(it_, { name: 'Generic', isSystem: true })).toBe('Generico')
    // A user type that happens to match a catalog key is shown as typed
    expect(documentTypeName(it_, { name: 'Verify', isSystem: false })).toBe('Verify')
  })
  it('reserves the system name in every language', () => {
    expect(reservedNames).toEqual(['Generic', 'Generico'])
  })
})
