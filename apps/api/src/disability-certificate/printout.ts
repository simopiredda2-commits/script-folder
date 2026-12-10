import {
  DISABILITY_ASSESSMENT_LABELS,
  DISABILITY_DECLARATION_LABELS,
  DISABILITY_DOMICILE_KIND_LABELS,
  DISABILITY_REPRESENTATIVE_ROLE_LABELS,
  italianDate,
  PRE_REFORM_ANSWER_LABELS,
  PRE_REFORM_DECLARATION_LABELS,
  PRE_REFORM_PURPOSE_LABELS,
  romeDateTime,
  type DisabilityAddress,
  type DisabilityCertificateInput,
  type DisabilityCertificateStatus,
  type DisabilityDocumentationEntry,
  type DisabilityIcd9,
  type PreReformAnswer,
  type PreReformDeclaration,
  type WorkInjuryIssue,
} from '@mmg/domain';
import { day, section, t, yesNo } from '../work-injury/printout';

/**
 * La scheda del certificato medico introduttivo (D427): i dati nell'ordine dei passaggi del servizio
 * online dell'INPS (tutorial per i medici certificatori del 25/05/2026), righe «etichetta: valore»,
 * da ricopiare nel servizio. Non è il certificato: il certificato è quello che il medico invia
 * dal servizio dell'INPS. Nessuna formula scritta dal programma: le attestazioni sono quelle
 * scelte dal medico, con le parole del servizio.
 */

/** Le patologie del DM 94/2025 riconosciute nei codici, con le voci da allegare. */
export type DocumentationGroup = {
  pathology: string;
  codes: string[];
  entries: DisabilityDocumentationEntry[];
};

export interface CertificateState {
  status: DisabilityCertificateStatus;
  /** Per una bozza: i problemi e gli avvisi ancora aperti. */
  problems: WorkInjuryIssue[];
  warnings: WorkInjuryIssue[];
  sent: { at: Date; number: string } | null;
  /** Il certificato di prima (legge 50/2026, D436), con il termine della domanda dopo l'invio. */
  oldProcedure: { deadline: string | null } | null;
  documentation: DocumentationGroup[];
  /** Il paziente è minorenne al giorno del certificato. */
  minor: boolean;
  /** L'elenco del DM 94/2025 in uso, o perché non c'è. */
  documentationSource: string;
}

const address = (a: DisabilityAddress | null | undefined) => {
  if (!a) return '';
  const street = [t(a.street), t(a.number)].filter(Boolean).join(' ');
  const town = [t(a.postalCode), t(a.town)].filter(Boolean).join(' ');
  const where = town && t(a.province) ? `${town} (${t(a.province).toUpperCase()})` : town;
  return [street, where].filter(Boolean).join(', ');
};

/** Le voci del decreto: i paragrafi come sono, le voci con il segno del loro livello. */
const MARK = ['', '– ', '· ', '·· '];
const entryLine = (e: DisabilityDocumentationEntry) => `${MARK[e.level] ?? '·· '}${e.item}`;

/** Le voci di una patologia per parte: 2.1 da allegare, 2.2 se disponibile. */
export function documentationParagraphs(groups: DocumentationGroup[], source: string): string[] {
  const out = groups.map((g) => {
    const lines = [
      `Documentazione del DM 10 aprile 2025, n. 94 – ${g.pathology} (${g.codes.join(', ')})`,
    ];
    for (const [part, title] of [
      ['2.1', 'Da allegare (punto 2.1):'],
      ['2.2', 'Da allegare se disponibile (punto 2.2):'],
    ] as const) {
      const entries = g.entries.filter((e) => e.part === part);
      if (entries.length) lines.push(title, ...entries.map(entryLine));
    }
    return lines.join('\n');
  });
  // La fonte una volta sola, dopo le patologie.
  return out.length && source ? [...out, `Fonte: ${source}`] : out;
}

const assessments = (c: DisabilityCertificateInput) =>
  c.assessments.map((a) => DISABILITY_ASSESSMENT_LABELS[a]).join('; ');
const declarations = (c: DisabilityCertificateInput) =>
  c.declarations.map((d) => DISABILITY_DECLARATION_LABELS[d]).join('; ');

function domicileElection(c: DisabilityCertificateInput): [string, string][] {
  const e = c.domicileElection;
  return [
    [
      'Elezione di domicilio (art. 8, c. 4, del D.Lgs. 62/2024)',
      DISABILITY_DOMICILE_KIND_LABELS[e.kind],
    ],
    ['Associazione', e.kind === 'associazione' ? t(e.association) : ''],
    ['Denominazione', e.kind === 'nessuna' ? '' : t(e.name)],
    ['Indirizzo dell’ufficio', e.kind === 'nessuna' ? '' : t(e.address)],
  ];
}

