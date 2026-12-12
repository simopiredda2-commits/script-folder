# Collaudo finale

L'ultima verifica prima di usare il programma con pazienti veri (D247, D261). Raccoglie in un posto solo ciò che resta da guardare: le prove nella dimostrazione, i contenuti da controllare, le decisioni e i materiali di Simone, le risposte degli enti, le prove tecniche che restano. Le voci vengono da «Che cosa resta aperto» in `docs/avanzamento.md` e dai punti «da confermare» dei documenti.

**Come si segna l'esito.** Nella pagina del collaudo (https://claude.ai/artifact/X58AnakriJzqaApLjHa5kR), fatta da questo documento: per ogni voce «Va bene», «Da correggere» (con che cosa non va, nella nota) o «Non ancora» (con che cosa manca). Gli esiti si salvano subito, li vede chi apre la pagina e Claude li rilegge. Chi segna gli esiti ha bisogno della pagina condivisa da Simone come «Collaboratore»; in alternativa basta scrivere il codice della voce, per esempio «G4: da correggere, il promemoria esce su due pagine». Ogni «Da correggere» diventa una correzione, con la sua prova; ogni «Non ancora» resta qui con il motivo.

**Quando.** Il collaudo si fa adesso (D262). Le voci con la riga «Quando» dipendono dal SAR o da AURA: si fanno, o si rifanno in parte, dopo l'integrazione con i servizi veri.

