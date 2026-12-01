import { describe, expect, it } from 'vitest'
import type { OnChainCertification, TxInspection } from '../src/chains/types'
import { decideVerdict, FINAL_VERDICTS, isFailedCertificationOf, needsRegistryRead } from '../src/services/verification'

const chain = { registryAddress: '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' as const, minConfirmations: 2 }
const hash = 'c'.repeat(64)
const certified: OnChainCertification = { certified: true, certifiedAt: 1_800_000_000, certificationId: 7n }
const notCertified: OnChainCertification = { certified: false, certifiedAt: null, certificationId: null }

const included: Extract<TxInspection, { state: 'included' }> = {
  state: 'included',
  success: true,
  from: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  to: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  documentHash: hash,
  blockNumber: 10n,
  confirmations: 5n,
  gasUsed: 1n,
}

describe('decideVerdict', () => {
  it('verifies a matching certification recorded in the registry', () => {
    expect(decideVerdict(included, hash, chain, certified)).toBe('verified')
  })
  it.each<[string, TxInspection, string, OnChainCertification | null]>([
    ['tx_not_found', { state: 'not_found' }, hash, null],
    ['pending', { state: 'pending' }, hash, null],
    ['pending', { ...included, confirmations: 1n }, hash, null],
    ['reverted', { ...included, success: false }, hash, null],
    ['not_a_certification', { ...included, to: '0x1111111111111111111111111111111111111111' }, hash, null],
    ['not_a_certification', { ...included, to: null }, hash, null],
    ['not_a_certification', { ...included, documentHash: null }, hash, null],
    ['different_document', included, 'd'.repeat(64), null],
    ['not_registered', included, hash, notCertified],
    ['not_registered', included, hash, null],
  ])('%s', (verdict, inspection, documentHash, onChain) => {
    expect(decideVerdict(inspection, documentHash, chain, onChain)).toBe(verdict)
  })
  it('never verifies without the registry confirming it', () => {
    expect(decideVerdict(included, hash, chain, null)).not.toBe('verified')
  })
})

describe('needsRegistryRead', () => {
  it('reads the registry only for a successful certify tx of the same document', () => {
    expect(needsRegistryRead(included, hash, chain)).toBe(true)
    expect(needsRegistryRead(included, 'd'.repeat(64), chain)).toBe(false)
    expect(needsRegistryRead({ ...included, success: false }, hash, chain)).toBe(false)
    expect(needsRegistryRead({ ...included, to: null }, hash, chain)).toBe(false)
    expect(needsRegistryRead({ state: 'pending' }, hash, chain)).toBe(false)
  })
})

describe('FINAL_VERDICTS', () => {
  it('does not cache results that can still change', () => {
    expect(FINAL_VERDICTS.has('pending')).toBe(false)
    expect(FINAL_VERDICTS.has('tx_not_found')).toBe(false)
    expect(FINAL_VERDICTS.has('not_registered')).toBe(false)
    expect(FINAL_VERDICTS.has('verified')).toBe(true)
  })
})

describe('isFailedCertificationOf', () => {
  it('matches only a reverted certify of the same document to the registry', () => {
    expect(isFailedCertificationOf({ ...included, success: false }, hash, chain)).toBe(true)
    expect(isFailedCertificationOf(included, hash, chain)).toBe(false)
    expect(isFailedCertificationOf({ ...included, success: false }, 'd'.repeat(64), chain)).toBe(false)
    expect(isFailedCertificationOf({ ...included, success: false, to: null }, hash, chain)).toBe(false)
    expect(isFailedCertificationOf({ state: 'not_found' }, hash, chain)).toBe(false)
  })
})
