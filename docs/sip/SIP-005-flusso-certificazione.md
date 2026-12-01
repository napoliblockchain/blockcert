# SIP-005 — Flusso di certificazione hash-only

- Stato: ✅ Completato
- Area: Certificazione
- Segnalato: 2026-11-30

## Contesto

Nel progetto Yii2 il file veniva caricato sul server, che ne calcolava l'hash e poteva salvarlo. Nel Worker il file non deve mai lasciare il dispositivo dell'utente.

## Proposta

1. **Dashboard:** l'utente sceglie il file. Il browser calcola lo SHA-256 e mostra titolo (proposto dal nome del file, modificabile), tipo documento e catena.
2. **Creazione richiesta:** il server crea il documento (solo hash, titolo e tipo) e la richiesta in stato `awaiting_user_tx`, legata al wallet principale e alla catena scelta.
3. **Transazione:** il server restituisce la tx `certify` non firmata. Il browser chiede al wallet di passare alla rete giusta (aggiungendola se manca), poi firma e invia.
4. **Invio hash della tx:** il browser invia l'hash della tx e la richiesta passa a `pending_confirmation`. La conferma arriva dal monitor (SIP-006).
5. **Eliminazione:** possibile solo per le richieste non confermate.
6. **Elenco:** richieste dell'utente con stato, catena e link all'explorer.

## Criteri di accettazione

- Al server arrivano solo hash, titolo, tipo e catena; nessun byte del file.
- Una catena non abilitata o un tipo documento non disponibile all'utente danno 422.
- Ogni richiesta e ogni azione sono filtrate per utente: un id altrui dà 404.
- Una richiesta duplicata (stesso hash, wallet e catena, ancora in attesa) riusa quella esistente, come nel progetto Yii2.
- Un documento già certificato dallo stesso wallet sulla stessa catena, o con una transazione in attesa di conferma, non crea una nuova richiesta: 409 con l'id della richiesta esistente. Il contratto accetta una sola certificazione per documento e wallet (`AlreadyCertified`), quindi la richiesta resterebbe "in attesa della transazione" per sempre (segnalato dall'utente il 2026-12-01). Un altro wallet può certificare lo stesso documento.
- Non si può registrare una seconda tx su una richiesta che ne ha già una.
- Creazione, invio della tx ed eliminazione finiscono nell'audit log.

## Impatto

- `src/routes/certifications.tsx`, nuova pagina dashboard, script browser per hash e wallet (`public/js/hash.js` esiste già).
- Tabelle `document`, `certification_request`, `certification_tx` (già nello schema).

## Note implementative

- Il cambio di rete nel wallet avviene con `wallet_switchEthereumChain`, e con `wallet_addEthereumChain` se la catena manca. I parametri della rete (RPC per il wallet, moneta nativa) stanno in `CHAINS` (`walletRpcUrl`, `nativeCurrency`).
- **Controllo del nodo del wallet:** prima di firmare, il browser chiede al wallet se all'indirizzo del registry c'è un contratto. Se non c'è, il wallet usa un nodo diverso per lo stesso chainId (per esempio l'RPC di produzione della 2118 al posto di quello di sviluppo): l'invio viene bloccato con una spiegazione.
- **Account sbagliato:** se nel wallet è selezionato un account diverso da quello della richiesta, il browser chiede di cambiarlo.
- **Catene a gas zero:** la tx è legacy con `gasPrice` 0 (`legacyGasPrice` in `CHAINS`), così il wallet non propone una commissione che l'account non può pagare. Con MetaMask reale va verificato nel browser (gli script usano viem con gli stessi parametri).
- **Documento già certificato:** prima di preparare la tx il server legge il registry. Se lo stesso wallet ha già certificato quell'hash risponde 409, perché la tx verrebbe comunque annullata.
- **Registry cambiato:** se l'indirizzo in `CHAINS` non coincide più con quello salvato sulla richiesta, la tx non viene preparata (409).
- **Errori RPC:** in preparazione rispondono 502 con un messaggio generico; il dettaglio va solo nei log.
- **Stato della richiesta:** la dashboard interroga ogni 5 secondi il controllo on-demand per le richieste in attesa di conferma (SIP-006).

