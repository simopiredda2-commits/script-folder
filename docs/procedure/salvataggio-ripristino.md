# Salvataggio e ripristino

Bozza (D324) per il requisito NF4.11, «Backup automatico, ripristino documentato e provato periodicamente» (`docs/lombardia.md`), e per i requisiti: «backup cifrati giornalieri con prova di ripristino. Proposta: perdita massima di dati 1 ora, ripristino entro 4 ore». I due valori sono proposte da confermare. Dove serve una scelta di SCRIPT o di chi ospita il servizio c'è «da completare».

## Che cosa si salva

| Che cosa                                     | Perché                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Il database                                  | Tiene tutti i dati degli studi: cartelle con gli allegati (che stanno nel database, non in file a parte), registro degli accessi e storico, code e registro degli invii, banche dati importate. Il servizio non scrive dati dei pazienti fuori dal database.                                                                                                                                                                                                                 |
| La chiave `APP_ENCRYPTION_KEY`, a parte      | Apre i segreti del secondo fattore e le credenziali dei servizi. Un database ripristinato senza la sua chiave non li riporta: ogni utente rifà il secondo fattore e ogni medico reinserisce le credenziali. Non sta mai insieme ai salvataggi: sul server è sul disco cifrato (`/srv/mmg/segreti/servizio.env`), e SCRIPT ne tiene due copie fuori linea, in due luoghi diversi ([Messa in produzione](messa-in-produzione.md); dove e chi le custodisce: scelta di SCRIPT). |
| La configurazione del servizio               | Le variabili d'ambiente (elenco in `.env.example`, esempio di produzione in `deploy/esempi/servizio.env`) e la configurazione del server in `deploy/`, nel repository. I segreti (la chiave, le credenziali dell'Object Storage, i certificati e le chiavi private per i servizi degli enti) stanno sul disco cifrato, in `/srv/mmg/segreti`, con le copie fuori linea come la chiave.                                                                                       |
| La versione del programma                    | `PROGRAM_VERSION` e il commit che girava: il ripristino si fa con la stessa versione.                                                                                                                                                                                                                                                                                                                                                                                        |
| I file delle banche dati (`BANCHE_DATI_DIR`) | Non si salvano: le banche dati importate sono nel database, e i file si rifanno con `pnpm banche-dati:aggiorna` dalle fonti pubbliche (D407).                                                                                                                                                                                                                                                                                                                                |

## Come si salva

In produzione (D407), con i comandi di `deploy/salvataggi` e le unità di systemd di `deploy/systemd` ([Messa in produzione](messa-in-produzione.md)):

- **Salvataggio completo ogni notte** alle 1:30 (`mmg-salvataggio.timer`): `pg_basebackup` di tutto il gruppo di database, ruoli compresi, con il giornale che gli serve; compresso con zstd, cifrato con age per la chiave pubblica di SCRIPT e copiato con rclone sull'Object Storage. Il riepilogo accanto lo segna come finito: un salvataggio senza riepilogo non si usa.
- **Giornale delle modifiche** (WAL) di Postgres archiviato a ogni file chiuso e almeno ogni 15 minuti (`archive_timeout`), cifrato allo stesso modo, con l'impronta del file in chiaro accanto. Si perdono al più 15 minuti di lavoro, contro l'ora dei livelli di servizio; il controllo del server dà l'allarme se un file aspetta da più di un'ora o se l'ultimo salvataggio completo ha più di 26 ore.
- **Cifratura**: age, con la chiave pubblica sul server e la privata fuori linea, custodita da SCRIPT in due copie; è diversa da `APP_ENCRYPTION_KEY`. Nell'Object Storage non c'è niente in chiaro, tranne le impronte e i riepiloghi.
- **Dove**: in un contenitore dell'Object Storage di Aruba in un'altra regione italiana, creato con l'Object Lock in modalità «Compliance» di 30 giorni: per 30 giorni nessuno, neanche chi entra nel server con le sue credenziali, può togliere o cambiare un salvataggio ([Malware e ransomware](malware-ransomware.md)). Dopo il salvataggio la pulizia toglie ciò che ha più di 31 giorni, e solo se l'ultimo salvataggio completo ha meno di 26 ore.
- **Prova automatica** (`apps/api/test/salvataggi.test.ts`), con i comandi così come sono: un database di prova archivia il giornale su un Object Storage finto, fa un salvataggio completo e poi scrive altri dati; il ripristino con la chiave privata li riporta tutti, anche quelli scritti dopo; nell'Object Storage niente in chiaro; la pulizia toglie solo ciò che è scaduto; il controllo del server dà l'allarme quando serve, una volta sola per gli stessi problemi.
- **Esportazione logica** con `pg_dump --format=custom`, come nella prova automatica di ripristino qui sotto: serve per le prove e per portare un database altrove, non per i salvataggi di ogni giorno.
- **Impronta dei dati**: per confrontare un ripristino con il database salvato. Su un database in uso le righe cambiano anche durante il salvataggio, quindi l'impronta di riferimento è quella della prima prova di ripristino di quel salvataggio (sotto). Con il servizio fermo, per esempio in una manutenzione, si può prendere anche prima del salvataggio, con lo stesso comando.

## Prova di ripristino

