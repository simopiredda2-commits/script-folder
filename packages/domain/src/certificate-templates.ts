/**
 * Modelli dei certificati (tappa 13, D143): testo fisso con dei segnaposto. I dati del paziente e
 * del medico li mette il programma; i campi del modello li scrive il medico al rilascio. I modelli
 * ufficiali hanno il testo dell'atto, con la fonte; quelli dello studio li scrive il medico. Il
 * programma non decide niente di clinico: ogni dichiarazione è del medico (regola 3).
 */

/**
 * Dati del paziente che il programma mette da solo, dalla cartella. Le parti della residenza, la
 * provincia di nascita e i recapiti servono ai moduli degli enti, che li chiedono campo per campo
 * (D321).
 */
export const PATIENT_PLACEHOLDERS = {
  cognome: 'Cognome',
  nome: 'Nome',
  sesso: 'Sesso',
  nato_a: 'Comune di nascita',
  nato_il: 'Data di nascita',
  provincia_nascita: 'Provincia di nascita',
  codice_fiscale: 'Codice fiscale',
  residenza: 'Residenza',
  comune_residenza: 'Comune di residenza',
  provincia_residenza: 'Provincia di residenza',
  indirizzo: 'Indirizzo di residenza',
  numero_civico: 'Numero civico',
  cap: 'CAP di residenza',
  telefono: 'Telefono',
  email: 'Email',
} as const;
export type PatientPlaceholder = keyof typeof PATIENT_PLACEHOLDERS;

/** Dati del medico che firma, dal suo profilo e dalla sua impaginazione. */
export const DOCTOR_PLACEHOLDERS = {
  nome_cognome: 'Nome e cognome del medico',
  codice_fiscale: 'Codice fiscale del medico',
  codice_regionale: 'Codice regionale del medico',
  /** Il testo del timbro dell'impaginazione (Strumenti › Impaginazione), anche su più righe. */
  timbro: 'Testo del timbro del medico',
} as const;
export type DoctorPlaceholder = keyof typeof DOCTOR_PLACEHOLDERS;

/** Dati del rilascio. */
export const ISSUE_PLACEHOLDERS = {
  luogo: 'Luogo del rilascio',
  data: 'Data del rilascio',
} as const;
export type IssuePlaceholder = keyof typeof ISSUE_PLACEHOLDERS;

export const TEMPLATE_FIELD_TYPES = ['testo', 'testo_lungo', 'data', 'scelta', 'numero'] as const;
export type TemplateFieldType = (typeof TEMPLATE_FIELD_TYPES)[number];

/** Un campo che il medico compila al rilascio: nel testo è `{{campo.chiave}}`. */
export interface TemplateField {
  key: string;
  label: string;
  type: TemplateFieldType;
  required: boolean;
  /** Valori ammessi, per il tipo «scelta». */
  options?: string[];
  /** Spiegazione sotto il campo. */
  help?: string;
  /** Lunghezza massima del testo. */
  max?: number;
  /**
   * Per una scelta: si stampa come nel modello cartaceo, una casella per valore con la X su quello
   * scelto («[X] No   [ ] Pregressa   [ ] In atto»), invece del solo valore (D158).
   */
  boxes?: boolean;
  /**
   * Il campo vale solo con questo valore di una scelta (D321): per esempio «Se sì, quali» dopo un
   * «SI». Altrimenti resta vuoto e sullo schermo non si vede; «required» vale solo quando si vede.
   */
  onlyWhen?: FieldCondition;
  /** Il campo diventa obbligatorio con questo valore di una scelta (D321). */
  requiredWhen?: FieldCondition;
  /**
   * Il riquadro in cui il campo si mostra, con questo titolo, insieme ai campi dopo con lo stesso
   * riquadro (D458): per esempio le righe di una tabella del modulo, una per dispositivo.
   */
  group?: string;
  /** Per una data: non può essere prima della data di un altro campo (D321). */
  notBefore?: string;
  /** Per una data: non può essere dopo la data del rilascio (D321). */
  notAfterIssue?: boolean;
}

/** Una condizione su un campo di tipo «scelta»: il suo valore. */
export interface TemplateCondition {
  field: string;
  value: string;
}

