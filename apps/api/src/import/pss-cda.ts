import {
  MEASURES,
  MOTOR_CAPACITIES,
  PREGNANCY_COUNTS,
  pregnancyCountField,
  PSS_LIFESTYLE,
  PSS_UCUM,
  PSS_VITALS,
  relativeByCode,
  THERAPY_ROUTES,
  type ImportDestinationKey,
} from '@mmg/domain';
import { posologyFields } from '../prescriptions/therapy-choice';
import { destinationTable } from './export-format';
import { MAX_CELLS, MAX_ROWS, MAX_UNCOMPRESSED_BYTES } from './limits';
import type { ImportMapping } from './mapping';
import { type Deadline, FileRejected, type ImportTable, type ReadFile } from './table';
import { DOCUMENT_WORDS, parseXmlTree, xmlText, type XmlElement } from './xml';
import { ARCHIVE_ZIP_WORDS, readZipEntries, type ZipEntry } from './zip';

/**
 * Il Profilo Sanitario Sintetico in CDA2 come file da importare (D322; Lombardia, F3.3): un
 * documento XML, o un archivio ZIP di documenti, uno o più per paziente. Si leggono le voci codificate
 * delle sezioni (entry) e i testi a cui rimandano (`reference`), o il loro testo diretto; il testo
 * leggibile della sezione che nessuna voce richiama non si legge. Ogni sezione diventa una tabella
 * già smistata, con le intestazioni uguali alle etichette del catalogo, e la mappatura è proposta
 * già fatta, come per la nostra esportazione: poi i controlli sono quelli dell'inserimento a mano.
 *
 * Il documento non è fidato: albero con tetti di profondità e di nodi, niente DOCTYPE, messaggi
 * senza valori del file. Nelle note della lettura solo conteggi, mai nomi di file (un archivio può
 * avere nomi di pazienti nei nomi dei file) né valori.
 *
 * Restano fuori, e le note lo dicono: dose e frequenza codificate delle terapie (si importa il testo
 * della posologia, perché una dose letta male è un rischio), gravità delle reazioni, giudizio sui
 * valori degli esami, piano di cura, donazione degli organi, reti di patologia, le visite dentro gli
 * interventi e le dichiarazioni di assenza («nessuna allergia nota»).
 */

/** Gli OID dei sistemi di codifica: gli stessi del Profilo che scriviamo (packages/integrations). */
const OID = {
  loinc: '2.16.840.1.113883.6.1',
  icd9: '2.16.840.1.113883.6.103',
  aic: '2.16.840.1.113883.2.9.6.1.5',
  atc: '2.16.840.1.113883.6.73',
  allergens: '2.16.840.1.113883.2.9.77.22.11.2',
  missingOrgans: '2.16.840.1.113883.2.9.77.22.11.17',
  motorCapacity: '2.16.840.1.113883.2.9.77.22.11.15',
  fiscalCode: '2.16.840.1.113883.2.9.4.3.2',
  cnd: '2.16.840.1.113883.2.9.6.1.48',
  /** Le dichiarazioni di assenza: allergie, terapie, problemi (anche dell'anamnesi familiare). */
  absent: ['2.16.840.1.113883.11.22.9', '2.16.840.1.113883.11.22.15', '2.16.840.1.113883.11.22.17'],
} as const;

/** Codice LOINC del Profilo Sanitario Sintetico. */
const PSS_CODE = '60591-5';

/** Tetti di un documento: un Profilo è di qualche decina di kB, e poche migliaia di nodi. */
export const MAX_PSS_DOCUMENT_BYTES = 8 * 1024 * 1024;
const TREE_LIMITS = { depth: 100, nodes: 300_000 };

type El = XmlElement;
type Row = Record<string, string>;

/* Lettura dell'albero ------------------------------------------------------------------------- */

const kids = (e: El | undefined, name?: string): El[] =>
  e ? e.children.filter((c): c is El => typeof c !== 'string' && (!name || c.name === name)) : [];
const kid = (e: El | undefined, name: string): El | undefined => kids(e, name)[0];
const path = (e: El | undefined, ...names: string[]): El | undefined =>
  names.reduce<El | undefined>((x, n) => kid(x, n), e);
const attr = (e: El | undefined, name: string): string => e?.attrs[name]?.trim() ?? '';

/** Elementi che nel testo leggibile separano le parole (celle, righe, paragrafi). */
const BLOCKS = new Set(['td', 'th', 'tr', 'paragraph', 'item', 'br', 'list', 'table', 'caption']);

/** Testo massimo che si prende da un elemento: oltre è un documento anomalo. */
const MAX_TEXT = 50_000;

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

function plain(e: El, deadline: Deadline): string {
  let out = '';
  const walk = (x: El) => {
    for (const c of x.children) {
      deadline.check();
      if (out.length > MAX_TEXT) return;
      if (typeof c === 'string') out += c;
      else {
        if (BLOCKS.has(c.name)) out += ' ';
        walk(c);
        if (BLOCKS.has(c.name)) out += ' ';
      }
    }
  };
  walk(e);
  return squash(out).slice(0, MAX_TEXT);
}

/** Il documento letto: l'albero e i testi con un ID, letti quando una voce li richiama. */
class Doc {
  private readonly ids = new Map<string, El>();
  private readonly texts = new Map<string, string>();
  constructor(
    readonly root: El,
    private readonly deadline: Deadline,
  ) {
    const index = (x: El) => {
      for (const c of x.children) {
        if (typeof c === 'string') continue;
        deadline.check();
        const id = c.attrs.ID;
        if (id && !this.ids.has(id)) this.ids.set(id, c);
        index(c);
      }
    };
    index(root);
  }

  /** Il testo a cui rimanda «#id», se c'è e non è vuoto. */
  referenced(value: string): string | null {
    if (!value.startsWith('#')) return null;
    const id = value.slice(1);
    let t = this.texts.get(id);
    if (t === undefined) {
      const target = this.ids.get(id);
      t = target ? plain(target, this.deadline) : '';
      this.texts.set(id, t);
    }
    return t || null;
  }

