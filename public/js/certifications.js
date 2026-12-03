/**
 * Certification dashboard (SIP-005).
 * The file is hashed locally (crypto.subtle) and never uploaded.
 * Flow: create request -> get unsigned tx -> switch/add chain -> check the wallet node ->
 *       eth_sendTransaction -> save tx hash -> poll the on-demand receipt check.
 * Messages come from data-msg-* attributes (translated server-side).
 */
import { downloadAttestation } from './attestation.js'
import { sha256File } from './hash.js'
import { ensureRegistryNode } from './walletNode.js'
import { sendTransaction } from './walletTx.js'

const root = document.querySelector('[data-cert]')
const msg = root ? root.dataset : {}

// Tx hashes returned by the wallet but not yet saved on the server (network error, reload...).
// Kept in localStorage and resubmitted on the next page load: a sent tx is never lost.
const PENDING_KEY = 'blockcert.pendingTx'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function loadPending() {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) || '{}') || {}
  } catch {
    return {}
  }
}

function setPending(requestId, txHash) {
  const pending = loadPending()
  if (txHash) pending[requestId] = txHash
  else delete pending[requestId]
  localStorage.setItem(PENDING_KEY, JSON.stringify(pending))
}

async function postJson(url, body = {}) {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.ok !== true) {
    const error = new Error(typeof data.error === 'string' ? data.error : msg.msgFailed)
    error.status = response.status
    throw error
  }
  return data
}

/** Saves the tx hash; retries on network/server errors. Client errors (4xx) are final. */
async function submitTxHash(requestId, txHash) {
  for (let attempt = 0; ; attempt++) {
    try {
      await postJson(`/certifications/${requestId}/submit`, { txHash })
      setPending(requestId, null)
      return
    } catch (error) {
      if (error.status && error.status < 500) {
        setPending(requestId, null) // request gone or already has a tx: nothing left to save
        throw error
      }
      if (attempt >= 2) throw new Error(msg.msgSavedLater)
      await sleep(1500 * (attempt + 1))
    }
  }
}

/** Resubmits tx hashes left over by a previous page (returns true if something was saved). */
async function resubmitPending() {
  let saved = false
  for (const [requestId, txHash] of Object.entries(loadPending())) {
    try {
      await submitTxHash(requestId, txHash)
      saved = true
    } catch {
      // still unreachable: kept for the next load (4xx entries are dropped by submitTxHash)
    }
  }
  return saved
}

function show(element, text, isError = false) {
  if (!element) return
  element.textContent = text
  element.classList.toggle('text-danger', isError)
  element.classList.toggle('text-secondary', !isError)
}

function errorText(error) {
  if (error && error.code === 4001) return msg.msgRejected // EIP-1193: user rejected
  return (error && error.message) || msg.msgFailed
}

async function ensureChain(ethereum, chain) {
  const current = String(await ethereum.request({ method: 'eth_chainId' })).toLowerCase()
  if (current === chain.chainId) return
  try {
    await ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chain.chainId }] })
  } catch (error) {
    if (!error || error.code !== 4902) throw error // 4902: chain unknown to the wallet
    await ethereum.request({ method: 'wallet_addEthereumChain', params: [chain] })
    await ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chain.chainId }] })
  }
}

async function ensureAccount(ethereum, from) {
  const [account] = await ethereum.request({ method: 'eth_requestAccounts' })
  if (String(account).toLowerCase() !== from) {
    throw new Error(msg.msgWrongAccount.replace('{address}', from))
  }
}

/**
 * Prepares, signs and submits the tx of a request. Throws with a user-facing message.
 * Returns 'recovered' when the document was already certified and the server linked that tx.
 */
async function sendTx(requestId, status) {
  const ethereum = window.ethereum
  if (!ethereum) throw new Error(msg.msgNoWallet)

  const prepared = await postJson(`/certifications/${requestId}/tx`)
  if (prepared.recovered) return 'recovered'
  const { chain, tx } = prepared

  await ensureAccount(ethereum, tx.from)

  show(status, msg.msgSwitching)
  await ensureChain(ethereum, chain)

  // The wallet may use another node for the same chainId: the registry must exist there,
  // otherwise the tx would go to the wrong chain. We offer our RPC first, then the manual steps.
  const rightNode = await ensureRegistryNode(ethereum, chain, tx.to, () => show(status, msg.msgUpdatingNetwork))
  if (!rightNode) throw new Error(msg.msgWrongNode)

  show(status, msg.msgSigning)
  const txHash = await sendTransaction(ethereum, tx, async () => {
    await ensureAccount(ethereum, tx.from)
    await ensureChain(ethereum, chain)
  })

  const hash = String(txHash).toLowerCase()
  setPending(requestId, hash) // before anything else can fail
  show(status, msg.msgSaving)
  await submitTxHash(requestId, hash)
  return 'sent'
}

