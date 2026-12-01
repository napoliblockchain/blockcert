# SIP-006 — Monitor delle ricevute (cron)

- Stato: ✅ Completato
- Area: Certificazione / Blockchain
- Segnalato: 2026-11-30

## Contesto

Nel progetto Yii2 un job in coda leggeva la ricevuta e segnava confermata la richiesta se la tx era andata a buon fine. Non controllava però che la tx fosse davvero la certificazione di quel documento: qualunque tx riuscita veniva accettata.

## Proposta

Un Cron Trigger ogni minuto, e un controllo on-demand dalla dashboard con la stessa logica:
1. **Selezione:** prende le tx in stato `submitted` con `next_check_at` scaduto (piccoli lotti).
2. **Conferma:** la richiesta diventa `confirmed` solo se la tx:
   - è riuscita;
   - ha come mittente il wallet della richiesta;
   - ha come destinatario il registry della catena;
   - contiene nel calldata l'hash del documento;
   - ha almeno le conferme minime previste per quella catena.
3. **Fallimento:** una tx revertita o non corrispondente diventa `failed`, con il motivo.
4. **Attesa:** se la tx è ancora in attesa, il prossimo controllo viene rimandato con backoff.
5. **Scadenza:** oltre un numero massimo di tentativi, la tx diventa `expired`.

## Criteri di accettazione

- Una tx riuscita ma diretta a un altro contratto, inviata da un altro wallet o con un altro hash non conferma la richiesta.
- Gli errori RPC non bloccano gli altri elementi del lotto.
- L'esecuzione resta nei limiti di CPU e tempo del cron (lotti piccoli, timeout RPC).
- Il cambio di stato finisce nell'audit log.

## Impatto

- `src/jobs/receiptMonitor.ts`, adapter EVM (`inspectTx`), rotta `POST /certifications/:id/check`.

## Note implementative

- Le Queues di Cloudflare non servono: il campo `next_check_at` sostituisce la coda.
- Lo stesso cron pulisce già sessioni e nonce scaduti.
- **Decisione pura:** la logica sta in una funzione separata dagli accessi al DB, quindi tutti i casi si coprono con test unitari.
- **Lease contro i doppioni:** prima di controllare una tx, il cron o la richiesta dell'utente la "prenotano" spostando `next_check_at` di 30 secondi. Così cron e dashboard non la elaborano due volte; gli aggiornamenti sono comunque condizionati allo stato `submitted`.
- **Backoff:** 5 secondi per i primi 6 tentativi (risposta rapida in dashboard), poi esponenziale fino a 10 minuti. Dopo 48 tentativi (circa 6 ore) la tx diventa `expired`.
- **Errori:** un errore RPC conta come tentativo. Una catena disabilitata nel frattempo fa solo attendere.
- **Limite verso l'RPC:** il controllo on-demand interroga la catena solo quando la tx è "dovuta" (`next_check_at` scaduto), quindi il browser non può moltiplicare le chiamate.
- **Motivo del fallimento:** salvato come codice (`reverted`, `wrong_sender`, `wrong_contract`, `wrong_document`, `expired`, `already_certified`) e tradotto nell'interfaccia da una lista chiusa.
- **Tx respinta ma documento certificato:** se la tx è stata annullata e il registry dice che il wallet della richiesta ha già certificato il documento, il monitor sostituisce la tx con quella originale (cercata dall'evento) e la rimette in controllo. I controlli normali la confermano e l'audit registra `certification.recovered`. Se la tx originale non si trova, o è collegata a un'altra richiesta, l'esito è `already_certified`.
- **In locale:** `wrangler dev` non esegue i cron da solo. `npm run dev` usa `--test-scheduled`, che permette di attivarlo da `/__scheduled`.

## Verifica repository

- `test/receiptMonitor.test.ts` (12 test):
  - conferma; attesa per tx sconosciuta, in attesa o con conferme insufficienti;
  - fallimento per tx annullata, mittente sbagliato, contratto sbagliato o assente, documento diverso o calldata non `certify`;
  - una tx non corrispondente fallisce subito, senza aspettare le conferme;
  - backoff e durata totale.
- `test/e2e/certification-smoke.mjs` contro la Besu napay:
  - conferma via controllo on-demand;
  - conferma via solo cron (`/__scheduled`), senza controllo on-demand;
  - fallimento `wrong_document` (tx che certifica un altro hash);
  - fallimento `wrong_sender` (stesso hash certificato da un altro wallet);
  - motivi mostrati in dashboard.
- Audit log: `certification.confirmed` e `certification.failed` presenti.
- Recupero dal monitor: una tx duplicata annullata viene sostituita dall'originale e la richiesta confermata (smoke test). Verificato anche sul caso reale dell'utente (richiesta #18).
