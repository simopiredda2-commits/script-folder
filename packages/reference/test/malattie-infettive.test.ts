import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  extractRecords,
  findTranscriptions,
  icd9CodesOf,
  indexInfectiousDiseases,
  type InfectiousDiseaseRow,
  infectiousDiseaseByPremalCode,
  loadMappings,
  mappingForTranscription,
  readTable,
  searchInfectiousDiseases,
  TRANSCRIPTIONS_DIR,
} from '../src';

/**
 * Elenco delle malattie infettive sottoposte a sorveglianza (DM 7 agosto 2026, allegato A; D426),
 * con codice e allerta delle specifiche PREMAL v1.15: la trascrizione, da controllare prima
 * dell'uso (A8), letta con la sua mappatura e i controlli dei campi.
 */
const sheet = findTranscriptions(TRANSCRIPTIONS_DIR).found.find(
  (f) => f.path === 'malattie-infettive/dm-2026-08-07-allegato-a.json',
)!;
const table = readTable(readFileSync(sheet.csvPath), 'dm-2026-08-07-allegato-a.csv');
const { records, problems, missingColumns } = extractRecords(
  mappingForTranscription(loadMappings(), 'malattie_infettive')!,
  table,
);
const text = (v: string | number | boolean | null | undefined) =>
  v === null || v === undefined || v === '' ? null : String(v);
const num = (v: string | number | boolean | null | undefined) =>
  v === null || v === undefined || v === '' ? null : Number(v);
const rows: InfectiousDiseaseRow[] = records.map((r) => ({
  code: String(r.code),
  disease: String(r.disease),
  printedText: String(r.printedText),
  premalCode: String(r.premalCode),
  premalDisease: String(r.premalDisease),
  alert: r.alert === true,
  position: Number(r.position),
  pdfPage: num(r.pdfPage),
  specsPage: num(r.specsPage),
  transcriptionNote: text(r.transcriptionNote),
  decreeNote: text(r.decreeNote),
}));
const index = indexInfectiousDiseases(rows);
const premal = (code: string) => infectiousDiseaseByPremalCode(index, code);
const found = (q: string) => searchInfectiousDiseases(index, q, 100).hits.map((r) => r.premalCode);

