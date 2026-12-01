import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compareIcd10im,
  convertCell,
  type DataRecord,
  extractRecords,
  icd10imByCode,
  icd10imEquivalents,
  icd9Equivalents,
  type Icd10imRow,
  indexIcd10im,
  indexTranscoding,
  KINDS,
  loadMappings,
  mappingForSyncFile,
  matchingColumns,
  normalizeHeader,
  periodBounds,
  periodField,
  readTable,
  searchIcd10im,
  structureProblems,
  type TranscodingRow,
} from '../src';

/**
 * ICD-10-IM (D311): i due file d'esempio hanno le intestazioni dei file veri della versione gamma
 * 2.2 e righe inventate (fixtures/banche-dati/genera.py); i dati veri hanno la licenza
 * CC BY-NC-ND 4.0 e non entrano nel repository.
 */
const SITE = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'banche-dati', 'sito');
const repo = loadMappings();
const file = (name: string) => {
  const path = join(SITE, 'salute', 'files', name);
  return readTable(new Uint8Array(readFileSync(path)), path);
};
const listMapping = mappingForSyncFile(
  repo,
  'salute_nsis_class',
  'ElencoSist_ICD10IM_v.Esempio.xlsx',
)!;
const tableMapping = mappingForSyncFile(
  repo,
  'salute_nsis_class',
  'TabellaTranscod_ICD9CM-ICD10IM_v.Esempio.xlsx',
)!;
const list = extractRecords(listMapping, file('_ElencoSist_ICD10IM_v.Esempio.xlsx'));
const table = extractRecords(tableMapping, file('_TabellaTranscod_ICD9CM-ICD10IM_v.Esempio.xlsx'));

/** Le righe come le legge il servizio: il periodo nelle sue due date. */
const asRows = (records: DataRecord[]): Icd10imRow[] =>
  records.map((r) => {
    const { from, to } = periodBounds(String(r.validity));
    return {
      code: String(r.code),
      description: String(r.description),
      level: String(r.level),
      parentCode: (r.parentCode as string | null) ?? null,
      terminal: r.terminal === true,
      dagger: String(r.dagger),
      asterisk: r.asterisk === true,
      includedTerms: (r.includedTerms as string | null) ?? null,
      excludedTerms: (r.excludedTerms as string | null) ?? null,
      notes: (r.notes as string | null) ?? null,
      validFrom: from,
      validTo: to,
    };
  });
const asTranscoding = (records: DataRecord[]): TranscodingRow[] =>
  records.map((r) => {
    const { from, to } = periodBounds(String(r.validity));
    return {
      icd9Code: String(r.icd9Code),
      icd9Title: (r.icd9Title as string | null) ?? null,
      icd10Code: String(r.icd10Code),
      icd10Title: (r.icd10Title as string | null) ?? null,
      validFrom: from,
      validTo: to,
    };
  });

