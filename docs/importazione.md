# Importazione da altri programmi (tappa 15, D173)

Documento per la revisione della tappa 15. Richiesta di Simone del 19/11/2026: «devi poter direzionare i dati che riceverai dal file importato (che potrà essere proveniente da altri applicativi in vari formati) ai vari menu (storia clinica, patologie, farmaci prescritti e/o in terapia, pannello amministrazione del paziente …). Se qualcosa tra questi menu … non era prevista … devi ovviamente prevederla».

L'importazione sta in **Strumenti › Importazione** ed è del **medico titolare**, sul suo archivio: i dati sono suoi (regola 4, D21). Il programma d'origine non si nomina e non si analizza (regola 2, D142, D147): il medico costruisce la mappatura sul suo file, nel suo studio.

## I passi

1. **Scegli il file.** Il tipo si riconosce dal contenuto, non dal nome. Il programma mostra codifica, separatore, fogli e se lo stesso file è già stato importato.
2. **Dove vanno i dati.** Per ogni foglio: la riga d'intestazione (o nessuna, e le colonne si chiamano per lettera) e una o più destinazioni. Si può anche smistare per valore di una colonna, per esempio una colonna «Tipo» che dice se la riga è un problema, un'allergia o una nota di diario.
3. **Colonne e campi.** Per ogni campo una colonna (con i suggerimenti dai nomi delle intestazioni) oppure un valore uguale per tutte le righe, con le trasformazioni: date, sì/no, decimali, tabelle di corrispondenza dei valori. Niente espressioni scritte dall'utente. Una data con l'ora e il fuso (per esempio «2026-05-11T23:30:00Z») vale per il giorno italiano; senza fuso, per il giorno scritto.
4. **Anteprima.** Le prime righe di ogni destinazione, trasformate e controllate, con gli errori.
5. **Prova senza scrivere.** Tutto come se si importasse, in una transazione annullata: il rapporto è quello vero.
6. **Importa.** Solo dopo la prova con la stessa mappatura; se nel frattempo qualcosa è cambiato, il programma lo dice e non scrive.
7. **Esito.** Il rapporto riga per riga si scarica in CSV.

