import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyChanges,
  extractRecords,
  findTranscriptions,
  loadMappings,
  mappingForTranscription,
  parseChanges,
  readTable,
  TRANSCRIPTIONS_DIR,
} from '../src';

/**
 * L'indice alfabetico delle malattie e dei traumatismi della versione italiana 2007 (D455), letto
 * dal PDF del manuale con scripts/icd9cm-indice.py. Che cosa è diverso dal PDF e che cosa
 * controllare: docs/icd9cm.md. I numeri attesi sono quelli del documento.
 */
const NAME = 'icd9cm-2007-indice-alfabetico';
const found = findTranscriptions(TRANSCRIPTIONS_DIR).found;
const sheet = found.find((f) => f.path === `icd9cm/${NAME}.json`)!;
const table = (name: string) =>
  readTable(
    readFileSync(found.find((f) => f.path === `icd9cm/${name}.json`)!.csvPath),
    `${name}.csv`,
  );
const rows = table(NAME);
const index = extractRecords(mappingForTranscription(loadMappings(), 'diagnosi_indice')!, rows);
const records = index.records;
const byId = new Map(records.map((r) => [String(r.identifier), r]));
const origin = (() => {
  const col = rows[0]!.indexOf('origine');
  return new Map(rows.slice(1).map((r) => [r[0]!, r[col]!]));
})();

describe('indice alfabetico ICD-9-CM del programma (D455)', () => {
  it('una scheda da controllare, in vigore con il catalogo dal 2009', () => {
    expect([
      sheet.sheet.tipo,
      sheet.sheet.serie,
      sheet.sheet.in_vigore_dal,
      sheet.sheet.controllato_da,
    ]).toEqual(['diagnosi_indice', 'icd9cm-indice-alfabetico', '2009-01-01', null]);
    expect(sheet.sheet.atto).toMatch(/indice alfabetico delle malattie e dei traumatismi/);
  });

  it('75.150 voci, tutte lette; ogni voce sotto quella del livello prima', () => {
    expect([records.length, index.problems, index.missingColumns]).toEqual([75150, [], []]);
    const wrong = records.filter((r) => {
      if (!r.parentIdentifier) return r.level !== 0;
      const p = byId.get(String(r.parentIdentifier));
      return !p || p.level !== Number(r.level) - 1 || String(p.identifier) >= String(r.identifier);
    });
    expect(wrong).toEqual([]);
    const count = (f: (r: (typeof records)[number]) => unknown) => records.filter(f).length;
    expect([count((r) => r.codes), count((r) => r.reference), count((r) => r.note)]).toEqual([
      65092, 10244, 45,
    ]);
  });

  it('le tabelle: un codice per colonna, «-» dove la colonna è vuota', () => {
    const of = (name: string) => records.filter((r) => r.tableName === name);
    const columns = (name: string, n: number) =>
      of(name).filter((r) => String(r.codes ?? '').split(' ').length === n).length;
    expect([of('ipertensione').length, columns('ipertensione', 3)]).toEqual([152, 130]);
    expect([of('neoplasie').length, columns('neoplasie', 6)]).toEqual([1679, 1581]);
  });

  it('i codici che il catalogo non ha: 11, stampati così nel manuale', () => {
    const mapping = mappingForTranscription(loadMappings(), 'diagnosi')!;
    const catalogue = new Set(
      applyChanges(
        'diagnosi',
        extractRecords(mapping, table('icd9cm-2007-elenco-sistematico')).records,
        parseChanges(mapping, table('dm-2020-10-28-covid19')).changes,
      ).records.map((r) => String(r.code)),
    );
    const missing = new Set<string>();
    for (const r of records)
      for (const c of String(r.codes ?? '').match(/[0-9EV][0-9.]+/g) ?? [])
        if (!catalogue.has(c)) missing.add(c);
    expect([...missing].sort()).toEqual([
      '288.89',
      '307.35',
      '308.81',
      '311.11',
      '729.29',
      '966.47',
      'V20.03',
      'V23.29',
      'V64.12',
      'V64.13',
      'V64.14',
    ]);
  });

  it('due refusi corretti e il «+» nel margine di pagina 65', () => {
    expect(
      [...origin].filter(([, o]) => o !== 'come stampato').map(([id]) => [id, byId.get(id)!.term]),
    ).toEqual([
      ['40284', 'Ipertropia (intermittente) (periodica)'],
      ['47722', 'Microtropia'],
    ]);
    const c = byId.get('09538')!;
    expect([c.term, c.parentIdentifier, c.level, c.codes]).toEqual([
      'Congiuntivite',
      '09533',
      1,
      '370.24',
    ]);
  });
});