**Dove si prova.** Nella dimostrazione (https://claude.ai/artifact/Md4KFYrVagjLdnNewSMzCQ): programma, database e simulatori girano nel browser, con pazienti inventati. Utenti: `medico` (medico titolare), `segreteria`, `sostituto`, `amministratore`, `collega` (nello stesso studio), `medico.aft` (in un altro studio dell'AFT); la password e il codice del secondo fattore sono nel riquadro «Dimostrazione». «Ricomincia da capo» riparte dai dati di partenza. Non scrivere dati di persone vere.

## Parte 1 · Una giornata di lavoro nella dimostrazione

Per la dottoressa, con Simone. Si guarda se il lavoro di tutti i giorni si fa in modo chiaro e senza passaggi inutili, e se i testi sono giusti.

### G1 · Accesso

- **Chi**: la dottoressa
- **Dove**: dimostrazione, utente `medico`
- **Che cosa guardare**: password, collegamento dell'app di autenticazione e codice del secondo fattore; poi dal nome in alto, «Credenziali»: accesso regionale con SPID simulato e codice di sessione del Sistema TS. I passaggi sono chiari? Che cosa succede dopo qualche minuto senza usare il programma?

### G2 · Oggi

- **Chi**: la dottoressa
- **Dove**: pagina «Oggi»
- **Che cosa guardare**: ricette da firmare e invii senza risposta; lo scadenzario, con le date «Promemoria il» scritte sulle voci della cartella, dal loro giorno finché non si segnano come fatte; presidi ed esenzioni in scadenza, con i giorni di preavviso che lo studio sceglie in Strumenti › Studio (quanti giorni prima servono allo studio?); le notizie di AURA simulata (esenzione nuova, ASL diversa, decesso da confermare, revoca, nuovo assistito da registrare, cambio di medico da decidere); variazioni AIFA e carenze sui farmaci in terapia. Si capisce che cosa fare per ciascuna?
- **Quando**: adesso, tranne le notizie di AURA: quelle si rifanno con AURA vera (D262)

### G3 · Pazienti e cartella

- **Chi**: la dottoressa
- **Dove**: «Pazienti», poi una cartella
- **Che cosa guardare**: ricerca; fascia del paziente con le esenzioni e i problemi in corso, con il loro stato, e chi rappresenta il paziente (genitori di un minorenne, tutore, amministratore di sostegno), con il telefono; menu della cartella; la nota del paziente, con il grassetto e l'evidenziatore, le versioni di prima e chi le ha scritte; riepilogo e cronologia, con i filtri per periodo, problema e diagnosi e l'ordine per data o a gruppi per tipo, problema o diagnosi; dati amministrativi a sezioni, con «Genitori, tutori e familiari»: se i ruoli e il perché di chi rappresenta il paziente sono quelli giusti; «Nuovo paziente», anche temporaneo. Manca qualcosa che serve ogni giorno?

### G4 · Ricetta SSN dei farmaci

- **Chi**: la dottoressa
- **Dove**: cartella › «Nuova ricetta»
- **Che cosa guardare**: ripetere una terapia cronica; cercare un farmaco (amlodipina) e aggiungerlo con le confezioni; sulla riga aperta il tipo di terapia (cronica, ciclo, al bisogno), la S o la H e «Non rimborsabile SSN», con la terapia creata o aggiornata alla firma (D283), e la riga che prende i colori e la S o la H della legenda (D429); i controlli delle regole; il passo unico «Firma e invia» e quando si ferma; l'anteprima del promemoria prima della firma; il promemoria su A5 e su A4; la consegna per email al paziente o al delegato. I messaggi dei controlli sono comprensibili?
- **Quando**: adesso, tranne l'invio al SAR: quello si rifà con il SAR vero (D262)

### G5 · Farmaci fuori dalle classi A e H

- **Chi**: la dottoressa
- **Dove**: «Nuova ricetta» e «Farmaci e prestazioni»
- **Che cosa guardare**: l'alprazolam (classe C) su una ricetta SSN: la R8 informa che non è negli elenchi AIFA di classe A e H e che, se non è a carico del SSN, si prescrive su ricetta bianca (D261). Va bene un'informazione, o deve bloccare? La ricetta bianca dello stesso farmaco. In «Farmaci e prestazioni», l'ibuprofene da banco con il suo regime di fornitura.

### G6 · Ricetta specialistica

- **Chi**: la dottoressa
- **Dove**: cartella › «Visite ed esami da prescrivere» (prima «Specialistica», D282)
- **Che cosa guardare**: la ricerca nel catalogo regionale (D.D. 590/2026 con le modifiche della D.D. 710/2026, trascrizione ancora da controllare: K3); tipo di accesso, classe di priorità, quesito diagnostico; la validità di 60 giorni per il primo accesso e 180 per gli altri (D260); l'esenzione per patologia (R17).
- **Condizione clinica (RAO)**, D285: per esempio con la «PRIMA VISITA CARDIOLOGICA CON ECG», che in Piemonte ha la tabella della D.D. 973/2019. Si guarda:
  - l'elenco delle condizioni per classe, con il promemoria del pronto soccorso a parte;
  - la classe che il programma mette e che si può cambiare, con l'avviso;
  - il quesito scritto dalla condizione;
  - la classe che ora parte vuota.

### G7 · Certificato di malattia INPS

- **Chi**: la dottoressa
- **Dove**: cartella › «Certificati»
- **Che cosa guardare**: inizio, continuazione o ricaduta; visita ambulatoriale o domiciliare; il ruolo del medico; prognosi, con l'avviso quando la malattia comincia prima della visita (circolare n. 92/2026); diagnosi ICD-9-CM e testo, con gli aiuti su evento traumatico e agevolazioni; reperibilità; invio con il protocollo; copia e attestato sul fac-simile del 2012, con i codici della regione e dell'ASL del medico; all'attestato per il datore di lavoro il protocollo con nome e cognome, mai la diagnosi; l'SMS con il solo numero di protocollo; rettifica e annullamento (D325).

### G8 · Presidi

- **Chi**: la dottoressa
- **Dove**: cartella › «Presidi»
- **Che cosa guardare**: la scelta dal nomenclatore (allegati 2 e 3 del DPCM LEA, ancora da controllare: K4) con la quantità accanto alla voce; le medicazioni avanzate (K5).

### G9 · Voci cliniche, privacy e Profilo sanitario

- **Chi**: la dottoressa
- **Dove**: cartella › «Voci cliniche», «Privacy», «Profilo sanitario»
- **Che cosa guardare**: problemi, con i sei stati (attivo, sospetto, ricorrente, intermittente, non attivo, risolto) e «Cambia lo stato» sulla scheda; su ogni voce il promemoria, da aggiungere, cambiare, togliere o segnare come fatto; se le parole sono quelle dello studio e se è giusto che il sospetto resti fuori dal Profilo; allergie e reazioni, diario, parametri, anamnesi, con la patologica prossima, stili di vita, esame obiettivo; nei consensi, sotto «Espresso da», chi rappresenta il paziente; «Riguarda i problemi» su ogni voce e «Problemi collegati» sulla scheda; nel diario e nelle note i pulsanti «Grassetto», «Evidenzia» ed «Elenco», con l'anteprima: se servono e se i segni nel testo (`**…**`, `==…==`) disturbano; nei parametri la frequenza cardiaca e quella respiratoria, il peso in grammi accanto al valore, il periodo e i parametri da mostrare sopra i grafici, e i limiti contro gli errori di battitura che lo studio scrive in Strumenti › Elenchi dello studio › Parametri; il problema codificato in ICD-10-IM, con l'elenco d'esempio (righe inventate: i dati veri aspettano la licenza) e il codice ICD-9-CM per il Profilo scelto fra quelli della tabella di transcodifica; protesi e impianti, visite e ricoveri, interventi e procedure, piano di cura, donazione degli organi, reti di patologia, con i codici cercati negli elenchi del Ministero; il vaccino scelto dalla banca dati dei farmaci, i numeri della storia ostetrica nell'anamnesi delle gravidanze, il codice LOINC e l'unità UCUM degli esami (descrizioni in inglese, come nel file del Ministero) e l'esame da fare nel piano di cura; consensi, deleghe e oscuramento, con la stampa dell'informativa e del modulo di ogni consenso, da firmare: se i dati stampati bastano; piani terapeutici; il Profilo sanitario sintetico preparato dalla cartella, con le voci proposte nelle sue sezioni, validato, firmato e pubblicato.

### G10 · Segreteria

- **Chi**: la dottoressa, con chi lavora in segreteria
- **Dove**: utente `segreteria`, poi di nuovo `medico`
- **Che cosa guardare**: la segreteria prepara le ripetizioni delle terapie croniche e stampa i promemoria, ma non firma e non invia; il medico convalida sempre le ricette preparate dalla segreteria. Sulla riga la segreteria può proporre il tipo di terapia: il medico, alla firma, la conferma o non la applica (D283). Che cosa altro dovrebbe poter fare la segreteria, o non fare?

### G11 · Invii senza risposta

- **Chi**: la dottoressa
- **Dove**: «Ricette › Invii senza risposta» e, nella cartella del paziente indicato nel riquadro, «Certificati»; al certificato porta anche Oggi, da «Certificati di malattia da inviare all'INPS» (D324)
- **Che cosa guardare**: una ricetta e un certificato rimasti «in invio»: il medico segna l'esito chiesto all'ente, con il codice di autenticazione per la ricetta SSN (D240).
- **Quando**: dopo l'integrazione con il SAR (D262)

### G12 · Medici dell'AFT

- **Chi**: la dottoressa
- **Dove**: «Strumenti › AFT»
- **Che cosa guardare**: la scheda del paziente di un collega che ha dato il consenso, con il motivo dell'accesso; l'utente `medico.aft` dall'altra parte.

### G13 · Prestazioni aggiuntive

- **Chi**: la dottoressa
- **Dove**: cartella › «Prestazioni aggiuntive», poi la distinta del mese
- **Che cosa guardare**: registrazione con il compenso del catalogo; la distinta del mese e il CSV; il catalogo stesso è ancora da controllare (K6).

### G14 · Cambio di medico dentro lo studio

- **Chi**: la dottoressa
- **Dove**: «Oggi», avviso del cambio di medico
- **Che cosa guardare**: «Sposta» e «Non spostare» per i pazienti che hanno scelto la collega dello studio.
- **Quando**: dopo l'integrazione con AURA (D262)

### G15 · Strumenti e amministrazione

- **Chi**: Simone
- **Dove**: utente `amministratore`, poi `medico`
- **Che cosa guardare**: utenti e ruoli, con la conferma del titolare; dati dello studio, postazioni, preferenze di stampa, intestazioni, elenchi dello studio; le informative per i pazienti, con le versioni (nella dimostrazione due testi d'esempio, quella sull'AFT da scrivere): se tre testi bastano, o se ogni medico vuole il suo; registro delle azioni di amministrazione; stato del servizio e delle banche dati.

### G16 · Riepiloghi ed esportazione

- **Chi**: la dottoressa e Simone
- **Dove**: «Riepiloghi» e «Archivio» (esportazione dei dati del medico)
- **Che cosa guardare**: visite, prescrizioni e vaccinazioni per periodo, con il CSV; l'esportazione completa in formato aperto: si apre e si capisce?

### G17 · Contatti per il SIAP

- **Chi**: la dottoressa
- **Dove**: «Archivio › Contatti per il SIAP» con l'utente `medico`; per il `sostituto`, «Contatti SIAP» nel menu
- **Che cosa guardare**: dopo una nota del diario o una ricetta, il contatto del giorno proposto dagli atti, con modalità, accesso e attività con i nomi del Ministero; «Conferma», «Cambia e conferma» con un problema della cartella, «Scarta» con il motivo; un atto nuovo dopo la conferma lo fa vedere «da aggiornare». Al Ministero non parte niente: l'invio viene con il modulo del CSI (D291).

### G18 · Certificato di infortunio all'INAIL

- **Chi**: la dottoressa
- **Dove**: cartella › «Infortunio sul lavoro», poi «Archivio › Certificati di infortunio» e «Oggi»
- **Che cosa guardare**: il modulo a sezioni come quello dell'INAIL, con i dati proposti dalla cartella; comuni e nazioni cercati nelle tabelle dell'INAIL (il comune di nascita alla data di nascita), CAP e ASL del comune; «Salva e controlla» con i problemi detti in chiaro; «Prepara il file per l'INAIL» e il file XML; il protocollo da segnare; la copia per il lavoratore e i dati per il datore di lavoro, senza la diagnosi; il continuativo; in Oggi i certificati da inviare con il termine delle 24 del giorno dopo. I passaggi sono quelli che servono? I testi sono giusti? Nella dimostrazione i pazienti nascono in comuni immaginari, che le tabelle d'esempio hanno (D318).

### G19 · Certificato di infortunio inviato dal programma

- **Chi**: la dottoressa
- **Dove**: cartella › «Infortunio sul lavoro», riquadro «Invio dal programma all'INAIL»
- **Che cosa guardare**: «Chiedi il codice per l'INAIL», il codice (nella dimostrazione già scritto nel campo; in studio arriva per email dal Sistema TS), «Apri la sessione», la scelta del profilo fra quelli del Sistema TS; poi «Invia all'INAIL» su un certificato e l'esito con il protocollo, la sede e l'identificativo dell'INAIL. Le parole del riquadro e degli esiti sono chiare? Il percorso è quello che il medico si aspetta dal suo programma di oggi? Nella dimostrazione il servizio dell'INAIL è un simulatore (D319).

### G20 · Certificato di malattia professionale

- **Chi**: la dottoressa
- **Dove**: cartella › «Malattia professionale», poi «Oggi»
- **Che cosa guardare**: il modulo nell'ordine delle pagine del servizio online dell'INAIL, con il lavoratore proposto dalla cartella come per l'infortunio; l'anamnesi lavorativa con il datore di lavoro e il rischio; la ricerca nell'elenco dell'art. 139 per parole, codice o ICD-10 e «Aggiungi al certificato»; «Salva e controlla»; la scheda in PDF con cui compilare il servizio dell'INAIL; il numero dato dal servizio, da segnare; la denuncia dell'art. 139 all'ASL e all'Ispettorato, da registrare; il continuativo; in Oggi le bozze con il termine e le denunce da registrare. Con la scheda si compila il servizio senza tornare alla cartella? Nella dimostrazione l'elenco è la copia «da controllare» (D320).

### G21 · Mod. 500 – Medico per gli infortuni in ambito domestico

- **Chi**: la dottoressa
- **Dove**: cartella › «Altri certificati», modello «Mod. 500 – Medico»
- **Che cosa guardare**: i campi che il medico compila, con i «quali» che compaiono solo dopo «SI» e le menomazioni dell'allegato 3 in colonna; «Anteprima (PDF)»: il PDF ufficiale dell'INAIL compilato dal programma, con i dati del paziente dalla cartella, le date come le scrive il modulo (GG/MM/AA), i testi lunghi nelle righe del modulo, le caselle segnate, il testo del timbro nel riquadro; un testo troppo lungo detto prima del rilascio; il rilascio, la ristampa e l'annullamento. I campi sono quelli che il medico compila? Il PDF si legge bene? (D321)

### G22 · Certificato di malattia su carta

- **Chi**: la dottoressa
- **Dove**: «Ricette › Invii senza risposta» e, nella cartella del paziente indicato nel riquadro «Dimostrazione», «Certificati»; al certificato porta anche Oggi, da «Certificati di malattia da inviare all'INPS»
- **Che cosa guardare**: il certificato rimasto «in invio», segnato «Non è arrivato» dopo aver chiesto all'INPS; il riquadro «Su carta, se la trasmissione non è possibile», con il motivo che parte dall'ultimo errore; le due stampe da firmare e timbrare, il certificato per l'INPS e l'attestato per il datore di lavoro senza la diagnosi, tutte e due con le istruzioni per il lavoratore; poi la rettifica su carta, l'annullamento segnato solo nel programma e la continuazione. Le istruzioni sono chiare per il lavoratore? Il motivo proposto va bene, o va scritto sempre a mano? (D325)

### G23 · Accessi a domicilio

- **Chi**: la dottoressa
- **Dove**: cartella › «Voci cliniche», una nota del diario con il contatto «A domicilio»; poi «Archivio › Accessi a domicilio», a cui porta anche «Riepiloghi»
- **Che cosa guardare**: le ore di inizio e di fine, obbligatorie; il riquadro «Accesso a domicilio da rendicontare», con l'assistenza (ADI, ADP o ADP-PID) e le voci del catalogo; nel diario la riga «Accesso a domicilio dalle … alle …»; il riepilogo del mese per assistenza, con gli accessi di ogni assistito, l'importo e la scadenza, e sotto tutti gli accessi del mese; i due CSV, «acn-riepilogo» e «registro-accessi», senza il testo delle note. Le parole sono quelle dello studio? Che cosa manca al riepilogo per il Distretto? I compensi sono ancora da controllare (K12) (D353).

### G24 · Vaccinazioni antinfluenzali

- **Chi**: la dottoressa
- **Dove**: cartella › «Voci cliniche», una vaccinazione con un vaccino antinfluenzale scelto dalla banca dati; poi «Archivio › Vaccinazioni antinfluenzali», a cui porta anche «Riepiloghi»
- **Che cosa guardare**: la stagione proposta quando il vaccino è un antinfluenzale; la categoria scelta fra quelle della stagione, raccolte per gruppo, con la descrizione e la fonte sotto, senza nessuna proposta del programma; nell'elenco della stagione i vaccinati per cognome con la data di nascita, l'età il giorno della vaccinazione e la categoria, «Da scegliere» fino a 64 anni quando manca; il riquadro «Che cosa chiede l'accordo», con la scadenza del 31 gennaio; le vaccinazioni antinfluenzali senza la stagione; i due CSV, «elenco-vaccinati» e «registro-vaccinazioni». Le categorie sono quelle che usa lo studio? Che cosa manca all'elenco per il portale? (D354)

### G25 · Farmaci prescritti in «Nuova ricetta»

- **Chi**: Simone e la dottoressa
- **Dove**: cartella › «Nuova ricetta», l'elenco «Farmaci prescritti»
- **Che cosa guardare**: all'apertura un elenco solo, dalla ricetta più recente, con le righe sottili e il «+» per il resto; la legenda dei colori sopra l'elenco (cronica, ciclo, al bisogno, S, H, non in corso); il menu «Ordina» con «Per data, dalla più recente», «Per data, dalla più vecchia», «Per nome», «Prima le terapie in corso». L'elenco si legge bene anche con molti farmaci? (D355)

### G26 · Farmaci prescritti nel giorno

- **Chi**: Simone e la dottoressa; anche la segreteria
- **Dove**: pagina «Ricette», sezione «Farmaci prescritti nel giorno», sotto «Confermate»; e la data «Ultima ricetta» di un farmaco in «Nuova ricetta»
- **Che cosa guardare**: oggi per difetto, «Giorno prima», «Giorno dopo» e «Oggi»; i totali del giorno; per ogni paziente le ricette inviate o stampate, anche già archiviate, e quelle fatte con un altro programma, con i farmaci e le confezioni; nessuna bozza e nessuna ricetta non partita. Dalla data «Ultima ricetta» di un farmaco, i farmaci di quel giorno per quel paziente, e «Tutti i pazienti»; tornando alla ricetta, la ricetta in corso c'è ancora. Con la segreteria, senza le terapie riservate. È abbastanza semplice? (D356)

### G27 · Governo clinico

- **Chi**: Simone e la dottoressa; anche la segreteria
- **Dove**: «Archivio › Governo clinico», a cui porta anche «Riepiloghi»; per il confronto, la casella dei conteggi nella pagina dell'AFT
- **Che cosa guardare**: in cima gli assistiti in carico, gli indicatori con un avviso, quelli da completare e la prossima scadenza; una scheda per area (obiettivi dell'AFT, screening, vaccinazione antinfluenzale, malattie croniche, completezza della cartella) con la barra, le soglie della fonte e lo stato con la parola; «Come si conta» con definizione, fonte, chi l'ha scritto e versione; le scadenze della rendicontazione; «Situazione al» con un giorno passato; il CSV per l'ASL, senza nomi. Il confronto con l'AFT c'è solo se il medico condivide i conteggi e da tre medici. Le definizioni sono quelle che usa lo studio? (D361–D363)

### G28 · Prestazioni aggiuntive da un altro programma

- **Chi**: la dottoressa, come titolare
- **Dove**: «Strumenti › Importazione», con un CSV di prestazioni aggiuntive di un paziente della dimostrazione (codice fiscale, data, codice della voce, luogo; se si vuole quantità, autorizzazione e «Già inviata all'ASL»); poi «Prestazioni aggiuntive» nella cartella del paziente e la distinta del mese dall'Archivio
- **Che cosa guardare**: le righe passano dagli stessi controlli della registrazione a mano (voce fuori catalogo, autorizzazione mancante, data nel futuro: scartate con il motivo); senza la colonna, quelle dei mesi con la distinta già scaduta risultano «Rendicontata con un altro programma», restano in cartella senza «Annulla» e non entrano nella distinta; le altre entrano nella distinta del loro mese con la nota «Importata da un altro programma»; una prestazione già registrata a mano risulta «già presente»; l'importazione si annulla finché la distinta non parte. La regola per difetto va bene per lo studio? (D364)

### G29 · Gestione integrata del diabete: punteggio LAP

- **Chi**: la dottoressa, come titolare
- **Dove**: cartella di un diabetico di tipo 2 della dimostrazione: «Reti di patologia» (il nome proposto «Gestione integrata del diabete»), esami di laboratorio con il codice LOINC, misure (pressione, BMI, circonferenza vita); poi «Archivio › Governo clinico», la scheda «Gestione integrata del diabete»
- **Che cosa guardare**: gli undici indicatori con le soglie LAP e gli standard nazionali, i punti di ciascuno; il riquadro del punteggio con il totale su 1000, la fascia con la parola, le fasce e gli importi come nell'accordo; il periodo (équipe fino al 31/7/2026, AFT dopo); con tre medici che condividono, la media dell'AFT; fra le scadenze la dichiarazione entro il 30 settembre con i dati al 30 luglio; «Situazione al» un giorno di luglio. Un diabetico con l'adesione sospesa, minorenne o in gravidanza non si conta. Il punteggio torna con quello che lo studio dichiara? (D365)

### G30 · Valori fuori dall'intervallo del referto

- **Chi**: la dottoressa
- **Dove**: cartella di un paziente della dimostrazione con esami di laboratorio: «Risultati degli esami» e «Voci cliniche», filtro «Esame di laboratorio»
- **Che cosa guardare**: il valore fuori da minimo e massimo stampati sul referto di quel giorno è in grassetto, con il simbolo e «Sopra» o «Sotto» nel colore degli avvisi; dentro l'intervallo, o con un intervallo scritto come testo («< 200», «negativo»), nessun segno; lo stesso segno nelle voci cliniche. Un numero con il punto che può essere delle migliaia («1.040») non si confronta. Il segno si legge bene e basta? (D369)

### G31 · Referti letti dal file

- **Chi**: la dottoressa
- **Dove**: utente `medico`: cartella di un paziente della dimostrazione, «Risultati degli esami», «Leggi il referto dal file»; poi «Strumenti › Importazione» con lo stesso file
- **Che cosa guardare**: un referto inventato in PDF e la sua foto o scansione (JPEG o PNG); data, laboratorio e righe proposti, con «da controllare» dove la lettura non è sicura; il codice fiscale del referto confrontato con quello del paziente, e la casella da segnare quando manca o è diverso; il file del referto allegato quando si registra. Dall'importazione, il paziente trovato dal codice fiscale e la pagina dei suoi esami con i valori letti. I valori proposti sono quelli del referto? I passaggi sono chiari? (D370)

### G32 · La segreteria prepara, il medico conferma

- **Chi**: la dottoressa, con chi lavora in segreteria
- **Dove**: utente `medico`: «Oggi», «Referti da confermare», poi la lettura preparata nella dimostrazione; utente `segreteria`: la cartella di un paziente, «Risultati degli esami»
- **Che cosa guardare**: la segreteria legge un referto inventato in PDF o in immagine e lo manda al medico con «Prepara per il medico»; non vede gli esami del paziente e può ritirare la sua lettura, con il motivo. Il medico trova la lettura in «Oggi» con chi l'ha preparata, apre il file, corregge un valore se serve, sceglie riservatezza e problemi e conferma: gli esami entrano in cartella con il file allegato. Se stava scrivendo altri valori, si mettono da parte e tornano dopo. Una lettura sbagliata il medico la scarta, con il motivo. I passaggi tra segreteria e medico sono quelli dello studio? (D371)

### G33 · Visite ed esami di nuovo in ricetta

- **Chi**: la dottoressa
- **Dove**: utente `medico`, la cartella di un paziente: prima una ricetta specialistica con alcune visite o esami (anche il pacchetto «Esami del sangue (pacchetto di prova)»), firmata e inviata; poi «Visite ed esami prescritti» e la ricetta specialistica
- **Che cosa guardare**: si spuntano alcune visite o esami già prescritti e si sceglie «Prescrivi di nuovo». Le voci vanno nella ricetta in corso dal catalogo di oggi, da rivedere: si tolgono o si aggiungono righe e si firma. Con più di otto esami della stessa branca, o con branche diverse, il programma prepara le ricette che servono: le altre sono in «Ricette che seguono», da preparare una alla volta dopo la firma. Le voci che il catalogo di oggi non ha si dicono. È il modo in cui lo studio rifà un gruppo di esami? (D375)

### G34 · Cartelle stampate da un altro programma

- **Chi**: la dottoressa, con Simone
- **Dove**: utente `medico`: «Strumenti › Importazione», con la cartella di un paziente inventato stampata da un altro programma, in PDF, Word, HTML o testo, o con uno ZIP di più cartelle; anche una cartella stampata e scansionata
- **Che cosa guardare**: un foglio «Intestazione» e un foglio per ogni sezione della stampa, una riga per voce, con le colonne «Voce», «Testo», «Parte 1», «Parte 2»… e una colonna per ogni etichetta che torna; il paziente su ogni riga dal codice fiscale, o da nominativo e data di nascita; le righe andate a capo riunite. La destinazione proposta dal nome del foglio, e quella che il medico sceglie per le altre sezioni. Le voci arrivano nella cartella giusta e nel menu giusto? Che cosa va scelto a mano? (D379, D386, D388)

### G35 · Il farmaco scritto senza AIC

- **Chi**: la dottoressa
- **Dove**: utente `medico`: una terapia importata da una cartella stampata con il nome del farmaco e senza il codice AIC (etichetta «Senza AIC» nella cartella), poi la sua scheda
- **Che cosa guardare**: nel riquadro «Farmaco da confermare» la proposta dalla lista dell'AIFA, se un farmaco ha il nome e tutti i numeri della confezione scritti; altrimenti fino a cinque farmaci vicini, ognuno con «Conferma», o il catalogo con «Modifica». Con «Conferma questo farmaco» la terapia prende AIC, principio attivo, classe e nota dalla banca dati in vigore; il nome scritto prima resta nello storico. Le terapie concluse non chiedono la conferma; la segreteria non vede la proposta. La proposta è quella giusta per le abbreviazioni dello studio? (D387)

### G36 · La cartella stampata

- **Chi**: la dottoressa, come titolare
- **Dove**: utente `medico`: in fondo al riepilogo di un paziente della dimostrazione, il riquadro «Cartella stampata»; poi «Archivio › Esportazione completa › Cartelle stampate»
- **Che cosa guardare**: la cartella in PDF, Word, HTML e testo: titolo, intestazione con i dati del paziente, il medico e la data, una sezione per menu, una voce per riga con le sue etichette, le note sotto la voce. Le cartelle di tutto l'archivio in uno ZIP, un file per paziente. La segreteria non vede il riquadro. Nella dimostrazione PDF, HTML e testo si aprono nel visore; Word e lo ZIP si guardano nel programma vero, con Word, LibreOffice e il lettore di PDF dello studio. Si leggono bene? (D388)

### G37 · Allegati sulle voci, note e promemoria della terapia

- **Chi**: la dottoressa, come titolare; la segreteria per la sua parte
- **Dove**: utente `medico`: la scheda di una terapia di un paziente della dimostrazione (riquadri «Allegati» e «Come va in ricetta»); «Farmaci prescritti» e «Visite ed esami prescritti», aprendo una voce; una ricetta preparata, «Allegati» sotto le righe; «Oggi», «Scadenzario»; la cronologia; «Archivio › Esportazione completa». Poi utente `segreteria`
- **Che cosa guardare**: «Aggiungi un file» con un PDF o un'immagine, anche trascinati, e sul tablet «Fotografa il documento»; l'elenco con data, ora, nome, dimensione e chi l'ha allegato; «Apri», «Cambia il nome» e «Togli» su uno e su più allegati scelti, con il motivo; l'allegato nella cronologia con «Apri», e «(tolto)» con il motivo. Nella terapia le note del medico, il promemoria nello scadenzario di Oggi con «Fatto», e «Bastano fino al … compreso» dalle confezioni dell'ultima ricetta: è un conto, non un consiglio. Nell'Archivio «Senza i file: solo l'elenco». La segreteria allega e vede l'elenco, ma non apre, non cambia il nome e non toglie; non vede le note del medico. I nomi e i testi sono chiari? Manca qualcosa che serve ogni giorno? (D376, D380, D389)

### G38 · Scale e punteggi

- **Chi**: la dottoressa, come titolare
- **Dove**: utente `medico`: la cartella di un paziente della dimostrazione, «Scale e punteggi»; poi «Parametri», il riquadro sotto il modulo; «Voci cliniche», «Esame obiettivo»
- **Che cosa guardare**: la scelta della scala; il modulo come quello di carta, con i punti di ogni risposta; il totale lo scrive il medico, e il programma non lo riempie, non lo corregge e non dà fasce né consigli; accanto la tabella e le note della fonte, uguali per ogni paziente, senza righe evidenziate, con la fonte, la licenza e «Non ancora controllato sulla fonte da una persona». Dopo «Registra», i totali nel tempo con il grafico e la tabella, e la scala fra le voci cliniche come esame obiettivo, con le risposte e i punti nel testo: si annulla e si allega come le altre voci. Nei parametri, la tabella delle classi del BMI dell'OMS, senza il BMI del paziente in una classe. I nomi e i testi sono chiari? Manca una scala che serve ogni giorno? (D383, D390)

### G39 · Scheda tecnica e foglio illustrativo alla ricetta

- **Chi**: la dottoressa, come titolare
- **Dove**: utente `medico`: una ricetta nuova, la ricerca di un farmaco e la riga della ricetta; la cartella di un paziente, «Terapia»; la consultazione delle banche dati, un farmaco
- **Che cosa guardare**: sotto il farmaco, «Sul sito dell’AIFA: scheda tecnica (RCP) e foglio illustrativo»; ogni collegamento apre il documento di quel farmaco sul sito dell’AIFA, in una finestra nuova; il programma non mostra il testo dei documenti e non lo confronta con la cartella. Servono dove sono, o mancano in un punto in cui li cercate? (D383, D391)

### G40 · Tutti i promemoria del medico

- **Chi**: la dottoressa, come titolare; poi la segreteria
- **Dove**: utente `medico`: «Oggi», lo scadenzario, «Tutti i promemoria, anche dei prossimi giorni»; poi utente `segreteria`
- **Che cosa guardare**: i tre gruppi «Da giorni passati», «Di oggi», «Prossimi»; «Fino al» e «Tutti»; «Fatto» e «Sposta» su ogni riga, anche nello scadenzario di Oggi: «Sposta» cambia la data senza aprire la cartella, e su una terapia con il promemoria fatto lo riapre. La segreteria vede i promemoria solo se legge il diario, senza le voci riservate. L’ordine e i nomi sono chiari? (D314, D391)

### G41 · Ricerca dei pazienti con i criteri del medico

- **Chi**: la dottoressa, come titolare
- **Dove**: utente `medico`: «Archivio», «Ricerca dei pazienti»
- **Che cosa guardare**: i criteri li scrive il medico (età, sesso, codici dei problemi aperti con e senza, terapie per ATC o principio attivo, esenzioni, ultima misura fra due valori, nessuna misura negli ultimi mesi), e il programma non ne propone; il risultato con il numero dei trovati su quelli in carico, con la cartella di ognuno; una ricerca salvata con il nome, eseguita, modificata ed eliminata. Mancano criteri che usate ogni giorno? Serve un CSV o una stampa dell’elenco? (D294, D392)

### G42 · Stampa e CSV dei pazienti trovati

- **Chi**: la dottoressa, come titolare
- **Dove**: utente `medico`: «Archivio», «Ricerca dei pazienti», dopo una ricerca con dei trovati
- **Che cosa guardare**: «Stampa l’elenco» e «Scarica l’elenco in CSV»: l’elenco stampato e il file hanno i pazienti trovati, con l’archivio; nel CSV non c’è il codice fiscale. L’elenco da stampare non si vede sullo schermo e se ne va dopo la stampa. Ogni paziente stampato o scaricato entra nel registro degli accessi. Le colonne servono, o ne manca qualcuna? (D394, punto 13; D399)

### G43 · Documento nella cartella del paziente sbagliato

- **Chi**: la segreteria, poi la dottoressa, come titolare
- **Dove**: utente `segreteria`: la cartella di un paziente della dimostrazione, l’allegato di una terapia o di una voce prescritta, «È di un altro paziente»; poi utente `medico`: lo stesso allegato, «Sposta in un'altra cartella»
- **Che cosa guardare**: la segnalazione della segreteria, senza testo libero, e il medico che la vede accanto all’allegato; nello spostamento la scelta del paziente giusto (non c’è quello della cartella aperta) e «Perché si sposta»; l’allegato nella voce dello stesso farmaco o della stessa prestazione del paziente giusto; nella cartella di partenza la traccia, con chi, quando e il motivo, senza il nome del file. Con «Non è fra gli assistiti dello studio: il file si cancella» resta la stessa traccia. Le parole sono chiare? (D394, D397)

### G44 · Pezzi per ricetta secondo la legge

- **Chi**: la dottoressa
- **Dove**: utente `medico`: «Nuova ricetta»; per la R31 il paziente diabetico con l’esenzione 013, che arriva dall’anagrafe simulata; `docs/decisioni.md`, D402
- **Che cosa guardare**: tre confezioni di un farmaco in compresse della terapia cronica, con l’esenzione 013 in ricetta e la posologia nella terapia: vanno se coprono non più di 60 giorni, se no la R2 dice che cosa manca per arrivare a 3 (R31); un antibiotico da iniettare in confezione monodose, con un solo flaconcino, fino a sei confezioni, con più flaconcini per confezione no (R3); un medicinale che l’anagrafica AIFA dice «utilizzabile esclusivamente in ambiente ospedaliero»: la ricetta si ferma (R8). I messaggi dicono in parole chiare che cosa manca? (D402)

### G45 · Terapia del dolore e allegato III-bis

- **Chi**: la dottoressa
- **Dove**: utente `medico`: «Nuova ricetta» con TDL come codice di esenzione della ricetta; `docs/decisioni.md`, D402 e D403
- **Che cosa guardare**: un oppiaceo in compresse dell’allegato III-bis (per esempio ossicodone con naloxone) con la posologia nella terapia: le confezioni per non più di 30 giorni di terapia vanno, oltre la ricetta si ferma; tre medicinali diversi sulla stessa ricetta no (R30); la posologia e il telefono nelle note (R23). Un farmaco a ricalco senza una sostanza dell’allegato (per esempio il metilfenidato): anche con il TDL la ricetta si ferma, perché va sul ricettario ministeriale. L’apomorfina non è trattata come morfina, il remifentanil non come fentanil. (D402, D403)

### G46 · Novità e avvisi del programma

- **Chi**: la dottoressa, con Simone
- **Dove**: utente `sostituto` (le «Novità» in «Oggi» al primo accesso); poi chiunque: dal nome in alto, «Novità»; il numero della versione in fondo alla pagina; `docs/decisioni.md`, D406
- **Che cosa guardare**: le «Novità» delle ultime versioni (0.43.0, 0.42.0, 0.41.0, 0.40.0, 0.39.0, 0.38.0, 0.37.0, 0.36.0, 0.35.0, 0.34.0, 0.33.1, 0.33.0, 0.32.0, 0.31.0, 0.30.0, 0.29.0 e 0.28.0) in cima a «Oggi», dalla più nuova, e solo lì: si capiscono senza spiegazioni? «Ho letto» le toglie, e al prossimo accesso non tornano; la pagina «Novità» le tiene tutte. L’avviso di una versione nuova e gli avvisi di SCRIPT (manutenzioni e cambiamenti in arrivo) nella dimostrazione non si vedono, perché il programma non cambia versione: si guardano sul servizio vero (T6). (D406)

### G47 · File salvati dalla dimostrazione

- **Chi**: Simone, con la dottoressa
- **Dove**: nella dimostrazione su claude.ai, «Archivio» → «Riepiloghi», «Scarica in CSV»; un promemoria o un certificato aperto nel visore, «Scarica»; `docs/decisioni.md`, D409
- **Che cosa guardare**: claude.ai chiede di salvare il file e lo salva sul computer, con un nome che si capisce (per esempio «promemoria.pdf»); il CSV si apre con il foglio di calcolo, il PDF con il lettore. Chi risponde di no resta dov’era. Dove claude.ai non salva i file (per esempio in un’app che non lo permette) il file si apre nel visore, come prima, senza «Scarica». Il file per l’INAIL e gli altri XML restano nel visore. (D409)

### G48 · Scheda dei pazienti in gestione integrata

- **Chi**: la dottoressa, come titolare; poi la segreteria
- **Dove**: dopo G29, con il diabetico nella rete «Gestione integrata del diabete»: «Archivio › Governo clinico», la scheda «Gestione integrata del diabete», «Scheda dei pazienti in gestione integrata (allegato A1)», poi la scheda del paziente; `docs/governo-clinico.md`, D410, D411, D416
- **Che cosa guardare**: la scheda del paziente in due tabelle, «Dati del paziente» ed «Esami», nell'ordine di ECWMED: i nomi dei campi e le unità sono quelli del portale? Quello che viene dalla cartella è giusto: epoca di insorgenza, fumo, terapia in corso, problemi aperti, esami, peso e altezza. Si scrivono a mano le date, «Sì» o «No», «NORMALE» o «PATOLOGICO» con le note, e il giorno degli esami. In «Da guardare» compaiono un esame scritto con un'unità diversa da quella del portale e un esame di prima dell'anno della scheda. Con valori da guardare l'invio al simulatore chiede la conferma. La segreteria prepara e non manda. E che cosa vuol dire, nel portale, la colonna «diabetologia» della pagina «Esami»? (D410, D411, D416)

### G49 · Scansione dal telefono

- **Chi**: la dottoressa e la segreteria, ognuno con il suo telefono
- **Dove**: nel programma vero, non nella dimostrazione (lì il telefono non raggiunge il programma, e la pagina del telefono si apre dal riquadro): negli allegati della scheda di una terapia, o di un farmaco o di una visita prescritti, sul computer; D377, D418
- **Che cosa guardare**: «Scansiona con il telefono» mostra il codice QR; la fotocamera del telefono lo legge e apre la pagina «Scansione dal telefono» senza chiedere l'accesso, e senza niente del paziente. «Fotografa una pagina» apre la fotocamera posteriore; le pagine si mettono in ordine e si tolgono; «Manda al computer». Sul computer il documento arriva da solo in pochi secondi: si legge bene aperto con «Apri il documento»? Le pagine sono dritte e nell'ordine giusto? Si allega con il nome scelto. Con iPhone e con Android; un documento di più pagine; un codice lasciato scadere (10 minuti) e uno annullato. La segreteria non lo trova sulle terapie riservate.

### G50 · Screening oncologici, lavoro ed esposizioni, gruppo sanguigno

- **Chi**: la dottoressa
- **Dove**: in Voci cliniche della cartella di un paziente di prova, anche nella dimostrazione; poi «Infortunio sul lavoro» e «Malattia professionale»; D420
- **Che cosa guardare**: in «Screening oncologici» lo screening, il test (solo quelli dello screening scelto), l'esito e, per l'approfondimento, l'esame scritto per esteso. In «Lavoro ed esposizioni» datore di lavoro, periodo («Al» vuoto se il lavoro è in corso), tipo di assicurato, sede con il comune, settore, sottosettore, mansione ed esposizioni. Un certificato di infortunio nuovo propone datore, sede e mansione dell'attività in corso; uno di malattia professionale anche le attività precedenti, con le esposizioni come rischio, mentre il rischio per la patologia si prende dall'elenco con la malattia. Negli esami la casella «È il gruppo sanguigno», con gruppo ABO e fattore Rh (D): l'ultimo compare nell'intestazione della cartella. Se i campi bastano per come lavora lo studio, e se mancano screening o test che lo studio registra.

### G51 · DAT con il fiduciario, chi assiste il paziente, consenso informato

- **Chi**: la dottoressa
- **Dove**: in Voci cliniche della cartella di un paziente di prova, anche nella dimostrazione; nella fascia della cartella; in «Dati amministrativi», «Genitori, tutori e familiari»; D421
- **Che cosa guardare**: in «Disposizioni anticipate (DAT)» l'atto (espresse o revocate), la forma (la revoca verbale solo per revocare), dove si trovano, il fiduciario con telefono ed email e se ha accettato la nomina, e la copia allegata. Nella fascia della cartella compare l'ultima dichiarazione, con il fiduciario e il telefono: si apre e porta alle DAT. In «Consensi informati» l'accertamento o il trattamento, l'esito, come è documentato, chi l'ha espresso (fra le proposte c'è chi rappresenta il paziente), la rinuncia alle informazioni, la procedura della cartella e il documento firmato. Su una voce già registrata «Aggiungi un documento» e «Togli un documento», con il motivo. Nei familiari «Assiste il paziente», che compare nella fascia con il telefono, e «Incaricato dal paziente», che lo rappresenta per il consenso se è maggiorenne. Dire se le parole, le forme e i campi sono quelli che servono in studio.

### G52 · Diario della terapia anticoagulante orale (TAO)

- **Chi**: la dottoressa
- **Dove**: nella cartella di un paziente di prova, anche nella dimostrazione, nel menu «Terapia anticoagulante (TAO)»; nella fascia della cartella; nelle impostazioni di stampa; D422
- **Che cosa guardare**: nel controllo nuovo il farmaco (la terapia del paziente o il nome scritto), l'INR con da dove viene (referto, studio, autocontrollo), l'intervallo, le unità delle dosi, il prossimo controllo e la dose di ogni giorno: niente è scritto dal programma. Con un esame dell'INR fra i risultati del paziente, sceglierlo dal referto: l'INR è quello del referto. Provare «Ripeti lo schema della settimana» e «Copia dall'ultimo controllo» (porta farmaco, intervallo, unità e schema, non l'INR né il prossimo controllo), e la casella del promemoria, vuota per difetto. Aprire la scheda per il paziente in PDF, in A4 e in A5 dalle impostazioni di stampa. Con due controlli compare l'andamento dell'INR, senza bande. Nella fascia l'ultimo INR e il prossimo controllo: si apre e porta alla pagina. Dire se le parole, i campi, le dosi come si scrivono («1/2», «3/4») e la scheda sono quelli che servono in studio.

### G53 · DAT solo dal paziente maggiorenne

- **Chi**: la dottoressa
- **Dove**: nelle voci cliniche, scheda «DAT», di un paziente di prova minorenne e di uno maggiorenne; D423
- **Che cosa guardare**: per il paziente minorenne il modulo delle DAT non si apre: al suo posto l'avviso con la legge 219/2017, art. 4, comma 1. Per il paziente maggiorenne, una data delle DAT di prima dei suoi diciotto anni non si registra, con il motivo. Dire se l'avviso e il motivo sono chiari.

### G54 · Glicemie del glucometro del paziente

- **Chi**: la dottoressa
- **Dove**: nella cartella di un paziente di prova, anche nella dimostrazione, nel menu «Glicemie del paziente»; fra le voci cliniche; D424
- **Che cosa guardare**: nelle glicemie nuove da dove vengono (diario del paziente, letti sul glucometro, file del glucometro), l'unità (mg/dL o mmol/L) e il glucometro. Nella griglia del diario scrivere qualche valore per giorno e momento: si registrano solo le caselle scritte, e un valore che non è nella forma della sua unità (per esempio 1200 in mg/dL) si vede prima dell'invio. Con un file d'esempio esportato dal programma di un glucometro, in CSV o in XLSX, senza dati di pazienti veri: le colonne del giorno, dell'ora e del valore e il formato del giorno proposti, i valori letti, le righe saltate e ripetute, il periodo. Nei valori registrati il momento della giornata e il periodo, il grafico e la tabella dei giorni per momento: nessun colore, nessuna soglia, nessuna media. Dire se le parole, i momenti della giornata e la griglia sono quelli che servono in studio, e con quali glucometri lavorano i pazienti, per provare i file dei loro programmi.

### G55 · Esenzioni per la tutela della maternità alla ricetta specialistica

- **Chi**: la dottoressa
- **Dove**: nella cartella di una paziente di prova, anche nella dimostrazione, «Visite ed esami da prescrivere»; `docs/ricetta.md`, «Esenzioni per la tutela della maternità»; D425
- **Che cosa guardare**: nella scelta dell'esenzione, dopo quelle della paziente, M00, «M» con la settimana, M50 e M99, con la descrizione. Con «M» compare il campo della settimana: 8, uscendo dal campo, diventa 08. Con M08 e l'ecografia ostetrica morfologica la ricetta si ferma, perché è prevista da 19 settimane; con M20 resta l'informazione sul periodo in cui farla. Con una settimana dopo la fase della prestazione, l'informazione con l'indicazione della Regione su M50; con M00 e una prestazione che non è fra quelle in funzione preconcezionale, la richiesta del motivo. I messaggi si capiscono? Vanno bene le scelte di D425, in particolare le prestazioni del padre biologico (M99) sui codici del nomenclatore in uso, scelte dal produttore?

### G56 · Segnalazione di malattia infettiva all'ASL

- **Chi**: la dottoressa
- **Dove**: nella cartella di un paziente di prova, anche nella dimostrazione, in «Certificati e moduli», «Malattia infettiva»; «Oggi»; `docs/malattie-infettive.md`; D426
- **Che cosa guardare**: «Nuova segnalazione»: la ricerca nell'elenco dell'allegato A per nome, codice ICD-9-CM o codice PREMAL (vuota, tutto l'elenco); la malattia scelta, con l'allerta e il termine (12 o 48 ore); una malattia fuori elenco, con l'allerta scelta dal medico. I dati del paziente presi dalla cartella, quelli sanitari, la classificazione del caso, l'informativa data o non data, con il motivo. Dopo «Salva e controlla», i problemi e gli avvisi si capiscono? La scheda di segnalazione e l'informativa in PDF sono quelle che servono all'ASL e al paziente? In «Oggi» la bozza con il termine, senza la malattia. «Registra l'invio» con il mezzo e il destinatario proposto (in Piemonte il SISP dell'ASL del medico): dopo, la segnalazione non si modifica. Vanno bene le scelte di D426?

### G57 · Certificato medico introduttivo per l'INPS

- **Chi**: la dottoressa
- **Dove**: nella cartella di un paziente di prova, anche nella dimostrazione, in «Certificati e moduli», «Certificato introduttivo»; «Oggi»; `docs/invalidita-civile.md`; D427
- **Che cosa guardare**: «Nuovo certificato»: i dati proposti dalla cartella (anagrafica, recapiti, residenza, rappresentante legale dai familiari, numero di iscrizione all'ordine dall'ultimo certificato); i passaggi del modulo sono quelli del servizio dell'INPS, nello stesso ordine? Con un paziente di almeno 70 anni le due condizioni della legge 50/2026 e, con tutte e due, il pulsante «Passa al certificato di prima della riforma»: il modulo di prima ha le sezioni del servizio dell'INPS, con i dati in comune già scritti, e con «Torna al certificato della riforma» si torna indietro (D436); con un minore il rappresentante legale e i suoi recapiti. I codici ICD-9-CM dal catalogo; con 250.00, 299.00 o 340 la documentazione da allegare del DM 94/2025. La documentazione sanitaria fra i PDF allegati al paziente. Dopo «Salva e controlla», i problemi e gli avvisi si capiscono? La scheda in PDF aiuta a compilare il servizio dell'INPS? In «Oggi» la bozza, senza la diagnosi. «Registra l'invio» con il numero dell'INPS: dopo, il certificato non si modifica; per il certificato di prima, il giorno entro cui presentare la domanda. Nel modulo i codici dai problemi attivi del paziente, documento e tessera dall'ultimo certificato, «Trasforma in PDF» per un'immagine fra la documentazione. Sul certificato inviato i «Dati da copiare nel servizio dell'INPS» con «Copia», i «Documenti dell'invio» (il PDF dell'INPS e la ricevuta firmata) e «Prepara il certificato integrativo»: i dati di quello inviato, i giudizi da dare di nuovo; nell'integrativo di prima solo diagnosi, risposte per l'accompagnamento e visita domiciliare (D437). Vanno bene le scelte di D427, D436 e D437?

