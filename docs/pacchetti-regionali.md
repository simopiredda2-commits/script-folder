# Pacchetti regionali

Il programma deve poter servire, un domani, tutte le regioni (richiesta di Simone del 26/11/2026, D288). Integrazioni, cataloghi, esenzioni, scadenze, regole e tutto ciò che è legato a una regione stanno nel pacchetto di quella regione, scelto dalla regione dello studio e dall'ASL del medico. Il nucleo tiene solo il nazionale. Questo documento descrive lo scheletro (D292); lo spostamento del primo pacchetto si fa un pezzo alla volta, in pull request sue.

## Come è fatto

- **Nucleo** (`packages/regions/src/`): le parti che un pacchetto può dare, il contratto di un pacchetto e la scelta. Non nomina nessuna regione.
- **Elenco dei pacchetti** (`packages/regions/src/registry.ts`): l'unico file del nucleo che nomina le regioni che hanno un pacchetto, come `packages/brand/brand.ts` per il nome del prodotto. Un pacchetto nuovo si aggiunge qui.
- **Un pacchetto** ha una chiave, il nome della sua cartella, e le sue cartelle in ogni livello del programma:
  - `packages/regions/<chiave>/`: il manifesto (`index.ts`), i dati, le integrazioni che non usano il database, i valori delle regole;
  - `apps/api/src/regions/<chiave>/`: i servizi che usano il database;
  - `apps/web/src/regions/<chiave>/`: pagine e testi;
  - `apps/demo/src/regions/<chiave>/`: i simulatori della dimostrazione;
  - le prove nelle cartelle `test/regions/<chiave>/` accanto.
- **Manifesto**: il codice della regione nell'elenco delle aziende sanitarie del Ministero (D267), le parti che la regione dà, con che cosa sono e dove stanno oggi (nel pacchetto, o ancora nel nucleo, da spostare), le varianti delle ASL (gli accordi aziendali) e le parole che nominano la regione, i suoi enti, servizi e atti.

## La scelta

- Il programma riconosce la regione dal nome scritto nei dati dello studio («Regione», Strumenti › Studio), con l'elenco delle aziende sanitarie del Ministero.
- Il pacchetto è quello con lo stesso codice di regione; la variante dell'ASL è quella del codice ASL del medico, se il pacchetto ne ha una.
- Per una regione senza pacchetto, o non riconosciuta, il programma usa solo le parti nazionali.
- Strumenti › Studio, riquadro «Pacchetto regionale»: la regione, il pacchetto, che cosa dà (con «nel programma, da spostare» per le parti ancora nel nucleo) e le parti che mancano.
- Che cosa dà ogni parte è il testo del manifesto (`what`): lo legge lo studio, quindi dice atti e servizi con le parole della regione, senza i codici delle decisioni e senza i percorsi del programma; le note per chi sviluppa stanno nei commenti del manifesto, parte per parte. Lo controlla una prova del nucleo, per ogni pacchetto e per le varianti delle ASL (D323).

Le parti che un pacchetto può dare:

| Parte                 | Nome nelle pagine                                         |
| --------------------- | --------------------------------------------------------- |
| `prescription`        | Ricetta elettronica con il servizio della Regione         |
| `registry`            | Anagrafe regionale degli assistiti                        |
| `health_record`       | Fascicolo sanitario elettronico della Regione             |
| `siap`                | Invio dei flussi del SIAP alla Regione                    |
| `additional_services` | Prestazioni aggiuntive dell'accordo integrativo regionale |
| `reporting`           | Rendicontazione dell'accordo integrativo regionale        |
| `catalog`             | Catalogo regionale delle prestazioni specialistiche       |
| `waiting_groups`      | Tabelle RAO della Regione                                 |
| `distribution`        | Farmaci in distribuzione per conto                        |
| `exemptions`          | Esenzioni regionali                                       |
| `deadlines`           | Scadenze regionali delle ricette                          |
| `rules`               | Valori regionali delle regole di prescrizione             |

## La prova dei nomi regionali

Come quella del nome del prodotto (regola 6), una prova (`packages/regions/test/nomi-regionali.test.ts`) legge `apps/`, `packages/`, `sync/`, `fixtures/` e `scripts/`, riga per riga e anche i percorsi. Le parole di un pacchetto, fuori dalle sue cartelle, possono stare solo nei file dell'inventario (`packages/regions/inventario.json`), con lo stesso numero di righe:

- una riga regionale nuova nel nucleo fa rossa la prova: il codice nuovo regionale va nelle cartelle del pacchetto;
- una riga regionale tolta (un pezzo spostato) fa rossa la prova finché non si aggiorna l'inventario con `pnpm --filter @mmg/regions inventario`, che non lo fa crescere: con righe in più si ferma e le elenca. Solo per una decisione presa e scritta in `docs/decisioni.md` si fa crescere, con `--anche-in-piu`.

Le eccezioni hanno un motivo scritto nella prova: le migrazioni (storia del database), l'elenco nazionale delle aziende sanitarie (nomina tutte le regioni), l'elenco ICD-9-CM e le prove dei codici proposti dal suo indice alfabetico (il nome dell'anagrafe regionale vi compare come sintomo dell'emicrania, D455), l'elenco dei pacchetti e l'inventario stesso.

## I dati di un pacchetto (D295)

I dati di una regione stanno in `packages/regions/<chiave>/data/`, divisi per tipo:

- `trascrizioni/`: le trascrizioni degli atti della regione (per il Piemonte il catalogo delle prestazioni e le prestazioni aggiuntive dell'AIR), nello stesso formato di quelle nazionali di `packages/reference/data/trascrizioni/`;
- `rao/`: le tabelle RAO della regione, accanto al manuale nazionale di AGENAS;
- `siap/`: le corrispondenze fra le prestazioni aggiuntive degli accordi della regione e i dettagli del SIAP.
- `reti/`: il catalogo delle reti di patologia per il Profilo Sanitario Sintetico (`reti-di-patologia.json`): il sistema di codifica della regione e le reti, o «da completare» finché la regione non li dà (D309). Il servizio lo legge con `regionalDiseaseNetworks`; senza catalogo il medico scrive il nome della rete.

Il nucleo le trova dall'elenco dei pacchetti (`regionalDataDirs` in `@mmg/regions`), senza nominare la regione:

- l'importazione legge le trascrizioni da tutte le cartelle, prima la nazionale e poi quelle dei pacchetti; lo stesso percorso in due cartelle non entra da nessuna delle due;
- una versione di una banca dati si riconosce dalla serie e dall'impronta del CSV, non dal percorso: spostare un file non crea una versione nuova;
- le tabelle RAO si leggono nell'ordine: prima AGENAS, poi i file di ogni pacchetto per nome;
- la dimostrazione porta nel suo disco virtuale le tabelle RAO e le corrispondenze di ogni pacchetto; le trascrizioni entrano già nel database di partenza.

## Le regole di un pacchetto (D296)

Le regole di prescrizione nazionali stanno in `packages/rules/data/`; quelle di una regione sono **aggiunte** alle nazionali, in `packages/regions/<chiave>/data/regole/`, versionate allo stesso modo (versione, data da cui valgono, fonte dei valori).

- Per ogni regola un'aggiunta può dare: un testo che prende il posto di quello nazionale, fonti, valori ed elenchi nuovi, cose da completare. Non cambia che cosa fa la regola (blocca, avvisa o informa).
- Un valore o un elenco che la versione nazionale ha già, o una regola che non ha, è un errore dei dati e il programma si ferma: si sistemano i dati.
- Un valore o un elenco della regione porta la sua fonte.
- Le regole in vigore alla data della ricetta sono la versione nazionale di quel giorno con le aggiunte della regione dello studio in vigore lo stesso giorno. La versione che resta con la ricetta le dice tutte e due, per esempio `2026-11-26.1+piemonte@2026-11-26.1`. Uno studio di una regione senza pacchetto ha solo le regole nazionali.
- Le fonti della regione vanno dopo quelle nazionali: il messaggio di una regola porta la prima fonte, quella nazionale. Per la ricetta specialistica R1 mostra la fonte della regione, che ha dato i giorni.
- Le versioni nazionali fino alla 2026-11-25.2 hanno dentro le parti del Piemonte: sono storia, come le migrazioni, e restano com'erano. Sono fra le eccezioni della prova dei nomi regionali.
- Il servizio prende la regione dallo studio dell'archivio della ricetta, per il controllo prima dell'invio e per i giorni di validità sul promemoria; la dimostrazione porta le aggiunte nel suo disco virtuale.

## Le integrazioni di un pacchetto (D297)

Le integrazioni con i servizi della regione che non usano il database stanno nel pacchetto, in `packages/regions/<chiave>/integrations/`. Attuano i **contratti nazionali** di `@mmg/integrations`. Il manifesto le offre in `integrations`, con i simulatori (regola 7); gli adattatori veri si aggiungono con l'ente.

- **Scelta**: il servizio le sceglie dalla regione dello studio, a ogni richiesta (`apps/api/src/regions/integrations.ts`, `regionalChoice`):
  - dello studio del medico per le sue azioni;
  - dello studio del medico autore per la coda del Fascicolo.
    Una regione senza pacchetto non ne ha, e la pagina lo dice. Date nella configurazione (le prove, o un adattatore vero), le stesse integrazioni valgono per ogni regione.
- **Dipendenze**: `@mmg/regions` usa `@mmg/integrations`, mai il contrario.
- **Chiamate di contesto** (`RegionalContextCall`): un meccanismo solo per aprire una pagina dei servizi della regione con il contesto del paziente.
  - Il pacchetto dà l'elenco delle destinazioni, ognuna di un tipo che il nucleo conosce, con il suo permesso, la sua voce nel registro e le sue credenziali.
  - Oggi c'è un tipo solo, «fascicolo»: per il Piemonte è il modulo di accesso LCCE V13 (D220).
  - Parametri, parole e credenziali sono della regione.
  - Un tipo nuovo si aggiunge nel nucleo, con il suo permesso, quando una regione lo chiede con le sue specifiche.
- **Pubblicazione del Profilo nel Fascicolo della regione** (`RegionalFsePublication`): documento nuovo, sostituzione, metadati, cancellazione, esito, ricerca, con:
  - i regimi ammessi e l'attività clinica fissata;
  - le politiche di invio: fermo notturno, intervallo, ripetizioni, giorni;
  - le parole: credenziali, a chi segnalare.
    La coda resta nel nucleo ed è nazionale: prende tutto questo dalla pubblicazione. Per il Piemonte è la V09 con le politiche FSE-INT-SRS-01-V02 (D280).
- **Certificati del Gateway** (D298): uno per regione, scelto dal codice della regione dello studio nell'elenco nazionale delle aziende sanitarie, non dal pacchetto: li danno i referenti della Regione. Con il simulatore, una coppia di prova per regione.
- **Ricetta SSN della regione** (`RegionalPrescription`, D300), con due vie:
  - il **servizio della regione**, con i lotti di NRE e il loro tipo, la ricetta rossa in DPCM, il codice regionale del medico nel promemoria, il servizio delle credenziali e le parole: il nome del servizio con l'articolo e le preposizioni («il SAR», «al SAR», «dal SAR», «del SAR»);
  - il **prescrittore esterno**: la ricetta la fa un modulo della regione. Oggi è dichiarato soltanto, e il programma lo dice.
    La bianca va sempre al Sistema TS. Lotti e coda della DPCM prendono il servizio della regione dello studio di ogni ricetta. Per il Piemonte è il SAR, in `integrations/sar.ts`, con il simulatore in `sar-simulator.ts`.
- **Credenziali della regione** (`RegionalCredentials`, D301): che servizio è (chiave con cui le credenziali si conservano e si cifrano, nome corto, nome, uso, mesi della password), quali invii della regione chiedono il secondo fattore oltre a quelli che lo chiedono per legge, il secondo fattore, come il programma si presenta alla regione per un medico (variabile della configurazione, codice e ASL) e l'accesso con SPID o CIE (permessi, nota, servizio).
  - Ogni integrazione della regione dice con quali credenziali si chiama (`credentialService`); gli invii nazionali vanno al Sistema TS.
  - Le credenziali di un'altra regione non si usano: si possono solo cancellare.
  - Per il Piemonte sono la RUPAR, in `integrations/rupar.ts`, con `gestionale.ts` (`APP_CODICE_GESTIONALE`) e `sirped-access.ts` (il token della V08 e il simulatore).
- **Prove**:
  - del meccanismo, con una regione inventata, nelle cartelle nazionali (`chiamate-di-contesto-scelta`, `pubblicazione-regionale-scelta`, `gateway-per-regione`, `ricetta-regionale-scelta`, `credenziali-regione-scelta`);
  - del contenuto del Piemonte, in `packages/regions/piemonte/test/` e `apps/api/test/regions/piemonte/`;
  - della regola 7 nel codice delle integrazioni di ogni pacchetto, con gli spazi dei nomi XML che il pacchetto elenca in `integrations/xml-namespaces.ts` (`packages/regions/test/regola-7.test.ts`, D300).
- **Le prove del ciclo della ricetta** prendono il simulatore della regione degli studi di prova dal suo pacchetto, senza nominarla (`apps/api/test/helpers/regional-gateway.ts`).

Il pezzo 3 è finito con le credenziali (D301). Poi i servizi con il database: l'anagrafe (D302).

## L'anagrafe regionale degli assistiti (D302)

Il quarto pezzo: un servizio della regione con le sue tabelle e i suoi giri. Il nucleo tiene tabelle, servizio, rotte e pagine, nazionali; il pacchetto dà l'anagrafe.

- **Contratto nazionale** (`RegionalRegistry`, `packages/integrations/src/regional-registry.ts`):
  - il nome dell'anagrafe con l'articolo e le preposizioni che vuole («da AURA», «in AURA»): i messaggi li compongono così, senza scegliere l'articolo per la regione;
  - la variabile della configurazione con l'ora del giro di notte;
  - il servizio: trovare l'assistito dal codice fiscale, leggere il profilo, ricevere le variazioni. Il simulatore nazionale (`SimulatedRegionalRegistry`) il pacchetto lo estende con il suo nome e i suoi identificativi.
- **Per il Piemonte** è AURA, in `integrations/aura.ts`, con `AURA_AGGIORNAMENTO` (D197) e il simulatore.
- **Scelta**: il servizio (`apps/api/src/regional-registry/`) prende l'anagrafe dalla regione dello studio di ogni paziente (`registryChoice`): pulsante, variazioni notificate, giro di notte, controllo prima della ricetta, nuovi assistiti, cambio di medico.
  - Una regione senza anagrafe nel programma: le parole generiche («anagrafe regionale») e il motivo; esenzioni e scelte si inseriscono a mano.
  - In produzione con il simulatore l'anagrafe è spenta, con il suo nome nel motivo.
- **Giro di notte**: uno per regione, all'ora della variabile del suo pacchetto. Il giro scrive la regione (`registry_sync_run.region`); lo stato del servizio di uno studio mostra i giri della sua regione e quelli di prima, senza regione. Per l'orologio della notte vale anche un giro di tutte le regioni, come quelli di prima.
- **Database** (migrazione 0063): tabelle con i nomi nazionali (`registry_*`), provenienza `registry`, colonne `registry_id` e `demographics`. Righe, storico e divieti di modifica restano; i messaggi dei divieti sono nazionali. L'esportazione passa alla versione 2 e l'importazione legge anche la 1 (`docs/esportazione.md`).
- **Registro degli accessi**: le azioni nuove hanno nomi nazionali (`aggiornamento_anagrafe_regionale`, …); le righe scritte prima tengono quelli di allora.
- **Rotte e pagine**: `/api/anagrafe/…` e `/api/pazienti/:id/anagrafe`. Le pagine prendono il nome dell'anagrafe dai dati dell'utente (`anagrafeRegionale` in `/api/io`), come il servizio della ricetta (D300): nessuna pagina nomina una regione.
- **Dimostrazione**: la simulazione di AURA stava in `apps/demo/src/regions/piemonte/aura.ts`; dal pezzo 5 è nazionale, con il simulatore del pacchetto (D303).
- **Prove**:
  - del meccanismo, con una regione e un'anagrafe inventate: `anagrafe-regionale-scelta`, `migrazione-anagrafe-regionale` (la 0063 su un database con dati), `apps/web/test/anagrafe-regionale.test.tsx`, `packages/regions/test/anagrafe.test.ts`;
  - del Piemonte: `apps/api/test/regions/piemonte/aura*.test.ts`, `apps/web/test/regions/piemonte/aura.test.tsx`.

Il pezzo 4 è finito (D302).

## Pagine, testi, prove, dimostrazione, dati d'esempio e fonti di `sync/` (D303)

L'ultimo pezzo: quello che restava fuori dal pacchetto era quasi tutto nelle prove, nella dimostrazione, nei dati d'esempio e nelle fonti di `sync/`.

- **Testi e commenti** del nucleo senza la regione. Il **tempo di attesa** che la regione indica sta nel contratto della ricetta (`sendTimeout`); le **regole dei presidi** della regione (fonti delle categorie, medicazioni avanzate) nel pacchetto (`supplies`).
- **Prove nazionali**: la regione e il codice ASL degli studi di prova vengono dal primo pacchetto (`SCENARIO_REGION`, `SCENARIO_ASL`), le parole dal pacchetto (`apps/api/test/helpers/regional-gateway.ts`: servizio della ricetta, credenziali, anagrafe), o i dati sono inventati (una regione «ISOLA DI PROVA», un accordo regionale, una fonte RAO, un lotto di NRE). Anche le prove nel browser costruiscono le scritte con le parole del pacchetto.
- **Prove del Piemonte**, nelle cartelle del pacchetto: `apps/api/test/regions/piemonte/` (catalogo e modifiche, RAO, banche dati e aggiornamento con le fonti del Piemonte, AIR, SIAP, promemoria della versione 1), `packages/reference/test/regions/piemonte/` (catalogo, modifiche, ricerca con le righe vere), `packages/regions/piemonte/test/` (aziende sanitarie, esempio dei lotti della V06, prestazioni prescritte del catalogo).
- **`sync/`**: le fonti della regione in `sync/regions/<chiave>/fonti.json`, con il suo `LEGGIMI.md`; lo script le legge insieme a `sync/fonti.json`.
- **Dati d'esempio**: `fixtures/banche-dati/regions/<chiave>/` (fonti d'esempio, trascrizioni, `genera.py`), con il sito in `fixtures/banche-dati/sito/regions/<chiave>/`. Il servizio prende fonti e trascrizioni d'esempio da tutte le cartelle.
- **Dimostrazione**: l'anagrafe simulata è nazionale (`apps/demo/src/worker/anagrafe.ts`), con simulatore e parole del pacchetto della regione dello studio dimostrativo (`DEMO_REGION`, il primo pacchetto); gli esami di prova sono esempi del pacchetto (`demo`); il catalogo mostrato prima del controllo è quello di ogni pacchetto.
- **Modelli dei certificati** (D347): in `apps/api/modelli/regions/<chiave>/`, visti solo dagli studi della regione; il primo è il modulo di consenso informato alle vaccinazioni del Piemonte (D.D. 579/2026); poi i due modelli per gli ausili per l'assorbenza, stampati sui moduli della Regione in `packages/regions/piemonte/data/moduli/` (D452).
- **Eccezioni con il motivo** (`packages/regions/test/nomi-regionali.ts`): in più, le due righe d'esempio del file ISTAT dei comuni, che hanno la regione come dato.