describe('ICD-10-IM: mappature e lettura dei file (D311)', () => {
  it('le chiavi dei file del Ministero portano alle due mappature, le patch a nessuna', () => {
    expect(listMapping.id).toBe('salute-icd10im-elenco');
    expect(tableMapping.id).toBe('salute-icd10im-transcodifica');
    // I nomi che sync dà ai file della versione gamma 2.2 (chiave_dataset).
    expect(
      mappingForSyncFile(repo, 'salute_nsis_class', 'ElencoSist_ICD10IM_v.Gamma2.2.xlsx')?.id,
    ).toBe('salute-icd10im-elenco');
    expect(
      mappingForSyncFile(
        repo,
        'salute_nsis_class',
        'TabellaTranscod_ICD9CM-ICD10IM_v.Gamma2.2.xlsx',
      )?.id,
    ).toBe('salute-icd10im-transcodifica');
    expect(
      mappingForSyncFile(repo, 'salute_nsis_class', 'Patch_ElencoSist_ICD10IM_Gamma_2.2vs2.1.xlsx'),
    ).toBeUndefined();
  });

  it('elenco sistematico: la riga del titolo sopra la tabella, i segni tradotti, il periodo', () => {
    expect(list.missingColumns).toEqual([]);
    expect(list.problems).toEqual([]);
    expect(list.headerLine).toBe(2);
    expect(list.records).toHaveLength(20);
    expect(list.records.find((r) => r.code === 'E11.3')).toEqual({
      identifier: '10IM-ESEMPIO-009',
      code: 'E11.3',
      description: 'Diabete mellito di tipo 2 con complicazioni oculari',
      level: 'cat 4',
      parentCode: 'E11',
      terminal: true,
      dagger: 'possibile',
      asterisk: false,
      includedTerms: null,
      excludedTerms: null,
      notes: 'Esempio di codice con la croce possibile.',
      validity: '2026-01-01/2030-12-31',
    });
    expect(list.records.find((r) => r.code === 'H36.0')).toMatchObject({
      terminal: true,
      dagger: 'no',
      asterisk: true,
    });
    expect(list.records.find((r) => r.code === 'IX')).toMatchObject({
      level: 'chapter',
      parentCode: 'I00-I99',
      terminal: false,
    });
    expect(structureProblems('diagnosi_icd10im', list.records)).toEqual([]);
  });

  it('tabella di transcodifica: la croce e l’asterisco restano sul codice', () => {
    expect(table.missingColumns).toEqual([]);
    expect(table.problems).toEqual([]);
    expect(table.records).toHaveLength(9);
    expect(table.records.filter((r) => r.icd9Code === '250.50').map((r) => r.icd10Code)).toEqual([
      'E11.3†',
      'H36.0*',
    ]);
    expect(table.records[0]).toEqual({
      identifier: '244.9E03.901012026',
      icd9Code: '244.9',
      icd9Title: 'Ipotiroidismo non specificato',
      icd10Code: 'E03.9',
      icd10Title: 'Ipotiroidismo senza altra indicazione',
      validity: '2026-01-01/2030-12-31',
    });
  });

  it('le intestazioni con la versione nel nome e senza spazi si riconoscono', () => {
    // Le due scritture lette l'1/12/2026: nella patch e, meno sicura, nel file intero.
    const variants = [
      [
        'Codice Identificativo',
        'Codice ICD-9-CM',
        'Titolo ICD-9-CM',
        'Codice ICD-10-IM, versione Gamma 2.1 potenziata',
        'Titolo ICD-10-IM, versione Gamma 2.1 potenziata',
        'Data di validità',
      ],
      [
        'PATCH',
        'Status',
        'Codice Identificativo',
        'CodiceICD-9-CM',
        'Titolo ICD-9-CM',
        'CodiceICD-10-IM,versioneGamma2.1',
        'Titolo ICD-10-IM, versione Gamma 2.1',
        'Data validità',
      ],
    ];
    for (const header of variants) {
      const row = header.map((h) =>
        /identificativo/i.test(h)
          ? '401.9I10.01012026'
          : /codice\s*icd-9/i.test(h)
            ? '401.9'
            : /codice\s*icd-10/i.test(h)
              ? 'I10'
              : /data/i.test(h)
                ? '01/01/2026 - 31/12/2026'
                : /titolo/i.test(h)
                  ? 'Titolo di prova'
                  : '0',
      );
      const out = extractRecords(tableMapping, [header, row]);
      expect(out.missingColumns, header.join(' | ')).toEqual([]);
      expect(out.records).toEqual([
        {
          identifier: '401.9I10.01012026',
          icd9Code: '401.9',
          icd9Title: 'Titolo di prova',
          icd10Code: 'I10',
          icd10Title: 'Titolo di prova',
          validity: '2026-01-01/2026-12-31',
        },
      ]);
    }
  });

  it('un’intestazione con l’asterisco che vale per due colonne non sceglie a caso', () => {
    const header = [
      'Codice Identificativo',
      'Codice ICD-9-CM',
      'Titolo ICD-9-CM',
      'Codice ICD-10-IM, versione Gamma 2.1',
      'Codice ICD-10-IM, versione Gamma 2.2',
      'Titolo ICD-10-IM',
      'Data di validità',
    ];
    const out = extractRecords(tableMapping, [header]);
    expect(out.records).toEqual([]);
    expect(out.missingColumns).toEqual(['Codice ICD-10-IM* (più colonne la ripetono)']);
  });

  it('confronto delle intestazioni: uguali senza asterisco, spazi liberi con l’asterisco', () => {
    const cells = ['codice', 'codice terminale 0 = no 1 = si', 'codici associati'].map(
      normalizeHeader,
    );
    expect(matchingColumns('Codice', cells)).toEqual([0]);
    expect(matchingColumns('Codice Terminale*', cells)).toEqual([1]);
    expect(matchingColumns('CodiceTerminale*', cells)).toEqual([1]);
    expect(matchingColumns('Codice Asterisco*', cells)).toEqual([]);
  });

  it('un segno che la mappatura non spiega resta com’è e il controllo del campo lo rifiuta', () => {
    const header = listMapping.colonne;
    const names = Object.values(header) as string[];
    const cells = names.map((h) => h.replace('*', ' 0 = no'));
    const value: Record<string, string> = {
      Identificativo: 'X1',
      Codice: 'E11.9',
      Titolo: 'Titolo di prova',
      Tipo: 'cat 4',
      Padre: 'E11',
    };
    const row = names.map((h) =>
      h.startsWith('Codice Daga')
        ? '3'
        : h.startsWith('Periodo')
          ? '01/01/2026 - 31/12/2026'
          : h.startsWith('Codice')
            ? (value[h] ?? '1')
            : (value[h] ?? ''),
    );
    const out = extractRecords(listMapping, [cells, row]);
    expect(out.missingColumns).toEqual([]);
    expect(out.problems).toEqual([
      {
        line: 2,
        field: 'dagger',
        problem: '«3» non ha la forma attesa («no», «esplicita» o «possibile»)',
      },
    ]);
  });

  it('il periodo: due date vere, la prima non dopo la seconda', () => {
    const spec = KINDS.diagnosi_icd10im.fields.validity;
    expect(convertCell(spec, '16/02/2026 - 31/12/2026')).toEqual({
      value: '2026-02-16/2026-12-31',
    });
    expect(convertCell(spec, '1/7/2026-31/12/2026')).toEqual({ value: '2026-07-01/2026-12-31' });
    expect(convertCell(spec, '31/02/2026 - 31/12/2026')).toEqual({
      problem: '«31/02/2026 - 31/12/2026» non è un periodo (GG/MM/AAAA - GG/MM/AAAA)',
    });
    expect(convertCell(spec, '01/01/2027 - 31/12/2026')).toEqual({
      problem: '«01/01/2027 - 31/12/2026»: il periodo finisce prima di cominciare',
    });
    expect(convertCell(spec, '01/01/2027')).toEqual({
      problem: '«01/01/2027» non è un periodo (GG/MM/AAAA - GG/MM/AAAA)',
    });
    expect(periodField('diagnosi_icd10im')).toBe('validity');
    expect(periodField('transcodifica_icd10im')).toBe('validity');
    expect(periodField('diagnosi')).toBeNull();
  });

  it('a una data vale una riga per codice: righe ripetute e periodi sovrapposti si fermano', () => {
    const row = (identifier: string, code: string, validity: string): DataRecord => ({
      identifier,
      code,
      validity,
    });
    expect(
      structureProblems('diagnosi_icd10im', [
        row('A', 'F55.10', '2026-02-16/2026-06-30'),
        row('B', 'F55.1', '2026-07-01/2026-12-31'),
        // Lo stesso codice in due periodi uno dopo l'altro va bene.
        row('C', 'E11.9', '2026-02-16/2026-06-30'),
        row('D', 'E11.9', '2026-07-01/2026-12-31'),
      ]),
    ).toEqual([]);
    expect(
      structureProblems('diagnosi_icd10im', [
        row('A', 'E11.9', '2026-02-16/2026-12-31'),
        row('B', 'E11.9', '2026-07-01/2027-12-31'),
        row('A', 'I10', '2026-02-16/2026-12-31'),
      ]),
    ).toEqual([
      { index: 2, field: 'identifier', problem: 'A: riga ripetuta' },
      {
        index: 1,
        field: 'validity',
        problem: 'E11.9: due righe valgono insieme fra il 2026-07-01 e il 2026-12-31',
      },
    ]);
  });
});

