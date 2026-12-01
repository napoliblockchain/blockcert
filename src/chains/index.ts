import type { ChainAdapter, ChainConfig, Namespace } from './types'
import { evmAdapter } from './evm/adapter'

const ADAPTERS: Record<Namespace, ChainAdapter> = {
  eip155: evmAdapter,
}

export function adapterFor(chain: Pick<ChainConfig, 'namespace'>): ChainAdapter {
  return ADAPTERS[chain.namespace]
}

export * from './registry'
export type * from './types'
