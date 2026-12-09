import {
  ANAMNESIS_LABELS,
  MEASURES,
  MOTOR_CAPACITIES,
  PATIENT_STATUSES,
  PREGNANCY_COUNTS,
  PRINTED_SECTIONS_WITHOUT_DESTINATION,
  REMINDER_CHANNELS,
  INSURED_KIND_LABELS,
  SCREENING_PROGRAM_LABELS,
  SCREENING_RESULT_LABELS,
  SCREENING_TEST_LABELS,
  ANTICOAGULANT_DOSE_UNIT_LABELS,
  INR_SOURCE_LABELS,
  anticoagulantDosesText,
  GLUCOSE_SOURCE_LABELS,
  glucoseReadingsText,
  type GlucoseMoment,
  type GlucoseUnit,
  SMOKING_STATUS_LABELS,
  WORK_SECTOR_LABELS,
  importDestination,
  keyOf,
  type EntryType,
  type ImportDestinationKey,
} from '@mmg/domain';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import { listEntries, type EntryDetail, type EntryView } from '../clinical/entries';
import type { Database } from '../db/client';
import {
  appUser,
  archive,
  exemption,
  historicalPrescription,
  patient,
  patientChoice,
  prescription,
  prescriptionLine,
  therapeuticPlan,
  therapy,
} from '../db/schema';
import { THERAPY_KIND, THERAPY_STATUS } from '../import/destinations';
import { studioDate } from '../prescriptions/rules-check';

/**
 * La cartella del paziente stampata (D386, D388), in HTML, testo, Word (DOCX) e PDF, e uno ZIP con
 * le cartelle di tutto l'archivio. È fatta per leggerla e per portarla in un altro programma, e il
 * lettore delle cartelle stampate dell'importazione (D379) la rilegge: le sezioni diventano fogli, le
 * voci righe, le etichette colonne con i nomi dei campi dell'importazione.
 *
 * Com'è scritta, perché il lettore la rilegga uguale:
 * - un titolo, «Cartella clinica di COGNOME NOME»; poi l'intestazione, una riga «Etichetta: valore»
 *   per ogni dato del paziente che c'è; poi una sezione per menu della cartella;
 * - una voce per riga: prima il testo della voce, poi le parti «Etichetta: valore» divise da « - »;
 *   in una sezione tutte le voci hanno le stesse etichette, anche vuote, così ogni etichetta diventa
 *   una colonna (il lettore ne fa una colonna se torna in almeno due voci);
 * - la nota della voce su una riga sua, «Note: …», sotto la voce;
 * - nei testi un a capo diventa « / », un trattino fra due spazi una lineetta (—), perché « - »
 *   divide le parti, e nei valori i due punti dopo una parola minuscola una lineetta, perché
 *   «parola:» dentro un valore sarebbe un'altra etichetta.
 *
 * L'esportazione completa in JSON e CSV (D121) resta quella per difetto (regola 4): questa non ha il
 * registro, le ricette con i controlli, gli invii agli enti, gli allegati.
 */

/* Modello ---------------------------------------------------------------------------------------- */

/** Una parte «Etichetta: valore»; `null` se la voce non ha il dato. */
export interface PrintedField {
  label: string;
  value: string | null;
  /** Il valore scritto quando un'altra voce della sezione ha il dato e questa no («no»). */
  fallback?: string;
}

export interface PrintedEntry {
  text: string;
  fields: PrintedField[];
  note: string | null;
}

export interface PrintedSection {
  title: string;
  entries: PrintedEntry[];
}

export interface PrintedRecord {
  title: string;
  header: [string, string][];
  sections: PrintedSection[];
  /** Il nome del file, senza estensione. */
  fileName: string;
}

export const PRINTED_FORMATS = ['html', 'testo', 'word', 'pdf'] as const;
export type PrintedFormat = (typeof PRINTED_FORMATS)[number];

export const PRINTED_EXTENSIONS: Record<PrintedFormat, string> = {
  html: 'html',
  testo: 'txt',
  word: 'docx',
  pdf: 'pdf',
};

export const PRINTED_MEDIA_TYPES: Record<PrintedFormat, string> = {
  html: 'text/html; charset=utf-8',
  testo: 'text/plain; charset=utf-8',
  word: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};

/** La sezione di una cartella senza nessuna voce: un titolo, perché la cartella abbia una sezione. */
export const EMPTY_RECORD_SECTION = 'Voci della cartella: nessuna voce';

/* Testi ------------------------------------------------------------------------------------------ */

/** Un testo su una riga: gli a capo diventano « / ». */
export const oneLine = (s: string) =>
  s
    .split(/\r\n|\r|\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' / ');

/** Il testo di una voce: su una riga, senza « - » (separa le parti) né un segno di elenco in testa. */
export const entryText = (s: string) =>
  oneLine(s)
    .replace(/(^|\s)[-–](?=\s|$)/g, '$1—')
    .replace(/^[•·*▪◦](?=\s)/, '—');

/**
 * Un valore dopo un'etichetta: come il testo, e senza «parola:», che il lettore prenderebbe per
 * un'altra etichetta («Valido dal: … fino al: …»): una parola minuscola fino a nove lettere prima
 * dei due punti, come nel lettore (D379). «Fine: sì» e «12:30» restano.
 */
export const fieldValue = (s: string) =>
  entryText(s).replace(/(^|\s)(\p{Ll}{1,9})\s*:(?=\s|$)/gu, '$1$2 —');

/** Una data AAAA-MM-GG come GG/MM/AAAA. */
const day = (iso: string | null | undefined) => {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};
const yes = (b: boolean | null | undefined) => (b ? 'sì' : null);
const text = (v: string | number | null | undefined) =>
  v === null || v === undefined || String(v).trim() === '' ? null : String(v);

/** L'etichetta di un valore a scelta, come la legge l'importazione (accetta chiave ed etichetta). */
function choiceLabel(
  destination: ImportDestinationKey,
  field: string,
  key: string | null | undefined,
): string | null {
  if (!key) return null;
  const f = importDestination(destination)?.fields.find((x) => x.key === field);
  return f?.choices?.find((c) => c.key === key)?.label ?? key;
}