const codes = (list: DisabilityIcd9[]) =>
  list.map((x) => [t(x.code), t(x.description)].filter(Boolean).join(' – ')).join('; ');

/**
 * Un blocco della scheda: una sezione con le sue righe, o un paragrafo già scritto (lo stato in
 * testa, la documentazione del DM 94/2025). Le sezioni sono anche i dati da copiare nel servizio.
 */
type Block = string | { title: string; rows: [string, string][] };
const sec = (title: string, rows: [string, string][]): Block => ({ title, rows });
const rendered = (blocks: Block[]) =>
  blocks.map((b) => (typeof b === 'string' ? b : section(b.title, b.rows)));

/** L'integrativo dice quale certificato integra (D437; messaggio INPS n. 1980/2025). */
const supplementaryBlock = (c: DisabilityCertificateInput): Block[] =>
  c.kind === 'supplementary'
    ? [sec('Certificato integrativo', [['Integra il certificato n.', t(c.integrates?.inpsNumber)]])]
    : [];

/** In testa: per una bozza i problemi e gli avvisi, per un certificato inviato l'invio. */
function headOf(s: CertificateState): string[] {
  const head: string[] = [];
  if (s.status === 'draft' && s.problems.length)
    head.push(
      ['Da completare prima dell’invio:', ...s.problems.map((i) => `– ${i.message}`)].join('\n'),
    );
  if (s.status === 'draft' && s.warnings.length)
    head.push(['Da guardare:', ...s.warnings.map((i) => `– ${i.message}`)].join('\n'));
  if (s.sent)
    head.push(
      section('Invio all’INPS', [
        ['Numero del certificato', s.sent.number],
        ['Inviato il', romeDateTime(s.sent.at)],
        [
          'Domanda amministrativa (90 giorni dall’invio) entro',
          s.oldProcedure?.deadline ? italianDate(s.oldProcedure.deadline) : '',
        ],
        [
          'Ricevuta',
          s.oldProcedure
            ? 'si stampa dal servizio dell’INPS e si consegna al paziente, con il numero del certificato da riportare nella domanda'
            : '',
        ],
      ]),
    );
  return head;
}