### G58 · Certificato medico mod. SS3 per l'INPS

- **Chi**: la dottoressa
- **Dove**: nella cartella di un paziente di prova, anche nella dimostrazione, in «Certificati e moduli», «Certificato SS3»; «Oggi»; `docs/invalidita-previdenziale.md`; D428
- **Che cosa guardare**: «Nuovo certificato»: i dati proposti dalla cartella (cognome, nome, codice fiscale, sesso, data e luogo di nascita; il medico con il luogo e il numero di iscrizione all'ordine dall'ultimo certificato); le sezioni del modulo sono quelle del servizio dell'INPS, nello stesso ordine? I cinque campi del certificato hanno le parole del modello SS3? Dopo «Salva e controlla», i problemi si capiscono? Nella scheda in PDF i dati per compilare il servizio; dopo l'invio registrato, il numero e il giorno entro cui il paziente presenta la domanda (90 giorni). In «Oggi» le bozze, senza la diagnosi.

### G59 · Scheda di morte dell'ISTAT

- **Chi**: un medico che compila la scheda di morte (la compilano alcune ASL e la continuità assistenziale; la dottoressa non la compila, D434)
- **Dove**: nella cartella di un paziente di prova, anche nella dimostrazione, in «Certificati e moduli», «Scheda di morte», con la scheda accesa in Strumenti › Studio (nella dimostrazione è accesa); «Oggi»; `docs/scheda-di-morte.md`; D430
- **Che cosa guardare**: «Nuova scheda»: la persona dalla cartella, la data del decesso dall'anagrafica se il paziente è segnato deceduto, il codice dell'ASL dal profilo, il telefono del medico o, se manca, dello studio, la qualifica «MMG o PLS». Il modulo segue la parte A del modello D4 (o del D4bis, per un paziente di prova sotto l'anno), con le stesse parole e gli stessi codici delle caselle? Dopo «Salva e controlla», i problemi e gli avvisi si capiscono (il tempo in ogni riga della parte I, le durate dalla più remota alla più recente, i quesiti da 5 a 9)? Nel PDF i dati da ricopiare sul modello di carta, nel suo ordine; il termine di 24 ore dall'accertamento; la consegna al comune registrata, poi una comunicazione all'ASL. In «Oggi» le schede da consegnare, con il termine e senza le cause.

### G60 · Scanner del PC dagli allegati

- **Chi**: l'amministratore dello studio, la dottoressa e la segreteria, con lo scanner dello studio
- **Dove**: nel programma vero, con il programma per lo scanner installato sul PC dello studio (Windows, poi il MacBook); nella dimostrazione con il PC simulato, che si abbina dal riquadro; Strumenti, sezione «Scanner dei PC»; gli allegati della scheda di una terapia, o di un farmaco o di una visita prescritti; `docs/scanner.md`; D433
- **Che cosa guardare**: l'amministratore scrive il nome del PC e crea il codice; il testo copiato si incolla nella pagina del programma, che mostra lo studio e il nome del PC prima di abbinarsi. In Strumenti il PC risulta collegato, con lo scanner dello studio e le scelte che offre. Negli allegati, «Scansiona con lo scanner»: il PC, lo scanner, il lato (vetro, alimentatore, fronte e retro), i colori e la risoluzione sono quelli che lo scanner ha davvero? Il documento arriva da solo; si legge bene con «Apri il documento», con le pagine nell'ordine giusto? Si allega con il nome scelto. Poi: lo scanner spento o senza carta (il messaggio si capisce?), il programma chiuso (il PC risulta non collegato), l'abbinamento tolto in Strumenti (il programma lo dice e non riceve più niente). La scelta del PC e dello scanner si ricorda la volta dopo.

### G61 · Menu della cartella a gruppi e «Certificati e moduli»

- **Chi**: la dottoressa e la segreteria; l'amministratore dello studio per la scheda di morte
- **Dove**: nella cartella di un paziente di prova, anche nella dimostrazione, sul computer e sul tablet in verticale; «Certificati e moduli»; Strumenti › Studio, «Moduli dello studio»; D434
- **Che cosa guardare**: in testa le scorciatoie per prescrivere e il riepilogo, poi i sei gruppi con il titolo: Clinica, Misure ed esami, Terapie, Prestazioni, Documenti, Paziente. Ogni voce è nel gruppo dove la cercate? Sul tablet in verticale la striscia con i titoli si legge? In «Certificati e moduli» i moduli divisi per ente, ognuno con la riga che dice a che cosa serve: le righe sono giuste, e la voce resta evidenziata nelle pagine dei moduli? La segreteria vede solo «Altri certificati». In Strumenti l'amministratore spegne «Lo studio compila la scheda di morte»: la scheda sparisce dalla pagina dei moduli e da «Oggi». Con una scheda da consegnare non si spegne, e il messaggio dice perché?

### G62 · Agenda e richieste dei pazienti

- **Chi**: la segreteria e la dottoressa
- **Dove**: nel menu «Agenda», anche nella dimostrazione, sul computer e sul tablet; da «Oggi», «Apri l’agenda» e «Richieste dei pazienti aperte»; D440
- **Che cosa guardare**: la segreteria sceglie il medico e il giorno e prenota un paziente: si trova in fretta? Le durate proposte (10, 15, 20, 30, 45, 60, 90 e 120 minuti, 15 per difetto) vanno bene? Un orario già preso chiede conferma, dicendo con chi: il messaggio si capisce? Un impegno senza paziente vuole la nota. La dottoressa vede la sua giornata, apre la cartella dal nome, sposta un appuntamento, lo segna fatto o «non si è presentato» quando è cominciato, o lo annulla con il motivo. Nelle richieste: la segreteria registra una richiesta arrivata al telefono, la prende in carico, la chiude come fatta o «non si fa» con l'esito; una richiesta di appuntamento si prenota dall'agenda e si chiude da sola. Mancano la vista della settimana, gli orari di lavoro e la stampa della giornata: servono subito?

### G63 · Esami nel tempo e limite scelto dal medico

- **Chi**: la dottoressa; poi la segreteria
- **Dove**: nella dimostrazione, «Risultati degli esami» del paziente con LDL, glicemia ed emoglobina glicata in tre referti; nei Parametri, «Classi della pressione misurata in ambulatorio»; D445
- **Che cosa guardare**: le schede degli esami, con l'ultimo valore, l'intervallo del referto, i segni e l'andamento: si leggono a colpo d'occhio? Aperto un esame, il grafico, i valori dei referti e la scheda della linea guida, con «Leggi il passo». Scegliere un limite dell'LDL, per esempio «< 100 mg/dL · rischio alto», e salvarlo: la fascia diventa gialla, i valori sopra il limite sono segnati, sotto c'è chi l'ha scelto e quando; poi «Nessun limite». La segreteria legge il limite ma non lo sceglie. Accanto alla scheda degli obiettivi dell'emoglobina glicata c'è quella dei «Valori nella diagnosi», dal rapporto dell'OMS del 2011 con i mmol/mol della linea guida SID e AMD (D453): soglia e note vanno bene? Le parole e i colori delle schede vanno bene?

### G64 · Codici ICD-9-CM proposti dalle parole del medico

- **Chi**: la dottoressa
- **Dove**: nella dimostrazione, «Voci cliniche» del primo paziente, «Diario clinico»: la nota «Controllo. Diabete mellito tipo 2 …» e «Proponi i codici»; nel modulo del problema, «Proponi i codici» accanto al codice; in Strumenti › Studio, «Proposte automatiche»; con l'indice alfabetico di prova (587 righe), la nota «Ipercolesterolemia. Faringite. Gastroenterite acuta.»; D446, D455
- **Che cosa guardare**: le parole evidenziate e i codici proposti sono giusti? «Aggiungi ai problemi» apre il problema con il codice e le parole della nota; poi «Cambia il codice» e «Non serve». Scrivere note come le scrive lei, anche con negazioni («non diabete»), dubbi («sospetta …») e familiari («padre iperteso»): per quelle nessuna proposta. Le proposte vengono anche dall'indice alfabetico del manuale, con la voce da cui vengono: «Nell'indice alfabetico: …» (D455). Quando lei scrive di più («Dolore lombare», «Emicrania senza aura»), il programma non propone il codice generico: va bene così? Quali diagnosi che scrive spesso restano senza proposta (sigle come BPCO)?

### G65 · Ricetta bianca elettronica secondo le specifiche del 12/11/2026

- **Chi**: la dottoressa
- **Dove**: nella dimostrazione, «Recapiti di studio», «Dati per la ricetta bianca elettronica»; poi «Nuova ricetta» del primo paziente, «Bianca (a carico del paziente)»; D447
- **Che cosa guardare**: il numero di iscrizione all'albo e la lettera della specializzazione sono come nelle sue credenziali del Sistema TS? Svuotare il numero: l'avviso dice che cosa manca e la ricetta bianca non parte (R33); poi rimetterlo. Un farmaco a prescrizione limitativa nella ricetta bianca si ferma sempre, anche con la specializzazione clinica (R33, D448). Su un farmaco della ricetta bianca la casella «Terapia del dolore»; con due confezioni e le ripetizioni il controllo ferma la ricetta. I messaggi sono chiari?

### G66 · Modelli della Regione per gli ausili per l'assorbenza

- **Chi**: la dottoressa
- **Dove**: nella dimostrazione, la cartella di un paziente, «Certificati e moduli» › «Altri certificati»: «Prescrizione degli ausili per l'assorbenza, modello semplificato (paziente a domicilio)» e «… modello avanzato (paziente in RSA)»; D452, D458
- **Che cosa guardare**: i dati e le X cadono nei loro punti del modulo della Regione? Il giudizio sull'incontinenza lo sceglie lei; si stampano solo le pagine della prescrizione. Nel modello avanzato, dopo il giudizio, la tabella dei dispositivi mostra solo i prodotti che la tabella 3 della D.G.R. 22-6627/2023 ammette per quella classe, e i pezzi cadono nella colonna «Pezzi prescritti»; la sigla resta a mano. Per i pazienti solo fecali, cateterizzati o entero-urostomizzati il programma segue la tabella 3, senza traverse, mentre la nota del modulo dice «2 pannoloni mutandina tg. grande ed una traversa al giorno»: va bene così? Poi la stampa su carta, e che cosa dice l'ASL.

### G67 · Cerca nelle fonti

- **Chi**: la dottoressa
- **Dove**: nella dimostrazione, «Farmaci e prestazioni», scheda «Cerca nelle fonti»; in Strumenti › Studio, «Ricerca nelle fonti»; D460
- **Che cosa guardare**: domande come le farebbe lei, per esempio «morbillo segnalazione», «paracetamolo gravidanza», «nota 13», «BPCO»: i passi trovati servono, e mancano passi che si aspettava? Negli atti il testo con le parole evidenziate; delle schede tecniche la sezione e il collegamento dell'AIFA, dove il farmaco lo ha; delle linee guida dell'ISS il titolo e il collegamento. Scrivere un codice fiscale, o il nome e il cognome di un paziente: la ricerca non parte. Spegnere la ricerca nello studio: la scheda sparisce.

### G68 · Richieste dei pazienti come in Ready!

- **Chi**: la dottoressa e la segreteria
- **Dove**: nella dimostrazione, il menu «Richieste», subito dopo «Oggi»; D461
- **Che cosa guardare**: le schede, i filtri, le schede delle richieste e il dettaglio a destra sono come in Ready!? Le parole («Da trattare», «Per il Dott. …», «In attesa del paziente», «Trattata», «Non accolta») vanno bene? Tre richieste vengono dall'app simulata (il riquadro della dimostrazione dice di quali pazienti): le ore che restano, «In scadenza», «Scritta da», «Il paziente ha risposto», la conversazione. «Passa al Dott. …», poi «Chiedi al paziente» e «Trattata» o «Non accolta» con l'esito. L'invito ad attivare le notifiche: sul PC dello studio, sul tablet. Manca qualcosa che in Ready! usate?

### G69 · Il pulsante dell'IA nelle richieste

- **Chi**: la dottoressa e la segreteria
- **Dove**: nella dimostrazione, «Richieste»: la richiesta dall'app con due farmaci, «Prepara con l’IA»; poi «le solite medicine» e la richiesta allo sportello «Le solite terapie del mese, grazie»; poi l'impegnativa con il referto allegato, «Leggi il referto»; D462
- **Che cosa guardare**: le terapie proposte sono quelle che il paziente chiede? Scrivere richieste come le scrivono i pazienti, con i nomi dei farmaci sbagliati o abbreviati, più farmaci in un messaggio, «le solite»: che cosa trova e che cosa no. Le terapie che la segreteria non può preparare dicono perché. «Prepara le ricette per il medico»: la richiesta passa al medico e le ricette sono in «Ricette», da firmare. «Leggi il referto»: i valori arrivano negli esami, da controllare, e «Torna alla richiesta» riporta alla richiesta. Servirebbe anche per le impegnative?

### G70 · Le impegnative dal pulsante dell'IA

- **Chi**: la dottoressa e la segreteria
- **Dove**: nella dimostrazione, «Richieste»: l'impegnativa con il referto allegato, «Prepara con l’IA»; D464
- **Che cosa guardare**: le visite e gli esami proposti sono quelli già prescritti al paziente che la richiesta nomina, o con «per ripeterli» quelli dell'ultima volta? Scrivere richieste come le scrivono i pazienti («gli esami del sangue di sempre», «la visita dal cardiologo»): che cosa trova e che cosa no. La segreteria: «Passa le voci al medico», la richiesta passa al medico. Il medico: «Metti nella ricetta specialistica», la ricetta si apre con le voci, da controllare e firmare; «Torna alla richiesta». Mai visite o esami nuovi.

### G71 · Le istruzioni del programma

- **Chi**: Simone, la dottoressa e la segreteria
- **Dove**: nella dimostrazione, il «?» accanto al titolo di ogni pagina; «Aiuto» nel menu con il proprio nome; D465
- **Che cosa guardare**: i capitoli dicono le cose come le fate voi, con le parole giuste? Manca un capitolo o un passo che serve? In «Pazienti», «Richieste», «Agenda», «Oggi» e «Nuova ricetta», il «?» e poi «Mostrami come si fa»: la cornice, il puntatore, il testo che si scrive da solo; «Avanti», «Indietro», «Pausa». È chiaro? Altre visite guidate da fare? «Scarica le istruzioni in PDF»: si legge bene stampato? Nella dimostrazione il PDF esce senza le schermate, che ci sono nel programma vero.

### G72 · Gli esami nella ricerca dei pazienti

- **Chi**: la dottoressa
- **Dove**: nella dimostrazione, Archivio › «Apri la ricerca dei pazienti», riquadro «Esami di laboratorio»; D466
- **Che cosa guardare**: cercare i pazienti con un esame negli ultimi mesi, per codice LOINC («Cerca l’esame nel dizionario LOINC») o per nome come sul referto («glicata»); con l’ultimo valore fra due valori e l’unità del referto; e quelli senza un esame negli ultimi mesi. I trovati sono quelli giusti? I risultati scritti senza il codice LOINC si trovano solo con il nome: va bene così?

### G73 · La sintesi della valutazione sanitaria dell’UVG

- **Chi**: la dottoressa
- **Dove**: nella dimostrazione, nella cartella di un paziente, «Scale e punteggi», scala «Sintesi della valutazione sanitaria (UVG)»; D467
- **Che cosa guardare**: le sei voci con le fasce e i punti come nella sintesi della scheda B2 della Cartella Geriatrica (D.D. 381/2016, pagina 38), l’area dei disturbi del comportamento con i disturbi B e C; si sceglie la fascia di ogni scala compilata sulla scheda della Regione, si scrive il totale (da 0 a 14) e si registra. Barthel, IADL, SPMSQ e D.M.I. non sono moduli del programma: si compilano sulla carta della Regione, o lo studio li aggiunge fra le sue scale (G74).

### G74 · Le scale dello studio

- **Chi**: la dottoressa
- **Dove**: nella dimostrazione, Strumenti › «Scale dello studio», poi nella cartella di un paziente, «Scale e punteggi»; D468
- **Che cosa guardare**: la scala d’esempio della dimostrazione; con «Aggiungi una scala» si incolla il testo di una scala che lo studio usa (per esempio il Barthel o la IADL dalla Cartella Geriatrica della Regione) e si guarda l’anteprima: voci, risposte e punti come nella fonte, totale «da … a …». Dove l’anteprima sbaglia, si corregge il testo. Con la dichiarazione dello studio la scala si aggiunge e si compila dalla cartella come le altre; «Versione nuova» e «Ritira». Dire se il testo incollato dal PDF si legge bene o quanto c’è da correggere a mano.

### G75 · L'intervallo previsto sotto i campi

- **Chi**: la dottoressa
- **Dove**: nella dimostrazione, «Richieste»: l'impegnativa con il referto allegato, «Prepara con l’IA», «Leggi il referto»; poi, nella cartella di un paziente, il referto nuovo negli «Esami» e i «Parametri»; D470
- **Che cosa guardare**: sotto ogni esame l'intervallo del referto e, per glucosio, LDL, emoglobina glicata e filtrato glomerulare, la scheda della linea guida con le fasce, uguale per ogni paziente; il valore del paziente non va sulla scheda. I campi «Min.» e «Max.»; con un solo limite «min. 40 mg/dl» o «max. 130 mg/dl». Nei «Parametri», sotto i campi, le classi della pressione dell'ESH 2023 e del BMI dell'OMS. Si legge bene? Per gli altri esami (emocromo, creatinina, colesterolo totale, HDL, trigliceridi, transaminasi) resta l'intervallo del laboratorio: serve una scheda, e con quale fonte?

### G76 · Gli allegati dall'app: da analizzare dal medico o chiusi con i dati in cartella

- **Chi**: la dottoressa e la segreteria
- **Dove**: nella dimostrazione, «Richieste» e «Oggi»; D471, cambiata con D472 (se l'esito c'è già, va rifatta)
- **Che cosa guardare**: con la segreteria, la richiesta con gli esami del sangue allegati: «Allegati senza la scelta» sulla scheda e «Senza la scelta» accanto all'allegato, con i due pulsanti, nessuno già scelto. «Trattata» non chiude finché manca la scelta. «Chiudi con i dati in cartella» senza dati in cartella risponde di no; con «Metti sulla voce» (per esempio sull'esame prescritto) va. Con «Da analizzare dal medico», in «Oggi» la riga «Richieste con allegati da analizzare dal medico»; la segreteria non può togliere il segno. Con il medico, «Leggi il referto», poi «Registra il referto» e «Torna alla richiesta»: l'allegato risulta «nella cartella, fra i referti»; oppure, sul segno, «Dati in cartella» o «Analizzato». Le due strade sono quelle giuste? Serve altro perché un referto non sfugga al medico?

