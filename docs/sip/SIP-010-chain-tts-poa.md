# SIP-010 — Uso della chain POA TTS (chainId 2118)

- Stato: 🔄 In corso
- Area: Blockchain / Infrastruttura
- Segnalato: 2026-11-30

## Contesto

È disponibile una chain POA propria: Besu QBFT con chainId 2118, condivisa da napay (token TTS) e Fidelity, RPC su `poa.jamprojects.it`. Il gas è a zero (`zeroBaseFee`, prezzo minimo 0), quindi deploy e certificazioni non costano nulla. È la candidata per i test e per una prima messa in esercizio senza costi.

## Decisione (2026-11-30)

- **Sviluppo:** su una Besu locale, con le stesse regole della 2118 (QBFT, `london`, gas zero).
- **Chain 2118 di produzione:** riservata a demo ed esercizio.
- **Besu locale = quella dello stack napay** (decisione dell'utente): BlockCert potrà diventare una funzione di napay, quindi condivide chain, token TTS ed explorer.

## Proposta

1. **Registro:** aggiungere la chain 2118 al registro delle catene abilitate.
2. **Deploy:** deploy di `BlockCertRegistry` sulla chain, compilato per `london` (SIP-009).
3. **Accesso RPC:** risolvere l'accesso del Worker e del browser, oggi limitato per IP (vedi note).

## Criteri di accettazione

- Il Worker raggiunge l'RPC della chain senza aprirlo a internet.
- Il wallet dell'utente riesce a inviare la tx `certify` con gas a zero.
- Il contratto è deployato e verificato con una certificazione di prova end-to-end.
- Nessuna modifica all'infrastruttura napay/Fidelity senza approvazione esplicita.

## Impatto

- `wrangler.jsonc` (`CHAINS`, voce `eip155:2118` di sviluppo), secret `RPC_URL_TTS`.
- `dev/chain-bridge/` (ponte locale), `contracts/script/deploy-napay-dev.sh`, `test/integration/napayBesu.test.ts`.
- Caddy della VPS della chain (infrastruttura napay): possibile modifica delle regole di accesso RPC.

## Note implementative

- **Fork della chain:** il genesis attiva solo `berlin` e `london`, quindi niente Shanghai/Cancun. Il contratto va compilato per `london`, altrimenti il deploy fallisce per l'opcode `PUSH0`.
- **RPC del Worker:**
  - Caddy oggi accetta solo gli IP della VPS del wallet e di Fidelity;
  - gli IP di uscita di Cloudflare Workers non sono fissi, quindi non si possono mettere in allowlist;
  - soluzione proposta: un'autenticazione dedicata per il Worker (header segreto o basic auth in Caddy), in aggiunta all'allowlist IP.
- **RPC del browser:** con MetaMask è il browser dell'utente a chiamare l'RPC configurato nella rete, quindi un IP non in allowlist viene bloccato. Opzioni:
  - aggiungere temporaneamente il proprio IP, solo per i test;
  - usare il Worker come proxy RPC per il browser: solo i metodi necessari, con limite di richieste, senza aprire Besu;
  - aprire l'RPC pubblicamente. Contraddice la decisione presa per napay ("RPC mai aperto a internet").
- **Chain di produzione:** la 2118 è in produzione per napay (POS) e Fidelity. Il contratto e le certificazioni di prova restano lì per sempre. In alternativa, per lo sviluppo, si può avviare in locale una Besu con le stesse regole di genesis (gli strumenti esistono già nel progetto napay), e usare la 2118 per demo e produzione.
- **Ponte verso la Besu napay (sviluppo):**
  - la Besu napay (`wallet-besu`) sta sulla rete Docker `napay_local_chain`, che è `internal` e non permette di pubblicare porte;
  - il ponte (`dev/chain-bridge`, nginx con immagine fissata per digest) si collega a quella rete e la espone solo su `127.0.0.1:8545`, per il Worker e per MetaMask. Ha una rete propria che serve solo a pubblicare la porta;
  - è irrigidito: utente non root, filesystem in sola lettura, nessuna capability; accetta solo POST su `/`;
  - nessun file né container di napay viene modificato;
  - `npm run chain:up` accende `wallet-besu` se è spento (solo `docker start`, senza il resto dello stack napay), poi il ponte, e verifica il chainId. `npm run chain:down` spegne solo il ponte;
  - **CORS:** MetaMask chiama l'RPC dall'origine dell'estensione, e Besu rifiuta ogni richiesta con un `Origin` (il nodo napay non ha origini CORS configurate). Il ponte risponde al CORS solo per le estensioni dei wallet e `https://blockcert.local` e non inoltra l'`Origin` a Besu. Le altre origini web ricevono 403: un sito qualunque aperto nel browser non può usare l'RPC locale;
  - il ponte e l'uso della Besu sono annunciati agli agenti napay nel loro file di coordinamento (sezione "Altre sessioni").
- **Chiave di deploy di sviluppo:** generata al primo avvio in `contracts/.foundry-home/`, esclusa da git, permessi 600. Non ha valore (gas zero, chain locale). Non va mai usata su catene reali.
- **Se il volume della chain napay viene ricreato**, il registry sparisce: si rilancia il deploy e si aggiorna l'indirizzo in `CHAINS`.
- **Token TTS:** sono un ERC-20, non la moneta della chain. Non servono per pagare il gas, che è zero: per certificare basta un account qualsiasi nel wallet. Restano utili come wallet di prova già configurato.
- **Explorer:** non avviabile oggi (verifica del 2026-11-30): sulla macchina non ci sono immagini Blockscout. Per napay vanno compilate dai sorgenti dopo un audit delle dipendenze, che ha ancora vulnerabilità High aperte; la build non è mai partita. Le immagini vecchie di prova hanno vulnerabilità note e napay le usa solo su reti isolate. `explorer.local` è il Blockscout per la 2118, in lavorazione nel worktree `feature/v2-chain-explorer` di napay ("candidato locale, non release-ready"), oggi non avviato. Indicizza la chain a cui è collegato: per leggere le tx di BlockCert deve puntare alla stessa Besu su cui certifichiamo. Nel registro delle catene il campo explorer si imposta di conseguenza.
- **Da verificare:** il comportamento di MetaMask con prezzo del gas a zero, in particolare se richiede comunque un saldo minimo. Il wallet napay usa un faucet da 1 ETH per gli indirizzi nuovi.

## Verifica repository

- Sviluppo locale (fatto):
  - `npm run chain:up`: via `127.0.0.1:8545` il chainId è 2118, i blocchi avanzano, il prezzo del gas è 0; GET e PUT danno 403, altri percorsi 404; nessun ascolto fuori da `127.0.0.1`;
  - CORS: preflight e POST dall'origine di MetaMask accettati (204/200), origine estranea 403 sia in POST sia in preflight, richieste senza `Origin` (Worker, script) 200;
  - `npm run contracts:deploy-napay-dev`: registry `0x3c2193bcb75e56eeab984fcb61d205bda15986b6` deployato con gas a zero da una chiave usa e getta senza saldo, certificazione di prova confermata;
  - `npm run test:integration`: adapter EVM verificato contro la Besu napay (SIP-004).
- Accesso RPC alla 2118 di produzione (decisione dell'utente del 2026-12-01, dettagli in SIP-012): token Bearer verso Caddy per il Worker, proxy filtrato `/rpc/eip155:2118` del Worker per il browser. Codice e Caddy pronti e verificati in locale.
- Resta da fare:
  - applicare la modifica di Caddy sulla VPS chain e deployare i registry (SIP-012);
  - deploy di produzione (SIP-012);
  - prova con MetaMask reale e gas a zero (SIP-005);
  - explorer (vedi note).
