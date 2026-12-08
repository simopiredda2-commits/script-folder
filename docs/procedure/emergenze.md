# Emergenze

Bozza (D324) per il requisito NF4.4, «Procedure di emergenza documentate» (`docs/lombardia.md`). Dice che cosa fare quando un servizio pubblico non risponde, quando lo studio resta senza rete e quando il servizio del programma non è disponibile, e che cosa controllare dopo. Dove serve una scelta di SCRIPT o dello studio c'è «da completare».

## Chi fa che cosa

| Chi                         | Che cosa                                                                                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medico                      | Sceglie fra riprovare e stampare la ricetta rossa; segna l'esito degli invii rimasti senza risposta, dopo averlo chiesto all'ente; quando il programma non si raggiunge, usa il ricettario a mano.  |
| Segreteria                  | Prepara come sempre. Non firma, non invia e non segna gli esiti (`docs/ricetta.md`).                                                                                                                |
| Amministratore dello studio | Sospende gli invii al Fascicolo quando lo chiede il supporto della regione, in Strumenti › Fascicolo sanitario (`docs/fse.md`).                                                                     |
| SCRIPT                      | Tiene in funzione il servizio, avvisa gli studi, ripristina ([Salvataggio e ripristino](salvataggio-ripristino.md)), tiene il registro in fondo. Chi è di turno e come si raggiunge: da completare. |

## 1. Un servizio pubblico non risponde, il programma sì

Il programma non perde niente: ogni chiamata resta nel registro degli invii, con richiesta, risposta ed esito, e le code riprendono da sole quando il servizio torna.

| Servizio                                                                                  | Che cosa fa il programma                                                                                                                                                                                                                                                                                                                                            | Che cosa fa il medico                                                                                                                                                     |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ricetta SSN, farmaceutica e specialistica, al servizio della regione (in Piemonte il SAR) | Senza esito (non raggiungibile, tempo scaduto, errore di sistema, invio interrotto) mette «Stampa la ricetta rossa» al posto di «Firma e invia». La ricetta rossa va poi al servizio della regione da sola, in DPCM, con la coda che gira ogni minuto; la dematerializzata che può essere arrivata si annulla da sola (`docs/ricetta.md`, «Ricetta rossa in DPCM»). | Legge il numero del modulo del Poligrafico nella stampante, stampa e consegna. La ricetta rossa va mandata entro 24 ore: lo fa la coda, e Oggi segnala quelle da seguire. |
| Ricetta bianca e presidi                                                                  | Sistema non raggiungibile: si riprova o si passa alla ricetta cartacea. Esito incerto: si riprova soltanto, per non fare un doppione. Per queste ricette il programma dà i dati da stampare, ma il modulo di stampa conforme è **da completare nel programma**.                                                                                                     | Riprova; se il sistema resta fermo e il paziente non può aspettare, ricetta cartacea.                                                                                     |
| Invio rimasto senza risposta (il servizio si è fermato mentre aspettava)                  | La ricetta resta «in invio» nella coda «Invii senza risposta»; il certificato di malattia resta «in invio», la sua scheda lo dice e Oggi lo elenca. Prima di 15 minuti l'invio può essere ancora in corso e non va rifatto.                                                                                                                                         | Dopo 15 minuti chiede all'ente se è arrivato e segna la risposta. Per la ricetta SSN «È arrivata» vuole l'NRE e il codice di autenticazione dati dall'ente.               |
| Certificato di malattia all'INPS (dal Sistema TS)                                         | Non raggiungibile o nessuna risposta in tempo: il certificato va in errore e si riprova (`docs/certificati.md`). Oggi lo elenca in «Certificati di malattia da inviare all'INPS».                                                                                                                                                                                   | Riprova. Il certificato cartaceo quando il sistema non risponde è **da verificare nelle circolari INPS**: il decreto letto non lo prevede.                                |
| Certificato di infortunio all'INAIL                                                       | Se il servizio dell'INAIL non risponde, prepara il file per l'«Invio tramite file» sul sito dell'INAIL (`docs/infortuni.md`). Oggi elenca i certificati da inviare, con il termine.                                                                                                                                                                                 | Carica il file sul sito dell'INAIL entro le 24 del giorno dopo la visita, poi registra il protocollo.                                                                     |
| Fascicolo sanitario della regione                                                         | Coda con le politiche della regione: rimanda da sola, poi una volta al giorno; dopo dieci giorni dice «non arrivato» e chi avvisare (`docs/fse.md`).                                                                                                                                                                                                                | Niente, finché la coda rimanda. I messaggi «da correggere» si correggono e si riprovano.                                                                                  |
| Anagrafe della regione (in Piemonte AURA)                                                 | Prima di una ricetta con esenzione aspetta al più tre secondi; poi valgono i dati che ci sono, e il servizio della ricetta controlla comunque all'invio (`docs/aura.md`). Il giro di notte riprende la notte dopo.                                                                                                                                                  | Niente. «Aggiorna da AURA» nei dati amministrativi, quando il servizio torna, se serve subito.                                                                            |

