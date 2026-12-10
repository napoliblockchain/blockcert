# SIP-015 — Certificare da Napay Wallet, senza MetaMask

- Stato: 🔄 In corso
- Area: Certificazione / Wallet
- Segnalato: 2026-12-03

## Contesto

Per certificare un documento oggi serve MetaMask. I soci di Napoli Blockchain usano già Napay Wallet, che lavora sulla stessa blockchain (2118). Installare e configurare un secondo wallet è un ostacolo, soprattutto da telefono.

Napay Wallet può firmare una certificazione: ha la chiave dell'utente, le librerie di firma e l'accesso al nodo. Manca una funzione che lo faccia.

## Proposta

Aggiungere a Napay Wallet una pagina "Certifica un documento":
1. L'utente sceglie il file. L'impronta si calcola sul dispositivo e il file non viene inviato.
2. Controlla titolo e impronta, poi conferma.
3. Il wallet firma e invia la certificazione. La registra anche in BlockCert, sull'account legato al suo indirizzo.
4. L'utente vede lo stato e il link alla verifica pubblica.

MetaMask resta disponibile per chi usa il sito di BlockCert.

**Seconda fase, da valutare:**
- scaricare l'attestato PDF dal wallet;
- accedere al sito di BlockCert da computer con Napay Wallet, inquadrando un QR.

## Criteri di accettazione

- Un socio con il solo Napay Wallet certifica un documento da iPhone, Android e computer.
- Il file non lascia il dispositivo.
- La certificazione compare in BlockCert e supera la verifica pubblica, come quelle fatte con MetaMask.
- Il wallet firma solo dopo una conferma esplicita e solo certificazioni verso il contratto configurato, con valore zero. Una risposta alterata di BlockCert non può fargli firmare altro, per esempio un invio di TTS.
- Il messaggio di accesso viene firmato solo se riguarda BlockCert e l'indirizzo dell'utente.
- Una richiesta da un altro sito non può avviare una certificazione (CSRF).
- Se BlockCert non risponde dopo l'invio, la transazione non si perde e si registra in seguito.
- Chiavi, password e firme non finiscono nei log.

## Impatto

- **Napay Wallet (`poawallet`):** gran parte del lavoro. Nuova pagina, voce di menu, firma della certificazione e del messaggio di accesso, collegamento a BlockCert, indirizzo del contratto in configurazione, traduzioni e test.
- **BlockCert:** modifiche piccole. Le funzioni necessarie esistono già: accesso con firma, creazione della richiesta, registrazione della transazione, controllo dello stato. Va adattato il limite di accessi (vedi note).
- **Contratto e blockchain:** nessuna modifica.
- **Coordinamento:** il wallet è seguito dagli agenti napay. SIP gemella: napay-project `sip/SIP-047-certificazione-blockcert-dal-wallet.md`.

## Note implementative

- **Dove sta la chiave:** dal 2026-12-09 Napay Wallet tiene chiave e seed nel browser, cifrati, e firma gli invii di TTS nel browser (SIP-045 di napay, in produzione). Il server del wallet non vede più la chiave: riceve solo la firma, ricompone la transazione e controlla chi l'ha firmata. La certificazione usa lo stesso meccanismo.
- **Stesso indirizzo di MetaMask:** i wallet nuovi o ripristinati usano il percorso standard BIP44. Lo stesso seed dà lo stesso indirizzo in Napay Wallet e in MetaMask, quindi lo stesso account BlockCert.
- **Limite di accessi:** BlockCert accetta 20 accessi al minuto per IP (SIP-002). Le richieste del wallet arrivano tutte dall'IP del suo server, quindi i soci condividerebbero il limite. Serve un riconoscimento del wallet come servizio fidato, con un limite per indirizzo. Non basta fidarsi di un'intestazione con l'IP.
- **Account:** BlockCert riconosce l'indirizzo. Chi crea un wallet nuovo, con un altro seed, avrà un altro account.
- **Numero progressivo delle transazioni:** certificazioni e invii di TTS partono dallo stesso indirizzo. Il wallet assegna il numero a entrambe dallo stesso punto, così non si bloccano a vicenda.

**Alternative scartate:**
- **Passare dal sito di BlockCert al wallet e tornare indietro:** su iPhone l'app installata nella schermata Home ha una memoria separata da Safari. Il wallet aperto da Safari non troverebbe la chiave.
- **WalletConnect:** funzionerebbe con qualunque sito, ma richiede un servizio esterno e molto più lavoro.
- **Importare il seed di Napay Wallet in MetaMask:** con BIP44 funziona (stesso indirizzo), ma abitua gli utenti a copiare il seed altrove. Resta possibile per chi lo sceglie, non è la strada proposta.