/**
 * La condizione di un campo: un valore di una scelta, o uno di più valori (D458), per esempio le
 * classi di gravità in cui un dispositivo si può prescrivere.
 */
export type FieldCondition = TemplateCondition | { field: string; values: string[] };

/** I valori con cui una condizione vale. */
export const conditionValues = (c: FieldCondition): string[] =>
  'values' in c ? c.values : [c.value];

/** Se la condizione vale con il valore della scelta. */
export const conditionHolds = (c: FieldCondition, value: string) =>
  conditionValues(c).includes(value);

/** I valori della condizione come si scrivono nei messaggi: «Grave» o «Gravissima». */
export function conditionText(c: FieldCondition): string {
  const v = conditionValues(c).map((x) => `«${x}»`);
  return v.length > 1 ? `${v.slice(0, -1).join(', ')} o ${v[v.length - 1]}` : (v[0] ?? '');
}

/**
 * Un testo da scrivere nei campi del modulo ufficiale (D321): uno o più campi di testo del PDF,
 * nell'ordine. Un testo lungo continua nel campo dopo, come sulle righe del modulo di carta.
 */
export interface OfficialFormText {
  /** Come si chiama nei messaggi: la parola del modulo («Residente in»). */
  label: string;
  /** I nomi dei campi di testo nel PDF, nell'ordine delle righe; vuoto con `spots`. */
  fields: string[];
  /** Per un modulo senza campi (D452): l'inizio di ogni riga, al posto dei campi. */
  spots?: OfficialFormSpot[];
  /** Il testo, con i segnaposto. */
  value: string;
  /** Si può lasciare vuoto: se mancano i dati della cartella, il rilascio non si ferma. */
  optional?: boolean;
  /**
   * Le date come le formatta il modulo nei suoi campi: «GG/MM/AA». Il testo è una data sola, da un
   * segnaposto di data.
   */
  dateFormat?: 'GG/MM/AA';
}

/** Le caselle del modulo da segnare quando una scelta ha un certo valore (D321). */
export interface OfficialFormMark {
  when: TemplateCondition;
  /** Nome del campo del PDF (pulsante di scelta o casella) e nome dello stato «segnato». */
  boxes: { field: string; state: string }[];
  /**
   * Per un modulo senza campi (D452): il centro delle caselle da segnare con una X, al posto di
   * `boxes`. Vuoto vuol dire che quel valore non segna niente (per esempio «No»).
   */
  spots?: OfficialFormSpot[];
}

/**
 * Un punto di un modulo senza campi da compilare, come una scansione (D452): la pagina, da 1, e
 * x e y in punti PDF dal basso a sinistra. Per un testo è l'inizio della riga di base e `width` lo
 * spazio della riga; per una casella è il centro.
 */
export interface OfficialFormSpot {
  page: number;
  x: number;
  y: number;
  width?: number;
  /** Per un testo: la misura più grande del carattere, per le righe basse di una tabella (D458). */
  size?: number;
}

/**
 * Modulo ufficiale di un ente (D321): il certificato si stampa sul PDF dell'ente, compilato nei suoi
 * campi, invece che con l'impaginazione del programma. Il file è nella cartella dei modelli, con
 * l'impronta: un file diverso ferma l'avvio.
 */
export interface OfficialForm {
  /**
   * Il file del modulo, relativo alla cartella dei modelli: «moduli/….pdf»; per il modulo di una
   * regione, nel suo pacchetto: «regions/<chiave>/moduli/….pdf» (D452).
   */
  file: string;
  /**
   * Le pagine del file che si stampano, da 1, in ordine; tutte se manca. Per i moduli con pagine
   * che non vanno allegate, come gli strumenti del medico (D452).
   */
  pages?: number[];
  /** Impronta SHA-256 del file, in esadecimale. */
  sha256: string;
  texts: OfficialFormText[];
  marks: OfficialFormMark[];
}

/** La fonte di un modello ufficiale. */
export interface TemplateSource {
  /** Atto, con articolo o allegato: «DM Salute 24/4/2013, allegato C». */
  act: string;
  /** Pubblicazione: «GU n. 169 del 20/7/2013». */
  publication?: string;
  url: string;
  /** Quando il testo è stato confrontato con la fonte (AAAA-MM-GG). */
  checkedOn: string;
  note?: string;
}

