# SIP-004 — Supporto multi-catena (CAIP-2)

- Stato: ✅ Completato
- Area: Blockchain
- Segnalato: 2026-11-30

## Contesto

Il progetto Yii2 supportava una sola rete (Sepolia), con indirizzo del contratto e selettore della funzione presi dalla configurazione. Serve poter certificare su qualunque catena EVM e, in futuro, anche su catene non EVM.

## Proposta

- **Identificativo:** ogni catena è identificata con lo standard CAIP-2 (`eip155:<chainId>` per le EVM).
- **Allowlist:** registro delle catene abilitate, con nome, indirizzo del registry, URL dell'explorer, conferme minime e nome del secret RPC. Sta nella variabile `CHAINS` di `wrangler.jsonc`, una lista per ambiente: lo stesso chainId può avere registry diversi in sviluppo e in produzione.
- **Adapter:** uno per famiglia di catene (namespace). Quello EVM (viem):
  - prepara la transazione `certify`;
  - decodifica l'hash dal calldata;
  - ispeziona transazione e ricevuta;
  - legge lo stato del registry.
- **Wallet:** legato al namespace, quindi un indirizzo verificato vale su tutte le catene EVM.
- **Catene non EVM:** si aggiungono con un nuovo namespace e un nuovo adapter, senza cambiare lo schema.

## Criteri di accettazione

- Una catena disabilitata, o con indirizzo del registry a zero, viene rifiutata ovunque.
- Gli URL RPC stanno solo nei secret e devono essere `https`. Unica eccezione: `http` verso il loopback (`127.0.0.1`/`localhost`), per il nodo di sviluppo locale; un Worker in produzione non può comunque raggiungerlo.
- Una configurazione `CHAINS` non valida (campi errati, id non coerente col chainId, id duplicati) disabilita tutte le catene.
- Il selettore di `certify(bytes32)` viene dall'ABI e coincide con quello del contratto (`0x24c74c78`).
- `/api/chains` espone solo dati pubblici (mai gli URL RPC).
- Almeno una catena abilitata con il registry deployato (vedi SIP-009 / SIP-010).

## Impatto

- `src/chains/` (tipi, registro, adapter EVM, ABI), `src/routes/chains.ts`, variabile `CHAINS` in `wrangler.jsonc`.
- Schema: `chain_id` testuale (CAIP-2) su richieste e transazioni, `namespace` sui wallet.

## Note implementative

- Per aggiungere una catena EVM:
  1. deploy del contratto;
  2. voce nel registro;
  3. secret RPC;
  4. `enabled: true`.
- Con un deploy deterministico (CREATE2) il registry ha lo stesso indirizzo su tutte le catene.
- Le catene non EVM (Bitcoin `OP_RETURN`, Solana memo, Algorand note) richiedono wallet diversi da MetaMask. Per l'accesso c'è lo standard generalizzato CAIP-122.
- In sviluppo è abilitata la chain 2118 della Besu napay (SIP-010). La voce Sepolia, che non aveva un contratto, è stata tolta.

## Verifica repository

- `test/evmAdapter.test.ts`: indirizzi, calldata, round-trip dell'hash, firme, selettori.
- `test/registry.test.ts`:
  - validazione di `CHAINS` (7 casi non validi, duplicati, tipo errato);
  - catene disabilitate e registry a zero;
  - regole RPC (`https`, loopback in `http`, host ingannevoli rifiutati);
  - link explorer con escape.
- `test/integration/napayBesu.test.ts` contro la Besu napay: ispezione della tx (mittente, registry, hash decodificato, conferme), lettura del registry, hash non certificato, tx inesistente. 4 test superati.
- `https://blockcert.local/api/chains` restituisce la chain 2118 con il registry deployato.
