/**
 * Le risposte del programma alla checklist dell'accreditamento FSE 2.0 per i casi del Profilo
 * Sanitario Sintetico (D305): applicabilità con il motivo, e, per i casi applicabili che
 * finiscono in errore, come il programma gestisce l'errore.
 *
 * I casi KO del documento il programma non li può produrre: per ognuno c'è il motivo dall'elenco
 * della checklist («LISTA VALORI») e una nota con la ragione nel codice. Le prove del giro
 * (packages/integrations/test/fse-accreditamento.test.ts) mostrano che i guasti che il documento
 * potrebbe avere li ferma lo schematron prima del Gateway. Il caso 476, obbligatorio al primo
 * accreditamento, e il 477 hanno tutte le sezioni richieste dall'1/12/2026 (D307, D309).
 */

export type Rationale =
  | 'Campo/sezione non gestito/a in modo strutturato dall’applicativo'
  | 'Campo obbligatorio'
  | 'Campo valorizzato di default'
  | 'Campo valorizzato in automatico tramite dati recuperati da servizi esterni'
  | 'Campo valorizzabile tramite selezione da un set di valori ammessi'
  | 'L’applicativo effettua controlli preventivi sul dato inserito'
  | 'Altro (specificare)';

export interface ErrorHandling {
  blocking: boolean;
  visibleToUser: boolean;
  /** Il messaggio che il medico vede. */
  message: string;
  backoffice: boolean;
  retryQueue: boolean;
  manualResend: boolean;
  handling: string;
}

export type ChecklistAnswer =
  | { applicable: true; errorHandling?: ErrorHandling; note?: string }
  | { applicable: false; rationale: Rationale; other?: string; note: string };

const SCHEMATRON =
  'Prima del Gateway il programma controlla il documento con lo schematron ufficiale e, se trova un errore, non lo manda.';

