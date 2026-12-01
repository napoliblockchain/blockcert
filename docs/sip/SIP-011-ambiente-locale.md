# SIP-011 — Ambiente di sviluppo locale (blockcert.local)

- Stato: ✅ Completato
- Area: Sviluppo
- Segnalato: 2026-11-30

## Contesto

Serve provare l'applicazione in locale, nel browser con MetaMask, senza deploy su Cloudflare. Il login con wallet e la protezione CSRF dipendono dall'origine del sito, che deve essere `https` come in produzione.

## Proposta

- `wrangler dev` emula Worker, D1 e cron in locale. Ascolta solo su `127.0.0.1:30207`.
- Il proxy locale degli sviluppatori espone `https://blockcert.local` verso quella porta.
- Il Worker vede `https://blockcert.local` come origine, con la configurazione `dev` di wrangler.

## Criteri di accettazione

- `npm run dev` parte senza credenziali Cloudflare.
- `https://blockcert.local` risponde e il login con wallet funziona.
- Nessuna porta esposta oltre `127.0.0.1`.

## Impatto

- `wrangler.jsonc` (sezione `dev`), `.dev.vars` (secret locali, esclusi da git), `.dev.vars.example`.
- Proxy locale: file del sito per `blockcert.local` e riga in `/etc/hosts` (già presente).

## Note implementative

- **Primo avvio:**
  1. copiare `.dev.vars.example` in `.dev.vars`;
  2. generare `NONCE_SECRET`;
  3. `npm run db:migrate:local`;
  4. `npm run dev`.
- **Chain locale:** `npm run chain:up` accende la Besu napay se serve e il ponte su `127.0.0.1:8545` (SIP-010).
- **MetaMask:** rete chainId 2118 con RPC `http://127.0.0.1:8545`. Se la rete 2118 esiste già (per esempio con l'RPC di produzione), va scelto questo RPC come predefinito durante lo sviluppo. La dashboard blocca l'invio se il wallet usa un nodo senza il contratto.
- **Cron in locale:** `npm run dev` avvia wrangler con `--test-scheduled`; il cron si attiva chiamando `/__scheduled`.
- **Database locale:** sta in `.wrangler/state`. Per azzerarlo si cancella la cartella e si rilancia la migration.
- **Proxy obbligatorio:** chiamare direttamente `127.0.0.1:30207` funziona per gli script, ma nel browser bisogna passare dal proxy, perché il cookie è `Secure` e l'origine è `https`.

## Verifica repository

- `test/e2e/siwe-smoke.mjs` e `test/e2e/certification-smoke.mjs` superati sia su `http://127.0.0.1:30207` sia su `https://blockcert.local`. Usano wallet nuovi a ogni esecuzione, quindi non dipendono dallo stato del DB locale.