Le credenziali rifiutate o scadute non sono un'emergenza: Oggi lo dice nel riquadro «Servizi», con il collegamento a «Credenziali dei servizi».

## 2. Lo studio è senza rete

- **Connessione di riserva** (requisiti): quale, chi la attiva e ogni quanto si prova: da completare con lo studio.
- **Senza nessuna rete** il programma non si raggiunge, perché è un servizio in rete. Per le ricette resta il ricettario a mano (requisiti: «senza rete resta il ricettario a mano»). Per il certificato di malattia vale la verifica sulle circolari INPS (sopra). Per il certificato di infortunio il termine non cambia: si manda quando la rete torna, dal programma o con il file.
- **Consultazione senza rete**: una copia dei dati sul computer dello studio non c'è. I requisiti la rimandano a dopo la prima versione, da valutare con il consulente privacy (copia cifrata di terapie, allergie ed esenzioni).
- **Dopo**: che cosa si registra in cartella delle ricette e dei certificati fatti a mano: da completare con lo studio.

## 3. Il servizio del programma non è disponibile

Per lo studio vale il punto 2. Per SCRIPT:

1. **Accorgersene.** Il controllo da fuori chiede ogni minuto se il servizio risponde, e il controllo sul server guarda ogni 5 minuti disco cifrato, database, giornale delle modifiche, salvataggi e spazio; l'allarme va per email agli amministratori di SCRIPT ([Messa in produzione](messa-in-produzione.md)). Il registro tecnico del servizio aiuta a capire che cosa è successo e non contiene dati dei pazienti ([Incidenti di sicurezza](incidenti.md)).
2. **Avvisare gli studi**: canale, testo e chi lo manda, da completare. Si dice che cosa non funziona, che cosa fare nel frattempo (punto 2) e quando si prevede il ritorno.
3. **Ripristinare.** Se il database è perso o danneggiato: [Salvataggio e ripristino](salvataggio-ripristino.md). I requisiti propongono il ripristino entro 4 ore e una perdita massima di dati di 1 ora: valori da confermare.
4. **Se la causa può essere un attacco** (accessi strani, file cifrati, dati cambiati): [Incidenti di sicurezza](incidenti.md) e [Malware e ransomware](malware-ransomware.md), prima di ripristinare.
5. **Registrare** l'emergenza in fondo a questa procedura.

Le manutenzioni si fanno fra le 22 e le 6, la domenica o nei festivi nazionali, al più 4 ore, annunciate 5 giorni lavorativi prima nel programma e per posta elettronica al referente di ogni studio (livelli di servizio, D405): [Rilasci e aggiornamenti del programma](aggiornamenti.md).

## 4. Dopo l'emergenza

Il medico, nel programma:

1. Oggi, riquadro «Da fare»: «Invii non riusciti», «Invii senza risposta», «Ricette rosse da seguire», «Certificati di malattia da inviare all'INPS», «Certificati di infortunio da inviare all'INAIL».
2. Pagina Ricette: le ricette non inviate si rimandano o diventano ricette rosse; per quelle senza risposta si chiede all'ente e si segna l'esito. Fra le ricette rosse in DPCM, quelle rimaste senza invio oltre le 24 ore: che cosa fare è da completare con le istruzioni della regione.
3. I certificati di malattia rimasti in errore o senza risposta: dall'elenco di Oggi alla cartella del paziente, dove si riprovano o se ne segna l'esito. Quelli di infortunio, dal file o dal programma, entro il termine.
4. Il Fascicolo: i messaggi «da correggere».
5. Quello che si è fatto a mano durante l'emergenza, come deciso al punto 2.

SCRIPT: causa, durata e che cosa cambiare, nel registro qui sotto; se il servizio è stato ripristinato da un salvataggio, il controllo degli invii fatti dopo il salvataggio ([Salvataggio e ripristino](salvataggio-ripristino.md), «Dopo il ripristino»).

## Recapiti

Da completare al momento dell'approvazione, dalle pagine ufficiali degli enti e dai contratti: SCRIPT (chi è di turno), chi ospita il servizio, il supporto della regione per ricetta, anagrafe e Fascicolo (per il Fascicolo del Piemonte il programma mostra già il recapito del supporto, `docs/fse.md`), il Sistema TS, l'INPS e l'INAIL. Ogni quanto si prova la procedura, e come: da completare.

## Registro delle emergenze

Per ogni emergenza: inizio e fine, che cosa non funzionava, studi coinvolti, che cosa si è fatto, chi l'ha seguita, che cosa cambia nella procedura. Senza dati dei pazienti.

Nessuna emergenza registrata.
