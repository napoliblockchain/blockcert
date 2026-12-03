import { describe, expect, it } from 'vitest'
import { sendTransaction } from '../public/js/walletTx.js'

const TX = { from: `0x${'a'.repeat(40)}`, to: `0x${'b'.repeat(40)}`, data: '0x' }
const HASH = `0x${'f'.repeat(64)}`
const MISSING = { code: -32602, message: 'Invalid parameters: must provide an Ethereum address.' }

/** EIP-1193 fake: outcomes of eth_sendTransaction in order (an object is thrown). */
function fakeWallet(outcomes: (string | { code: number; message: string })[], permissionError?: { code: number; message: string }) {
  const calls: string[] = []
  const queue = [...outcomes]
  return {
    calls,
    request: async ({ method }: { method: string }) => {
      calls.push(method)
      if (method === 'wallet_requestPermissions') {
        if (permissionError) throw permissionError
        return []
      }
      const outcome = queue.shift()
      if (typeof outcome === 'string') return outcome
      throw outcome
    },
  }
}

describe('sendTransaction', () => {
  it('sends once when the wallet accepts', async () => {
    const wallet = fakeWallet([HASH])
    expect(await sendTransaction(wallet, TX)).toBe(HASH)
    expect(wallet.calls).toEqual(['eth_sendTransaction'])
  })

  it('asks for the accounts again and retries when the network has no permitted account', async () => {
    const wallet = fakeWallet([MISSING, HASH])
    expect(await sendTransaction(wallet, TX, async () => void wallet.calls.push('check'))).toBe(HASH)
    expect(wallet.calls).toEqual(['eth_sendTransaction', 'wallet_requestPermissions', 'check', 'eth_sendTransaction'])
  })

  it('does not retry other errors, such as a rejection', async () => {
    const rejected = { code: 4001, message: 'User rejected the request.' }
    const wallet = fakeWallet([rejected, HASH])
    await expect(sendTransaction(wallet, TX)).rejects.toBe(rejected)
    expect(wallet.calls).toEqual(['eth_sendTransaction'])
  })

  it('retries only once', async () => {
    const wallet = fakeWallet([MISSING, MISSING, HASH])
    await expect(sendTransaction(wallet, TX)).rejects.toBe(MISSING)
    expect(wallet.calls.filter((method) => method === 'eth_sendTransaction')).toHaveLength(2)
  })

  it('does not send when the permission is rejected or the check fails', async () => {
    const rejected = { code: 4001, message: 'User rejected the request.' }
    const refused = fakeWallet([MISSING, HASH], rejected)
    await expect(sendTransaction(refused, TX)).rejects.toBe(rejected)
    const wrongAccount = fakeWallet([MISSING, HASH])
    await expect(sendTransaction(wrongAccount, TX, () => Promise.reject(new Error('wrong account')))).rejects.toThrow('wrong account')
    for (const wallet of [refused, wrongAccount]) {
      expect(wallet.calls.filter((method) => method === 'eth_sendTransaction')).toHaveLength(1)
    }
  })
})
