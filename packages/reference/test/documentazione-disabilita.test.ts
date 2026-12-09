import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  extractRecords,
  findTranscriptions,
  loadMappings,
  mappingForTranscription,
  readTable,
  TRANSCRIPTIONS_DIR,
} from '../src';

/**
 * Documentazione da allegare al certificato medico introduttivo per le patologie del DM 10 aprile
 * 2025, n. 94 (D427): la trascrizione, da controllare prima dell'uso (A8), letta con la sua
 * mappatura e i controlli dei campi; la struttura delle voci; le categorie nel catalogo ICD-9-CM.
 */
const sheet = findTranscriptions(TRANSCRIPTIONS_DIR).found.find(
  (f) => f.path === 'documentazione-disabilita/dm-2025-04-10-94.json',
)!;
const table = readTable(readFileSync(sheet.csvPath), 'dm-2025-04-10-94.csv');
const { records, problems, missingColumns } = extractRecords(
  mappingForTranscription(loadMappings(), 'documentazione_disabilita')!,
  table,
);
const rows = records.map((r) => ({
  pathology: String(r.pathology),
  category: String(r.category),
  excluded: r.excludedFifthDigits === null ? null : String(r.excludedFifthDigits),
  part: String(r.part),
  level: Number(r.level),
  item: String(r.item),
  position: Number(r.position),
  gazettePage: Number(r.gazettePage),
  pdfPage: Number(r.pdfPage),
}));
const DIABETES = 'Diabete mellito di tipo 2';
const AUTISM = 'Disturbo dello spettro autistico';
const MS = 'Sclerosi multipla';

describe('documentazione del certificato introduttivo: la trascrizione del DM 94/2025 (D427)', () => {
  it('una scheda intera, da controllare, in vigore dal 12/7/2025', () => {
    expect(sheet.sheet).toMatchObject({
      tipo: 'documentazione_disabilita',
      serie: 'dm-94-2025-documentazione',
      in_vigore_dal: '2025-07-12',
      controllato_da: null,
    });
    expect(sheet.sheet.solo_modifiche ?? false).toBe(false);
  });

  it('45 voci lette senza problemi, nell’ordine della Gazzetta', () => {
    expect(missingColumns).toEqual([]);
    expect(problems).toEqual([]);
    expect(rows.map((r) => r.position)).toEqual(rows.map((_, i) => i + 1));
    const count = (p: string) => rows.filter((r) => r.pathology === p).length;
    expect([count(DIABETES), count(AUTISM), count(MS)]).toEqual([22, 10, 13]);
  });

  it('i controlli dei campi: categoria di tre cifre, parte 2.1 o 2.2', () => {
    const header = table[0]!;
    const broken = table.map((row) => [...row]);
    broken[1]![header.indexOf('categoria_icd9cm')] = '250.0';
    broken[2]![header.indexOf('parte')] = '2.3';
    const out = extractRecords(
      mappingForTranscription(loadMappings(), 'documentazione_disabilita')!,
      broken,
    );
    expect(out.problems).toEqual([
      {
        line: 2,
        field: 'category',
        problem: '«250.0» non ha la forma attesa (tre cifre (per esempio 250))',
      },
      { line: 3, field: 'part', problem: '«2.3» non ha la forma attesa (2.1 o 2.2)' },
    ]);
  });

  it('categoria, quinte cifre escluse e pagine per patologia', () => {
    const facts = (p: string) => [
      ...new Set(rows.filter((r) => r.pathology === p).map((r) => `${r.category}|${r.excluded}`)),
    ];
    expect(facts(DIABETES)).toEqual(['250|1 3']);
    expect(facts(AUTISM)).toEqual(['299|null']);
    expect(facts(MS)).toEqual(['340|null']);
    for (const r of rows) expect(r.pdfPage - r.gazettePage, r.item).toBe(2);
    const pages = (p: string) => [
      ...new Set(rows.filter((r) => r.pathology === p).map((r) => r.gazettePage)),
    ];
    expect([pages(DIABETES), pages(AUTISM), pages(MS)]).toEqual([[16, 17], [35], [54]]);
  });

  it('le voci: 2.1 prima di 2.2, ogni parte apre con un paragrafo, i livelli in fila', () => {
    for (const p of [DIABETES, AUTISM, MS]) {
      const own = rows.filter((r) => r.pathology === p);
      const parts = own.map((r) => r.part);
      expect(parts.indexOf('2.2'), p).toBeGreaterThan(parts.lastIndexOf('2.1'));
      for (const part of ['2.1', '2.2'])
        expect(own.find((r) => r.part === part)!.level, `${p} ${part}`).toBe(0);
      own.forEach((r, i) => {
        expect([0, 1, 2, 3], r.item).toContain(r.level);
        if (r.level >= 2) expect(own[i - 1]!.level, r.item).toBeGreaterThanOrEqual(r.level - 1);
      });
    }
    // Le voci che il decreto chiede di allegare.
    const required = (p: string) =>
      rows.filter((r) => r.pathology === p && r.part === '2.1' && r.level === 1);
    expect(required(DIABETES).map((r) => r.item.split(' ')[0])).toEqual([
      'Emoglobina',
      'Relazione',
      'Documentazione',
      'Documentazione',
    ]);
    expect(required(MS).map((r) => r.item.split(' ')[0])).toEqual([
      'Certificazione',
      'RMN',
      'Scala',
      'è',
      'riporta',
    ]);
  });

  it('le categorie esistono nel catalogo ICD-9-CM 2007', () => {
    const csv = join(TRANSCRIPTIONS_DIR, 'icd9cm', 'icd9cm-2007-elenco-sistematico.csv');
    const catalog = readTable(readFileSync(csv), 'icd9cm-2007-elenco-sistematico.csv');
    const title = (code: string) => catalog.find((r) => r[0] === code)?.[1];
    expect(title('250')).toBe('Diabete mellito');
    expect(title('299')).toBe('Disturbi pervasivi dello sviluppo');
    expect(title('340')).toBe('Sclerosi multipla');
    // Le quinte cifre 1 e 3 del diabete sono il tipo I, a cui il decreto non si applica.
    expect(title('250.01')).toMatch(/tipo I \(diabete giovanile\)/);
    expect(title('250.03')).toMatch(/tipo I \(diabete giovanile\)/);
    expect(title('250.00')).toMatch(/tipo II o non specificato/);
    expect(title('250.02')).toMatch(/tipo II o non specificato/);
  });
});