  /**
   * Il testo di un elemento `text` o `originalText`: quello del rimando, se si risolve (gli esempi
   * del Ministero hanno rimandi segnaposto che non si risolvono), altrimenti quello scritto dentro.
   */
  text(e: El | undefined): string | null {
    if (!e) return null;
    const r = kid(e, 'reference');
    const fromRef = r ? this.referenced(attr(r, 'value')) : null;
    if (fromRef) return fromRef;
    const own = squash(
      e.children.filter((c): c is string => typeof c === 'string').join(' '),
    ).slice(0, MAX_TEXT);
    return own || null;
  }
}

/* Date ------------------------------------------------------------------------------------------ */

/** Una data HL7 (AAAAMMGG…) come AAAA-MM-GG; una data parziale o impossibile è null. */
export function hl7Day(v: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(v);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/**
 * L'istante di una data HL7 (AAAAMMGG, con ora, minuti, secondi e fuso se ci sono) in millisecondi,
 * per confrontare documenti scritti con fusi diversi: «20261118093000+0100» è prima di
 * «20261118090000+0000». Senza fuso vale come UTC; null se la data non si legge.
 */
export function hl7Instant(v: string): number | null {
  const m =
    /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(?:(\d{2})(?:(\d{2})(?:\.\d{1,4})?)?)?)?(?:([+-])(\d{2})(\d{2}))?$/.exec(
      v,
    );
  if (!m || !hl7Day(v)) return null;
  const n = (s: string | undefined) => Number(s ?? 0);
  const local = Date.UTC(n(m[1]), n(m[2]) - 1, n(m[3]), n(m[4]), n(m[5]), n(m[6]));
  const offset = m[7] ? (m[7] === '-' ? -1 : 1) * (n(m[8]) * 60 + n(m[9])) * 60_000 : 0;
  return local - offset;
}

interface Period {
  start: string | null;
  end: string | null;
}

/** Inizio e fine di un effectiveTime: un valore solo, oppure low e high. */
function period(e: El | undefined): Period {
  if (!e) return { start: null, end: null };
  const value = hl7Day(attr(e, 'value'));
  return {
    start: value ?? hl7Day(attr(kid(e, 'low'), 'value')),
    end: value ? null : hl7Day(attr(kid(e, 'high'), 'value')),
  };
}

/* Codici ---------------------------------------------------------------------------------------- */

interface Coded {
  code: string;
  system: string;
  display: string;
  /** Il testo dell'originalText (o del suo rimando). */
  original: string | null;
  translations: { code: string; system: string; display: string }[];
}

function coded(doc: Doc, e: El | undefined): Coded | null {
  if (!e) return null;
  return {
    code: attr(e, 'code'),
    system: attr(e, 'codeSystem'),
    display: squash(attr(e, 'displayName')),
    original: doc.text(kid(e, 'originalText')),
    translations: kids(e, 'translation').map((t) => ({
      code: attr(t, 'code'),
      system: attr(t, 'codeSystem'),
      display: squash(attr(t, 'displayName')),
    })),
  };
}

/** Le voci legate a una voce (entryRelationship), con il tipo del legame se chiesto. */
const related = (e: El | undefined, typeCode?: string): El[] =>
  kids(e, 'entryRelationship')
    .filter((r) => !typeCode || attr(r, 'typeCode') === typeCode)
    .flatMap((r) => kids(r));

const isAbsence = (c: Coded | null) => !!c && (OID.absent as readonly string[]).includes(c.system);

/** Il valore di un'osservazione come testo, secondo il suo tipo. */
function valueText(doc: Doc, v: El | undefined): string {
  if (!v) return '';
  const type = attr(v, 'type');
  if (type === 'PQ') return [attr(v, 'value'), attr(v, 'unit')].filter(Boolean).join(' ');
  if (type === 'INT' || type === 'REAL') return attr(v, 'value');
  if (type === 'BL') return attr(v, 'value') === 'true' ? 'sì' : attr(v, 'value') ? 'no' : '';
  if (type === 'ST' || type === 'ED') return doc.text(v) ?? '';
  const c = coded(doc, v);
  return c?.original ?? (c?.display || c?.code || '');
}

const CRITICALITY: Record<string, string> = {
  L: 'bassa',
  CRITL: 'bassa',
  M: 'moderata',
  H: 'alta',
  CRITH: 'alta',
};
const THERAPY_STATE: Record<string, string> = {
  active: 'in_corso',
  completed: 'conclusa',
  suspended: 'sospesa',
};
const PROCEDURE_STATE: Record<string, string> = {
  completed: 'conclusa',
  active: 'in_corso',
  aborted: 'interrotta',
};

/* Note della lettura ------------------------------------------------------------------------------ */

/** Conteggi per le note, senza valori del file. */
class Notes {
  private readonly counts = new Map<string, number>();
  add(what: string, n = 1): void {
    if (n > 0) this.counts.set(what, (this.counts.get(what) ?? 0) + n);
  }
  get(what: string): number {
    return this.counts.get(what) ?? 0;
  }
  lines(): string[] {
    return [...this.counts.entries()].map(([what, n]) => `${what}: ${n}`);
  }
}

