import { compareVersions, PROGRAM_VERSION, VERSION_PATTERN } from './release';

/**
 * Le «Novità» di un rilascio (D406): che cosa cambia per chi lavora, in parole semplici, dal
 * registro dei rilasci (`docs/rilasci.md`). Il registro tiene le aree toccate e l'impronta dei
 * moduli del Gateway; qui stanno le frasi che il programma mostra al primo accesso dopo
 * l'aggiornamento e nella pagina «Novità». Niente codici delle decisioni né percorsi del
 * programma (D323): una prova lo controlla.
 */
export interface ReleaseNotes {
  /** La versione, come nel registro dei rilasci. */
  version: string;
  /** Il giorno del rilascio nel registro, AAAA-MM-GG. */
  date: string;
  /** Che cosa cambia per chi lavora: frasi brevi, una per cambiamento. */
  items: readonly string[];
}

/**
 * Dal più vecchio al più nuovo. Le versioni fino alla 0.27.0 non hanno «Novità»: il programma non
 * era ancora in uso, e le loro aree toccate restano nel registro dei rilasci.
 */
export const RELEASE_NOTES: readonly ReleaseNotes[] = [
  {
    version: '0.28.0',
    date: '2026-12-08',
    items: [
      'Esami: il valore fuori dall’intervallo di riferimento del referto è segnato con un simbolo e una parola.',
      'Referti in PDF e scansionati: il programma legge i valori dal file e li propone; entrano in cartella solo dopo la conferma del medico. La segreteria può preparare la lettura.',
      'Ricetta: le visite e gli esami già prescritti si prescrivono di nuovo spuntando quelli che servono.',
      'Ricetta: dal farmaco si aprono la scheda tecnica e il foglio illustrativo dell’AIFA.',
      'Ricetta: controlli formali sul numero di confezioni previsto dalla legge e sui medicinali che non si vendono al pubblico, con i dati dei farmaci delle fonti aperte dell’AIFA.',
      'Allegati sulla singola voce (farmaci, visite ed esami); note e promemoria della terapia per quando stanno per finire le confezioni.',
      'Un documento finito nella cartella del paziente sbagliato si porta in quella giusta con «Sposta in un’altra cartella»; nella cartella sbagliata resta solo la traccia.',
      'Scale e punteggi come moduli che compila il medico, con la tabella del BMI della fonte.',
      'Promemoria del medico: tutti in un elenco, con lo spostamento della data.',
      'Ricerca dei pazienti con i criteri scritti dal medico; le ricerche si salvano, e i pazienti trovati si stampano o si scaricano in CSV.',
      'Importazione: le cartelle stampate da un altro programma (HTML, testo, Word, ODT, PDF anche scansionato, ZIP) si leggono e si smistano nelle sezioni della cartella; il farmaco scritto senza codice AIC è proposto dalla lista dell’AIFA e lo conferma il medico.',
      'Esportazione: la cartella si stampa anche in HTML, testo, Word e PDF; l’esportazione completa si fa con o senza i file degli allegati, e si reimporta anche in più parti.',
      'Aggiornamenti: una pagina aperta durante un aggiornamento avvisa che c’è una versione nuova e si aggiorna da sola quando non c’è lavoro in corso; al primo accesso dopo un aggiornamento queste «Novità» compaiono in «Oggi» e restano nella pagina «Novità»; manutenzioni e cambiamenti in arrivo sono annunciati nel programma.',
    ],
  },
  {
    version: '0.29.0',
    date: '2026-12-09',
    items: [
      'Cartella: si registrano gli screening oncologici, il lavoro con le esposizioni e il gruppo sanguigno.',
      'Cartella: le disposizioni anticipate di trattamento (DAT), con il fiduciario, e il consenso informato; fra i familiari, chi assiste il paziente e chi è incaricato di ricevere le informazioni. Le DAT si registrano solo per il paziente maggiorenne, come vuole la legge.',
      'Terapia anticoagulante orale: il diario dei controlli, con l’INR e da dove viene, le dosi di ogni giorno e il prossimo controllo scritti dal medico. Il programma non propone la dose.',
      'Glicemie del paziente: i valori del suo diario o del glucometro, scritti in una griglia per giorno e momento della giornata o letti dal file del glucometro, con il grafico e la tabella. Il programma non giudica i valori e non calcola medie.',
      'Allegati della voce: con «Scansiona con il telefono» il computer mostra un codice QR; il telefono fotografa le pagine e il documento arriva sul computer, da allegare con un nome o da scartare.',
      'Gestione integrata del diabete: nel cruscotto del governo clinico, la scheda dei pazienti con i campi del portale della Regione; i dati della cartella si riportano da soli, gli altri si scrivono a mano, con i controlli formali prima dell’invio. Il titolare sceglie i pazienti da mandare; restano l’elenco degli invii e il CSV. L’invio al portale si attiva quando la Regione ne dà le specifiche.',
      'Banche dati dei LEA: le prestazioni di assistenza termale e quelle per la tutela della maternità nelle versioni in vigore dal 30 ottobre 2026.',
      'Corretto: il primo testo scritto in una pagina poteva sparire se in quel momento arrivava una risposta del servizio.',
    ],
  },
  {
    version: '0.30.0',
    date: '2026-12-09',
    items: [
      'Ricetta specialistica: fra le esenzioni ci sono i codici per la tutela della maternità della regione dello studio; con quello della gravidanza si scrive la settimana in cui si esegue la prestazione.',
      'Il programma controlla che le prestazioni siano fra quelle previste per la fase della gravidanza o, con il codice preconcezionale, fra quelle in funzione preconcezionale; quello che non può verificare lo dice, o chiede un motivo.',
    ],
  },
  {
    version: '0.31.0',
    date: '2026-12-09',
    items: [
      'Segnalazione delle malattie infettive all’ASL: nella cartella, «Malattia infettiva», il modulo con l’elenco delle malattie del decreto del 7 agosto 2026; la scheda di segnalazione da mandare all’ASL e l’informativa per il paziente si stampano in PDF.',
      'Il programma calcola il termine, 12 ore per le malattie che generano allerta e 48 per le altre, e in «Oggi» ricorda le segnalazioni da inviare. L’invio si registra con il mezzo e il destinatario; dopo, la segnalazione non si modifica.',
    ],
  },
  {
    version: '0.32.0',
    date: '2026-12-09',
    items: [
      'Certificato medico introduttivo per l’INPS (riforma della disabilità): nella cartella, «Certificato introduttivo», il modulo con i passaggi del servizio dell’INPS e i dati proposti dalla cartella; i controlli dei campi obbligatori e la scheda in PDF per compilare il servizio.',
      'Con i codici del diabete di tipo 2, dell’autismo o della sclerosi multipla il programma mostra la documentazione da allegare del decreto 10 aprile 2025, n. 94. Il certificato si invia dal servizio dell’INPS; nel programma si registra il numero, e in «Oggi» si ricordano i certificati da inviare.',
    ],
  },
  {
    version: '0.33.0',
    date: '2026-12-09',
    items: [
      'Certificato medico mod. SS3 per l’INPS (invalidità e inabilità in ambito previdenziale): nella cartella, «Certificato SS3», il modulo con le sezioni del servizio dell’INPS e i dati proposti dalla cartella; i controlli dei campi obbligatori e la scheda in PDF per compilare il servizio.',
      'Il certificato si invia dal servizio dell’INPS; nel programma si registra il numero, e la scheda dice il giorno entro cui il paziente presenta la domanda, 90 giorni dopo l’invio. In «Oggi» si ricordano i certificati da inviare.',
    ],
  },
  {
    version: '0.33.1',
    date: '2026-12-09',
    items: [
      'Ricetta: i farmaci della ricetta che si scrive prendono i colori della legenda, come i farmaci prescritti: il tipo di terapia scelto sulla riga (cronica, ciclo con data di fine, al bisogno) e l’etichetta S o H.',
    ],
  },
  {
    version: '0.34.0',
    date: '2026-12-09',
    items: [
      'Scheda di morte dell’ISTAT: nella cartella, «Scheda di morte», la parte A del modello D4, o del D4bis nel primo anno di vita, con la persona presa dalla cartella; i controlli con le istruzioni dell’ISTAT e i dati da ricopiare sul modello di carta, in PDF.',
      'La scheda si consegna al comune entro 24 ore dall’accertamento del decesso: nel programma si registrano la consegna e, dopo, le comunicazioni all’ASL. In «Oggi» si ricordano le schede da consegnare, con il termine.',
      'Certificati di infortunio e di malattia professionale e «Modelli»: un giorno che non esiste, come il 30 febbraio, ora è segnalato come data non valida.',
    ],
  },
  {
    version: '0.35.0',
    date: '2026-12-09',
    items: [
      'Scanner del PC: il programma per lo scanner si abbina allo studio una volta, con il codice che l’amministratore crea in «Strumenti», sezione «Scanner dei PC», e incolla nella pagina del programma.',
      'Negli allegati di una voce, «Scansiona con lo scanner» sceglie il PC, lo scanner, il lato, i colori e la risoluzione; il documento arrivato si guarda e si allega alla voce, come quello dal telefono.',
    ],
  },
  {
    version: '0.36.0',
    date: '2026-12-09',
    items: [
      'Il menu della cartella ha le voci in sei gruppi, ognuno con il suo titolo: Clinica, Misure ed esami, Terapie, Prestazioni, Documenti e Paziente. In testa restano le scorciatoie per prescrivere e il riepilogo.',
      '«Certificati e moduli» raccoglie in una pagina i certificati e i moduli, divisi per ente: INPS, INAIL, ASL, Comune e modelli; ognuno dice a che cosa serve.',
      'La scheda di morte c’è solo se lo studio la compila: la accende l’amministratore in «Strumenti», nei dati dello studio, sotto «Moduli dello studio».',
    ],
  },
  {
    version: '0.37.0',
    date: '2026-12-09',
    items: [
      'Certificato introduttivo per l’INPS: per chi ha almeno 70 anni con le due condizioni della legge 50/2026, fino al 31/12/2027, il programma prepara il certificato di prima della riforma. Con le due risposte «sì» il certificato ha il pulsante «Passa al certificato di prima della riforma», e si torna indietro con «Torna al certificato della riforma».',
      'Il certificato di prima ha le sezioni del modulo del servizio dell’INPS: dati del soggetto con il sesso e l’ASL, elementi clinici, fine della domanda, «si certifica che la persona è», segnalazioni e medico curante. La scheda in PDF le segue nello stesso ordine.',
      'Dopo l’invio del certificato di prima, la scheda dice il giorno entro cui il paziente presenta la domanda (90 giorni) e ricorda la ricevuta da consegnargli, con il numero del certificato.',
    ],
  },
  {
    version: '0.38.0',
    date: '2026-12-10',
    items: [
      'Certificato introduttivo per l’INPS: su un certificato inviato, «Prepara il certificato integrativo» prepara l’integrativo con i dati di quello inviato e il suo numero; i giudizi si danno di nuovo. L’integrativo del certificato di prima della riforma ha solo diagnosi, risposte per l’indennità di accompagnamento e richiesta di visita domiciliare.',
      'Nella scheda del certificato, «Dati da copiare nel servizio dell’INPS»: campo per campo, con «Copia».',
      'Dopo l’invio si allegano al certificato il PDF scaricato dal servizio dell’INPS e la ricevuta firmata dal paziente.',
      'Nel modulo i codici ICD-9-CM dei problemi attivi del paziente si aggiungono con un clic; documento d’identità e tessera sanitaria si riprendono dall’ultimo certificato.',
      'Fra la documentazione sanitaria, un’immagine JPEG o PNG diventa un PDF con «Trasforma in PDF»: il servizio dell’INPS accetta solo PDF.',
    ],
  },
  {
    version: '0.39.0',
    date: '2026-12-10',
    items: [
      'Nel menu c’è l’Agenda: la giornata di un medico, con gli appuntamenti in studio, a domicilio e in televisita. La segreteria sceglie il medico e prenota; il medico vede la sua giornata e apre la cartella dal nome del paziente.',
      'Un orario già occupato si prenota solo confermando, dopo aver visto con quali appuntamenti si accavalla. Un impegno del medico si prenota senza paziente, con la nota.',
      'Gli appuntamenti si spostano, anche a un altro medico, si segnano fatti o «non si è presentato» e si annullano con il motivo.',
      'Le richieste dei pazienti hanno la loro pagina, da «Oggi» e dall’Agenda: si registrano, si prendono in carico e si chiudono con l’esito. Una richiesta di appuntamento si prenota dall’Agenda e si chiude da sola.',
    ],
  },
  {
    version: '0.40.0',
    date: '2026-12-10',
    items: [
      'L’esportazione completa in ZIP ha le tabelle in CSV, gli stessi dati in JSON e i file degli allegati: è quella da usare per un archivio grande.',
      'Nell’importazione da altri programmi lo ZIP della nostra esportazione si importa a qualsiasi dimensione: prima i dati, poi i file degli allegati, uno per volta.',
    ],
  },
  {
    version: '0.41.0',
    date: '2026-12-10',
    items: [
      'Più sicurezza sul server: il programma lavora sul database con un utente che non può spegnere le protezioni del registro degli accessi e della storia delle modifiche.',
      'La chiave che protegge il secondo fattore e le credenziali dei servizi si può cambiare senza che nessuno debba rifarli.',
      'Dalla distinta delle prestazioni aggiuntive si stampano i moduli delle prestazioni soggette ad autorizzazione, uno per assistito, voce e autorizzazione, da far firmare all’assistito accanto alla data di ogni esecuzione.',
    ],
  },
  {
    version: '0.42.0',
    date: '2026-12-10',
    items: [
      'In «Risultati degli esami» gli esami nel tempo: una scheda per esame con l’ultimo valore e l’andamento; aperta, il grafico, i valori dei referti e, per LDL, emoglobina glicata, glicemia a digiuno e filtrato glomerulare, la scheda della linea guida, uguale per tutti i pazienti.',
      'Il medico può scegliere per il paziente uno dei limiti della scheda: il valore fuori dal limite è segnato, con chi ha scelto il limite e quando. Il programma non sceglie limiti.',
      'Nei Parametri le classi della pressione delle linee guida ESH 2023, aperte a richiesta.',
    ],
  },
  {
    version: '0.43.0',
    date: '2026-12-10',
    items: [
      'Nel diario e nel modulo del problema, «Proponi i codici»: i codici ICD-9-CM del catalogo per le diagnosi scritte nel testo. Il medico sceglie se usarli; il problema nasce solo quando lo salva.',
      'Le frasi negate, in dubbio o sui familiari non hanno codice. Il testo non esce dal programma.',
      'La proposta è spenta per difetto: la accende l’amministratore in Strumenti › Studio.',
    ],
  },
  {
    version: '0.44.0',
    date: '2026-12-10',
    items: [
      'Ricetta bianca elettronica come la vogliono le specifiche del Sistema TS del 12/11/2026: in «Recapiti di studio» il medico scrive il numero di iscrizione all’albo, la lettera della specializzazione delle sue credenziali del Sistema TS e, se serve, la specializzazione clinica.',
      'Su ogni farmaco della ricetta bianca c’è la casella «Terapia del dolore».',
      'Prima dell’invio il programma controlla i dati del medico e dello studio, i farmaci che la ricetta bianca non ammette e le ripetizioni (regola R33).',
    ],
  },
  {
    version: '0.44.1',
    date: '2026-12-10',
    items: [
      'Nella ricetta bianca i farmaci a prescrizione limitativa sono sempre bloccati: li prescrivono i centri ospedalieri e gli specialisti, anche quando il medico di medicina generale ha una specializzazione clinica (regola R33).',
    ],
  },
  {
    version: '0.45.0',
    date: '2026-12-10',
    items: [
      'App dello studio per prenotazioni e richieste: l’amministratore la collega in Strumenti › Studio con l’indirizzo e la chiave che l’app dà allo studio; la chiave si salva cifrata e non si rivede.',
      'Ogni titolare sceglie se il suo archivio manda all’app l’elenco degli assistiti in carico: parte ogni notte e quando cambia. L’elenco, e i codici fiscali dei pazienti trovati con una ricerca, si possono anche scaricare.',
      'Richieste: quelle dei pazienti fatte nell’app entrano in «Richieste», con gli allegati da aprire o da tenere in cartella; la presa in carico e la risposta tornano nell’app. La risposta è solo testo, senza il numero della ricetta; «Chiedi al paziente» manda una domanda.',
      'Agenda: mostra anche gli appuntamenti presi nell’app; prenotare, spostare e annullare si fanno prima nel calendario dell’app.',
      'Le fasce di prenotazione e la durata delle visite e dei referti nell’app si impostano dal programma; dalla ricerca dei pazienti il titolare manda un messaggio nell’app ai pazienti trovati.',
    ],
  },
  {
    version: '0.46.0',
    date: '2026-12-10',
    items: [
      'Negli studi della regione che li prevede, la prescrizione degli ausili per l’assorbenza sui modelli della Regione, fra i certificati della cartella: il semplificato per i pazienti a domicilio e l’avanzato per quelli in RSA.',
      'Il programma scrive i dati del paziente e segna le caselle scelte sul modulo della Regione, e stampa solo le pagine della prescrizione, senza gli strumenti del medico.',
      'Il giudizio diagnostico lo sceglie il medico con la legenda della Regione; la tabella dei dispositivi dell’avanzato si compila a mano.',
    ],
  },
  {
    version: '0.47.0',
    date: '2026-12-10',
    items: [
      'Risultati degli esami: accanto agli obiettivi dell’emoglobina glicata, la scheda dei valori nella diagnosi, dal rapporto dell’OMS del 2011, con la soglia in mmol/mol e le condizioni per usarla.',
    ],
  },
  {
    version: '0.48.0',
    date: '2026-12-10',
    items: [
      'Codici proposti dalle parole del medico: anche dall’indice alfabetico del manuale ICD-9-CM, con i sinonimi e le voci sotto la principale («Infezione urinaria», «Ipercolesterolemia»). Accanto alla proposta si legge la voce dell’indice da cui viene.',
      'Quando la frase dice di più di quanto dica la voce, il programma non propone il codice generico: il codice giusto lo sceglie il medico.',
    ],
  },
  {
    version: '0.49.0',
    date: '2026-12-10',
    items: [
      'Ausili per l’assorbenza, modello avanzato: la tabella dei dispositivi la compila il programma. Dopo il giudizio si vedono solo i dispositivi che la Regione ammette per quella classe, raccolti per prodotto; i pezzi si stampano nella colonna «Pezzi prescritti» del modulo. La sigla su ogni riga resta a mano.',
    ],
  },
  {
    version: '0.50.0',
    date: '2026-12-10',
    items: [
      'Codici proposti: anche dalle sigle BPCO, IMA, TVP, IPB, MRGE, IRC, MRC, OSAS, ADHD, LMC, LLA e PTSD, scritte in maiuscolo. Per ogni sigla la proposta dice le parole intere e la voce dell’indice alfabetico da cui viene il codice; l’elenco si usa dopo il controllo della dottoressa.',
    ],
  },
  {
    version: '0.51.0',
    date: '2026-12-10',
    items: [
      'Farmaci e prestazioni: «Cerca nelle fonti», se lo studio la accende in Strumenti › Studio. Cerca le parole della domanda negli atti ufficiali, nelle schede tecniche dei farmaci e nelle linee guida dell’ISS e mostra i passi trovati, con la fonte, la data e il collegamento: non scrive risposte. Con un codice fiscale o il nome e il cognome di un paziente la ricerca non parte.',
    ],
  },
  {
    version: '0.52.0',
    date: '2026-12-10',
    items: [
      'Richieste dei pazienti nel menu «Richieste», dopo «Oggi», come in Ready!: schede, filtri, ore che restano, conversazione con il paziente e stati «Da trattare», «Per il medico», «In attesa del paziente», «Trattata», «Non accolta». In ogni richiesta «Prepara con l’IA»: propone le terapie nominate e le prepara da firmare per il medico, o legge il referto allegato negli esami.',
    ],
  },
  {
    version: '0.53.0',
    date: '2026-12-11',
    items: [
      'Impegnative dal pulsante dell’IA delle richieste: per una richiesta di impegnativa l’IA propone le visite e gli esami già prescritti al paziente che la richiesta nomina, o quelli dell’ultima volta se il paziente chiede di ripeterli. La segreteria li sceglie e li passa al medico; il medico li mette nella ricetta specialistica in corso, la controlla e la firma. Mai visite o esami nuovi.',
    ],
  },
  {
    version: '0.54.0',
    date: '2026-12-11',
    items: [
      'Istruzioni del programma: «Aiuto», nel menu con il proprio nome, con i capitoli divisi come i menu. Il «?» accanto al titolo di ogni pagina apre il capitolo di quella pagina.',
      'Visite guidate: «Mostrami come si fa» mostra i passi sulla pagina vera, con la cornice sul campo, il puntatore e il testo che si scrive nei campi di ricerca; «Avanti», «Indietro», «Pausa». La visita non firma e non invia niente.',
      'Le istruzioni in PDF, dagli stessi testi, con le schermate fatte con i pazienti inventati: «Scarica le istruzioni in PDF».',
    ],
  },
  {
    version: '0.55.0',
    date: '2026-12-11',
    items: [
      'Ricerca dei pazienti con gli esami di laboratorio: un risultato dell’esame negli ultimi mesi, riconosciuto dal codice LOINC o dal nome scritto sul referto; l’ultimo valore fra due valori, con l’unità del referto; o nessun risultato negli ultimi mesi. I criteri li scrive il medico.',
    ],
  },
  {
    version: '0.56.0',
    date: '2026-12-11',
    items: [
      'Scale e punteggi: fra le scale della regione dello studio, dove la usa, la sintesi della valutazione sanitaria della Cartella Geriatrica dell’UVG, con le fasce delle scale e l’area dei disturbi del comportamento; il medico sceglie la fascia di ogni scala compilata sulla scheda della Regione e scrive il totale.',
      'Le istruzioni della pagina «Scale e punteggi» dicono ora che il totale lo scrive il medico: il programma non somma.',
    ],
  },
  {
    version: '0.57.0',
    date: '2026-12-11',
    items: [
      'Strumenti › «Scale dello studio»: un medico titolare aggiunge le scale che lo studio ha il diritto di usare e che il programma non contiene, incollando il testo dalla fonte, con l’anteprima e la dichiarazione dello studio; si compilano dalla cartella come le altre. Una versione nuova ritira quella di prima.',
      'L’indice di Katz e la IADL di Lawton non sono più fra le scale del programma: sono di altri autori, e lo studio che ha il diritto di usarle le aggiunge fra le sue. Le scale già compilate restano in cartella.',
    ],
  },
  {
    version: '0.58.0',
    date: '2026-12-11',
    items: [
      'Esami: sotto i campi di ogni esame del referto, scritto a mano o letto dal file, l’intervallo previsto: quello del laboratorio e, per LDL, glicemia, emoglobina glicata e filtrato glomerulare, la scheda della linea guida con le fasce, uguale per ogni paziente. Il limite scelto dal medico resta in giallo.',
      'Parametri: sotto i campi, aperte, le classi della pressione dell’ESH 2023 e le classi del BMI dell’OMS, uguali per ogni paziente.',
      'Esami: i campi dell’intervallo di riferimento si chiamano «Min.» e «Max.»; con un solo limite l’intervallo si scrive «min.» o «max.».',
      'Richieste: un allegato dall’app che nessun medico ha aperto porta «Da far vedere al medico». La richiesta si lavora e si chiude come le altre, con un promemoria; in «Oggi» il numero di queste richieste. Accanto all’allegato, chi l’ha visto e quando.',
    ],
  },
  {
    version: '0.59.0',
    date: '2026-12-11',
    items: [
      'Referti e documenti: chi allega un documento a una voce, da file, dal telefono o dallo scanner, sceglie «Da analizzare dal medico» o «Chiudi con i dati in cartella»; il programma non sceglie. Il segno lo toglie solo un medico, con «Dati in cartella» o «Analizzato»; in «Oggi» i documenti da analizzare.',
      'Richieste: ogni allegato dall’app ha la stessa scelta, e la richiesta si chiude solo dopo la scelta; «Chiudi con i dati in cartella» vuole il documento sulla voce, tenuto in cartella o letto come referto. «Metti sulla voce» lo porta sulla voce di un farmaco, di una visita o di un esame.',
      'Frasi del refertante: un medico titolare scrive in Strumenti le parole da cercare nei referti; accanto alla scelta, il pulsante «Frasi del refertante» mostra le frasi del documento che le contengono, copiate tali e quali. Il programma non ha parole sue.',
    ],
  },
  {
    version: '0.60.0',
    date: '2026-12-11',
    items: [
      'Esami: accanto all’intervallo del referto, le schede di emoglobina (soglie dell’anemia dell’OMS 2024, donne e uomini dai 15 ai 65 anni), colesterolo totale, HDL e trigliceridi (Istituto Superiore di Sanità e Nota 13 dell’AIFA) e ALT (linea guida europea del 2024).',
      'Esami: accanto alle schede, la nota che l’intervallo di riferimento dipende dal metodo e dal laboratorio: vale quello del referto, e le schede non lo sostituiscono.',
    ],
  },
  {
    version: '0.61.0',
    date: '2026-12-11',
    items: [
      'Chat interna: in basso a destra, su ogni pagina, il pulsante con il fumetto e il numero dei messaggi non letti; la finestra si apre piccola sopra la pagina, senza oscurarla, e la freccia la ingrandisce. Conversazioni con tutto lo studio, a due e a gruppi; i medici che hanno aderito all’AFT anche fra loro.',
      'Chat: file allegati e, con «Menziona un paziente», la cartella di un paziente a un clic, nell’AFT solo se il medico curante condivide e il paziente ha dato il consenso; un messaggio si modifica o si ritira entro 2 minuti. I messaggi durano 10 giorni.',
      'Chat: il suono dei messaggi nuovi si spegne; la notifica sul PC si accende per ogni computer e dice solo chi scrive e dove, senza il testo.',
    ],
  },
  {
    version: '0.61.1',
    date: '2026-12-11',
    items: [
      'Chat: un solo pulsante «Menziona un paziente»; con una cartella aperta, il suo paziente è il primo della scelta, sotto «Cartella aperta».',
      'Chat: nella finestra piccola, con la scelta del paziente aperta, i messaggi restano in vista e la parte per scrivere scorre, senza tagliare «Invia».',
    ],
  },
  {
    version: '0.62.0',
    date: '2026-12-12',
    items: [
      'Esami: le schede dell’emoglobina in gravidanza, dalle soglie dell’anemia dell’OMS 2024: una per il primo e il terzo trimestre, una per il secondo. Si mostrano per ogni paziente, accanto a quelle di donne e uomini: il trimestre lo stabilisce il medico.',
      'Allegati: con lo scanner del PC o con il telefono, il documento arrivato resta sullo schermo anche se una risposta più vecchia del servizio arriva in ritardo, e il nome che si sta scrivendo non si perde.',
    ],
  },
  {
    version: '0.62.1',
    date: '2026-12-12',
    items: [
      'Cartella: nella fascia del paziente torna lo spazio dopo le sigle, in «DAT del…» e in «TAO INR…», che si vedevano attaccate alla parola dopo.',
      'Richieste: a fine frase, dopo «Ready!» non c’è più il punto: il punto esclamativo del nome chiude la frase.',
    ],
  },
];

/**
 * Le «Novità» da leggere, dalla più nuova: quelle delle versioni dopo l'ultima letta (`seen`),
 * fino alla versione del programma. Chi non ne ha mai lette vede quelle dei rilasci dal giorno in
 * cui è stato creato il suo utente (`createdDay`, AAAA-MM-GG): un utente nuovo non riceve la
 * storia di prima.
 */
export function unreadReleaseNotes(
  seen: string | null,
  createdDay: string,
  notes: readonly ReleaseNotes[] = RELEASE_NOTES,
  current: string = PROGRAM_VERSION,
): ReleaseNotes[] {
  const known = seen !== null && VERSION_PATTERN.test(seen) ? seen : null;
  return notes
    .filter((n) => compareVersions(n.version, current) <= 0)
    .filter((n) => (known !== null ? compareVersions(n.version, known) > 0 : n.date >= createdDay))
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** Tutte le «Novità» fino alla versione del programma, dalla più nuova. */
export function releaseNotesUpTo(
  current: string = PROGRAM_VERSION,
  notes: readonly ReleaseNotes[] = RELEASE_NOTES,
): ReleaseNotes[] {
  return notes
    .filter((n) => compareVersions(n.version, current) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version));
}
