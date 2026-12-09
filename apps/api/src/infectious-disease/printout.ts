import {
  INFECTIOUS_CASE_CLASS_LABELS,
  INFECTIOUS_SENDING_MEANS_LABELS,
  infectiousDeadline,
  italianDate,
  romeDateTime,
  type InfectiousDiseaseInput,
  type InfectiousDiseaseStatus,
  type InfectiousSendingMeans,
  type WorkInjuryIssue,
} from '@mmg/domain';
import { day, section, t, yesNo } from '../work-injury/printout';

/**
 * La scheda della segnalazione di malattia infettiva e l'informativa al paziente (D426). La scheda
 * dà i dati del set base dell'allegato B del DM 7 marzo 2022 (§ 4.1), nell'ordine dell'allegato:
 * righe «etichetta: valore», nessuna formula scritta dal programma. L'informativa è il testo
 * dell'allegato C, trascritto dalla Gazzetta Ufficiale n. 82 del 7/4/2022, con gli spazi da
 * compilare riempiti dai dati che il medico ha scritto; dove mancano, restano gli spazi del
 * modello, da compilare a mano.
 */

/** Gli spazi del modello, dove il dato manca: le stesse linee dell'allegato C. */
const BLANK_CONTROLLER = '_____________';
const BLANK_DPO = '________________';
const BLANK_DPO_EMAIL = '____________';

const caseClass = (c: InfectiousDiseaseInput['caseClass']) =>
  c ? INFECTIOUS_CASE_CLASS_LABELS[c] : '';

/** Il termine della segnalazione per la scheda: «12 ore (art. 5, c. 1, lett. a), entro …». */
export function deadlineText(c: Pick<InfectiousDiseaseInput, 'detectedAt' | 'disease'>): string {
  const d = infectiousDeadline(c.detectedAt, c.disease?.alert);
  if (d.hours === null) return '';
  const letter = d.hours === 12 ? 'a' : 'b';
  return `${d.hours} ore (art. 5, c. 1, lett. ${letter})${d.by ? `, entro il ${romeDateTime(d.by)}` : ''}`;
}

export interface ReportState {
  status: InfectiousDiseaseStatus;
  /** Il destinatario: quello dell'invio, o quello proposto per una bozza. */
  recipient: string;
  sent: { at: Date; means: InfectiousSendingMeans; note: string | null } | null;
  issues: WorkInjuryIssue[];
}