## La Lombardia: che cosa servirà al pacchetto

Dal confronto con la qualificazione della cartella in Lombardia del 26/11/2026 (`docs/lombardia.md`, paragrafo 5). Non è una richiesta di costruirla e per la Lombardia non c'è codice: le specifiche del SISS le manda ARIA durante la procedura. Nessuna chiamata al SISS o ad ARIA (regola 7). Il contratto delle integrazioni deve reggere anche questo modello, che è diverso da quello del Piemonte.

| Parte                | In Piemonte                                                     | In Lombardia                                                                                                                                                       | Che cosa servirà al pacchetto e al contratto                                                                                                                                                                                                                                                                                          |
| -------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ricetta              | Il programma la manda al SAR                                    | La fa il modulo regionale PRREG: la cartella la prepara, lo apre con una chiamata di contesto, riprende con un'API ricette, errori e PDF, annulla tramite il PRREG | Nel contratto della ricetta c'è il «prescrittore esterno» accanto al servizio della regione (D300): oggi il programma lo dice e non manda niente. Con le specifiche (ARIA-PRREG-SIAA@01): la chiamata di contesto del tipo «ricetta» con le righe preparate, la ripresa dell'esito; le regole R1–R25 forse come controllo della bozza |
| Certificati          | Sistema TS (nazionale)                                          | Servizio regionale (GCM, INFOINAIL) o il tasto che apre la web application                                                                                         | Il servizio dei certificati dato dal pacchetto, oppure una destinazione delle chiamate di contesto; se basti il Sistema TS è una domanda per ARIA                                                                                                                                                                                     |
| Fascicolo            | Validazione sul Gateway e pubblicazione con i servizi regionali | Firma con la Firma Remota del SISS e archiviazione nel repository del SISS; il Gateway è da chiarire con ARIA                                                      | Il contratto della pubblicazione regge il repository (documento nuovo, sostituzione, metadati, cancellazione, esito, ricerca). Servono due aggiunte, con le specifiche: la validazione sul Gateway facoltativa e la firma del servizio della regione al posto di quella del programma                                                 |
| Anagrafe             | I servizi di AURA                                               | I servizi ICCE, più l'elenco degli assistiti scaricato ogni giorno da Medboard                                                                                     | Nel contratto dell'anagrafe (pezzo dei servizi con il database), anche un file giornaliero come fonte, letto con l'importazione (`docs/importazione.md`); il formato di Medboard è una domanda per ARIA                                                                                                                               |
| Accesso del medico   | SPID o CIE con OAuth2 della Regione                             | Le chiavi APIMANAGER del programma e l'autenticazione dell'operatore sulla pagina `operatori.siss`                                                                 | L'accesso regionale è un contratto (D301): il pacchetto dà il servizio delle credenziali, l'accesso e come si presenta il programma; per la Lombardia servirà un accesso che non è l'OAuth2 del Piemonte                                                                                                                              |
| SIAP                 | Il CSI riceve                                                   | ARIA riceve, con il Gestionale SIAP                                                                                                                                | Gli stessi tracciati nazionali (D284, D289, D291); l'invio nel pacchetto                                                                                                                                                                                                                                                              |
| Codifiche e consensi | Le tabelle del Piemonte                                         | Le tabelle del Dominio Centrale del SISS (DDC) e un consenso regionale in più (PIC)                                                                                | Dati del pacchetto (D295) e un tipo di consenso regionale                                                                                                                                                                                                                                                                             |
| Chiamate di contesto | Una: il Fascicolo (D220)                                        | Tante: PRREG, SGDT, ARVAX, Assistant-RL, GP++, PT Online, OPE, Deleghe FSE, SMI, SMP, GSM                                                                          | Il meccanismo unico c'è (D297): ogni destinazione è un tipo che il nucleo conosce, con il suo permesso, aggiunto con le specifiche                                                                                                                                                                                                    |