export interface CertificateTemplate {
  /** Chiave stabile: lettere minuscole, cifre e trattini. */
  key: string;
  title: string;
  /** Versione: la data dell'atto da cui viene il testo (AAAA-MM-GG). */
  version: string;
  /** I modelli ufficiali e quelli proposti hanno la fonte; quelli dello studio no. */
  official: boolean;
  source: TemplateSource | null;
  /** Validità del certificato in mesi, se l'atto la fissa. */
  validityMonths: number | null;
  /** Note per il medico, non stampate: che cosa chiede l'atto prima del rilascio. */
  forDoctor: string[];
  fields: TemplateField[];
  /** Paragrafi del testo, con i segnaposto. */
  body: string[];
  /** Riga sotto lo spazio della firma. */
  signature: string;
  /*
   * Struttura comune a tutti i modelli (D158): intestazione, titolo, riferimento normativo, testo,
   * note, luogo e data, firme. Le parti qui sotto sono facoltative.
   */
  /** Riferimento normativo sotto il titolo; per i modelli ufficiali, per difetto l'atto della fonte. */
  reference?: string;
  /** Note del modello, stampate dopo il testo in corpo più piccolo (senza segnaposto). */
  notes?: string[];
  /** Parola davanti a luogo e data; per difetto «Luogo e data:», vuota per non scriverla. */
  placeDateLabel?: string;
  /** Altre firme, a sinistra di quella del medico: per esempio «In fede, il dichiarante». */
  otherSignatures?: string[];
  /**
   * Modello proposto (D160): per un certificato senza modello ufficiale, il testo lo scriviamo noi
   * dai requisiti di legge della fonte. Qui c'è che cosa resta da verificare; mai sugli ufficiali.
   */
  proposal?: string;
  /**
   * Modulo ufficiale dell'ente da compilare (D321): solo per i modelli ufficiali. Il testo
   * (`body`) allora è vuoto: il testo è quello del modulo.
   */
  officialForm?: OfficialForm;
}

/** I segnaposto di un testo: `{{paziente.cognome}}`, `{{campo.data_ecg}}`. */
const PLACEHOLDER = /\{\{\s*([a-z]+)\.([a-z0-9_]+)\s*\}\}/g;

