/**
 * Istruzioni del programma (D465): i capitoli del menu «Aiuto», divisi come i menu, con il «?» di
 * ogni pagina che apre il capitolo della pagina e il PDF fatto dagli stessi testi. Fra « » si
 * scrivono solo nomi che ci sono nell'interfaccia: una prova li cerca nel codice delle pagine.
 * Le visite guidate mostrano i passi sull'interfaccia vera: evidenziano e scrivono nei campi di
 * ricerca, mai un clic, una firma o un invio.
 */

/** Un passo della visita guidata: l'elemento con `data-guida` uguale a `target`. */
export interface HelpTourStep {
  target: string;
  text: string;
  /** Testo che la visita scrive nel campo, una lettera alla volta (solo campi di ricerca). */
  write?: string;
}

export interface HelpTask {
  title: string;
  steps: string[];
}

export interface HelpChapter {
  /** Nell'indirizzo: /aiuto/<id>. */
  id: string;
  /** Il menu del programma a cui appartiene, per l'indice. */
  menu: HelpMenu;
  title: string;
  /** Le pagine del capitolo, come le rotte dell'interfaccia (con :parametri). */
  paths: string[];
  summary: string;
  tasks: HelpTask[];
  /** Schermate fatte dalle prove nel browser con i pazienti inventati (docs/schermate). */
  screenshots?: { file: string; caption: string }[];
  tour?: HelpTourStep[];
}

export const HELP_MENUS = [
  'Primi passi',
  'Oggi',
  'Richieste',
  'Chat',
  'Agenda',
  'Pazienti',
  'Cartella: in testa',
  'Cartella: Clinica',
  'Cartella: Misure ed esami',
  'Cartella: Terapie',
  'Cartella: Prestazioni',
  'Cartella: Documenti',
  'Cartella: Paziente',
  'Ricette',
  'Farmaci e prestazioni',
  'Archivio',
  'Riepiloghi',
  'Strumenti',
  'Il proprio profilo',
] as const;
export type HelpMenu = (typeof HELP_MENUS)[number];

const P = '/pazienti/:id';

