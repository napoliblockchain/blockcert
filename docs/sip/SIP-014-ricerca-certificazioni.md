# SIP-014 — Ricerca delle certificazioni

- Stato: ✅ Completato
- Area: Certificazione
- Segnalato: 2026-12-01

## Contesto

La dashboard mostra le ultime 100 richieste, senza filtri. Con molti documenti serve trovare una certificazione, anche per tipo documento (richiesta dell'utente).

## Proposta

Pagina "Cerca certificazioni" (`/certifications/search`, voce "Cerca" nel menu) con filtri combinabili:

- testo contenuto nel titolo;
- tipo documento (di sistema e propri, SIP-008);
- stato della richiesta;
- blockchain;
- impronta del documento o hash della transazione (con o senza `0x`, maiuscole o minuscole);
- intervallo di date della richiesta ("Dal" / "Al", giorni in UTC come nelle righe, estremi inclusi; aggiunto su richiesta dell'utente il 2026-12-01).

Risultati paginati (20 per pagina), dal più recente, con le stesse righe e azioni della dashboard: invio transazione, link di verifica, attestato PDF, eliminazione.

## Criteri di accettazione

- Solo le certificazioni dell'utente: un hash di un altro utente non dà risultati.
- Filtri come parametri della query string: link condivisibili e tasto "indietro" del browser funzionanti.
- Campi vuoti = nessun filtro; valori non validi mostrano un avviso, senza ripetere nella pagina l'input ricevuto.
- Nel testo cercato `%` e `_` valgono come caratteri normali.
- Date: solo giorni di calendario reali (2026-02-30 rifiutato) e "Dal" non successivo ad "Al"; un solo giorno con Dal = Al.
- Testi in inglese con traduzione italiana.

## Impatto

- `searchRequests` e `SEARCH_PAGE_SIZE` in `src/services/certifications.ts`, `searchSchema` in `src/validation.ts`.
- Rotta `GET /certifications/search`, pagina `src/views/SearchPage.tsx`, voce di menu.
- Le righe delle certificazioni e i messaggi per `certifications.js` sono stati estratti in `src/views/CertificationList.tsx`, usato da dashboard e ricerca.

## Note implementative

- **Query:** condizioni costruite da un elenco fisso, valori sempre come parametri; conteggio e pagina nella stessa batch.
- **Titolo:** ricerca `LIKE` con escape; senza distinzione maiuscole/minuscole per le lettere ASCII (limite di SQLite: le lettere accentate sono confrontate esattamente).
- **Prestazioni:** con molte certificazioni per utente la ricerca nel titolo scorre i documenti dell'utente (indice per utente). Se servirà, indice full-text (FTS5) in seguito.
- **Date:** il filtro usa la data di creazione della richiesta, quella mostrata nelle righe (per le certificazioni confermate differisce dalla data del blocco di pochi secondi o minuti). Giorni interpretati in UTC, coerenti con le date mostrate; "Al" incluso fino alle 23:59:59.
- **Possibile in futuro, non incluso:** ricerca scegliendo il file (impronta calcolata nel browser, come nella verifica).

## Verifica repository

- `test/searchRequests.test.ts` (25 test, SQLite in memoria con le migration):
  - isolamento tra utenti, ordine, paginazione;
  - filtro per tipo, stato, catena, combinati;
  - titolo senza distinzione maiuscole/minuscole, `%`/`_` letterali, testo con apici;
  - impronta e hash della transazione;
  - intervallo di date (estremi, mezzanotte UTC);
  - validazione e normalizzazione dei filtri, date impossibili e intervallo invertito.
- `test/e2e/search-smoke.mjs` (25 controlli, tutti ok):
  - accesso anonimo rifiutato, voce di menu, azioni delle righe attive;
  - filtri singoli e combinati, intervallo di date, isolamento, escape del testo, filtri non validi;
  - etichette in italiano;
  - la dashboard continua a mostrare le righe.
- Nessuna regressione: 325 test unitari, smoke di login, tipi documento, certificazione e verifica tutti ok.
