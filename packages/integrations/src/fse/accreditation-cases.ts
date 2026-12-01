/**
 * I casi del Profilo Sanitario Sintetico della checklist dell'accreditamento al Gateway FSE 2.0
 * (fase 1, D305), con le sezioni che i casi OK richiedono e i codici fiscali fittizi ammessi.
 *
 * `accreditamento/casi-pss.json` lo scrive `apps/api/src/fse/accreditation/cases-cli.ts` dai file del repository pubblico del Ministero
 * `ministero-salute/it-fse-accreditamento-v2` (commit e impronte nel file): la checklist, il foglio
 * dei casi OK del Profilo e l'elenco dei codici fiscali. Così le prove girano senza quel
 * repository, e quando il Ministero cambia la checklist si rigenera e si vede che cosa cambia.
 */

import { readFileSync } from 'node:fs';

export type CaseOutcome = 'OK' | 'KO';

export interface AccreditationCase {
  /** Identificativo del caso nella checklist (colonna ID). */
  id: number;
  service: string;
  documentType: string;
  /** Nome del caso, per esempio «VALIDAZIONE_CDA2_PSS_CT23». */
  name: string;
  description: string;
  expected: CaseOutcome;
}

export interface RequiredSection {
  /** Nome della sezione nel foglio dei casi OK (attributo ID dell'esempio). */
  label: string;
  /** Codice LOINC (o della guida italiana) del `code` della sezione. */
  code: string;
}

export interface SourceFile {
  file: string;
  sha256: string;
  bytes: number;
}

export interface AccreditationCases {
  source: {
    repository: string;
    commit: string;
    checklist: SourceFile & { version: string };
    okCases: SourceFile;
    whitelist: SourceFile;
  };
  /** Codici fiscali fittizi della lista del Ministero: solo questi nelle chiamate di prova. */
  fiscalCodes: string[];
  /** Le intestazioni delle colonne del foglio TestCases, come nella checklist. */
  columns: string[];
  cases: AccreditationCase[];
  /** Sezioni obbligatorie per ogni caso OK, per identificativo del caso. */
  requiredSections: Record<string, RequiredSection[]>;
}

export const CASES_FILE = new URL('../../accreditamento/casi-pss.json', import.meta.url);

let cached: AccreditationCases | null = null;

export function accreditationCases(): AccreditationCases {
  cached ??= JSON.parse(readFileSync(CASES_FILE, 'utf8')) as AccreditationCases;
  return cached;
}

/** Numero del caso nei documenti del Ministero («CT23»), dal nome del caso. */
export function documentCaseNumber(name: string): number | null {
  const m = /_CT(\d+)(?:_KO)?$/.exec(name);
  return m ? Number(m[1]) : null;
}
