import { beforeEach, describe, expect, it } from 'vitest'
import { SEARCH_PAGE_SIZE, searchRequests, type SearchFilters } from '../src/services/certifications'
import { searchSchema } from '../src/validation'
import { createTestD1 } from './helpers/d1'

let db: D1Database
let alice: number
let bob: number
let invoiceType: number
let n = 0

async function addUser(address: string): Promise<{ userId: number; walletId: number }> {
  const user = await db.prepare("INSERT INTO user (status, created_at, updated_at) VALUES ('active', 0, 0) RETURNING id").first<{ id: number }>()
  const wallet = await db
    .prepare("INSERT INTO user_wallet (user_id, namespace, address, is_primary, verified_at, created_at, updated_at) VALUES (?, 'eip155', ?, 1, 0, 0, 0) RETURNING id")
    .bind(user!.id, address)
    .first<{ id: number }>()
  return { userId: user!.id, walletId: wallet!.id }
}

const wallets = new Map<number, number>()
async function addRequest(
  userId: number,
  { title, typeId = 1, status = 'confirmed', chainId = 'eip155:2118', hash = (++n).toString(16).padStart(64, '0'), txHash = null as string | null, createdAt = 0 } = {} as {
    title: string
    createdAt?: number
    typeId?: number
    status?: string
    chainId?: string
    hash?: string
    txHash?: string | null
  },
): Promise<number> {
  const doc = await db
    .prepare('INSERT INTO document (user_id, document_type_id, title, hash_sha256, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0) RETURNING id')
    .bind(userId, typeId, title, hash)
    .first<{ id: number }>()
  const request = await db
    .prepare(
      "INSERT INTO certification_request (document_id, user_id, user_wallet_id, chain_id, contract_address, status, created_at, updated_at) VALUES (?, ?, ?, ?, '0x0', ?, ?, ?) RETURNING id",
    )
    .bind(doc!.id, userId, wallets.get(userId), chainId, status, createdAt, createdAt)
    .first<{ id: number }>()
  if (txHash !== null) {
    await db
      .prepare("INSERT INTO certification_tx (certification_request_id, chain_id, tx_hash, status, next_check_at, created_at, updated_at) VALUES (?, ?, ?, 'confirmed', 0, 0, 0)")
      .bind(request!.id, chainId, txHash)
      .run()
  }
  return request!.id
}

const search = async (userId: number, filters: Partial<SearchFilters> = {}) => searchRequests(db, userId, { page: 1, ...filters })
const titles = async (userId: number, filters: Partial<SearchFilters> = {}) => (await search(userId, filters)).rows.map((row) => row.title)

beforeEach(async () => {
  db = createTestD1()
  n = 0
  const a = await addUser(`0x${'1'.repeat(40)}`)
  const b = await addUser(`0x${'2'.repeat(40)}`)
  alice = a.userId
  bob = b.userId
  wallets.set(alice, a.walletId).set(bob, b.walletId)
  invoiceType = (await db
    .prepare("INSERT INTO document_type (user_id, name, is_system, created_at, updated_at) VALUES (?, 'Invoice', 0, 0, 0) RETURNING id")
    .bind(alice)
    .first<{ id: number }>())!.id
})