export const HELP_CHAPTERS: HelpChapter[] = [
  {
    id: 'come-e-fatto',
    menu: 'Primi passi',
    title: 'Come è fatto il programma',
    paths: ['/aiuto', '/aiuto/:capitolo'],
    summary:
      'In alto c’è la barra con i menu, uguale in ogni pagina; sotto, le cartelle aperte dei pazienti, come schede. Ogni pagina ha il suo titolo e, accanto, il «?» che apre il capitolo di queste istruzioni per quella pagina.',
    tasks: [
      {
        title: 'Muoversi fra i menu',
        steps: [
          'I menu della barra in alto sono «Oggi», «Richieste», «Agenda», «Pazienti», «Ricette» e «Farmaci e prestazioni»; chi ne ha il permesso vede anche «Archivio», «Riepiloghi», «Contatti SIAP» e «Strumenti». Ognuno vede le voci del proprio ruolo.',
          'Il proprio nome, in alto a destra, apre il menu con «Password», «Novità», «Aiuto» ed «Esci»; il medico ha anche «Credenziali».',
          'Le cartelle aperte restano come schede sotto la barra: si passa da un paziente all’altro senza cercarlo di nuovo, e si chiude la scheda quando si è finito.',
        ],
      },
      {
        title: 'Chi fa che cosa',
        steps: [
          'La segreteria prepara: registra le richieste, prenota, prepara le ripetizioni delle terapie croniche. Il medico controlla, firma e invia.',
          'Ogni apertura di una cartella viene registrata: il medico la vede nel «Registro degli accessi» della cartella.',
          'I pulsanti che un ruolo non può usare non si vedono, oppure dicono perché non si possono usare.',
        ],
      },
      {
        title: 'Usare queste istruzioni',
        steps: [
          'Il «?» accanto al titolo di ogni pagina apre il capitolo di quella pagina; l’indice a sinistra porta agli altri capitoli, divisi come i menu.',
          'Dove c’è, «Mostrami come si fa» apre una visita guidata sulla pagina vera: una cornice indica il campo, il puntatore si sposta, il testo si scrive da solo nei campi di ricerca. Si va avanti e indietro con «Avanti» e «Indietro», si ferma con «Pausa». La visita non firma e non invia niente.',
          '«Scarica le istruzioni in PDF» dà tutti i capitoli in un file da stampare, con le schermate fatte con i pazienti inventati.',
        ],
      },
    ],
    screenshots: [{ file: '35-cartelle-aperte.png', caption: 'Le cartelle aperte sotto la barra' }],
  },
  {
    id: 'accesso',
    menu: 'Primi passi',
    title: 'Accesso, password e secondo fattore',
    paths: ['/profilo/password', '/profilo/blocchi', '/profilo/identita'],
    summary:
      'Si entra con il nome utente, la password e la postazione, poi il codice a 6 cifre dell’app di autenticazione. Chi perde la password o il telefono può ripristinare l’accesso con SPID o CIE, se li ha collegati.',
    tasks: [
      {
        title: 'Cambiare la propria password',
        steps: [
          'Dal menu con il proprio nome, scegliere «Password».',
          'Scrivere la password di adesso e quella nuova, poi «Cambia la password».',
        ],
      },
      {
        title: 'Collegare SPID o CIE per il ripristino',
        steps: [
          'In «Cambia la password», aprire «SPID o CIE per il ripristino».',
          'Seguire i passi: il programma registra l’identità digitale e la usa solo per ridare l’accesso a chi lo perde.',
        ],
      },
      {
        title: 'Quando il conto è bloccato',
        steps: [
          'Dopo troppi tentativi sbagliati il conto si blocca per un tempo. La pagina «Blocchi del conto» dice da dove sono venuti i tentativi.',
          'Se nessuno può sbloccare dallo studio, lo fa SCRIPT dal server, dopo aver controllato chi lo chiede.',
        ],
      },
    ],
    screenshots: [
      { file: '01-accesso.png', caption: 'La pagina di accesso' },
      { file: '57-blocchi-del-conto.png', caption: 'Blocchi del conto' },
    ],
  },
  {
    id: 'oggi',
    menu: 'Oggi',
    title: 'Oggi',
    paths: ['/', '/promemoria'],
    summary:
      'La prima pagina: gli appuntamenti del giorno, che cosa c’è da fare (ricette da firmare, invii da ripetere, referti da confermare, richieste dei pazienti) e gli avvisi dei servizi. Ogni voce porta alla pagina dove si fa.',
    tasks: [
      {
        title: 'Vedere che cosa c’è da fare',
        steps: [
          'Il riquadro «Da fare» elenca le cose in sospeso, ognuna con il numero: per esempio «Ricette da firmare», «Invii non riusciti», «Referti da confermare», «Richieste dei pazienti da trattare».',
          'Un clic sulla voce apre la pagina giusta, già sulle cose da fare.',
          '«Apri l’agenda» porta al giorno nell’agenda; «Tutti i promemoria, anche dei prossimi giorni» apre lo scadenzario intero.',
          'Per il medico, «Documenti da analizzare dal medico» elenca i documenti allegati alle voci con il segno ancora aperto; ognuno porta alla voce.',
        ],
      },
      {
        title: 'Avvisi dei servizi',
        steps: [
          'Se mancano le credenziali di un servizio (Sistema TS, INPS) o il codice di sessione è scaduto, l’avviso in testa lo dice e porta alla pagina per sistemarlo.',
          'Gli avvisi di SCRIPT (manutenzioni, versioni nuove) restano finché non sono passati.',
        ],
      },
    ],
    screenshots: [
      { file: '02-oggi.png', caption: 'Oggi' },
      { file: '85-oggi-con-lo-scadenzario.png', caption: 'Oggi con lo scadenzario del medico' },
    ],
    tour: [
      { target: 'oggi-da-fare', text: 'Qui ci sono le cose da fare, ognuna con il numero.' },
      {
        target: 'menu-richieste',
        text: 'Le richieste dei pazienti arrivano anche dal menu «Richieste», con il numero di quelle da trattare.',
      },
      {
        target: 'menu-pazienti',
        text: 'Per aprire una cartella si cerca il paziente da «Pazienti».',
      },
    ],
  },
  {
    id: 'richieste',
    menu: 'Richieste',
    title: 'Richieste dei pazienti',
    paths: ['/richieste'],
    summary:
      'Le richieste che arrivano dall’app dello studio, al telefono o allo sportello: ripetizioni di terapie, impegnative, certificati, appuntamenti. Si registrano, si preparano e si passano al medico; il paziente riceve l’esito.',
    tasks: [
      {
        title: 'Registrare una richiesta',
        steps: [
          'Scegliere il paziente, il tipo di richiesta e scrivere il testo come lo dice il paziente.',
          '«Registra la richiesta». La richiesta entra fra quelle da trattare.',
        ],
      },
      {
        title: 'Preparare con l’IA',
        steps: [
          'Aprire la richiesta e premere «Prepara con l’IA». Per le terapie propone le ricette delle terapie del paziente nominate nel testo; per le impegnative le visite e gli esami già prescritti al paziente e nominati nel testo, o quelli dell’ultima volta se il paziente chiede di ripeterli; legge anche il referto allegato.',
          'L’IA propone solo ciò che è già nella cartella: niente farmaci, visite o esami nuovi. Si tolgono le voci che non servono.',
          'La segreteria passa le voci al medico; il medico le mette in ricetta («Metti nella ricetta specialistica» per le impegnative), le controlla e le firma.',
        ],
      },
      {
        title: 'Chiudere una richiesta',
        steps: [
          'Quando la ricetta è firmata o l’appuntamento è preso, si chiude la richiesta con l’esito; da «Prenota nell’agenda» si prende l’appuntamento senza cercare di nuovo il paziente.',
          'Se manca qualcosa si chiede al paziente: la richiesta resta in attesa della risposta.',
        ],
      },
      {
        title: 'Allegati dall’app: che cosa resta da fare',
        steps: [
          'Per ogni allegato dall’app, chi lavora la richiesta sceglie: «Da analizzare dal medico» o «Chiudi con i dati in cartella». Il programma non sceglie; la richiesta si chiude solo dopo la scelta su ogni allegato.',
          '«Chiudi con i dati in cartella» vuole i dati già in cartella: l’allegato messo su una voce («Metti sulla voce»), tenuto in cartella dal medico («Tieni in cartella») o letto come referto («Leggi il referto»).',
          'Il segno «Da analizzare dal medico» lo toglie solo un medico, con «Dati in cartella» o «Analizzato». Accanto all’allegato si legge chi ha scelto e quando.',
          'Accanto alla scelta, «Frasi del refertante» legge il documento e mostra le frasi che contengono le parole dello studio, copiate tali e quali e nell’ordine del documento. Il programma non sceglie: il documento si legge comunque.',
          'In «Oggi» ci sono le richieste con allegati da analizzare dal medico, anche chiuse, e quelle chiuse nell’app con allegati senza la scelta; i filtri «Allegati da analizzare dal medico» e «Allegati senza la scelta» le trovano.',
        ],
      },
    ],
    tour: [
      {
        target: 'richieste-schede',
        text: 'Le richieste sono divise per stato: da trattare, per il medico, tutte.',
      },
      {
        target: 'richieste-cerca',
        text: 'Si cerca una richiesta per paziente o per testo.',
        write: 'Bassi',
      },
      {
        target: 'richieste-nuova',
        text: 'Da qui si registra una richiesta arrivata al telefono o allo sportello.',
      },
    ],
  },
  {
    id: 'chat',
    menu: 'Chat',
    title: 'Chat dello studio e dell’AFT',
    // La chat non ha una pagina sua: è la finestra in basso a destra, sopra ogni pagina (D479).
    paths: [],
    summary:
      'I messaggi fra chi lavora nello studio (medici, sostituti e segreteria) e, nell’AFT, fra i medici che hanno aderito, anche di studi diversi. La chat sta in una finestra in basso a destra, sopra ogni pagina, come le chat sul computer: si scrive mentre si lavora alla cartella, alle ricette o all’agenda. I messaggi e gli allegati restano 10 giorni, poi si cancellano: ciò che serve al paziente va scritto nella sua cartella.',
    tasks: [
      {
        title: 'Aprire e ridurre la chat',
        steps: [
          'Il pulsante tondo con il fumetto, in basso a destra in ogni pagina, apre la finestra con le conversazioni: quella di tutto lo studio, quella di tutta l’AFT, le conversazioni a due e i gruppi. Il numero in giallo sul fumetto conta i messaggi non letti.',
          'La finestra si apre sopra la pagina, come le chat dei siti, senza oscurarla: la pagina sotto resta visibile e si continua a lavorare.',
          'La finestra si apre piccola: «Ingrandisci la chat» la allarga, finché non la si rimpicciolisce; «Riduci la chat», o il tasto Esc, la chiude e lascia il fumetto. Quando si riapre, la conversazione è quella di prima.',
        ],
      },
      {
        title: 'Scrivere un messaggio',
        steps: [
          'Scegliere la conversazione nell’elenco. «Nuova conversazione a due» e «Nuovo gruppo» ne aprono una nuova; in un gruppo «Aggiungi partecipante» e «Esci dal gruppo».',
          'Scrivere il testo e premere «Invia», o il tasto Invio; Maiuscolo e Invio va a capo. Accanto al nome di ognuno si vede se è collegato: il pallino pieno.',
          'Entro 2 minuti chi ha scritto il messaggio lo corregge con «Modifica» o lo toglie con «Ritira»; chi legge vede che è stato modificato o ritirato. Dopo i 2 minuti il messaggio non cambia più.',
        ],
      },
      {
        title: 'Allegare un file',
        steps: [
          '«Allega file» aggiunge al messaggio fino a 5 file PDF, JPEG o PNG, insieme non oltre 20 MB, come gli allegati della cartella.',
          'Chi partecipa alla conversazione apre il file dal messaggio. Gli allegati si cancellano con il messaggio dopo 10 giorni: un documento del paziente va allegato nella sua cartella.',
        ],
      },
      {
        title: 'Menzionare un paziente',
        steps: [
          '«Menziona un paziente» mette nel messaggio il collegamento alla cartella di un paziente dello studio, al posto di nome e dati scritti nel testo; con una cartella aperta, il pulsante con il suo nome la menziona subito. Chi lo riceve la apre con «Apri la cartella», passando dai suoi permessi di sempre, e l’apertura va nel registro degli accessi della cartella, come la menzione nel messaggio.',
          'Nella chat dell’AFT si menziona solo il paziente di un medico che condivide i suoi pazienti nell’AFT, e solo se il paziente ha dato il consenso alla condivisione. «Consulta nell’AFT» apre la consultazione con il codice fiscale già scritto: si scrive il motivo, e la consultazione va nel registro del medico curante.',
          'Se il medico curante smette di condividere o il paziente revoca il consenso, il messaggio non mostra più il paziente.',
        ],
      },
      {
        title: 'Suono e notifiche',
        steps: [
          'In fondo all’elenco delle conversazioni, «Suono e notifiche».',
          '«Suono dei messaggi nuovi» accende o spegne il suono su questo computer.',
          '«Attiva le notifiche sul PC» fa comparire l’avviso del sistema operativo anche quando il programma non è in primo piano, con il permesso dato nel browser. L’avviso dice chi ha scritto, non il testo. Funziona mentre il programma è aperto: i messaggi restano sul server dello studio, senza servizi di notifica esterni.',
        ],
      },
    ],
  },
  {
    id: 'agenda',
    menu: 'Agenda',
    title: 'Agenda',
    paths: ['/agenda'],
    summary:
      'L’agenda dello studio: gli appuntamenti di ogni medico, giorno per giorno, con le fasce in cui si può prenotare. La segreteria prenota, sposta e annulla; il paziente può prenotare anche dall’app dello studio.',
    tasks: [
      {
        title: 'Prenotare un appuntamento',
        steps: [
          'Scegliere il medico e il giorno, poi l’orario libero.',
          'Cercare il paziente, scrivere il motivo se serve e premere «Prenota».',
        ],
      },
      {
        title: 'Spostare o annullare',
        steps: [
          'Aprire l’appuntamento: «Sposta» chiede il giorno e l’orario nuovi.',
          'Per annullare, confermare con «Sì, annulla l’appuntamento». Il paziente che ha l’app riceve l’avviso.',
        ],
      },
    ],
    tour: [
      { target: 'agenda-giorno', text: 'Si sceglie il giorno da vedere.' },
      {
        target: 'agenda-appuntamenti',
        text: 'Qui ci sono gli appuntamenti e gli orari liberi del giorno.',
      },
    ],
  },
  {
    id: 'pazienti',
    menu: 'Pazienti',
    title: 'Pazienti',
    paths: ['/pazienti', '/pazienti/nuovo'],
    summary:
      'La ricerca dei pazienti per cognome, nome, codice fiscale, anno di nascita o telefono, e la registrazione di un paziente nuovo.',
    tasks: [
      {
        title: 'Cercare e aprire una cartella',
        steps: [
          'Scrivere nel campo di ricerca una parte del cognome, del nome o del codice fiscale.',
          'Un clic sul paziente apre la cartella, che resta fra le cartelle aperte.',
        ],
      },
      {
        title: 'Registrare un paziente nuovo',
        steps: [
          '«Nuovo paziente», poi i dati anagrafici e il codice fiscale. Il programma controlla che il codice fiscale corrisponda ai dati.',
          '«Registra il paziente». Se il paziente c’è già, il programma lo dice e offre «Apri la cartella del paziente già registrato».',
        ],
      },
    ],
    screenshots: [
      { file: '03-pazienti.png', caption: 'La ricerca dei pazienti' },
      { file: '44-nuovo-paziente.png', caption: 'Nuovo paziente' },
    ],
    tour: [
      {
        target: 'pazienti-cerca',
        text: 'Si scrive una parte del cognome, del nome o del codice fiscale.',
        write: 'Berti',
      },
      { target: 'pazienti-risultati', text: 'I pazienti trovati: un clic apre la cartella.' },
      { target: 'pazienti-nuovo', text: 'Se il paziente non c’è, lo si registra da qui.' },
    ],
  },
  {
    id: 'cartella-riepilogo',
    menu: 'Cartella: in testa',
    title: 'Riepilogo della cartella',
    paths: [P],
    summary:
      'La prima pagina della cartella: i problemi attivi, le terapie in corso, gli ultimi parametri e le scadenze. A sinistra il menu della cartella, con le scorciatoie in testa e le voci in sei gruppi: Clinica, Misure ed esami, Terapie, Prestazioni, Documenti, Paziente.',
    tasks: [
      {
        title: 'Leggere il riepilogo',
        steps: [
          'In alto i dati del paziente, l’esenzione e gli avvisi (per esempio un’anagrafe da confermare).',
          '«Problemi attivi» e le terapie in corso sono il punto di partenza; «Nuova terapia» e «Schema orario» sono a portata di mano.',
        ],
      },
    ],
    screenshots: [
      { file: '05-cartella.png', caption: 'La cartella' },
      { file: '11-cartella-tablet.png', caption: 'La cartella sul tablet' },
    ],
  },
  {
    id: 'ricetta',
    menu: 'Cartella: in testa',
    title: 'Nuova ricetta (farmaci)',
    paths: [`${P}/ricetta`],
    summary:
      'La ricetta dei farmaci: dematerializzata quando si può, rossa o bianca quando serve. Il programma fa i controlli formali (nota AIFA, piano terapeutico, quantità) e dice che cosa manca; non suggerisce cure.',
    tasks: [
      {
        title: 'Fare una ricetta',
        steps: [
          'Dal menu della cartella, «Nuova ricetta».',
          'Cercare il farmaco per nome o principio attivo e scegliere la confezione; «Aggiungi in ricetta».',
          'Nell’elenco «In ricetta» controllare quantità, posologia, esenzione e nota; i controlli dicono se manca qualcosa.',
          'Il medico preme «Firma e invia», oppure «Salva in bozza» per finirla dopo. Le ripetizioni preparate dalla segreteria arrivano fra le ricette da firmare.',
        ],
      },
      {
        title: 'Più ricette insieme',
        steps: [
          'Se i farmaci non stanno in una ricetta, «Prepara la ricetta che segue» divide le righe; si firmano insieme.',
        ],
      },
    ],
    screenshots: [
      { file: '07-ricetta-con-controlli.png', caption: 'Una ricetta con i controlli' },
      {
        file: '75-farmaci-prescritti-nella-ricetta.png',
        caption: 'I farmaci già prescritti nella ricetta',
      },
    ],
    tour: [
      {
        target: 'ricetta-cerca',
        text: 'Si cerca il farmaco per nome o per principio attivo.',
        write: 'amlodipina',
      },
      { target: 'ricetta-righe', text: 'Le righe «In ricetta», con quantità, posologia e nota.' },
      {
        target: 'ricetta-firma',
        text: 'Con «Firma e invia» la ricetta parte; «Salva in bozza» la tiene per dopo.',
      },
    ],
  },
  {
    id: 'specialistica',
    menu: 'Cartella: in testa',
    title: 'Visite ed esami da prescrivere',
    paths: [`${P}/specialistica`],
    summary:
      'La ricetta specialistica (impegnativa): visite ed esami dal catalogo della regione, con la classe di priorità e, dove serve, la condizione clinica (RAO).',
    tasks: [
      {
        title: 'Prescrivere visite ed esami',
        steps: [
          'Cercare la prestazione per nome o codice del catalogo e aggiungerla.',
          'Scegliere la priorità e, se la prestazione la chiede, la condizione clinica.',
          'Il medico firma e invia. Le voci già prescritte si ripetono da «Visite ed esami prescritti».',
        ],
      },
    ],
    screenshots: [{ file: '08-ricetta-specialistica.png', caption: 'La ricetta specialistica' }],
  },
  {
    id: 'certificati-malattia',
    menu: 'Cartella: in testa',
    title: 'Certificati di malattia',
    paths: [`${P}/certificati`],
    summary:
      'Il certificato di malattia per l’INPS: si compila, si firma e si invia; la copia e l’attestato per il paziente si stampano o si mandano.',
    tasks: [
      {
        title: 'Fare un certificato',
        steps: [
          'Compilare la prognosi, la diagnosi e l’indirizzo di reperibilità se diverso dalla residenza.',
          '«Firma e invia all’INPS». Se l’invio non riesce, il certificato resta fra quelli da inviare, in «Oggi».',
        ],
      },
    ],
    screenshots: [
      { file: '20-certificato.png', caption: 'Un certificato di malattia' },
      { file: '22-certificato-copia.png', caption: 'La copia per il paziente' },
    ],
  },
  {
    id: 'voci-cliniche',
    menu: 'Cartella: Clinica',
    title: 'Voci cliniche',
    paths: [`${P}/voci`],
    summary:
      'Il diario della cartella: problemi e diagnosi, visite, anamnesi, allergie, vaccinazioni, referti, ognuno con la data e chi l’ha scritto.',
    tasks: [
      {
        title: 'Registrare una voce',
        steps: [
          'Scegliere il tipo di voce, scrivere il testo e, per una diagnosi, il codice ICD-9-CM.',
          '«Registra». Si possono allegare documenti alla voce con «Allega».',
        ],
      },
      {
        title: 'Documenti allegati: che cosa resta da fare',
        steps: [
          'Chi allega un documento a una voce, da file, dal telefono o dallo scanner, sceglie: «Da analizzare dal medico» o «Chiudi con i dati in cartella». Il programma non sceglie e nessun pulsante è già scelto.',
          'Il segno «Da analizzare dal medico» lo toglie solo un medico, con «Dati in cartella» o «Analizzato»; la scelta e chi l’ha fatta restano accanto al documento.',
          'Accanto alla scelta, «Frasi del refertante» legge il documento e mostra le frasi che contengono le parole dello studio, copiate tali e quali e nell’ordine del documento. Il programma non sceglie: il documento si legge comunque.',
        ],
      },
      {
        title: 'Correggere',
        steps: [
          'Una voce non si cancella: si annulla con il motivo («Conferma l’annullamento») e resta visibile come annullata.',
        ],
      },
    ],
    screenshots: [{ file: '24-voci-cliniche.png', caption: 'Le voci cliniche' }],
  },
  {
    id: 'scale',
    menu: 'Cartella: Clinica',
    title: 'Scale e punteggi',
    paths: [`${P}/scale`],
    summary:
      'Le scale come moduli di carta, con la fonte di ognuna: il medico sceglie le risposte e scrive il totale; il programma non somma e non dà un giudizio sul totale.',
    tasks: [
      {
        title: 'Compilare una scala',
        steps: [
          'Scegliere la scala, una risposta per ogni voce, scrivere il totale e premere «Registra».',
          'Le scale del pacchetto della regione dello studio stanno nello stesso elenco, con la loro fonte.',
          'Nello stesso elenco anche le scale dello studio, aggiunte da un medico titolare in Strumenti › «Scale dello studio».',
        ],
      },
    ],
  },
  {
    id: 'parametri',
    menu: 'Cartella: Misure ed esami',
    title: 'Parametri e glicemie',
    paths: [`${P}/parametri`, `${P}/glicemie`],
    summary:
      'Pressione, peso, altezza e gli altri parametri, con l’andamento nel tempo; le glicemie che il paziente misura a casa.',
    tasks: [
      {
        title: 'Registrare i parametri',
        steps: [
          'Scrivere i valori misurati e premere «Registra»; «Andamento nel tempo» li mostra in un grafico.',
          'Sotto i campi, le classi della pressione e del BMI delle fonti, uguali per ogni paziente: il programma non colloca il valore in una classe.',
          'Le glicemie del paziente si scrivono a gruppi, giorno per giorno.',
        ],
      },
    ],
    screenshots: [{ file: '25-parametri.png', caption: 'I parametri' }],
  },
  {
    id: 'esami',
    menu: 'Cartella: Misure ed esami',
    title: 'Risultati degli esami',
    paths: [`${P}/esami`],
    summary:
      'I risultati degli esami di laboratorio, scritti a mano o letti dal referto in PDF. I valori letti dal referto si confermano uno per uno: nulla entra in cartella senza la conferma.',
    tasks: [
      {
        title: 'Leggere un referto',
        steps: [
          'Allegare il referto e avviarne la lettura: il programma propone esame, valore e unità.',
          'Controllare ogni riga con il referto aperto accanto e confermare; «Chiudi la lettura: resta in attesa» lascia il lavoro a metà.',
          'Sotto i campi di ogni esame, l’intervallo previsto: quello del laboratorio e, se c’è, la scheda della linea guida, uguale per ogni paziente. L’intervallo di riferimento dipende dal metodo e dal laboratorio: vale quello del referto; le schede riportano le soglie delle fonti e non lo sostituiscono.',
        ],
      },
    ],
    screenshots: [{ file: '46-esami-e-referto.png', caption: 'Gli esami con il referto' }],
  },
  {
    id: 'terapie',
    menu: 'Cartella: Terapie',
    title: 'Terapie e farmaci prescritti',
    paths: [
      `${P}/terapie/nuova`,
      `${P}/terapie/:therapyId`,
      `${P}/terapie/:therapyId/modifica`,
      `${P}/schema-orario`,
      `${P}/farmaci`,
      `${P}/farmaci/storico`,
    ],
    summary:
      'Le terapie in corso: farmaco, come si prende e come va in ricetta. Da qui si preparano le ripetizioni, si sospende o si conclude una terapia e si stampa lo schema orario per il paziente.',
    tasks: [
      {
        title: 'Registrare una terapia',
        steps: [
          '«Nuova terapia», poi il farmaco, come si prende e come va in ricetta.',
          'Salvare: la terapia entra nel riepilogo e nelle ricette ripetute.',
        ],
      },
      {
        title: 'Sospendere o concludere',
        steps: [
          '«Sospendi la terapia» per una pausa; «Concludi la terapia» quando è finita, con il motivo.',
          '«Stampa lo schema orario» dà al paziente gli orari di tutte le terapie.',
        ],
      },
    ],
    screenshots: [
      { file: '06-scheda-terapia-e-storico.png', caption: 'La scheda della terapia' },
      { file: '14-schema-orario.png', caption: 'Lo schema orario' },
    ],
  },
  {
    id: 'piani-tao-presidi',
    menu: 'Cartella: Terapie',
    title: 'Piani terapeutici, TAO e presidi',
    paths: [`${P}/piani`, `${P}/tao`, `${P}/presidi`],
    summary:
      'I piani terapeutici con la scadenza, la terapia anticoagulante con i controlli dell’INR, e i presidi e l’assistenza integrativa.',
    tasks: [
      {
        title: 'Terapia anticoagulante',
        steps: [
          '«Copia dall’ultimo controllo» riparte dallo schema di prima; si scrive l’INR e lo schema nuovo.',
          '«Registra il controllo», poi «Scheda per il paziente (PDF)».',
        ],
      },
      {
        title: 'Presidi',
        steps: [
          'Scegliere il presidio dal nomenclatore, la quantità e il periodo; «Registra la prescrizione».',
          'Alla scadenza si rinnova con «Conferma il rinnovo».',
        ],
      },
    ],
    screenshots: [
      { file: '27-piani-terapeutici.png', caption: 'I piani terapeutici' },
      { file: '29-presidi.png', caption: 'I presidi' },
    ],
  },
  {
    id: 'prestazioni',
    menu: 'Cartella: Prestazioni',
    title: 'Visite ed esami prescritti e seguito',
    paths: [`${P}/visite-ed-esami`, `${P}/prestazioni`, `${P}/seguito`],
    summary:
      'Le visite e gli esami prescritti al paziente, anche con un altro programma, con quante volte e quando; il seguito delle prestazioni con i referti che tornano.',
    tasks: [
      {
        title: 'Ripetere visite ed esami',
        steps: [
          'In «Visite ed esami prescritti» spuntare le voci e mandarle nella ricetta specialistica: il medico la controlla e la firma.',
          'In «Seguito delle prestazioni» si registra quando la prestazione è fatta e si allega il referto.',
        ],
      },
    ],
    screenshots: [{ file: '28-seguito-prestazioni.png', caption: 'Il seguito delle prestazioni' }],
  },
  {
    id: 'prestazioni-aggiuntive',
    menu: 'Cartella: Prestazioni',
    title: 'Prestazioni aggiuntive (PPIP)',
    paths: [`${P}/prestazioni-aggiuntive`],
    summary:
      'Le prestazioni aggiuntive fatte al paziente, dal catalogo dell’accordo; entrano nella distinta del mese per l’ASL.',
    tasks: [
      {
        title: 'Registrare una prestazione',
        steps: ['Scegliere la prestazione, la data e «Registra la prestazione».'],
      },
    ],
    screenshots: [
      { file: '72-prestazioni-aggiuntive-in-cartella.png', caption: 'Le prestazioni aggiuntive' },
    ],
  },
  {
    id: 'certificati-e-moduli',
    menu: 'Cartella: Documenti',
    title: 'Certificati e moduli',
    paths: [
      `${P}/certificati-e-moduli`,
      `${P}/certificati-modelli`,
      `${P}/infortuni`,
      `${P}/malattie-professionali`,
      `${P}/malattie-infettive`,
      `${P}/certificati-introduttivi`,
      `${P}/certificati-ss3`,
      `${P}/schede-morte`,
    ],
    summary:
      'I certificati e i moduli divisi per ente: certificati dello studio dai modelli, INAIL (infortunio, malattia professionale), ASL (malattie infettive), INPS (certificato introduttivo, SS3), ISTAT (scheda di morte, se lo studio la usa).',
    tasks: [
      {
        title: 'Compilare un certificato',
        steps: [
          'Scegliere il modulo: il programma propone i dati della cartella.',
          '«Salva e controlla»: i controlli dicono che cosa manca secondo le regole dell’ente.',
          'Poi il PDF o il file per l’ente; dove l’invio si fa nel servizio dell’ente, si registra il numero che dà.',
        ],
      },
    ],
    screenshots: [
      { file: '21-certificati.png', caption: 'I certificati' },
      { file: '91-certificato-di-infortunio.png', caption: 'Un certificato di infortunio' },
    ],
  },
  {
    id: 'profilo-sanitario',
    menu: 'Cartella: Documenti',
    title: 'Profilo sanitario sintetico e Fascicolo',
    paths: [`${P}/profilo-sanitario`, `${P}/fascicolo-regionale`],
    summary:
      'Il Profilo Sanitario Sintetico del paziente, preparato dalla cartella e pubblicato nel Fascicolo Sanitario Elettronico; e l’apertura del Fascicolo della regione.',
    tasks: [
      {
        title: 'Pubblicare il Profilo',
        steps: [
          'Controllare le sezioni proposte dalla cartella e completare la scheda.',
          'Firmare e pubblicare; le versioni pubblicate restano in «Versioni nel Fascicolo», con «Apri il PDF».',
        ],
      },
    ],
    screenshots: [
      { file: '30-profilo-sanitario-bozza.png', caption: 'Il Profilo in bozza' },
      { file: '74-fascicolo-regionale.png', caption: 'Il Fascicolo regionale' },
    ],
  },
  {
    id: 'dati-paziente',
    menu: 'Cartella: Paziente',
    title: 'Dati amministrativi, privacy e registro',
    paths: [`${P}/amministrazione`, `${P}/privacy`, `${P}/registro`],
    summary:
      'I dati amministrativi (anagrafe, esenzioni, scelta del medico, familiari), i consensi e le deleghe del paziente, e il registro di chi ha aperto la cartella.',
    tasks: [
      {
        title: 'Esenzioni',
        steps: ['Scegliere l’esenzione, le date e «Registra l’esenzione».'],
      },
      {
        title: 'Consensi e deleghe',
        steps: [
          'In «Privacy», «Registra il consenso» o «Registra la delega», con il documento firmato allegato.',
        ],
      },
    ],
    screenshots: [
      { file: '45-dati-amministrativi.png', caption: 'I dati amministrativi' },
      { file: '26-privacy.png', caption: 'La privacy' },
    ],
  },
  {
    id: 'ricette',
    menu: 'Ricette',
    title: 'Ricette dello studio',
    paths: ['/ricette'],
    summary:
      'Tutte le ricette dello studio per stato: «In bozza», «Da firmare», «Confermate», gli invii da ripetere e le ricette rosse in DPCM.',
    tasks: [
      {
        title: 'Firmare le ricette preparate',
        steps: [
          'In «Da firmare» ci sono le ripetizioni preparate dalla segreteria, con i controlli.',
          'Il medico le apre, le controlla e le firma; quelle che non vanno si tolgono.',
        ],
      },
      {
        title: 'Ristampare',
        steps: ['«Stampa di nuovo sul modulo (PDF)» rifà il promemoria o la ricetta rossa.'],
      },
    ],
    screenshots: [
      { file: '04-ricette-da-firmare.png', caption: 'Ricette da firmare' },
      { file: '76-ricette-confermate.png', caption: 'Ricette confermate' },
    ],
  },
  {
    id: 'banche-dati',
    menu: 'Farmaci e prestazioni',
    title: 'Farmaci e prestazioni',
    paths: ['/banche-dati'],
    summary:
      'La consultazione delle banche dati: farmaci con equivalenti, note e carenze dell’AIFA, prestazioni del catalogo regionale, esenzioni e diagnosi, ognuna con la sua versione e la fonte.',
    tasks: [
      {
        title: 'Cercare un farmaco',
        steps: [
          'Scrivere il nome, il principio attivo o il codice AIC.',
          'La scheda mostra le confezioni, gli equivalenti, le note e se il farmaco è carente.',
        ],
      },
    ],
    screenshots: [
      { file: '10-farmaci-ed-equivalenti.png', caption: 'Un farmaco con gli equivalenti' },
      { file: '38-banche-dati.png', caption: 'Le banche dati' },
    ],
  },
  {
    id: 'archivio',
    menu: 'Archivio',
    title: 'Archivio',
    paths: [
      '/archivio',
      '/archivio/ricerche',
      '/archivio/infortuni',
      '/archivio/governo-clinico',
      '/archivio/governo-clinico/scheda/:area',
    ],
    summary:
      'L’esportazione dei dati dello studio, sempre possibile, in formato aperto; la ricerca dei pazienti per criteri; il governo clinico, che misura e non decide; i certificati di infortunio da inviare.',
    tasks: [
      {
        title: 'Esportare i dati',
        steps: [
          '«Scarica in JSON (un file)» o «Scarica in ZIP (CSV, JSON e file)», con o senza gli allegati.',
          'I dati sono del medico: l’esportazione è completa e si reimporta.',
        ],
      },
      {
        title: 'Cercare i pazienti per criteri',
        steps: [
          '«Apri la ricerca dei pazienti», scegliere i criteri e «Cerca».',
          'Per gli esami di laboratorio: il codice LOINC, con «Cerca l’esame nel dizionario LOINC», o il nome come sul referto; per l’ultimo valore, i due valori e l’unità del referto.',
        ],
      },
    ],
    screenshots: [{ file: '16-archivio.png', caption: 'L’archivio' }],
  },
  {
    id: 'riepiloghi',
    menu: 'Riepiloghi',
    title: 'Riepiloghi e rendicontazione',
    paths: [
      '/archivio/riepiloghi',
      '/archivio/prestazioni-aggiuntive',
      '/archivio/accessi-domiciliari',
      '/archivio/vaccinazioni-antinfluenzali',
      '/archivio/contatti-siap',
    ],
    summary:
      'I riepiloghi del mese per l’ASL e il Distretto: distinta delle prestazioni aggiuntive, accessi a domicilio, vaccinati antinfluenzali, contatti per il SIAP.',
    tasks: [
      {
        title: 'Preparare la distinta del mese',
        steps: [
          'Scegliere l’archivio e il mese, «Mostra la distinta».',
          'Controllare le righe e «Scarica la distinta in CSV» per l’invio.',
        ],
      },
    ],
    screenshots: [
      { file: '67-riepiloghi.png', caption: 'I riepiloghi' },
      { file: '79-contatti-siap.png', caption: 'I contatti per il SIAP' },
    ],
  },
  {
    id: 'strumenti',
    menu: 'Strumenti',
    title: 'Strumenti dello studio',
    paths: ['/strumenti'],
    summary:
      'L’amministrazione dello studio, divisa in sezioni per ruolo: dati dello studio, utenti e ruoli, postazioni e stampa, scanner, elenchi, modelli dei certificati, scale dello studio, informative, banche dati, AFT, importazione, registro di amministrazione e stato del servizio.',
    tasks: [
      {
        title: 'Utenti e ruoli',
        steps: [
          'L’amministratore crea gli utenti e dà i ruoli; il medico titolare conferma chi entra con «Utenti da confermare».',
        ],
      },
      {
        title: 'Stampa',
        steps: [
          'In «Postazioni e stampa» si sceglie per ogni postazione il formato del promemoria e i margini.',
        ],
      },
      {
        title: 'Scale dello studio',
        steps: [
          'Le scale che lo studio ha il diritto di usare e che il programma non contiene, come quelle di altri autori negli atti delle Regioni: un medico titolare incolla il testo in «Scale dello studio», controlla l’anteprima, dichiara il diritto di usarla e preme «Aggiungi la scala».',
          'Per cambiarla si scrive una versione nuova, che ritira quella di prima; le scale già compilate restano in cartella.',
        ],
      },
      {
        title: 'Frasi del refertante',
        steps: [
          'In «Frasi del refertante» un medico titolare scrive le parole e le espressioni da cercare nei referti, una per riga, con «Cambia le parole» e «Salva le parole». Il programma non ne ha di sue.',
          'Una parola si cerca all’inizio delle parole del testo, senza maiuscole e senza accenti: «approfond» trova anche «approfondimento».',
        ],
      },
      {
        title: 'Importare da un altro programma',
        steps: [
          'In «Importazione» si carica l’esportazione dell’altro programma o le cartelle stampate; il programma mostra dove va ogni dato prima di importarlo.',
        ],
      },
    ],
    screenshots: [
      { file: '34-strumenti.png', caption: 'Gli strumenti' },
      { file: '51-utenti-e-ruoli.png', caption: 'Utenti e ruoli' },
      { file: '53-postazioni-e-stampa.png', caption: 'Postazioni e stampa' },
    ],
  },
  {
    id: 'profilo',
    menu: 'Il proprio profilo',
    title: 'Credenziali, recapiti e novità',
    paths: ['/profilo/credenziali', '/profilo/recapiti', '/novita'],
    summary:
      'Le credenziali del medico per i servizi (Sistema TS, INPS), i recapiti di studio che vanno sui documenti e le novità di ogni versione del programma.',
    tasks: [
      {
        title: 'Credenziali dei servizi',
        steps: [
          'Il medico scrive le credenziali di ogni servizio e «Salva»; il programma le conserva cifrate.',
          'Quando scadono, «Oggi» lo dice.',
        ],
      },
      {
        title: 'Recapiti di studio',
        steps: ['Indirizzo e telefono dello studio per i documenti; «Salva i recapiti».'],
      },
    ],
    screenshots: [
      { file: '19-credenziali.png', caption: 'Le credenziali' },
      { file: '15-recapiti.png', caption: 'I recapiti' },
    ],
  },
];

/** Il capitolo di una pagina, dalle rotte dell'interfaccia; il più preciso vince. */
export function helpChapterFor(pathname: string): HelpChapter | undefined {
  const parts = pathname.replace(/\/+$/, '').split('/');
  let best: { c: HelpChapter; score: number } | undefined;
  for (const c of HELP_CHAPTERS) {
    for (const p of c.paths) {
      const pp = p.replace(/\/+$/, '').split('/');
      if (pp.length !== parts.length) continue;
      if (!pp.every((seg, i) => seg.startsWith(':') || seg === parts[i])) continue;
      const score = pp.filter((seg) => !seg.startsWith(':')).length;
      if (!best || score > best.score) best = { c, score };
    }
  }
  return best?.c;
}

export function helpChapter(id: string): HelpChapter | undefined {
  return HELP_CHAPTERS.find((c) => c.id === id);
}

/** Le schermate citate dai capitoli, le sole che il servizio dà. */
export const HELP_SCREENSHOTS: ReadonlySet<string> = new Set(
  HELP_CHAPTERS.flatMap((c) => (c.screenshots ?? []).map((s) => s.file)),
);