Le domande per la fermata e per ARIA sono in `docs/avanzamento.md`; le lacune del nucleo che il confronto ha trovato sono proposte in «Che cosa resta aperto».

## Come si sposta un pezzo

1. Il codice o il dato passa nelle cartelle del pacchetto; il nucleo lo chiama attraverso il contratto, senza nominare la regione.
2. `pnpm --filter @mmg/regions inventario`: l'inventario cala.
3. Nel manifesto la parte passa a «nel pacchetto», se è tutta spostata.
4. Prove verdi, con un sabotaggio per il controllo nuovo; una pull request per pezzo.

## Come si aggiunge una regione

Quando c'è l'elenco di che cosa serve dalla regione e dai suoi enti:

1. la cartella `packages/regions/<chiave>/` con il manifesto: codice della regione dall'elenco del Ministero, parti (con il testo per lo studio, D323), varianti delle ASL, parole;
2. il pacchetto nell'elenco di `packages/regions/src/registry.ts`;
3. le parti, ognuna con il suo simulatore (regola 7), nelle cartelle del pacchetto.

## Lo stato al 30/11/2026

Un pacchetto, quello del Piemonte (`packages/regions/piemonte/`), con dieci parti.

- **Nel pacchetto**:
  - il Fascicolo regionale (D297): la pubblicazione V09 con le politiche di invio e l'accesso dalla cartella con il modulo LCCE, in `integrations/`;
  - la ricetta SSN con il SAR (D300): ricetta dematerializzata, lotti di NRE del tipo 1, ricetta rossa in DPCM, codice regionale nel promemoria, tempo di attesa della V06 (D303), con il simulatore, in `integrations/`;
  - le credenziali RUPAR, il loro secondo fattore, l'accesso con SPID o CIE della V08 e il codice del gestionale con il codice ASL del medico (D301), in `integrations/`;
  - l'anagrafe degli assistiti, AURA, con il giro di notte e il simulatore (D302), in `integrations/`;
  - il catalogo regionale, l'elenco della distribuzione per conto e le prestazioni aggiuntive dell'AIR, con i dati in `data/` (D295), le fonti in `sync/regions/piemonte/` e i dati d'esempio in `fixtures/banche-dati/regions/piemonte/` (D303);
  - le tabelle RAO regionali (`data/rao`, D295);
  - le aggiunte alle regole di prescrizione (`data/regole`, D296) e le scadenze regionali delle ricette;
  - le regole dei presidi (`supplies.ts`, D303) e gli esempi per la dimostrazione (`demo.ts`, D303).
