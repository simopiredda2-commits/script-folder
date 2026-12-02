import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  extractRecords,
  findTranscriptions,
  icd10Covers,
  indexOccupationalDiseases,
  listOfCode,
  loadMappings,
  mappingForTranscription,
  type OccupationalDiseaseRow,
  occupationalDiseasesByCode,
  readTable,
  searchOccupationalDiseases,
  TRANSCRIPTIONS_DIR,
} from '../src';

/**
 * Elenco delle malattie dell'art. 139 (DM 15 novembre 2023, D320): la trascrizione dalla Gazzetta,
 * da controllare prima dell'uso (A8), letta con la sua mappatura e i controlli dei campi.
 */
const sheet = findTranscriptions(TRANSCRIPTIONS_DIR).found.find(
  (f) => f.path === 'malattie-professionali/dm-2023-11-15-elenco-art-139.json',
)!;
const table = readTable(readFileSync(sheet.csvPath), 'dm-2023-11-15-elenco-art-139.csv');
const { records, problems, missingColumns } = extractRecords(
  mappingForTranscription(loadMappings(), 'malattie_professionali')!,
  table,
);
const text = (v: string | number | boolean | null | undefined) =>
  v === null || v === undefined || v === '' ? null : String(v);
const rows: OccupationalDiseaseRow[] = records.map((r) => ({
  list: String(r.list),
  group: String(r.group),
  groupTitle: String(r.groupTitle),
  agentNumber: String(r.agentNumber),
  agent: text(r.agent),
  work: text(r.work),
  section: text(r.section),
  heading: text(r.heading),
  disease: text(r.disease),
  code: String(r.code),
  printedCode: text(r.printedCode),
  icd10: text(r.icd10),
  position: Number(r.position),
  transcriptionNote: text(r.transcriptionNote),
  decreeNote: text(r.decreeNote),
}));
const index = indexOccupationalDiseases(rows);
const byCode = (code: string) => occupationalDiseasesByCode(index, code);

