/**
 * Subset of the BlockCertRegistry ABI used by the backend.
 * Source contract: contracts/src/BlockCertRegistry.sol. Selectors are pinned by tests on both sides
 * (test/evmAdapter.test.ts and contracts/test/BlockCertRegistry.t.sol).
 */
/** Emitted by certify(): indexed by document hash, certifier and sequence (certification id). */
export const documentCertifiedEvent = {
  type: 'event',
  name: 'DocumentCertified',
  inputs: [
    { name: 'documentHash', type: 'bytes32', indexed: true },
    { name: 'certifier', type: 'address', indexed: true },
    { name: 'certifiedAt', type: 'uint64', indexed: false },
    { name: 'sequence', type: 'uint256', indexed: true },
  ],
} as const

export const blockCertRegistryAbi = [
  {
    type: 'function',
    name: 'certify',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'documentHash', type: 'bytes32' }],
    outputs: [{ name: 'certifiedAt_', type: 'uint64' }],
  },
  {
    type: 'function',
    name: 'isCertified',
    stateMutability: 'view',
    inputs: [
      { name: 'documentHash', type: 'bytes32' },
      { name: 'certifier', type: 'address' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function',
    name: 'certifiedAt',
    stateMutability: 'view',
    inputs: [
      { name: 'documentHash', type: 'bytes32' },
      { name: 'certifier', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint64' }],
  },
  {
    type: 'function',
    name: 'certificationIdByHashAndCertifier',
    stateMutability: 'view',
    inputs: [
      { name: '', type: 'bytes32' },
      { name: '', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  documentCertifiedEvent,
] as const