const N = {
  docDate: 'Voci senza una data loro, con la data del documento',
  dose: 'Terapie con dose o frequenza codificate: si importa il testo della posologia, non i codici (una dose letta male è un rischio)',
  absence: 'Dichiarazioni di assenza (per esempio «nessuna allergia nota»): non si importano',
  severity:
    'Gravità o reazioni dei problemi, delle allergie o delle vaccinazioni senza un campo in cartella: non si importano',
  otherCode:
    'Problemi con un codice di un’altra classificazione: si importa il testo, non il codice',
  ageAtDeath: 'Età al decesso dei familiari: non si importa',
  vitals: 'Parametri che la cartella non ha fra quelli del Profilo: non si importano',
  functional: 'Valutazioni dello stato funzionale diverse dalla capacità motoria: non si importano',
  vaccineCode: 'Codici AIC o ATC dei vaccini: si importa il nome del vaccino',
  labJudgement: 'Giudizi sui valori degli esami (alto, basso…): non si importano',
  pregnancy:
    'Osservazioni di «Gravidanze e parto» diverse dalle note e dai numeri della storia ostetrica: non si importano',
  encounterInProcedure:
    'Visite o ricoveri dentro gli interventi: si importano da «Visite e ricoveri», se ci sono',
  carePlan: 'Voci del piano di cura: non si importano',
  organDonation: 'Dichiarazioni sulla donazione degli organi: non si importano',
  networks: 'Reti di patologia: non si importano',
  unknownSection: 'Sezioni che il programma non conosce: non si importano',
  unknownEntry: 'Voci di una forma che il programma non conosce: non si importano',
  duplicate:
    'Voci uguali in più Profili dello stesso paziente (stesso identificativo): si prende quella del Profilo più recente',
  olderPatient: 'Profili più vecchi dello stesso paziente: l’anagrafica si prende dal più recente',
} as const;

/* Il documento ---------------------------------------------------------------------------------- */

interface PssRead {
  cf: string;
  /** Data del documento (AAAA-MM-GG). */
  date: string;
  /**
   * Istante del documento in millisecondi, con il suo fuso, per scegliere il più recente dello
   * stesso paziente (il testo della data non basta: due programmi possono scrivere fusi diversi).
   */
  stamp: number;
  patient: Row;
  rows: Partial<Record<ImportDestinationKey, Row[]>>;
}

/** Perché un documento non si legge (in un archivio si conta, da solo si dice). */
class NotAPss extends Error {}

function entryKey(e: El): string {
  const id = kid(e, 'id');
  const root = attr(id, 'root');
  if (!root) return '';
  const ext = attr(id, 'extension');
  const key = ext ? `${root}^${ext}` : root;
  return key.length <= 100 ? key : '';
}

