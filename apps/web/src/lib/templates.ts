/** Modelli dei certificati e impaginazione del medico (tappa 13). */
import { useApi } from './useApi';

export interface TemplateField {
  key: string;
  label: string;
  type: 'testo' | 'testo_lungo' | 'data' | 'scelta' | 'numero';
  required: boolean;
  options?: string[];
  help?: string;
  max?: number;
  /** Scelta stampata con le caselle del modello cartaceo: sullo schermo, una riga di pulsanti. */
  boxes?: boolean;
  /** Il campo vale solo con questo valore di una scelta: altrimenti non si vede (D321). */
  onlyWhen?: FieldCondition;
  /** Il campo diventa obbligatorio con questo valore di una scelta (D321). */
  requiredWhen?: FieldCondition;
  /** Il riquadro, con il suo titolo, in cui il campo si mostra con i campi dopo (D458). */
  group?: string;
  /** Per una data: non prima della data di un altro campo (D321). */
  notBefore?: string;
  /** Per una data: non dopo il rilascio (D321). */
  notAfterIssue?: boolean;
}

export interface TemplateCondition {
  field: string;
  value: string;
}

/** La condizione di un campo: un valore di una scelta, o uno di più valori (D458). */
export type FieldCondition = TemplateCondition | { field: string; values: string[] };

const conditionValues = (c: FieldCondition) => ('values' in c ? c.values : [c.value]);

const holds = (c: FieldCondition, values: Record<string, string>) =>
  conditionValues(c).includes(values[c.field] ?? '');

/** I valori della condizione come si scrivono: «Grave» o «Gravissima». */
export function conditionText(c: FieldCondition): string {
  const v = conditionValues(c).map((x) => `«${x}»`);
  return v.length > 1 ? `${v.slice(0, -1).join(', ')} o ${v[v.length - 1]}` : (v[0] ?? '');
}

export interface TemplateSource {
  act: string;
  publication?: string;
  url: string;
  checkedOn: string;
  note?: string;
}

export interface Template {
  chiave: string;
  titolo: string;
  ufficiale: boolean;
  /** Modello proposto (D160): che cosa resta da verificare; null per gli altri. */
  proposto?: string | null;
  versione: string;
  fonte: TemplateSource | null;
  validitaMesi: number | null;
  perIlMedico: string[];
  campi: TemplateField[];
  testo: string[];
  firma: string;
  /** Si stampa sul modulo ufficiale dell'ente, compilato dal programma (D321). */
  moduloUfficiale?: boolean;
  /** Il certificato stampa il luogo del rilascio: per il modulo di un ente può non servire. */
  chiedeLuogo?: boolean;
  /** Solo per i modelli dello studio. */
  id?: string;
}

export interface Catalog {
  ufficiali: Template[];
  studio: Template[];
  puoGestire: boolean;
}

export function useTemplates() {
  return useApi<Catalog>('/api/modelli');
}

export interface Layout {
  carattere: 'sans' | 'serif' | 'mono';
  dimensione: number;
  intestazione: string[];
  allineamento: 'left' | 'center';
  margini: number;
  luogo: string;
  timbro: string;
}

export const FONT_LABELS: Record<Layout['carattere'], string> = {
  sans: 'Senza grazie (Helvetica)',
  serif: 'Con grazie (Times)',
  mono: 'A spaziatura fissa (Courier)',
};

/** Segnaposto che il programma riempie da solo, con il loro nome. */
export const PLACEHOLDERS: { code: string; label: string }[] = [
  { code: '{{paziente.cognome}}', label: 'Cognome del paziente' },
  { code: '{{paziente.nome}}', label: 'Nome del paziente' },
  { code: '{{paziente.sesso}}', label: 'Sesso' },
  { code: '{{paziente.nato_a}}', label: 'Comune di nascita' },
  { code: '{{paziente.nato_il}}', label: 'Data di nascita' },
  { code: '{{paziente.codice_fiscale}}', label: 'Codice fiscale' },
  { code: '{{paziente.residenza}}', label: 'Residenza' },
  { code: '{{paziente.provincia_nascita}}', label: 'Provincia di nascita' },
  { code: '{{paziente.comune_residenza}}', label: 'Comune di residenza' },
  { code: '{{paziente.provincia_residenza}}', label: 'Provincia di residenza' },
  { code: '{{paziente.indirizzo}}', label: 'Indirizzo di residenza' },
  { code: '{{paziente.numero_civico}}', label: 'Numero civico' },
  { code: '{{paziente.cap}}', label: 'CAP di residenza' },
  { code: '{{paziente.telefono}}', label: 'Telefono' },
  { code: '{{paziente.email}}', label: 'Email' },
  { code: '{{medico.nome_cognome}}', label: 'Nome e cognome del medico' },
  { code: '{{medico.codice_fiscale}}', label: 'Codice fiscale del medico' },
  { code: '{{medico.codice_regionale}}', label: 'Codice regionale del medico' },
  { code: '{{medico.timbro}}', label: 'Testo del timbro del medico' },
  { code: '{{rilascio.luogo}}', label: 'Luogo del rilascio' },
  { code: '{{rilascio.data}}', label: 'Data del rilascio' },
  { code: '{{campo.testo}}', label: 'Testo scritto al rilascio' },
];

export interface IssuedCertificate {
  id: string;
  modello: string;
  titolo: string;
  versione: string;
  ufficiale: boolean;
  fonte: TemplateSource | null;
  campi: { key: string; label: string; value: string }[];
  rilasciatoIl: string;
  validoFinoAl: string | null;
  annullatoIl: string | null;
  motivoAnnullamento: string | null;
  /** Stampato sul modulo ufficiale dell'ente (D321). */
  moduloUfficiale?: boolean;
}

/** Se un campo si vede: quelli che valgono solo con una scelta, solo con quella scelta (D321). */
export const fieldShown = (f: TemplateField, values: Record<string, string>) =>
  !f.onlyWhen || holds(f.onlyWhen, values);

/** Se un campo è obbligatorio adesso: sempre, o con la scelta che lo rende obbligatorio. */
export const fieldRequired = (f: TemplateField, values: Record<string, string>) =>
  f.required || (!!f.requiredWhen && holds(f.requiredWhen, values));

/**
 * I campi in fila, con quelli di uno stesso riquadro insieme (D458): un riquadro si mostra una volta,
 * con i suoi campi che si vedono.
 */
export function fieldRuns(fields: TemplateField[]): { group?: string; fields: TemplateField[] }[] {
  const out: { group?: string; fields: TemplateField[] }[] = [];
  for (const f of fields) {
    const last = out[out.length - 1];
    if (f.group !== undefined && last?.group === f.group) last.fields.push(f);
    else out.push({ group: f.group, fields: [f] });
  }
  return out;
}

/**
 * I valori da mandare: senza quelli dei campi che non si vedono più, perché è cambiata la scelta da
 * cui dipendono (D321).
 */
export function shownValues(fields: TemplateField[], values: Record<string, string>) {
  const out: Record<string, string> = {};
  for (const f of fields)
    if (fieldShown(f, values) && values[f.key] !== undefined) out[f.key] = values[f.key]!;
  return out;
}

/** Il testo di un modello dello studio: paragrafi separati da una riga vuota. */
export const paragraphsOf = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
