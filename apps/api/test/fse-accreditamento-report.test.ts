import { accreditationCases } from '@mmg/integrations/accreditamento';
import { readXlsx } from '@mmg/reference';
import { describe, expect, it } from 'vitest';
import { CHECKLIST_ANSWERS } from '../src/fse/accreditation/answers';
import {
  dataJson,
  reportChecklist,
  reportRows,
  submissionDir,
  type ReportIdentity,
} from '../src/fse/accreditation/report';

/** Report-checklist e data.json della fase 1 dell'accreditamento FSE 2.0 (D305). */
const data = accreditationCases();
const who: ReportIdentity = {
  vendorName: 'Fornitore di prova',
  applicationId: 'PROGRAMMA-PROVA',
  vendor: 'FORNITORE DI PROVA',
  version: '1.0.0',
};
// I valori ammessi del motivo (foglio «LISTA VALORI» della checklist 9.1.1).
const RATIONALES = [
  'Campo/sezione non gestito/a in modo strutturato dall’applicativo',
  'Campo obbligatorio',
  'Campo valorizzato di default',
  'Campo valorizzato in automatico tramite dati recuperati da servizi esterni',
  'Campo valorizzabile tramite selezione da un set di valori ammessi',
  'L’applicativo effettua controlli preventivi sul dato inserito',
  'Altro (specificare)',
];
const col = (name: string) => data.columns.indexOf(name);

describe('risposte del programma alla checklist (D305)', () => {
  it('una risposta per ognuno dei casi del Profilo, e nessuna in più', () => {
    expect(
      Object.keys(CHECKLIST_ANSWERS)
        .map(Number)
        .sort((a, b) => a - b),
    ).toEqual(data.cases.map((c) => c.id).sort((a, b) => a - b));
  });

  it('il caso 476, obbligatorio al primo accreditamento, è applicabile; i motivi sono quelli ammessi', () => {
    expect(CHECKLIST_ANSWERS[476]!.applicable).toBe(true);
    for (const [id, a] of Object.entries(CHECKLIST_ANSWERS)) {
      if (a.applicable) continue;
      expect(RATIONALES, id).toContain(a.rationale);
      // «Altro» vuole la spiegazione nella sua colonna.
      if (a.rationale === 'Altro (specificare)') expect(a.other, id).toBeTruthy();
    }
  });
});

describe('report-checklist.xlsx (D305)', () => {
  const rows = reportRows(data, who);
  const cases = rows.slice(9);

  it('le righe 2–5 con fornitore e programma, l’intestazione della checklist alla riga 9', () => {
    expect(rows[1]).toEqual(['NOME FORNITORE:', '', 'Fornitore di prova']);
    expect(rows[2]![2]).toBe('subject_application_id: PROGRAMMA-PROVA');
    expect(rows[3]![2]).toBe('subject_application_vendor: FORNITORE DI PROVA');
    expect(rows[4]![2]).toBe('subject_application_version: 1.0.0');
    expect(rows[8]).toEqual(data.columns);
    expect(cases.map((r) => Number(r[col('ID')]))).toEqual(data.cases.map((c) => c.id));
  });

  it('data, timestamp, traceID e workflowInstanceID vuoti: li dà solo il Gateway di prova', () => {
    for (const r of cases)
      for (const name of ['DATA ESECUZIONE', 'TIMESTAMP', 'TRACEID', 'WORKFLOWINSTANCEID'])
        expect(r[col(name)], `${r[0]} ${name}`).toBe('');
  });

  it('un caso non applicabile ha solo il motivo; il timeout dice come si gestisce l’errore', () => {
    const errorColumns = data.columns
      .map((h, i) => [h, i] as const)
      .filter(([h]) => /^(ERRORE|MESSAGGIO|GESTITO|PRESENTE CODA|INVIO MANUALE|GESTIONE)/.test(h))
      .map(([, i]) => i);
    expect(errorColumns).toHaveLength(7);
    for (const r of cases.filter((x) => x[col("APPLICABILITA'")] === 'NO')) {
      expect(r[col("RAZIONALE DI APPLICABILITA'")], r[0]).not.toBe('');
      for (const i of errorColumns) expect(r[i], `${r[0]} ${data.columns[i]}`).toBe('');
    }
    const timeout = cases.find((r) => r[col('ID')] === '46')!;
    expect(timeout[col("APPLICABILITA'")]).toBe('SI');
    for (const i of errorColumns) expect(timeout[i], data.columns[i]).not.toBe('');
  });

  it('il file si rilegge uguale', () => {
    const back = readXlsx(reportChecklist(data, who), { sheet: 'TestCases' }).rows;
    const trim = (r: string[]) => {
      const out = [...r];
      while (out.length && out.at(-1) === '') out.pop();
      return out;
    };
    expect(back.map(trim)).toEqual(rows.map(trim));
  });
});

describe('data.json e cartella di consegna (D305)', () => {
  it('un risultato per ogni caso applicabile, con i campi del Gateway vuoti', () => {
    const d = dataJson(data, who);
    expect(d).toMatchObject({
      appVendor: 'FORNITORE DI PROVA',
      appID: 'PROGRAMMA-PROVA',
      appVersion: '1.0.0',
    });
    // Il 477 è applicabile da quando il Profilo ha tutte le sezioni (D309).
    expect(d.results).toEqual([
      { id: 46, ts: '', traceId: '', workflowInstanceId: '' },
      { id: 476, ts: '', traceId: '', workflowInstanceId: '' },
      { id: 477, ts: '', traceId: '', workflowInstanceId: '' },
    ]);
  });

  it('cartella: spazi in trattini bassi, i caratteri fuori da [a-zA-Z0-9._-] omessi', () => {
    expect(submissionDir('A1#111 FORNITORE', who)).toBe(
      'GATEWAY/A1111_FORNITORE/FORNITORE_DI_PROVA/PROGRAMMA-PROVA/1.0.0',
    );
  });
});