/** Le risposte, per identificativo del caso nella checklist 9.1.1. */
export const CHECKLIST_ANSWERS: Readonly<Record<number, ChecklistAnswer>> = {
  30: {
    applicable: false,
    rationale: 'Campo valorizzato di default',
    note: 'Il token lo scrive il programma: purpose_of_use vale TREATMENT nella validazione e nella creazione, UPDATE nelle modifiche.',
  },
  38: {
    applicable: false,
    rationale: 'Campo valorizzato di default',
    note: 'Il token lo scrive il programma: action_id viene dall’operazione (CREATE, UPDATE o DELETE), mai da un dato inserito.',
  },
  46: {
    applicable: true,
    errorHandling: {
      blocking: true,
      visibleToUser: true,
      message:
        'Gateway: nessuna risposta in tempo. Il Profilo resta salvato: ripeti la validazione più tardi, finché il Gateway risponde.',
      backoffice: false,
      retryQueue: false,
      manualResend: true,
      handling:
        'La validazione parte quando il medico la chiede dalla pagina del Profilo. Se il Gateway non risponde in tempo, il programma registra la chiamata tra gli invii del Profilo, lascia il Profilo salvato com’era e lo dice al medico con il messaggio, che lo invita a ripetere la validazione più tardi, finché il Gateway risponde. Non ci sono una coda automatica né un operatore di backoffice: il medico ripete la validazione con lo stesso pulsante «Valida con il Gateway». Senza la validazione il Profilo non si firma e non si pubblica.',
    },
  },
  175: {
    applicable: false,
    rationale: 'L’applicativo effettua controlli preventivi sul dato inserito',
    note: `Il codice fiscale si controlla e si scrive in maiuscolo quando si inserisce. ${SCHEMATRON}`,
  },
  177: {
    applicable: false,
    rationale: 'L’applicativo effettua controlli preventivi sul dato inserito',
    note: `L’indirizzo dell’assistito entra nel documento solo completo, con il comune. ${SCHEMATRON}`,
  },
  178: {
    applicable: false,
    rationale: 'Campo obbligatorio',
    note: `Nome e cognome dell’assistito sono obbligatori nell’anagrafica. ${SCHEMATRON}`,
  },
  179: {
    applicable: false,
    rationale: 'Campo valorizzabile tramite selezione da un set di valori ammessi',
    note: 'Il sesso si sceglie tra i valori ammessi e il programma lo scrive con il codice del dizionario HL7.',
  },
  180: {
    applicable: false,
    rationale: 'Campo/sezione non gestito/a in modo strutturato dall’applicativo',
    note: 'Il Profilo del programma non riporta i contatti dei familiari (participant/associatedEntity).',
  },
  181: {
    applicable: false,
    rationale: 'Campo valorizzato di default',
    note: `Nella lista dei problemi act/code lo scrive sempre il programma. ${SCHEMATRON}`,
  },
  182: {
    applicable: false,
    rationale: 'Altro (specificare)',
    other:
      'La sezione dello stato funzionale si scrive solo quando il medico registra la capacità motoria, sempre con la sua voce: una sezione senza dati non si produce.',
    note: 'Nella prova locale questo guasto non lo trovano né lo schematron né il controllo dei dizionari: lo impedisce la costruzione del documento.',
  },
  // Dal 1/12/2026 il Profilo scrive le vaccinazioni (D307).
  183: {
    applicable: false,
    rationale: 'Campo valorizzato di default',
    note: `Il Profilo scrive le vaccinazioni: lo stato della somministrazione lo scrive il programma, sempre «completed». ${SCHEMATRON}`,
  },
  // Dal 1/12/2026 il Profilo scrive le visite e i ricoveri (D309).
  184: {
    applicable: false,
    rationale: 'Campo valorizzato di default',
    note: `La sezione delle visite e dei ricoveri si scrive solo con le visite e i ricoveri registrati, ognuno con la sua voce: una sezione senza dati non si produce. ${SCHEMATRON}`,
  },
  185: {
    applicable: false,
    rationale: 'Campo valorizzato di default',
    note: `Il periodo della terapia (effectiveTime) lo scrive sempre il programma. ${SCHEMATRON}`,
  },
  186: {
    applicable: false,
    rationale: 'Campo valorizzabile tramite selezione da un set di valori ammessi',
    note: `Il grado di parentela si sceglie tra i valori del dizionario. ${SCHEMATRON}`,
  },
  187: {
    applicable: false,
    rationale: 'Campo valorizzato di default',
    note: `Il periodo dell’allergia (effectiveTime) lo scrive sempre il programma. ${SCHEMATRON}`,
  },
  188: {
    applicable: false,
    rationale: 'Campo valorizzato di default',
    note: `L’agente dell’allergia (participant) lo scrive sempre il programma, dal codice o dal nome della sostanza. ${SCHEMATRON}`,
  },
  189: {
    applicable: false,
    rationale: 'Campo valorizzabile tramite selezione da un set di valori ammessi',
    note: 'La capacità motoria si sceglie tra i valori del dizionario del Ministero.',
  },
  190: {
    applicable: false,
    rationale: 'Campo valorizzato di default',
    note: `signatureCode lo scrive il programma, sempre con «S». ${SCHEMATRON}`,
  },
  469: {
    applicable: false,
    rationale: 'Campo valorizzato di default',
    note: `Il livello di riservatezza lo scrive sempre il programma. ${SCHEMATRON}`,
  },
  476: {
    applicable: true,
    note: 'Caso obbligatorio al primo accreditamento per il PSS.',
  },
  // Dal 1/12/2026 il Profilo ha tutte le sezioni del caso, esami compresi (D307, D309).
  477: {
    applicable: true,
    note: 'Il documento con tutte le sezioni del caso 476, più i parametri vitali e gli esami.',
  },
  478: {
    applicable: false,
    rationale: 'Altro (specificare)',
    other:
      'Caso riservato ai programmi già accreditati per il PSS (fast track): questo è il primo accreditamento.',
    note: 'Nella prova locale il documento con le sole sezioni obbligatorie è valido.',
  },
};