### Correzioni dopo la prima prova dell'utente (2026-11-30)

- **Problema osservato:**
  1. il wallet ha inviato la tx (certificazione riuscita on-chain), ma il salvataggio dell'hash non è arrivato al server (il Worker si stava ricaricando);
  2. la richiesta è stata eliminata e ricreata;
  3. la seconda tx è stata respinta dal contratto (`AlreadyCertified`) e la richiesta è finita in errore.
- **Hash della tx mai perso:** appena il wallet lo restituisce, il browser lo salva in `localStorage`, poi ritenta l'invio al server (3 tentativi). Al caricamento successivo della dashboard reinvia gli hash rimasti; il server accetta il reinvio senza effetti doppi.
- **Recupero della certificazione esistente:** se in preparazione il documento risulta già certificato dal wallet, il server trova la tx originale e la collega alla richiesta (notifica "certificazione esistente collegata"). La tx si trova dall'evento `DocumentCertified`: il blocco esatto si individua con una ricerca binaria sul timestamp registrato dal contratto, perché Besu limita `eth_getLogs` a 5000 blocchi. Se quella tx è già collegata a un'altra richiesta: 409.
- **Niente seconda tx in attesa:** se un'altra richiesta dello stesso wallet per lo stesso documento e catena è in attesa di conferma, la preparazione risponde 409.
- **Layout:** l'elenco delle richieste (e quello dei wallet) è a righe che vanno a capo, senza scorrimento orizzontale; lo spazio della barra di scorrimento è riservato (`scrollbar-gutter`), quindi la pagina non salta.
- **Richiesta dell'utente sistemata:** la #18 è stata rimessa in controllo e il monitor l'ha collegata alla tx originale. Ora è confermata e nell'audit log c'è `certification.recovered`.
- **Rischio di affidabilità:** l'hash calcolato nel browser non è verificabile dal server. Non è un problema di sicurezza: la prova è on-chain, e chi verifica ricalcola l'hash dal proprio file.
- Il `title` è un dato dell'utente: va trattato come dato personale (vedi privacy).

## Verifica repository

- Codice: `src/services/certifications.ts`, `src/routes/certifications.tsx`, `src/views/CertificationsPage.tsx`, `public/js/certifications.js`.
- `test/e2e/certification-smoke.mjs` contro `wrangler dev` e la Besu napay: 32 controlli superati, ripetuti più volte e anche via `https://blockcert.local`. Coprono:
  - dashboard con la catena abilitata;
  - creazione e deduplica; nessuna nuova richiesta per un documento già certificato o in conferma (`test/createRequest.test.ts`, 5 test su SQLite in memoria; smoke: 409 e nessuna riga orfana);
  - input non validi (catena disabilitata, tipo inesistente, hash maiuscolo, titolo vuoto): 422;
  - tx preparata per il wallet della richiesta, legacy a gas zero, parametri della rete;
  - IDOR: un altro utente riceve 404 su tx, submit, check ed eliminazione e non vede il documento;
  - salvataggio dell'hash della tx, idempotenza, seconda tx rifiutata;
  - tx riusata su un'altra richiesta: 409;
  - documento già certificato: 409;
  - eliminazione di una richiesta in attesa; rifiuto per una certificata.
- L'audit log registra creazione, invio della tx, eliminazione, conferma e fallimento.
- Il test di copertura i18n include i testi delle mappe di stato e degli errori.
- Lo stesso smoke test copre anche i recuperi (41 controlli in totale):
  - tx inviata senza salvataggio, richiesta eliminata e ricreata: certificazione collegata e confermata con la tx originale;
  - certificazione già collegata a un'altra richiesta: 409;
  - seconda tx mentre la prima è in attesa: 409.
- `test/integration/napayBesu.test.ts`: `findCertificationTx` ritrova la tx di certificazione e non trova nulla per un altro certificatore.