function reloadAfter(outcome) {
  window.location.assign(outcome === 'recovered' ? '/certifications?notice=certification_recovered' : '/certifications')
}

function setupForm() {
  const form = document.querySelector('[data-cert-form]')
  if (!form) return
  const file = form.querySelector('[data-cert-file]')
  const hashBox = form.querySelector('[data-cert-hash]')
  const title = form.querySelector('[data-cert-title]')
  const submit = form.querySelector('[data-cert-submit]')
  const status = form.querySelector('[data-cert-status]')
  let documentHash = ''

  file.addEventListener('change', async () => {
    documentHash = ''
    hashBox.textContent = ''
    const selected = file.files && file.files[0]
    if (!selected) return
    show(status, msg.msgHashing)
    documentHash = await sha256File(selected)
    hashBox.textContent = `SHA-256 ${documentHash}`
    if (title.value.trim() === '') {
      title.value = selected.name.replace(/\.[^.]+$/, '').slice(0, 255)
    }
    show(status, '')
  })

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (!documentHash) return show(status, msg.msgNoFile, true)
    if (title.value.trim() === '') return show(status, msg.msgNoTitle, true)

    submit.disabled = true
    try {
      show(status, msg.msgCreating)
      const { requestId } = await postJson('/certifications', {
        title: title.value.trim(),
        documentTypeId: Number(form.querySelector('[data-cert-type]').value),
        documentHash,
        chainId: form.querySelector('[data-cert-chain]').value,
      })
      reloadAfter(await sendTx(requestId, status))
    } catch (error) {
      // The request may exist even if the wallet step failed: it appears in the list on reload.
      show(status, errorText(error), true)
      submit.disabled = false
    }
  })
}

function setupSendButtons() {
  const status = document.querySelector('[data-cert-list-status]')
  document.querySelectorAll('[data-send-tx]').forEach((button) => {
    button.addEventListener('click', async () => {
      button.disabled = true
      try {
        reloadAfter(await sendTx(button.dataset.sendTx, status))
      } catch (error) {
        show(status, errorText(error), true)
        button.disabled = false
      }
    })
  })
}

/** Polls pending requests; the server checks the chain only when the tx is due. */
function setupPolling() {
  const pending = [...document.querySelectorAll('[data-check]')].map((row) => row.dataset.request)
  if (pending.length === 0) return
  let rounds = 0
  const timer = setInterval(async () => {
    rounds += 1
    for (const id of pending) {
      try {
        const { status } = await postJson(`/certifications/${id}/check`)
        if (status !== 'pending_confirmation') {
          clearInterval(timer)
          window.location.reload()
          return
        }
      } catch {
        // transient error: next round
      }
    }
    if (rounds >= 60) clearInterval(timer)
  }, 5000)
}

/** Copies the absolute verification link to the clipboard. */
function setupCopyLinks() {
  const status = document.querySelector('[data-cert-list-status]')
  document.querySelectorAll('[data-copy-link]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(new URL(button.dataset.copyLink, window.location.origin).href)
        show(status, msg.msgCopied)
      } catch {
        show(status, msg.msgFailed, true)
      }
    })
  })
}

/** PDF attestation of a confirmed certification (SIP-013). */
function setupAttestations() {
  const status = document.querySelector('[data-cert-list-status]')
  document.querySelectorAll('[data-attestation]').forEach((button) => {
    button.addEventListener('click', async () => {
      button.disabled = true
      show(status, msg.msgGenerating)
      try {
        await downloadAttestation(button.dataset.attestation)
        show(status, '')
      } catch (error) {
        show(status, (error && error.message) || msg.msgFailed, true)
      } finally {
        button.disabled = false
      }
    })
  })
}

if (root) {
  setupAttestations()
  resubmitPending().then((saved) => {
    if (saved) window.location.assign('/certifications')
  })
  setupForm()
  setupCopyLinks()
  setupSendButtons()
  setupPolling()
}