describe('ICD-10-IM: ricerca e transcodifica (D311)', () => {
  const index = indexIcd10im(asRows(list.records));
  const codes = (q: string, limit = 20) => searchIcd10im(index, q, limit).hits.map((h) => h.code);

  it('per parole in qualunque ordine; capitoli e blocchi non sono risultati', () => {
    expect(codes('tipo 2 diabete')).toEqual(['E11', 'E11.3', 'E11.9']);
    expect(codes('ipertensione')).toEqual(['I10']);
    // H36.0 ha «retinopatia» nel titolo: si trova per il titolo del padre, con meno punti.
    expect(codes('retina')).toEqual(['H36', 'H36.0']);
    // I termini inclusi contano.
    expect(codes('insulino dipendente')).toEqual(['E10', 'E11']);
    expect(codes('mixedema')).toEqual(['E03.9']);
    expect(codes('di')).toEqual([]);
  });

  it('per codice, con o senza punto, anche solo l’inizio', () => {
    expect(codes('e119')).toEqual(['E11.9']);
    expect(codes('E11')).toEqual(['E11', 'E11.3', 'E11.9']);
    expect(codes('I1')).toEqual(['I10']);
    expect(codes('IX')).toEqual([]);
  });

  it('la voce di un codice: categoria se non è terminale, con i padri', () => {
    expect(icd10imByCode(index, 'E11')!.category).toBe(true);
    const hit = icd10imByCode(index, 'e11.9')!;
    expect(hit.category).toBe(false);
    expect(hit.path.map((p) => p.code)).toEqual(['IV', 'E10-E14', 'E11']);
    expect(icd10imByCode(index, 'I10')!.path.map((p) => p.code)).toEqual(['IX', 'I10-I15']);
    expect(icd10imByCode(index, 'I10-I15')).toBeNull();
    expect(icd10imByCode(index, 'Z99.9')).toBeNull();
  });

  it('a parità di codice vale la riga che comincia più tardi', () => {
    const base = asRows(list.records).find((r) => r.code === 'E78.0')!;
    const later = { ...base, description: 'Titolo nuovo', validFrom: '2026-07-01' };
    const i = indexIcd10im([later, base]);
    expect(icd10imByCode(i, 'E78.0')!.description).toBe('Titolo nuovo');
  });

  it('ordine della classificazione: lettera, numero, poi i decimali come testo', () => {
    const sorted = ['I10', 'E11.9', 'E11', 'E11.10', 'E11.1', 'A00.0', 'IX', 'E10-E14'].sort(
      compareIcd10im,
    );
    expect(sorted).toEqual(['A00.0', 'E11', 'E11.1', 'E11.10', 'E11.9', 'I10', 'E10-E14', 'IX']);
  });

  it('transcodifica nei due sensi: più codici fra cui sceglie il medico', () => {
    const t = indexTranscoding(asTranscoding(table.records));
    expect(icd9Equivalents(t, 'I10')).toEqual([
      { code: '401.1', title: 'Ipertensione essenziale benigna' },
      { code: '401.9', title: 'Ipertensione essenziale non specificata' },
    ]);
    expect(icd9Equivalents(t, 'e119').map((e) => e.code)).toEqual(['250.00', '250.02']);
    expect(icd9Equivalents(t, 'H36.0')).toEqual([
      {
        code: '250.50',
        title:
          'Diabete tipo II o non specificato, non definito se controllato, con complicazioni oculari',
      },
    ]);
    expect(icd9Equivalents(t, 'Z99.9')).toEqual([]);
    expect(icd10imEquivalents(t, '250.50')).toEqual([
      {
        code: 'E11.3',
        mark: '†',
        title: 'Diabete mellito di tipo 2 con complicazioni oculari',
      },
      { code: 'H36.0', mark: '*', title: 'Retinopatia del diabete' },
    ]);
    expect(icd10imEquivalents(t, '4019').map((e) => e.code)).toEqual(['I10']);
  });
});
