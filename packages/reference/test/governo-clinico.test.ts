import { describe, expect, it } from 'vitest';
import {
  governanceAreaTitle,
  governanceIndicatorsFor,
  governanceStatus,
  loadGovernanceCatalog,
  mergeGovernance,
  type GovernanceFile,
} from '../src/governance';

const file = (over: Partial<GovernanceFile> = {}): GovernanceFile => ({
  versione: '2026-12-05.1',
  atto: 'Atto di prova',
  scritto_da: 'prova',
  scritto_il: '2026-12-05',
  controllato_da: null,
  nota: 'prova',
  aree: [{ id: 'a', titolo: 'Area {anno}', fonte: 'Fonte', nota: null, ordine: 2 }],
  indicatori: [
    {
      id: 'uno',
      area: 'a',
      titolo: 'Uno',
      tipo: 'processo',
      che_cosa_misura: 'x',
      chi_si_conta: 'x',
      su_quali_assistiti: 'x',
      periodo: 'x',
      fonte: 'x',
      autore: 'x',
      calcolo: {
        tipo: 'quota',
        popolazione: { eta_min: 65 },
        criterio: { tipo: 'vaccinazione_stagione' },
      },
      da_completare: null,
    },
  ],
  ...over,
});

describe('governo clinico: definizioni come dato (D361)', () => {
  it('le definizioni nazionali: copertura dei 65 anni della circolare 2026-2027 e completezza', () => {
    const c = loadGovernanceCatalog(null);
    expect(c.versione).toBe('2026-12-05.1');
    expect(c.aree.map((a) => a.id)).toEqual(['antinfluenzale', 'malattie-croniche', 'completezza']);
    expect(c.indicatori.map((i) => i.id)).toEqual([
      'antinfluenzale-65-anni',
      'completezza-fumo',
      'completezza-peso',
      'completezza-pressione',
    ]);
    const flu = c.indicatori[0]!;
    expect(flu).toMatchObject({ stagione: '2026-2027', autore: 'Ministero della Salute' });
    expect(flu.fonte).toMatch(/prot\. 0005134 del 23\/06\/2026, par\. 4\.4\.3/);
    expect(flu.soglie.map((s) => s.valore)).toEqual([75, 95]);
    // Un'altra stagione non ha gli obiettivi della sua circolare: l'indicatore non c'è.
    expect(governanceIndicatorsFor(c, '2027-2028').map((i) => i.id)).not.toContain(
      'antinfluenzale-65-anni',
    );
  });

  it('o il calcolo o che cosa manca; soglie in ordine e dentro la scala', () => {
    const one = file().indicatori[0]!;
    expect(() =>
      mergeGovernance([file({ indicatori: [{ ...one, da_completare: 'manca' }] })]),
    ).toThrow(/non tutti e due/);
    expect(() => mergeGovernance([file({ indicatori: [{ ...one, calcolo: null }] })])).toThrow(
      /non tutti e due/,
    );
    expect(() =>
      mergeGovernance([
        file({
          indicatori: [
            {
              ...one,
              soglie: [
                { valore: 60, etichetta: '60 %' },
                { valore: 40, etichetta: '40 %' },
              ],
            },
          ],
        }),
      ]),
    ).toThrow(/ordine crescente/);
    expect(() =>
      mergeGovernance([
        file({ indicatori: [{ ...one, scala: 10, soglie: [{ valore: 20, etichetta: '20 %' }] }] }),
      ]),
    ).toThrow(/oltre la scala/);
    expect(() =>
      mergeGovernance([
        file({
          indicatori: [
            {
              ...one,
              calcolo: {
                tipo: 'quota',
                popolazione: {},
                criterio: { tipo: 'problema_icd9', codici: ['25'] },
              },
            },
          ],
        }),
      ]),
    ).toThrow();
  });

  it('i file si uniscono: niente codici ripetuti, aree che ci sono, aggiunte della regione', () => {
    const regional = file({
      versione: '2026-12-05.2',
      aree: [{ id: 'b', titolo: 'Prima', fonte: 'F', nota: null, ordine: 1 }],
      aggiunte_aree: [{ area: 'a', fonte: 'accordo', nota: 'Nota della regione.' }],
      indicatori: [{ ...file().indicatori[0]!, id: 'due', area: 'b' }],
    });
    const c = mergeGovernance([file(), regional]);
    expect(c.versione).toBe('2026-12-05.1 + 2026-12-05.2');
    expect(c.aree.map((a) => a.id)).toEqual(['b', 'a']);
    expect(c.indicatori.map((i) => i.id)).toEqual(['due', 'uno']);
    expect(c.aree[1]).toMatchObject({ fonte: 'Fonte; accordo', nota: 'Nota della regione.' });
    expect(governanceAreaTitle(c.aree[1]!, 2026, '2026-2027')).toBe('Area 2026');
    expect(() => mergeGovernance([file(), file()])).toThrow(/ripetuta/);
    expect(() =>
      mergeGovernance([file(), file({ aree: [], indicatori: file().indicatori })]),
    ).toThrow(/ripetuto/);
    expect(() =>
      mergeGovernance([file({ indicatori: [{ ...file().indicatori[0]!, area: 'z' }] })]),
    ).toThrow(/area che non c'è/);
    expect(() => mergeGovernance([file({ aggiunte_aree: [{ area: 'z', nota: 'x' }] })])).toThrow(
      /aggiunta a un'area/,
    );
  });

  it('lo stato: sotto la prima soglia l’avviso, poi la soglia raggiunta, con le fasce il compenso', () => {
    const soglie = [
      {
        valore: 75,
        etichetta: '75',
        sotto: 'Sotto il 75 %.',
        sotto_tipo: 'warn' as const,
        raggiunta: 'Minimo.',
      },
      { valore: 95, etichetta: '95', sotto_tipo: 'warn' as const, raggiunta: 'Ottimale.' },
    ];
    expect(governanceStatus({ soglie, fasce: [] }, 68)).toEqual({
      tipo: 'warn',
      testo: 'Sotto il 75 %.',
    });
    expect(governanceStatus({ soglie, fasce: [] }, 75)).toEqual({ tipo: 'ok', testo: 'Minimo.' });
    expect(governanceStatus({ soglie, fasce: [] }, 99)).toEqual({ tipo: 'ok', testo: 'Ottimale.' });
    expect(governanceStatus({ soglie: [], fasce: [] }, 50)).toBeNull();
    const fasce = [
      { fino_a: 40, testo: 'Fino al 40 %', compenso: '2,10 €' },
      { fino_a: 100, testo: 'Oltre il 40 %', compenso: null },
    ];
    expect(governanceStatus({ soglie: [], fasce }, 40)).toEqual({
      tipo: 'info',
      testo: 'Fino al 40 %: 2,10 €.',
    });
    expect(governanceStatus({ soglie: [], fasce }, 40.5)).toEqual({
      tipo: 'info',
      testo: 'Oltre il 40 %.',
    });
    const err = [
      { valore: 100, etichetta: '100', sotto: '{mancanti} senza.', sotto_tipo: 'err' as const },
    ];
    expect(governanceStatus({ soglie: err, fasce: [] }, 90, 3)).toEqual({
      tipo: 'err',
      testo: '3 senza.',
    });
  });
});