export function placeholdersOf(text: string): { group: string; key: string }[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => ({ group: m[1]!, key: m[2]! }));
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Una data AAAA-MM-GG di un giorno che esiste: Date.parse accetta il 30 febbraio. */
const realDate = (v: string) => {
  if (!ISO_DATE.test(v)) return false;
  const ms = Date.parse(`${v}T12:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === v;
};
const KEY = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FIELD_KEY = /^[a-z][a-z0-9_]*$/;

/** Che cosa non va in un modello; vuoto se è usabile. */
export function templateIssues(t: CertificateTemplate): string[] {
  const out: string[] = [];
  // La chiave dei modelli dello studio la genera il programma; quella degli ufficiali è il nome del file.
  if ((t.official || t.proposal) && !KEY.test(t.key))
    out.push(`Chiave del modello non valida: «${t.key}»`);
  if (!t.title.trim()) out.push('Il modello non ha un titolo');
  if (!realDate(t.version)) out.push('Versione del modello: serve la data AAAA-MM-GG');
  if (t.officialForm) {
    // Sul modulo dell'ente il testo è quello del modulo: il modello non ne ha uno suo (D321).
    if (t.body.length) out.push('Un modello sul modulo ufficiale non ha un testo suo');
    if (!t.official) out.push('Il modulo ufficiale di un ente è solo dei modelli ufficiali');
  } else if (!t.body.length || t.body.some((p) => !p.trim()))
    out.push('Il testo ha paragrafi vuoti');
  if (t.official && t.proposal !== undefined)
    out.push('Un modello ufficiale ha il testo dell’atto: non è un modello proposto');
  if (t.proposal !== undefined && !t.proposal.trim())
    out.push('Modello proposto: manca che cosa resta da verificare');
  if (t.official || t.proposal !== undefined) {
    if (!t.source)
      out.push(
        t.official
          ? 'Un modello ufficiale ha sempre la sua fonte'
          : 'Un modello proposto ha sempre la sua base di legge',
      );
    else {
      if (!t.source.act.trim()) out.push('Fonte: manca l’atto');
      if (!/^https:\/\//.test(t.source.url)) out.push('Fonte: serve l’indirizzo https dell’atto');
      if (!realDate(t.source.checkedOn))
        out.push('Fonte: manca la data del confronto con il testo');
    }
  }
  const fields = new Map<string, TemplateField>();
  for (const f of t.fields) {
    if (!FIELD_KEY.test(f.key)) out.push(`Campo con una chiave non valida: «${f.key}»`);
    if (fields.has(f.key)) out.push(`Campo ripetuto: «${f.key}»`);
    fields.set(f.key, f);
    if (f.type === 'scelta' && !f.options?.length)
      out.push(`Campo «${f.label}»: una scelta ha bisogno delle opzioni`);
  }
  const used = new Set<string>();
  const checkPlaceholders = (text: string) => {
    for (const p of placeholdersOf(text)) {
      if (p.group === 'campo') {
        used.add(p.key);
        if (!fields.has(p.key)) out.push(`Segnaposto di un campo che non c'è: {{campo.${p.key}}}`);
      } else if (
        !(p.group === 'paziente' && p.key in PATIENT_PLACEHOLDERS) &&
        !(p.group === 'medico' && p.key in DOCTOR_PLACEHOLDERS) &&
        !(p.group === 'rilascio' && p.key in ISSUE_PLACEHOLDERS)
      )
        out.push(`Segnaposto sconosciuto: {{${p.group}.${p.key}}}`);
    }
  };
  t.body.forEach(checkPlaceholders);
  // Una condizione è sempre su una scelta del modello, con uno dei suoi valori.
  const checkCondition = (f: TemplateField | null, c: FieldCondition, what: string) => {
    const other = fields.get(c.field);
    const values = conditionValues(c);
    if (
      !other ||
      other.type !== 'scelta' ||
      !values.length ||
      new Set(values).size !== values.length ||
      values.some((v) => !other.options?.includes(v))
    )
      out.push(`${what}: la condizione è su una scelta del modello, con uno dei suoi valori`);
    else if (f && other.key === f.key) out.push(`${what}: la condizione è su un altro campo`);
    else used.add(other.key);
  };
  const form = t.officialForm;
  if (form) {
    if (!/^(regions\/[a-z0-9-]+\/)?moduli\/[^/]+\.pdf$/.test(form.file))
      out.push('Modulo ufficiale: il file è un PDF della cartella «moduli»');
    if (
      form.pages &&
      (!form.pages.length ||
        form.pages.some(
          (n, i) => !Number.isInteger(n) || n < 1 || (i > 0 && n <= form.pages![i - 1]!),
        ))
    )
      out.push('Modulo ufficiale: le pagine da stampare sono numeri da 1, in ordine');
    const spot = (s: OfficialFormSpot, text: boolean) =>
      Number.isInteger(s.page) &&
      s.page >= 1 &&
      Number.isFinite(s.x) &&
      Number.isFinite(s.y) &&
      (!text || (s.width !== undefined && s.width > 0));
    if (!/^[0-9a-f]{64}$/.test(form.sha256))
      out.push('Modulo ufficiale: serve l’impronta SHA-256 del file');
    if (!form.texts.length) out.push('Modulo ufficiale: mancano i campi da compilare');
    const pdfFields = new Set<string>();
    for (const x of form.texts) {
      if (!x.label.trim()) out.push('Modulo ufficiale: un campo da compilare non ha il nome');
      if (x.spots !== undefined) {
        if (x.fields.length || !x.spots.length || !x.value.trim())
          out.push(
            `Modulo ufficiale, «${x.label}»: servono i punti del PDF, senza campi, e il testo`,
          );
        if (x.spots.some((s) => !spot(s, true)))
          out.push(`Modulo ufficiale, «${x.label}»: un punto non ha pagina, posizione e larghezza`);
      } else if (!x.fields.length || !x.value.trim())
        out.push(`Modulo ufficiale, «${x.label}»: servono i campi del PDF e il testo`);
      for (const name of x.fields) {
        if (pdfFields.has(name))
          out.push(`Modulo ufficiale: il campo del PDF «${name}» è ripetuto`);
        pdfFields.add(name);
      }
      checkPlaceholders(x.value);
      if (x.dateFormat) {
        // Una data sola, da un segnaposto di data: si riscrive nel formato del modulo.
        const only = placeholdersOf(x.value);
        const p = only[0];
        const isDate =
          only.length === 1 &&
          x.value.trim() === `{{${p!.group}.${p!.key}}}` &&
          ((p!.group === 'paziente' && p!.key === 'nato_il') ||
            (p!.group === 'rilascio' && p!.key === 'data') ||
            (p!.group === 'campo' && fields.get(p!.key)?.type === 'data'));
        if (!isDate)
          out.push(`Modulo ufficiale, «${x.label}»: il formato della data è per una data sola`);
      }
    }
    const marked = new Map<string, Set<string>>();
    for (const m of form.marks) {
      checkCondition(null, m.when, `Modulo ufficiale, caselle di «${m.when.field}»`);
      if (m.spots !== undefined) {
        // Un modulo senza campi: i punti delle caselle; nessun punto, il valore non segna niente.
        if (m.boxes.length || m.spots.some((s) => !spot(s, false)))
          out.push(`Modulo ufficiale, caselle di «${m.when.field}»: servono i punti, senza campi`);
      } else if (!m.boxes.length || m.boxes.some((b) => !b.field.trim() || !b.state.trim()))
        out.push(`Modulo ufficiale, caselle di «${m.when.field}»: servono il campo e lo stato`);
      const values = marked.get(m.when.field) ?? new Set<string>();
      values.add(m.when.value);
      marked.set(m.when.field, values);
    }
    // Ogni valore di una scelta segnata sul modulo ha le sue caselle: altrimenti non si stamperebbe.
    for (const [key, values] of marked)
      for (const o of fields.get(key)?.options ?? [])
        if (!values.has(o))
          out.push(`Modulo ufficiale: il valore «${o}» di «${key}» non segna nessuna casella`);
  }
  // I campi di un riquadro stanno uno dopo l'altro: il riquadro si mostra una volta (D458).
  const closed = new Set<string>();
  t.fields.forEach((f, i) => {
    const before = t.fields[i - 1]?.group;
    if (f.group !== undefined && !f.group.trim())
      out.push(`Campo «${f.label}»: il riquadro ha un titolo`);
    if (before !== undefined && before !== f.group) closed.add(before);
    if (f.group !== undefined && closed.has(f.group))
      out.push(`Campo «${f.label}»: i campi del riquadro «${f.group}» stanno uno dopo l’altro`);
  });
  for (const f of t.fields) {
    if (f.onlyWhen) checkCondition(f, f.onlyWhen, `Campo «${f.label}»`);
    if (f.requiredWhen) checkCondition(f, f.requiredWhen, `Campo «${f.label}»`);
    if ((f.notBefore !== undefined || f.notAfterIssue) && f.type !== 'data')
      out.push(`Campo «${f.label}»: i limiti di data sono per le date`);
    if (f.notBefore !== undefined) {
      const other = fields.get(f.notBefore);
      if (!other || other.type !== 'data' || other.key === f.key)
        out.push(`Campo «${f.label}»: «non prima di» vuole un’altra data del modello`);
    }
  }
  for (const k of fields.keys())
    if (!used.has(k)) out.push(`Campo «${k}» dichiarato ma non usato nel testo`);
  for (const f of t.fields)
    if (f.boxes && f.type !== 'scelta')
      out.push(`Campo «${f.label}»: le caselle sono per le scelte`);
  if (t.notes?.some((n) => !n.trim())) out.push('Le note hanno righe vuote');
  if (t.notes?.some((n) => placeholdersOf(n).length))
    out.push('Le note non hanno segnaposto: sono uguali in ogni certificato');
  if (t.otherSignatures?.some((n) => !n.trim())) out.push('Una delle altre firme è vuota');
  return out;
}