/** I paragrafi della scheda: lo stato in testa, poi i dati dell'allegato B. */
export function reportParagraphs(c: InfectiousDiseaseInput, s: ReportState): string[] {
  const head: string[] = [];
  if (s.status === 'draft' && s.issues.length)
    head.push(
      ['Da completare prima dell’invio:', ...s.issues.map((i) => `– ${i.message}`)].join('\n'),
    );
  if (s.sent)
    head.push(
      section('Invio', [
        ['Inviata il', romeDateTime(s.sent.at)],
        ['Mezzo', INFECTIOUS_SENDING_MEANS_LABELS[s.sent.means]],
        ['Destinatario', s.recipient],
        ['Nota', t(s.sent.note)],
      ]),
    );
  const d = c.disease;
  const p = c.patient;
  const h = c.hospital;
  const n = c.notice;
  const doctor = c.doctor;
  return [
    ...head,
    section('Segnalazione', [
      ['Malattia', t(d?.name)],
      ['Codice ICD-9-CM (allegato A)', d?.listed ? t(d.icd9) : 'malattia non compresa nell’elenco'],
      ['Codice della malattia nel sistema PREMAL', d?.listed ? t(d.premalCode) : ''],
      ['Malattia che genera allerta', yesNo(d?.alert)],
      ['Classificazione del caso', caseClass(c.caseClass)],
      ['Caso rilevato il', c.detectedAt ? romeDateTime(c.detectedAt) : ''],
      ['Termine della segnalazione', deadlineText(c)],
      [
        'Caso facente parte di un focolaio epidemico',
        c.outbreak === null ? 'non noto' : yesNo(c.outbreak),
      ],
      ['Destinatario', s.sent ? '' : s.recipient],
    ]),
    section('Paziente', [
      ['Cognome', t(p.lastName)],
      ['Nome', t(p.firstName)],
      ['Sesso', p.sex === 'M' ? 'maschio' : p.sex === 'F' ? 'femmina' : ''],
      ['Data di nascita', day(p.birthDate)],
      ['Luogo di nascita', t(p.birthPlace)],
      ['Codice fiscale', t(p.fiscalCode)],
      ['Codice identificativo (STP, ENI, TEAM)', t(p.otherId)],
      ['Cittadinanza', t(p.citizenship)],
      ['Professione', t(p.occupation)],
      ['Residenza', t(p.residence)],
      ['ASL di residenza', t(p.residenceAsl)],
      ['Domicilio, se diverso dalla residenza', t(p.domicile)],
      ['ASL di domicilio', t(p.domicileAsl)],
      ['Recapito telefonico', t(p.phone)],
    ]),
    section('Dati sanitari', [
      ['Data di inizio dei sintomi', day(c.symptomsOnset)],
      ['Comune di inizio dei sintomi', t(c.symptomsPlace)],
      ['Ricovero ospedaliero', yesNo(h.admitted)],
      ['Struttura', t(h.facility)],
      ['Reparto', t(h.ward)],
      ['Motivo del ricovero', t(h.reason)],
      ['Data del ricovero', day(h.admittedOn)],
      ['Data della dimissione', day(h.dischargedOn)],
      ['Data della diagnosi', day(c.diagnosisDate)],
    ]),
    section('Informazioni per la classificazione del caso', [
      ['Informazioni cliniche', t(c.clinicalInfo)],
      ['Informazioni epidemiologiche', t(c.epidemiologicalInfo)],
      ['Laboratorio', t(c.laboratory.kind)],
      ['Data del prelievo', day(c.laboratory.sampleDate)],
      ['Esiti di laboratorio', t(c.laboratory.detail)],
    ]),
    section('Altri dati', [['Note', t(c.notes)]]),
    section('Informativa al paziente (art. 4, c. 3)', [
      ['Data', n.given ? day(n.on) : ''],
      ['A chi', n.given ? t(n.to) : ''],
      ['Non data, perché', n.given === false ? t(n.reasonNot) : ''],
    ]),
    section('Medico segnalatore', [
      ['Cognome e nome', [doctor.lastName, doctor.firstName].map(t).filter(Boolean).join(' ')],
      ['Ruolo e struttura', t(doctor.role)],
      ['Telefono', t(doctor.phone)],
      ['Fax', t(doctor.fax)],
      ['Posta elettronica', t(doctor.email)],
    ]),
  ].filter((x) => x.includes('\n') || head.includes(x));
}

/**
 * L'informativa dell'allegato C, con i dati scritti dal medico negli spazi del modello. Il testo è
 * quello della Gazzetta, compreso «con le modalità di indicate», che si lascia com'è stampato.
 */
