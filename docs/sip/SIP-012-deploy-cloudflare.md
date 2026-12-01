# SIP-012 — Deploy su Cloudflare

- Stato: 📋 Aperto
- Area: Deploy
- Segnalato: 2026-11-30

## Contesto

Il Worker oggi gira solo in locale. Per l'esercizio servono un database D1 remoto, i secret, un dominio e una procedura di deploy ripetibile.

## Proposta

1. Login a Cloudflare da terminale, fatto dall'utente (le credenziali non passano dall'assistente).
2. Creazione del database D1 remoto e inserimento del suo id in `wrangler.jsonc`.
3. Migration remote.
4. Secret: `NONCE_SECRET` e un URL RPC per ogni catena abilitata.
   Configurazione `CHAINS` di produzione in una sezione d'ambiente separata di `wrangler.jsonc`: la lista attuale è quella di sviluppo e punta al registry locale.
5. `ADMIN_ADDRESSES` con gli indirizzi degli amministratori.
6. Dominio personalizzato e deploy.
7. Prima del deploy: i controlli locali (typecheck, test, audit).

## Criteri di accettazione

- Il deploy si ripete con gli stessi comandi, documentati.
- Nessun secret nel repository né nei log.
- HSTS e cookie `Secure` attivi sul dominio di produzione.
- Rate limiting attivo sulla verifica pubblica (SIP-007) prima dell'apertura.
- Backup: procedura di export del D1 documentata.

## Impatto

- `wrangler.jsonc`, documentazione del deploy.

## Note implementative

- I Cron Trigger e D1 sono inclusi nel piano Workers. Le Queues non servono (SIP-006).
- La CPU per richiesta è bassa: la firma si verifica in locale e non ci sono password da derivare.
- Da valutare un ambiente di staging separato (D1 e Worker distinti) prima della produzione.
- **Contratto in produzione** (dalla checklist del progetto Yii2):
  - owner su multisig;
  - sorgente verificato sull'explorer;
  - alert sugli eventi `Paused`, `Unpaused`, `OwnershipTransferred`;
  - procedura d'emergenza per `pause()`;
  - ABI e bytecode del deploy archiviati.
- **Deploy deterministico (CREATE2):** stesso indirizzo su tutte le catene. Richiede che sulla catena esista il deployer deterministico, da installare sulle catene Besu.

## Verifica repository

- Da compilare a completamento.