### G77 · I documenti sulle voci da analizzare dal medico

- **Chi**: la dottoressa e la segreteria
- **Dove**: nella dimostrazione, in una cartella, gli allegati di un farmaco, di una visita o di un esame, e «Oggi»; D472
- **Che cosa guardare**: con la segreteria, si allega un PDF a una voce (da file, dal telefono o dallo scanner simulato): prima di allegarlo il programma chiede la scelta, senza preselezione, e nulla parte prima. Con «Da analizzare dal medico» l'allegato porta il segno, con chi e quando; la segreteria non ha i pulsanti per toglierlo. Con il medico, in «Oggi», «Documenti da analizzare dal medico» porta alla voce; «Dati in cartella» o «Analizzato» tolgono il segno, e accanto resta chi l'ha tolto e quando. Con «Chiudi con i dati in cartella» il documento non porta il segno. Le parole sono chiare?

### G78 · Le frasi del refertante

- **Chi**: la dottoressa e la segreteria
- **Dove**: nella dimostrazione, Strumenti › «Frasi del refertante» e «Richieste»; D473, D476
- **Che cosa guardare**: con il medico titolare, in Strumenti, all'inizio nessuna parola: il programma non ne propone. Scrivere una parola o un'espressione per riga, per esempio quelle con cui il refertante chiede l'intervento del medico, e salvarle. Con la segreteria, nella richiesta con gli esami del sangue allegati, accanto alla scelta, «Frasi del refertante»: le frasi del referto che contengono le parole, copiate tali e quali, nell'ordine del documento, con le parole trovate; nessun colore e nessuna scelta già fatta. Le frasi trovate sono quelle che servono? Le parole che usate per riconoscere un referto da far vedere al medico si trovano così?

