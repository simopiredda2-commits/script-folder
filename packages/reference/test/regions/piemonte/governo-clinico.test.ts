import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REGIONAL_PACKAGES } from '@mmg/regions';
import { describe, expect, it } from 'vitest';
import {
  governanceAreaTitle,
  governanceStatus,
  loadGovernanceCatalog,
} from '../../../src/governance';
import { TRANSCRIPTIONS_DIR } from '../../../src/index';

const piemonte = REGIONAL_PACKAGES.find((p) => p.key === 'piemonte')!;

describe('governo clinico nel Piemonte: AIR 2024, artt. 16, 17 e 37 (D361)', () => {
  const c = loadGovernanceCatalog(piemonte);
  const ind = (id: string) => c.indicatori.find((i) => i.id === id)!;

  it('le aree nell’ordine della bozza scelta, con le fonti della regione', () => {
    expect(c.versione).toBe('2026-12-05.1 + 2026-12-05.1');
    expect(c.aree.map((a) => a.id)).toEqual([
      'aft',
      'screening',
      'antinfluenzale',
      'malattie-croniche',
      'completezza',
    ]);
    expect(governanceAreaTitle(c.aree[0]!, 2026, '2026-2027')).toBe(
      "Obiettivi dell'AFT per il 2026",
    );
    expect(c.aree[0]!.nota).toMatch(/2,82 € per assistito l'anno, 1,98 € .* 0,84 €/);
    expect(c.aree[2]!.fonte).toBe(
      'Circolare del Ministero della Salute per la stagione {stagione}; accordo integrativo regionale 2024, art. 37, c. 7',
    );
    expect(c.aree[3]!.nota).toMatch(/1,90 € per assistito/);
  });

  it('gli obiettivi dell’AFT e lo screening aspettano l’ASL; le fasce e i compensi sono dell’accordo', () => {
    for (const id of ['aft-processo', 'aft-risultato', 'screening-eleggibili-inviati'])
      expect(ind(id)).toMatchObject({ calcolo: null, da_completare: expect.any(String) });
    const s = ind('screening-eleggibili-inviati');
    expect(s.fasce.map((f) => [f.fino_a, f.compenso])).toEqual([
      [40, '2,10 € per caso'],
      [60, '2,30 € per caso'],
      [100, '2,50 € per caso'],
    ]);
    expect(s.soglie.map((x) => x.valore)).toEqual([25, 40, 60]);
    expect(governanceStatus(s, 53)!.testo).toBe(
      'Fascia oltre il 40 % fino al 60 %: 2,30 € per caso.',
    );
  });

  it('la categoria dei vaccinati sotto i 65 anni è un obbligo: senza, un errore', () => {
    const f = ind('antinfluenzale-categoria');
    expect(f).toMatchObject({ calcolo: { tipo: 'categoria_vaccinati' }, confronto_aft: false });
    expect(governanceStatus(f, 96.5, 3)).toEqual({
      tipo: 'err',
      testo: "3 senza categoria: l'elenco per il portale la chiede.",
    });
    expect(governanceStatus(f, 100)).toEqual({ tipo: 'ok', testo: 'Tutte con la categoria.' });
  });

  it('malattie croniche: i codici vengono dalla tabella di corrispondenza dell’allegato 8', () => {
    const table = readFileSync(
      join(TRANSCRIPTIONS_DIR, 'lea', 'allegato-8-malattie-croniche.csv'),
      'utf8',
    );
    for (const [id, row] of [
      ['cronici-diabete', '013.250;DIABETE MELLITO'],
      ['cronici-scompenso', '021.428;INSUFFICIENZA CARDIACA'],
    ] as const) {
      expect(table).toContain(row);
      const code = row.split(';')[0]!.split('.')[1]!;
      expect(ind(id).calcolo).toEqual({
        tipo: 'quota',
        popolazione: {},
        criterio: { tipo: 'problema_icd9', codici: [code] },
      });
      expect(ind(id).fonte).toContain(row.split(';')[0]);
    }
    // La BPCO (057) è nell'elenco, ma la tabella non le dà codici; l'osteoporosi non c'è.
    expect(table).toMatch(/^057;/m);
    expect(table).not.toMatch(/^057\./m);
    expect(table).not.toMatch(/OSTEOPOROSI/i);
    expect(ind('cronici-bpco').calcolo).toBeNull();
    expect(ind('cronici-osteoporosi').calcolo).toBeNull();
  });
});
