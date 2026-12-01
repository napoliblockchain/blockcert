/**
 * Chain abstraction.
 *
 * A chain is identified by its CAIP-2 id ("<namespace>:<reference>").
 * Every namespace (eip155 = all EVM chains) has one adapter.
 * Adding a non-EVM chain = adding a namespace + an adapter, no schema change.
 */

export type Namespace = 'eip155'

/** Where and how to call a node: URL from a secret, optional auth header (SIP-012). */
export type RpcEndpoint = { url: string; headers: Readonly<Record<string, string>> }

export type ChainConfig = {
  /** CAIP-2 id, e.g. "eip155:11155111". */
  id: string
  namespace: Namespace
  /** Numeric chain id for EVM chains. */
  chainId: number
  name: string
  testnet: boolean
  /** Name of the Worker secret holding the RPC URL (never the URL itself). */
  rpcSecret: string
  /**
   * Name of the Worker secret holding a bearer token for the node (Caddy checks it in front of
   * the RPC, besides the IP allowlist). Omitted = no auth header (local development).
   */
  rpcAuthSecret?: string
  /**
   * Public /rpc/<chain id> endpoint of the Worker for the user's wallet (SIP-012): reads plus
   * certify() transactions of linked wallets only. Off by default.
   */
  rpcProxy?: boolean
  registryAddress: `0x${string}`
  /** Explorer tx URL template, `{tx}` is replaced by the tx hash. */
  explorerTxUrl: string
  /** Blocks to wait after inclusion before marking a certification as confirmed. */
  minConfirmations: number
  /** Disabled chains are rejected everywhere (fail secure). */
  enabled: boolean
  /** Public RPC URL proposed to the user's wallet (wallet_addEthereumChain). Not a secret. */
  walletRpcUrl: string
  nativeCurrency: { name: string; symbol: string; decimals: number }
  /**
   * Zero-gas chains (Besu with min-gas-price 0): legacy tx with this gas price, so the wallet
   * does not propose a fee the account cannot pay. Omit on normal chains.
   */
  legacyGasPrice?: `0x${string}`
}

/** Unsigned transaction handed to the user's wallet (EIP-1193 eth_sendTransaction). */
export type WalletTxRequest = {
  chainId: `0x${string}`
  from: string
  to: string
  value: '0x0'
  data: `0x${string}`
  /** Only on zero-gas chains (legacy tx). */
  type?: '0x0'
  gasPrice?: `0x${string}`
}

export type TxInspection =
  | { state: 'not_found' }
  | { state: 'pending' }
  | {
      state: 'included'
      success: boolean
      from: string
      to: string | null
      /** Document hash decoded from calldata, null if the tx is not a certify() call. */
      documentHash: string | null
      blockNumber: bigint
      confirmations: bigint
      gasUsed: bigint
    }

export type OnChainCertification = {
  certified: boolean
  certifiedAt: number | null
  certificationId: bigint | null
}

export interface ChainAdapter {
  readonly namespace: Namespace

  /** Canonical (lower-case) address, or null if invalid. */
  normalizeAddress(input: string): string | null

  /** Message the user signs to prove wallet ownership. */
  buildLinkMessage(input: { origin: string; address: string; nonce: string; expiresAt: number }): string

  /** True if `signature` over `message` was produced by `address`. Local, no RPC. */
  verifyLinkSignature(input: { address: string; message: string; signature: string }): Promise<boolean>

  buildCertifyTx(chain: ChainConfig, input: { from: string; documentHash: string }): WalletTxRequest

  inspectTx(chain: ChainConfig, rpc: RpcEndpoint, txHash: string): Promise<TxInspection>

  readCertification(
    chain: ChainConfig,
    rpc: RpcEndpoint,
    input: { documentHash: string; certifier: string },
  ): Promise<OnChainCertification>

  isValidTxHash(input: string): boolean

  /**
   * Finds the tx that recorded an existing certification (hash, certifier) whose block
   * timestamp is `certifiedAt` (from readCertification). Null if not found.
   */
  findCertificationTx(
    chain: ChainConfig,
    rpc: RpcEndpoint,
    input: { documentHash: string; certifier: string; certifiedAt: number },
  ): Promise<string | null>
}