### G79 · Le schede di emoglobina, lipidi e ALT

- **Chi**: la dottoressa
- **Dove**: nella dimostrazione, «Richieste»: la richiesta con gli esami del sangue allegati, «Prepara con l’IA», «Leggi il referto»; poi, in una cartella, «Risultati degli esami»; D478
- **Che cosa guardare**: sotto l'emoglobina le due schede dell'OMS, donne e uomini dai 15 ai 65 anni, tutte e due per ogni paziente; sotto colesterolo totale, HDL e trigliceridi le schede dell'ISS e, per HDL e trigliceridi, della Nota 13; sotto l'ALT la scheda della linea guida europea, con soglie più basse dei limiti di molti laboratori. Accanto alle schede la frase: l'intervallo di riferimento dipende dal metodo e dal laboratorio, vale quello del referto. Per globuli bianchi, piastrine, creatinina e AST resta solo l'intervallo del referto. Si legge bene? Le soglie dell'ALT accanto al limite del referto confondono?

### G80 · La chat interna

- **Chi**: Simone e la dottoressa
- **Dove**: nella dimostrazione, su qualsiasi pagina, il pulsante tondo con il fumetto in basso a destra; D479
- **Che cosa guardare**: il numero giallo dei messaggi non letti; la finestra sopra la pagina, che resta visibile e si usa; la finestra che si apre piccola, «Ingrandisci la chat» che la allarga, «Riduci la chat» ed Esc. Nella conversazione con la collega: i propri messaggi a destra, in blu più scuro, quelli della collega a sinistra, in blu più chiaro; un messaggio con Invio (Maiuscolo e Invio va a capo), un file allegato, un paziente menzionato con «Menziona un paziente», un pulsante solo, che con una cartella aperta mostra per primo il suo paziente; «Modifica» e «Ritira» per 2 minuti, poi spariscono; la collega risponde dopo qualche secondo. Nella conversazione con il medico dell'AFT, la sua paziente che ha dato il consenso e «Consulta nell'AFT». «Suono e notifiche». Si legge bene? La finestra copre qualcosa che serve mentre si lavora? Bastano 10 giorni?