export function noticeParagraphs(n: InfectiousDiseaseInput['notice']): string[] {
  const controller = t(n.controller) || BLANK_CONTROLLER;
  const dpo = t(n.dpo) || BLANK_DPO;
  const dpoEmail = t(n.dpoEmail) || BLANK_DPO_EMAIL;
  const contacts =
    t(n.contacts) ||
    'inserire dati di contatto, es.: indirizzo di posta elettronica istituzionale...';
  return [
    `La presente Struttura Sanitaria ${controller}, titolare del trattamento dei dati, informa che i dati personali forniti saranno trattati ai fini della raccolta dati nel Sistema di segnalazione delle malattie infettive (PREMAL) istituito presso il Ministero della Salute, di cui quest’ultimo è titolare.`,
    `Il Responsabile della Protezione dei Dati è ${dpo}, contattabile al seguente indirizzo di posta elettronica ${dpoEmail}.`,
    'I dati personali saranno trattati ai fini della raccolta nel Sistema di segnalazione delle malattie infettive (PREMAL) istituito presso il Ministero della Salute, al fine di ottimizzare il flusso informativo delle malattie infettive, onde consentire alle aziende sanitarie locali, alle regioni e province autonome di Trento e di Bolzano e al Ministero della salute di disporre dei dati necessari per la sorveglianza delle malattie infettive sul territorio nazionale.',
    'La raccolta dei dati è obbligatoria in ottemperanza al decreto del Presidente del Consiglio dei Ministri del 3 marzo 2017, alla decisione 1082/2013/UE del Parlamento europeo e del Consiglio del 22 ottobre 2013, al regolamento Sanitario Internazionale 2005, adottato dalla 58ª Assemblea Mondiale della Sanità in data 23 maggio 2005 e in vigore dal 15 giugno 2007, nonché al regolamento 851/2004/CE del Parlamento europeo e del Consiglio del 21 aprile 2004.',
    'I titolari del trattamento dei dati contenuti nel sistema PREMAL raccolgono solo i dati che sono adeguati, pertinenti e limitati a quanto necessario rispetto al perseguimento delle finalità previste nel secondo capoverso della presente informativa, i quali vengono trattati e conservati in conformità alle previsioni contenute nel regolamento (UE) 2016/679 del Parlamento europeo e del Consiglio del 27 aprile 2016.',
    'I dati personali contenuti nel sistema PREMAL sono trattati esclusivamente da personale appositamente designato dal titolare del trattamento e previa sottoposizione dei designati che non sono tenuti per legge al segreto professionale a regole di condotta analoghe al segreto professionale, stabilite dal titolare del trattamento dei dati.',
    'I titolari del trattamento dei dati trattano i dati individuali esclusivamente mediante un sistema di codifica, che non consente l’identificazione diretta dell’interessato.',
    'I dati personali forniti saranno trattati secondo il seguente flusso:',
    '1. il medico, che, nell’esercizio delle sue funzioni, rilevi un caso di malattia infettiva, diffusiva o sospetta di esserlo ha l’obbligo di segnalarlo alla struttura preposta dell’Azienda Sanitaria competente per territorio. Il medico segnalatore è tenuto ad adottare misure tecniche e organizzative adeguate per garantire un livello di sicurezza adeguato al rischio a garanzia della riservatezza e confidenzialità dei dati trattati, tali da assicurare l’integrità del contenuto della segnalazione e la certezza del destinatario della stessa;',
    '2. la competente struttura sanitaria della Azienda Sanitaria effettua l’indagine epidemiologica e assume i provvedimenti di sanità pubblica di competenza, completa la segnalazione, trasmettendola alla struttura della regione o provincia autonoma di appartenenza, preposta alle funzioni di sanità pubblica;',
    '3. nell’ipotesi in cui l’Azienda Sanitaria cui pervenga la segnalazione da parte del medico sia diversa da quella di residenza del soggetto cui si riferisce il caso di malattia, l’Azienda Sanitaria che ha ricevuto la segnalazione è tenuta a darne comunicazione alla Azienda Sanitaria di residenza, che, a sua volta, integra se necessario le informazioni disponibili, assume i provvedimenti di sanità pubblica di competenza e la trasmette alla struttura della regione o provincia autonoma di appartenenza, preposta alle funzioni di sanità pubblica. Per la conferma della diagnosi effettuata, la struttura sanitaria dell’Azienda Sanitaria può avvalersi di un competente laboratorio di riferimento, da designare, se esterno al titolare, responsabile del trattamento ai sensi dell’articolo 28 del regolamento (UE) 2016/679; la struttura della regione o provincia autonoma preposta valuta se adottare le misure di sanità pubblica di competenza, completa se necessario i dati e li trasmette alla Direzione generale del Ministero della salute competente per la prevenzione delle malattie infettive che valuta le eventuali misure di sanità pubblica da adottare a livello nazionale e internazionale.',
    'Nel sistema PREMAL sono raccolti, trattati e conservati i dati di cui ai punti 2 e 3 in conformità alle previsioni contenute nell’articolo 5 del regolamento (UE) 2016/679. I dati inviati dalle regioni e province autonome al Ministero della salute sono archiviati previa separazione dei dati relativi alla salute dagli altri dati. I dati relativi alla salute sono trattati con tecniche crittografiche. Il Ministero della salute diffonde esclusivamente dati sottoposti a tecniche di anonimizzazione.',
    'I dati personali presenti nel sistema PREMAL sono cancellati trascorsi trent’anni dal decesso dell’interessato.',
    `L’interessato può esercitare i diritti previsti dagli articoli da 15 a 22 del regolamento (UE) 2016/679, rivolgendo apposita richiesta al titolare del trattamento e/o al responsabile del trattamento (${contacts}).`,
    'L’interessato può inoltre proporre reclamo all’Autorità di controllo, con le modalità di indicate sul sito istituzionale del Garante per la protezione dati personali (www.gpdp.it).',
  ];
}

/** La data per la riga «luogo, data»: il giorno dell'informativa, o quello di oggi. */
export const noticeDay = (n: InfectiousDiseaseInput['notice'], today: string) =>
  italianDate(n.given && n.on ? n.on : today);
