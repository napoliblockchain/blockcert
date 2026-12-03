# SIP-012 — Deploy su Cloudflare

- Stato: ✅ Completato
- Area: Deploy
- Segnalato: 2026-11-30

## Contesto

Il Worker oggi gira solo in locale. Per l'esercizio servono un database D1 remoto, i secret, un dominio e una procedura di deploy ripetibile. La chain è la 2118 di produzione (TTS POA), il cui RPC accetta solo gli IP delle VPS napay e Fidelity: né il Worker (IP di uscita non fissi) né MetaMask degli utenti possono raggiungerlo.

## Decisioni (2026-12-01, utente)

- **Chain:** 2118 di produzione, coerente con napay.
- **Accesso RPC:**
  - il Worker chiama il nodo con un token (header `Authorization: Bearer`), controllato da Caddy oltre all'allowlist IP;
  - MetaMask non parla mai col nodo: usa il proxy filtrato del Worker `/rpc/eip155:2118`;
  - Besu resta chiuso a internet.
- **Dominio:** prima `workers.dev`, dominio personalizzato in seguito.
- **Dominio personalizzato (2026-12-02):**
  - `blockcert.napoliblockchain.it` tramite Cloudflare for SaaS, con il Worker come origine;
  - i DNS di napoliblockchain.it restano su Aruba: all'amministratore si chiede un solo CNAME;
  - dominio di appoggio su Cloudflare: jamprojects.it (dell'utente). Cambiano solo i nameserver, la registrazione resta su IONOS;
  - scartati: spostare tutta la zona napoliblockchain.it su Cloudflare (pesa sull'amministratore) e un proxy su VPS (IP dei client persi per il rate limiting, origine diversa per login e CSRF, `workers.dev` aggirabile, un punto di guasto in più).
- **Ambienti:** staging e produzione, con Worker, D1 e contratto distinti.

## Proposta

1. Proxy RPC per il wallet nel Worker e header di autenticazione verso il nodo.
2. Caddy della VPS chain: accesso con token (repository napay).
3. Ambienti `staging` e `production` in `wrangler.jsonc`.
4. Deploy del contratto sulla 2118, uno per ambiente, con owner dell'utente.
5. Login Cloudflare (utente), D1, secret, migration, deploy di staging, prove, poi produzione.

## Criteri di accettazione

- Il deploy si ripete con gli stessi comandi, documentati.
- Nessun secret nel repository né nei log.
- HSTS e cookie `Secure` attivi sul dominio di produzione.
- Rate limiting attivo sulla verifica pubblica (SIP-007) e sul proxy RPC prima dell'apertura.
- Il proxy RPC inoltra solo letture e transazioni `certify()` verso il registry, firmate da wallet collegati a un account BlockCert attivo.
- Backup: procedura di export del D1 documentata.

## Impatto

- `src/routes/rpc.ts` (proxy), `src/chains/evm/rawTx.ts` (controllo della transazione firmata), `rpcEndpointFor` in `src/chains/registry.ts`; gli adapter ricevono URL e header invece della sola URL.
- Nuovi campi delle catene: `rpcAuthSecret` (nome del secret col token), `rpcProxy` (abilita `/rpc/<catena>`).
- Rate limiter `RPC_RATE_LIMITER` (300 chiamate al minuto per IP) e `RPC_TX_RATE_LIMITER` (10 transazioni al minuto per wallet).
- `wrangler.jsonc`: sezioni `env.staging` e `env.production`.
- `contracts/script/deploy-2118.sh`, `npm run contracts:deploy-2118`, registro dei deploy in `contracts/deployments/`.
- Repository napay, branch `feature/chain-rpc-token` (commit `7d0cb1f`): `docker/chain/prod/{Caddyfile,compose.yml,.env.example}`.

## Note implementative

- **Proxy RPC:**
  - **letture ammesse:** chainId, blocchi, saldi, codice, nonce, transazioni e ricevute, `eth_call`, `eth_estimateGas`, prezzo del gas;
  - **rifiutati:** `eth_getLogs` (pesante) e i metodi di amministrazione/debug;
  - **scritture:** solo `eth_sendRawTransaction` di una `certify(bytes32)` verso il registry della catena, senza valore, con protezione dal replay (EIP-155), gas massimo 500.000. `certify` ne usa circa 150-165 mila;
  - **mittente:** ricavato dalla firma, deve essere un wallet collegato a un account attivo. Con gas a zero, altrimenti chiunque potrebbe riempire la chain gratis;
  - **CORS:** solo per le estensioni dei wallet e le pagine di BlockCert. I client nativi (senza `Origin`) sono ammessi, gli altri siti ricevono 403. Nessun cookie;
  - **errori:** in formato JSON-RPC; i guasti del nodo diventano un messaggio generico.
- **Token del nodo:**
  - se la catena dichiara `rpcAuthSecret` e il secret manca o è più corto di 32 caratteri, il Worker non chiama il nodo (fail secure);
  - Caddy rimuove l'header prima di inoltrare a Besu.
- **Caddy:**
  - `RPC_AUTH_TOKEN` è obbligatorio nel compose: un valore vuoto blocca l'avvio invece di aprire l'RPC;
  - verificato in locale con l'immagine `caddy:2.8.4-alpine` di produzione: token giusto inoltrato; token sbagliato, assente o vuoto e GET chiusi;
  - il branch `feature/v2-chain-explorer` di napay modifica lo stesso Caddyfile: al merge va riconciliato (segnalato nel file di coordinamento napay).
- **Contratto:**
  - un registry per ambiente, così le prove di staging non si mescolano con la produzione;
  - firmatario: chiave usa e getta senza privilegi (gas zero), in `contracts/.foundry-home/` (esclusa da git);
  - owner: un indirizzo dell'utente, che può mettere in pausa il registry e trasferirne la proprietà in due passi. Sulla 2118 non c'è una multisig (Safe non deployato): l'owner è un wallet singolo, conservato con cura;
  - `forge script` (v1.10.1) non supporta header RPC: il deploy usa `cast send --create` sul bytecode compilato;
  - lo script controlla codice e owner sulla catena e rifiuta un secondo deploy per lo stesso ambiente (salvo `FORCE=1`). Provato sulla Besu locale.
- **Wallet già configurato con un altro nodo:**
  - se il wallet conosce già la 2118 con un altro RPC, la catena non viene riaggiunta e il registry non si trova;
  - prima di firmare l'app controlla il codice del registry tramite il wallet. Se manca, chiede al wallet di aggiungere l'RPC del proxy alla rete esistente (MetaMask propone l'aggiornamento della rete), poi ricontrolla;
  - se l'utente rifiuta, compaiono le istruzioni manuali (`public/js/walletNode.js`, `test/walletNode.test.ts`).
  - il wallet rifiuta l'aggiornamento senza popup se la rete esistente ha un altro simbolo della valuta. BlockCert usa `ETH` come napay (`WALLET_CHAIN_SYMBOL`); TTS è un token ERC-20 a 2 decimali, non la moneta nativa. Il motivo del rifiuto finisce nella console del browser;
  - provato con MetaMask (2026-12-01): popup di aggiornamento della rete, poi certificazione confermata.
- **MetaMask Mobile, rete aggiunta dal sito (2026-12-03):**
  - la 8.22 autorizza la rete nuova senza account, poi rifiuta la transazione con "must provide an Ethereum address" (errore visto su iPhone, causa letta nel sorgente pubblico);
  - l'app richiede di nuovo l'accesso agli account, ricontrolla account e rete e riprova una sola volta. Il rifiuto arriva prima dell'invio, quindi la transazione non può partire due volte (`public/js/walletTx.js`, `test/walletTx.test.ts`);
  - confermato in produzione da iPhone: stessa richiesta, prima rifiutata, inviata dopo il deploy della correzione.
- **Nonce dalla catena locale (solo sviluppo):** la Besu napay locale usa lo stesso chainId 2118. MetaMask calcola il nonce anche dalla propria cronologia, quindi può inviare allo staging un nonce già usato in locale. La tx resta nel pool senza conferma e la richiesta scade da sola. Rimedio: in MetaMask cancellare i dati dell'attività (nelle versioni recenti in Impostazioni → Developer options, nelle precedenti in Avanzate). Gli utenti reali non hanno la catena locale.
- **Explorer:** nessun explorer pubblico per la 2118. I link alle transazioni aprono la pagina di verifica di BlockCert (`explorerTxUrl`), che è anche l'URL proposto a MetaMask come explorer.
- **Configurazione:** finché il registry di un ambiente è l'indirizzo zero, la catena risulta disabilitata (fail secure).
- I Cron Trigger e D1 sono inclusi nel piano Workers. Le Queues non servono (SIP-006).
- **Dominio personalizzato (configurazione di produzione):**
  - route del Worker `blockcert.napoliblockchain.it/*` sulla zona jamprojects.it (indicata per id, non è un segreto);
  - `workers_dev` e `preview_urls` spenti: in produzione l'app ha una sola origine. Login SIWE, CSRF e CORS del proxy ricavano dominio e origine dalla richiesta, quindi il codice non cambia;
  - RPC per il wallet e link alle transazioni su `https://blockcert.napoliblockchain.it`;
  - zona jamprojects.it su Cloudflare: tutti i record esistenti "DNS only", così `poa`, `explorer`, le app personali e la posta non passano da Cloudflare. Elenco e confronto in `documents/infrastruttura/dns-jamprojects-it.md`.
- **Da fare dopo l'apertura (dalla checklist del progetto Yii2):**
  - alert sugli eventi `Paused`, `Unpaused`, `OwnershipTransferred`;
  - procedura d'emergenza per `pause()`;
  - deploy deterministico (CREATE2), solo se servirà lo stesso indirizzo su più catene.

## Procedura

Comandi dalla cartella del repository. I segreti non passano mai dalla chat né dai log.

1. **Login Cloudflare (utente):** `npx wrangler login`, poi `npx wrangler whoami`.
2. **Database:** `npx wrangler d1 create blockcert-staging` e `npx wrangler d1 create blockcert`; gli id vanno in `wrangler.jsonc` (`env.<ambiente>.d1_databases`).
3. **Token del nodo:** `umask 077; openssl rand -hex 32 > contracts/.foundry-home/rpc-auth-2118.token`. Lo stesso file serve per il Caddy della VPS, i secret del Worker e il deploy del contratto.
4. **VPS chain (utente, un passo alla volta):**
   - copiare i tre file del branch napay `feature/chain-rpc-token` in `/opt/napay-chain/prod`;
   - aggiungere `RPC_AUTH_TOKEN=<token>` al `.env` (copiato dal file locale, mai in chat);
   - `docker compose up -d caddy`;
   - provare dal PC una chiamata `eth_chainId` con e senza token.
5. **Contratto:**
   - `BC_ENV=staging REGISTRY_OWNER=<tuo indirizzo> npm run contracts:deploy-2118`;
   - l'indirizzo stampato va in `env.staging` di `wrangler.jsonc`;
   - stessa cosa con `BC_ENV=production`.
6. **Secret** (per ogni ambiente, `--env staging` / `--env production`):
   - `NONCE_SECRET`: `openssl rand -hex 32 | npx wrangler secret put NONCE_SECRET --env <ambiente>`;
   - `RPC_URL_TTS`: `https://poa.jamprojects.it`;
   - `RPC_AUTH_TTS`: `npx wrangler secret put RPC_AUTH_TTS --env <ambiente> < contracts/.foundry-home/rpc-auth-2118.token`.
7. **Primo deploy di staging:** `npx wrangler deploy --env staging`. Con l'URL `*.workers.dev` ottenuto si sostituisce `ACCOUNT-SUBDOMAIN` in `wrangler.jsonc`, poi si ripete il deploy.
8. **Migration:** `npm run db:migrate:staging` (in produzione `npm run db:migrate:production`).
9. **Prove su staging:**
   - typecheck, test, audit;
   - smoke test con URL e origine di staging;
   - certificazione vera con MetaMask tramite il proxy.
10. **Dominio personalizzato:**
    - zona jamprojects.it su Cloudflare (utente): "Connect a domain", piano Free, record importati e riportati tutti in "DNS only", confronto record per record tra i nameserver IONOS e Cloudflare, poi nameserver Cloudflare nel pannello IONOS;
    - dopo l'attivazione della zona (utente): un nome tecnico in proxy (es. `blockcert-origin.jamprojects.it`, A verso un indirizzo fittizio di documentazione) come fallback origin in SSL/TLS → Custom Hostnames, poi il custom hostname `blockcert.napoliblockchain.it`;
    - amministratore di napoliblockchain.it (Aruba): CNAME `blockcert` verso il nome tecnico, più gli eventuali TXT di convalida indicati da Cloudflare;
    - il deploy può precedere i record: il Worker risponde appena Cloudflare convalida l'hostname.
11. **Produzione:**
    - migration prima del deploy (`npm run db:migrate:production`);
    - il Worker non esiste finché non lo si pubblica, e `wrangler secret put` lo creerebbe vuoto: i secret stanno in `.secrets/production.json` (permessi 600, escluso da git, `NONCE_SECRET` generato a parte, token letto dal file locale) e salgono col primo deploy: `npx wrangler deploy --env production --secrets-file .secrets/production.json`;
    - dopo il primo deploy il file si cancella; le rotazioni successive usano `wrangler secret put`.
12. **Backup del D1:** `npx wrangler d1 export blockcert --env production --remote --output <file>.sql`, file conservato fuori dal repository (contiene wallet e IP degli utenti), in `documents/progetti/napoliblockchain/backup/blockcert/`, dove git ignora i dump.

## Verifica repository

- **Proxy, token e controllo delle transazioni:**
  - `test/rpcProxy.test.ts` (30 test):
    - CORS e origini;
    - forma delle richieste JSON-RPC e metodi rifiutati;
    - inoltro con il token;
    - transazioni: valida, catena sbagliata, altro destinatario, altri dati, valore, gas, non firmata, senza EIP-155;
    - wallet non collegato, limiti per IP e per wallet, batch, corpo troppo grande, guasto del nodo, token mancante;
  - `test/registry.test.ts` (4 test su `rpcEndpointFor`).
- **`test/e2e/rpc-smoke.mjs`** (11 controlli, tutti ok, sulla Besu napay):
  - letture e CORS;
  - una certificazione vera inviata attraverso il proxy e confermata;
  - wallet non collegato e trasferimento rifiutati.
- **Configurazione:** `wrangler deploy --dry-run` valido per staging e produzione.
- **Script di deploy del contratto:** provato sulla Besu locale (registry creato, owner verificato, secondo deploy rifiutato, input non validi rifiutati).
- **Caddy:** verificato in locale (vedi note).
- **Stato al 2026-12-01:**
  - passi 1-9 completati per lo staging (`https://blockcert-staging.blockcert-worker.workers.dev`);
  - D1 creati (staging e produzione), migration di staging applicate;
  - Caddy della VPS chain aggiornato dall'utente e verificato (anche la VPS app napay raggiunge l'RPC);
  - registry di staging `0x4dad24f7ff11668da3e367f3f79667d94eafcd9e` (blocco 118173, owner dell'utente, `contracts/deployments/2118-staging.json`).
  - registry di produzione `0x68258089c17bb10cf700ecc9d63aa35ec2d4894b` (blocco 122797, stesso owner, `contracts/deployments/2118-production.json`), owner verificato sulla chain.
- **Smoke test sullo staging, tutti ok:**
  - login, tipi documento, ricerca;
  - proxy RPC: una certificazione vera inviata da Cloudflare attraverso il proxy e confermata sulla 2118.
- **Prova con MetaMask reale sullo staging (2026-12-01), ok:**
  - firma e invio tramite il proxy, commissione 0;
  - prima tx bloccata per il nonce della catena locale (vedi note); dopo la pulizia dell'attività, certificazione confermata;
  - attestato PDF e verifica pubblica ok.
- **Produzione, stato al 2026-12-02:**
  - D1: migration applicate (13 tabelle, tipo di sistema presente);
  - zona jamprojects.it attiva su Cloudflare, delega del registro `.it` aggiornata, record esistenti tutti "DNS only";
  - Cloudflare for SaaS attivato (richiede una carta sull'account; i primi 100 hostname sono inclusi);
  - fallback origin `blockcert-origin.jamprojects.it` (A fittizio in proxy) attivo;
  - custom hostname `blockcert.napoliblockchain.it` con validazione HTTP (rinnovo automatico finché esiste il CNAME);
  - in Aruba: CNAME `blockcert` verso `blockcert-origin.jamprojects.it` e TXT `_cf-custom-hostname.blockcert` di pre-validazione, visibili dopo circa 40 minuti;
  - primo deploy di produzione con i secret dal file, poi file cancellato; secret registrati come `secret_text`;
  - nessun indirizzo `workers.dev` (risponde 404).
- **Smoke test di produzione, tutti ok:**
  - certificato valido emesso da Cloudflare;
  - `/` reindirizza al login, login e verifica pubblica rispondono, asset caricati;
  - intestazioni di sicurezza presenti (HSTS, CSP, frame, tipo, referrer);
  - proxy RPC: chain id 2118, numero di blocco, metodo non consentito rifiutato.
- **Certificazione vera in produzione (2026-12-03), ok:** inviata dall'utente con MetaMask e confermata al blocco 154350.
- **Backup (2026-12-03), ok:** primo export del D1 di produzione, ripristinato in un SQLite temporaneo (integrità e chiavi esterne a posto). È manuale, senza pianificazione.