## Parte 2 · Contenuti da controllare

Per la dottoressa, o per chi lei indica. Una trascrizione entra nel programma solo quando una persona diversa da chi l'ha scritta l'ha confrontata con l'atto e ha scritto il suo nome in «controllato da» (A8).

### K1 · Regole di prescrizione

- **Chi**: la dottoressa, con un consulente per i riferimenti normativi
- **Dove**: `docs/regole.md`
- **Che cosa guardare**: le 33 regole (la R12 fuori perimetro), con i valori e le fonti: oggi «Validata: no». In particolare le «Scelte da guardare»: come si contano i giorni di validità, con il termine nazionale di 180 giorni per la ricetta specialistica quando la regione non ne dà uno suo (R1, DM 7/8/2026), e la ricetta dei presidi, di cui R1 non controlla il termine perché nessuna fonte letta lo dà (D345), le confezioni per ricetta (R2–R4, R30, R31), la R8 fuori dalle classi A e H (D261), il principio attivo (R13), il delegato (R16), l'esenzione senza l'elenco delle prestazioni, che la regola segnala senza fermare la ricetta (R17), lo stato del paziente (R19, R20), carenze e confezioni sospese (R21, R22), la nota AIFA abolita o che l'elenco delle note AIFA non ha (R26: gli elenchi letti il 3/12/2026), le branche della ricetta specialistica, con le visite della categoria «Altre» e le voci in più branche (R25, R27), e i cicli di medicina fisica e riabilitazione: tre per ricetta, fino a sei solo per le condizioni del decreto del 20/10/1998, che il programma chiede come motivo (R28, R29; se il decreto si applica ancora è da confermare). Aggiunta il 9/12/2026: la tutela della maternità (R32, D425), con i codici del pacchetto del Piemonte e le prestazioni del padre biologico scelte dal produttore. Aggiunta il 10/12/2026: la ricetta bianca elettronica (R33, D447), con i regimi di fornitura dell'anagrafica AIFA che la regola usa.

### K2 · Diagnosi ICD-9-CM

- **Chi**: la dottoressa o chi lei indica
- **Dove**: `docs/icd9cm.md`
- **Che cosa guardare**: la trascrizione della versione italiana 2007 e delle aggiunte COVID-19, con ciò che è diverso dal PDF; l'indice alfabetico del manuale (D455): 75.150 voci, con le tabelle dell'ipertensione e delle neoplasie colonna per colonna e i due refusi corretti; l'elenco delle sigle (D459): 12 righe, ognuna con la citazione sulla pagina della fonte e la voce dell'indice con il codice, e se servono sigle che mancano.

### K3 · Catalogo regionale delle prestazioni

- **Chi**: la dottoressa, con l'ASL
- **Dove**: `docs/catalogo-regionale.md`
- **Che cosa guardare**: la D.D. 590/2026 e le modifiche della D.D. 710/2026 trascritte dai PDF. Con l'ASL anche le tariffe di quattro prime visite (odontostomatologica, oncologica, otorinolaringoiatrica, pneumologica) diverse da quelle nazionali per la stessa visita, e la RM 88.91.U con l'anestesia che il catalogo non ha (`docs/catalogo-regionale.md`, «Tariffe confrontate con i decreti nazionali»).

### K4 · Allegati del DPCM LEA

- **Chi**: la dottoressa o chi lei indica
- **Dove**: `docs/banche-dati.md`, sezioni sulle esenzioni e sui presidi del DPCM LEA, «Terza parte dell'allegato 8», «Allegati 4A, 9 e 10 dei LEA» e «Ripasso delle fonti dei LEA»
- **Che cosa guardare**: allegati 8 e 7 (esenzioni), con le due differenze di scrittura rispetto ai decreti del 2026 (D236); allegato 3 (30 voci di presidi, D218); allegato 2 (87 ausili monouso, con quantità e intestazioni, D238); i dieci PDF della pagina del Ministero letti e senza dati per il programma, con il motivo di ognuno: se uno serve al medico di famiglia, si trascrive (D327). Aggiunta il 3/12/2026: la terza parte dell'allegato 8 (D338), le 966 prestazioni delle 66 malattie e condizioni, trascritte dal PDF e confrontate con i decreti del 2026; con un campione di voci contro il PDF, la lettura delle condizioni, le incoerenze lasciate come stampate, i simboli H e R, le visite di controllo scritte in modo diverso e le due correzioni. La R17 la usa dalle regole 2026-12-03.5. Aggiunta il 4/12/2026: gli allegati 4A, 9 e 10 (D350), in «Farmaci e prestazioni», scheda «Allegati dei LEA», e il 4A nella ricetta sotto la nota 29 (per esempio con 88.99.3); un campione di voci contro i tre PDF, i gruppi dell'allegato 9, i periodi dell'allegato 10 e la correzione di 91.23.7 in 91.23.F. Aggiunta l'8/12/2026 (D415): dal 30/10/2026 l'allegato 9 è l'allegato F del DM 3/8/2026, con quattro descrizioni cambiate, come stampate (fra cui il 691, «Dermatite seborroica non specificata»), e l'allegato 10 vale da quella data; si guarda la scheda a una data prima e a una dopo.

### K5 · Medicazioni avanzate

- **Chi**: la dottoressa
- **Dove**: «Presidi», voci del gruppo 04.49 dell'allegato 2
- **Che cosa guardare**: quali voci la dottoressa considera medicazioni avanzate (D238). I 6 mesi del vademecum della Regione: per ogni prescrizione del medico di famiglia, come fa oggi il programma, o dalla prima dello specialista; Simone ha detto «Lo verifichiamo noi» (D240).

### K6 · Prestazioni aggiuntive

- **Chi**: la dottoressa
- **Dove**: `docs/ppip.md`
- **Che cosa guardare**: le 17 voci trascritte dall'ACN e dall'AIR; come manda oggi la distinta all'ASL (con il CSV e poi «Consegnata all'ASL fuori dal programma», o in un altro modo, D232).

### K7 · Modelli dei certificati

- **Chi**: la dottoressa
- **Dove**: «Strumenti › Modelli dei certificati»
- **Che cosa guardare**: sportivo non agonistico e porto d'armi dagli atti ufficiali; il certificato anamnestico per la patente, proposto e segnato «da verificare» con la sua base di legge (D158, D160); il Mod. 500 – Medico dell'INAIL, che si stampa sul PDF ufficiale: le parole dei campi sullo schermo e le note per il medico, prese dalla circolare INAIL n. 6/2021 e dal modulo (D321); nello sportivo non agonistico la nota sui bambini da 0 a 6 anni, dal decreto del 28/2/2018 (D344); per gli studi del Piemonte il modulo di consenso informato alle vaccinazioni della D.D. 579/2026, con le note per il medico sulla piattaforma della Regione (D347); per gli studi del Piemonte la tabella dei dispositivi del modello avanzato per l'assorbenza, trascritta dall'immagine del modulo con i massimi per classe della tabella 3 della D.G.R. 22-6627/2023 (`packages/regions/piemonte/data/moduli/assorbenza-dispositivi.csv`, D458).

### K8 · Testi delle variazioni e dei registri AIFA

- **Chi**: la dottoressa
- **Dove**: «Oggi», scheda della terapia, «Farmaci e prestazioni»
- **Che cosa guardare**: le frasi delle variazioni AIFA sui farmaci in terapia (confezione sospesa, classe cambiata, uscita dall'anagrafica) e dei registri e piani terapeutici: dicono il necessario, senza consigli clinici?

### K9 · Tabelle RAO

- **Chi**: la dottoressa, con l'ASL
- **Dove**: `docs/rao.md`
- **Che cosa guardare**:
  - le 77 tabelle del manuale di AGENAS (un campione) e le tabelle delle D.D. 973/2019 e 259/2019 della Regione Piemonte (tutte), trascritte dai PDF;
  - gli otto codici del manuale corretti con l'allegato 4;
  - gli inizi di descrizione che legano le tabelle al catalogo;
  - quale tabella vale oggi in Piemonte, e con quali attese: le determine dicono 180 giorni per la classe P, il manuale 120.

### K10 · Contatti per il SIAP

- **Chi**: la dottoressa
- **Dove**: `docs/siap.md`, «Il contatto nel programma», e la decisione D291
- **Che cosa guardare**:
  - le corrispondenze delle 17 prestazioni aggiuntive con i dettagli del Ministero;
  - la tipologia di accesso dall'appuntamento del giorno;
  - lo stato del problema da «quesito aperto», dallo stato «sospetto» e da «cronica»;
  - i presidi come «Prescrizioni di specialistica, altro»;
  - le visite riconosciute dalla descrizione della prestazione, i vaccini stagionali dal nome o dalla campagna;
  - la scelta del medico, che da sola non fa un contatto.

### K11 · Elenco delle malattie professionali (art. 139)

- **Chi**: la dottoressa, o chi lei indica
- **Dove**: `docs/banche-dati.md`, «Elenco delle malattie professionali (art. 139)»
- **Che cosa guardare**:
  - le 380 righe della trascrizione con le pagine 22–36 del PDF della Gazzetta n. 10 del 13/01/2024 (DM 15/11/2023);
  - i codici che la Gazzetta non stampa, composti da lista, gruppo e numero dell'agente (I.1.26, I.1.27, I.1.52, I.6.15);
  - le righe dell'agente 42 della lista II, gruppo 6, con i codici II.6.43. e I.6.14. come stampati;
  - le lavorazioni del gruppo 2 della lista I, i titoli e le sezioni, la nota (°) della lista II, gruppo 7.

### K12 · Cure domiciliari

- **Chi**: la dottoressa
- **Dove**: `docs/rendicontazione.md`, «Il catalogo delle cure domiciliari»
- **Che cosa guardare**: le voci e i compensi trascritti dall'ACN 2022-2024 (allegati 8 e 9: accesso ADI e ADP a 18,90 euro, riepilogo al Distretto entro il giorno 10 del mese dopo) e dall'AIR 2024 del Piemonte (art. 35: attivazione e dimissione dell'ADI a 75 euro, accesso a 27 euro; norma finale 12: scheda dell'ADP-PID a 75 euro, visita a 40 euro); che l'accesso ADI dell'AIR prenda il posto di quello dell'ACN (D353).

### K13 · Categorie della vaccinazione antinfluenzale

- **Chi**: la dottoressa
- **Dove**: `docs/rendicontazione.md`, «Vaccinati antinfluenzali»
- **Che cosa guardare**: le 29 categorie trascritte dalla Tabella 2 della circolare del Ministero per la stagione 2026-2027, con le patologie a)–l) una per una; il personale scolastico aggiunto dalla pagina della Regione; che cosa chiede l'accordo (AIR 2024, art. 37, punto 7) (D354).

