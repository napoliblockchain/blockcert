# SIP — Software Improvement Proposals

Le SIP documentano il lavoro su BlockCert Worker: decisioni, attività completate e da fare.
Ogni SIP ha un ID progressivo, un titolo, un'area e uno stato. La scheda completa è nel file `SIP-XXX-descrizione-breve.md` di questa cartella; questo README è l'indice. Per una nuova SIP si parte da [TEMPLATE.md](TEMPLATE.md).

## Indice

| ID | Titolo | Area | Stato |
| --- | --- | --- | --- |
| [SIP-001](SIP-001-riscrittura-cloudflare-workers.md) | Riscrittura su Cloudflare Workers | Architettura | ✅ Completato |
| [SIP-002](SIP-002-sign-in-with-ethereum-wallet.md) | Accesso con Sign-In with Ethereum e gestione wallet | Autenticazione / Wallet | ✅ Completato |
| [SIP-003](SIP-003-interfaccia-tabler.md) | Interfaccia Tabler servita in locale | UI | ✅ Completato |
| [SIP-004](SIP-004-multi-catena-caip2.md) | Supporto multi-catena (CAIP-2) | Blockchain | ✅ Completato |
| [SIP-005](SIP-005-flusso-certificazione.md) | Flusso di certificazione hash-only | Certificazione | ✅ Completato |
| [SIP-006](SIP-006-monitor-ricevute.md) | Monitor delle ricevute (cron) | Certificazione / Blockchain | ✅ Completato |
| [SIP-007](SIP-007-verifica-pubblica.md) | Verifica pubblica dei documenti | Verifica | ✅ Completato |
| [SIP-008](SIP-008-tipi-documento.md) | Tipi documento | Documenti | ✅ Completato |
| [SIP-009](SIP-009-toolchain-deploy-contratto.md) | Toolchain, test e script di deploy del contratto | Smart contract | ✅ Completato |
| [SIP-010](SIP-010-chain-tts-poa.md) | Uso della chain POA TTS (chainId 2118) | Blockchain / Infrastruttura | 🔄 In corso |
| [SIP-011](SIP-011-ambiente-locale.md) | Ambiente di sviluppo locale (blockcert.local) | Sviluppo | ✅ Completato |
| [SIP-012](SIP-012-deploy-cloudflare.md) | Deploy su Cloudflare | Deploy | ✅ Completato |
| [SIP-013](SIP-013-attestato-pdf.md) | Attestato PDF della certificazione | Certificazione / Verifica | ✅ Completato |
| [SIP-014](SIP-014-ricerca-certificazioni.md) | Ricerca delle certificazioni | Certificazione | ✅ Completato |
| [SIP-015](SIP-015-certificazione-da-napay-wallet.md) | Certificare da Napay Wallet, senza MetaMask | Certificazione / Wallet | 🔄 In corso |

## Decisioni prese

- Stack TypeScript + Hono su Cloudflare Workers, D1, viem (SIP-001).
- Nessuna conservazione dei file: si salva solo l'hash, calcolato nel browser (SIP-001).
- Accesso con Sign-In with Ethereum, senza password (SIP-002).
- UI Tabler, servita in locale (SIP-003).
- Catene identificate con CAIP-2, qualunque catena EVM da configurazione (SIP-004).
- Verifica pubblica, senza login (SIP-007), con attesa di 60 secondi tra due controlli dello stesso client.
- Tipi documento per utente più "Generic" di sistema (tradotto nell'interfaccia); nomi unici senza distinzione maiuscole/minuscole, massimo 50 per utente (SIP-008).
- Un documento già certificato (o in conferma) dallo stesso wallet non crea una nuova richiesta: il contratto ne accetta una sola (SIP-005).
- Cloudflare: staging su `workers.dev`, produzione su `blockcert.napoliblockchain.it` (Cloudflare for SaaS, zona di appoggio jamprojects.it, DNS di napoliblockchain.it su Aruba); chain 2118 di produzione; Worker verso il nodo con token Bearer, MetaMask tramite il proxy RPC filtrato del Worker; un registry per ambiente con owner dell'utente (SIP-012).
- Ricerca delle certificazioni per titolo, tipo, stato, catena, hash e intervallo di date della richiesta in UTC (SIP-014).
- Attestato PDF sobrio, non in stile notarile, generato nel browser, con titolo sempre presente e lingua dell'interfaccia (SIP-013).
- Contratto compilato per EVM `london`, con Foundry da immagine Docker fissata (SIP-009).
- Sviluppo sulla Besu dello stack napay, tramite un ponte su `127.0.0.1`; chain 2118 di produzione per demo ed esercizio (SIP-010).
- Catene configurate per ambiente nella variabile `CHAINS` (SIP-004).

## Decisioni aperte

- Explorer: per ora la pagina di verifica mostra i dati della transazione (decisione dell'utente); Blockscout di napay quando sarà pronto (SIP-010).
- Alert sugli eventi del contratto, procedura di pausa, deploy deterministico (SIP-012).
- Supporto agli smart wallet ERC-1271 (SIP-002).
- Marca temporale qualificata eIDAS sull'hash, per valore legale di data certa: rimandata (SIP-013).