- **Nel nucleo**: le regole di compilazione della ricetta rossa in DPCM, citate dalla V06 (parte della ricetta); il nome dell'organizzazione del Fascicolo, con il suo valore per difetto, che va con l'accreditamento (D298).

Mancano, anche per il Piemonte: l'invio del SIAP (viene con il modulo del CSI), la rendicontazione dell'AIR (D287), le esenzioni regionali.

L'inventario: 4 file e 5 righe fuori dal pacchetto, tutte del nome dell'organizzazione del Fascicolo (con lo scheletro erano 235 e 2298; dopo i dati 219 e 2250, le regole 204 e 2160, il Fascicolo 190 e 2063, la ricetta 164 e 1803, le credenziali 150 e 1603, l'anagrafe 118 e 496, la correzione delle prove su GitHub 118 e 494).

| Area                                     | File | Righe |
| ---------------------------------------- | ---: | ----: |
| `apps/api/src` (schema del Fascicolo)    |    1 |     2 |
| `packages/integrations` (codice e prove) |    3 |     3 |

## L'ordine dello spostamento (proposta)

Un pezzo per pull request, con le prove sempre verdi:

1. **dati** (fatto, D295): catalogo regionale, tabelle RAO regionali, prestazioni aggiuntive dell'AIR, corrispondenza per il SIAP; le mappature delle trascrizioni senza nomi regionali;
   - le **fonti di `sync/`** (catalogo e distribuzione per conto, in Python) con il pezzo 5: `sync/` legge le fonti dei pacchetti (fatto, D303);
2. **regole** (fatto, D296): le aggiunte della regione alle regole nazionali, nel pacchetto, con la regione dello studio nel controllo e nel promemoria;
3. **integrazioni senza il database**: Fascicolo regionale (fatto, D297), con il meccanismo delle chiamate di contesto e i certificati del Gateway per regione (D298); la ricetta SSN con il SAR e il suo simulatore (fatto, D300); le credenziali, l'accesso con SPID o CIE e il codice del gestionale (fatto, D301);
4. **servizi con il database** (fatto, D302): l'anagrafe degli assistiti, con AURA e il giro di notte nel pacchetto;
5. **pagine e testi**, poi la **dimostrazione** e le **prove** (fatto, D303).

Dopo, nel pacchetto del Piemonte: il modulo del SIAP con il CSI, la rendicontazione dell'AIR (D287) e AURA vera (D268).

## Che cosa non è fatto, che cosa non è provato

- Spostati i dati (D295), le regole (D296), il Fascicolo regionale (D297), la ricetta SSN con il SAR (D300), le credenziali con l'accesso con SPID o CIE (D301), l'anagrafe degli assistiti (D302), e pagine, testi, prove, dimostrazione, dati d'esempio e fonti di `sync/` (D303). Resta fuori il nome dell'organizzazione del Fascicolo, con l'accreditamento (D298).
- Per una regione senza pacchetto il programma oggi non ha le parti nazionali al posto di quelle regionali: per esempio la ricetta SSN va solo con il SAR (la ricetta bianca va già al Sistema TS). Le alternative nazionali (per esempio l'invio al Sistema TS senza un servizio regionale) si scrivono quando servono.
- Le varianti delle ASL ci sono nel contratto, nessuna nel pacchetto del Piemonte.
- Le parole del pacchetto sono quelle di oggi; con lo spostamento se ne aggiungono, se servono.
