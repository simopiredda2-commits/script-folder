/**
 * Dizionari ufficiali del Fascicolo copiati in `fse-ufficiale/dizionari` (D131): per gli elenchi
 * da cui il medico sceglie (allergeni, organi mancanti) e per il controllo dei codici nel
 * simulatore del Gateway. I file sono CSV con colonne «version,code,description,release_date».
 */

import { readFileSync } from 'node:fs';

export const FSE_DICTIONARIES = {
  route: '2.16.840.1.113883.5.112',
  absentAllergies: '2.16.840.1.113883.11.22.9',
  absentMedications: '2.16.840.1.113883.11.22.15',
  absentProblems: '2.16.840.1.113883.11.22.17',
  allergens: '2.16.840.1.113883.2.9.77.22.11.2',
  familyObservation: '2.16.840.1.113883.2.9.77.22.11.9',
  chronicity: '2.16.840.1.113883.2.9.77.22.11.10',
  clinicalStatus: '2.16.840.1.113883.2.9.77.22.11.11',
  authorCode: '2.16.840.1.113883.2.9.77.22.11.13',
  motorCapacity: '2.16.840.1.113883.2.9.77.22.11.15',
  missingOrgans: '2.16.840.1.113883.2.9.77.22.11.17',
  actCode: '2.16.840.1.113883.5.4',
  intoleranceType: '2.16.840.1.113883.1.11.19700',
  observationValue: '2.16.840.1.113883.5.1063',
  roleCode: '2.16.840.1.113883.5.111',
  gender: '2.16.840.1.113883.5.1',
  confidentiality: '2.16.840.1.113883.5.25',
  /** Classificazione Nazionale dei Dispositivi medici (CND): protesi, impianti e ausili (D309). */
  devices: '2.16.840.1.113883.2.9.6.1.48',
  /** Tipi di visita e di ricovero (EncounterCode_PSSIT), tutti codici anche di ActCode (D309). */
  encounterTypes: '2.16.840.1.113883.2.9.77.22.11.14',
} as const;

/** Classificazione ICD-9-CM, diagnosi e procedure, come la scrive il Fascicolo. */
export const ICD9CM_SYSTEM = '2.16.840.1.113883.6.103';

/**
 * Nelle descrizioni dei dizionari del Ministero alcuni caratteri sono andati persi: `???` al posto
 * di un carattere di tre byte, `??` al posto di uno di due. Il file resta com'è; per mostrarle si
 * correggono i casi senza dubbi (D309), controllati sull'estrazione del manuale ICD-9-CM del
 * Ministero (545 descrizioni su 560 uguali; le altre differiscono solo per la punteggiatura):
 * - fra due spazi, il trattino («CONNETTORI ??? ALTRI»);
 * - fra due lettere, l'apostrofo («dell???anca»);
 * - in fondo a una parola maiuscola, la «À» («MOBILIT???»);
 * - in fondo a una parola, «più» e altrimenti la «à» («pi??», «cavit??»).
 * Il resto (le lettere greche di alcuni codici della CND) resta com'è.
 */
export function readableDescription(text: string): string {
  return text
    .replace(/ \?\?\? /g, ' – ')
    .replace(/(?<=\p{L})\?\?\? ?(?=\p{L})/gu, '’')
    .replace(/(?<=\p{Lu})\?\?\?(?![\p{L}?])/gu, 'À')
    .replace(/(?<!\p{L})([Pp])i\?\?(?![\p{L}?])/gu, '$1iù')
    .replace(/(?<=\p{L})\?\?(?![\p{L}?])/gu, 'à');
}

export interface DictionaryEntry {
  code: string;
  description: string;
}

/** Una riga CSV con i campi tra virgolette (come nei file del Ministero). */
function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const cache = new Map<string, DictionaryEntry[]>();

/** Le voci di un dizionario, senza doppioni (alcuni file ripetono un codice per versione). */
export function fseDictionary(oid: string): DictionaryEntry[] {
  const hit = cache.get(oid);
  if (hit) return hit;
  const text = readFileSync(
    new URL(`../../fse-ufficiale/dizionari/${oid}.csv`, import.meta.url),
    'utf8',
  );
  const seen = new Map<string, DictionaryEntry>();
  for (const line of text.split(/\r?\n/).slice(1)) {
    if (!line.trim()) continue;
    const [, code, description] = parseCsvLine(line);
    if (code && !seen.has(code))
      seen.set(code, { code, description: readableDescription(description ?? '') });
  }
  const entries = [...seen.values()];
  cache.set(oid, entries);
  return entries;
}

/** La voce del dizionario con quel codice, se c'è. */
export function fseDictionaryEntry(oid: string, code: string): DictionaryEntry | undefined {
  return fseDictionary(oid).find((e) => e.code === code);
}

let loinc: DictionaryEntry[] | undefined;

/** I codici LOINC che il programma scrive, dall'estratto del dizionario ufficiale. */
export function loincExtract(): DictionaryEntry[] {
  if (!loinc) {
    const text = readFileSync(
      new URL('../../fse-ufficiale/loinc/estratto.csv', import.meta.url),
      'utf8',
    );
    loinc = text
      .split(/\r?\n/)
      .slice(1)
      .filter((l) => l.trim())
      .map((l) => {
        const [, code, description] = parseCsvLine(l);
        return { code: code!, description: description ?? '' };
      });
  }
  return loinc;
}

let procedures: DictionaryEntry[] | undefined;

/**
 * Le procedure ICD-9-CM (D309): l'estratto del dizionario del Ministero con le sole righe delle
 * procedure (`fse-ufficiale/icd9cm/procedure.csv`). Le diagnosi vengono dal catalogo (D186).
 */
export function icd9Procedures(): DictionaryEntry[] {
  if (!procedures) {
    const text = readFileSync(
      new URL('../../fse-ufficiale/icd9cm/procedure.csv', import.meta.url),
      'utf8',
    );
    procedures = text
      .split(/\r?\n/)
      .slice(1)
      .filter((l) => l.trim())
      .map((l) => {
        const [, code, description] = parseCsvLine(l);
        return { code: code!, description: readableDescription(description ?? '') };
      });
  }
  return procedures;
}

/** Il testo per la ricerca: minuscole, senza accenti e senza segni. */
const searchable = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .trim();

/**
 * Cerca in un dizionario: il codice che comincia con quello scritto, o la descrizione che contiene
 * tutte le parole, in qualunque ordine. Al più `limit` voci, nell'ordine dei codici.
 */
export function searchDictionary(
  entries: readonly DictionaryEntry[],
  query: string,
  limit = 30,
): DictionaryEntry[] {
  const q = searchable(query);
  if (!q) return [];
  const words = q.split(' ');
  const code = query.trim().toUpperCase();
  return entries
    .filter(
      (e) =>
        e.code.toUpperCase().startsWith(code) ||
        words.every((w) => searchable(e.description).includes(w)),
    )
    .slice(0, limit);
}
