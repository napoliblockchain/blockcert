# SIP-009 — Toolchain, test e script di deploy del contratto BlockCertRegistry

- Stato: ✅ Completato
- Area: Smart contract
- Segnalato: 2026-11-30

## Contesto

`BlockCertRegistry` era scritto ma, nel progetto Yii2, mancavano compilazione ripetibile, test e deploy. Il contratto registra on-chain l'hash di un documento per conto di chi invia la transazione (non-custodial):
- niente movimenti di fondi;
- ETH rifiutato;
- nessuna chiamata esterna nella certificazione.

## Proposta

- **Toolchain:** Foundry, eseguito dall'immagine Docker ufficiale con versione fissata (niente installazione sull'host).
- **Compilazione:** per EVM `london`, la più vecchia tra le catene previste. La chain POA TTS non supporta Shanghai.
- **Test:** test unitari e di fuzzing sull'intero comportamento del contratto.
- **Deploy:** script parametrico. L'owner arriva da variabile d'ambiente; la chiave di firma solo da riga di comando o da keystore cifrato.
- **Verifica:** prova end-to-end su una chain locale usa e getta con regole `london`.

## Criteri di accettazione

- I test coprono tutti i revert e tutte le funzioni:
  - certificazione singola e batch;
  - hash zero, doppia certificazione;
  - batch vuoto, al limite e oltre il limite;
  - batch tutto-o-niente;
  - pausa (anche idempotente);
  - ownership in due fasi;
  - rifiuto di ETH;
  - ID sequenziali.
- La copertura è del 100% su righe, istruzioni, rami e funzioni.
- I selettori usati dal Worker sono verificati sia nei test del contratto sia in quelli del Worker.
- Il bytecode si deploya e funziona su una chain `london`. Lo stesso contratto compilato con l'EVM di default viene rifiutato: è la controprova che l'impostazione serve.
- Nessuna chiave, nessun URL RPC e nessun artefatto di build nel repository.

## Impatto

- `contracts/`:
  - sorgente in `src/`, test in `test/`, script in `script/`;
  - `lib/forge-std` v1.17.0 incluso nel repository;
  - `foundry.toml`.
- `scripts/forge.sh`: esegue forge, cast e anvil dall'immagine fissata.
- Script npm: `contracts:build`, `contracts:test`, `contracts:check-london`.
- `src/chains/evm/blockCertRegistryAbi.ts` (riferimento al sorgente), `test/evmAdapter.test.ts` (selettori).
- Rimossi `contracts/README.md` e `contracts/SECURITY_CHECKLIST.md` del progetto Yii2. Il contenuto ancora valido è in questa SIP e nella SIP-012.

## Note implementative

- **Immagine Foundry:** 1.10.1, fissata per digest in `scripts/forge.sh`. L'aggiornamento è volontario e consiste nel cambiare tag e digest.
- **Compilatore:** solc 0.8.24, optimizer a 200 run. Il default EVM di questo compilatore emette `PUSH0`, che le catene `london` non eseguono: per questo `evm_version` è fissato.
- **Linter di forge:** quattro avvisi analizzati e annotati nel sorgente con la motivazione, senza cambiare il bytecode:
  - evento emesso dopo l'assegnazione dell'owner;
  - revert voluti nel batch;
  - cast del timestamp a `uint64`.
- **Firma del deploy:**
  - catene reali: keystore cifrato di Foundry (`--account`);
  - solo catene locali di sviluppo: chiave in chiaro;
  - catene a gas zero: transazione legacy con prezzo 0.
- **Prova `london`:** usa `anvil` con la chiave di sviluppo pubblica #0 e chainId 2118, senza rete verso l'esterno.
- **Rinviati alla SIP-012:** deploy deterministico (CREATE2, richiede il deployer deterministico presente sulla catena), owner multisig, verifica del sorgente sull'explorer.

## Verifica repository

- `npm run contracts:test`: 25 test superati, due con fuzzing da 1000 esecuzioni ciascuno.
- `forge coverage`: 100% righe (81/81), istruzioni (64/64), rami (13/13), funzioni (19/19).
- `npm run contracts:check-london`:
  - deploy riuscito;
  - `certify` con esito 1;
  - `isCertified` vero, ID certificazione 1;
  - controprova con EVM cancun: "Transaction Failure".
- `npm test`: i selettori dell'ABI del Worker coincidono con quelli del contratto.
- `forge build` senza avvisi.
