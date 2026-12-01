# SIP-001 — Riscrittura su Cloudflare Workers

- Stato: ✅ Completato
- Area: Architettura
- Segnalato: 2026-11-30

## Contesto

BlockCert è nato come applicazione Yii2 (PHP, MySQL, coda su tabella, storage dei file su disco/S3), gestita su server propri con Docker. Per certificare un documento basta però il suo hash: il server non ha bisogno del file e ha poco calcolo da fare (chiamate RPC e database).

## Proposta

Riscrivere l'applicazione come Cloudflare Worker, in un repository nuovo:
- TypeScript + Hono, rendering lato server in JSX;
- D1 come database;
- viem per tutto ciò che riguarda l'EVM;
- un Cron Trigger al posto della coda;
- nessuna conservazione dei documenti: lo SHA-256 viene calcolato nel browser e al server arriva solo l'hash.

Lo smart contract `BlockCertRegistry` resta lo stesso.

## Criteri di accettazione

- Il progetto parte in locale senza credenziali Cloudflare.
- Lo schema D1 non ha colonne per contenuto, nome o percorso dei file.
- Gli header di sicurezza sono attivi su ogni risposta:
  - CSP con script e stili solo dalla stessa origine;
  - anti-framing;
  - HSTS.
- Le richieste che modificano dati da un'altra origine vengono rifiutate (403).
- L'input viene validato lato server. Gli errori verso il client sono generici, i dettagli vanno solo nei log.
- I testi visibili hanno la sorgente in inglese e la traduzione in italiano.

## Impatto

- Repository nuovo `blockcert-worker`. Il progetto Yii2 `blockcert` resta com'era.
- Corrispondenze tra vecchio e nuovo progetto:

  | Yii2 | Worker |
  | --- | --- |
  | MySQL | D1 |
  | Storage documenti | rimosso |
  | Coda | cron + campo `next_check_at` |
  | RBAC | ruolo in sessione |
  | `Yii::t` | catalogo i18n |

## Note implementative

- Struttura:
  - `src/chains` per l'astrazione delle catene;
  - `src/routes` con una sub-app per area;
  - `src/services` per sessioni, account, SIWE e audit;
  - `src/middleware` per sicurezza, sessione e lingua;
  - `src/views` per le pagine;
  - `public/` per gli asset statici;
  - `migrations/` per lo schema D1.
- **Sessioni:** salvate in D1, dove si conserva solo l'hash del token. Cookie `__Host-` con `HttpOnly`, `Secure` e `SameSite=Lax`.
- **Validazione:** schemi zod, con un 422 generico in caso di errore.
- **Dipendenze:** hono, viem, zod. In sviluppo wrangler, vitest, typescript, Tabler.
- **Pool di test Workers scartato:** si portava dietro versioni vulnerabili di wrangler e miniflare. I test unitari girano in Node, quelli end-to-end contro `wrangler dev`.

## Verifica repository

- `wrangler.jsonc`, `migrations/0001_init.sql`, `src/index.ts`, `src/middleware/security.ts`.
- `npm run typecheck` e `npm test` passano; `npm audit` non segnala vulnerabilità.
- Lo smoke test `test/e2e/siwe-smoke.mjs` verifica anche CSRF (403) e input non valido (422).