/** Il riferimento normativo stampato sotto il titolo (D158). */
export function referenceOf(t: CertificateTemplate): string | null {
  if (t.reference?.trim()) return t.reference.trim();
  if (!t.source) return null;
  return t.source.publication ? `${t.source.act} (${t.source.publication})` : t.source.act;
}

/** Il valore di una scelta stampato con le caselle del modello cartaceo. */
export function boxesOf(options: readonly string[], value: string): string {
  return options.map((o) => `[${o === value ? 'X' : ' '}] ${o}`).join('   ');
}

/** Le parti del certificato oltre al testo, come si stampano (D158). */
export interface FilledParts {
  reference: string | null;
  notes: string[];
  /** Riga di luogo e data; null se il testo li scrive già con i suoi segnaposto. */
  placeDate: string | null;
  otherSignatures: string[];
}

/**
 * Che cosa manca o non va nei valori dei campi; vuoto se vanno bene. Con la data del rilascio
 * (AAAA-MM-GG) si controllano anche le date che non possono essere dopo il rilascio.
 */
export function fieldIssues(
  t: CertificateTemplate,
  values: Record<string, string>,
  issuedOn?: string,
): string[] {
  const out: string[] = [];
  const value = (key: string) => (values[key] ?? '').trim();
  const labelOf = (key: string) => t.fields.find((f) => f.key === key)?.label ?? key;
  const holds = (c: FieldCondition | undefined) =>
    c !== undefined && conditionHolds(c, value(c.field));
  for (const f of t.fields) {
    const v = value(f.key);
    // Un campo che vale solo con una scelta (D321): con un'altra scelta resta vuoto.
    if (f.onlyWhen && !holds(f.onlyWhen)) {
      if (v)
        out.push(
          `${f.label}: si compila solo con ${conditionText(f.onlyWhen)} in «${labelOf(f.onlyWhen.field)}»`,
        );
      continue;
    }
    if (!v) {
      if (f.required) out.push(`${f.label}: da compilare`);
      else if (holds(f.requiredWhen))
        out.push(`${f.label}: da compilare con ${conditionText(f.requiredWhen!)}`);
      continue;
    }
    if (f.max && v.length > f.max) out.push(`${f.label}: al massimo ${f.max} caratteri`);
    if (f.type === 'data' && !realDate(v)) out.push(`${f.label}: non è una data`);
    if (f.type === 'numero' && !/^\d+([.,]\d+)?$/.test(v)) out.push(`${f.label}: non è un numero`);
    if (f.type === 'scelta' && !f.options?.includes(v))
      out.push(`${f.label}: scegli uno dei valori proposti`);
    if (f.type === 'data' && realDate(v)) {
      if (f.notAfterIssue && issuedOn && v > issuedOn)
        out.push(`${f.label}: non può essere dopo la data del rilascio`);
      const before = f.notBefore ? value(f.notBefore) : '';
      if (realDate(before) && v < before)
        out.push(`${f.label}: non può essere prima di «${labelOf(f.notBefore!)}»`);
    }
  }
  for (const k of Object.keys(values))
    if (!t.fields.some((f) => f.key === k)) out.push(`Campo sconosciuto: «${k}»`);
  return out;
}

