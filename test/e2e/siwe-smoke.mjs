// End-to-end smoke test of SIWE + wallet management against a running `npm run dev`.
// Usage: node test/e2e/siwe-smoke.mjs [baseUrl] [origin]
// Fresh random wallets on every run: independent of the local database state. Not part of `npm test`.
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

const base = process.argv[2] ?? 'http://127.0.0.1:30207'
const origin = process.argv[3] ?? 'https://blockcert.local'
const alice = privateKeyToAccount(generatePrivateKey())
const bob = privateKeyToAccount(generatePrivateKey())
const carol = privateKeyToAccount(generatePrivateKey())

let failures = 0
function check(name, condition, extra = '') {
  console.log(`${condition ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`)
  if (!condition) failures++
}

async function call(path, { method = 'GET', json, form, cookie, headers = {} } = {}) {
  const h = { origin, accept: 'application/json', ...headers }
  let body
  if (json) { h['content-type'] = 'application/json'; body = JSON.stringify(json) }
  if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString() }
  if (cookie) h.cookie = cookie
  const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' })
  const text = await res.text()
  let data = null
  try { data = JSON.parse(text) } catch {}
  return { res, data, text }
}

async function siwe(account, cookie) {
  const nonce = await call('/auth/nonce', { method: 'POST', json: { address: account.address, chainId: 2118 }, cookie })
  const message = nonce.data?.message
  const signature = await account.signMessage({ message })
  const verify = await call('/auth/verify', { method: 'POST', json: { message, signature }, cookie })
  return { nonce, message, signature, verify }
}

// 1. Anonymous access
let r = await call('/wallet', { headers: { accept: 'text/html' } })
check('anonymous /wallet redirects to /login', r.res.status === 302 && r.res.headers.get('location')?.endsWith('/login'))
r = await call('/verify', { headers: { accept: 'text/html' } })
check('verify page is public', r.res.status === 200)

// 2. Login (registration) with Alice
const login = await siwe(alice)
check('nonce message has the right domain', login.message?.startsWith(`${new URL(origin).host} wants you to sign in`), login.message?.split('\n')[0])
check('nonce message has the origin URI', login.message?.includes(`URI: ${origin}`))
check('login ok', login.verify.res.status === 200 && login.verify.data?.redirect === '/certifications', JSON.stringify(login.verify.data))
const setCookie = login.verify.res.headers.get('set-cookie') ?? ''
check('session cookie is __Host-, HttpOnly, Secure, SameSite=Lax', /__Host-bc_session=/.test(setCookie) && /HttpOnly/i.test(setCookie) && /Secure/i.test(setCookie) && /SameSite=Lax/i.test(setCookie))
const aliceCookie = setCookie.split(';')[0]

// 3. Replay of the same signed message
r = await call('/auth/verify', { method: 'POST', json: { message: login.message, signature: login.signature } })
check('replay rejected with 409', r.res.status === 409, JSON.stringify(r.data))

// 4. Wrong signer
const forged = await call('/auth/nonce', { method: 'POST', json: { address: alice.address, chainId: 1 } })
r = await call('/auth/verify', { method: 'POST', json: { message: forged.data.message, signature: await bob.signMessage({ message: forged.data.message }) } })
check('signature by another wallet rejected with 401', r.res.status === 401)

// 5. Wallet page
r = await call('/wallet', { cookie: aliceCookie, headers: { accept: 'text/html' } })
check('wallet page lists Alice', r.res.status === 200 && r.text.includes(alice.address.toLowerCase()))

// 6. Cannot disconnect the only wallet
const aliceWalletId = Number(r.text.match(/\/wallet\/(\d+)\/disconnect/)?.[1])
r = await call(`/wallet/${aliceWalletId}/disconnect`, { method: 'POST', form: {}, cookie: aliceCookie })
check('only wallet cannot be disconnected', r.res.headers.get('location')?.endsWith('notice=last_wallet'))

// 7. Link Bob while signed in as Alice
const link = await siwe(bob, aliceCookie)
check('Bob linked to Alice account', link.verify.data?.redirect === '/wallet?notice=wallet_linked', JSON.stringify(link.verify.data))
r = await call('/wallet', { cookie: aliceCookie, headers: { accept: 'text/html' } })
const bobWalletId = Number([...r.text.matchAll(/\/wallet\/(\d+)\/disconnect/g)].map((m) => m[1]).find((id) => Number(id) !== aliceWalletId))
check('wallet page lists Bob', r.text.includes(bob.address.toLowerCase()))

// 8. Bob signs in alone -> same account
const bobLogin = await siwe(bob)
const bobCookie = (bobLogin.verify.res.headers.get('set-cookie') ?? '').split(';')[0]
r = await call('/wallet', { cookie: bobCookie, headers: { accept: 'text/html' } })
check('Bob login reaches the same account (sees Alice wallet)', r.text.includes(alice.address.toLowerCase()))

// 9. Session wallet cannot be disconnected; other wallet can be set primary and disconnected
r = await call(`/wallet/${bobWalletId}/disconnect`, { method: 'POST', form: {}, cookie: bobCookie })
check('current session wallet cannot be disconnected', r.res.headers.get('location')?.endsWith('notice=current_session_wallet'))
r = await call(`/wallet/${bobWalletId}/primary`, { method: 'POST', form: {}, cookie: aliceCookie })
check('set primary', r.res.headers.get('location')?.endsWith('notice=primary_updated'))
r = await call(`/wallet/${bobWalletId}/disconnect`, { method: 'POST', form: {}, cookie: aliceCookie })
check('disconnect Bob from Alice session', r.res.headers.get('location')?.endsWith('notice=wallet_disconnected'))

// 10. Record-level access: unknown / foreign id
r = await call('/wallet/999999/primary', { method: 'POST', form: {}, cookie: aliceCookie })
check('foreign wallet id gives 404', r.res.status === 404)
const carolLogin = await siwe(carol)
const carolCookie = (carolLogin.verify.res.headers.get('set-cookie') ?? '').split(';')[0]
r = await call(`/wallet/${aliceWalletId}/primary`, { method: 'POST', form: {}, cookie: carolCookie })
check('another user cannot touch Alice wallet (404)', r.res.status === 404)
r = await call(`/wallet/${aliceWalletId}/disconnect`, { method: 'POST', form: {}, cookie: carolCookie })
check('another user cannot disconnect Alice wallet (404)', r.res.status === 404)
r = await call('/wallet', { cookie: carolCookie, headers: { accept: 'text/html' } })
check('Carol does not see Alice wallet', r.res.status === 200 && !r.text.includes(alice.address.toLowerCase()))
r = await call('/wallet/abc/primary', { method: 'POST', form: {}, cookie: aliceCookie })
check('invalid id gives 422', r.res.status === 422)

// 11. CSRF on form actions
r = await call(`/wallet/${aliceWalletId}/primary`, { method: 'POST', form: {}, cookie: aliceCookie, headers: { origin: 'https://evil.test' } })
check('cross-origin form post blocked (403)', r.res.status === 403)

// 12. Invalid input
r = await call('/auth/nonce', { method: 'POST', json: { address: 'not-an-address', chainId: 1 } })
check('invalid address rejected (422)', r.res.status === 422)

// 13. Logout
r = await call('/logout', { method: 'POST', form: {}, cookie: aliceCookie })
check('logout redirects to /login', r.res.headers.get('location')?.endsWith('/login'))
r = await call('/wallet', { cookie: aliceCookie, headers: { accept: 'text/html' } })
check('session invalid after logout', r.res.status === 302)

console.log(failures === 0 ? '\nALL OK' : `\n${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
