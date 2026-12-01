# SIP-007 — Verifica pubblica dei documenti

- Stato: ✅ Completato
- Area: Verifica
- Segnalato: 2026-11-30

## Contesto

Chi riceve un documento certificato (cliente, revisore) deve poterlo verificare senza creare un account: è lo scopo stesso della certificazione. Decisione presa: la verifica è pubblica.

## Proposta

- **Pagina `/verify` senza login:** il visitatore sceglie il file (l'hash si calcola nel browser), la catena e la tx. In alternativa apre un link condivisibile che ha già catena e tx.
- **Link condivisibile dalla dashboard:** per ogni certificazione confermata, con pulsante "copia". Contiene solo catena e tx: chi lo riceve ha già il file.
- **Esito:** il Worker legge la tx e il registry e mostra:
  - se l'hash della tx coincide con quello del file;
  - se la tx è riuscita;
  - il wallet certificatore;
  - data e ID della certificazione on-chain;
  - il link all'explorer.

## Criteri di accettazione

- Si mostrano solo dati on-chain, mai dati del database (titolo, tipo, account).
- Non esiste una ricerca pubblica "questo hash è presente?" sul database: permetterebbe di risalire a chi ha certificato cosa.
- Limite di richieste per IP sulla verifica, con un 429 chiaro.
- Dopo una verifica, il pulsante resta bloccato 60 secondi con un conto alla rovescia, e il server rifiuta nuovi controlli dallo stesso client per lo stesso tempo (richiesta dell'utente).
- Cache dei risultati delle tx confermate, che non cambiano.
- Il file non viene mai inviato al server.

## Impatto

- `src/services/verification.ts`, `src/routes/verify.tsx`, `src/views/VerifyPage.tsx`, `public/js/verify.js`.
- Dashboard: link di verifica per le richieste confermate (`CertificationsPage.tsx`, `certifications.js`).
- `wrangler.jsonc`: binding `VERIFY_RATE_LIMITER` (Rate Limiting di Workers, 30 verifiche al minuto per IP) e variabile `VERIFY_COOLDOWN_SECONDS` (60).
- `migrations/0002_verify_cooldown.sql`, `src/services/cooldown.ts`.

## Note implementative

- La verifica dimostra solo che "l'indirizzo X ha registrato l'hash H alla data T". Per associare X a un'identità servirebbe un'etichetta pubblica scelta dall'utente o un nome ENS (decisione futura).
- Alternativa a costo zero: il browser legge la catena direttamente da un RPC pubblico. Contro: affidabilità dell'RPC e host da aggiungere alla CSP. Oggi si sceglie la verifica dal Worker.
- Base per il certificato PDF con QR code (SIP-018 del progetto Yii2), che punterà al link condivisibile.
- **Esiti possibili:** `verified`, `certified_in_other_tx`, `different_document`, `not_a_certification`, `reverted`, `not_registered`, `pending`, `tx_not_found`. La decisione è una funzione pura.
- **`certified_in_other_tx`:** la tx indicata è una certificazione di quel documento ma è fallita (tipicamente un duplicato), mentre lo stesso wallet lo ha certificato in un'altra tx. La pagina dice che il documento è autentico e mostra la tx che lo certifica. Prima della correzione mostrava solo "transazione fallita", corretto per la tx ma fuorviante per il documento (segnalato dall'utente).
- **Condizioni per `verified`:**
  - tx riuscita;
  - destinatario = registry della catena;
  - hash nel calldata = hash del file;
  - conferme minime raggiunte;
  - registry che conferma la certificazione per il mittente della tx.
  Senza la lettura del registry l'esito non è mai `verified`.
- **Cache:** con la Cache API di Workers, solo per gli esiti definitivi (`verified`, `certified_in_other_tx`, `different_document`, `not_a_certification`, `reverted`), per 24 ore. La chiave include una versione della logica, catena, tx e hash del file: cambiando la logica, i risultati vecchi vengono ignorati. Su `workers.dev` la Cache API non memorizza: serve il dominio personalizzato (SIP-012).
- **Limite di richieste:** si applica prima della cache e conta per IP (`cf-connecting-ip`). In sviluppo locale tutte le richieste condividono lo stesso budget.
- **Cooldown per client:**
  - **Server:** un solo statement atomico in D1 (inserimento o aggiornamento solo se il cooldown precedente è scaduto), quindi due richieste parallele non passano entrambe. Durante l'attesa risponde 429 con `retryAfter` e l'header `Retry-After`. Ogni risposta successiva indica i secondi di attesa (`cooldown`).
  - **Chiave:** un HMAC dell'IP con `NONCE_SECRET`; l'IP in chiaro non viene salvato. Le righe scadute sono rimosse dal cron.
  - **Cosa non lo attiva:** input non valido e catena non abilitata (422), perché non viene controllato nulla.
  - **Ordine dei controlli:** limite per IP, poi cooldown, poi cache.
  - **Browser:** il pulsante mostra "Nuovo controllo tra N s" e si riabilita a 0. L'istante di sblocco resta in `localStorage`, quindi sopravvive a un ricaricamento; in ogni caso decide il server.
  - **In locale:** senza Cloudflare davanti, chi non invia `cf-connecting-ip` condivide la stessa chiave.
- **Output sicuro:** il risultato è costruito nel DOM solo con `textContent`. I parametri del link (`chain`, `tx`) si usano per precompilare solo se validi, altrimenti sono ignorati e mai rimostrati.
- **Explorer:** si aggiunge il link alla tx, che funzionerà quando `explorer.local` sarà disponibile (SIP-010). Al posto dell'explorer, questa pagina mostra i dati letti dalla catena (decisione dell'utente).

## Verifica repository

- `test/verification.test.ts` (14 test): tutti gli esiti, mai `verified` senza conferma del registry, lettura del registry solo quando serve, cache solo per gli esiti definitivi.
- `test/e2e/verify-smoke.mjs` contro `wrangler dev` e la Besu napay (18 controlli), con una certificazione vera creata dall'app:
  - documento autentico verificato, con wallet certificatore, data e numero;
  - nessun dato del DB nella risposta (il titolo non compare);
  - seconda risposta dalla cache;
  - file diverso, tx che non è una certificazione, tx fallita, tx inesistente;
  - catena disabilitata e hash malformato: 422;
  - link condivisibile precompilato; input malevolo nel link non riflesso;
  - link presente in dashboard;
  - limite di richieste: 429 con messaggio chiaro;
  - tx duplicata fallita: esito `certified_in_other_tx` con la tx originale;
  - cooldown: la risposta indica 60 secondi; lo stesso client riceve subito 429 con `retryAfter` e `Retry-After`; un altro client non è bloccato; input non valido e catena sconosciuta non avviano il cooldown; 5 click in parallelo, ne passa esattamente 1; il limite per IP risponde ancora con il suo messaggio.
- `test/cooldown.test.ts`: lettura della configurazione, chiave HMAC stabile, diversa per IP e segreto, senza IP in chiaro.
- Smoke del login e della certificazione rilanciati senza regressioni.
