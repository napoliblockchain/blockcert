# BlockCert Worker

Certificazione di documenti su blockchain. Gira su Cloudflare Workers: Hono, D1, viem.
Il file non lascia mai il dispositivo dell'utente: si certifica solo il suo hash SHA-256.

## Avvio locale

```bash
npm install
cp .dev.vars.example .dev.vars   # poi impostare NONCE_SECRET (openssl rand -hex 32)
npm run db:migrate:local
npm run dev                      # https://blockcert.local (via proxy locale) -> 127.0.0.1:30207
```

Per lo sviluppo locale non servono credenziali Cloudflare.

## Script

| Comando | Cosa fa |
| --- | --- |
| `npm run dev` | Worker + D1 locale |
| `npm test` | Test unitari |
| `npm run typecheck` | Controllo dei tipi (sorgenti e test) |
| `npm run db:migrate:local` / `:staging` / `:production` | Migration D1 (locale o remoto per ambiente) |
| `npm run vendor:sync` | Copia Tabler, pdf-lib e uqr in `public/vendor` |
| `npm run cf-typegen` | Rigenera i tipi delle binding |
| `node test/e2e/siwe-smoke.mjs` | Smoke test del login (con `npm run dev` attivo) |
| `node test/e2e/certification-smoke.mjs` | Smoke test della certificazione (con `npm run dev` e `chain:up`) |
| `node test/e2e/document-types-smoke.mjs` | Smoke test dei tipi documento (con `npm run dev` attivo) |
| `node test/e2e/rpc-smoke.mjs` | Smoke test del proxy RPC per il wallet (con `npm run dev` e `chain:up`) |
| `node test/e2e/search-smoke.mjs` | Smoke test della ricerca (con `npm run dev` attivo) |
| `node test/e2e/verify-smoke.mjs` | Smoke test della verifica pubblica (consuma il limite di richieste per un minuto) |
| `npm run contracts:test` | Test del contratto (Foundry via Docker) |
| `npm run contracts:check-london` | Deploy e certificazione di prova su chain locale `london` |
| `npm run chain:up` / `chain:down` | Accende la Besu napay se serve e il ponte su `127.0.0.1:8545` / spegne solo il ponte |
| `npm run contracts:deploy-napay-dev` | Deploy del registry sulla Besu napay di sviluppo |
| `npm run contracts:deploy-2118` | Deploy del registry sulla chain 2118 di produzione, per ambiente (procedura in SIP-012) |
| `npm run test:integration` | Adapter EVM contro la Besu napay (variabili `INTEGRATION_*`) |

## Documentazione

Architettura, decisioni, lavoro fatto e da fare: [docs/sip](docs/sip/README.md).