const f = (label: string, value: string | null, fallback?: string): PrintedField => ({
  label,
  value,
  ...(fallback !== undefined ? { fallback } : {}),
});
const flags = (e: EntryView) => [
  f('Riservata', yes(e.riservata), 'no'),
  f('Oscurata', yes(e.oscurata), 'no'),
];

/* Le sezioni ------------------------------------------------------------------------------------- */

type Detail<T extends EntryType> = T extends 'problema'
  ? Extract<EntryDetail, { quesitoAperto: boolean }>
  : T extends 'diario'
    ? Extract<EntryDetail, { contatto: string | undefined }>
    : T extends 'misura'
      ? Extract<EntryDetail, { parametro: string }>
      : T extends 'anamnesi'
        ? Extract<EntryDetail, { etaEsordio: number | null }>
        : T extends 'allergia'
          ? Extract<EntryDetail, { sostanza: string }>
          : T extends 'stile_di_vita'
            ? Extract<EntryDetail, { fattore: string }>
            : T extends 'esame_obiettivo'
              ? Extract<EntryDetail, { scala: string | null }>
              : T extends 'capacita_motoria'
                ? Extract<EntryDetail, { capacita: string | null }>
                : T extends 'vaccinazione'
                  ? Extract<EntryDetail, { vaccino: string }>
                  : T extends 'esame_laboratorio'
                    ? Extract<EntryDetail, { esame: string }>
                    : T extends 'dispositivo'
                      ? Extract<EntryDetail, { codiceCnd: string }>
                      : T extends 'ricovero'
                        ? Extract<EntryDetail, { tipoIncontro: string }>
                        : T extends 'procedura'
                          ? Extract<EntryDetail, { ricovero: string | null }>
                          : T extends 'piano_di_cura'
                            ? Extract<EntryDetail, { fattaIl: string | null }>
                            : T extends 'donazione_organi'
                              ? Extract<EntryDetail, { dove: string | null }>
                              : T extends 'screening'
                                ? Extract<EntryDetail, { nomeTest: string | null }>
                                : T extends 'lavoro'
                                  ? Extract<EntryDetail, { datore: string }>
                                  : T extends 'dat'
                                    ? Extract<EntryDetail, { fiduciarioAccetta: boolean }>
                                    : T extends 'consenso_informato'
                                      ? Extract<EntryDetail, { rinunciaInformazioni: boolean }>
                                      : T extends 'tao'
                                        ? Extract<EntryDetail, { prossimoControllo: string }>
                                        : T extends 'glicemie'
                                          ? Extract<EntryDetail, { glucometro: string | null }>
                                          : Extract<EntryDetail, { rete: string }>;

interface EntrySection<T extends EntryType> {
  type: T;
  title: string;
  entry: (e: EntryView, d: Detail<T>) => PrintedEntry;
}

const entrySection = <T extends EntryType>(s: EntrySection<T>) => s;
const [carePlans, organDonation, diseaseNetworks] = PRINTED_SECTIONS_WITHOUT_DESTINATION;
/** Il nome di una chiave dei dati, se c'è. */
const label = <K extends string>(names: Record<K, string>, key: string | undefined) =>
  key && key in names ? names[key as K] : null;
const capitalized = (s: string | null | undefined) =>
  s ? `${s.charAt(0).toUpperCase()}${s.slice(1).replace(/_/g, ' ')}` : null;