Sotto la procedura ci sono la **storia delle importazioni** (con l'annullamento) e i **profili d'importazione**, cioè le mappature salvate per riusarle.

## Formati

| Formato                                     | Come si legge                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSV e TSV                                   | Codifica UTF-8 (con o senza BOM), Windows-1252 o Latin-1; separatore contato fuori dalle virgolette su più righe, oppure scelto a mano, oppure dalla riga «sep=». Virgolette non chiuse e righe con un numero di campi diverso dall'intestazione: errore con il numero di riga.                                                             |
| XLSX                                        | Tutti i fogli, con i tipi di cella e le date. Indice dello ZIP letto dal programma, con il numero di voci e le dimensioni controllati prima di decomprimere e il CRC dopo; ZIP64, parti cifrate e compressioni sconosciute rifiutate.                                                                                                       |
| JSON                                        | Un elenco di oggetti, o un oggetto con elenchi; oggetti annidati di un livello come «esterna.interna»; chiavi pericolose scartate.                                                                                                                                                                                                          |
| La nostra esportazione completa (JSON)      | Impronte di ogni tabella verificate (un file cambiato non entra), mappatura già proposta: serve a trasferire un archivio fra studi che usano il programma. Gli allegati delle voci si scrivono dopo i dati, anche oltre il tetto di un file da importare, a pezzi (D398). Sotto, «Allegati della nostra esportazione, anche a pezzi».       |
| Profilo Sanitario Sintetico in CDA2         | Un file XML con un Profilo, o un archivio ZIP di Profili, uno o più per paziente (D322): un foglio per destinazione e la mappatura già proposta. Il tipo si riconosce dal contenuto; uno ZIP con le parti di un foglio di calcolo resta un foglio di calcolo. Sotto, «Profilo Sanitario Sintetico in CDA2».                                 |
| Cartelle stampate da un altro programma     | HTML, testo, Word (DOCX), OpenDocument (ODT) e PDF, anche più cartelle in un archivio ZIP (D379, D386): un foglio per sezione, una riga per voce. Sotto, «Cartelle stampate da un altro programma».                                                                                                                                         |
| ODS, XLS, DOC, RTF, ZIP senza documenti     | Non letti: i fogli di calcolo vanno salvati come XLSX o CSV, i documenti come DOCX, PDF o HTML; il messaggio lo dice.                                                                                                                                                                                                                       |
| Referti di laboratorio in PDF e in immagine | Non vanno al servizio: si leggono nel browser (pdf.js per il testo, Tesseract con il modello italiano per le scansioni, JPEG e PNG), il paziente si trova dal codice fiscale del referto o si cerca, e si apre la sua pagina degli esami con i valori letti, da controllare; il file si allega quando il medico registra il referto (D370). |

Non letti, per ora: il CSV in ZIP della nostra esportazione; il Profilo dentro il PDF firmato del Fascicolo, con il CDA2 allegato (si importa il CDA2); HL7 FHIR (la specifica non si è potuta leggere da questa sessione).

## Profilo Sanitario Sintetico in CDA2 (D322)

Il Profilo si legge come il file di un altro programma: un foglio per destinazione, con la mappatura già proposta. Il medico la guarda, la cambia se vuole, prova senza scrivere e importa. Le sezioni si riconoscono dal codice LOINC della guida HL7 Italia.

| Sezione del Profilo                                      | Destinazione                                               | Che cosa resta fuori (contato nelle note)                                                                               |
| -------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Paziente (intestazione)                                  | Pazienti: anagrafica e dati amministrativi                 | Con più Profili dello stesso paziente, l'anagrafica viene dal più recente, per data e ora del documento con il suo fuso |
| Esenzioni                                                | Esenzioni                                                  | Un'esenzione senza la data d'inizio si scarta: il programma non la ricostruisce                                         |
| Lista dei problemi                                       | Problemi e diagnosi                                        | Il codice di un'altra classificazione (il testo sì); gravità                                                            |
| Allergie e intolleranze                                  | Allergie e reazioni avverse                                | Gravità e reazioni senza un campo in cartella                                                                           |
| Anamnesi familiare                                       | Anamnesi (familiare)                                       | L'età al decesso dei familiari                                                                                          |
| Gravidanze e parto                                       | Anamnesi (gravidanze), con i numeri della storia ostetrica | Altre osservazioni della sezione                                                                                        |
| Stili di vita                                            | Stili di vita e fattori di rischio                         |                                                                                                                         |
| Stato funzionale                                         | Capacità motoria                                           | Le altre valutazioni dello stato funzionale                                                                             |
| Parametri vitali                                         | Parametri e misure                                         | I parametri che la cartella non ha fra quelli del Profilo                                                               |
| Vaccinazioni                                             | Vaccinazioni                                               | I codici AIC e ATC del vaccino (il nome sì); le reazioni                                                                |
| Risultati degli esami                                    | Esami di laboratorio, con il codice LOINC                  | I giudizi sui valori (alto, basso)                                                                                      |
| Terapie farmacologiche                                   | Farmaci in terapia                                         | Dose e frequenza codificate: si importa il testo della posologia                                                        |
| Protesi, impianti e ausili                               | Protesi, impianti e ausili                                 |                                                                                                                         |
| Interventi e procedure                                   | Interventi e procedure                                     | Visite o ricoveri dentro un intervento (si importano dalla loro sezione)                                                |
| Visite e ricoveri                                        | Visite e ricoveri                                          |                                                                                                                         |
| Piano di cura, donazione degli organi, reti di patologia | Nessuna                                                    | Tutto: non sono destinazioni dell'importazione                                                                          |

- **Tipo di terapia e confezioni per ricetta** non sono nel Profilo: si scelgono nella mappatura, uguali per tutte le terapie del file, con «Lo stesso valore per tutte le righe». Il file lo dice in testa.
- **Assenze** («nessuna allergia nota»): non si importano.
- **Testi**: quello del rimando alla parte leggibile, se si risolve; altrimenti quello scritto nella voce o la descrizione del codice.
- **Date**: quella della voce; se manca, quella del documento, e la nota lo conta.
- **Doppioni**: l'identificativo della voce nel documento, se è unico, diventa l'identificativo d'origine. Lo stesso Profilo importato due volte non aggiunge niente; in un archivio con più Profili dello stesso paziente, la voce con lo stesso identificativo si prende una volta, dal Profilo più recente.
- **Gravidanze e parto**: i numeri della storia ostetrica vanno con la nota a cui il documento li lega con il rimando; senza la nota, in una riga loro. Mai uniti per la sola data.
- **Archivio ZIP**: i file che non sono Profili si contano e si saltano, senza i loro nomi; un archivio senza Profili si respinge.

## Cartelle stampate da un altro programma (D379, D386)

La stampa della cartella di un paziente fatta con un altro programma: un titolo, l'intestazione con il paziente, le sezioni con le voci. Il lettore è generale e non nomina il programma d'origine (D147, D173).

- **Formati.** Da ogni formato si leggono gli stessi pezzi: titoli con il loro livello, righe, voci di elenco, rientri.
  - HTML, con la codifica dichiarata o riconosciuta; script, stili e commenti si saltano; le celle di una tabella si uniscono con « - ».
  - Testo: titoli con «#» o scritti tutti in maiuscolo, voci con «- ». Un testo senza titoli né voci, o con lo stesso numero di separatori su quasi tutte le righe, resta un CSV.
  - Word (DOCX): i titoli dagli stili (anche tradotti, con il livello di struttura), gli elenchi, i rientri; il testo cancellato con le revisioni e le note a piè di pagina si saltano.
  - OpenDocument (ODT): i titoli con il livello e gli elenchi.
  - PDF con il testo, fino a 500 pagine, letto dal servizio con pdf.js: le righe si ricompongono dalle posizioni, i titoli dalla grandezza del carattere, le righe spezzate si riuniscono (sulla pagina dopo solo se la riga prima arriva al margine destro), le intestazioni e i piedi ripetuti a ogni pagina si tolgono.
  - PDF scansionati e immagini: il testo si riconosce sul computer di chi importa, come per i referti (D370), fino a 60 pagine per volta. Al servizio va il testo riconosciuto, con la nota «da controllare»; il formato è «Cartella stampata scansionata, testo riconosciuto su questo computer».
  - ZIP: più cartelle, di solito una per paziente; i PDF scansionati dentro uno ZIP si saltano, con il conteggio, perché il riconoscimento si fa un file per volta.
- **Referto o cartella.** Un PDF di 20 pagine al più si legge prima come referto di laboratorio (D370); senza i valori di un referto va al lettore delle cartelle. Un pulsante passa dall'uno all'altro.
- **Fogli.** «Intestazione» con le righe prima della prima sezione, poi un foglio per sezione, una riga per voce. Le colonne:
  - il paziente su ogni foglio: nominativo, data e luogo di nascita, codice fiscale, se la stampa li ha («Paziente:», «Nato/a a … il …», il titolo «Cartella clinica di …»); se l'intestazione ha più codici fiscali (per esempio anche quello del medico), vale quello che porta la data di nascita del paziente, e se non si capisce nessuno;
  - «Voce», con il testo intero, e «Testo», senza le parti «Etichetta: valore» diventate colonne;
  - «Parte 1», «Parte 2»…: le parti divise da « - »;
  - una colonna per ogni etichetta che torna in almeno due voci della sezione («Dal», «AIC», «Valido dal», «fino al», «Esito»…); la prima parte non è mai un'etichetta;
  - «Note», dalle righe «Note: …» o rientrate sotto la voce; «Sottotitolo», dai titoli più piccoli o con una data («Prescritti il …»); «Documento», negli ZIP.
- **Il paziente senza codice fiscale** si trova da nominativo e data di nascita: un solo paziente dello stesso archivio con quella data e quel cognome e nome, nei due ordini, senza badare a maiuscole e accenti. Nessuno o più di uno: la riga si scarta con il motivo. Un paziente senza codice fiscale non si crea. Con la destinazione «Pazienti» si completano solo i campi vuoti, come per il codice fiscale.
- **Che cosa prendere dalla colonna.** Nella scelta dei campi, per ogni colonna: tutto il testo, oppure la data dentro il testo, il valore, il minimo, il massimo o l'unità di «valore (minimo-massimo) unità», il testo fra parentesi in fondo (per esempio il principio attivo), o il testo senza le parentesi.
- **Dove va ogni sezione** lo sceglie il medico (D173); la tabella di D379 dice che cosa servirebbe per la stampa vista.
- **Le proposte** (D388): il nome del foglio sceglie la destinazione, con due campi obbligatori riconosciuti («Ricette» ai farmaci e alle prestazioni prescritti con altri programmi, «Intestazione» ai pazienti); «Testo» va al campo principale della destinazione, se nessun sinonimo l'ha già preso; «Piani di cura», «Donazione di organi» e «Reti di patologia» non hanno una destinazione; una colonna con il nome del campo («Luogo di nascita») vale più della colonna del paziente ricavata dal lettore.
- **Le cartelle stampate dal programma** (D388, `docs/esportazione.md`) si rileggono così: esportate e reimportate in un altro studio con le proposte, danno le stesse voci.

## Allegati della nostra esportazione, anche a pezzi (D398)

Gli allegati attivi delle voci (farmaci in terapia, farmaci e prestazioni prescritti, D376) e i documenti delle DAT e dei consensi informati (D421) si importano dopo i dati, con la stessa importazione, nella voce dello stesso paziente (riconosciuto dal codice fiscale), con il nome, il tipo e la data di quando furono allegati; chi li allega è il medico che importa. L'allegato di una terapia va nella voce del suo farmaco, perché la terapia importata ha un altro identificativo, come nello spostamento (D397). Se il paziente non è nell'archivio, l'allegato non si importa e il risultato dice perché.

- **Esportazione entro il tetto** (16 MiB): i file sono nel file caricato e si scrivono subito dopo i dati.
- **Esportazione oltre il tetto**: la pagina la legge su questo computer e manda prima i dati, senza il contenuto dei file (le impronte delle tabelle restano quelle dell'esportazione), poi, dopo l'importazione, i file degli allegati uno per richiesta (`POST /api/importazioni/:id/allegati`), con l'avanzamento «File degli allegati, dopo i dati: N di M caricati». Un file entra solo se è nell'elenco di quell'importazione, con la stessa dimensione e la stessa impronta SHA-256, ed è un PDF, un JPEG o un PNG entro i 20 MB degli allegati; uno che non entra non ferma gli altri.
- Il servizio tiene in memoria solo l'elenco dei file attesi, senza i file, fino a un'ora dall'ultimo arrivato; un riavvio lo dimentica. Per riprendere si importa di nuovo la stessa esportazione: dati e file già scritti non si ripetono (provenienza, tabella `attachment`).
- **Registro**: una riga per allegato scritto, con il paziente e l'importazione; un file rifiutato ha una riga «fallito» senza valori.
- I documenti delle DAT e dei consensi vanno sulla voce importata, riconosciuta dalla provenienza; quelli delle voci annullate non si importano, come le voci. Il legame di un consenso con la sua procedura non si importa: le note lo contano, e resta nell'esportazione (D421).
- Le DAT di un paziente minorenne nel giorno della voce si scartano, con il motivo (legge 219/2017, art. 4, c. 1, D423): il controllo si fa quando il paziente è trovato, e il resto del file va avanti.
- Non si importano: gli allegati tolti, i referti con il loro file, le letture dei referti, i PDF del Profilo, le tracce e le segnalazioni dei documenti di un altro paziente (D397); le segnalazioni ancora aperte sono contate nelle note, perché l'allegato si importa senza.
- **Tetto dell'esportazione in JSON**: è un documento solo, e il servizio e il browser leggono testi fino a circa 512 MB (V8). Oltre, circa 380 MB di file degli allegati, l'esportazione in JSON con i file non si costruisce; quella in CSV, in ZIP, sì, ma l'importazione non la legge ancora (`docs/avanzamento.md`, «Che cosa resta aperto»).

## Destinazioni

Ogni riga passa dagli **stessi controlli dell'inserimento a mano**. Il paziente si trova dal codice fiscale, nell'archivio del titolare; senza codice fiscale, da nominativo e data di nascita (D386).

| Destinazione                                         | Menu                                                                    | Campi obbligatori                                                                                                              |
| ---------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Pazienti: anagrafica e dati amministrativi           | Pannello amministrativo del paziente                                    | Codice fiscale, cognome, nome, sesso, data di nascita                                                                          |
| Esenzioni                                            | Pannello amministrativo › Esenzioni                                     | Codice fiscale, codice dell'esenzione, valida dal                                                                              |
| Scelta del medico                                    | Pannello amministrativo › Scelta del medico                             | Codice fiscale, data della scelta                                                                                              |
| Nucleo familiare                                     | Pannello amministrativo › Nucleo familiare                              | Codice fiscale, nucleo (codice o nome nel file)                                                                                |
| Problemi e diagnosi                                  | Patologie › Problemi e diagnosi                                         | Codice fiscale, data della voce, descrizione                                                                                   |
| Allergie e reazioni avverse                          | Cartella › Allergie (anche in testata)                                  | Codice fiscale, data della voce, sostanza o agente                                                                             |
| Diario clinico                                       | Storia clinica › Diario                                                 | Codice fiscale, data della voce, tipo di contatto, testo                                                                       |
| Anamnesi                                             | Storia clinica › Anamnesi                                               | Codice fiscale, data della voce, sezione, testo                                                                                |
| Stili di vita e fattori di rischio                   | Storia clinica › Stili di vita                                          | Codice fiscale, data della voce, fattore, valore                                                                               |
| Esame obiettivo e valutazioni                        | Storia clinica › Esame obiettivo                                        | Codice fiscale, data della voce, testo                                                                                         |
| Capacità motoria                                     | Storia clinica › Capacità motoria                                       | Codice fiscale, data della voce, capacità motoria                                                                              |
| Parametri e misure                                   | Cartella › Parametri                                                    | Codice fiscale, data della voce (e almeno un parametro)                                                                        |
| Vaccinazioni                                         | Storia clinica › Vaccinazioni                                           | Codice fiscale, data di somministrazione, vaccino                                                                              |
| Esami di laboratorio                                 | Cartella › Esami                                                        | Codice fiscale, data, analita, valore                                                                                          |
| Farmaci in terapia                                   | Farmaci › Terapie (in corso, concluse o sospese)                        | Codice fiscale, farmaco, tipo di terapia, inizio, confezioni per ricetta                                                       |
| Piani terapeutici (D386)                             | Terapia del paziente · Piani terapeutici                                | Codice fiscale, farmaco, rilasciato il, scade il                                                                               |
| Farmaci e prestazioni prescritti con altri programmi | Farmaci prescritti · Visite ed esami prescritti (storico, sola lettura) | Codice fiscale, data della ricetta, farmaco o prestazione                                                                      |
| Protesi, impianti e ausili (D322)                    | Voci cliniche › Protesi e impianti                                      | Codice fiscale, data della voce, codice CND del dispositivo                                                                    |
| Interventi e procedure (D322)                        | Voci cliniche › Interventi e procedure                                  | Codice fiscale, inizio, descrizione                                                                                            |
| Visite e ricoveri (D322)                             | Voci cliniche › Visite e ricoveri                                       | Codice fiscale, inizio, tipo di visita o di ricovero (codice dell'elenco ufficiale)                                            |
| Screening oncologici (D420)                          | Voci cliniche › Screening oncologici                                    | Codice fiscale, data del test, screening, test                                                                                 |
| Lavoro ed esposizioni (D420)                         | Voci cliniche › Lavoro ed esposizioni                                   | Codice fiscale, registrato il, datore di lavoro, tipo di assicurato                                                            |
| Disposizioni anticipate di trattamento (DAT) (D421)  | Voci cliniche › Disposizioni anticipate di trattamento (DAT)            | Codice fiscale, data delle DAT o della revoca, atto, forma                                                                     |
| Consenso informato (D421)                            | Voci cliniche › Consenso informato                                      | Codice fiscale, data del consenso, accertamento o trattamento, esito, come è documentato                                       |
| Terapia anticoagulante orale (TAO) (D422)            | Terapia anticoagulante (TAO)                                            | Codice fiscale, data del controllo, farmaco, INR, da dove viene l'INR, dosi in, dosi, prossimo controllo                       |
| Glicemie del paziente (D424)                         | Glicemie del paziente                                                   | Codice fiscale, data, da dove vengono, valori (in una cella, separati da «;»: «01/12/2026 07:30 prima di colazione 112 mg/dL») |
| Prestazioni aggiuntive (PPIP) (D364)                 | Prestazioni aggiuntive · Distinta del mese                              | Codice fiscale, data, codice della voce, luogo                                                                                 |

- **Paziente già in cartella:** si completano solo i campi vuoti; le differenze sono avvisi con il nome del campo, senza valori; lo stato non cambia.
- **Paziente di un altro archivio dello studio:** la riga si scarta con un messaggio senza dati, e nel registro di quel paziente resta un accesso negato.
- **Vaccinazione antinfluenzale** (D354): la stagione («2026-2027») e la categoria, con il codice del catalogo, si leggono se il file le ha e si controllano come nella voce. Una stagione che non è nel catalogo, o una categoria che non è fra quelle della stagione, scarta la riga con il motivo, senza fermare le altre.
- **Voce senza data:** non entra. Non prende la data dell'importazione, perché la condivisione nell'AFT usa la data clinica (D161).
- **Terapia già in corso:** una terapia in corso o sospesa con lo stesso farmaco (stesso AIC, o senza AIC lo stesso nome) c'è già in cartella: la riga si scarta e si aggiorna quella dalla cartella. Le terapie concluse sono storia ed entrano.
- **Farmaco senza codice AIC** (D379, punto 6; D387): una terapia in corso o sospesa con il farmaco scritto senza AIC, come lo stampano altri programmi, entra con il nome scritto com'è e un avviso nel rapporto. Nella cartella ha l'etichetta «Senza AIC»; nella scheda della terapia il medico vede il farmaco proposto dalla lista dell'AIFA in vigore, per nome e confezione, e i farmaci vicini, e lo conferma con un clic: la scheda prende AIC, nome e confezione, principio attivo, ATC, classe, gruppo di equivalenza, DPC e nota dalla banca dati; come si prende e come va in ricetta restano, e il nome scritto resta nello storico delle modifiche. Il confronto è solo sul testo: le parole del nome prima del primo numero o dell'asterisco, e i numeri della confezione (dosaggio, quantità, volume). C'è una proposta solo se un farmaco ha quel nome e tutti i numeri scritti, senza un altro alla pari; altrimenti si mostrano i vicini, o nessuno. Senza conferma il farmaco resta scritto com'è e, per prescriverlo, si sceglie dal catalogo. Le proposte le legge e le conferma solo il medico.
- **Ricette fatte con altri programmi:** finiscono in uno storico a sola lettura. Non si firmano, non si inviano e non si annullano verso il SAR.
- **Scelta del medico** (D174): è sempre del titolare che importa, perché il programma conosce solo i medici dello studio. Una scelta che vale in un periodo già coperto da un'altra scelta in cartella si scarta, con il motivo e senza date; la cessazione vuole il motivo, come nel pannello.
- **Nucleo familiare** (D174): le righe con lo stesso valore nella colonna del nucleo vanno nello stesso nucleo, anche in importazioni diverse (maiuscole e minuscole non contano). L'etichetta è quella del file, se c'è, altrimenti il valore stesso; si cambia poi dal pannello. Un paziente che è già in un altro nucleo resta nel suo e la riga si scarta.
- **Prestazioni aggiuntive** (D364): passano dagli stessi controlli della registrazione a mano (voce del catalogo in vigore quel giorno, autorizzazione per le voci che la chiedono, non nel futuro, non dopo il decesso) e vanno nell'archivio in cui si importa, se il paziente era lì quel giorno (D240). Voce e compenso vengono dal catalogo, non dal file. La colonna facoltativa «Già inviata all'ASL» dice se l'altro programma le aveva già rendicontate; se il file non lo dice, sono rendicontate quando la distinta del loro mese scadeva (il 15 del mese dopo) prima del giorno dell'importazione. Quelle rendicontate restano in cartella come storia: non entrano nelle distinte e non si annullano. Le altre entrano nella distinta del loro mese, con un avviso nel rapporto e la nota «Importata da un altro programma»; se il file dice che non è partita ma la distinta del mese è già scaduta, l'avviso lo dice. Una prestazione con lo stesso paziente, giorno e voce già in cartella risulta «già presente». La nostra esportazione le riporta: quelle partite, in partenza o rendicontate altrove arrivano come già inviate.
- **Non ancora destinazioni** (scritte nel rapporto se servono): consensi, deleghe, genitori, tutori e familiari (D316), referti con allegati, presidi.
- **Allegati delle voci** (D376, D389): gli allegati di terapie, farmaci, visite ed esami della nostra esportazione non si importano, perché un file da importare arriva al più a 16 MiB e un solo allegato a 20 MB. Il rapporto dice quanti sono: restano nell'esportazione e si allegano alla voce con «Aggiungi un file». Con un'esportazione «Senza i file» (D380) il rapporto dice anche che i file non ci sono, e quanti sono nell'elenco.

## Doppioni, provenienza, annullamento

- Ogni riga scritta ha la sua **provenienza** (`import_origin`): la chiave d'origine è un'impronta SHA-256 del codice fiscale e dei campi naturali, o dell'identificativo d'origine, mai dati in chiaro. Alla seconda importazione dello stesso file le righe risultano «già presenti».
- Un'importazione si **annulla** con un motivo: le voci cliniche, le ricette passate e le prestazioni aggiuntive si annullano come quelle scritte a mano, nulla si cancella. Non si annulla se una voce è stata modificata dopo, se una prestazione aggiuntiva è partita con una distinta o è in partenza (la correzione si chiede all'ASL, D364), o se l'importazione ha scritto pazienti, esenzioni, scelte del medico, nuclei familiari o terapie (manca ancora il loro stato «annullato»), o allegati delle voci (D398: un allegato si toglie a mano, con il motivo).

## Sicurezza

- **Tetti** come costanti nominate (`apps/api/src/import/limits.ts`): 16 MiB per file, 100.000 righe e 200 colonne per foglio, 1.000.000 di celle, 50.000 caratteri per cella, 50 fogli, 2.000 voci ZIP, 256 MiB decompressi, 20 secondi di lettura. Sono scelte d'ingegneria, da rivedere con file veri.
- **Profilo in CDA2** (D322): lettore XML del programma, senza DOCTYPE (quindi senza entità definite dal file), solo UTF-8, al più 100 livelli, 300.000 nodi e 8 MiB per documento; messaggi e note senza valori del file e, per un archivio, senza i nomi dei file.
- **Il file non si conserva.** Le tabelle lette restano in memoria per un'ora (al più 3 file per utente e 64 MiB in tutto il servizio), poi si dimenticano. Nel database ci sono solo nome, impronta e dimensione del file.
- **Registro:** prova, importazione e letture, con l'id e i conteggi, mai contenuti; una riga per ogni paziente toccato.
- **Regola 1:** in prova si importano solo pazienti inventati, con la X in dodicesima posizione del codice fiscale (D12, D170).

## Come provarlo

`apps/api/test/importazione.test.ts`, `importazione-lettori.test.ts`, `importazione-esportazione.test.ts`, `importazione-pannello.test.ts`, `importazione-pss.test.ts` e `importazione-pss-servizio.test.ts` (D322), `importazione-ppip.test.ts` (D364), `importazione-cartelle-stampate.test.ts` (D386: la stessa cartella inventata in sei formati, il testo riconosciuto, lo ZIP, i messaggi, il paziente dal nome, i piani terapeutici e le estrazioni), `packages/domain/test/import-destinations.test.ts`, `apps/web/test/importazione-cartella-stampata.test.tsx` (D386: referto o cartella, testo riconosciuto); le prove nel browser «importazione a passi» e «importazione del Profilo Sanitario Sintetico in CDA2», anche nella dimostrazione; in Strumenti › Importazione, come titolare, con un CSV di pazienti inventati o con il Profilo di un paziente inventato.

## Domande della fermata dopo la tappa 15, con le risposte

Fatte alla fermata del 19/11/2026 (D181). Dove la risposta non dice altro, resta la scelta di allora.

1. **Chi importa.** Solo il titolare, sul suo archivio: così.
2. **Programma d'origine e licenza.** Nessun profilo per altri programmi nel repository. La Dr.ssa Rocca costruisce il suo profilo sul suo file, nello studio, e l'avvocato dà il parere sull'art. 7 della licenza prima del primo uso.
3. **Voci importate e condivisione.** Risposta (D181): entrano subito nel Profilo sanitario sintetico e nel riepilogo dell'AFT, con il segno della provenienza.
4. **Ricette passate e regole (R6, R11).** Risposta (D181): contano, e il messaggio dice che c'è una ricetta fatta con un altro programma. Fatto (D183).
5. **Campi facoltativi non validi.** Resta la scelta di allora: si scarta la riga intera.
6. **Pazienti senza codice fiscale** (STP, ENI): non si importano.

## Che cosa non è stato provato

- File veri di altri programmi (per regola, solo file inventati). Per il Profilo in CDA2: solo quelli del programma e i tre d'esempio del Ministero, letti in locale fuori dal repository con un codice fiscale inventato (D322).
- Cartelle stampate (D386): il riconoscimento vero di una cartella scansionata (provato con un riconoscimento perfetto simulato); DOCX e ODT fatti da altri programmi (solo quelli costruiti dalle prove); PDF con il testo su più colonne. La cartella vera di D379 è stata letta solo in memoria, in HTML, in PDF e con il riconoscimento simulato: gli stessi 12 fogli.
- Archivi grandi: la scrittura è riga per riga, in una richiesta sola, senza lavoro in background. Un'esportazione con centinaia di MB di allegati (D398): provata con esportazioni piccole e con il tetto della prova abbassato; nel browser vero, con un file grande, no.
- Più istanze del servizio: il file sta nella memoria dell'istanza che l'ha ricevuto.
- La specifica ECMA-376: date e formati degli XLSX presi da openpyxl.
- Prestazioni aggiuntive (D364): come i programmi veri dicono, nel file, che una prestazione è già partita; la regola per difetto sulla scadenza del mese è da vedere con la Dr.ssa Rocca («Che cosa resta aperto», B11).