export interface TemplateContext {
  patient: Record<PatientPlaceholder, string>;
  doctor: Record<DoctorPlaceholder, string>;
  issue: Record<IssuePlaceholder, string>;
}

/** Data come la scrive un medico italiano: 2026-11-18 → 18/11/2026. */
export const italianDate = (iso: string) =>
  ISO_DATE.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso;

/** I testi con i segnaposto che devono avere i loro dati: il testo e i campi non facoltativi del modulo. */
const requiredTexts = (t: CertificateTemplate) => [
  ...t.body,
  ...(t.officialForm?.texts.filter((x) => !x.optional).map((x) => x.value) ?? []),
];

/** I dati della cartella o del profilo che servono al testo e mancano. */
export function missingData(t: CertificateTemplate, ctx: TemplateContext): string[] {
  const out = new Set<string>();
  for (const p of requiredTexts(t).flatMap(placeholdersOf)) {
    if (p.group === 'paziente' && !ctx.patient[p.key as PatientPlaceholder]?.trim())
      out.add(`Paziente: manca ${PATIENT_PLACEHOLDERS[p.key as PatientPlaceholder].toLowerCase()}`);
    if (p.group === 'medico' && !ctx.doctor[p.key as DoctorPlaceholder]?.trim())
      out.add(`Medico: manca ${DOCTOR_PLACEHOLDERS[p.key as DoctorPlaceholder].toLowerCase()}`);
    if (p.group === 'rilascio' && !ctx.issue[p.key as IssuePlaceholder]?.trim())
      out.add(`Rilascio: manca ${ISSUE_PLACEHOLDERS[p.key as IssuePlaceholder].toLowerCase()}`);
  }
  return [...out];
}

