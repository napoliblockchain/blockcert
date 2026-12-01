# SIP-008 — Tipi documento

- Stato: ✅ Completato
- Area: Documenti
- Segnalato: 2026-11-30

## Contesto

Il progetto Yii2 aveva tipi documento per utente, più un tipo di sistema "Generic" disponibile a tutti.

## Proposta

Portare la stessa funzione nella pagina "Tipi documento":

- elenco dei tipi disponibili: quelli di sistema e quelli dell'utente, con il numero di documenti che li usano;
- creazione ed eliminazione dei tipi dell'utente;
- i tipi restano solo in BlockCert: sulla blockchain va soltanto l'impronta del documento.

## Criteri di accettazione

- "Generic" è visibile a tutti e non è modificabile né eliminabile (404).
- Un utente vede e gestisce solo i propri tipi; un id altrui dà 404, anche per certificare.
- Nomi unici per utente senza distinzione maiuscole/minuscole; il nome di un tipo di sistema non si può riusare, nemmeno tradotto ("Generico").
- Nome vuoto, oltre 120 caratteri o con caratteri di controllo/invisibili dà 422.
- Al massimo 50 tipi per utente.
- Un tipo usato da documenti non si può eliminare.
- Ogni creazione ed eliminazione finisce nel registro di audit.

## Impatto

- Migration `0003_document_type_nocase.sql`: indici di unicità senza distinzione maiuscole/minuscole, indice sui documenti per tipo.
- Nuovo servizio `src/services/documentTypes.ts`, rotte `src/routes/documentTypes.tsx`, pagina `src/views/DocumentTypesPage.tsx`, messaggi di esito (notice) e testi nel catalogo italiano.
- I tipi di sistema sono mostrati tradotti anche nella dashboard e nell'attestato PDF (SIP-013); i tipi dell'utente come li ha scritti.
- Rimossi la pagina segnaposto "In arrivo" e la risposta "non implementato", non più usate.
- Il riconoscimento degli errori di unicità (`isUniqueViolation`), prima interno al servizio di recupero, è stato spostato in `src/lib/db.ts` per riusarlo.

## Note implementative

- **Atomicità:** il limite di 50 e il conflitto con i nomi di sistema sono verificati nella stessa istruzione di inserimento; i duplicati dell'utente li blocca l'indice unico. L'eliminazione avviene solo se nessun documento usa il tipo, nella stessa istruzione; il vincolo di chiave esterna copre il caso concorrente.
- **Tipi di sistema:** il vincolo di unicità è un indice parziale (utente nullo), perché in SQLite i NULL non entrano nei vincoli UNIQUE. Il nome è salvato in inglese e tradotto con il catalogo solo per i tipi di sistema, così un tipo dell'utente non viene mai "tradotto".
- **Conteggio:** per "Generic" il numero di documenti è quello dell'utente, non di tutti.
- Rinomina dei tipi non prevista (non presente nella proposta).

## Verifica repository

- `test/documentTypes.test.ts` (25 test) su un database SQLite in memoria con tutte le migration applicate e chiavi esterne attive (`node:sqlite`, incluso in Node):
  - elenco, isolamento tra utenti, conteggio dei soli documenti dell'utente;
  - duplicati senza distinzione maiuscole/minuscole, nomi di sistema e traduzione, limite di 50;
  - eliminazione, tipo in uso, tipo altrui/di sistema/inesistente;
  - validazione del nome; traduzione dei soli tipi di sistema;
  - registro di audit.
- `test/e2e/document-types-smoke.mjs` (28 controlli, tutti ok):
  - accesso anonimo e richiesta senza Origin (CSRF) rifiutati;
  - "Generic" tradotto in italiano e senza eliminazione;
  - creazione, duplicati, nome di sistema, 422 per nome non valido, escape del nome nella pagina;
  - isolamento tra utenti (404, certificazione con tipo altrui rifiutata);
  - tipo nella dashboard, certificazione con il tipo, eliminazione bloccata se in uso, eliminazione di un tipo libero.
- Nessuna regressione: 276 test unitari, smoke di login, certificazione (con attestato) e verifica tutti ok.