function readPss(root: El, deadline: Deadline, notes: Notes): PssRead {
  if (root.name !== 'ClinicalDocument')
    throw new NotAPss('Il documento non è un CDA2 (ClinicalDocument)');
  if (attr(kid(root, 'code'), 'code') !== PSS_CODE)
    throw new NotAPss(
      'Il documento CDA2 non è un Profilo Sanitario Sintetico (codice LOINC 60591-5)',
    );
  const doc = new Doc(root, deadline);
  const stampRaw = attr(kid(root, 'effectiveTime'), 'value');
  const date = hl7Day(stampRaw);
  if (!date) throw new NotAPss('Manca la data del documento');

  // Il paziente: il codice fiscale è la chiave di ogni riga.
  const role = path(root, 'recordTarget', 'patientRole');
  const cf = attr(
    kids(role, 'id').find((i) => attr(i, 'root') === OID.fiscalCode),
    'extension',
  ).toUpperCase();
  if (!cf) throw new NotAPss('Manca il codice fiscale del paziente');
  const person = kid(role, 'patient');
  const name = kid(person, 'name');
  const words = (n: string) =>
    kids(name, n)
      .map((x) => doc.text(x) ?? '')
      .filter(Boolean)
      .join(' ');
  const sex = attr(kid(person, 'administrativeGenderCode'), 'code');
  const addrs = kids(role, 'addr');
  const home = addrs.find((a) => attr(a, 'use').split(/\s+/).includes('H')) ?? addrs[0];
  const line = (a: El | undefined, n: string) =>
    kids(a, n)
      .map((x) => doc.text(x) ?? '')
      .filter(Boolean)
      .join(', ');
  const telecoms = kids(role, 'telecom').map((t) => attr(t, 'value'));
  const phone = telecoms.find((t) => t.toLowerCase().startsWith('tel:'));
  const mail = telecoms.find((t) => t.toLowerCase().startsWith('mailto:'));
  const patient: Row = {
    codiceFiscale: cf,
    cognome: words('family'),
    nome: words('given'),
    sesso: sex === 'M' || sex === 'F' ? sex : '',
    nascita: hl7Day(attr(kid(person, 'birthTime'), 'value')) ?? '',
    luogoNascita: line(path(person, 'birthplace', 'place', 'addr'), 'city'),
    telefono: phone ? phone.slice(4) : '',
    email: mail ? mail.slice(7) : '',
    residenzaVia: line(home, 'streetAddressLine'),
    residenzaCap: line(home, 'postalCode'),
    residenzaComune: line(home, 'city'),
    residenzaProvincia: line(home, 'county'),
  };

  const rows: PssRead['rows'] = {};
  const push = (dest: ImportDestinationKey, row: Row) => {
    deadline.check();
    (rows[dest] ??= []).push({ codiceFiscale: cf, ...row });
  };
  /** La data della voce: la sua, o quella del documento (e la nota lo conta). */
  const dated = (own: string | null) => {
    if (own) return own;
    notes.add(N.docDate);
    return date;
  };
  const sections = kids(path(root, 'component', 'structuredBody'), 'component')
    .map((c) => kid(c, 'section'))
    .filter((s): s is El => !!s);
  const statements = (s: El) => kids(s, 'entry').flatMap((e) => kids(e));
  // Identificativi d'origine unici nel documento, contando anche le voci annidate (le
  // osservazioni dei gruppi): uno ripetuto non evita i doppioni, si lascia.
  const seen = new Map<string, number>();
  const countIds = (x: El) => {
    for (const c of kids(x)) {
      deadline.check();
      const k = c.name === 'id' ? '' : entryKey(c);
      if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
      countIds(c);
    }
  };
  sections.forEach((s) => kids(s, 'entry').forEach(countIds));
  const origin = (e: El) => {
    const k = entryKey(e);
    return k && seen.get(k) === 1 ? k : '';
  };

  for (const s of sections) {
    deadline.check();
    const code = kid(s, 'code');
    const loinc = attr(code, 'code');
    const entries = statements(s);
    switch (loinc) {
      case '48765-2':
        entries.forEach((e) => allergy(e));
        break;
      case '10160-0':
        entries.forEach((e) => therapy(e));
        break;
      case '11450-4':
        entries.forEach((e) => problem(e));
        break;
      case '10157-6':
        entries.forEach((e) => family(e));
        break;
      case '8716-3':
        entries.forEach((e) => vitals(e, null));
        break;
      case '29762-2':
        entries.forEach((e) => lifestyle(e));
        break;
      case '47420-5':
        entries.forEach((e) => functional(e));
        break;
      case '57827-8':
        entries.forEach((e) => exemption(e));
        break;
      case '11369-6':
        entries.forEach((e) => vaccination(e));
        break;
      case '10162-6':
        pregnancies(entries);
        break;
      case '30954-2':
        entries.forEach((e) => labs(e));
        break;
      case '46264-8':
        entries.forEach((e) => device(e));
        break;
      case '47519-4':
        entries.forEach((e) => procedure(e));
        break;
      case '46240-8':
        entries.forEach((e) => encounter(e));
        break;
      case '18776-5':
        notes.add(N.carePlan, entries.length);
        break;
      case '42348-3':
        notes.add(N.organDonation, Math.max(1, entries.length));
        break;
      default:
        if (loinc === 'PSSIT99') notes.add(N.networks, Math.max(1, entries.length));
        else notes.add(N.unknownSection);
    }
  }

  /* Allergie e intolleranze. */
  function allergy(act: El) {
    const obs = related(act, 'SUBJ').find((x) => x.name === 'observation');
    const type = coded(doc, kid(obs, 'value'));
    if (!obs || isAbsence(type)) {
      notes.add(obs ? N.absence : N.unknownEntry);
      return;
    }
    const agent = coded(doc, path(obs, 'participant', 'participantRole', 'playingEntity', 'code'));
    const t = type?.code ?? '';
    const drugCode = agent && (agent.system === OID.aic || agent.system === OID.atc);
    const kind = t.endsWith('ALG') ? 'allergia' : t.endsWith('INT') ? 'intolleranza' : '';
    const agentKind = drugCode
      ? 'farmaco'
      : t.startsWith('D')
        ? 'farmaco'
        : t.startsWith('F')
          ? 'alimento'
          : t.startsWith('E')
            ? 'ambiente'
            : agent?.code && agent.system === OID.allergens
              ? 'altro'
              : '';
    const severity = related(obs, 'SUBJ').find((x) => attr(kid(x, 'code'), 'code') === 'SEV');
    const sev = attr(kid(severity, 'value'), 'code');
    const status = related(obs, 'REFR').find((x) => attr(kid(x, 'code'), 'code') === '33999-4');
    const statusCode = attr(kid(status, 'value'), 'code');
    const active =
      statusCode === 'LA16666-2'
        ? '1'
        : statusCode === 'LA18632-2'
          ? '0'
          : attr(kid(act, 'statusCode'), 'code') === 'completed'
            ? '0'
            : '1';
    const reaction = related(obs, 'MFST')
      .filter((x) => x.name === 'observation')
      .map((x) => valueText(doc, kid(x, 'value')) || (doc.text(kid(x, 'text')) ?? ''))
      .filter(Boolean)
      .join('; ');
    const comment = related(obs, 'SUBJ').find((x) => attr(kid(x, 'code'), 'code') === '48767-8');
    const when = period(kid(obs, 'effectiveTime')).start ?? period(kid(act, 'effectiveTime')).start;
    push('allergie', {
      data: dated(when),
      sostanza: agent?.original ?? (agent?.display || ''),
      reazione: reaction,
      daFarmaco: agentKind === 'farmaco' ? '1' : '',
      natura: kind,
      agente: agentKind,
      codiceAgente: agent?.code ?? '',
      criticita: CRITICALITY[sev] ?? '',
      attiva: active,
      note: doc.text(kid(comment, 'text')) ?? '',
      idOrigine: origin(act),
    });
  }

  /* Terapie: il testo della posologia, mai dose e frequenza codificate. */
  function therapy(sa: El) {
    const own = coded(doc, kid(sa, 'code'));
    if (isAbsence(own)) {
      notes.add(N.absence);
      return;
    }
    const product = coded(
      doc,
      path(sa, 'consumable', 'manufacturedProduct', 'manufacturedMaterial', 'code'),
    );
    const drug = product?.original ?? (product?.display || '');
    const all = product ? [product, ...product.translations] : [];
    const aic = all.find((c) => c.system === OID.aic)?.code ?? '';
    const atc = all.find((c) => c.system === OID.atc);
    const ingredient =
      atc && atc.display && atc.display !== atc.code && atc.display !== drug ? atc.display : '';
    // L'intervallo della terapia (IVL_TS); i tempi periodici (PIVL_TS, EIVL_TS) sono frequenze.
    const times = kids(sa, 'effectiveTime');
    const interval =
      times.find((t) => attr(t, 'type') === 'IVL_TS') ??
      times.find((t) => !attr(t, 'type') && (kid(t, 'low') || attr(t, 'value')));
    const when = period(interval);
    if (
      times.some((t) => ['PIVL_TS', 'EIVL_TS'].includes(attr(t, 'type'))) ||
      kid(sa, 'doseQuantity') ||
      kid(sa, 'rateQuantity') ||
      kid(sa, 'maxDoseQuantity')
    )
      notes.add(N.dose);
    const route = kid(sa, 'routeCode');
    const routeCode = attr(route, 'code');
    const posology = doc.text(kid(sa, 'text'));
    const fields = posologyFields(posology && posology !== drug ? posology : null);
    const status = attr(kid(sa, 'statusCode'), 'code');
    push('terapie', {
      farmaco: drug,
      aic,
      principioAttivo: ingredient,
      atc: atc?.code ?? '',
      inizio: dated(when.start),
      fine: when.end ?? '',
      stato: THERAPY_STATE[status] ?? status,
      via:
        THERAPY_ROUTES.find((r) => r.code === routeCode)?.label ??
        (squash(attr(route, 'displayName')) || routeCode),
      frequenza: fields.frequency ?? '',
      istruzioni: fields.patientInstructions ?? '',
      idOrigine: origin(sa),
    });
  }

  /* Problemi. */
  function problem(act: El) {
    const obs = related(act, 'SUBJ').find((x) => x.name === 'observation');
    const value = coded(doc, kid(obs, 'value'));
    if (!obs || isAbsence(value)) {
      notes.add(obs ? N.absence : N.unknownEntry);
      return;
    }
    const known = value?.system === OID.icd9 || value?.system === OID.missingOrgans;
    if (value?.code && !known) notes.add(N.otherCode);
    const status = related(obs, 'REFR').find((x) => attr(kid(x, 'code'), 'code') === '33999-4');
    const statusCode = attr(kid(status, 'value'), 'code');
    const actStatus = attr(kid(act, 'statusCode'), 'code');
    const state =
      statusCode === 'LA16666-2'
        ? 'attivo'
        : statusCode === 'LA18632-2'
          ? actStatus === 'completed'
            ? 'risolto'
            : 'non_attivo'
          : actStatus === 'completed'
            ? 'risolto'
            : actStatus === 'active'
              ? 'attivo'
              : '';
    const chronicity = related(obs, 'REFR').find((x) => attr(kid(x, 'code'), 'code') === '89261-2');
    const course = attr(kid(chronicity, 'value'), 'code');
    if (related(obs).some((x) => attr(kid(x, 'code'), 'code') === 'SEV')) notes.add(N.severity);
    const comment = related(obs, 'SUBJ').find((x) => attr(kid(x, 'code'), 'code') === '48767-8');
    const own = period(kid(obs, 'effectiveTime'));
    const outer = period(kid(act, 'effectiveTime'));
    const onset = own.start ?? outer.start;
    push('problemi', {
      data: dated(onset),
      descrizione: value?.original ?? doc.text(kid(obs, 'text')) ?? (value?.display || ''),
      codice: known ? (value?.code ?? '') : '',
      stato: state,
      dal: onset ?? '',
      risoltoIl: state === 'risolto' ? (own.end ?? outer.end ?? '') : '',
      cronico: course === 'LA28752-6' ? '1' : course === 'LA18821-1' ? '0' : '',
      categoria: value?.system === OID.missingOrgans ? 'organo_mancante' : '',
      note: doc.text(kid(comment, 'text')) ?? '',
      idOrigine: origin(act),
    });
  }

  /* Anamnesi familiare: una riga per patologia del familiare. */
  function family(org: El) {
    if (org.name !== 'organizer') {
      notes.add(isAbsence(coded(doc, kid(org, 'value'))) ? N.absence : N.unknownEntry);
      return;
    }
    const relative = attr(path(org, 'subject', 'relatedSubject', 'code'), 'code');
    const components = kids(org, 'component')
      .map((c) => kid(c, 'observation'))
      .filter((o): o is El => !!o);
    for (const obs of components) {
      const value = coded(doc, kid(obs, 'value'));
      const age = related(obs).find((x) => attr(kid(x, 'code'), 'code') === '35267-4');
      const ageValue = kid(age, 'value');
      if (related(obs).some((x) => attr(kid(x, 'code'), 'code') === '39016-1'))
        notes.add(N.ageAtDeath);
      push('anamnesi', {
        data: dated(period(kid(obs, 'effectiveTime')).start),
        sezione: 'familiare',
        testo: value?.original ?? doc.text(kid(obs, 'text')) ?? (value?.display || ''),
        parente: relativeByCode(relative)?.key ?? relative,
        codice: value?.system === OID.icd9 ? value.code : '',
        etaEsordio: attr(ageValue, 'unit') === 'a' ? attr(ageValue, 'value') : '',
        idOrigine: components.length === 1 ? origin(org) || origin(obs) : origin(obs),
      });
    }
  }

  /* Parametri vitali: un'osservazione, o un gruppo di osservazioni. */
  function vitals(e: El, groupDate: string | null) {
    if (e.name === 'organizer') {
      const at = period(kid(e, 'effectiveTime')).start;
      for (const c of kids(e, 'component')) {
        const o = kid(c, 'observation');
        if (o) vitals(o, at);
      }
      return;
    }
    if (e.name !== 'observation') {
      notes.add(N.unknownEntry);
      return;
    }
    const code = attr(kid(e, 'code'), 'code');
    const label = Object.entries(PSS_VITALS).find(([, v]) => v.loinc === code)?.[0];
    const measure = MEASURES.find((m) => m.label === label);
    if (!measure) {
      notes.add(N.vitals);
      return;
    }
    const v = kid(e, 'value');
    const unit = attr(v, 'unit');
    push('parametri', {
      data: dated(period(kid(e, 'effectiveTime')).start ?? groupDate),
      parametro: measure.key,
      valore: attr(v, 'value'),
      unita: Object.entries(PSS_UCUM).find(([, ucum]) => ucum === unit)?.[0] ?? unit,
      idOrigine: origin(e),
    });
  }

  /* Stili di vita. */
  function lifestyle(obs: El) {
    if (obs.name !== 'observation') {
      notes.add(N.unknownEntry);
      return;
    }
    const code = coded(doc, kid(obs, 'code'));
    const known = PSS_LIFESTYLE.find((l) => l.loinc === code?.code);
    const factor = known?.factor ?? (code?.display || doc.text(kid(obs, 'text')) || '');
    let value = valueText(doc, kid(obs, 'value'));
    // Un valore che ripete il nome del fattore non dice com'è.
    if (value && (value === code?.display || value === known?.label)) value = '';
    push('stili_di_vita', {
      data: dated(period(kid(obs, 'effectiveTime')).start),
      fattore: factor,
      valore: value,
      idOrigine: origin(obs),
    });
  }

  /* Capacità motoria (dentro lo stato funzionale). */
  function functional(org: El) {
    const parts =
      org.name === 'organizer'
        ? kids(org, 'component').flatMap((c) => kids(c))
        : org.name === 'observation'
          ? [org]
          : [];
    for (const o of parts) {
      const capacity = MOTOR_CAPACITIES.find(
        (m) =>
          attr(kid(o, 'code'), 'code') === '75246-9' &&
          attr(kid(o, 'value'), 'codeSystem') === OID.motorCapacity &&
          attr(kid(o, 'value'), 'code') === m.code,
      );
      if (!capacity) {
        notes.add(N.functional);
        continue;
      }
      push('capacita_motoria', {
        data: dated(period(kid(o, 'effectiveTime')).start),
        capacita: capacity.key,
        idOrigine: origin(o),
      });
    }
  }

  /* Esenzioni: il codice e il periodo, se scritto. */
  function exemption(act: El) {
    const when = period(kid(act, 'effectiveTime'));
    push('esenzioni', {
      codice: attr(kid(act, 'code'), 'code'),
      dal: when.start ?? '',
      al: when.end ?? '',
      idOrigine: origin(act),
    });
  }

  /* Vaccinazioni. */
  function vaccination(sa: El) {
    const material = coded(
      doc,
      path(sa, 'consumable', 'manufacturedProduct', 'manufacturedMaterial', 'code'),
    );
    if (material?.code) notes.add(N.vaccineCode);
    const lot = path(
      sa,
      'consumable',
      'manufacturedProduct',
      'manufacturedMaterial',
      'lotNumberText',
    );
    const dose = related(sa).find((x) => attr(kid(x, 'code'), 'code') === '30973-2');
    if (kids(sa, 'entryRelationship').some((r) => ['CAUS', 'MFST'].includes(attr(r, 'typeCode'))))
      notes.add(N.severity);
    const comment = related(sa).find((x) => attr(kid(x, 'code'), 'code') === '48767-8');
    push('vaccinazioni', {
      data: dated(period(kid(sa, 'effectiveTime')).start),
      vaccino:
        material?.original ??
        (material?.display || material?.translations.find((t) => t.display)?.display || ''),
      lotto: lot && !attr(lot, 'nullFlavor') ? (doc.text(lot) ?? '') : '',
      dose: attr(kid(dose, 'value'), 'value'),
      note: doc.text(kid(comment, 'text')) ?? '',
      idOrigine: origin(sa),
    });
  }

  /*
   * Gravidanze e parto: le note diventano anamnesi «Gravidanze e parto»; i numeri della storia
   * ostetrica (codici LOINC della guida, valori interi) si uniscono alla nota a cui il documento li
   * lega («X» e «X-1», come li scrive il nostro Profilo). Gli altri fanno una riga loro, con il
   * testo a cui rimandano: una per giorno e per nota mancante, mai unita a una nota per la sola
   * data (gli esempi del Ministero hanno numeri senza nota).
   */
  function pregnancies(entries: El[]) {
    interface Group {
      ref: string;
      date: string | null;
      text: string;
      counts: Map<string, string>;
      origin: string;
    }
    const groups: Group[] = [];
    const loose: {
      ref: string;
      date: string | null;
      code: string;
      value: string;
      text: string;
      origin: string;
    }[] = [];
    for (const o of entries) {
      if (o.name !== 'observation') {
        notes.add(N.unknownEntry);
        continue;
      }
      const code = attr(kid(o, 'code'), 'code');
      const ref = attr(path(o, 'text', 'reference'), 'value').replace(/^#/, '');
      const when = period(kid(o, 'effectiveTime')).start;
      const v = kid(o, 'value');
      const count = PREGNANCY_COUNTS.find((c) => c.code === code);
      if (count && attr(v, 'type') === 'INT') {
        loose.push({
          ref,
          date: when,
          code,
          value: attr(v, 'value'),
          text: doc.text(kid(o, 'text')) ?? `${count.label}: ${attr(v, 'value')}`,
          origin: origin(o),
        });
        continue;
      }
      const text = attr(v, 'type') === 'ST' ? doc.text(v) : null;
      const note = text ?? doc.text(kid(o, 'text'));
      if (!note || count) {
        notes.add(N.pregnancy);
        continue;
      }
      groups.push({ ref, date: when, text: note, counts: new Map(), origin: origin(o) });
    }
    const extra: (Group & { key: string })[] = [];
    for (const c of loose) {
      // «X-1» è un numero della nota «X»; se la nota non c'è (una nota senza testo non si scrive),
      // i numeri di «X» stanno insieme in una riga loro.
      const note = /^(.+)-\d+$/.exec(c.ref)?.[1] ?? '';
      const target = note ? groups.find((g) => g.ref === note) : undefined;
      if (target && !target.counts.has(c.code)) {
        target.counts.set(c.code, c.value);
        continue;
      }
      const key = `${note}\u0000${c.date ?? ''}`;
      let g = extra.find((x) => x.key === key && !x.counts.has(c.code));
      if (!g) {
        // L'identificativo del primo numero: una seconda importazione dello stesso documento
        // riconosce la riga.
        g = { key, ref: '', date: c.date, text: '', counts: new Map(), origin: c.origin };
        extra.push(g);
      }
      g.counts.set(c.code, c.value);
      g.text = g.text ? `${g.text}; ${c.text}` : c.text;
    }
    for (const g of [...groups, ...extra]) {
      push('anamnesi', {
        data: dated(g.date),
        sezione: 'gravidanze',
        testo: g.text,
        ...Object.fromEntries(
          [...g.counts.entries()].map(([code, value]) => [pregnancyCountField(code), value]),
        ),
        idOrigine: g.origin,
      });
    }
  }

  /* Esami di laboratorio: le osservazioni dentro i gruppi (BATTERY), o da sole. */
  function labs(e: El, groupDate: string | null = null) {
    if (e.name === 'organizer') {
      const at = period(kid(e, 'effectiveTime')).start;
      for (const c of kids(e, 'component')) {
        const o = kid(c, 'observation');
        if (o) labs(o, at);
      }
      return;
    }
    if (e.name !== 'observation') {
      notes.add(N.unknownEntry);
      return;
    }
    const code = coded(doc, kid(e, 'code'));
    const v = kid(e, 'value');
    const pq = attr(v, 'type') === 'PQ';
    const range = path(e, 'referenceRange', 'observationRange');
    const rangeValue = kid(range, 'value');
    if (kid(e, 'interpretationCode')) notes.add(N.labJudgement);
    push('esami_laboratorio', {
      data: dated(period(kid(e, 'effectiveTime')).start ?? groupDate),
      analita: code?.original ?? (code?.display || ''),
      valore: pq ? attr(v, 'value') : valueText(doc, v),
      unita: pq ? attr(v, 'unit') : '',
      minimo: attr(kid(rangeValue, 'low'), 'value'),
      massimo: attr(kid(rangeValue, 'high'), 'value'),
      riferimento: doc.text(kid(range, 'text')) ?? '',
      codiceLoinc: code?.system === OID.loinc ? code.code : '',
      idOrigine: origin(e),
    });
  }

  /* Protesi, impianti e ausili. */
  function device(e: El) {
    const code = coded(doc, kid(e, 'code'));
    // La descrizione nel testo della voce o, come vuole la guida HL7 Italia (D351), nel codice.
    const text = doc.text(kid(e, 'text')) || code?.original;
    const since = period(kid(e, 'effectiveTime')).start;
    push('protesi', {
      data: dated(since),
      codiceCnd: code?.code ?? '',
      descrizione: text && text !== code?.display ? text : '',
      dal: since ?? '',
      idOrigine: origin(e),
    });
  }

  /* Interventi e procedure. */
  function procedure(e: El) {
    const code = coded(doc, kid(e, 'code'));
    const status = attr(kid(e, 'statusCode'), 'code');
    const state = PROCEDURE_STATE[status] ?? status;
    const when = period(kid(e, 'effectiveTime'));
    const reasons = related(e, 'RSON');
    const diagnosis = reasons.find((x) => x.name === 'observation');
    const dv = coded(doc, kid(diagnosis, 'value'));
    const dc = coded(doc, kid(diagnosis, 'code'));
    const reason = dv?.system === OID.icd9 ? dv : dc?.system === OID.icd9 ? dc : null;
    if (reasons.some((x) => x.name === 'encounter')) notes.add(N.encounterInProcedure);
    push('interventi', {
      data: dated(when.start),
      descrizione: doc.text(kid(e, 'text')) ?? code?.original ?? (code?.display || ''),
      codice: code?.system === OID.icd9 ? code.code : '',
      stato: state,
      al: state !== 'in_corso' && when.end && when.end !== when.start ? when.end : '',
      codiceDiagnosi: reason?.code ?? '',
      diagnosi: reason ? (reason.original ?? reason.display) : '',
      struttura:
        doc.text(path(e, 'performer', 'assignedEntity', 'representedOrganization', 'name')) ?? '',
      idOrigine: origin(e),
    });
  }

  /* Visite e ricoveri. */
  function encounter(e: El) {
    const code = coded(doc, kid(e, 'code'));
    const when = period(kid(e, 'effectiveTime'));
    const reason = doc.text(kid(e, 'text'));
    push('visite_ricoveri', {
      data: dated(when.start),
      tipoIncontro: code?.code ?? '',
      struttura:
        doc.text(path(e, 'performer', 'assignedEntity', 'representedOrganization', 'name')) ?? '',
      al: when.end && when.end !== when.start ? when.end : '',
      motivo: reason && reason !== code?.display ? reason : '',
      idOrigine: origin(e),
    });
  }

  return { cf, date, stamp: hl7Instant(stampRaw) ?? Date.parse(date), patient, rows };
}

/* Le tabelle ------------------------------------------------------------------------------------ */

const TABLES: [ImportDestinationKey, string][] = [
  ['esenzioni', 'Esenzioni'],
  ['problemi', 'Problemi e diagnosi'],
  ['allergie', 'Allergie e reazioni avverse'],
  ['anamnesi', 'Anamnesi'],
  ['stili_di_vita', 'Stili di vita'],
  ['capacita_motoria', 'Capacità motoria'],
  ['parametri', 'Parametri'],
  ['vaccinazioni', 'Vaccinazioni'],
  ['esami_laboratorio', 'Esami di laboratorio'],
  ['terapie', 'Terapie'],
  ['protesi', 'Protesi, impianti e ausili'],
  ['interventi', 'Interventi e procedure'],
  ['visite_ricoveri', 'Visite e ricoveri'],
];

function toFile(docs: PssRead[], notes: Notes, header: string[]): ReadFile {
  // Il Profilo più recente di ogni paziente per l'anagrafica; le voci di tutti, senza ripetere
  // quelle con lo stesso identificativo.
  const ordered = [...docs].sort((a, b) => b.stamp - a.stamp);
  const patients = new Map<string, Row>();
  const byDest = new Map<ImportDestinationKey, Row[]>();
  const seen = new Set<string>();
  for (const d of ordered) {
    if (patients.has(d.cf)) notes.add(N.olderPatient);
    else patients.set(d.cf, d.patient);
    for (const [dest, rows] of Object.entries(d.rows) as [ImportDestinationKey, Row[]][])
      for (const r of rows) {
        const key = r.idOrigine ? `${dest}\u0000${d.cf}\u0000${r.idOrigine}` : '';
        if (key && seen.has(key)) {
          notes.add(N.duplicate);
          continue;
        }
        if (key) seen.add(key);
        const list = byDest.get(dest) ?? [];
        list.push(r);
        byDest.set(dest, list);
      }
  }
  if (byDest.has('terapie'))
    header.push(
      'Terapie: il tipo di terapia e le confezioni per ricetta non sono nel Profilo; si scelgono nella mappatura, con un valore uguale per tutte le righe',
    );
  const built = [
    destinationTable('Pazienti', 'pazienti', [...patients.values()]),
    ...TABLES.map(([dest, name]) => destinationTable(name, dest, byDest.get(dest) ?? [])),
  ].flatMap((x) => (x ? [x] : []));
  for (const b of built)
    if (b.table.records.length - 1 > MAX_ROWS)
      throw new FileRejected(
        `«${b.table.name}» ha più di ${MAX_ROWS.toLocaleString('it-IT')} righe: l’archivio si importa a parti.`,
      );
  const cells = built.reduce(
    (n, b) => n + b.table.records.reduce((m, r) => m + r.cells.filter((c) => c !== '').length, 0),
    0,
  );
  if (cells > MAX_CELLS)
    throw new FileRejected(
      `I Profili hanno più di ${MAX_CELLS.toLocaleString('it-IT')} valori: l’archivio si importa a parti.`,
    );
  const tables: ImportTable[] = built.map((b) => b.table);
  const mapping: ImportMapping = {
    parti: built.map((b) => b.part),
    programma: 'Profilo Sanitario Sintetico',
  };
  return {
    format: 'cda-pss',
    tables,
    encoding: 'utf-8',
    proposed: mapping,
    notes: [...header, ...notes.lines()],
  };
}

function parse(bytes: Uint8Array, deadline: Deadline): El {
  if (bytes.length > MAX_PSS_DOCUMENT_BYTES) throw new FileRejected(DOCUMENT_WORDS.tooComplex);
  return parseXmlTree(xmlText(bytes, DOCUMENT_WORDS), deadline, TREE_LIMITS, DOCUMENT_WORDS);
}

/** Un documento XML: dev'essere un Profilo Sanitario Sintetico in CDA2. */
export function readPssDocument(bytes: Uint8Array, deadline: Deadline): ReadFile {
  const notes = new Notes();
  let read: PssRead;
  try {
    read = readPss(parse(bytes, deadline), deadline, notes);
  } catch (e) {
    if (e instanceof NotAPss)
      throw new FileRejected(
        `${e.message}: dei file XML si importano solo i Profili Sanitari Sintetici in CDA2. Gli altri dati si importano in CSV, XLSX o JSON.`,
      );
    throw e;
  }
  return toFile([read], notes, [
    'Profilo Sanitario Sintetico in CDA2: destinazioni e colonne già proposte, con i controlli dell’inserimento a mano',
  ]);
}

/** Gli errori di un documento (XML non valido, DOCTYPE, codifica, troppo grande): si contano. */
const DOCUMENT_ERRORS = new Set<string>(Object.values(DOCUMENT_WORDS));

/** Nome di un documento dentro un archivio: i file .xml, non le cartelle né i file nascosti. */
export function isDocumentName(name: string): boolean {
  if (name.endsWith('/') || name.startsWith('__MACOSX/')) return false;
  const base = name.slice(name.lastIndexOf('/') + 1);
  return !base.startsWith('.') && base.toLowerCase().endsWith('.xml');
}

/** Un archivio ZIP di Profili, uno per paziente (per esempio di tutti gli assistiti). */
export function readPssArchive(
  bytes: Uint8Array,
  entries: ZipEntry[],
  deadline: Deadline,
): ReadFile {
  const documents = entries.filter((e) => isDocumentName(e.name));
  const others = entries.filter((e) => !e.name.endsWith('/') && !isDocumentName(e.name)).length;
  const declared = documents.reduce((n, e) => n + e.size, 0);
  if (declared > MAX_UNCOMPRESSED_BYTES)
    throw new FileRejected(
      ARCHIVE_ZIP_WORDS.tooBig(Math.round(MAX_UNCOMPRESSED_BYTES / 1048576)),
      413,
    );
  const notes = new Notes();
  const skipped = new Notes();
  const docs: PssRead[] = [];
  for (const entry of documents) {
    deadline.check();
    if (entry.size > MAX_PSS_DOCUMENT_BYTES) {
      skipped.add(DOCUMENT_WORDS.tooComplex);
      continue;
    }
    // Un documento per volta: in memoria c'è solo quello che si legge.
    const data = readZipEntries(bytes, [entry], () => true, deadline, ARCHIVE_ZIP_WORDS).get(
      entry.name,
    )!;
    try {
      docs.push(readPss(parse(data, deadline), deadline, notes));
    } catch (e) {
      if (e instanceof NotAPss) skipped.add(e.message);
      else if (e instanceof FileRejected && DOCUMENT_ERRORS.has(e.message)) skipped.add(e.message);
      else throw e;
    }
  }
  if (!docs.length)
    throw new FileRejected(
      'L’archivio non contiene Profili Sanitari Sintetici in CDA2 che si leggono' +
        (skipped.lines().length ? ` (${skipped.lines().join('; ')})` : '') +
        '.',
    );
  const patients = new Set(docs.map((d) => d.cf)).size;
  return toFile(docs, notes, [
    `Archivio di Profili Sanitari Sintetici in CDA2: ${docs.length} documenti letti, di ${patients} pazienti; destinazioni e colonne già proposte, con i controlli dell’inserimento a mano`,
    ...skipped.lines().map((l) => `Documenti non letti — ${l}`),
    ...(others ? [`Altri file nell’archivio, non letti: ${others}`] : []),
  ]);
}
