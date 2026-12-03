# SIP-002 — Accesso con Sign-In with Ethereum e gestione wallet

- Stato: ✅ Completato
- Area: Autenticazione / Wallet
- Segnalato: 2026-11-30

## Contesto

Nel progetto Yii2 l'accesso era con email e password, e il wallet MetaMask veniva collegato a parte firmando un nonce. Le password sono un rischio (custodia, reset, furto) e un doppio passaggio per l'utente, che deve comunque avere un wallet per certificare.

## Proposta

Usare il wallet come identità, con lo standard EIP-4361 (Sign-In with Ethereum):
- **Primo accesso:** crea l'account, con quel wallet come principale.
- **Accessi successivi:** con uno qualunque dei wallet collegati.
- **Da utente già connesso:** la stessa firma collega un ulteriore wallet all'account.
- **Gestione:** pagina wallet con elenco, scelta del principale e scollegamento.
- **Admin:** definiti da una lista di indirizzi in configurazione.

## Criteri di accettazione

- Non esistono password, né nel database né nell'interfaccia.
- Il messaggio da firmare contiene dominio e origine del sito. Una firma ottenuta su un altro dominio viene rifiutata.
- Il nonce scade dopo 5 minuti, è legato all'indirizzo e si può usare una volta sola (un replay riceve 409).
- La firma di un wallet diverso da quello dichiarato viene rifiutata (401).
- Un wallet appartiene a un solo account.
- Non si può scollegare:
  - l'unico wallet (si perderebbe l'accesso);
  - un wallet usato da richieste di certificazione;
  - il wallet della sessione in corso.
- Le azioni sui wallet di un altro utente restituiscono 404 e non mostrano i suoi dati.
- Login, registrazione, logout, collegamento, wallet principale, scollegamento e firme rifiutate finiscono nell'audit log.

## Impatto

- Rotte: `/login`, `/auth/nonce`, `/auth/verify`, `/logout`, `/wallet` e relative azioni.
- Servizi: SIWE, account, sessioni.
- Pagine: login, wallet. Script browser `public/js/siwe.js`.
- Schema:
  - utente senza email e password;
  - sessione con wallet e ruolo;
  - tabella dei nonce consumati.

## Note implementative

- **Nonce senza stato:** valore casuale + scadenza + HMAC con il secret `NONCE_SECRET` (almeno 32 caratteri). Prima di una firma valida non si scrive nulla in D1, quindi chi chiede nonce in massa non riempie il database.
- **Firma:** verificata in locale con viem, senza chiamate RPC. Funziona per i wallet EOA; gli smart wallet ERC-1271 sono fuori ambito.
- **Creazione account:** utente e primo wallet nascono in una sola transazione D1.
- **Limite di tentativi (2026-12-03):** massimo 20 accessi al minuto per IP, oltre i quali si riceve 429 senza scrivere nulla in D1. Appena pubblicato, il dominio ha ricevuto 89 firme false da 7 IP, ognuna registrata nell'audit log. Il limite non è più basso perché chi usa lo stesso Wi-Fi condivide l'IP.
- **Telefoni (2026-12-03):** Safari e Chrome mobili non hanno un wallet. Al posto del pulsante di accesso compare "Apri in MetaMask", che apre il sito nel browser interno dell'app. Nei browser dei wallet resta il pulsante normale.
- **Ruolo admin:** viene da `ADMIN_ADDRESSES` ed è fissato al login. Un cambio vale dal login successivo.
- **Pulizia:** sessioni scadute e nonce consumati vengono rimossi dal cron.
- **Rischio residuo:** chi perde tutti i wallet perde l'account. Mitigazione: la pagina wallet invita a collegarne un secondo.

## Verifica repository

- Codice: `src/services/siwe.ts`, `src/services/accounts.ts`, `src/routes/auth.tsx`, `src/routes/wallet.tsx`, `public/js/siwe.js`.
- `test/siwe.test.ts` copre:
  - nonce legato all'indirizzo, scaduto, alterato;
  - dominio sbagliato, firmatario sbagliato, messaggio modificato.
- `test/loginRateLimit.test.ts` copre il limite di tentativi, `test/mobileWallet.test.ts` il riconoscimento dei telefoni e il link.
- `test/e2e/siwe-smoke.mjs` (25 controlli, superati sia diretti sia via `https://blockcert.local`) copre:
  - registrazione e login;
  - replay, collegamento del secondo wallet, login con il secondo wallet;
  - regole di scollegamento;
  - IDOR tra utenti, CSRF;
  - logout e invalidazione della sessione.
- Il test di copertura i18n verifica che ogni testo abbia la traduzione italiana.