### K14 · Indicatori del governo clinico

- **Chi**: la dottoressa
- **Dove**: `docs/governo-clinico.md`, «Indicatori» e «Chi si conta»
- **Che cosa guardare**: gli indicatori nazionali (vaccinati di 65 anni e più con gli obiettivi della circolare; completezza della cartella con i 18 anni e i 24 mesi scelti dal programma) e quelli del Piemonte dall'AIR 2024 (categoria dei vaccinati, diabete 250 e scompenso 428 dall'allegato 8 del DPCM LEA); chi si conta: assistiti con una scelta in corso, anche temporanea, problemi aperti senza i sospetti, voci riservate contate come numeri (D361, D362).

### K15 · LAP della gestione integrata del diabete

- **Chi**: la dottoressa, o chi lei indica
- **Dove**: `docs/governo-clinico.md`, «Gestione integrata del diabete»; il file `packages/regions/piemonte/data/governo-clinico/gestione-integrata-diabete.json`
- **Che cosa guardare**: la trascrizione dell'allegato D dell'accordo del 2008 (Bollettino n. 45 del 6/11/2008, pagine 39–49): le undici soglie LAP, gli standard nazionali, i punti, le fasce e gli importi; i codici ICD-9-CM e LOINC scelti per chi si conta e per gli esami; il periodo e il giorno dei dati della dichiarazione. Chi controlla scrive il suo nome in «controllato da» (D365).

### K16 · Scale e punteggi e classi del BMI

- **Chi**: la dottoressa, o chi lei indica
- **Dove**: `docs/provenienze.md`, «Fonti delle scale e dei punteggi»; i file in `packages/reference/data/scale/` e `packages/reference/data/tabelle-fonti/bmi-oms.json`; la pagina «Scale e punteggi» accanto al documento della fonte
- **Che cosa guardare**: per ogni scala (CHA₂DS₂-VASc, CHA₂DS₂-VA, HAS-BLED, GDS a 15 domande; ADL e IADL non sono più nel catalogo, D468) le voci, le risposte e i punti, le istruzioni, la tabella e le note della fonte, confrontate con il documento; la risposta con 0 punti delle voci a più righe, scritta da noi («Meno di 65 anni»); nella tabella 2 della Nota 97 il punteggio 5, stampato «12.56 (14.35-16.24)»; il testo italiano della GDS, letto da due immagini; le classi del BMI dell'OMS con i nomi italiani di EpiCentro. Chi controlla scrive il suo nome in «controllato da» (D390).

### K17 · Collegamenti alla scheda tecnica e al foglio illustrativo

- **Chi**: la dottoressa, o chi lei indica
- **Dove**: la ricetta o la terapia con alcuni farmaci di uso comune, generici e di marca; `docs/decisioni.md`, D391
- **Che cosa guardare**: a campione, che ogni collegamento apra la scheda tecnica e il foglio illustrativo del farmaco giusto, in vigore; per alcuni omeopatici l’AIFA risponde «Stampato RCP/FI non disponibile» (D391).

### K18 · Avviso sotto la riga con il valore fuori dal suo intervallo

- **Chi**: la dottoressa, o chi lei indica
- **Dove**: utente `medico`: «Scale e punteggi», la CHA₂DS₂-VASc della Nota 97, la tabella accanto al modulo; il testo della Nota 97 sul sito dell’AIFA
- **Che cosa guardare**: che la riga con l’avviso sia scritta come nella Nota 97 (12,56, con intervallo 14,35–16,24): il programma non corregge il valore e dice solo che è fuori dall’intervallo che la fonte stessa gli dà. Se nella Nota 97 il valore è diverso, è da correggere nei dati della scala (D394).

### K19 · Elenchi delle regole sulle confezioni

- **Chi**: la dottoressa, o chi lei indica
- **Dove**: `docs/regole.md`, versione 2026-12-08.1 (R3, R8, R23, R30, R31); i dati in `packages/rules/data/regole-2026-12-08-1.json`
- **Che cosa guardare**: le 18 forme «solo per infusione» della R3; le sostanze dell’allegato III-bis della R23, con le forme sublinguali del sufentanil; i due regimi di fornitura che la R8 ferma; i testi delle regole. Se una forma o una sostanza manca o è di troppo, si corregge nei dati delle regole (D402, D403).

### K20 · Elenco delle malattie infettive (allegato A)

- **Chi**: la dottoressa, o chi lei indica
- **Dove**: `packages/reference/data/trascrizioni/malattie-infettive/dm-2026-08-07-allegato-a.csv`; la Gazzetta Ufficiale n. 252 del 29/10/2026, pagine 19–21 (21–23 del PDF), e le specifiche PREMAL v1.15 del Ministero della Salute, pagine 142–146; `docs/banche-dati.md`, «Malattie infettive sottoposte a sorveglianza (PREMAL)»
- **Che cosa guardare**: le 80 malattie confrontate con la tabella del decreto (nome e codice ICD-9-CM) e con quella delle specifiche (codice PREMAL, nome nel sistema e allerta sanitaria, 33 malattie). Poi il nome in «controllato da» (A8): finché manca, nel programma la malattia si scrive fuori elenco, con l'allerta scelta dal medico (D426).

### K21 · Documentazione del certificato introduttivo (DM 94/2025)

- **Chi**: la dottoressa, o chi lei indica
- **Dove**: `packages/reference/data/trascrizioni/documentazione-disabilita/dm-2025-04-10-94.csv`; la Gazzetta Ufficiale n. 147 del 27/6/2025, pagine 16–17, 35 e 54 (18–19, 37 e 56 del PDF); `docs/banche-dati.md`, «Documentazione del certificato introduttivo (DM 94/2025)»
- **Che cosa guardare**: le 45 voci confrontate con i punti 2.1 e 2.2 delle tre parti (diabete mellito di tipo 2, disturbo dello spettro autistico, sclerosi multipla), con i livelli delle voci annidate; le categorie ICD-9-CM che il programma usa per riconoscere la patologia (250 senza il tipo I, 299, 340) vanno bene? Poi il nome in «controllato da» (A8): finché manca, il programma non mostra la documentazione (D427).

### K22 · Schede delle linee guida accanto agli esami

- **Chi**: la dottoressa, o chi lei indica
- **Dove**: `packages/reference/data/schede-linee-guida/`; le fonti in `docs/provenienze.md` (Nota 13 dell'AIFA, linea guida SID-AMD del 2025, pagina «Diabete» di EpiCentro dell'ISS, KDIGO 2024, ESH 2023); nel programma, aperto un esame in «Risultati degli esami»; D445
- **Che cosa guardare**: valori, nomi e note di ogni scheda confrontati con la fonte; i limiti che il medico può scegliere (LDL, emoglobina glicata, glicemia a digiuno, filtrato) sono quelli giusti? Gli esami a cui va ogni scheda (codici LOINC e parole del nome): manca un modo in cui i laboratori dello studio scrivono questi esami? Poi il nome in «controllato da».

### K23 · Fonti di «Cerca nelle fonti»

- **Chi**: la dottoressa, o chi lei indica
- **Dove**: `packages/reference/data/fonti-ricerca/`: `rcp-sezioni.json`, le 18 sezioni dell'allegato 2 del D.Lgs. 219/2006 su Normattiva; `snlg-concluse.json`, le 149 linee guida concluse della pagina dell'ISS; le fonti in `docs/provenienze.md`; D460
- **Che cosa guardare**: i titoli delle sezioni sono quelli dell'allegato? Le parole che portano a ogni sezione (per esempio «gravidanza» alla 4.6, «guidare» alla 4.7) sono quelle giuste, e ne mancano? Le 149 linee guida hanno titolo, produttore, date e indirizzo come nella pagina dell'ISS? Cinque titoli e sei produttori sono tagliati anche nella pagina.

### K24 · Schede di emoglobina, lipidi e ALT