/**
 * Se il certificato chiede il luogo del rilascio: la riga comune «Luogo e data» lo stampa sempre,
 * il testo o il modulo ufficiale solo se hanno il segnaposto (D321).
 */
export function usesPlace(t: CertificateTemplate): boolean {
  const texts = [...t.body, ...(t.officialForm?.texts.map((x) => x.value) ?? [])];
  const all = texts.flatMap(placeholdersOf);
  if (all.some((p) => p.group === 'rilascio' && p.key === 'luogo')) return true;
  if (t.officialForm) return false;
  return !all.some((p) => p.group === 'rilascio');
}

/** Il valore di un segnaposto; le scelte con le caselle, solo dove si chiede (nel testo). */
function placeholderValue(
  t: CertificateTemplate,
  ctx: TemplateContext,
  values: Record<string, string>,
  boxes: boolean,
) {
  const field = new Map(t.fields.map((f) => [f.key, f]));
  return (group: string, key: string): string => {
    if (group === 'paziente') return ctx.patient[key as PatientPlaceholder] ?? '';
    if (group === 'medico') return ctx.doctor[key as DoctorPlaceholder] ?? '';
    if (group === 'rilascio') return ctx.issue[key as IssuePlaceholder] ?? '';
    const v = (values[key] ?? '').trim();
    const f = field.get(key);
    if (f?.type === 'data') return italianDate(v);
    if (boxes && f?.type === 'scelta' && f.boxes && f.options) return boxesOf(f.options, v);
    return v;
  };
}

/**
 * Il testo del certificato, con i segnaposto sostituiti. Le date dei campi si scrivono in italiano.
 * Si chiama dopo aver controllato i valori (`fieldIssues`) e i dati (`missingData`).
 */
export function fillTemplate(
  t: CertificateTemplate,
  ctx: TemplateContext,
  values: Record<string, string>,
): { title: string; paragraphs: string[] } & FilledParts {
  const value = placeholderValue(t, ctx, values, true);
  const writesPlaceDate = t.body.some((p) => placeholdersOf(p).some((x) => x.group === 'rilascio'));
  const label = t.placeDateLabel ?? 'Luogo e data:';
  return {
    title: t.title,
    paragraphs: t.body.map((p) =>
      p.replace(PLACEHOLDER, (_m, group: string, key: string) => value(group, key)),
    ),
    reference: referenceOf(t),
    notes: t.notes ?? [],
    placeDate: writesPlaceDate
      ? null
      : `${label ? `${label} ` : ''}${ctx.issue.luogo}, ${ctx.issue.data}`,
    otherSignatures: t.otherSignatures ?? [],
  };
}

/** Un testo del modulo ufficiale compilato, da scrivere nei suoi campi del PDF. */
export interface FilledFormText {
  label: string;
  fields: string[];
  spots?: OfficialFormSpot[];
  text: string;
}

/** Una casella del modulo ufficiale da segnare. */
export interface FilledFormBox {
  field: string;
  state: string;
}

/**
 * Il modulo ufficiale come è stato rilasciato (D321): il file con la sua impronta, il testo di ogni
 * campo del PDF con la dimensione del carattere, le caselle segnate. Si conserva così, e la
 * ristampa è uguale anche se poi cambia il modo di impaginare.
 */
export interface IssuedOfficialForm {
  file: string;
  sha256: string;
  texts: { field: string; text: string; size: number }[];
  boxes: FilledFormBox[];
  /** Modulo senza campi (D452): i testi scritti nei loro punti, e le caselle segnate con la X. */
  placed?: { spot: OfficialFormSpot; text: string; size: number }[];
  marks?: OfficialFormSpot[];
  pages?: number[];
}

