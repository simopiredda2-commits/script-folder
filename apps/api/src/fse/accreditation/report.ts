/**
 * I file dei risultati della fase 1 dell'accreditamento FSE 2.0 (D305), come li chiede il README
 * di `ministero-salute/it-fse-accreditamento-v2`:
 *
 * - `report-checklist.xlsx`: la checklist con i soli casi del Profilo, le righe 2–5 con fornitore
 *   e identificativi del programma, e per ogni caso applicabilità, motivo o gestione dell'errore;
 * - `data.json`: fornitore, programma, versione e un risultato per ogni caso applicabile.
 *
 * Data, timestamp, traceID e workflowInstanceID li dà solo il Gateway di prova, che non si chiama
 * (regola 7): restano vuoti. Il riepilogo delle prove locali sta in `riepilogo.md`, non nel report:
 * per un caso non applicabile la checklist vuole solo il motivo.
 */

import type { AccreditationCases, CaseRun } from '@mmg/integrations/accreditamento';
import { writeXlsx } from '@mmg/reference';
import { CHECKLIST_ANSWERS, type ChecklistAnswer } from './answers';

export interface ReportIdentity {
  /** Nome del fornitore (riga 2 della checklist). */
  vendorName: string;
  /** subject_application_id, subject_application_vendor, subject_application_version. */
  applicationId: string;
  vendor: string;
  version: string;
}

const yesNo = (b: boolean) => (b ? 'SI' : 'NO');

export function answerFor(id: number): ChecklistAnswer {
  const a = CHECKLIST_ANSWERS[id];
  if (!a) throw new Error(`Caso ${id}: manca la risposta del programma`);
  return a;
}

/** Le righe del foglio TestCases: le prime come nella checklist, poi un caso per riga. */
export function reportRows(data: AccreditationCases, who: ReportIdentity): string[][] {
  const col = (test: (h: string) => boolean, what: string) => {
    const i = data.columns.findIndex(test);
    if (i < 0) throw new Error(`Colonna «${what}» non trovata nella checklist`);
    return i;
  };
  const named = (name: string) => col((h) => h === name, name);
  const starting = (prefix: string) => col((h) => h.startsWith(prefix), prefix);
  const c = {
    id: named('ID'),
    service: named('SERVIZIO'),
    type: named('Tipo Documento'),
    name: named('NOME CASO TEST'),
    description: named('DESCRIZIONE CASO TEST'),
    applicable: named("APPLICABILITA'"),
    rationale: named("RAZIONALE DI APPLICABILITA'"),
    other: named("RAZIONALE DI APPLICABILITA' - ALTRO"),
    blocking: starting('ERRORE BLOCCANTE'),
    visible: starting('ERRORE VISIBILE A UTENTE'),
    message: named('MESSAGGIO DI ERRORE'),
    backoffice: starting('GESTITO IN BACKOFFICE'),
    retry: starting('PRESENTE CODA DI RETRY'),
    manual: starting('INVIO MANUALE'),
    handling: named('GESTIONE ERRORE'),
    expected: named('CASO OK / KO'),
  };
  const rows: string[][] = [
    [],
    ['NOME FORNITORE:', '', who.vendorName],
    ['IDENTIFICATIVI SOFTWARE', '', `subject_application_id: ${who.applicationId}`],
    ['', '', `subject_application_vendor: ${who.vendor}`],
    ['', '', `subject_application_version: ${who.version}`],
    [],
    [],
    [],
    [...data.columns],
  ];
  for (const k of data.cases) {
    const a = answerFor(k.id);
    const row = data.columns.map(() => '');
    row[c.id] = String(k.id);
    row[c.service] = k.service;
    row[c.type] = k.documentType;
    row[c.name] = k.name;
    row[c.description] = k.description;
    row[c.applicable] = yesNo(a.applicable);
    if (!a.applicable) {
      row[c.rationale] = a.rationale;
      if (a.other) row[c.other] = a.other;
    } else if (a.errorHandling) {
      const e = a.errorHandling;
      row[c.blocking] = yesNo(e.blocking);
      row[c.visible] = yesNo(e.visibleToUser);
      if (e.visibleToUser) row[c.message] = e.message;
      row[c.backoffice] = yesNo(e.backoffice);
      row[c.retry] = yesNo(e.retryQueue);
      row[c.manual] = yesNo(e.manualResend);
      row[c.handling] = e.handling;
    }
    row[c.expected] = k.expected;
    rows.push(row);
  }
  return rows;
}

export function reportChecklist(data: AccreditationCases, who: ReportIdentity): Uint8Array {
  return writeXlsx('TestCases', reportRows(data, who));
}

export interface DataJson {
  appVendor: string;
  appID: string;
  appVersion: string;
  results: { id: number; ts: string; traceId: string; workflowInstanceId: string }[];
}

/** `data.json`: un risultato per ogni caso applicabile, con i campi del Gateway vuoti. */
export function dataJson(data: AccreditationCases, who: ReportIdentity): DataJson {
  return {
    appVendor: who.vendor,
    appID: who.applicationId,
    appVersion: who.version,
    results: data.cases
      .filter((k) => answerFor(k.id).applicable)
      .map((k) => ({ id: k.id, ts: '', traceId: '', workflowInstanceId: '' })),
  };
}

/**
 * La cartella di consegna, `GATEWAY/{commonName auth}/{vendor}/{id}/{version}`: caratteri
 * [a-zA-Z0-9.-_], spazi in trattini bassi, gli altri omessi (README del Ministero).
 */
export function submissionDir(commonName: string, who: ReportIdentity): string {
  const clean = (s: string) => s.replaceAll(' ', '_').replace(/[^a-zA-Z0-9._-]/g, '');
  return ['GATEWAY', commonName, who.vendor, who.applicationId, who.version].map(clean).join('/');
}

/** Il riepilogo delle prove locali, in italiano: per chi prepara la fase 1 vera. */
export function summaryMarkdown(
  data: AccreditationCases,
  runs: CaseRun[],
  who: ReportIdentity,
  at: Date,
): string {
  const byId = new Map(runs.map((r) => [r.id, r]));
  const lines = [
    `# Accreditamento FSE 2.0, fase 1: prova in locale`,
    '',
    `Eseguita il ${at.toISOString()} con il simulatore del Gateway: il Gateway di prova non si chiama (regola 7).`,
    `Checklist ${data.source.checklist.version} del repository \`${data.source.repository}\`, commit \`${data.source.commit}\`.`,
    `Programma: \`${who.applicationId}\`, fornitore \`${who.vendor}\`, versione \`${who.version}\`.`,
    `Cartella di consegna: \`${submissionDir('{commonName auth}', who)}\` (il nome comune viene dal certificato di Sogei).`,
    '',
    '| ID | Caso | Atteso | Applicabile | Prova locale |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const k of data.cases) {
    const a = answerFor(k.id);
    const r = byId.get(k.id);
    const local = r ? `${r.passed ? 'come atteso' : 'da vedere'}: ${r.summary}` : 'non eseguita';
    const applicable = a.applicable ? 'SI' : `NO (${a.rationale})`;
    lines.push(
      `| ${k.id} | ${k.name} | ${k.expected} | ${applicable} | ${local.replaceAll('|', '/')} |`,
    );
  }
  lines.push('', '## Note sui casi', '');
  for (const k of data.cases) {
    const a = answerFor(k.id);
    const note = 'note' in a ? a.note : undefined;
    if (note) lines.push(`- **${k.id}**: ${note}`);
  }
  return `${lines.join('\n')}\n`;
}