describe('elenco delle malattie dell’art. 139: la trascrizione del DM 15/11/2023 (D320)', () => {
  it('una scheda intera, da controllare, dalla pubblicazione in Gazzetta', () => {
    expect(sheet.sheet).toMatchObject({
      tipo: 'malattie_professionali',
      serie: 'dm-elenco-art-139',
      in_vigore_dal: '2024-01-13',
      controllato_da: null,
    });
    expect(sheet.sheet.solo_modifiche ?? false).toBe(false);
  });

  it('380 malattie, tutte con i campi in forma, nell’ordine della Gazzetta', () => {
    expect(missingColumns).toEqual([]);
    expect(problems).toEqual([]);
    expect(rows).toHaveLength(380);
    expect(rows.map((r) => r.position)).toEqual(rows.map((_, i) => i + 1));
    const perGroup = Object.fromEntries(
      [...new Set(rows.map((r) => `${r.list}.${r.group}`))].map((k) => [
        k,
        rows.filter((r) => `${r.list}.${r.group}` === k).length,
      ]),
    );
    // Nessun gruppo 3 in nessuna lista: la Gazzetta non lo stampa.
    expect(perGroup).toEqual({
      'I.1': 131,
      'I.2': 28,
      'I.4': 23,
      'I.5': 6,
      'I.6': 72,
      'II.1': 7,
      'II.2': 8,
      'II.6': 62,
      'II.7': 2,
      'III.1': 4,
      'III.2': 2,
      'III.6': 35,
    });
  });

  it('il codice dice lista, gruppo e agente della riga, salvo i due stampati diversi', () => {
    const different = rows.filter(
      (r) => !r.code.startsWith(`${r.list}.${r.group}.${r.agentNumber}.`),
    );
    expect(different.map((r) => [r.code, r.disease])).toEqual([
      ['II.6.43.', 'TUMORE DEL POLMONE'],
      ['I.6.14.', 'SARCOMA DEI TESSUTI MOLLI'],
      ['I.6.14.', 'LINFOMA NON HODGKIN'],
    ]);
    for (const r of different) expect(r.transcriptionNote).toMatch(/diverso da lista, gruppo/);
    expect(listOfCode('III.6.10.01.')).toBe('III');
    expect(listOfCode('1.6.30')).toBeNull();
  });

  it('i codici non stampati sono composti e detti; lo stampato resta accanto', () => {
    const composed = rows.filter((r) => r.printedCode === null);
    expect(composed.map((r) => r.code)).toEqual([
      ...Array<string>(3).fill('I.1.26.'),
      ...Array<string>(7).fill('I.1.27.'),
      'I.1.52.',
      'I.6.15.',
    ]);
    for (const r of composed) expect(r.transcriptionNote).toMatch(/codice non stampato/);
    const vescica = byCode('I.6.30.').find((r) => r.disease === 'TUMORE MALIGNO DELLA VESCICA')!;
    expect(vescica).toMatchObject({ printedCode: '1.6.30', icd10: 'C67' });
    expect(byCode('I.1.25.')[0]).toMatchObject({ printedCode: 'I.1.25', icd10: 'J68.4' });
  });

  it('testi ricomposti: lavorazioni, titoli, sottotitoli, note del decreto', () => {
    const spalla = byCode('I.2.04.').filter((r) => r.heading?.includes('SPALLA'));
    expect(spalla.map((r) => r.disease)).toEqual([
      'TENDINOPATIA DEGENERATIVA DELLA CUFFIA DEI ROTATORI',
      'TENDINITE CALCIFICA (MORBO DI DUPLAY)',
      'BORSITE CRONICA',
    ]);
    expect(spalla[0]!.agent).toBeNull();
    expect(spalla[0]!.work).toMatch(/^Lavorazioni, svolte in modo abituale e sistematico/);
    expect(byCode('I.4.20.')[0]!.section).toBe(
      'AGENTI A PREVALENTE MECCANISMO IMMUNO-ALLERGICO CAUSA DI ASMA BRONCHIALE E ALVEOLITI',
    );
    expect(byCode('I.4.16.')[0]!.agent).toBe('COTONE');
    expect(byCode('I.1.55.')[0]!.agent).toMatch(/^ACIDI ORGANICI ALIFATICI, AROMATICI, TIO-ACIDI /);
    const ii7 = byCode('II.7.01.');
    expect(ii7).toHaveLength(2);
    expect(ii7[0]!.decreeNote?.split('\n')).toHaveLength(9);
    expect(ii7[0]!.heading).toBe('MALATTIE PSICHICHE E PSICOSOMATICHE:');
    // Malattia non stampata: resta vuota, con la nota; l'ICD-10 c'è.
    expect(byCode('III.6.13.')[0]).toMatchObject({ disease: null, icd10: 'C43' });
    expect(byCode('III.2.01.')[0]).toMatchObject({ icd10: null });
  });

  it('ricerca per parole in qualunque ordine, per codice e per ICD-10', () => {
    const spalla = searchOccupationalDiseases(index, 'spalla tendin', 50);
    expect(spalla.hits.map((r) => r.disease)).toContain(
      'TENDINOPATIA DEGENERATIVA DELLA CUFFIA DEI ROTATORI',
    );
    expect(searchOccupationalDiseases(index, 'I.2.04', 50).total).toBe(9);
    expect(searchOccupationalDiseases(index, 'iii.6.10', 50).total).toBe(18);
    // C90 scritto (I.6.30., II.6.32., II.6.38.) o dentro un intervallo (C82-C96, C00-C97); non
    // nelle leucemie C91-C95.
    const c90 = searchOccupationalDiseases(index, 'C90', 400).hits.map((r) => r.code);
    expect(c90).toEqual(expect.arrayContaining(['I.6.30.', 'II.6.32.', 'II.6.38.', 'III.6.11.']));
    expect(c90).not.toContain('II.6.41.');
    expect(icd10Covers('C82-C85 C90', 'C90.0')).toBe(true);
    expect(icd10Covers('M75', 'M75.1')).toBe(true);
    expect(icd10Covers('M75.1', 'M75')).toBe(true);
    expect(icd10Covers('C91-C95', 'C90')).toBe(false);
    expect(icd10Covers('C82-C96', 'C96.0')).toBe(true);
    expect(icd10Covers('C82-C96', 'C97')).toBe(false);
    expect(searchOccupationalDiseases(index, 'M75.1', 50).hits.map((r) => r.code)).toEqual([
      'I.2.04.',
    ]);
    const rumore = searchOccupationalDiseases(index, 'rumore', 50);
    expect(rumore.hits.map((r) => r.code)).toEqual(['I.2.01.', 'III.2.01.']);
    expect(searchOccupationalDiseases(index, 'rumore', 50, 'III').hits).toHaveLength(1);
    const limited = searchOccupationalDiseases(index, 'tumore', 5);
    expect(limited.hits).toHaveLength(5);
    expect(limited.total).toBeGreaterThan(5);
    expect(searchOccupationalDiseases(index, '  ', 5)).toEqual({ hits: [], total: 0 });
  });
});
