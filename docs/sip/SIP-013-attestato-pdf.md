# SIP-013 — Attestato PDF della certificazione

- Stato: ✅ Completato
- Area: Certificazione / Verifica
- Segnalato: 2026-11-30

## Contesto

Chi certifica un documento ha bisogno di una prova da consegnare a clienti o revisori, che non sempre sanno usare una dApp. Il progetto Yii2 prevedeva un certificato PDF con QR code (SIP-018 di quel progetto). L'utente ha chiesto se farlo "come un certificato notarile": si è deciso di **non** imitare un atto notarile.

## Proposta

Un "Attestato di certificazione su blockchain" sobrio, scaricabile dalla dashboard per ogni certificazione confermata:

- **Contenuto:**
  - documento: titolo (sempre presente, decisione dell'utente), tipo, impronta SHA-256;
  - certificazione: data e ora del blocco, numero di certificazione, wallet certificatore;
  - registrazione su blockchain: rete, contratto, transazione, blocco.
- **QR code e link** alla verifica pubblica (SIP-007): la prova è la blockchain, non il PDF.
- **Nota:** cosa attesta (esistenza e integrità del documento a quella data, registrato da quel wallet) e rimando alla verifica su blockchain. Su richiesta dell'utente (2026-12-01) è stata tolta la frase su cosa non attesta (identità, contenuto, atto pubblico/notarile), giudicata troppo restrittiva.
- **Lingua:** segue quella dell'interfaccia (oggi italiano e inglese).

## Criteri di accettazione

- Disponibile solo al proprietario e solo per certificazioni confermate: 409 prima della conferma, 404 per un altro utente, 401 senza login.
- Data e numero di certificazione vengono riletti dal contratto, non dal database.
- Una sola pagina A4, anche con il titolo più lungo ammesso (255 caratteri).
- Nessun timbro, stemma o formula che richiami un atto notarile o pubblico.
- Il PDF viene generato nel browser: il Worker fornisce solo dati e testi.
- Caratteri che i font standard del PDF non coprono (emoji, alfabeti non latini) non bloccano la generazione: diventano "?".

## Impatto

- Endpoint `GET /certifications/:id/attestation` (dati + testi tradotti), `attestationData` in `src/services/certifications.ts`.
- `public/js/attestation.js` (costruzione del PDF + download), pulsante "Attestato PDF" in dashboard.
- Librerie servite in locale da `public/vendor` (`npm run vendor:sync`): pdf-lib 1.17.1, uqr 0.1.3.
- Catalogo italiano: testi dell'attestato.

## Note implementative

- **Librerie:**
  - pdf-lib non ha più rilasci dal 2022; scelta comunque perché ha dipendenze minime e qui genera soltanto PDF, senza leggere PDF esterni. Il fork mantenuto (`@cantoo/pdf-lib`) aggiunge dipendenze non necessarie, tra cui un parser HTML;
  - uqr (QR code) non ha dipendenze;
  - `npm audit` pulito; nessuna delle due usa `eval`, quindi la CSP resta `'self'`.
- **Caricamento:** le librerie si caricano solo al click (import dinamico), non appesantiscono la dashboard.
- **Funzione pura:** la costruzione del PDF (`buildAttestationPdf`) riceve librerie e logo come parametri, quindi viene testata anche in Node.
- **Leggibilità:** i valori esadecimali (hash, indirizzi) usano un carattere a spaziatura fissa di 8,5 pt, così stanno su una riga.
- **Rimandato:** marca temporale qualificata eIDAS (RFC 3161) sullo stesso hash, per avere data certa con valore legale (decisione dell'utente). Il valore legale della sola registrazione su blockchain va verificato con un legale.
- **Possibile in futuro:** firma digitale del PDF (PAdES), per rendere il file stesso a prova di modifica.

## Verifica repository

- `test/attestation.test.ts` (5 test) genera PDF veri con il modulo del browser e li controlla con `pdftotext`/`pdfinfo`:
  - una pagina A4, metadati (titolo con numero di certificazione), nome del file;
  - tutti i dati presenti, hash e indirizzi su una riga;
  - testi in inglese e in italiano con accenti;
  - titolo con caratteri fuori dai font standard: generazione riuscita, caratteri sostituiti;
  - titolo di 255 caratteri: sempre una pagina;
  - il QR code codifica esattamente il link di verifica.
- Pagina renderizzata in immagine e controllata visivamente: impaginazione sobria, QR accanto alle istruzioni.
- `test/e2e/certification-smoke.mjs`:
  - dati veri letti dal contratto, etichette in italiano e in inglese, link di verifica alla tx;
  - 404 per un altro utente, 401 anonimo, 409 prima della conferma;
  - pulsante presente in dashboard.
- Librerie servite dal Worker (`/vendor/pdf-lib`, `/vendor/uqr`): 200.