/** I paragrafi della scheda: lo stato in testa, poi i passaggi del servizio dell'INPS. */
function certificateBlocks(c: DisabilityCertificateInput, s: CertificateState): Block[] {
  const head = headOf(s);
  const p = c.patient;
  const doc = p.document;
  const r = c.representative;
  const d = c.doctor;
  const out: Block[] = [
    ...head,
    ...supplementaryBlock(c),
    sec('Passaggio 1 – Anagrafica', [
      ['Cognome', t(p.lastName)],
      ['Nome', t(p.firstName)],
      ['Codice fiscale', t(p.fiscalCode)],
      ['Data di nascita', day(p.birthDate)],
      ['Luogo di nascita', t(p.birthPlace)],
      [s.minor ? 'Cellulare del rappresentante legale' : 'Cellulare', t(p.mobile)],
      [s.minor ? 'Email del rappresentante legale' : 'Email', t(p.email)],
      ['PEC', t(p.pec)],
      ['Numero di identificazione della tessera sanitaria', t(p.healthCardNumber)],
      ['Documento d’identità', t(doc.kind)],
      ['Numero del documento', t(doc.number)],
      ['Rilasciato da', t(doc.issuedBy)],
      ['Data di emissione', day(doc.issuedOn)],
      ['Data di scadenza', day(doc.expiresOn)],
      ['Residenza', address(p.residence)],
      ['Domicilio, se diverso dalla residenza', address(p.domicile)],
      ['Struttura residenziale', t(p.domicile?.facility)],
    ]),
    r
      ? sec('Passaggio 2 – Rappresentante legale', [
          ['In qualità di', r.role ? DISABILITY_REPRESENTATIVE_ROLE_LABELS[r.role] : ''],
          ['Cognome', t(r.lastName)],
          ['Nome', t(r.firstName)],
          ['Codice fiscale', t(r.fiscalCode)],
          ['Data di nascita', day(r.birthDate)],
          ['Luogo di nascita', t(r.birthPlace)],
        ])
      : sec('Passaggio 2 – Rappresentante legale', [['Rappresentante legale', 'nessuno']]),
  ];
  if (c.elderly.chronicDisease !== null || c.elderly.functionalDecline !== null)
    out.push(
      sec('Paziente di almeno 70 anni (legge 20 aprile 2026, n. 50)', [
        ['Almeno una patologia cronica', yesNo(c.elderly.chronicDisease)],
        [
          'Progressiva riduzione delle funzioni fisiologiche con il rischio di perdere l’autonomia (art. 27, c. 2, del D.Lgs. 29/2024)',
          yesNo(c.elderly.functionalDecline),
        ],
      ]),
    );
  out.push(
    sec('Passaggio 3 – Diagnosi', [
      [
        'Il paziente è stato informato che il certificato avvia il procedimento della valutazione di base',
        yesNo(c.informed),
      ],
      ['Accertamenti richiesti oltre alla valutazione di base', assessments(c)],
      ['Il paziente dichiara di essere già invalido per cause di', t(c.alreadyDisabledFor)],
      [
        'Anamnesi e catamnesi (con gli esiti delle terapie farmacologiche, chirurgiche e riabilitative)',
        t(c.history),
      ],
      ['Decorso e prognosi', t(c.course)],
      ['Diagnosi', t(c.diagnosis)],
      ['Codici ICD-9-CM', codes(c.icd9)],
      ['Il medico certifica che', declarations(c) || 'nessuna delle attestazioni'],
    ]),
    ...documentationParagraphs(s.documentation, s.documentationSource),
    sec('Passaggio 4 – Certificazione del medico', [
      [
        'Valutazione agli atti, senza la visita diretta (art. 12, c. 2, lett. m, del D.Lgs. 62/2024)',
        yesNo(c.recordsOnly),
      ],
      ['Il paziente aderisce ai servizi proattivi dell’INPS', yesNo(c.proactiveServices)],
      ...domicileElection(c),
      ['Medico: cognome', t(d.lastName)],
      ['Medico: nome', t(d.firstName)],
      ['Numero di iscrizione all’ordine provinciale', t(d.orderNumber)],
      ['Luogo', t(d.place)],
      ['Data', day(d.date)],
    ]),
    sec('Passaggio 5 – Documentazione sanitaria (PDF, al più 2 MB ciascuno)', [
      [
        'Documenti da caricare',
        c.documents.map((f) => `${f.name} (${Math.ceil(f.size / 1024)} kB)`).join('; '),
      ],
    ]),
  );
  if (c.recordsOnly && !s.minor)
    out.push(
      sec('Passaggio 6 – Questionario WHODAS 2.0', [
        [
          'Questionario',
          'si compila nel servizio dell’INPS con le risposte del paziente (non per i minori)',
        ],
      ]),
    );
  return out;
}

/**
 * La scheda del certificato di prima della riforma (D436): i dati nell'ordine del modulo del
 * servizio dell'INPS (schermate del 9/12/2026), con le parole del fac-simile dell'INPS. Le
 * attestazioni non scelte si scrivono con «no», perché il servizio le mostra tutte.
 */
