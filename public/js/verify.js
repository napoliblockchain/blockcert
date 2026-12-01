/**
 * Public verification page (SIP-007).
 * The file is hashed locally and never uploaded; the server compares the hash with the chain.
 * Server data is rendered with textContent only (no HTML injection).
 */
import { sha256File } from './hash.js'

const root = document.querySelector('[data-verify]')
const form = document.querySelector('[data-verify-form]')

// The server allows one verification per client every N seconds; the button mirrors it
// with a countdown that survives a page reload.
const COOLDOWN_KEY = 'blockcert.verifyCooldownUntil'

const VERDICT = {
  verified: { message: 'msgVerified', css: 'alert-success' },
  certified_in_other_tx: { message: 'msgCertifiedInOtherTx', css: 'alert-success' },
  different_document: { message: 'msgDifferentDocument', css: 'alert-danger' },
  not_a_certification: { message: 'msgNotACertification', css: 'alert-danger' },
  reverted: { message: 'msgReverted', css: 'alert-danger' },
  not_registered: { message: 'msgNotRegistered', css: 'alert-danger' },
  pending: { message: 'msgPending', css: 'alert-warning' },
  tx_not_found: { message: 'msgTxNotFound', css: 'alert-warning' },
}

function show(element, text, isError = false) {
  element.textContent = text
  element.classList.toggle('text-danger', isError)
  element.classList.toggle('text-secondary', !isError)
}

function formatDate(seconds) {
  return `${new Date(seconds * 1000).toISOString().slice(0, 19).replace('T', ' ')} UTC`
}

function addDetail(list, label, value, href) {
  if (value === null || value === undefined || value === '') return
  const dt = document.createElement('dt')
  dt.className = 'col-sm-4 text-secondary'
  dt.textContent = label
  const dd = document.createElement('dd')
  dd.className = 'col-sm-8 text-break'
  if (href) {
    const link = document.createElement('a')
    link.href = href
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.textContent = value
    dd.appendChild(link)
  } else {
    const code = document.createElement('code')
    code.textContent = value
    dd.appendChild(code)
  }
  list.append(dt, dd)
}

function render(result, fileHash) {
  const msg = root.dataset
  const box = document.querySelector('[data-verify-result]')
  const verdictBox = document.querySelector('[data-verify-verdict]')
  const list = document.querySelector('[data-verify-details]')
  const verdict = VERDICT[result.verdict] ?? { message: 'msgFailed', css: 'alert-danger' }
  const d = result.details

  verdictBox.className = `alert mb-3 ${verdict.css}`
  verdictBox.textContent = msg[verdict.message]
  list.replaceChildren()
  addDetail(list, msg.labelChain, d.chainName)
  if (result.verdict === 'verified' || result.verdict === 'certified_in_other_tx') {
    addDetail(list, msg.labelCertifier, d.certifier)
    addDetail(list, msg.labelDate, d.certifiedAt ? formatDate(d.certifiedAt) : null)
    addDetail(list, msg.labelId, d.certificationId)
  }
  addDetail(list, msg.labelFileHash, fileHash)
  if (result.verdict === 'different_document') addDetail(list, msg.labelCertifiedHash, d.certifiedHash)
  addDetail(list, msg.labelBlock, d.blockNumber)
  addDetail(list, msg.labelExplorer, d.txHash, d.explorerUrl)
  addDetail(list, msg.labelOriginalTx, d.originalTxHash, d.originalExplorerUrl)
  box.classList.remove('d-none')
}

if (root && form) {
  const msg = root.dataset
  const file = form.querySelector('[data-verify-file]')
  const hashBox = form.querySelector('[data-verify-hash]')
  const tx = form.querySelector('[data-verify-tx]')
  const status = form.querySelector('[data-verify-status]')
  const submit = form.querySelector('[data-verify-submit]')
  const label = form.querySelector('[data-verify-label]')
  const labelText = label.textContent
  let documentHash = ''
  let cooldownUntil = Number(localStorage.getItem(COOLDOWN_KEY)) || 0
  let timer = null

  const coolingDown = () => cooldownUntil > Date.now()

  function tick() {
    const remaining = Math.ceil((cooldownUntil - Date.now()) / 1000)
    if (remaining <= 0) {
      clearInterval(timer)
      timer = null
      localStorage.removeItem(COOLDOWN_KEY)
      label.textContent = labelText
      submit.disabled = false
      return
    }
    submit.disabled = true
    label.textContent = msg.msgWait.replace('{seconds}', String(remaining))
  }

  function startCooldown(seconds) {
    cooldownUntil = Date.now() + seconds * 1000
    localStorage.setItem(COOLDOWN_KEY, String(cooldownUntil))
    tick()
    if (timer === null) timer = setInterval(tick, 500)
  }

  if (coolingDown()) startCooldown((cooldownUntil - Date.now()) / 1000)

  file.addEventListener('change', async () => {
    documentHash = ''
    hashBox.textContent = ''
    const selected = file.files && file.files[0]
    if (!selected) return
    show(status, msg.msgHashing)
    documentHash = await sha256File(selected)
    hashBox.textContent = `SHA-256 ${documentHash}`
    show(status, '')
  })

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (coolingDown() || submit.disabled) return
    const txHash = tx.value.trim().toLowerCase()
    if (!documentHash) return show(status, msg.msgNoFile, true)
    if (!/^0x[a-f0-9]{64}$/.test(txHash)) return show(status, msg.msgBadTx, true)

    submit.disabled = true
    show(status, msg.msgChecking)
    let wait = 0
    try {
      const response = await fetch('/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ documentHash, chainId: form.querySelector('[data-verify-chain]').value, txHash }),
      })
      const data = await response.json().catch(() => ({}))
      // The server tells how long to wait (after a check, or while a cooldown is running).
      wait = Number(data.cooldown ?? data.retryAfter ?? response.headers.get('retry-after')) || 0
      if (!response.ok || data.ok !== true) throw new Error(typeof data.error === 'string' ? data.error : msg.msgFailed)
      render(data, documentHash)
      show(status, '')
    } catch (error) {
      show(status, (error && error.message) || msg.msgFailed, true)
    } finally {
      if (wait > 0) startCooldown(wait)
      else submit.disabled = false
    }
  })
}
