import { beforeEach, describe, expect, it } from 'vitest'
import type { AppEnv } from '../src/env'
import { createRequest } from '../src/services/certifications'
import { createTestD1 } from './helpers/d1'

const CHAIN_ID = 'eip155:2118'
const chains = [
  {
    id: CHAIN_ID,
    namespace: 'eip155',
    chainId: 2118,
    name: 'Test chain',
    testnet: true,
    rpcSecret: 'RPC_URL_TTS',
    registryAddress: '0x3c2193bcb75e56eeab984fcb61d205bda15986b6',
    explorerTxUrl: 'https://explorer.example/tx/{tx}',
    minConfirmations: 1,
    enabled: true,
    walletRpcUrl: 'http://127.0.0.1:8545',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  },
]
const hash = 'a'.repeat(64)
let env: AppEnv['Bindings']
let userId: number

async function addUserWithWallet(db: D1Database, address: string): Promise<number> {
  const user = await db.prepare("INSERT INTO user (status, created_at, updated_at) VALUES ('active', 0, 0) RETURNING id").first<{ id: number }>()
  await db
    .prepare("INSERT INTO user_wallet (user_id, namespace, address, is_primary, verified_at, created_at, updated_at) VALUES (?, 'eip155', ?, 1, 0, 0, 0)")
    .bind(user!.id, address)
    .run()
  return user!.id
}
const create = (documentHash = hash) => createRequest(env, userId, { title: 'Doc', documentTypeId: 1, documentHash, chainId: CHAIN_ID }, null)
const setStatus = (id: number, status: string) => env.DB.prepare('UPDATE certification_request SET status = ? WHERE id = ?').bind(status, id).run()
const countRequests = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM certification_request').first<{ n: number }>())!.n

beforeEach(async () => {
  const db = createTestD1()
  env = { DB: db, CHAINS: chains } as unknown as AppEnv['Bindings']
  userId = await addUserWithWallet(db, `0x${'1'.repeat(40)}`)
})

describe('createRequest: one certification per document and wallet', () => {
  it('creates a request, then reuses it while it waits for the tx', async () => {
    const first = await create()
    expect(first).toMatchObject({ ok: true, deduplicated: false })
    expect(await create()).toMatchObject({ ok: true, deduplicated: true, requestId: (first as { requestId: number }).requestId })
    expect(await countRequests()).toBe(1)
  })

  it('does not create a request for a document already certified by the wallet', async () => {
    const first = (await create()) as { requestId: number }
    await setStatus(first.requestId, 'confirmed')
    expect(await create()).toEqual({ ok: false, reason: 'already_certified', requestId: first.requestId })
    expect(await countRequests()).toBe(1)
  })

  it('does not create a request while a tx for the document is waiting for confirmation', async () => {
    const first = (await create()) as { requestId: number }
    await setStatus(first.requestId, 'pending_confirmation')
    expect(await create()).toEqual({ ok: false, reason: 'already_pending', requestId: first.requestId })
    expect(await countRequests()).toBe(1)
  })

  it('allows a new request after a failed one', async () => {
    const first = (await create()) as { requestId: number }
    await setStatus(first.requestId, 'failed')
    expect(await create()).toMatchObject({ ok: true, deduplicated: false })
  })

  it('allows another document, and the same document for another user', async () => {
    const first = (await create()) as { requestId: number }
    await setStatus(first.requestId, 'confirmed')
    expect(await create('b'.repeat(64))).toMatchObject({ ok: true, deduplicated: false })
    userId = await addUserWithWallet(env.DB, `0x${'2'.repeat(40)}`)
    expect(await create()).toMatchObject({ ok: true, deduplicated: false })
  })
})
