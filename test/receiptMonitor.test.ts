import { describe, expect, it } from 'vitest'
import { evaluate, MAX_CHECK_ATTEMPTS, nextCheckDelay, type Expected } from '../src/jobs/receiptMonitor'
import type { TxInspection } from '../src/chains/types'

const expected: Expected = {
  walletAddress: '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  contractAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  documentHash: 'c'.repeat(64),
  minConfirmations: 2,
}

const included: Extract<TxInspection, { state: 'included' }> = {
  state: 'included',
  success: true,
  from: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  to: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  documentHash: 'c'.repeat(64),
  blockNumber: 100n,
  confirmations: 2n,
  gasUsed: 50_000n,
}

describe('evaluate', () => {
  it('confirms a matching tx with enough confirmations', () => {
    expect(evaluate(included, expected)).toEqual({ kind: 'confirm', blockNumber: 100n, gasUsed: 50_000n })
  })
  it('waits while the tx is unknown or pending', () => {
    expect(evaluate({ state: 'not_found' }, expected)).toEqual({ kind: 'wait' })
    expect(evaluate({ state: 'pending' }, expected)).toEqual({ kind: 'wait' })
  })
  it('waits for the minimum confirmations', () => {
    expect(evaluate({ ...included, confirmations: 1n }, expected)).toEqual({ kind: 'wait' })
  })
  it.each([
    ['reverted', { success: false }],
    ['wrong_sender', { from: '0x1111111111111111111111111111111111111111' }],
    ['wrong_contract', { to: '0x2222222222222222222222222222222222222222' }],
    ['wrong_contract', { to: null }],
    ['wrong_document', { documentHash: 'd'.repeat(64) }],
    ['wrong_document', { documentHash: null }],
  ])('fails with %s', (reason, change) => {
    expect(evaluate({ ...included, ...change }, expected)).toEqual({ kind: 'fail', reason })
  })
  it('checks failure before confirmations (a mismatching tx never waits)', () => {
    expect(evaluate({ ...included, confirmations: 0n, from: '0x1111111111111111111111111111111111111111' }, expected)).toEqual({
      kind: 'fail',
      reason: 'wrong_sender',
    })
  })
})

describe('nextCheckDelay', () => {
  it('is quick at first, then exponential, capped at 10 minutes', () => {
    expect([0, 1, 5].map(nextCheckDelay)).toEqual([5, 5, 5])
    expect([6, 7, 8, 9, 10, 11].map(nextCheckDelay)).toEqual([30, 60, 120, 240, 480, 600])
    expect(nextCheckDelay(40)).toBe(600)
  })
  it('gives up after several hours of attempts', () => {
    const total = Array.from({ length: MAX_CHECK_ATTEMPTS }, (_, i) => nextCheckDelay(i)).reduce((a, b) => a + b, 0)
    expect(total).toBeGreaterThan(4 * 3600)
    expect(total).toBeLessThan(8 * 3600)
  })
})
