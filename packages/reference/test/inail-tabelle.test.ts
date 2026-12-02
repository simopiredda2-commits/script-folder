import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  convertCell,
  excelSerialDate,
  extractRecords,
  KINDS,
  loadMappings,
  type Mapping,
  mappingsForSyncFile,
  missingFields,
  parseMappings,
  pendingColumns,
  readTable,
} from '../src';

/**
 * Tabelle di decodifica del certificato di infortunio dell'INAIL (D318): un file con i comuni, le
 * ASL e i CAP in tre fogli, uno con le nazioni. I file d'esempio hanno i fogli, le intestazioni e
 * alcune righe dei file veri (fixtures/banche-dati/genera.py).
 */
const ROOT = join(import.meta.dirname, '..', '..', '..');
const DOCS = join(ROOT, 'fixtures', 'banche-dati', 'sito', 'inail', 'documenti');
const COMUNI_FILE = join(
  DOCS,
  'modulistica-assicurazione',
  '2026',
  '04',
  '20260522-Comuni-ASL-Sedi Inail-CAP.xlsx',
);
const NAZIONI_FILE = join(DOCS, '2022', '02', '20210611-Nazioni-Cittadinanze,0.xlsx');
const COMUNI_KEY = 'Comuni-ASL-Sedi_Inail-CAP.xlsx';
const repo = loadMappings();
const bytes = (path: string) => new Uint8Array(readFileSync(path));
const sheetMapping = (id: string): Mapping =>
  [
    ...mappingsForSyncFile(repo, 'inail_comuni', COMUNI_KEY),
    ...mappingsForSyncFile(repo, 'inail_nazioni', 'Nazioni-Cittadinanze.xlsx'),
  ].find((m) => m.id === id)!;
const read = (id: string, file = COMUNI_FILE) => {
  const m = sheetMapping(id);
  return extractRecords(m, readTable(bytes(file), file, m.foglio));
};