/** 18/11/2026 → 18/11/26, come le date dei campi del modulo («GG/MM/AA»). */
const shortYear = (date: string) => date.replace(/^(\d{2}\/\d{2}\/)\d{2}(\d{2})$/, '$1$2');

/**
 * Il modulo ufficiale compilato (D321): i testi con i segnaposto sostituiti e le caselle da segnare
 * per le scelte fatte. Si chiama dopo aver controllato i valori e i dati, come `fillTemplate`.
 */
export function fillOfficialForm(
  t: CertificateTemplate,
  ctx: TemplateContext,
  values: Record<string, string>,
): { texts: FilledFormText[]; boxes: FilledFormBox[]; marks: OfficialFormSpot[] } {
  const form = t.officialForm;
  if (!form) throw new Error(`Il modello ${t.key} non ha un modulo ufficiale`);
  const value = placeholderValue(t, ctx, values, false);
  const texts = form.texts.map((x) => {
    const text = x.value.replace(PLACEHOLDER, (_m, group: string, key: string) =>
      value(group, key),
    );
    return {
      label: x.label,
      fields: x.fields,
      ...(x.spots ? { spots: x.spots } : {}),
      text: x.dateFormat === 'GG/MM/AA' ? shortYear(text.trim()) : text.trim(),
    };
  });
  const boxes: FilledFormBox[] = [];
  const marks: OfficialFormSpot[] = [];
  const same = (a: OfficialFormSpot, b: OfficialFormSpot) =>
    a.page === b.page && a.x === b.x && a.y === b.y;
  for (const m of form.marks)
    if ((values[m.when.field] ?? '').trim() === m.when.value) {
      for (const b of m.boxes)
        if (!boxes.some((x) => x.field === b.field && x.state === b.state)) boxes.push(b);
      for (const s of m.spots ?? []) if (!marks.some((x) => same(x, s))) marks.push(s);
    }
  return { texts, boxes, marks };
}

/* Impaginazione scelta dal medico -------------------------------------------------------------- */

/** Caratteri dei documenti stampati: i caratteri standard del PDF, senza licenze da rispettare. */
export const PRINT_FONTS = {
  sans: 'Senza grazie (Helvetica)',
  serif: 'Con grazie (Times)',
  mono: 'A spaziatura fissa (Courier)',
} as const;
export type PrintFont = keyof typeof PRINT_FONTS;

export const PRINT_LIMITS = {
  fontSize: { min: 9, max: 14 },
  marginMm: { min: 10, max: 40 },
  headerLines: 6,
  headerLineLength: 100,
} as const;

export interface PrintLayout {
  font: PrintFont;
  fontSize: number;
  /** Intestazione: righe in alto, una per riga. */
  header: string[];
  headerAlign: 'left' | 'center';
  marginMm: number;
  /** Luogo proposto per «luogo e data». */
  place: string;
  /** Testo del timbro, stampato sotto lo spazio della firma. */
  stamp: string;
}

export const DEFAULT_PRINT_LAYOUT: PrintLayout = {
  font: 'sans',
  fontSize: 11,
  header: [],
  headerAlign: 'left',
  marginMm: 20,
  place: '',
  stamp: '',
};

/** Che cosa non va in un'impaginazione; vuoto se va bene. */
export function layoutIssues(l: PrintLayout): string[] {
  const out: string[] = [];
  if (!(l.font in PRINT_FONTS)) out.push('Carattere: scegli uno di quelli proposti');
  const { fontSize, marginMm, headerLines, headerLineLength } = PRINT_LIMITS;
  if (!Number.isInteger(l.fontSize) || l.fontSize < fontSize.min || l.fontSize > fontSize.max)
    out.push(`Dimensione del testo: da ${fontSize.min} a ${fontSize.max} punti`);
  if (!Number.isInteger(l.marginMm) || l.marginMm < marginMm.min || l.marginMm > marginMm.max)
    out.push(`Margini: da ${marginMm.min} a ${marginMm.max} mm`);
  if (l.header.length > headerLines) out.push(`Intestazione: al massimo ${headerLines} righe`);
  if (l.header.some((r) => r.length > headerLineLength))
    out.push(`Intestazione: al massimo ${headerLineLength} caratteri per riga`);
  return out;
}
