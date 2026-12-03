# Salvataggio e ripristino

Bozza (D324) per il requisito NF4.11, «Backup automatico, ripristino documentato e provato periodicamente» (`docs/lombardia.md`), e per i requisiti: «backup cifrati giornalieri con prova di ripristino. Proposta: perdita massima di dati 1 ora, ripristino entro 4 ore». I due valori sono proposte da confermare. Dove serve una scelta di SCRIPT o di chi ospita il servizio c'è «da completare».

## Che cosa si salva

| Che cosa                                     | Perché                                                                                                                                                                                                                                                                                       |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Il database                                  | Tiene tutti i dati degli studi: cartelle con gli allegati (che stanno nel database, non in file a parte), registro degli accessi e storico, code e registro degli invii, banche dati importate. Il servizio non scrive dati dei pazienti fuori dal database.                                 |
| La chiave `APP_ENCRYPTION_KEY`, a parte      | Apre i segreti del secondo fattore e le credenziali dei servizi. Un database ripristinato senza la sua chiave non li riporta: ogni utente rifà il secondo fattore e ogni medico reinserisce le credenziali. Non sta mai insieme ai salvataggi. Custodia e chi la può leggere: da completare. |
| La configurazione del servizio               | Le variabili d'ambiente (elenco in `.env.example`). I segreti, cioè la chiave, i certificati e le chiavi private per i servizi degli enti, stanno dove decide SCRIPT: da completare.                                                                                                         |
| La versione del programma                    | `PROGRAM_VERSION` e il commit che girava: il ripristino si fa con la stessa versione.                                                                                                                                                                                                        |
| I file delle banche dati (`BANCHE_DATI_DIR`) | Si rifanno con `sync/` dalle fonti pubbliche; se tenerne anche una copia: da completare.                                                                                                                                                                                                     |

## Come si salva

Con il client di PostgreSQL 16, nel formato «custom», come nella prova automatica:

```sh
pg_dump --format=custom --file SALVATAGGIO "$DATABASE_URL"
```

- **Ogni quanto.** I requisiti chiedono almeno un salvataggio al giorno. Con uno al giorno si possono perdere fino a 24 ore di dati, contro la proposta di 1 ora: per l'ora serve un salvataggio continuo, come l'archiviazione continua del registro delle transazioni di PostgreSQL o un servizio equivalente di chi ospita. Da decidere con chi ospita il servizio.
- **Cifratura**: strumento e chiave dei salvataggi, diversa da `APP_ENCRYPTION_KEY` e custodita a parte, da completare.
- **Dove**: fuori dal server del servizio e nell'Unione Europea (requisiti: server nell'UE, preferibilmente in Italia), con almeno una copia che chi entra nel server non può cancellare né cambiare ([Malware e ransomware](malware-ransomware.md)). Quante copie e per quanto tempo: da completare.
- **Impronta dei dati**: per confrontare un ripristino con il database salvato. Su un database in uso le righe cambiano anche durante il salvataggio, quindi l'impronta di riferimento è quella della prima prova di ripristino di quel salvataggio (sotto). Con il servizio fermo, per esempio in una manutenzione, si può prendere anche prima del salvataggio, con lo stesso comando.

## Prova di ripristino

**Automatica**, a ogni giro delle prove (`apps/api/test/prova-ripristino.test.ts`): un database con i dati dimostrativi inventati si salva e si ripristina con questi comandi in un database vuoto. Il ripristinato ha gli stessi dati, le protezioni accese e la catena del registro degli accessi integra, che continua con le righe nuove. Il controllo trova la chiave sbagliata, le protezioni spente o tolte, la catena rotta, le migrazioni di un altro rilascio e un database che non è del programma.

**Sui salvataggi veri**, fatta da SCRIPT, con la frequenza da completare. I dati sono veri: l'ambiente della prova ha le stesse protezioni della produzione, e alla fine il database di prova si cancella (come, da completare).

1. Un database vuoto, con PostgreSQL 16.
2. Il ripristino intero:

   ```sh
   pg_restore --exit-on-error --no-owner --no-privileges --dbname URL_DEL_DATABASE_VUOTO SALVATAGGIO
   ```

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
3. **Si ripristina intero** in un database nuovo e vuoto, con i comandi della prova. Un ripristino di singole tabelle il programma non lo prevede: la catena del registro e lo storico legano le tabelle fra loro.
4. **Proprietario e permessi**: con `--no-owner --no-privileges` gli oggetti sono dell'utente che ripristina. Come si ridanno i permessi all'utente del servizio dipende da come sono fatti gli utenti del database in produzione: da completare.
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