- **Chi**: la dottoressa, o chi lei indica
- **Dove**: `packages/reference/data/schede-linee-guida/`: le quattro schede dell'emoglobina (donne, uomini e, da D480, gravidanza nel primo e terzo trimestre e nel secondo), `colesterolo-totale-iss`, `hdl-iss`, `hdl-nota13`, `trigliceridi-iss`, `trigliceridi-nota13` e `alt-easl-2024`; le fonti in `docs/provenienze.md` (OMS 2024, tabella 3; Progetto Cuore ed EpiCentro dell'ISS; Nota 13 dell'AIFA, pagine 2, 3, 5, 7 e 8; linea guida EASL, EASD ed EASO del 2024, pagina 496); D478
- **Che cosa guardare**: valori, nomi e note di ogni scheda confrontati con la fonte; i g/dL dell'emoglobina (i g/L dell'OMS divisi per 10); i limiti che il medico può scegliere. Gli esami a cui va ogni scheda: i codici LOINC (per l'emoglobina solo sangue e sangue venoso) e le parole del nome, con quelle escluse (glicata, indici dei globuli rossi e capillare per l'emoglobina; HDL, LDL ed esteri per il colesterolo totale; AST per l'ALT): manca un modo in cui i laboratori dello studio li scrivono? Poi il nome in «controllato da».

## Parte 3 · Decisioni e materiali di Simone

### M1 · Consulente privacy

- **Chi**: Simone
- **Dove**: `docs/certificati.md`, `docs/ruoli-permessi.md`, `docs/amministrazione.md`
- **Che cosa guardare**: l'email al datore di lavoro con nome e cognome (D108); ciò che vede la segreteria; le soglie degli avvisi sugli accessi anomali, oggi vuote (linee guida del Garante sul dossier sanitario).

### M2 · Confine con il dispositivo medico

- **Chi**: Simone, senza consulente esterno (D294)
- **Dove**: `docs/dispositivo-medico.md`
- **Che cosa guardare**: che il programma resti fuori dai dispositivi medici, con le scelte prudenti: controlli solo formali, nessun suggerimento, niente elenchi di pazienti da richiamare, i valori dei referti senza giudizio, tranne il segno del valore fuori dall'intervallo stampato sul referto (D369).

### M3 · Avvocato

- **Chi**: Simone
- **Dove**: —
- **Che cosa guardare**: la revisione prima del lancio: contratti, condizioni d'uso, responsabilità.

### M4 · File d'esempio del programma di oggi

- **Chi**: Simone
- **Dove**: «Strumenti › Importazione»
- **Che cosa guardare**: un file d'esportazione del programma che lo studio usa oggi, senza dati veri, per provare l'importazione su un caso reale; e un Profilo Sanitario Sintetico in CDA2 di un paziente inventato scritto da quel programma, se lo scrive (D322).

### M5 · Banca dati farmaci con licenza

- **Chi**: Simone
- **Dove**: `docs/banche-dati.md`
- **Che cosa guardare**: per esempio Farmadati: note AIFA per AIC e i fatti che oggi non sono noti (R3, R4, R8, R11).

### M6 · Servizi per il lancio

- **Chi**: Simone
- **Dove**: —
- **Che cosa guardare**: il fornitore vero di email e SMS; dove ospitare il servizio, nell'UE, con i salvataggi cifrati (D166).

### M7 · Versioni e prodotti

- **Chi**: Simone
- **Dove**: —
- **Che cosa guardare**: Ready! e la versione «Full» (D78), poi l'Agenda. Il collegamento fra i server è fatto con un simulatore di Ready! (D451); la prova con l'app vera resta al primo studio. La regola 7 e Ready! (D456): domanda della fermata.

### M8 · Condizioni d'uso delle fonti

- **Chi**: Simone
- **Dove**: `docs/provenienze.md`
- **Che cosa guardare**: le condizioni d'uso di ogni banca dati pubblica, da scrivere prima del lancio; la licenza dei file ufficiali del Ministero per il Fascicolo (D131); le condizioni dell'ISTAT. Le fonti delle schede delle linee guida sono chiuse da noi, senza lettere agli enti (D454): le soglie si riportano con la citazione, i passi solo dagli atti ufficiali; la glicata nella diagnosi ha la sua fonte, il rapporto dell'OMS del 2011 (D453).

## Parte 4 · Dagli enti

Quando arrivano le risposte, ogni voce diventa lavoro da fare qui, con le sue prove. Contatto del CSI per le applicazioni sanitarie della Regione: 011 3168050, sanita.regione@csi.it.

### E1 · SAR (SIRPED) e Sistema TS

- **Chi**: Simone, con la Regione e il CSI
- **Dove**: `docs/ricetta.md`, «Da completare»
- **Che cosa guardare**: specifiche e credenziali di collaudo, piano di test della Regione; registrazione del programma e censimento dei medici (D103). Con queste: stato di erogazione, controlli formali (R10), formato dell'NRE, ricetta rossa, frasi e validità sul promemoria.
- **Quando**: dopo l'integrazione: quando arrivano specifiche e credenziali del SAR (D262)

### E2 · AURA vera

- **Chi**: Simone, con il CSI
- **Dove**: `docs/aura.md`
- **Che cosa guardare**: servizio, campi, codici degli eventi e credenziali, chiesti con la PEC del 19/11/2026. Oggi AURA è un simulatore.
- **Quando**: dopo l'integrazione: quando arriva AURA vera (D262)

### E3 · Certificati INPS veri

- **Chi**: Simone
- **Dove**: `docs/certificati.md`, `docs/credenziali.md`
- **Che cosa guardare**: le credenziali del Sistema TS per l'invio vero (D100–D103); i controlli dei codici della regione e dell'ASL del medico (221–223) sul servizio vero; email e SMS veri al lavoratore; un certificato su carta stampato, firmato e timbrato, accettato dall'INPS e dal datore di lavoro senza richieste (D325).

### E4 · Fascicolo Sanitario Elettronico

- **Chi**: Simone, con la Regione e il CSI
- **Dove**: `docs/fse.md`
- **Che cosa guardare**: accreditamento del programma e valori delle tabelle (D133); il modulo di accesso semplificato del CSI con l'autenticazione forte (D220, D223).

### E5 · SPID e CIE

- **Chi**: Simone
- **Dove**: `docs/credenziali.md`
- **Che cosa guardare**: l'accreditamento come fornitore di servizi (D109). Fino ad allora SPID e CIE sono simulati e il ripristino delle credenziali con SPID o CIE resta spento.

### E6 · Prestazioni aggiuntive all'ASL

- **Chi**: Simone, con la Regione e l'ASL
- **Dove**: `docs/ppip.md`
- **Che cosa guardare**: canale e formato della distinta; il modulo regionale delle prestazioni multiple, e se nel frattempo l'ASL accetta quello stampato dalla distinta sullo schema dell'allegato S (D443); l'eventuale accordo aziendale; come l'ASL tratta una prestazione eseguita dopo la nuova scelta del paziente e prima di «Sposta» (D240).

### E7 · Presidi all'ASL

- **Chi**: Simone, con l'ASL
- **Dove**: `docs/interfaccia.md`, «Che cosa manca»
- **Che cosa guardare**: il modulo da consegnare all'ASL e i percorsi dematerializzati (D123).

### E8 · Certificato di infortunio vero all'INAIL

- **Chi**: la dottoressa, con Simone
- **Dove**: sito dell'INAIL, con le credenziali del medico; `docs/infortuni.md`
- **Che cosa guardare**: al primo infortunio vero, il file preparato dal programma caricato con l'«Invio tramite file»: l'esito del sito, il protocollo da riportare nel programma, il PDF del certificato che il sito dà, confrontato con la copia del programma. L'invio dal programma è la voce E9.
- **Quando**: al primo certificato di infortunio vero

### E9 · Certificato di infortunio dal programma, nel collaudo dell'INAIL

- **Chi**: Simone (adesione di SCRIPT al servizio dei gestionali dell'INAIL), poi la dottoressa
- **Dove**: ambiente di collaudo dell'INAIL e del Sistema TS, con le credenziali che l'INAIL dà a SCRIPT e quelle del medico; `docs/infortuni.md`
- **Che cosa guardare**: il codice del Sistema TS per l'INAIL che arriva per email; i profili del medico nel Token TS; un certificato di prova mandato dal programma, con il protocollo e la sede; un errore voluto, con il codice dell'INAIL detto in chiaro; il nome dell'intestazione della chiave dell'API e i nomi del tracciamento, che le fonti non scrivono tutte allo stesso modo; la scadenza del tracciamento (cinque minuti, scelta del programma) e il campo «loa», che c'è solo nella tabella dell'allegato (D319). Le prove con l'INAIL si fanno solo dopo la decisione di Simone sugli ambienti di prova, come per il Fascicolo.
- **Quando**: dopo l'adesione di SCRIPT al servizio

### E10 · Certificato di malattia professionale vero all'INAIL

- **Chi**: la dottoressa, con Simone
- **Dove**: servizio online «Certificati di malattia professionale» dell'INAIL, con le credenziali del medico; `docs/infortuni.md`
- **Che cosa guardare**: al primo certificato vero, il servizio compilato con la scheda del programma: l'ordine delle pagine e i nomi dei campi; quale elenco usano le tabelle del servizio (DM 11/12/2009 o DM 15/11/2023) e se i codici della scheda ci sono; il numero del certificato da riportare nel programma; la denuncia da scaricare (modello 92 bis) per l'ASL e l'Ispettorato. L'invio dal programma viene con le specifiche di CMP Gest, chieste all'INAIL con la mail del 2/12/2026 (D320).
- **Quando**: al primo certificato di malattia professionale vero

### E11 · Mod. 500 – Medico vero

- **Chi**: la dottoressa
- **Dove**: una stampante dello studio, poi la sede dell'INAIL con la domanda dell'assicurato; `docs/infortuni.md`
- **Che cosa guardare**: il Mod. 500 stampato dal programma su carta A4, con margini e caselle come il modulo; firmato a mano, allegato alla domanda dell'assicurato e accettato dalla sede dell'INAIL senza richieste (D321).
- **Quando**: al primo infortunio domestico vero

### E12 · Accessi a domicilio all'ASL e alla Regione

- **Chi**: Simone, con l'ASL e il CSI
- **Dove**: `docs/rendicontazione.md`, «Che cosa controllare»
- **Che cosa guardare**: come l'ASL vuole il riepilogo dell'ADI e dell'ADP (oggi il programma dà due CSV, «acn-riepilogo» e «registro-accessi»); con il CSI, il portale della Regione per l'ADP-PID, dove le visite si rendicontano una per una: un formato da aggiungere ai dati, o un invio da fare nel pacchetto del Piemonte (D353).

### E13 · Elenco dei vaccinati antinfluenzali alla Regione

- **Chi**: Simone, con l'ASL e il CSI
- **Dove**: `docs/rendicontazione.md`, «Che cosa controllare»
- **Che cosa guardare**: con il CSI, il nome del portale, il formato dell'elenco e i codici delle categorie che vuole (oggi il programma dà due CSV, «elenco-vaccinati» e «registro-vaccinazioni»): un formato da aggiungere ai dati, o un invio da fare nel pacchetto del Piemonte; con l'ASL, l'allegato «Nota informativa sulla vaccinazione antinfluenzale» della nota della Regione del 25/09/2026, la data a cui si contano i 64 anni e la voce delle prestazioni aggiuntive che paga la vaccinazione (D354).

### E14 · Obiettivi e criteri del governo clinico dall'ASL

- **Chi**: Simone, con l'ASL
- **Dove**: `docs/governo-clinico.md`, «Che cosa controllare»
- **Che cosa guardare**: gli obiettivi di processo e di risultato dell'AFT per l'anno, con i loro indicatori (AIR 2024, art. 16, c. 2); per lo screening, i criteri degli eleggibili, come si registra l'invio e come si sommano i casi delle fasce (art. 37, c. 6); i codici della BPCO e dell'osteoporosi (art. 17, c. 7); se l'ASL vuole i conteggi in un formato suo, oggi il CSV del programma (D361).

### E15 · Segnalazione vera all'ASL

- **Chi**: Simone, con l'ASL dello studio
- **Dove**: `docs/malattie-infettive.md`, «Da completare, non provato»
- **Che cosa guardare**: a chi la dottoressa manda le segnalazioni (il SISP dell'ASL), con quale mezzo (posta elettronica certificata, portale, fax) e se l'ASL accetta la scheda stampata dal programma; se la Regione dà ai medici un servizio per segnalare, da mettere nel pacchetto del Piemonte (D426).

### E16 · Certificato introduttivo vero all'INPS

- **Chi**: la dottoressa, con Simone
- **Dove**: il servizio online dell'INPS per i medici certificatori; `docs/invalidita-civile.md`, «Da completare, non provato»
- **Che cosa guardare**: un certificato vero compilato dalla scheda del programma: i campi e le voci dei menu sono gli stessi («in qualità di», tipo di documento, «già invalido per cause di»)? Il numero dato dall'INPS si registra com'è? Il file XML per il caricamento dei dati non è in programma: se lo ZIP dell'«Area download» si scarica, si manda, e con le specifiche si decide allora (D435). Le schermate del servizio del 9/12/2026 confermano che con le due condizioni dei 70 anni il servizio passa al certificato di prima, e ne danno i campi (`docs/invalidita-civile.md`, «Il certificato di prima»): restano da vedere, nel certificato della riforma, «in qualità di», il tipo di documento e «già invalido per cause di». Nel certificato di prima (D436), compilato dalla scheda del programma: le parole delle voci, prese dal fac-simile «Mod. P» dell'INPS; se «non mi esprimo» per la deambulazione e gli atti quotidiani si può scegliere (nella schermata era in grigio); se i testi hanno un massimo. Con un certificato inviato, l'integrativo (anche di prima) nel servizio: i campi sono quelli della scheda del programma, e i dati copiati con «Copia» si incollano come sono? (D437)

## Parte 5 · Prove tecniche che restano

Le fa Claude quando c'è il materiale, o insieme allo studio.

### E17 · Certificato mod. SS3 vero all'INPS

- **Chi**: la dottoressa, con Simone
- **Dove**: il servizio online dell'INPS «Certificato SS3 - Istanza di invalidità»; `docs/invalidita-previdenziale.md`, «Da completare, non provato»
- **Che cosa guardare**: un certificato vero compilato dalla scheda del programma: i campi sono gli stessi, e quali sono le voci del menu «Documento»? Il numero dato dall'INPS si registra com'è (D428)?

### E18 · Scheda di morte vera e invio elettronico

- **Chi**: un medico che compila la scheda di morte, con Simone: la dottoressa non la compila (D434)
- **Dove**: il modello di carta dell'ISTAT, il comune e l'ASL; il sito del Sistema TS; `docs/scheda-di-morte.md`, «Il canale elettronico» e «Da completare, non provato»
- **Che cosa guardare**: una scheda vera ricopiata dalla stampa del programma sul modello di carta: i dati sono tutti e nell'ordine giusto? Quando l'ISTAT e il Sistema TS pubblicano le specifiche della certificazione elettronica (DM 1/4/2025, art. 9), l'invio dal programma si prepara con un simulatore e il canale si sceglie alla fermata (D430).

### T1 · Banche dati dal computer dello studio

- **Chi**: Simone, con Claude
- **Dove**: `sync/`
- **Che cosa guardare**: il primo giro di `sync/` dal computer dello studio, con le intestazioni ISTAT (D55, D56); due versioni vere dell'anagrafica AIFA una dopo l'altra.

### T2 · Stampa vera

- **Chi**: la dottoressa, con Claude
- **Dove**: le stampanti dello studio
- **Che cosa guardare**: il promemoria con l'OCR-A su A5 e su A4, anche con una ricetta lunga; i codici a barre letti in farmacia (D211, D217); la ricetta rossa sui moduli veri.

### T3 · Browser, tablet e lettori di schermo veri

- **Chi**: Simone e lo studio
- **Dove**: i computer e i tablet dello studio
- **Che cosa guardare**: Safari e Firefox veri (qui girano i loro motori nelle prove automatiche, D241); un tablet; un lettore di schermo.

### T4 · Servizio vero

- **Chi**: Claude, quando c'è dove ospitarlo (M6)
- **Dove**: il server
- **Che cosa guardare**: un riavvio vero di Postgres con il servizio acceso (D207); salvataggi e ripristino.

### T5 · Esportazione grande, reimportata a pezzi

- **Chi**: Claude, con un archivio di prova grande, prima della messa in produzione (D393)
- **Dove**: un browser vero, «Strumenti», «Importazione da altri programmi», con un’esportazione completa oltre il tetto di un file da importare, in JSON e in ZIP
- **Che cosa guardare**: i dati prima, poi i file degli allegati uno per volta, con l’avanzamento; una seconda importazione che riprende senza ripetere; il tempo e la memoria del browser. Lo ZIP di qualche GB si scarica e si reimporta, con il servizio e il browser che non crescono in memoria; il JSON oltre 400 MB chiede lo ZIP (D398, D441).

### T6 · Aggiornamento vero con una pagina aperta

- **Chi**: Claude, con il primo rilascio sul server (D393)
- **Dove**: il server, con due browser aperti sul programma, uno con un modulo a metà
- **Che cosa guardare**: dopo il rilascio, in pochi minuti la pagina dice «È disponibile una versione aggiornata del programma»; quella senza dati scritti si aggiorna da sola dopo un minuto senza attività, quella con il modulo a metà aspetta il cambio di pagina e lo dice; la pagina d’ingresso non resta nella memoria del browser. Un avviso di manutenzione scritto con il comando `avvisi` compare nelle pagine dal giorno scelto. (D406)

### T7 · La chat con più persone e nginx vero

- **Chi**: Claude, con il primo rilascio sul server (D393), poi con lo studio
- **Dove**: il server, con nginx davanti; tre browser aperti con tre utenti dello studio, uno su Windows e uno su Mac
- **Che cosa guardare**: un messaggio arriva agli altri in pochi secondi, senza ricaricare la pagina; il numero giallo e la presenza «collegato» sono giusti; con il permesso del browser arriva la notifica del sistema operativo quando il programma non è in primo piano, con chi scrive e dove ma senza il testo; il suono si sente e si spegne (D479)
