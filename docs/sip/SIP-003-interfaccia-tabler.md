# SIP-003 — Interfaccia Tabler servita in locale

- Stato: ✅ Completato
- Area: UI
- Segnalato: 2026-11-30

## Contesto

Il progetto Yii2 usava Tabler (beta) da CDN con tema scuro verde, sidebar e pagina di accesso a due colonne. La nuova CSP permette risorse solo dalla stessa origine: i CDN e gli stili inline vengono bloccati.

## Proposta

Mantenere Tabler e lo stesso aspetto grafico, aggiornando la libreria all'ultima versione stabile e servendola dal Worker.

## Criteri di accettazione

- Tabler, il CSS delle icone e i font si caricano da `/vendor/`; non c'è nessuna richiesta a domini esterni.
- Layout autenticato con sidebar, e pagina di login a due colonne, con lo stesso tema del progetto Yii2.
- Le pagine hanno il doctype, quindi niente quirks mode.
- Non ci sono script né stili inline.
- Le sezioni non ancora sviluppate mostrano una pagina "In arrivo", non un errore.

## Impatto

- Asset in `public/vendor/`, logo e icone in `public/img/`, foglio `public/css/site.css` ripreso dal progetto Yii2.
- Pagine in `src/views/`.

## Note implementative

- `@tabler/core` 1.7.5 e `@tabler/icons-webfont` sono dipendenze di sviluppo.
- `npm run vendor:sync` copia in `public/vendor/` solo i file usati (circa 1,9 MB, i 49 font delle icone compresi) e toglie i riferimenti alle source map. Va rilanciato dopo ogni aggiornamento di Tabler.
- L'unico `style` inline del vecchio layout (`animation-delay`) è diventato la classe `bc-delay-1`.
- I messaggi dopo un redirect arrivano con un codice in query string e sono in allowlist: nessun testo scelto dall'utente finisce nella pagina.

## Verifica repository

- `scripts/vendor-sync.mjs`, `src/views/Layout.tsx`, `src/views/Head.tsx`, `src/views/Notice.tsx`.
- Verificato con `wrangler dev`:
  - asset vendor, CSS, JS e immagini rispondono 200;
  - le pagine iniziano con `<!DOCTYPE html>`;
  - con `Accept-Language: it` la pagina è in italiano.