## Impostazione - 2026-12-10

SIP gemella nel wallet: napay-project `sip/SIP-047-certificazione-blockcert-dal-wallet.md`. Lì il dettaglio del lavoro sul wallet.

**Chi parla con BlockCert.** Il server del wallet, non il browser. Dal browser del wallet le chiamate a BlockCert sarebbero tra siti diversi: il cookie di sessione di BlockCert (`SameSite=Lax`) non verrebbe inviato e la Content-Security-Policy del wallet lo vieta. Il browser fa solo ciò che richiede la chiave: firma il messaggio di accesso e la transazione, dopo averli controllati.

**Flusso.**
1. Accesso: il server del wallet chiede a BlockCert il messaggio di accesso (`/auth/nonce`). Il browser controlla che riguardi BlockCert, l'indirizzo dell'utente e la chain 2118, poi lo firma. Il server lo invia a `/auth/verify` e tiene la sessione BlockCert lato server, legata all'utente del wallet (8 ore).
2. Richiesta: l'impronta SHA-256 si calcola nel browser; il server crea la richiesta (`POST /certifications`) con titolo, tipo e impronta.
3. Transazione: BlockCert restituisce la chiamata `certify` (`/certifications/:id/tx`). Il server del wallet aggiunge numero progressivo e gas. Il browser controlla contratto (quello configurato nel wallet, non quello della risposta), valore zero, rete e dati uguali a `certify` con l'impronta calcolata sul dispositivo, poi firma.
4. Invio e registrazione: il server del wallet verifica il firmatario, invia la transazione al nodo e comunica l'hash a BlockCert (`/certifications/:id/submit`). Se BlockCert non risponde, il wallet conserva l'hash e riprova.
5. Stato: `/certifications/:id/check` e link alla verifica pubblica.

**Lavoro in BlockCert (passo B1, piccolo).**
- Riconoscere Napay Wallet come servizio fidato: credenziale segreta del wallet (non un'intestazione con l'IP), configurata come segreto del Worker, ruotabile.
- Con la credenziale valida, limite degli accessi per indirizzo invece che per IP; senza, tutto come oggi.
- Tipo documento: il wallet usa "Generic" (decisione 2), già disponibile a tutti; nessuna modifica.
- Test: accesso con e senza credenziale, credenziale errata, limite per indirizzo, MetaMask invariato.

Le altre funzioni (richiesta, transazione, registrazione, stato) restano come sono.

**Decisioni utente - 2026-12-10.**
1. Il server del wallet è il client di BlockCert; il browser non chiama BlockCert.
2. Solo il tipo "Generic" nel primo rilascio: niente elenco dei tipi in JSON per ora.
3. Nel wallet solo il link alle certificazioni su BlockCert, nessuno storico nel wallet.
4. Una sola operazione firmata alla volta per utente, tra invii di TTS e certificazioni.
5. Attestato PDF e accesso da computer con QR dopo il primo rilascio.

Si parte dal passo B1.

### Passo B1 - 2026-12-10

Branch `feat/sip015-b1-wallet-service`. Nuovo segreto del Worker `NAPAY_WALLET_SERVICE_TOKEN` (almeno 32
caratteri). Su `/auth/verify`, con `Authorization: Bearer <credenziale>` corretta il limite degli accessi conta
per indirizzo invece che per IP; firma, nonce e sessione si controllano come per MetaMask; l'accesso viene
segnato nel registro come proveniente dal wallet. Credenziale errata o malformata, oppure servizio non
configurato: 401, contata per IP, nessun accesso. Senza intestazione tutto resta come prima. Le altre funzioni
(richiesta, transazione, registrazione, stato) non cambiano. Test: `test/walletService.test.ts` e
`test/loginRateLimit.test.ts` (chiamata da server senza Origin, firma falsa con credenziale valida, limite per
indirizzo, credenziale errata, servizio spento). Suite completa e typecheck verdi.

Rilascio: generare la credenziale (`openssl rand -hex 32`), `wrangler secret put NAPAY_WALLET_SERVICE_TOKEN`
nell'ambiente di produzione, poi il deploy. Lo stesso valore andrà nella configurazione privata del wallet
(passo W1). Senza segreto il servizio resta spento e MetaMask funziona come oggi.

In produzione dal 2026-12-10: segreto caricato, Worker versione `487fd0eb`. Verificato da fuori: messaggio di
accesso emesso come prima, credenziale errata rifiutata (401), credenziale del wallet accettata e firma falsa
rifiutata da SIWE. Lato wallet (SIP-047 di napay-project) W1 è unito e W2 è pronto; si rilasciano insieme a W3.

## Verifica repository

- Da compilare a lavoro concluso.