describe('malattie infettive sottoposte a sorveglianza: la trascrizione del DM 7/8/2026 (D426)', () => {
  it('una scheda intera, da controllare, efficace dalla pubblicazione in Gazzetta', () => {
    expect(sheet.sheet).toMatchObject({
      tipo: 'malattie_infettive',
      serie: 'dm-premal-allegato-a',
      in_vigore_dal: '2026-10-29',
      controllato_da: null,
    });
    expect(sheet.sheet.solo_modifiche ?? false).toBe(false);
  });

  it('80 malattie con i campi in forma, nell’ordine della Gazzetta, sulle pagine 21-23', () => {
    expect(missingColumns).toEqual([]);
    expect(problems).toEqual([]);
    expect(rows).toHaveLength(80);
    expect(rows.map((r) => r.position)).toEqual(rows.map((_, i) => i + 1));
    // Le pagine dell'allegato: 32 righe, poi 34, poi 14.
    expect(rows.filter((r) => r.pdfPage === 21)).toHaveLength(32);
    expect(rows.filter((r) => r.pdfPage === 22)).toHaveLength(34);
    expect(rows.filter((r) => r.pdfPage === 23)).toHaveLength(14);
    expect(new Set(rows.map((r) => r.specsPage))).toEqual(new Set([142, 143, 144, 145, 146]));
    expect(rows[0]).toMatchObject({ code: '022', disease: 'ANTRACE', premalCode: '022' });
    expect(rows[79]).toMatchObject({ code: '000.0', premalCode: '0000', alert: false });
  });

  it('un codice PREMAL per riga, e il testo stampato comincia con il codice', () => {
    expect(new Set(rows.map((r) => r.premalCode)).size).toBe(80);
    for (const r of rows) {
      expect(r.printedText.startsWith(r.code.slice(0, 3)), r.printedText).toBe(true);
      expect(icd9CodesOf(r.code).length, r.code).toBeGreaterThan(0);
    }
    // Le cifre del codice PREMAL sono quelle di un codice ICD-9-CM della riga, tranne due: le
    // specifiche codificano 4880 l'influenza aviaria, che il decreto stampa 480.8, e 084 (la
    // categoria) la malaria, che il decreto stampa 084.0 – 084.6.
    const different = rows.filter(
      (r) =>
        !icd9CodesOf(r.code).some(
          (c) => c.replace('.', '') === r.premalCode.replace(/[A-Z]+$/, ''),
        ),
    );
    expect(different.map((r) => `${r.code} ${r.premalCode}`)).toEqual([
      '480.8 4880',
      '084.0 – 084.6 084',
    ]);
  });

  it('33 malattie generano allerta, dalla colonna «Allerta sanitaria» delle specifiche', () => {
    expect(rows.filter((r) => r.alert).map((r) => r.premalCode)).toEqual([
      '022',
      '0051',
      '001',
      '061',
      '032',
      '0701',
      '0663CH',
      '07889',
      '060',
      '0664',
      '0995',
      '07981',
      '00589',
      '4880',
      '030',
      '48284',
      '320',
      '0461',
      '0478',
      '031',
      '055',
      '020',
      '045',
      '071',
      '7710',
      '6475',
      '4803',
      '080',
      '011',
      '050',
      '0578',
      '0663ZI',
      '0663ZC',
    ]);
    expect(premal('07981')).toMatchObject({ disease: 'INFEZIONI DA HANTAVIRUS', alert: true });
    expect(premal('487')).toMatchObject({ disease: 'INFLUENZA', alert: false });
  });

  it('le celle stampate in modo irregolare, con la nota della trascrizione o del decreto', () => {
    expect(premal('00589')).toMatchObject({
      code: '008.45, 008.61, 008.62, 008.63, 008.67 – 005.0, 005.2, 005.4, 005.81, 005.89',
      disease: 'INFEZIONI, TOSSINFEZIONI DI ORIGINE ALIMENTARE',
      printedText:
        '008.45, 008.61, 008.62, 008.63, 008.67 INFEZIONI – 005.0, 005.2, 005.4, 005.81, 005.89, TOSSINFEZIONI DI ORIGINE ALIMENTARE',
    });
    expect(premal('00589')!.transcriptionNote).toMatch(/specifiche PREMAL/);
    expect(premal('07051')).toMatchObject({ code: '070.51 – 070.54', disease: 'EPATITE VIRALE C' });
    expect(premal('0000')!.decreeNote).toBe('(*) Codice provvisorio non ICD9-CM');
    // Chikungunya, zika e zika congenita: tutte 066.3 nel decreto, distinte nel PREMAL.
    expect(rows.filter((r) => r.code === '066.3').map((r) => r.premalCode)).toEqual([
      '0663CH',
      '0663ZI',
      '0663ZC',
    ]);
    expect(premal('08881')).toMatchObject({
      disease: 'BORRELIOSI',
      premalDisease: 'MALATTIA DI LYME (BORRELIOSI)',
    });
  });
});

describe('ricerca nell’elenco delle malattie infettive (D426)', () => {
  it('senza testo tutte, nell’ordine della Gazzetta; per parole, in qualunque ordine', () => {
    expect(searchInfectiousDiseases(index, '', 100).total).toBe(80);
    expect(searchInfectiousDiseases(index, '', 5).hits).toHaveLength(5);
    expect(found('epatite a')).toEqual(['0701']);
    expect(found('lyme')).toEqual(['08881']);
    expect(found('tossinf')).toEqual(['00589']);
    expect(found('virale febbre')).toEqual(['07889', '0664']);
    expect(found('morbillo vaiolo')).toEqual([]);
  });

  it('per codice ICD-9-CM o PREMAL, intero o in parte', () => {
    expect(found('070.1')).toEqual(['0701']);
    expect(found('066.3')).toEqual(['0663CH', '0663ZI', '0663ZC']);
    expect(found('0663zi')).toEqual(['0663ZI']);
    expect(found('017')).toEqual(['011']);
    expect(found('005')).toEqual(['0051', '00589']);
    expect(premal('9999')).toBeNull();
  });
});
