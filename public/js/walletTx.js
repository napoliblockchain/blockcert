/**
 * Sends a transaction, working around a MetaMask Mobile limit (seen on 8.22, SIP-012).
 * When a site adds a network, MetaMask Mobile permits the network to the site without any account, then refuses
 * eth_sendTransaction with "must provide an Ethereum address". Asking for the accounts again fixes the permission.
 */

/** This check runs before the wallet shows or sends anything, so a retry cannot send the transaction twice. */
function isMissingAccountPermission(error) {
  return /must provide an ethereum address/i.test(String(error && error.message))
}

/** beforeRetry runs after the new permission: the user may have picked another account or network. */
export async function sendTransaction(ethereum, tx, beforeRetry = async () => {}) {
  const send = () => ethereum.request({ method: 'eth_sendTransaction', params: [tx] })
  try {
    return await send()
  } catch (error) {
    if (!isMissingAccountPermission(error)) throw error
  }
  await ethereum.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] })
  await beforeRetry()
  return send()
}
