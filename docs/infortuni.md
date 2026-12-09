# Certificati di infortunio e di malattia professionale all'INAIL

Il medico che presta la prima assistenza scrive il certificato medico di infortunio sul lavoro e lo manda all'INAIL entro le 24 del giorno dopo la visita. Il programma lo propone dalla cartella, lo controlla come le specifiche e le tabelle dell'INAIL, e lo manda all'INAIL in due modi: dal programma, con il servizio dell'INAIL per i programmi dei medici (oggi con un simulatore), o nel file XML per l'«Invio tramite file» sul sito dell'INAIL; tiene il protocollo che l'INAIL dà. Decisioni D318 e D319; fonti lette e verificate il 2/12/2026.

Il certificato di malattia professionale ha una sezione sua, più sotto (D320): l'INAIL lo riceve solo dal suo servizio online, e il programma prepara la scheda con cui compilarlo, tiene il numero che l'INAIL dà e ricorda la denuncia all'ASL e all'Ispettorato del lavoro.

Il Mod. 500 – Medico per l'assicurazione infortuni in ambito domestico è fra i «Modelli» (D321): sezione in fondo.

## Fonti

Tutte in `docs/provenienze.md`, sezione «Certificati medici dell'INAIL», con byte e impronte.

- **Art. 53 del DPR 1124/1965**, nel testo vigente dal 24/09/2015 (d.lgs. 151/2015, art. 21): invio per via telematica, contestuale alla compilazione.
- **Manuale utente «Certificati medici di infortunio» V1.05** (13/05/2026): termine (§ 2.3), invio tramite file (§ 6), certificati inviati e PDF (§ 7), forma del protocollo.
- **Specifiche dello schema XML 2.1** (in vigore dal 13/05/2026) e **schema `CertificatiInfortunioOffLineV2_1`**, copiato senza modifiche in `packages/integrations/inail-ufficiale/`: campi, lunghezze, formati, controlli, identificativo del certificato.
- **Tabelle di decodifica**: comuni con codice ISTAT, ASL, sedi INAIL e CAP (V4.0, in esercizio dal 22/05/2026); nazioni e cittadinanze (V1.0 dell'11/06/2021).
- **Circolari INAIL** n. 10 del 21/03/2016 (che cosa riceve il lavoratore, che cosa dà al datore di lavoro), n. 25 del 14/06/2022, n. 17 del 29/04/2026 (modello unico) e n. 23 dell'11/05/2026 (servizio nuovo dal 13/05/2026).
- **Invio dal programma** (D319), dal catalogo delle API dell'INAIL, servizio «CMI-CertificatoMedicoInfortunioGest» (collaudo): specifiche `IRest_Gest_v1.1` (13/05/2026), allegato tecnico 6.9 della convenzione MEF–INAIL (accesso del medico tramite il Sistema TS e il gestionale), codifica degli errori v1.5 e descrittore OpenAPI 1.0, questi due copiati senza modifiche in `packages/integrations/inail-ufficiale/`.

## Il certificato

Il modulo segue le sezioni del modulo dell'INAIL:

| Sezione              | Che cosa                                                                                                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dati del certificato | Tipo (primo, continuativo, definitivo), data della visita e del rilascio, comune della visita, malattia infettiva; l'identificativo lo dà il programma.                                                     |
| Evento               | Come dichiarato dal lavoratore: data (con la malattia infettiva, data di manifestazione) e ora, luogo, comune (in Italia o all'estero), indirizzo, abbandono del lavoro, cause e circostanze, accertamenti. |
| Dati sanitari        | Esame obiettivo, diagnosi, prognosi (periodo, assenza di prognosi, prognosi riservata, nessuna), prescrizioni, osservazioni, esiti precedenti, invalidità riconosciute, ricovero, decesso.                  |
| Lavoratore           | Codice fiscale, nome, sesso, nascita (comune valido alla data di nascita, o nazione), cittadinanza, recapiti (almeno uno), residenza, domicilio, domicilio per le cure.                                     |
| Rapporto di lavoro   | Facoltativo: datore di lavoro, sede, mansione.                                                                                                                                                              |

La bozza si propone dalla cartella: lavoratore dall'anagrafica, comune di nascita dal codice catastale (anche dal codice fiscale), comuni della residenza e dello studio con l'ASL quando il comune ne ha una sola, telefono con il prefisso 39 se il numero è italiano. Il datore di lavoro, la sede e la mansione vengono dall'attività in corso, o dalla più recente, delle voci «Lavoro ed esposizioni» della cartella, con l'ASL della sede quando il comune ne ha una sola (D420); senza voci, la mansione dalla professione. Il medico completa e corregge; le correzioni restano nel certificato.

Comuni e nazioni si cercano per nome nelle tabelle dell'INAIL e si scelgono: il certificato porta il codice ISTAT del comune valido alla data che conta (per il luogo di nascita la data di nascita) e il codice della nazione. CAP e ASL si scelgono fra quelli del comune. Senza le tabelle i codici si scrivono a mano, e la pagina lo dice.

## Controlli

Prima del file il programma ripete i controlli delle specifiche 2.1, con le parole dei campi:

- obbligatorietà, lunghezze e formati dello schema; i caratteri che un file XML non ammette;
- le regole fra i campi: la prognosi secondo i casi, la data del decesso con l'autopsia e il riscontro diagnostico, la malattia infettiva e l'abbandono del lavoro, almeno un recapito, il domicilio in Italia con la residenza all'estero;
- con le tabelle dell'INAIL: comune della visita nel foglio delle ASL, comune di nascita valido alla data di nascita con il suo codice nel codice fiscale (all'estero la nazione), ASL e CAP del comune scelto, nazioni e cittadinanza.

Sono controlli di forma: nessuna valutazione clinica (regola 3). Restano dell'INAIL quelli che chiedono i suoi archivi, come l'identificativo già usato.

## Ciclo

| Stato                | Come si arriva                                                                   | Che cosa si fa                                                                                   |
| -------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Bozza                | «Nuovo certificato di infortunio», o «Continuativo» e «Definitivo» da un inviato | Modifica, controlli, «Invia all'INAIL», «Prepara il file per l'INAIL», scarto con il motivo      |
| Nel file per l'INAIL | Il file con il certificato è pronto                                              | Scaricare il file, caricarlo sul sito dell'INAIL, segnare il protocollo; riaprire per correggere |
| In invio             | «Invia all'INAIL» (D319)                                                         | Si aspetta la risposta; dopo 15 minuti senza, il protocollo o «Non è arrivato all'INAIL»         |
| Errore               | L'invio dal programma non è riuscito                                             | Rifiutato: si corregge; rete, tempo o sessione: si rimanda; oppure il file                       |
| Inviato              | Il protocollo dato dal sito, con il giorno dell'invio                            | Copia per il lavoratore, dati per il datore di lavoro, continuativo, definitivo                  |
| Scartato             | Mai arrivato all'INAIL                                                           | Nulla: i dati restano, con il motivo                                                             |

Il file porta fino a 20 certificati dello stesso medico e dello stesso archivio. Resta com'è stato scritto, con l'impronta, e si scarica di nuovo identico. Un certificato riaperto torna bozza: il file di prima non va caricato.

L'identificativo è il progressivo del medico, che non si azzera e che l'INAIL non accetta due volte. Chi ha già mandato certificati con un altro programma sceglie il primo numero in «Certificati di infortunio da inviare».

## Invio dal programma (D319)

Il medico apre una sessione con l'INAIL e manda i certificati dalla cartella, senza passare dal sito.

1. **Codice**: «Chiedi il codice per l'INAIL». Con utente, password e PIN del Sistema TS del medico (quelli di «Credenziali dei servizi») il Sistema TS manda per email un codice che vale dieci minuti. È un codice diverso da quello delle ricette.
2. **Sessione**: con il codice, il programma chiede al Sistema TS il Token TS, con i profili del medico (regione, ASL, struttura, posizione convenzionata o no), e all'INAIL il voucher, che vale un'ora. Il medico sceglie il profilo con cui mandare i certificati; con un profilo solo, si sceglie da sé.
3. **Invio**: «Invia all'INAIL» sul certificato. Prima i controlli di sempre; poi il certificato è «in invio» e torna inviato, con il protocollo, la sede competente e l'identificativo dell'INAIL, o con l'errore.
4. **Fine**: «Chiudi la sessione con l'INAIL» revoca il voucher; a un'ora la sessione scade da sé.

| Esito                              | Che cosa vuol dire                                                       | Che cosa si fa                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Accettato                          | Il certificato è all'INAIL                                               | Le copie; gli avvisi dell'INAIL, se ci sono, restano sul certificato                                    |
| Rifiutato                          | L'INAIL ha trovato errori: il programma li dice in chiaro, con il codice | Si corregge e si rimanda                                                                                |
| Rete assente                       | Il certificato non è arrivato                                            | Si rimanda così com'è                                                                                   |
| Nessuna risposta in tempo          | Il certificato può essere arrivato                                       | Se il sito dell'INAIL lo mostra, si segna il protocollo; se no, si rimanda                              |
| Certificato duplicato              | L'INAIL ce l'ha già: un invio di prima era arrivato                      | Si segna il protocollo che il sito dell'INAIL mostra                                                    |
| Sessione chiusa                    | Il voucher è scaduto o l'INAIL ha chiuso la sessione                     | Si riapre la sessione e si rimanda                                                                      |
| Senza risposta da più di 15 minuti | Non si sa se è arrivato                                                  | Se il sito dell'INAIL lo mostra, si segna il protocollo; se no, «Non è arrivato all'INAIL» e si rimanda |

Voucher e Token TS restano solo nella memoria del servizio: non vanno nel database, nel registro o alla pagina. Se il servizio riparte, la sessione si riapre. Ogni invio resta fra gli invii del certificato, con il messaggio e l'esito, senza credenziali.

Il file per l'«Invio tramite file» resta: senza sessione, o se il servizio non risponde. Un certificato nel file si riapre per mandarlo dal programma.

Il tracciamento di ogni invio (chi invia, da dove, con quale profilo) scade cinque minuti dopo l'emissione: le fonti non lo fissano, e serve a un solo invio. Il campo «loa» (livello di autenticazione), che c'è solo nella tabella dell'allegato tecnico, non si manda finché l'INAIL non dice il valore per chi entra con il Sistema TS. Si verificano al collaudo (E9).

Per il servizio vero servono l'adesione di SCRIPT al servizio, con il client_id del programma, la chiave dell'API, il client id per il Sistema TS e la chiave con cui firmare il tracciamento: sono segreti, fuori dal repository. Fino ad allora c'è il simulatore, come per gli altri servizi (regola 7).

## Copie per il lavoratore

Dalla circolare INAIL n. 10 del 2016: il medico dà al lavoratore il certificato con il numero identificativo, la data di rilascio e i giorni di prognosi; il lavoratore dà al datore di lavoro questi tre dati.

- **Copia per il lavoratore** (PDF): i tre dati in testa, poi tutto il certificato in righe, con i nomi dei comuni e delle nazioni; luogo e data, firma del medico.
- **Dati per il datore di lavoro** (PDF): il lavoratore e i tre dati. Niente diagnosi, esame obiettivo o cause dell'evento.

Si stampano dal file in poi. Prima il certificato può ancora cambiare.

## Dove si vede

- **Cartella › Infortunio sul lavoro**: i certificati del paziente con lo stato e il termine, il modulo, le azioni. Solo medici.
- **Archivio › Certificati di infortunio** (`/archivio/infortuni`): i certificati del medico ancora da mandare, con la scelta per il file, i file preparati e il numero dei certificati.
- **Oggi**: la coda «Certificati di infortunio da inviare all'INAIL», con l'avviso quando il termine è all'ultimo giorno o passato, e i pazienti; anche quelli rimasti «in invio».

## Chi fa che cosa

Il certificato contiene la diagnosi: lo scrivono e lo leggono solo i medici, con il registro degli accessi per ogni azione. Il certificato è del medico che lo scrive: gli altri medici dell'archivio lo leggono e ne stampano le copie, ma non lo cambiano; il tentativo va nel registro come negato. Il file lo scarica solo il medico che lo ha preparato. La sessione con l'INAIL è di ogni medico, e un medico manda solo i suoi certificati; il registro ha la sessione (codice, apertura, chiusura) e ogni invio con l'esito. La segreteria non vede i certificati di infortunio.

## Malattia professionale (D320)

### Fonti

In `docs/provenienze.md`, sezione «Certificati medici dell'INAIL», con byte e impronte:

- **Art. 53 del DPR 1124/1965** e **art. 21 del d.lgs. 151/2015**: certificato solo telematico, contestuale alla compilazione; per le malattie dell'elenco dell'art. 139 vale come denuncia ai fini del Registro nazionale (comma 3).
- **Manuale «Certificati di malattia professionale online» V1.1** (08/11/2016, l'ultimo pubblicato): pagine del servizio (§ 4.1–4.5), regole fra i campi (§ 4.3.1), numero del certificato, nessuna modifica dopo l'invio (§ 4.5.3), denuncia da scaricare (§ 4.6).
- **Mod. 5 SS bis** (aggiornato al 10/10/2014) con le istruzioni: i campi del certificato, il medico «di famiglia» (nota 4), il sotto-settore per esteso (nota 3).
- **Circolari INAIL** n. 10 del 21/03/2016 (§ 6: resta l'obbligo della denuncia all'ASL e all'Ispettorato) e n. 25 del 14/06/2022 (termine).
- **DM 15 novembre 2023** (Gazzetta n. 10 del 13/01/2024): l'elenco delle malattie dell'art. 139, l'ultimo aggiornamento.
- **Descrittore OpenAPI 1.0 di «CMP-CertificatiMediciMalattiaProfessionaleGest»**, il servizio per i programmi: c'è solo il tracciato, senza specifiche, tabelle e codifica degli errori, chieste all'INAIL.

### Come arriva all'INAIL

Per la malattia professionale l'INAIL non ha l'invio tramite file. Il medico entra nel servizio online dell'INAIL con le sue credenziali e lo compila; il programma gli dà la **scheda per il servizio online** (PDF), con i dati scritti in cartella nell'ordine delle pagine del servizio, i nomi dei comuni e delle nazioni dalle tabelle dell'INAIL e, in testa, che cosa manca ancora. Finito l'invio, il medico segna nella cartella il numero che il servizio gli ha dato. L'invio dal programma, come per l'infortunio, viene quando l'INAIL manda le specifiche di CMP Gest; il programma non chiama il servizio (regola 7).

### Il certificato

| Sezione                | Che cosa                                                                                                                                                                                                                                                                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dati del certificato   | Tipo (primo, continuativo, definitivo, riammissione in temporanea), data del rilascio (la prima assistenza), comune del rilascio.                                                                                                                                                                                                      |
| Lavoratore             | Come per l'infortunio: stessi campi, stessa proposta dalla cartella, stessi controlli con le tabelle dell'INAIL.                                                                                                                                                                                                                       |
| Anamnesi lavorativa    | Attività in corso; assicurato dipendente, autonomo o altro; ultimo datore di lavoro con periodo, sede, settore, sotto-settore e mansione; luogo di lavoro abituale; datore dell'attività che ha causato la malattia, se diverso; attività presso un'altra azienda; rischio con la sua lista; fino a sei attività precedenti, per mesi. |
| Malattia professionale | Da una a dieci malattie dello stesso rischio: dall'elenco dell'art. 139 (lista, codice identificativo, ICD-10) o fuori dall'elenco, con la data della prima diagnosi.                                                                                                                                                                  |
| Prognosi               | Morte causata dalla malattia e autopsia; altrimenti con prognosi (inabilità dal… fino a tutto il…), riservata o senza; data dell'eventuale abbandono del lavoro.                                                                                                                                                                       |
| Anamnesi ed esame      | Anamnesi patologica remota e prossima, postumi di altre lesioni o malattie, invalidità riconosciute, esame obiettivo, accertamenti, terapia, invalidità permanente presunta, ricovero, osservazioni.                                                                                                                                   |

La bozza propone l'anamnesi lavorativa dalle voci «Lavoro ed esposizioni» della cartella (D420): l'attività in corso, o la più recente, è l'ultimo datore di lavoro, con il tipo di assicurato; le altre, dalla più recente e fino a sei, sono le attività precedenti, per mesi, con il nome del comune, il settore e le esposizioni come rischio. Il rischio per la patologia resta vuoto: è l'agente della malattia, che arriva dall'elenco con la malattia o che scrive il medico, e quale esposizione l'abbia causata lo giudica il medico. Senza voci, la mansione dalla professione. Il medico è sempre «Medico di famiglia» (nota 4 del modulo). Il sotto-settore si scrive per esteso, come chiede la nota 3: le 62 voci della nota non diventano un elenco del programma.

### Controlli

Dalle regole del manuale (§ 4.3.1) e del modulo: con la morte la prognosi non si indica e l'autopsia sì; con la prognosi o la prognosi riservata la data di abbandono del lavoro è obbligatoria; con la prognosi le date dell'inabilità, in ordine. Poi le forme: codice dell'elenco «lista.gruppo.agente.» coerente con la lista, ICD-10, date non future, mesi delle attività precedenti. Con l'elenco in uso, un codice che non c'è è un problema; senza l'elenco, la pagina dice che i codici non si controllano.

Il manuale dice che i campi sono obbligatori «dove non esplicitamente indicato»: il programma chiede quelli che il modulo e il manuale nominano. Le lunghezze il servizio non le pubblica: un limite di 2000 caratteri ferma solo i testi incollati per errore. Sono controlli di forma (regola 3). Il numero dell'INAIL si registra anche con un controllo aperto, perché decide il servizio dell'INAIL; la scheda dice che cosa mancava.

### L'elenco dell'art. 139

L'elenco del DM 15/11/2023 è una banca dati del programma (`docs/banche-dati.md`, «Elenco delle malattie professionali (art. 139)»). Nel modulo si cerca per parole, per codice identificativo («I.2.04», anche solo «III.6.10») o per codice ICD-10 («M75.1»: trova anche le righe con un intervallo che lo contiene); «Aggiungi al certificato» porta lista, codice, malattia e ICD-10 nella malattia, e l'agente nel rischio se il rischio è vuoto. Una malattia si può anche scrivere a mano («Aggiungi una malattia scritta a mano»): se è dell'elenco si spunta «Nell'elenco dell'art. 139» e si scrivono lista e codice, che il servizio controlla con l'elenco in uso. Finché la trascrizione non è controllata da una persona (A8), in produzione la ricerca non c'è: è l'unica strada, e il codice non si controlla. Nella dimostrazione c'è la copia «da controllare».

Il manuale del 2016 e il modulo citano l'elenco del DM 11/12/2009: il programma usa quello in vigore. Quale elenco usino oggi le tabelle dell'INAIL lo diranno quelle di CMP Gest.

### La denuncia dell'art. 139

Con l'invio telematico il certificato vale come denuncia ai fini del Registro nazionale, per le malattie dell'elenco; resta l'obbligo del medico di mandare la denuncia all'ASL e all'Ispettorato del lavoro (circolare n. 10 del 2016, § 6), che il servizio online dà da scaricare dopo l'invio (modello 92 bis). Il programma la tiene come passo a sé: con una malattia dell'elenco, dopo il numero dell'INAIL, il medico registra il giorno dell'invio e a chi; finché manca, è in Oggi. La scheda lo ricorda in fondo.

### Ciclo

| Stato    | Come si arriva                                                                                         | Che cosa si fa                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Bozza    | «Nuovo certificato di malattia professionale», o continuativo, definitivo e riammissione da un inviato | Modifica, controlli, scheda, «Segna il numero», scarto con il motivo                 |
| Inviato  | Il numero dato dal servizio online, con il giorno dell'invio                                           | Scheda, denuncia dell'art. 139, continuativo, definitivo, riammissione in temporanea |
| Scartato | Mai arrivato all'INAIL                                                                                 | Nulla: i dati restano, con il motivo                                                 |

Dopo il numero il certificato non si modifica più, come sul servizio (§ 4.5.3). Il continuativo, il definitivo e la riammissione ripartono dai dati di prima, con la prognosi nuova, e restano legati al primo. Il termine è quello dell'infortunio: le 24 del giorno dopo la prima assistenza (circolari n. 10/2016 e n. 25/2022).

### Dove si vede e chi

- **Cartella › Malattia professionale**: i certificati del paziente con lo stato e il termine, il modulo, la scheda, il numero, la denuncia. Solo medici (`certificate.sign_send`), con il registro degli accessi per ogni azione. Il certificato è del medico che lo scrive: gli altri medici dell'archivio lo leggono e ne stampano la scheda, non lo cambiano; il tentativo va nel registro come negato.
- **Oggi**: «Certificati di malattia professionale da inviare», con l'avviso quando il termine è all'ultimo giorno o passato, e «Denunce dell'art. 139 da registrare». Solo al medico, solo i suoi.

## Mod. 500 – Medico, infortuni in ambito domestico (D321)

Il certificato del medico da allegare alla domanda dell'assicurato all'assicurazione contro gli infortuni in ambito domestico (legge 493/1999): prestazione una tantum, rendita diretta o assegno per l'assistenza personale continuativa. Non va all'INAIL dal programma: lo consegna l'assicurato con la sua domanda.

### Fonti

In `docs/provenienze.md`, «Mod. 500 – Medico dell'INAIL», con byte e impronte:

- **Mod. 500 – Medico**, «Modulo aggiornato all'11/02/2021», dalla pagina della modulistica dell'INAIL «Domanda di erogazione della rendita per infortuni in ambito domestico» (aggiornamento: 11 febbraio 2021), verificato il 2/12/2026: è il PDF nel repository (`apps/api/modelli/moduli/`).
- **Circolare INAIL n. 6 dell'11/02/2021**: prestazioni e soglie (pagine 9 e 10), accertamento dei medici dell'INAIL (pagina 12), domanda entro 90 giorni dal certificato che attesta la stabilizzazione dei postumi e modulistica da usare (pagina 13). Il suo allegato 4 è lo stesso modulo, senza campi da compilare e più vecchio: si usa quello della pagina della modulistica.

### Come si fa

Cartella › Altri certificati › Modello «Mod. 500 – Medico». Il medico sceglie la prestazione e scrive le date (infortunio, prima visita, guarigione clinica), la struttura della prima visita, l'esame obiettivo con la diagnosi, i postumi e la loro valutazione, gli esiti pregressi e le invalidità riconosciute (con i «quali», che si vedono solo con «SI»), e per l'assegno la menomazione dell'allegato 3 del DPR 1124/1965. I dati anagrafici e la residenza vengono dalla cartella; la provincia di nascita dalla banca dati dei comuni; il riquadro del timbro dal testo del timbro dell'impaginazione. Il luogo non serve: il modulo ha solo la data.

Il programma stampa sul PDF dell'INAIL, compilato nei suoi campi, con le caselle segnate come le segna il modulo; i testi lunghi vanno a capo nelle righe del modulo. Prima del rilascio dice che cosa manca o non va: i dati della cartella, i campi obbligatori, le date (la prima visita non prima dell'infortunio, la guarigione non prima della prima visita, nessuna dopo il rilascio), i testi che non entrano nelle righe del modulo. Sono controlli di forma: quale prestazione spetta lo decide l'INAIL con i suoi medici.

Il certificato rilasciato resta nella cartella con il modulo compilato com'era; si ristampa uguale e si annulla con un motivo, come gli altri certificati dai modelli. La firma è a mano; cellulare e PEC, che la cartella non ha, si scrivono a mano se servono.

## Prove

- Dominio: controlli dello schema e delle tabelle, termine, stati (`packages/domain/test/certificato-infortunio*.test.ts`).
- File: XML controllato con lo schema ufficiale (`packages/integrations/test/inail-*.test.ts`).
- Tabelle: lettore e importazione dal sito d'esempio (`packages/reference/test/inail-tabelle.test.ts`, `apps/api/test/banche-dati.test.ts`).
- Servizio: bozza dalla cartella, controlli, file, protocollo, copie, permessi, registro, Oggi (`apps/api/test/certificato-infortunio.test.ts`).
- Invio dal programma: messaggio confrontato con il descrittore ufficiale, codifica degli errori confrontata con il file dell'INAIL, simulatore della catena (`packages/integrations/test/inail-cmi-*.test.ts`, `apps/api/test/inail-codifica-errori.test.ts`); servizio con sessione, esiti, invio rimasto senza risposta, permessi e registro (`apps/api/test/certificato-infortunio-invio.test.ts`).
- Browser: dal menu della cartella al protocollo, e la sessione con l'INAIL fino all'invio dal programma, con accessibilità e misure dei bersagli (`apps/api/test/e2e/interfaccia.test.ts`); nella dimostrazione fino al file, alla copia nel visore e all'invio dal programma.
- Mod. 500 (D321): il motore dei modelli con il modulo ufficiale, le condizioni e le date (`packages/domain/test/certificate-templates.test.ts`); il PDF con tutti i campi e le caselle del modello, il rilascio, le caselle disegnate con l'aspetto del modulo, i testi che non entrano, l'annullamento e la protezione del database (`apps/api/test/mod-500-medico.test.ts`); nel browser e nella dimostrazione, dalla scelta del modello al PDF.
- Malattia professionale (D320): elenco dell'art. 139 trascritto, lettore e ricerca (`packages/reference/test/malattie-professionali.test.ts`, `apps/api/test/elenco-malattie-professionali.test.ts`); controlli, termine e stati (`packages/domain/test/certificato-malattia-professionale.test.ts`); servizio con proposta, permessi, scheda, numero, denuncia, continuativo, scarto, registro e Oggi (`apps/api/test/certificato-malattia-professionale.test.ts`); nel browser dal menu della cartella alla denuncia, con l'elenco, la scheda e Oggi.

I pazienti di prova nascono in comuni immaginari (codici con la X): le banche dati d'esempio aggiungono questi comuni alle tabelle dell'INAIL, in una serie a sé che uno studio vero non ha.

## Da completare, non provato

- **Mod. 500, non provato**: la domanda vera all'INAIL con il modulo stampato e la stampa su una stampante dello studio (collaudo).
- **Malattia professionale, non fatto**: l'invio dal programma con CMP Gest (servono specifiche, tabelle e codifica degli errori, chieste all'INAIL); gli allegati PDF del servizio (fino a 1 MB); il modulo per il consenso del lavoratore e le copie in PDF, che dà il servizio dopo l'invio; i certificati di malattia professionale nell'importazione da altri programmi.
- **Non provato**: il servizio online vero della malattia professionale, compilato con la scheda (serve il medico con le sue credenziali); l'elenco dell'art. 139 controllato da una persona; il file caricato sul sito vero dell'INAIL, che vuole il medico con le sue credenziali (collaudo, E8); l'invio dal programma con il servizio vero, che vuole l'adesione di SCRIPT (collaudo, E9); `sync/` sul sito vero dell'INAIL; le tabelle vere importate nel database.