describe('tabelle INAIL del certificato di infortunio (D318)', () => {
  it('un file con tre fogli ha tre mappature; le nazioni un file a parte', () => {
    const comuni = mappingsForSyncFile(repo, 'inail_comuni', COMUNI_KEY);
    expect(comuni.map((m) => [m.id, m.tipo, m.foglio])).toEqual([
      ['inail-comuni', 'inail_comuni', 'COMUNI'],
      ['inail-asl', 'inail_asl', 'ISTAT_ASL'],
      ['inail-cap', 'inail_cap', 'SEDI_INAIL_CAP'],
    ]);
    const nazioni = mappingsForSyncFile(repo, 'inail_nazioni', 'Nazioni-Cittadinanze.xlsx');
    expect(nazioni.map((m) => [m.id, m.foglio])).toEqual([
      ['inail-nazioni', 'Nazioni e cittadinanza'],
    ]);
    for (const m of [...comuni, ...nazioni]) {
      expect(missingFields(m), m.id).toEqual([]);
      expect(pendingColumns(m), m.id).toEqual([]);
      // La pagina dell'INAIL non dichiara una cadenza: nessuna soglia d'età.
      expect(m.vecchiaDopoGiorni, m.id).toBeNull();
    }
  });

  it('comuni: il foglio per nome, i cessati con il loro periodo, le date di Excel come giornate', () => {
    // Il primo foglio è la copertina: senza il nome del foglio le colonne non si trovano.
    const m = sheetMapping('inail-comuni');
    expect(
      extractRecords(m, readTable(bytes(COMUNI_FILE), COMUNI_FILE)).missingColumns,
    ).not.toEqual([]);
    const out = read('inail-comuni');
    expect(out.problems).toEqual([]);
    expect(out.headerLine).toBe(1);
    expect(out.records).toHaveLength(9);
    // Come nel file vero, i comuni della Sardegna passati alle province nuove hanno date di Excel.
    expect(out.excelDates).toEqual({ validFrom: 2, validTo: 1 });
    expect(out.records.filter((r) => r.name === 'ASSEMINI')).toEqual([
      {
        provinceAbbr: 'CA',
        istatCode: '092003',
        name: 'ASSEMINI',
        cadastralCode: 'A474',
        validFrom: '1974-08-20',
        validTo: '2025-12-31',
        status: 'I',
      },
      {
        provinceAbbr: 'CA',
        istatCode: '118002',
        name: 'ASSEMINI',
        cadastralCode: 'A474',
        validFrom: '2026-01-01',
        validTo: null,
        status: 'A',
      },
    ]);
    // Lo stesso codice ISTAT con il nome di prima: il periodo dice quale valeva alla nascita.
    expect(out.records.filter((r) => r.istatCode === '084001').map((r) => r.name)).toEqual([
      'AGRIGENTO',
      'GIRGENTI',
    ]);
    expect(out.records.find((r) => r.name === 'GIRGENTI')).toMatchObject({
      validFrom: '1861-03-17',
      validTo: '1927-07-26',
      status: 'I',
    });
  });

  it('ASL e CAP: Roma con tre ASL, un comune con più CAP, gli zeri davanti restano', () => {
    const asl = read('inail-asl');
    expect(asl.problems).toEqual([]);
    expect(asl.records).toHaveLength(8);
    expect(asl.records.filter((r) => r.name === 'ROMA').map((r) => [r.aslCode, r.aslName])).toEqual(
      [
        ['RM203', 'ROMA 3'],
        ['RM201', 'ROMA 1'],
        ['RM202', 'ROMA 2'],
      ],
    );
    // L'intestazione vera è «Denominazione ASL » con uno spazio in fondo.
    expect(asl.records.find((r) => r.name === 'TORINO')).toMatchObject({
      aslCode: 'TO301',
      aslName: "ASL CITTA' DI TORINO",
    });
    const cap = read('inail-cap');
    expect(cap.problems).toEqual([]);
    expect(cap.records).toHaveLength(9);
    expect(cap.records.filter((r) => r.name === 'TORINO').map((r) => r.postalCode)).toEqual([
      '10121',
      '10122',
      '10156',
    ]);
    expect(cap.records.find((r) => r.name === 'ARMUNGIA')).toMatchObject({
      postalCode: '09040',
      branchCode: '42100',
      branchName: 'CAGLIARI',
    });
  });

  it('nazioni: l’intestazione alla seconda riga, sotto il titolo; il codice vale per la cittadinanza', () => {
    const out = read('inail-nazioni', NAZIONI_FILE);
    expect(out.problems).toEqual([]);
    expect(out.headerLine).toBe(2);
    expect(out.records).toHaveLength(7);
    expect(out.records.filter((r) => String(r.code).startsWith('W'))).toEqual([
      { code: 'W002', nation: '(NESSUNA)', citizenship: 'APOLIDE' },
      { code: 'W001', nation: 'ITALIA', citizenship: 'ITALIANA' },
    ]);
  });

  it('date di Excel: solo numeri interi dal 1/3/1900, e solo nei campi che la mappatura dichiara', () => {
    expect(excelSerialDate('46023')).toBe('2026-01-01');
    expect(excelSerialDate('46022')).toBe('2025-12-31');
    expect(excelSerialDate('61')).toBe('1900-03-01');
    // Il 60 è il 29/2/1900 di Excel, che non esiste: prima del 61 nessun numero si legge.
    expect(excelSerialDate('60')).toBeNull();
    expect(excelSerialDate('2958465')).toBe('9999-12-31');
    for (const bad of ['2958466', '46023.5', '-46023', '', '27/07/1927', '4,6e4']) {
      expect(excelSerialDate(bad), bad).toBeNull();
    }
    const m = sheetMapping('inail-comuni');
    const rows = [
      Object.values(m.colonne) as string[],
      ['CA', '118001', 'ARMUNGIA', 'A419', '46023', '', 'A'],
    ];
    expect(extractRecords(m, rows).records[0]).toMatchObject({
      validFrom: '2026-01-01',
      validTo: null,
    });
    // Senza dateExcel il numero resta un valore fuori forma: il file non entrerebbe.
    expect(extractRecords({ ...m, dateExcel: [] }, rows).problems).toEqual([
      { line: 2, field: 'validFrom', problem: '«46023» non è una data (GG/MM/AAAA)' },
    ]);
  });

  it('foglio e dateExcel nella mappatura: un foglio che c’è, campi data del tipo', () => {
    const base = {
      id: 'prova',
      titolo: 'prova',
      tipo: 'inail_comuni',
      origine: 'sync',
      fonte: 'f',
      chiave: 'k',
      colonne: { istatCode: 'ISTAT', name: 'Comune' },
      vecchiaDopoGiorni: null,
    };
    expect(() =>
      parseMappings({ versione: '1', mappature: [{ ...base, dateExcel: ['name'] }] }),
    ).toThrow(/il campo name non è una data/);
    expect(() =>
      parseMappings({ versione: '1', mappature: [{ ...base, dateExcel: ['nessuno'] }] }),
    ).toThrow(/non ha il campo nessuno/);
    expect(() => parseMappings({ versione: '1', mappature: [{ ...base, foglio: '' }] })).toThrow();
    expect(() => readTable(bytes(COMUNI_FILE), COMUNI_FILE, 'COMUNI_2027')).toThrow(
      /foglio «COMUNI_2027» non trovato/,
    );
    expect(() => readTable(new TextEncoder().encode('a;b\n1;2\n'), 'x.csv', 'COMUNI')).toThrow(
      /un file \.csv non ha fogli/,
    );
  });

  it('forma dei codici: ISTAT, Belfiore, stato, ASL, CAP e nazione', () => {
    const c = KINDS.inail_comuni.fields;
    expect(convertCell(c.istatCode, '001272')).toEqual({ value: '001272' });
    expect(convertCell(c.istatCode, '1272')).toHaveProperty('problem');
    expect(convertCell(c.cadastralCode, 'L219')).toEqual({ value: 'L219' });
    expect(convertCell(c.cadastralCode, 'l219')).toHaveProperty('problem');
    expect(convertCell(c.status, 'A')).toEqual({ value: 'A' });
    expect(convertCell(c.status, 'C')).toHaveProperty('problem');
    expect(convertCell(c.validFrom, '')).toEqual({ problem: 'valore mancante' });
    expect(convertCell(c.validTo, '')).toEqual({ value: null });
    expect(convertCell(KINDS.inail_asl.fields.aslCode, 'RM201')).toEqual({ value: 'RM201' });
    expect(convertCell(KINDS.inail_asl.fields.aslCode, 'RM2010')).toHaveProperty('problem');
    expect(convertCell(KINDS.inail_cap.fields.postalCode, '09040')).toEqual({ value: '09040' });
    expect(convertCell(KINDS.inail_cap.fields.postalCode, '9040')).toHaveProperty('problem');
    expect(convertCell(KINDS.inail_nazioni.fields.code, 'Z404')).toEqual({ value: 'Z404' });
    expect(convertCell(KINDS.inail_nazioni.fields.code, 'ITA')).toHaveProperty('problem');
  });
});