**Automatica**, a ogni giro delle prove (`apps/api/test/prova-ripristino.test.ts`): un database con i dati dimostrativi inventati si salva e si ripristina con questi comandi in un database vuoto. Il ripristinato ha gli stessi dati, le protezioni accese e la catena del registro degli accessi integra, che continua con le righe nuove. Il controllo trova la chiave sbagliata, le protezioni spente o tolte, la catena rotta, le migrazioni di un altro rilascio e un database che non è del programma.

**Sui salvataggi veri**, fatta da SCRIPT ogni mese (accordo sul trattamento dei dati, allegato III), su una macchina a parte con Postgres 16, age, rclone e zstd, la chiave privata e credenziali dell'Object Storage di sola lettura. I dati sono veri: la macchina ha le stesse protezioni della produzione e alla fine si cancella con i suoi dischi.

1. Il ripristino in una cartella vuota, dall'ultimo salvataggio finito o da quello scelto:

   ```sh
   MMG_CHIAVE_PRIVATA=chiave-salvataggi.age deploy/salvataggi/ripristina --dati CARTELLA [--salvataggio NOME] [--fino-a 'AAAA-MM-GG HH:MM:SS+01']
   ```

2. Postgres avviato sulla cartella (`pg_ctl -D CARTELLA start`) applica il giornale fino alla fine, o fino all'ora chiesta, e apre il database; l'archiviazione resta spenta. Dopo un attacco, i file del contenitore come erano a un'ora data si leggono con `RCLONE_S3_VERSION_AT='AAAA-MM-GG HH:MM:SS'` davanti al comando.

3. Il controllo, con `DATABASE_URL` sul database ripristinato e la chiave della produzione:

   ```sh
   pnpm --filter @mmg/api ripristino:verifica -- --tabelle
   ```

   Legge in sola lettura migrazioni, catena del registro degli accessi, protezioni (i trigger che rendono non modificabili registro, storico e dati clinici, confrontati con `apps/api/src/backup/expected-protections.json`), segreti cifrati e impronta di ogni tabella. Esce con 1 e l'elenco dei problemi se ne trova.

4. L'impronta si confronta con quella della prova precedente dello stesso salvataggio, se c'è.
5. Si misura quanto è durato, dal via al controllo verde, rispetto all'obiettivo delle 4 ore.
6. Si scrive nel registro in fondo.

Dopo una migrazione che aggiunge, cambia o toglie una protezione, `pnpm --filter @mmg/api ripristino:protezioni` riscrive le protezioni attese: lo chiede la prova automatica, e la differenza si rilegge prima del commit.

## Ripristino vero

1. **Si ferma il servizio**, perché nessuno scriva in un database guasto. Si avvisano gli studi ([Emergenze](emergenze.md)).
2. **Si sceglie il salvataggio**: l'ultimo buono. Dopo un attacco, uno di prima dell'attacco ([Incidenti di sicurezza](incidenti.md)).
3. **Si ripristina intero** in una cartella vuota, con `ripristina` come nella prova: sul server, con Postgres fermo e la cartella dei dati di prima copiata a parte, o su un server nuovo installato con la [Messa in produzione](messa-in-produzione.md). Un ripristino di singole tabelle il programma non lo prevede: la catena del registro e lo storico legano le tabelle fra loro.
4. **Utenti e permessi** del database tornano come erano: il salvataggio è di tutto il gruppo di database, ruoli compresi. Il database ripristinato non archivia: dopo il controllo si toglie `archive_mode = off` da `postgresql.auto.conf` e si riavvia Postgres, così il giornale riparte, poi subito un salvataggio completo (`systemctl start mmg-salvataggio`).
5. **Il controllo**, come nella prova, con la versione del programma che girava. Se dice «Migrazioni da applicare», il database è di un rilascio precedente: si applicano con `pnpm db:migrate` e si rilancia il controllo. Se il controllo trova altri problemi, il servizio non riparte.
6. **Si riavvia il servizio** e si avvisano gli studi.
7. **Dopo il ripristino**, i punti qui sotto.
8. **Si scrive nel registro**: salvataggio usato, ore di dati perse, durata.

### Dopo il ripristino

Quello che è successo fra il salvataggio e il guasto non è nel database, ma presso gli enti può esserci. Agli studi si dice da che ora mancano i dati. Poi:

- **Ricette e certificati inviati in quelle ore** ci sono presso gli enti e non nel programma. Come li ritrovano i medici (elenchi degli enti, carta, promemoria già stampati): da completare.
- **Numeri già usati.** Il programma può ridare un numero che nelle ore perse era già partito: gli NRE dei lotti della ricetta della regione e l'identificativo progressivo del certificato di infortunio. L'ente rifiuta il doppione (il servizio della regione rifiuta un NRE già usato, l'INAIL non accetta due volte lo stesso identificativo) e il medico lo vede come un rifiuto. Come evitarlo prima di ripartire, per esempio con un lotto nuovo o con il primo numero del medico portato avanti: da completare con gli enti.
- **Ricette rosse stampate in quelle ore**: il programma non le ha più, quindi non le manda in DPCM. Che cosa fare con la regione: da completare.
- **Registro degli accessi**: le righe di quelle ore sono perse. La catena riparte integra dal salvataggio; il buco si scrive nel registro qui sotto, con l'ora di inizio e di fine.

## Registro delle prove e dei ripristini

Per ogni prova o ripristino: data, salvataggio usato (data e ora), dove, durata, esito del controllo, impronta confrontata o no, chi l'ha fatto, note. Senza dati dei pazienti.

Nessuna prova sui salvataggi veri: il servizio non è ancora in produzione.
