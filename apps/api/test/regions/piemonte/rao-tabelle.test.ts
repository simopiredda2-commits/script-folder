import { parseCsv } from '@mmg/reference';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { raoSources, raoTablesFor } from '../../../src/rao/tables';

/**
 * Le tabelle RAO del Piemonte (D285): le determine della Regione per la cardiologia (D.D. 973/2019)
 * e la gastroenterologia (D.D. 259/2019), al posto di quelle di AGENAS nella regione, e il legame
 * di tutte le tabelle con il catalogo regionale. Il controllo voce per voce resta da fare
 * (controllato_da vuoto).
 */
describe('tabelle RAO del Piemonte (D285)', () => {
  const sources = raoSources();
  const of = (fonte: string) => sources.find((s) => s.fonte === fonte)!;
  const table = (fonte: string, id: string) => of(fonte).tabelle.find((t) => t.id === id)!;
  const texts = (fonte: string, id: string, classe: string, pediatria = false) =>
    table(fonte, id)
      .righe.filter((r) => r.classe === classe && r.pediatria === pediatria)
      .flatMap((r) => r.indicazioni.map((v) => v.testo));

  it('le determine del Piemonte: le righe delle note e la classe P a 180 giorni', () => {
    const visita = table('piemonte-dd973-2019', 'dd973-1');
    expect(visita.righe.slice(0, 3).map((r) => [r.classe, r.attesa, r.da_nota ?? false])).toEqual([
      ['emergenza', 'PS', true],
      ['U', '48 ore', true],
      ['U', '72 ore', false],
    ]);
    expect(texts('piemonte-dd973-2019', 'dd973-1', 'U')).toEqual([
      'Angina di recente insorgenza (<1mese)',
      'Dispnea con presenza di segni di congestione',
      'Scarica isolata di defibrillatore automatico impiantato',
    ]);
    expect(visita.righe.find((r) => r.classe === 'P' && !r.pediatria)!.attesa).toBe('180 gg');
    expect(visita.righe.find((r) => r.classe === 'P' && r.pediatria)!.attesa).toBe('120 gg');
    expect(texts('piemonte-dd973-2019', 'dd973-2', 'B')[0]).toBe(
      'Recente insorgenza, di: Scadimento funzionale; Dispnea; Sincope; Fibrillazione atriale; Aritmie maggiori (es: tachicardia ventricolare non sostenuta)',
    );
    expect(texts('piemonte-dd259-2019', 'dd259-2', 'B')[2]).toBe(
      'Sintomi d’allarme: vomito ricorrente (presenti da almeno 5-7 giorni) con esclusione di cause di natura infettiva, metabolica, neurologica e psicogena; disfagia/odinofagia (presenti da almeno 5-7 giorni); calo ponderale significativo con sintomi digestivi (> 10% in 3 mesi)',
    );
    expect(table('piemonte-dd259-2019', 'dd259-3').class_rao).toBeNull();
  });

  it('nella regione la determina vale al posto di AGENAS; fuori, AGENAS', () => {
    const ids = (entry: { nationalCode: string; description: string }, region: string | null) =>
      raoTablesFor(sources, entry, { region, includeUnchecked: true }).map(
        (m) => `${m.source.fonte}/${m.table.id}`,
      );
    const cardio = { nationalCode: '89.7A.3', description: 'PRIMA VISITA CARDIOLOGICA CON ECG' };
    expect(ids(cardio, 'PIEMONTE')).toEqual(['piemonte-dd973-2019/dd973-1']);
    expect(ids(cardio, 'ALTRA REGIONE DI PROVA')).toEqual(['agenas-2020/028']);
    expect(ids(cardio, null)).toEqual(['agenas-2020/028']);
    // Lo stesso codice per un'altra disciplina: nessuna tabella, nemmeno della regione.
    const cardiochirurgica = {
      nationalCode: '89.7A.3',
      description: 'PRIMA VISITA CARDIOCHIRURGICA CON ECG',
    };
    expect(ids(cardiochirurgica, 'PIEMONTE')).toEqual([]);
    // Fuori dalla prova, le trascrizioni non controllate non si usano.
    expect(raoTablesFor(sources, cardio, { region: 'PIEMONTE', includeUnchecked: false })).toEqual(
      [],
    );
  });

  it('ogni codice del legame è nel catalogo regionale, ogni prefisso trova almeno una voce', () => {
    const dir = join(
      import.meta.dirname,
      '../../../../../packages/regions/piemonte/data/trascrizioni/piemonte_catalogo',
    );
    const read = (f: string) => {
      const [head, ...rows] = parseCsv(readFileSync(join(dir, f), 'utf8'), ';');
      const at = (name: string) => head!.indexOf(name);
      return rows
        .filter((r) => at('operazione') < 0 || r[at('operazione')] === 'aggiunge')
        .map((r) => ({
          national: r[at('codice_nomenclatore')]!,
          description: r[at('descrizione')]!,
        }));
    };
    const entries = ['dd590-2026-allegato-a.csv', 'dd710-2026-dal-2026-10-30.csv'].flatMap(read);
    expect(entries.length).toBeGreaterThan(5000);
    const missing: string[] = [];
    for (const s of sources)
      for (const t of s.tabelle)
        for (const l of t.legame) {
          const hits = entries.filter((e) => e.national === l.codice);
          const ok = l.prefissi
            ? hits.some((e) => l.prefissi!.some((p) => e.description.toUpperCase().startsWith(p)))
            : hits.length > 0;
          if (!ok) missing.push(`${s.fonte}/${t.id} ${l.codice}`);
        }
    expect(missing).toEqual([]);
  });
});
