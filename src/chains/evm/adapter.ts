import {
  createPublicClient,
  decodeFunctionData,
  encodeFunctionData,
  http,
  isAddress,
  isHex,
  numberToHex,
  verifyMessage,
  type Hex,
  type PublicClient,
} from 'viem'
import type { ChainAdapter, ChainConfig, OnChainCertification, RpcEndpoint, TxInspection, WalletTxRequest } from '../types'
import { blockCertRegistryAbi, documentCertifiedEvent } from './blockCertRegistryAbi'
import { isSha256Hex } from '../../lib/hash'

const RPC_TIMEOUT_MS = 10_000

function client(endpoint: RpcEndpoint): PublicClient {
  return createPublicClient({
    transport: http(endpoint.url, { timeout: RPC_TIMEOUT_MS, retryCount: 1, fetchOptions: { headers: { ...endpoint.headers } } }),
  })
}

function toBytes32(documentHash: string): Hex {
  if (!isSha256Hex(documentHash)) {
    throw new Error('Invalid document hash')
  }
  return `0x${documentHash}`
}

function normalizeAddress(input: string): string | null {
  const value = input.trim().toLowerCase()
  return /^0x[a-f0-9]{40}$/.test(value) && isAddress(value) ? value : null
}

/** Returns the certified hash (64 lower-case hex chars) if calldata is certify(bytes32). */
export function decodeCertifyCalldata(input: string): string | null {
  if (!isHex(input)) {
    return null
  }
  try {
    const decoded = decodeFunctionData({ abi: blockCertRegistryAbi, data: input })
    if (decoded.functionName !== 'certify') {
      return null
    }
    return decoded.args[0].slice(2).toLowerCase()
  } catch {
    return null
  }
}

export const evmAdapter: ChainAdapter = {
  namespace: 'eip155',

  normalizeAddress,

  isValidTxHash(input) {
    return /^0x[a-f0-9]{64}$/.test(input)
  },

  buildLinkMessage({ origin, address, nonce, expiresAt }) {
    // Origin binds the signature to this site (anti-phishing replay).
    return [
      'BlockCert wallet link',
      `Origin: ${origin}`,
      `Address: ${address}`,
      `Nonce: ${nonce}`,
      `Expires: ${new Date(expiresAt * 1000).toISOString()}`,
    ].join('\n')
  },

  async verifyLinkSignature({ address, message, signature }) {
    const normalized = normalizeAddress(address)
    if (normalized === null || !isHex(signature)) {
      return false
    }
    try {
      // EOA only (ECDSA recovery, no RPC). Smart-contract wallets (ERC-1271) are out of scope for now.
      return await verifyMessage({ address: normalized as Hex, message, signature })
    } catch {
      return false
    }
  },

  buildCertifyTx(chain: ChainConfig, { from, documentHash }): WalletTxRequest {
    const normalizedFrom = normalizeAddress(from)
    if (normalizedFrom === null) {
      throw new Error('Invalid sender address')
    }
    const tx: WalletTxRequest = {
      chainId: numberToHex(chain.chainId),
      from: normalizedFrom,
      to: chain.registryAddress.toLowerCase(),
      value: '0x0',
      data: encodeFunctionData({
        abi: blockCertRegistryAbi,
        functionName: 'certify',
        args: [toBytes32(documentHash)],
      }),
    }
    if (chain.legacyGasPrice !== undefined) {
      tx.type = '0x0'
      tx.gasPrice = chain.legacyGasPrice
    }
    return tx
  },

  async inspectTx(_chain, endpoint, txHash): Promise<TxInspection> {
    if (!this.isValidTxHash(txHash)) {
      throw new Error('Invalid tx hash')
    }
    const rpc = client(endpoint)
    const hash = txHash as Hex

    const tx = await rpc.getTransaction({ hash }).catch(() => null)
    if (tx === null) {
      return { state: 'not_found' }
    }
    if (tx.blockNumber === null) {
      return { state: 'pending' }
    }

    const [receipt, head] = await Promise.all([rpc.getTransactionReceipt({ hash }), rpc.getBlockNumber()])

    return {
      state: 'included',
      success: receipt.status === 'success',
      from: tx.from.toLowerCase(),
      to: tx.to ? tx.to.toLowerCase() : null,
      documentHash: decodeCertifyCalldata(tx.input),
      blockNumber: receipt.blockNumber,
      confirmations: head >= receipt.blockNumber ? head - receipt.blockNumber + 1n : 0n,
      gasUsed: receipt.gasUsed,
    }
  },

  async findCertificationTx(chain, endpoint, { documentHash, certifier, certifiedAt }) {
    const account = normalizeAddress(certifier)
    if (account === null || !Number.isSafeInteger(certifiedAt) || certifiedAt <= 0) {
      return null
    }
    const rpc = client(endpoint)
    // RPC nodes cap eth_getLogs ranges (Besu: 5000 blocks), so locate the block first:
    // binary search for the first block with timestamp >= certifiedAt (~log2(head) calls).
    const target = BigInt(certifiedAt)
    const head = await rpc.getBlockNumber()
    let low = 0n
    let high = head
    while (low < high) {
      const mid = (low + high) / 2n
      const block = await rpc.getBlock({ blockNumber: mid })
      if (block.timestamp < target) {
        low = mid + 1n
      } else {
        high = mid
      }
    }
    const logs = await rpc.getLogs({
      address: chain.registryAddress,
      event: documentCertifiedEvent,
      args: { documentHash: toBytes32(documentHash), certifier: account as Hex },
      fromBlock: low > 2n ? low - 2n : 0n,
      // Never past the head: Besu rejects a range ending in the future ("Invalid params").
      toBlock: low + 2n > head ? head : low + 2n,
    })
    const hash = logs[0]?.transactionHash
    return hash ? hash.toLowerCase() : null
  },

  async readCertification(chain, endpoint, { documentHash, certifier }): Promise<OnChainCertification> {
    const account = normalizeAddress(certifier)
    if (account === null) {
      throw new Error('Invalid certifier address')
    }
    const rpc = client(endpoint)
    const common = { address: chain.registryAddress, abi: blockCertRegistryAbi } as const
    const args = [toBytes32(documentHash), account as Hex] as const

    const [certifiedAt, certificationId] = await Promise.all([
      rpc.readContract({ ...common, functionName: 'certifiedAt', args }),
      rpc.readContract({ ...common, functionName: 'certificationIdByHashAndCertifier', args }),
    ])

    return {
      certified: certifiedAt > 0n,
      certifiedAt: certifiedAt > 0n ? Number(certifiedAt) : null,
      certificationId: certificationId > 0n ? certificationId : null,
    }
  },
}