function preReformBlocks(c: DisabilityCertificateInput, s: CertificateState): Block[] {
  const p = c.patient;
  const pr = c.preReform;
  const d = c.doctor;
  const has = (k: PreReformDeclaration) => yesNo(c.declarations.includes(k));
  const answer = (v: PreReformAnswer | null) => (v ? PRE_REFORM_ANSWER_LABELS[v] : '');
  const subject = sec('Sezione 1 – Dati del soggetto', [
    ['Codice fiscale', t(p.fiscalCode)],
    ['Cognome', t(p.lastName)],
    ['Nome', t(p.firstName)],
    ['Sesso', t(pr.sex)],
    ['Data di nascita', day(p.birthDate)],
    ['Luogo di nascita', t(p.birthPlace)],
    ['Residenza', address(p.residence)],
    ['ASL di appartenenza', t(pr.asl)],
    ['Domicilio, se diverso dalla residenza', address(p.domicile)],
  ]);
  const walking: [string, string] = [
    'Impossibilitata a deambulare senza l’aiuto permanente di un accompagnatore',
    answer(pr.walking),
  ];
  const dailyLife: [string, string] = [
    'Non in grado di compiere gli atti quotidiani della vita senza assistenza continua',
    answer(pr.dailyLife),
  ];
  const doctor = sec('Medico curante', [
    ['Cognome', t(d.lastName)],
    ['Nome', t(d.firstName)],
    ['Numero di iscrizione all’ordine provinciale dei medici', t(d.orderNumber)],
    ['Luogo', t(d.place)],
    ['Data', day(d.date)],
  ]);
  // L'integrativo di prima: la diagnosi, le risposte per l'indennità di accompagnamento e la
  // richiesta di visita domiciliare (circolare INPS n. 42/2025, par. 1.2; D437).
  if (c.kind === 'supplementary')
    return [
      ...headOf(s),
      sec('Certificato integrativo (circolare INPS n. 42/2025, par. 1.2)', [
        ['Tipo di certificato', 'integrativo'],
        ['Integra il certificato n.', t(c.integrates?.inpsNumber)],
      ]),
      subject,
      sec('Sezione 2 – Elementi clinici', [
        ['Diagnosi', t(c.diagnosis)],
        ['Codici ICD-9-CM', codes(c.icd9)],
      ]),
      sec('Si certifica che la persona è', [
        walking,
        dailyLife,
        [PRE_REFORM_DECLARATION_LABELS.intrasportabilita, has('intrasportabilita')],
      ]),
      doctor,
    ];
  return [
    ...headOf(s),
    sec('Condizione di non autosufficienza (legge 20 aprile 2026, n. 50)', [
      ['Almeno una patologia cronica', yesNo(c.elderly.chronicDisease)],
      [
        'Condizioni cliniche con la progressiva riduzione delle funzioni fisiologiche e il rischio di perdita dell’autonomia (art. 27, c. 2, del D.Lgs. 29/2024)',
        yesNo(c.elderly.functionalDecline),
      ],
      ['Tipo di certificato', 'introduttivo'],
    ]),
    subject,
    sec('Sezione 2 – Elementi clinici', [
      ['Anamnesi', t(c.history)],
      ['Obiettività', t(pr.objectivity)],
      ['Diagnosi', t(c.diagnosis)],
      ['Codici ICD-9-CM', codes(c.icd9)],
    ]),
    sec('Ulteriori elementi di rilievo', [
      ['Ulteriore specificazione della patologia', t(pr.furtherSpecification)],
      ['Terapia', t(pr.therapy)],
    ]),
    sec('Il certificato è rilasciato ai fini della domanda di', [
      ['Fine della domanda', pr.purposes.map((x) => PRE_REFORM_PURPOSE_LABELS[x]).join('; ')],
    ]),
    sec('Si certifica che la persona è', [
      walking,
      dailyLife,
      [PRE_REFORM_DECLARATION_LABELS.neoplasia, has('neoplasia')],
      [PRE_REFORM_DECLARATION_LABELS.gravita, has('gravita')],
      [PRE_REFORM_DECLARATION_LABELS.intrasportabilita, has('intrasportabilita')],
      ['Affetta da patologia di competenza ANFFAS', yesNo(pr.anffas)],
    ]),
    sec('Segnalazioni', [
      [
        'Patologie di disabilità intellettiva e/o relazionale (codice ICD-9-CM)',
        pr.intellectualDisability ? codes([pr.intellectualDisability]) : 'nessuna',
      ],
      [PRE_REFORM_DECLARATION_LABELS.fatto_di_terzi, has('fatto_di_terzi')],
      ['Specialista in commissione', t(pr.commissionSpecialist)],
    ]),
    doctor,
  ];
}

/** I paragrafi della scheda del certificato della riforma. */
export const certificateParagraphs = (c: DisabilityCertificateInput, s: CertificateState) =>
  rendered(certificateBlocks(c, s));

/** I paragrafi della scheda del certificato di prima della riforma. */
export const preReformParagraphs = (c: DisabilityCertificateInput, s: CertificateState) =>
  rendered(preReformBlocks(c, s));

/** I dati di una sezione del servizio dell'INPS, da copiare uno per uno (D437). */
export interface ServiceFieldGroup {
  titolo: string;
  campi: { etichetta: string; valore: string }[];
}

/**
 * I dati da copiare nel servizio dell'INPS, sezione per sezione, come nella scheda: solo i campi
 * scritti, senza lo stato in testa e senza la documentazione del decreto, che non si copiano.
 */
export function serviceFields(c: DisabilityCertificateInput, minor: boolean): ServiceFieldGroup[] {
  const state: CertificateState = {
    status: 'sent',
    problems: [],
    warnings: [],
    sent: null,
    oldProcedure: null,
    documentation: [],
    minor,
    documentationSource: '',
  };
  const blocks =
    c.procedure === 'pre_reform' ? preReformBlocks(c, state) : certificateBlocks(c, state);
  return blocks
    .filter((b): b is Exclude<Block, string> => typeof b !== 'string')
    .map((b) => ({
      titolo: b.title,
      campi: b.rows.filter(([, v]) => v).map(([etichetta, valore]) => ({ etichetta, valore })),
    }))
    .filter((g) => g.campi.length > 0);
}