describe('searchRequests', () => {
  it('returns only the user\'s certifications, newest first', async () => {
    await addRequest(alice, { title: 'First' })
    await addRequest(bob, { title: 'Bob doc' })
    await addRequest(alice, { title: 'Second' })
    expect(await titles(alice)).toEqual(['Second', 'First'])
    expect((await search(alice)).total).toBe(2)
  })

  it('filters by document type', async () => {
    await addRequest(alice, { title: 'Generic doc' })
    await addRequest(alice, { title: 'Invoice 1', typeId: invoiceType })
    expect(await titles(alice, { documentTypeId: invoiceType })).toEqual(['Invoice 1'])
    expect(await titles(alice, { documentTypeId: 1 })).toEqual(['Generic doc'])
  })

  it('finds text in the title ignoring case, with % and _ taken literally', async () => {
    await addRequest(alice, { title: 'Debussy Arabesque' })
    await addRequest(alice, { title: '100% done' })
    await addRequest(alice, { title: 'file_v2' })
    await addRequest(alice, { title: 'filexv2' })
    expect(await titles(alice, { q: 'arabesque' })).toEqual(['Debussy Arabesque'])
    expect(await titles(alice, { q: '%' })).toEqual(['100% done'])
    expect(await titles(alice, { q: 'file_' })).toEqual(['file_v2'])
    expect(await titles(alice, { q: "' OR 1=1 --" })).toEqual([])
  })

  it('filters by status and chain, combined', async () => {
    await addRequest(alice, { title: 'A', status: 'confirmed' })
    await addRequest(alice, { title: 'B', status: 'failed' })
    await addRequest(alice, { title: 'C', status: 'confirmed', chainId: 'eip155:1' })
    expect(await titles(alice, { status: 'confirmed' })).toEqual(['C', 'A'])
    expect(await titles(alice, { status: 'confirmed', chainId: 'eip155:2118' })).toEqual(['A'])
  })

  it('finds by document fingerprint or by tx hash', async () => {
    const doc = 'ab'.repeat(32)
    const tx = 'cd'.repeat(32)
    await addRequest(alice, { title: 'By hash', hash: doc })
    await addRequest(alice, { title: 'By tx', txHash: `0x${tx}` })
    expect(await titles(alice, { hash: doc })).toEqual(['By hash'])
    expect(await titles(alice, { hash: tx })).toEqual(['By tx'])
    expect(await titles(bob, { hash: doc })).toEqual([])
  })

  it('filters by request date range (from included, until excluded)', async () => {
    const day = Date.parse('2026-11-30T00:00:00Z') / 1000
    await addRequest(alice, { title: 'Day before', createdAt: day - 1 })
    await addRequest(alice, { title: 'Midnight', createdAt: day })
    await addRequest(alice, { title: 'Late', createdAt: day + 86399 })
    await addRequest(alice, { title: 'Next day', createdAt: day + 86400 })
    expect(await titles(alice, { createdFrom: day, createdUntil: day + 86400 })).toEqual(['Late', 'Midnight'])
    expect(await titles(alice, { createdFrom: day + 86400 })).toEqual(['Next day'])
    expect(await titles(alice, { createdUntil: day })).toEqual(['Day before'])
  })

  it('paginates', async () => {
    for (let i = 0; i < SEARCH_PAGE_SIZE + 3; i++) await addRequest(alice, { title: `Doc ${i}` })
    const first = await search(alice)
    const second = await search(alice, { page: 2 })
    expect(first.total).toBe(SEARCH_PAGE_SIZE + 3)
    expect(first.rows).toHaveLength(SEARCH_PAGE_SIZE)
    expect(second.rows.map((row) => row.title)).toEqual(['Doc 2', 'Doc 1', 'Doc 0'])
  })
})

describe('searchSchema', () => {
  it('treats empty and blank fields as no filter', () => {
    expect(searchSchema.parse({ q: '  ', type: '', status: '', chain: '', hash: '', page: '' })).toEqual({})
  })
  it('normalises the hash (0x, case)', () => {
    expect(searchSchema.parse({ hash: `0x${'AB'.repeat(32)}` }).hash).toBe('ab'.repeat(32))
    expect(searchSchema.parse({ hash: 'ab'.repeat(32) }).hash).toBe('ab'.repeat(32))
  })
  it('accepts a date range, also a single day', () => {
    expect(searchSchema.parse({ from: '2026-11-01', to: '2026-11-30' })).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(searchSchema.parse({ from: '2026-11-30', to: '2026-11-30' })).toEqual({ from: '2026-11-30', to: '2026-11-30' })
    expect(searchSchema.parse({ to: '2024-02-29' })).toEqual({ to: '2024-02-29' })
  })
  it('reads numbers from the query string', () => {
    expect(searchSchema.parse({ type: '3', page: '2' })).toEqual({ type: 3, page: 2 })
  })
  it.each([
    { status: 'deleted' },
    { type: 'abc' },
    { type: '-1' },
    { hash: 'xyz' },
    { hash: 'ab'.repeat(31) },
    { chain: 'not a chain' },
    { page: '0' },
    { page: '1001' },
    { q: 'x'.repeat(256) },
    { from: '2026-02-30' },
    { from: '2025-02-29' },
    { to: '30/11/2026' },
    { from: '2026-11-30T00:00' },
    { from: '2026-12-01', to: '2026-11-30' },
  ])('refuses %j', (query) => {
    expect(searchSchema.safeParse(query).success).toBe(false)
  })
})
