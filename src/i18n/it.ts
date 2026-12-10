/** Italian catalog. Keys are the English source messages. */
export const it: Readonly<Record<string, string>> = {
  // Navigation / layout
  'Dashboard': 'Dashboard',
  'Wallets': 'Wallet',
  'Document types': 'Tipi documento',
  'Verify': 'Verifica',
  'Sign in': 'Accedi',
  'Logout': 'Esci',
  'Toggle navigation': 'Apri/chiudi menu',
  'BlockCert logo': 'Logo BlockCert',

  // Login
  'Blockchain document certification': 'Certificazione documenti su blockchain',
  'Certify the fingerprint of your documents on blockchain. The file never leaves your device.':
    "Certifica l'impronta dei tuoi documenti su blockchain. Il file non lascia mai il tuo dispositivo.",
  'No password: your wallet is your account.': 'Nessuna password: il tuo wallet è il tuo account.',
  'Non-custodial: you sign every transaction yourself.': 'Non-custodial: ogni transazione la firmi tu.',
  'Anyone can verify a certified document, without an account.': 'Chiunque può verificare un documento certificato, senza account.',
  'Sign a message with your wallet. It does not send a transaction and costs no gas.':
    'Firma un messaggio con il tuo wallet. Non invia transazioni e non costa gas.',
  'Sign in with your wallet': 'Accedi con il wallet',
  'Verify a document': 'Verifica un documento',
  'Sign in to BlockCert. This request does not send a transaction and costs no gas.':
    'Accesso a BlockCert. Questa richiesta non invia transazioni e non costa gas.',

  // SIWE widget
  'No Ethereum wallet found. Install MetaMask or open this page in a wallet browser.':
    'Nessun wallet Ethereum trovato. Installa MetaMask o apri la pagina nel browser di un wallet.',
  'Open in MetaMask': 'Apri in MetaMask',
  'Too many sign-in attempts. Please wait a minute and try again.':
    'Troppi tentativi di accesso. Attendi un minuto e riprova.',
  'Request rejected in the wallet.': 'Richiesta rifiutata nel wallet.',
  'Connecting to the wallet…': 'Connessione al wallet…',
  'Confirm the signature in your wallet…': 'Conferma la firma nel wallet…',
  'Sign-in failed. Please try again.': 'Accesso non riuscito. Riprova.',

  // Wallets
  'Linked wallets': 'Wallet collegati',
  'Verified': 'Verificato',
  'Primary': 'Principale',
  'Current session': 'Sessione attuale',
  'Set as primary': 'Imposta principale',
  'Disconnect': 'Scollega',
  'Link another wallet': 'Collega un altro wallet',
  'A second wallet lets you sign in even if you lose access to the first one.':
    'Un secondo wallet ti permette di accedere anche se perdi il primo.',
  'Link wallet': 'Collega wallet',
  'Switch to the other account in your wallet first, then sign.': "Prima passa all'altro account nel wallet, poi firma.",
  'Wallet linked to your account.': 'Wallet collegato al tuo account.',
  'This wallet is already linked to your account.': 'Questo wallet è già collegato al tuo account.',
  'Primary wallet updated.': 'Wallet principale aggiornato.',
  'Wallet disconnected.': 'Wallet scollegato.',
  'You cannot disconnect your only wallet: you would lose access to your account.':
    "Non puoi scollegare l'unico wallet: perderesti l'accesso all'account.",
  'This wallet is used by certification requests and cannot be disconnected.':
    'Questo wallet è usato da richieste di certificazione e non può essere scollegato.',
  'You are signed in with this wallet: sign in with another one to disconnect it.':
    'Hai effettuato l\'accesso con questo wallet: accedi con un altro per scollegarlo.',

  // Certifications
  'New certification': 'Nuova certificazione',
  'Document': 'Documento',
  'The file stays on your device: only its SHA-256 fingerprint is used.':
    'Il file resta sul tuo dispositivo: si usa solo la sua impronta SHA-256.',
  'Title': 'Titolo',
  'Document type': 'Tipo documento',
  'Blockchain': 'Blockchain',
  'Signing wallet': 'Wallet che firma',
  'Certify': 'Certifica',
  'Your certifications': 'Le tue certificazioni',
  'No certifications yet.': 'Nessuna certificazione.',
  'Status': 'Stato',
  'Wallet': 'Wallet',
  'Send transaction': 'Invia transazione',
  'Delete': 'Elimina',
  'Waiting for the transaction': 'In attesa della transazione',
  'Waiting for confirmation': 'In attesa di conferma',
  'Certified': 'Certificato',
  'Failed': 'Non riuscita',
  'Unknown error.': 'Errore sconosciuto.',
  'No blockchain is available for certification at the moment.': 'Al momento nessuna blockchain è disponibile per la certificazione.',
  'The transaction was reverted on the blockchain.': 'La transazione è stata annullata dalla blockchain.',
  'The transaction was not sent by the wallet of this request.': 'La transazione non è stata inviata dal wallet di questa richiesta.',
  'The transaction was not sent to the certification contract.': 'La transazione non è stata inviata al contratto di certificazione.',
  'The transaction certifies a different document.': 'La transazione certifica un documento diverso.',
  'The transaction was not found on the blockchain in time.': 'La transazione non è stata trovata sulla blockchain in tempo utile.',
  'Something went wrong. Please try again.': 'Qualcosa è andato storto. Riprova.',
  'Calculating the fingerprint…': "Calcolo dell'impronta…",
  'Choose a document first.': 'Scegli prima un documento.',
  'Enter a title.': 'Inserisci un titolo.',
  'Creating the request…': 'Creazione della richiesta…',
  'Switching the wallet to the right blockchain…': 'Cambio della blockchain nel wallet…',
  'Confirm the transaction in your wallet…': 'Conferma la transazione nel wallet…',
  'Saving the transaction…': 'Salvataggio della transazione…',
  'Select the account {address} in your wallet, then try again.': "Seleziona l'account {address} nel wallet, poi riprova.",
  'Your wallet uses another node for this blockchain: confirm the network update in your wallet…':
    "Il wallet usa un altro nodo per questa blockchain: conferma l'aggiornamento della rete nel wallet…",
  'Your wallet is connected to a node where the certification contract does not exist. In the wallet network settings select the correct RPC for this blockchain.':
    "Il wallet è collegato a un nodo dove il contratto di certificazione non esiste. Nelle impostazioni di rete del wallet scegli l'RPC corretto per questa blockchain.",
  'Certification request deleted.': 'Richiesta di certificazione eliminata.',
  'A certified request cannot be deleted: it is permanently on the blockchain.':
    'Una richiesta certificata non si può eliminare: è registrata per sempre sulla blockchain.',
  'This blockchain is not available.': 'Questa blockchain non è disponibile.',
  'Link a wallet before certifying.': 'Collega un wallet prima di certificare.',
  'Invalid document type.': 'Tipo documento non valido.',
  'The blockchain node is not reachable. Please try again later.': 'Il nodo della blockchain non è raggiungibile. Riprova più tardi.',
  'This request already has a transaction.': 'Questa richiesta ha già una transazione.',
  'The certification contract has changed: delete this request and create a new one.':
    'Il contratto di certificazione è cambiato: elimina questa richiesta e creane una nuova.',
  'This transaction is already linked to another request.': 'Questa transazione è già collegata a un\'altra richiesta.',

  // Verification
  'Verification link': 'Link di verifica',
  'Copy link': 'Copia link',
  'Link copied.': 'Link copiato.',
  'Checking the blockchain…': 'Controllo sulla blockchain…',
  'Choose the document to verify.': 'Scegli il documento da verificare.',
  'Enter a valid transaction hash (0x followed by 64 hexadecimal characters).':
    'Inserisci un hash di transazione valido (0x seguito da 64 caratteri esadecimali).',
  'Authentic: this document is certified on the blockchain.': 'Autentico: questo documento è certificato sulla blockchain.',
  'Authentic: this transaction failed, but the same wallet certified this document in another transaction.':
    'Autentico: questa transazione è fallita, ma lo stesso wallet ha certificato questo documento in un\'altra transazione.',
  'Certifying transaction': 'Transazione di certificazione',
  'Not matching: this transaction certifies a different document.': 'Non corrisponde: questa transazione certifica un documento diverso.',
  'This transaction is not a document certification.': 'Questa transazione non è una certificazione di documenti.',
  'This transaction failed on the blockchain: nothing was certified.': 'Questa transazione è fallita sulla blockchain: non è stato certificato nulla.',
  'The certification contract does not confirm this certification.': 'Il contratto di certificazione non conferma questa certificazione.',
  'The transaction is not confirmed yet. Try again in a few seconds.': 'La transazione non è ancora confermata. Riprova tra qualche secondo.',
  'Transaction not found on this blockchain.': 'Transazione non trovata su questa blockchain.',
  'Certified by (wallet)': 'Certificato da (wallet)',
  'Certified on': 'Certificato il',
  'Certification number': 'Numero di certificazione',
  'Block': 'Blocco',
  'Fingerprint of your file': "Impronta del tuo file",
  'Fingerprint in the transaction': 'Impronta nella transazione',
  'View the transaction': 'Vedi la transazione',
  'No blockchain is available at the moment.': 'Al momento nessuna blockchain è disponibile.',
  'Anyone can check a certified document, without an account. The file stays on your device: only its SHA-256 fingerprint is compared with the blockchain.':
    "Chiunque può controllare un documento certificato, senza account. Il file resta sul tuo dispositivo: si confronta con la blockchain solo la sua impronta SHA-256.",
  'Transaction hash': 'Hash della transazione',
  'You find it in the verification link or certificate you received.': 'Lo trovi nel link di verifica o nel certificato che hai ricevuto.',
  'Too many verifications. Please wait a minute and try again.': 'Troppe verifiche. Attendi un minuto e riprova.',
  'Please wait {seconds} seconds before a new verification.': 'Attendi {seconds} secondi prima di una nuova verifica.',
  'New check in {seconds} s': 'Nuovo controllo tra {seconds} s',

  // Recovery
  'This document is already certified by this wallet: see your existing certification.':
    'Questo documento è già certificato da questo wallet: vedi la certificazione esistente.',
  'A certification of this document is already waiting for confirmation.':
    'Una certificazione di questo documento è già in attesa di conferma.',
  'This document is already certified by this wallet in another transaction.':
    'Questo documento è già certificato da questo wallet in un\'altra transazione.',
  'This document was already certified by your wallet: the existing certification has been linked.':
    'Questo documento era già certificato dal tuo wallet: la certificazione esistente è stata collegata.',
  'The transaction was sent but could not be saved yet: it will be saved automatically when you reload the page.':
    'La transazione è stata inviata ma non è stato ancora possibile salvarla: verrà salvata automaticamente quando ricarichi la pagina.',

  // PDF attestation (SIP-013)
  'PDF attestation': 'Attestato PDF',
  'Generating the PDF attestation…': "Generazione dell'attestato PDF…",
  'The attestation is available only for confirmed certifications.': "L'attestato è disponibile solo per le certificazioni confermate.",
  'Blockchain certification attestation': 'Attestato di certificazione su blockchain',
  'Proof of existence and integrity of a document': 'Prova di esistenza e integrità di un documento',
  'SHA-256 fingerprint': 'Impronta SHA-256',
  'Certification': 'Certificazione',
  'Date and time (block)': 'Data e ora (blocco)',
  'Certifying wallet': 'Wallet certificatore',
  'Blockchain record': 'Registrazione su blockchain',
  'Network': 'Rete',
  'Certification contract': 'Contratto di certificazione',
  'Transaction': 'Transazione',
  'How to verify': 'Come verificare',
  'Scan the QR code or open the link, choose the original file and press Verify. The fingerprint is calculated on your device and compared with the blockchain.':
    "Inquadra il QR code o apri il link, scegli il file originale e premi Verifica. L'impronta viene calcolata sul tuo dispositivo e confrontata con la blockchain.",
  'What this attestation certifies': 'Cosa attesta questo documento',
  'This attestation certifies that the document with the fingerprint above existed, unchanged, at the date and time of the block, and that it was registered by the wallet shown. The proof is the blockchain record: always verify it with the link.':
    "Questo attestato certifica che il documento con l'impronta indicata esisteva, invariato, alla data e ora del blocco, e che è stato registrato dal wallet indicato. La prova è la registrazione su blockchain: verificala sempre con il link.",
  'Generated on {date} by BlockCert.': 'Generato il {date} da BlockCert.',
  'blockcert-attestation': 'blockcert-attestato',

  // Document types (SIP-008)
  'Generic': 'Generico',
  'System': 'Di sistema',
  'Not used yet': 'Non ancora usato',
  'Used by 1 document': 'Usato da 1 documento',
  'Used by {count} documents': 'Usato da {count} documenti',
  'New document type': 'Nuovo tipo documento',
  'Types help you organise your certifications. They are saved only in BlockCert, not on the blockchain.':
    'I tipi ti aiutano a organizzare le certificazioni. Sono salvati solo in BlockCert, non sulla blockchain.',
  'Name': 'Nome',
  'Up to {max} types, 120 characters each.': 'Fino a {max} tipi, di 120 caratteri ciascuno.',
  'Add type': 'Aggiungi tipo',
  'Document type added.': 'Tipo documento aggiunto.',
  'Document type deleted.': 'Tipo documento eliminato.',
  'A document type with this name already exists.': 'Esiste già un tipo documento con questo nome.',
  'You have reached the maximum number of document types.': 'Hai raggiunto il numero massimo di tipi documento.',
  'This document type is used by your certifications and cannot be deleted.':
    'Questo tipo documento è usato dalle tue certificazioni e non si può eliminare.',

  // Search (SIP-014)
  'Search': 'Cerca',
  'Search certifications': 'Cerca certificazioni',
  'Text contained in the title': 'Testo contenuto nel titolo',
  'All types': 'Tutti i tipi',
  'All statuses': 'Tutti gli stati',
  'All blockchains': 'Tutte le blockchain',
  'Fingerprint or transaction hash': 'Impronta o hash della transazione',
  'Clear filters': 'Azzera filtri',
  'From': 'Dal',
  'To': 'Al',
  'Request date (UTC), both days included.': 'Data della richiesta (UTC), giorni estremi inclusi.',
  'Check the search filters: some values are not valid.': 'Controlla i filtri di ricerca: alcuni valori non sono validi.',
  '1 certification found': '1 certificazione trovata',
  '{count} certifications found': '{count} certificazioni trovate',
  'No certifications match the filters.': 'Nessuna certificazione corrisponde ai filtri.',
  'Page {page} of {pages}': 'Pagina {page} di {pages}',
  'Previous': 'Precedente',
  'Next': 'Successiva',

  // API errors
  'Authentication required.': 'Autenticazione richiesta.',
  'Page not found.': 'Pagina non trovata.',
  'An unexpected error occurred.': 'Si è verificato un errore imprevisto.',
  'Invalid request data.': 'Dati della richiesta non validi.',
  'Invalid wallet address.': 'Indirizzo wallet non valido.',
  'Signature verification failed.': 'Verifica della firma non riuscita.',
  'Invalid service credential.': 'Credenziale del servizio non valida.',
  'This sign-in request was already used. Please try again.': 'Questa richiesta di accesso è già stata usata. Riprova.',
  'This wallet is already linked to another account.': 'Questo wallet è già collegato a un altro account.',
  'This account is disabled.': 'Questo account è disabilitato.',
}
