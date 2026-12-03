# SIP-015 — Certificare da Napay Wallet, senza MetaMask

- Stato: 📋 Aperto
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
- **Coordinamento:** il wallet è seguito dagli agenti napay. Serve una SIP gemella nel repository napay, con la numerazione di quel progetto.

## Note implementative

- **Dove sta la chiave:** nel browser dell'utente, cifrata. A ogni invio di TTS passa dal server del wallet, che la decifra, firma e non la conserva. La certificazione userebbe lo stesso percorso: il rischio è quello già presente, non uno nuovo.
- **Firma nel browser:** sarebbe più sicura, ma oggi il browser da solo non può aprire la chiave. Cambierebbe tutto il wallet e va trattata a parte.
- **Limite di accessi:** BlockCert accetta 20 accessi al minuto per IP (SIP-002). Le richieste del wallet arrivano tutte dall'IP del suo server, quindi i soci condividerebbero il limite. Serve un riconoscimento del wallet come servizio fidato, con un limite per utente. Non basta fidarsi di un'intestazione con l'IP.
- **Account:** BlockCert riconosce l'indirizzo. Chi crea un wallet nuovo, con un altro seed, avrà un altro account.
- **Numero progressivo delle transazioni:** certificazioni e invii di TTS partono dallo stesso indirizzo. Vanno gestiti insieme per non bloccarsi a vicenda.

**Alternative scartate:**
- **Passare dal sito di BlockCert al wallet e tornare indietro:** su iPhone l'app installata nella schermata Home ha una memoria separata da Safari. Il wallet aperto da Safari non troverebbe la chiave.
- **WalletConnect:** funzionerebbe con qualunque sito, ma richiede un servizio esterno e molto più lavoro.
- **Importare il seed di Napay Wallet in MetaMask:** abitua gli utenti a copiare il seed altrove.

## Verifica repository

- Da compilare a lavoro concluso.
