/**
 * Wallet node check (SIP-012).
 * A wallet may already know the chainId with another RPC (a local or private node): wallet_addEthereumChain
 * is then skipped and the tx would go to a node where the registry does not exist.
 * We check the registry code through the wallet; if it is missing we ask the wallet to add our RPC to the
 * existing network (recent wallets show an "update network" prompt) and check again.
 */

async function hasCode(ethereum, address) {
  const code = await ethereum.request({ method: 'eth_getCode', params: [address, 'latest'] })
  return typeof code === 'string' && code !== '0x' && code !== '0x0'
}

/**
 * True when the wallet node knows the registry, possibly after the user accepted the network update.
 * False when the user rejected it or the wallet still uses another node: the caller shows the manual steps.
 */
export async function ensureRegistryNode(ethereum, chain, registry, onUpdating = () => {}) {
  if (await hasCode(ethereum, registry)) return true
  if (!chain || !Array.isArray(chain.rpcUrls) || chain.rpcUrls.length === 0) return false
  onUpdating()
  try {
    await ethereum.request({ method: 'wallet_addEthereumChain', params: [chain] })
  } catch (error) {
    // Rejected, or refused by the wallet (e.g. a different currency symbol on the existing network): manual steps.
    console.warn('wallet_addEthereumChain failed', error && error.code, error && error.message)
    return false
  }
  return hasCode(ethereum, registry)
}