const ENTRY_SECTIONS = {
  problema: entrySection({
    type: 'problema',
    title: 'Problemi e diagnosi',
    entry: (e, d) => ({
      text: d.descrizione,
      fields: [
        f('Data', day(e.data)),
        f('Codice', text(d.codice)),
        f('Classificazione', d.codice ? d.sistema : null),
        f('Codice per il Profilo', text(d.codiceIcd9)),
        f('Stato', choiceLabel('problemi', 'stato', d.stato)),
        f('Dal', day(d.dal)),
        f('Risolto il', day(d.risoltoIl)),
        f('Quesito aperto', yes(d.quesitoAperto), 'no'),
        f('Cronico', yes(d.cronico), 'no'),
        f(
          'Categoria',
          d.categoria && d.categoria !== 'diagnosi'
            ? choiceLabel('problemi', 'categoria', d.categoria)
            : null,
          choiceLabel('problemi', 'categoria', 'diagnosi') ?? undefined,
        ),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  allergia: entrySection({
    type: 'allergia',
    title: 'Allergie e reazioni avverse',
    entry: (e, d) => ({
      text: d.sostanza,
      fields: [
        f('Data', day(e.data)),
        f('Reazione', text(d.reazione)),
        f('Da farmaco', yes(d.daFarmaco), 'no'),
        f('Natura', choiceLabel('allergie', 'natura', d.natura)),
        f('Tipo agente', choiceLabel('allergie', 'agente', d.agente)),
        f('Codice agente', text(d.codiceAgente)),
        f('Criticità', choiceLabel('allergie', 'criticita', d.criticita)),
        f('Attiva', d.attiva ? null : 'no', 'sì'),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  diario: entrySection({
    type: 'diario',
    title: 'Diario clinico',
    entry: (e, d) => ({
      text: d.testo,
      fields: [
        f('Data', day(e.data)),
        f('Contatto', choiceLabel('diario', 'contatto', d.contatto)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  anamnesi: entrySection({
    type: 'anamnesi',
    title: 'Anamnesi',
    entry: (e, d) => ({
      text: d.testo,
      fields: [
        f('Data', day(e.data)),
        f(
          'Sezione',
          d.sezione ? (ANAMNESIS_LABELS[d.sezione as keyof typeof ANAMNESIS_LABELS] ?? null) : null,
        ),
        f('Parente', choiceLabel('anamnesi', 'parente', d.parente)),
        f('Codice', text(d.codice)),
        f('Età esordio', text(d.etaEsordio)),
        ...PREGNANCY_COUNTS.map((c) => f(c.label, text(d.conteggi?.[c.code]))),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  stile_di_vita: entrySection({
    type: 'stile_di_vita',
    title: 'Stili di vita e fattori di rischio',
    entry: (e, d) => ({
      text: d.fattore,
      fields: [
        f('Data', day(e.data)),
        f('Valore', text(d.valore)),
        f(
          'Fumo',
          d.fumo
            ? (SMOKING_STATUS_LABELS[d.fumo as keyof typeof SMOKING_STATUS_LABELS] ?? null)
            : null,
        ),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  esame_obiettivo: entrySection({
    type: 'esame_obiettivo',
    title: 'Esame obiettivo e valutazioni',
    entry: (e, d) => ({
      text: d.testo,
      fields: [
        f('Data', day(e.data)),
        f('Scala', text(d.scala)),
        f('Punteggio', text(d.punteggio)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  capacita_motoria: entrySection({
    type: 'capacita_motoria',
    title: 'Capacità motoria',
    entry: (e, d) => ({
      text: MOTOR_CAPACITIES.find((m) => m.key === d.capacita)?.label ?? d.codice,
      fields: [f('Data', day(e.data)), ...flags(e)],
      note: e.note,
    }),
  }),
  misura: entrySection({
    type: 'misura',
    title: 'Parametri e misure',
    entry: (e, d) => ({
      text: MEASURES.find((m) => m.key === d.parametro)?.label ?? d.parametro,
      fields: [
        f('Data', day(e.data)),
        f('Valore', text(d.valore)),
        f('Unità', text(d.unita)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  esame_laboratorio: entrySection({
    type: 'esame_laboratorio',
    title: 'Esami di laboratorio',
    entry: (e, d) => ({
      text: d.esame,
      fields: [
        f('Data', day(e.data)),
        f('Valore', text(d.valore)),
        f('Unità', text(d.unita)),
        f('Minimo', text(d.minimo)),
        f('Massimo', text(d.massimo)),
        f('Riferimento', text(d.intervallo)),
        f('Codice prestazione', text(d.codicePrestazione)),
        f('LOINC', text(d.codiceLoinc)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  vaccinazione: entrySection({
    type: 'vaccinazione',
    title: 'Vaccinazioni',
    entry: (e, d) => ({
      text: d.vaccino,
      fields: [
        f('Data', day(e.data)),
        f('Lotto', text(d.lotto)),
        f('Dose', text(d.dose)),
        f('Campagna', text(d.campagna)),
        f('Stagione antinfluenzale', text(d.stagione)),
        f('Categoria antinfluenzale', text(d.categoria)),
        f('AIC', text(d.aic)),
        f('ATC', text(d.atc)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  dispositivo: entrySection({
    type: 'dispositivo',
    title: 'Protesi, impianti e ausili',
    entry: (e, d) => ({
      // Il nome del dispositivo nella classificazione CND; la descrizione del medico è a parte.
      text: d.dispositivo || d.codiceCnd,
      fields: [
        f('Data', day(e.data)),
        f('Codice CND', text(d.codiceCnd)),
        f('Descrizione', text(d.descrizione)),
        f('Dal', day(d.dal)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  procedura: entrySection({
    type: 'procedura',
    title: 'Interventi e procedure',
    entry: (e, d) => ({
      text: d.descrizione,
      fields: [
        f('Data', day(e.data)),
        f('Codice', text(d.codice)),
        f('Stato', choiceLabel('interventi', 'stato', d.stato)),
        f('Fine', day(d.al)),
        f('Codice diagnosi', text(d.codiceDiagnosi)),
        f('Diagnosi', text(d.diagnosi)),
        f('Struttura', text(d.struttura)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  ricovero: entrySection({
    type: 'ricovero',
    title: 'Visite e ricoveri',
    entry: (e, d) => ({
      text: d.incontro || d.tipoIncontro,
      fields: [
        f('Data', day(e.data)),
        f('Tipo incontro', text(d.tipoIncontro)),
        f('Struttura', text(d.struttura)),
        f('Fine', day(d.al)),
        f('Motivo', text(d.motivo)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  piano_di_cura: entrySection({
    type: 'piano_di_cura',
    title: carePlans,
    entry: (e, d) => ({
      text: d.descrizione,
      fields: [
        f('Data', day(e.data)),
        f('Attività', capitalized(d.attivita)),
        f('Codice', text(d.codice)),
        f('Nome del codice', text(d.nomeCodice)),
        f('ATC', text(d.atc)),
        f('Dal', day(d.dal)),
        f('Al', day(d.al)),
        f('Fatta il', day(d.fattaIl)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  donazione_organi: entrySection({
    type: 'donazione_organi',
    title: organDonation,
    entry: (e, d) => ({
      text: capitalized(d.scelta) ?? 'Dichiarazione',
      fields: [f('Data', day(e.data)), f('Dove', text(d.dove)), ...flags(e)],
      note: e.note,
    }),
  }),
  rete_di_patologia: entrySection({
    type: 'rete_di_patologia',
    title: diseaseNetworks,
    entry: (e, d) => ({
      text: d.rete,
      fields: [
        f('Data', day(e.data)),
        f('Codice rete', text(d.codiceRete)),
        f('Sistema', text(d.sistemaRete)),
        f('Dal', day(d.dal)),
        f('Stato', capitalized(d.stato)),
        f('Al', day(d.al)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  // Dati nuovi fuori dal dispositivo medico (D420): i titoli sono quelli delle destinazioni
  // dell'importazione, così la cartella stampata si rilegge.
  screening: entrySection({
    type: 'screening',
    title: 'Screening oncologici',
    entry: (e, d) => ({
      text: label(SCREENING_TEST_LABELS, d.test) ?? 'Screening',
      fields: [
        f('Data', day(e.data)),
        f('Programma', label(SCREENING_PROGRAM_LABELS, d.programma)),
        f('Esame di approfondimento', text(d.nomeTest)),
        f('Esito', label(SCREENING_RESULT_LABELS, d.esito)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  lavoro: entrySection({
    type: 'lavoro',
    title: 'Lavoro ed esposizioni',
    entry: (e, d) => ({
      text: d.datore,
      fields: [
        f('Data', day(e.data)),
        f('Dal', day(d.dal)),
        f('Al', day(d.al)),
        f('Assicurato', label(INSURED_KIND_LABELS, d.assicurato)),
        f('Altro tipo di assicurato', text(d.assicuratoAltro)),
        f('Indirizzo della sede', text(d.via)),
        f('Numero civico', text(d.civico)),
        f('CAP', text(d.cap)),
        f('Codice ISTAT del comune', text(d.comune)),
        f('Settore', label(WORK_SECTOR_LABELS, d.settore)),
        f('Sottosettore', text(d.sottosettore)),
        f('Mansione', text(d.mansione)),
        f('Esposizioni', text(d.esposizioni)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  // Volontà del paziente e consenso informato (D421): i documenti allegati restano fuori, come
  // gli altri allegati.
  dat: entrySection({
    type: 'dat',
    title: 'Disposizioni anticipate di trattamento (DAT)',
    entry: (e, d) => ({
      text: choiceLabel('dat', 'atto', d.atto) ?? 'DAT',
      fields: [
        f('Data', day(e.data)),
        f('Forma', choiceLabel('dat', 'forma', d.forma)),
        f('Dove si trovano', text(d.reperibili)),
        f('Cognome del fiduciario', text(d.fiduciarioCognome)),
        f('Nome del fiduciario', text(d.fiduciarioNome)),
        f('Telefono del fiduciario', text(d.fiduciarioTelefono)),
        f('Email del fiduciario', text(d.fiduciarioEmail)),
        f('Accettazione del fiduciario', yes(d.fiduciarioAccetta)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  consenso_informato: entrySection({
    type: 'consenso_informato',
    title: 'Consenso informato',
    entry: (e, d) => ({
      text: d.trattamento,
      fields: [
        f('Data', day(e.data)),
        f('Esito', choiceLabel('consenso_informato', 'esito', d.esito)),
        f('Come è documentato', choiceLabel('consenso_informato', 'modo', d.modo)),
        f('Espresso da', text(d.espressoDa)),
        f('Rinuncia alle informazioni', yes(d.rinunciaInformazioni)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  // Diario della terapia anticoagulante (D422): le dosi in una riga, dal giorno del controllo,
  // come le legge l'importazione; il legame con la terapia e con il referto resta fuori. Le
  // etichette senza virgole e di al più quattro parole, perché la rilettura le riconosca (D424).
  tao: entrySection({
    type: 'tao',
    title: 'Terapia anticoagulante orale (TAO)',
    entry: (e, d) => ({
      text: d.farmaco,
      fields: [
        f('Data', day(e.data)),
        f('INR', d.inr.replace('.', ',')),
        f('Da dove viene l’INR', label(INR_SOURCE_LABELS, d.fonteInr)),
        f('Intervallo terapeutico da', text(d.intervalloDa?.replace('.', ','))),
        f('Intervallo terapeutico a', text(d.intervalloA?.replace('.', ','))),
        f('Dosi in', label(ANTICOAGULANT_DOSE_UNIT_LABELS, d.unitaDose)),
        f('Dosi dal controllo', anticoagulantDosesText(d.dosi)),
        f('Prossimo controllo', day(d.prossimoControllo)),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
  // Glicemie del paziente (D424): da dove vengono come testo della voce, i valori in una riga,
  // come li legge l'importazione.
  glicemie: entrySection({
    type: 'glicemie',
    title: 'Glicemie del paziente',
    entry: (e, d) => ({
      text: label(GLUCOSE_SOURCE_LABELS, d.fonte) ?? '',
      fields: [
        f('Data', day(e.data)),
        f('Glucometro', text(d.glucometro)),
        f(
          'Valori',
          glucoseReadingsText(
            d.valori.map((v) => ({
              on: v.giorno,
              at: v.ora,
              moment: (v.momento ?? 'non_indicato') as GlucoseMoment,
              value: v.valore,
              unit: v.unita as GlucoseUnit,
            })),
          ),
        ),
        ...flags(e),
      ],
      note: e.note,
    }),
  }),
} satisfies { [T in EntryType]: EntrySection<T> };

/** L'ordine delle sezioni nella cartella. */
const ORDER = [
  'Esenzioni',
  'Scelta del medico',
  'Problemi e diagnosi',
  'Allergie e reazioni avverse',
  'Farmaci in terapia',
  'Piani terapeutici',
  'Diario clinico',
  'Anamnesi',
  'Lavoro ed esposizioni',
  'Stili di vita e fattori di rischio',
  'Esame obiettivo e valutazioni',
  'Capacità motoria',
  'Parametri e misure',
  'Glicemie del paziente',
  'Esami di laboratorio',
  'Terapia anticoagulante orale (TAO)',
  'Screening oncologici',
  'Vaccinazioni',
  'Protesi, impianti e ausili',
  'Interventi e procedure',
  'Visite e ricoveri',
  carePlans,
  organDonation,
  'Disposizioni anticipate di trattamento (DAT)',
  'Consenso informato',
  diseaseNetworks,
  'Ricette',
];

/* Dal database ----------------------------------------------------------------------------------- */

type PatientRow = typeof patient.$inferSelect;

function header(p: PatientRow, doctor: string, today: string): [string, string][] {
  const rows: [string, string | null][] = [
    ['Cognome', p.lastName],
    ['Nome', p.firstName],
    ['Sesso', text(p.sex)],
    ['Data di nascita', day(p.birthDate)],
    ['Luogo di nascita', text(p.birthPlaceName)],
    ['Codice catastale', text(p.birthPlaceCode)],
    ['Codice fiscale', text(p.fiscalCode)],
    ['Telefono', text(p.phone)],
    ['Email', text(p.email)],
    ['Indirizzo', text(p.residenceStreet)],
    ['Numero civico', text(p.residenceNumber)],
    ['CAP', text(p.residencePostalCode)],
    ['Comune', text(p.residenceTown)],
    ['Provincia', text(p.residenceProvince)],
    ['Domicilio', text(p.domicile)],
    ['ASL', text(p.asl)],
    ['Distretto', text(p.district)],
    ['Tipo assistenza', text(p.assistanceType)],
    ['Stato', PATIENT_STATUSES.find((s) => s.db === p.status)?.label ?? text(p.status)],
    ['Deceduto il', day(p.deceasedOn)],
    ['Causa decesso', text(p.deathCauseIcd)],
    ['Tessera TEAM', text(p.foreignHealthCard)],
    ['Ente estero', text(p.foreignInstitution)],
    ['Professione', text(p.occupation)],
    ['Condizione professionale', text(p.employmentCondition)],
    ['Email datore di lavoro', text(p.employerEmail)],
    [
      'Canale promemoria',
      REMINDER_CHANNELS.find((c) => c.db === p.reminderChannel)?.label ?? text(p.reminderChannel),
    ],
    ['Recapito promemoria', text(p.reminderContact)],
    ['Canale scelto il', day(p.reminderChannelChosenOn)],
    ['Medico', doctor],
    ['Esportata il', day(today)],
  ];
  return rows.flatMap(([label, value]) => (value ? [[label, fieldValue(value)]] : []));
}

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

async function patientRecord(
  db: Database,
  p: PatientRow,
  doctor: string,
  today: string,
): Promise<PrintedRecord> {
  const sections = new Map<string, PrintedEntry[]>();
  const add = (title: string, e: PrintedEntry) => {
    const list = sections.get(title) ?? [];
    list.push(e);
    sections.set(title, list);
  };

  for (const x of await db
    .select()
    .from(exemption)
    .where(and(eq(exemption.patientId, p.id), isNull(exemption.annulledAt)))
    .orderBy(desc(exemption.validFrom), asc(exemption.code)))
    add('Esenzioni', {
      text: x.code,
      fields: [
        f('Valida dal', day(x.validFrom)),
        f('Scadenza', day(x.validTo)),
        f('Codice in ricetta', text(x.prescriptionCode)),
      ],
      note: null,
    });

  for (const { c, medico } of await db
    .select({ c: patientChoice, medico: appUser.displayName })
    .from(patientChoice)
    .innerJoin(appUser, eq(appUser.id, patientChoice.doctorUserId))
    .where(and(eq(patientChoice.patientId, p.id), isNull(patientChoice.annulledAt)))
    .orderBy(desc(patientChoice.chosenOn)))
    add('Scelta del medico', {
      text: medico,
      fields: [
        f('Data scelta', day(c.chosenOn)),
        f('Scadenza', day(c.expiresOn)),
        f('Data revoca', day(c.endedOn)),
        f('Motivo revoca', text(c.endReason)),
      ],
      note: null,
    });

  const entries = await listEntries(db, p.id, { reservedAllowed: true, includeAnnulled: false });
  // Le terapie e i piani prima delle voci che le seguono nell'ordine: le sezioni si ordinano dopo.
  for (const t of await db
    .select()
    .from(therapy)
    .where(eq(therapy.patientId, p.id))
    .orderBy(desc(therapy.startOn), asc(therapy.drugName)))
    add('Farmaci in terapia', {
      text: t.drugName,
      fields: [
        f('AIC', text(t.drugAic)),
        f('Principio attivo', text(t.activeIngredient)),
        f('ATC', text(t.atc)),
        f('Tipo', choiceLabel('terapie', 'tipo', keyOf(THERAPY_KIND, t.kind))),
        f('Inizio', day(t.startOn)),
        f('Fine', day(t.endOn)),
        f('Stato', choiceLabel('terapie', 'stato', keyOf(THERAPY_STATUS, t.status))),
        f('Motivo sospensione', text(t.suspendedReason)),
        f('Dose', text(t.dose)),
        f('Unità dose', text(t.doseUnit)),
        f('Frequenza', text(t.frequency)),
        f('Momento', text(t.timeOfDay)),
        f('Via', text(t.route)),
        f('Unità al giorno', text(t.unitsPerDay)),
        f('Confezioni', text(t.packsPerPrescription)),
        f('Esenzione abituale', text(t.habitualExemptionCode)),
        f('Nota AIFA', text(t.aifaNote)),
        f('Istruzioni', text(t.patientInstructions)),
        f('Importante', yes(t.important), 'no'),
        f('Non sostituibile', yes(t.notSubstitutable), 'no'),
        f('Motivo non sostituibile', text(t.notSubstitutableReason)),
        f('Codice motivazione', text(t.notSubstitutableCode)),
        f('Riservata', yes(t.reserved), 'no'),
      ],
      note: null,
    });

  for (const t of await db
    .select()
    .from(therapeuticPlan)
    .where(and(eq(therapeuticPlan.patientId, p.id), isNull(therapeuticPlan.annulledAt)))
    .orderBy(desc(therapeuticPlan.grantedOn)))
    add('Piani terapeutici', {
      text: t.drugName,
      fields: [
        f('AIC', text(t.drugAic)),
        f('Principio attivo', text(t.activeIngredient)),
        f('Rilasciato il', day(t.grantedOn)),
        f('Scade il', day(t.expiresOn)),
        f('Centro', text(t.center)),
        f('Specialista', text(t.specialist)),
        f('Confezioni autorizzate', text(t.packsAuthorized)),
        f('Posologia', text(t.posologyText)),
        f('Su carta', yes(t.paperOnly), 'no'),
        f('Riservato', yes(t.reserved), 'no'),
      ],
      note: t.notes,
    });

  for (const e of entries) {
    if (!e.dettaglio) continue;
    const s = ENTRY_SECTIONS[e.tipo] as EntrySection<EntryType>;
    add(s.title, s.entry(e, e.dettaglio));
  }

  // Le ricette fatte con il programma (inviate o stampate) e quelle venute da altri programmi.
  const issued = await db
    .select({ r: prescription, prescrittore: appUser.displayName })
    .from(prescription)
    .leftJoin(appUser, eq(appUser.id, prescription.signedBy))
    .where(
      and(
        eq(prescription.patientId, p.id),
        inArray(prescription.status, ['sent', 'paper']),
        isNull(prescription.cancelledAt),
      ),
    );
  const lines = issued.length
    ? await db
        .select()
        .from(prescriptionLine)
        .where(
          inArray(
            prescriptionLine.prescriptionId,
            issued.map((x) => x.r.id),
          ),
        )
        .orderBy(asc(prescriptionLine.position))
    : [];
  const prescribed: { on: string; entry: PrintedEntry }[] = [];
  for (const { r, prescrittore } of issued) {
    const at = r.signedAt ?? r.paperPrintedAt ?? r.preparedAt;
    const on = studioDate(at);
    for (const l of lines.filter((x) => x.prescriptionId === r.id)) {
      const service = !!(l.serviceCode || l.serviceDescription);
      prescribed.push({
        on,
        entry: ricetta(on, {
          tipo: service ? 'prestazione' : 'farmaco',
          farmaco: service ? null : l.drugName,
          aic: l.drugAic,
          principioAttivo: l.activeIngredient,
          atc: null,
          quantita: l.quantity,
          posologia: l.posologyText,
          codicePrestazione: l.serviceCode,
          prestazione: l.serviceDescription,
          nre: r.nre ?? r.assignedNre,
          prescrittore,
          note: null,
        }),
      });
    }
  }
  for (const h of await db
    .select()
    .from(historicalPrescription)
    .where(
      and(eq(historicalPrescription.patientId, p.id), isNull(historicalPrescription.annulledAt)),
    ))
    prescribed.push({
      on: h.prescribedOn,
      entry: ricetta(h.prescribedOn, {
        // Il tipo è scritto in italiano, «farmaco» o «prestazione».
        tipo: h.kind === 'prestazione' ? 'prestazione' : 'farmaco',
        farmaco: h.drugName,
        aic: h.drugAic,
        principioAttivo: h.activeIngredient,
        atc: h.atcCode,
        quantita: h.quantity,
        posologia: h.posologyText,
        codicePrestazione: h.serviceCode,
        prestazione: h.serviceDescription,
        nre: h.nre,
        prescrittore: h.prescriberName,
        note: h.notes,
      }),
    });
  prescribed.sort((a, b) => b.on.localeCompare(a.on)).forEach((x) => add('Ricette', x.entry));

  const ordered = ORDER.flatMap((title) => {
    const list = sections.get(title);
    return list?.length ? [{ title, entries: list }] : [];
  });
  return {
    title: `Cartella clinica di ${p.lastName} ${p.firstName}`,
    header: header(p, doctor, today),
    sections: ordered.length ? ordered : [{ title: EMPTY_RECORD_SECTION, entries: [] }],
    fileName: `cartella-${slug(p.lastName)}-${slug(p.firstName)}-${slug(p.fiscalCode ?? p.id)}`,
  };
}

interface Prescribed {
  tipo: 'farmaco' | 'prestazione';
  farmaco: string | null;
  aic: string | null;
  principioAttivo: string | null;
  atc: string | null;
  quantita: number | null;
  posologia: string | null;
  codicePrestazione: string | null;
  prestazione: string | null;
  nre: string | null;
  prescrittore: string | null;
  note: string | null;
}

/** Una riga di una ricetta: la data è il testo della voce, come in un registro delle ricette. */
function ricetta(on: string, r: Prescribed): PrintedEntry {
  return {
    text: day(on)!,
    fields: [
      f('Tipo', choiceLabel('ricette_passate', 'tipo', r.tipo)),
      f('Farmaco', text(r.farmaco)),
      f('AIC', text(r.aic)),
      f('Principio attivo', text(r.principioAttivo)),
      f('ATC', text(r.atc)),
      f('Quantità', text(r.quantita)),
      f('Posologia', text(r.posologia)),
      f('Codice prestazione', text(r.codicePrestazione)),
      f('Prestazione', text(r.prestazione)),
      f('NRE', text(r.nre)),
      f('Prescrittore', text(r.prescrittore)),
    ],
    note: r.note,
  };
}

/**
 * In una sezione, le stesse etichette in ogni voce di tutte le cartelle: quelle che almeno una voce
 * ha, nello stesso ordine. Il lettore fa di un'etichetta una colonna solo se torna in almeno due
 * voci del foglio, e le sezioni con lo stesso titolo, in più cartelle, vanno nello stesso foglio.
 */
export function alignLabels(records: PrintedRecord[]): void {
  const used = new Map<string, Set<string>>();
  for (const r of records)
    for (const s of r.sections) {
      const set = used.get(s.title) ?? new Set<string>();
      used.set(s.title, set);
      for (const e of s.entries) for (const x of e.fields) if (x.value !== null) set.add(x.label);
    }
  for (const r of records)
    for (const s of r.sections) {
      const set = used.get(s.title)!;
      for (const e of s.entries)
        e.fields = e.fields
          .filter((x) => set.has(x.label))
          .map((x) => ({ label: x.label, value: x.value ?? x.fallback ?? '' }));
    }
}

/**
 * Le cartelle dei pazienti di un archivio, in ordine di cognome e nome; con `patientIds`, solo le
 * loro. Le voci riservate ci sono (le esporta il medico titolare), quelle annullate no.
 */
export async function buildPrintedRecords(
  db: Database,
  archiveId: string,
  now: Date,
  patientIds?: readonly string[],
): Promise<PrintedRecord[]> {
  const [owner] = await db
    .select({ name: appUser.displayName })
    .from(archive)
    .innerJoin(appUser, eq(appUser.id, archive.ownerUserId))
    .where(eq(archive.id, archiveId));
  const rows = await db
    .select()
    .from(patient)
    .where(
      and(
        eq(patient.archiveId, archiveId),
        patientIds ? inArray(patient.id, [...patientIds]) : undefined,
      ),
    )
    .orderBy(asc(patient.lastName), asc(patient.firstName), asc(patient.fiscalCode));
  const today = studioDate(now);
  const records: PrintedRecord[] = [];
  for (const p of rows) records.push(await patientRecord(db, p, owner?.name ?? '', today));
  alignLabels(records);
  return records;
}

/* Le parti di una voce --------------------------------------------------------------------------- */

/** La voce come la legge l'importazione: il testo, poi «Etichetta: valore» divisi da « - ». */
export function entryLine(e: PrintedEntry): string {
  return [
    entryText(e.text) || '—',
    ...e.fields.map((x) => `${x.label}: ${fieldValue(x.value ?? '')}`),
  ]
    .join(' - ')
    .trimEnd();
}

const noteLine = (note: string) => `Note: ${entryText(note)}`;

/* HTML ------------------------------------------------------------------------------------------- */

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** L'etichetta in grassetto con il CSS: un grassetto di HTML farebbe di una riga breve un titolo. */
const htmlParts = (e: PrintedEntry) =>
  [
    escapeHtml(entryText(e.text) || '—'),
    ...e.fields.map(
      (x) =>
        `<span class="et">${escapeHtml(x.label)}:</span> ${escapeHtml(fieldValue(x.value ?? ''))}`,
    ),
  ].join(' - ');

export function recordHtml(r: PrintedRecord): string {
  const out: string[] = [`<h1>${escapeHtml(r.title)}</h1>`];
  for (const [label, value] of r.header)
    out.push(`<p><span class="et">${escapeHtml(label)}:</span> ${escapeHtml(value)}</p>`);
  for (const s of r.sections) {
    out.push(`<h2>${escapeHtml(s.title)}</h2>`);
    let open = false;
    for (const e of s.entries) {
      if (!open) out.push('<ul>');
      open = true;
      out.push(`<li>${htmlParts(e)}</li>`);
      if (e.note) {
        out.push('</ul>', `<p class="nota">${escapeHtml(noteLine(e.note))}</p>`);
        open = false;
      }
    }
    if (open) out.push('</ul>');
  }
  return `<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(r.title)}</title>
<style>
body{font-family:Arial,Helvetica,sans-serif;font-size:11pt;line-height:1.45;color:#111;max-width:52em;margin:2em auto;padding:0 1em}
h1{font-size:1.5em;margin:0 0 .6em}
h2{font-size:1.15em;margin:1.6em 0 .4em;border-bottom:1px solid #bbb}
p{margin:.15em 0}
ul{margin:.2em 0;padding-left:1.3em}
li{margin:.25em 0}
p.nota{margin:0 0 .4em 2.6em;color:#333}
.et{font-weight:bold}
@media print{body{margin:0;max-width:none}h2{break-after:avoid}li,p.nota{break-inside:avoid}}
</style>
</head>
<body>
${out.join('\n')}
</body>
</html>
`;
}

/* Testo ------------------------------------------------------------------------------------------ */

/** In testo: «#» per il titolo, «##» per le sezioni, «- » per le voci, la nota rientrata. */
export function recordText(r: PrintedRecord): string {
  const out: string[] = [`# ${r.title}`, ''];
  for (const [label, value] of r.header) out.push(`${label}: ${value}`);
  for (const s of r.sections) {
    out.push('', `## ${s.title}`, '');
    for (const e of s.entries) {
      out.push(`- ${entryLine(e)}`);
      if (e.note) out.push(`    ${noteLine(e.note)}`);
    }
  }
  return `${out.join('\r\n')}\r\n`;
}

/* Word (DOCX) ------------------------------------------------------------------------------------ */

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
// I caratteri che l'XML non ammette (dei controlli restano la tabulazione e gli a capo).
const XML_INVALID = new RegExp(
  String.raw`[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]`,
  'g',
);
const escapeXml = (s: string) => escapeHtml(s).replace(XML_INVALID, '');

const DOCX_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`;
const DOCX_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
const DOCX_DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`;
const DOCX_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="21"/><w:lang w:val="it-IT"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="60"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="300" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/></w:style></w:styles>`;
const DOCX_NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

const run = (s: string, bold = false) =>
  `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${escapeXml(s)}</w:t></w:r>`;
const paragraph = (runs: string, props = '') =>
  `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${runs}</w:p>`;

export function recordDocx(r: PrintedRecord): Uint8Array {
  const ps: string[] = [paragraph(run(r.title), '<w:pStyle w:val="Title"/>')];
  for (const [label, value] of r.header) ps.push(paragraph(run(`${label}: `, true) + run(value)));
  for (const s of r.sections) {
    ps.push(paragraph(run(s.title), '<w:pStyle w:val="Heading1"/>'));
    for (const e of s.entries) {
      const runs = [run(entryText(e.text) || '—')];
      for (const x of e.fields)
        runs.push(run(' - '), run(`${x.label}: `, true), run(fieldValue(x.value ?? '')));
      ps.push(
        paragraph(
          runs.join(''),
          '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
        ),
      );
      if (e.note) ps.push(paragraph(run(noteLine(e.note)), '<w:ind w:left="720"/>'));
    }
  }
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>${ps.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zipSync({
    '[Content_Types].xml': strToU8(DOCX_TYPES),
    '_rels/.rels': strToU8(DOCX_RELS),
    'word/_rels/document.xml.rels': strToU8(DOCX_DOCUMENT_RELS),
    'word/document.xml': strToU8(doc),
    'word/styles.xml': strToU8(DOCX_STYLES),
    'word/numbering.xml': strToU8(DOCX_NUMBERING),
  });
}

/* PDF -------------------------------------------------------------------------------------------- */

/** A4 in punti PDF, con i margini. */
const PAGE: [number, number] = [595.28, 841.89];
const MARGIN = 56;
const BODY = 10;
const SIZES = { title: 16, section: 13, body: BODY, footer: 8 };
/** Il passo di una riga che va a capo, e quello fra due paragrafi: il lettore li distingue. */
const WRAP = BODY * 1.2;
const PARAGRAPH = BODY * 1.6;
const NOTE_INDENT = 18;

/** I caratteri che i caratteri standard del PDF non hanno: alcuni si scrivono altrimenti, gli altri «?». */
function pdfSafe(font: PDFFont, s: string): string {
  const set = new Set(font.getCharacterSet());
  return [...s.replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/→/g, '->').replace(/μ/g, 'µ')]
    .map((c) => (set.has(c.codePointAt(0)!) ? c : '?'))
    .join('');
}

/**
 * Le righe di un paragrafo nella larghezza data. Una riga che va a capo non comincia con il segno
 * di una parte (« - ») né con «Note:»: il lettore la prenderebbe per una voce o per una nota, se la
 * riga cade in cima a una pagina.
 */
export function wrapLines(words: string[], fits: (line: string) => boolean): string[] {
  const lines: string[][] = [];
  let line: string[] = [];
  for (const w of words) {
    if (line.length && !fits([...line, w].join(' '))) {
      lines.push(line);
      line = [];
    }
    line.push(w);
  }
  if (line.length) lines.push(line);
  for (let i = 1; i < lines.length; i++) {
    const cur = lines[i]!;
    const prev = lines[i - 1]!;
    // Il trattino che divide le parti resta in fondo alla riga sopra.
    while (cur.length > 1 && /^[-–]$/.test(cur[0]!)) prev.push(cur.shift()!);
    // «Note:» in testa a una riga: la parola prima scende con lei.
    if (/^note\s*:/i.test(cur.join(' ')) && prev.length > 1) cur.unshift(prev.pop()!);
  }
  return lines.filter((l) => l.length).map((l) => l.join(' '));
}

interface Block {
  lines: string[];
  size: number;
  bold: boolean;
  x: number;
  /** Lo spazio prima del blocco. */
  before: number;
}

export async function recordPdf(r: PrintedRecord): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfSafe(await pdf.embedFont(StandardFonts.Helvetica), r.title));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = PAGE[0] - 2 * MARGIN;
  const block = (s: string, size: number, isBold: boolean, x: number, before: number): Block => {
    const f = isBold ? bold : font;
    const words = pdfSafe(f, s).split(' ').filter(Boolean);
    return {
      lines: wrapLines(words, (l) => f.widthOfTextAtSize(l, size) <= width - (x - MARGIN)),
      size,
      bold: isBold,
      x,
      before,
    };
  };
  const height = (b: Block) => b.before + (b.lines.length - 1) * WRAP;
  // I gruppi che restano su una pagina: il titolo con l'intestazione, una voce con la sua nota, il
  // titolo di una sezione con la prima voce.
  const groups: Block[][] = [
    [
      block(r.title, SIZES.title, true, MARGIN, SIZES.title),
      ...r.header.map(([l, v]) => block(`${l}: ${v}`, BODY, false, MARGIN, PARAGRAPH)),
    ],
  ];
  for (const s of r.sections) {
    const heading = block(s.title, SIZES.section, true, MARGIN, 2.2 * SIZES.section);
    if (!s.entries.length) groups.push([heading]);
    s.entries.forEach((e, i) => {
      const g = [block(`- ${entryLine(e)}`, BODY, false, MARGIN, i === 0 ? 1.8 * BODY : PARAGRAPH)];
      if (e.note) g.push(block(noteLine(e.note), BODY, false, MARGIN + NOTE_INDENT, PARAGRAPH));
      groups.push(i === 0 ? [heading, ...g] : g);
    });
  }
  const top = PAGE[1] - MARGIN;
  const bottom = MARGIN + 16;
  const pages: PDFPage[] = [pdf.addPage(PAGE)];
  let y = top + SIZES.title;
  let fresh = true;
  for (const g of groups) {
    const h = g.reduce((n, b) => n + height(b), 0);
    // Una voce che non sta nel resto della pagina va sulla pagina dopo, se ci sta intera.
    if (!fresh && y - h < bottom && h <= top - bottom) {
      pages.push(pdf.addPage(PAGE));
      y = top + SIZES.title;
      fresh = true;
    }
    for (const b of g) {
      b.lines.forEach((line, i) => {
        y -= i === 0 ? (fresh ? b.size : b.before) : WRAP;
        fresh = false;
        if (y < bottom) {
          pages.push(pdf.addPage(PAGE));
          y = top;
        }
        pages[pages.length - 1]!.drawText(line, {
          x: b.x,
          y,
          size: b.size,
          font: b.bold ? bold : font,
        });
      });
    }
  }
  // Il piede solo con più pagine: il lettore toglie le righe ripetute su più pagine.
  if (pages.length > 1)
    pages.forEach((p, i) =>
      p.drawText(pdfSafe(font, `${r.title} - pagina ${i + 1} di ${pages.length}`), {
        x: MARGIN,
        y: MARGIN - 20,
        size: SIZES.footer,
        font,
      }),
    );
  return pdf.save({ useObjectStreams: false });
}

/* Formati e ZIP ---------------------------------------------------------------------------------- */

export async function renderPrintedRecord(
  r: PrintedRecord,
  format: PrintedFormat,
): Promise<Uint8Array> {
  if (format === 'html') return strToU8(recordHtml(r));
  if (format === 'testo') return strToU8(recordText(r));
  if (format === 'word') return recordDocx(r);
  return recordPdf(r);
}

/** Le cartelle in uno ZIP, un file per paziente, nello stesso formato. */
export async function printedRecordsZip(
  records: PrintedRecord[],
  format: PrintedFormat,
): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  for (const r of records) {
    let name = `${r.fileName}.${PRINTED_EXTENSIONS[format]}`;
    for (let n = 2; name in files; n++) name = `${r.fileName}-${n}.${PRINTED_EXTENSIONS[format]}`;
    files[name] = await renderPrintedRecord(r, format);
  }
  return zipSync(files);
}
