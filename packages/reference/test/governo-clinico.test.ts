import { describe, expect, it } from 'vitest';
import {
  governanceAreaTitle,
  governanceDeclaration,
  governancePeriod,
  governanceIndicatorsFor,
  governanceSheetPeriod,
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

describe('governo clinico: popolazioni ed esami con un nome, punti, periodi e fasce (D365)', () => {
  const one = file().indicatori[0]!;
  const quota = (popolazione: unknown, criterio: unknown) =>
    ({ tipo: 'quota', popolazione, criterio }) as typeof one.calcolo;
  const scored = (id: string, punti: number) => ({
    ...one,
    id,
    soglie: [{ valore: 50, etichetta: 'LAP 50 %' }],
    punteggio: { punti, soglia: 50 },
  });
  const scoredArea = (over: Record<string, unknown> = {}) => ({
    id: 'a',
    titolo: 'Area',
    fonte: 'Fonte',
    nota: null,
    ordine: 2,
    periodi: [
      { dal: '2024-08-01', al: '2026-07-31', gruppo: 'équipe', media_aft: false, fonte: 'x' },
      { dal: '2026-08-01', al: null, gruppo: 'AFT', media_aft: true, fonte: 'x' },
    ],
    punteggio: { massimo: 100, fasce: [{ da: 30, a: 100, individuali: '1 €', gruppo: '2 €' }] },
    dichiarazione: { giorno: '09-30', titolo: 'Dichiarazione', fonte: 'x' },
    ...over,
  });

  it('i riferimenti per nome si risolvono nel file; un nome che non c’è è un errore', () => {
    const named = file({
      popolazioni: { adulti: { eta_min: 18 } },
      esami: { glicata: { nome: 'Emoglobina glicata', loinc: ['4548-4', '59261-8'] } },
      indicatori: [
        {
          ...one,
          calcolo: quota('adulti', {
            tipo: 'ultimo_esame',
            esame: 'glicata',
            mesi: 12,
            fino_a: [{ loinc: ['4548-4'], unita: '%', valore: 7.5 }],
          }),
        },
      ],
    });
    expect(mergeGovernance([named]).indicatori[0]!.calcolo).toEqual({
      tipo: 'quota',
      popolazione: { eta_min: 18 },
      criterio: {
        tipo: 'ultimo_esame',
        esame: { chiave: 'glicata', nome: 'Emoglobina glicata', loinc: ['4548-4', '59261-8'] },
        mesi: 12,
        fino_a: [{ loinc: ['4548-4'], unita: '%', valore: 7.5 }],
      },
    });
    const withCalc = (calcolo: unknown) =>
      file({ ...named, indicatori: [{ ...one, calcolo: calcolo as typeof one.calcolo }] });
    expect(() =>
      mergeGovernance([withCalc(quota('bambini', { tipo: 'vaccinazione_stagione' }))]),
    ).toThrow(/uno: la popolazione «bambini» non è nel file/);
    expect(() =>
      mergeGovernance([withCalc(quota({}, { tipo: 'esami', mesi: 12, uno_fra: [['ldl']] }))]),
    ).toThrow(/uno: l'esame «ldl» non è nel file/);
    expect(() =>
      mergeGovernance([
        withCalc(
          quota(
            {},
            {
              tipo: 'ultimo_esame',
              esame: 'glicata',
              mesi: 12,
              fino_a: [{ loinc: ['2089-1'], unita: 'mg/dL', valore: 130 }],
            },
          ),
        ),
      ]),
    ).toThrow(/codici LOINC che l'esame «glicata» non ha: 2089-1/);
    expect(() =>
      mergeGovernance([file({ esami: { glicata: { nome: 'x', loinc: ['4548'] } } })]),
    ).toThrow();
  });

  it('i punti: la soglia fra le soglie, la somma uguale al massimo, solo nelle aree con il punteggio', () => {
    const ok = file({ aree: [scoredArea()], indicatori: [scored('uno', 60), scored('due', 40)] });
    expect(mergeGovernance([ok]).indicatori.map((i) => i.punteggio!.punti)).toEqual([60, 40]);
    expect(() =>
      mergeGovernance([
        file({
          ...ok,
          indicatori: [{ ...scored('uno', 100), punteggio: { punti: 100, soglia: 40 } }],
        }),
      ]),
    ).toThrow(/uno: la soglia dei punti va fra le soglie/);
    expect(() =>
      mergeGovernance([file({ ...ok, indicatori: [scored('uno', 60), scored('due', 30)] })]),
    ).toThrow(/i punti dell'area «a» fanno 90, non 100/);
    expect(() => mergeGovernance([file({ indicatori: [scored('uno', 100)] })])).toThrow(
      /«uno» dà punti in un'area senza punteggio \(«a»\)/,
    );
  });

  it('periodi in ordine e senza buchi aperti; fasce in ordine dentro il massimo; la dichiarazione con i periodi', () => {
    const merge = (over: Record<string, unknown>) =>
      mergeGovernance([file({ aree: [scoredArea(over)], indicatori: [scored('uno', 100)] })]);
    expect(() =>
      merge({
        periodi: [
          { dal: '2026-08-01', al: '2026-07-31', gruppo: 'x', media_aft: false, fonte: 'x' },
        ],
      }),
    ).toThrow(/a: un periodo finisce prima di cominciare/);
    expect(() =>
      merge({
        periodi: [
          { dal: '2024-08-01', al: null, gruppo: 'x', media_aft: false, fonte: 'x' },
          { dal: '2026-08-01', al: null, gruppo: 'y', media_aft: true, fonte: 'x' },
        ],
      }),
    ).toThrow(/a: i periodi vanno in ordine, senza sovrapporsi/);
    expect(() =>
      merge({
        periodi: [
          { dal: '2024-08-01', al: '2026-08-01', gruppo: 'x', media_aft: false, fonte: 'x' },
          { dal: '2026-08-01', al: null, gruppo: 'y', media_aft: true, fonte: 'x' },
        ],
      }),
    ).toThrow(/senza sovrapporsi/);
    expect(() =>
      merge({
        punteggio: {
          massimo: 100,
          fasce: [
            { da: 60, a: 100, individuali: null, gruppo: null },
            { da: 30, a: 59, individuali: null, gruppo: null },
          ],
        },
      }),
    ).toThrow(/a: le fasce del punteggio vanno in ordine, dentro il massimo/);
    expect(() =>
      merge({
        punteggio: { massimo: 100, fasce: [{ da: 30, a: 120, individuali: null, gruppo: null }] },
      }),
    ).toThrow(/dentro il massimo/);
    expect(() => merge({ periodi: [] })).toThrow(/a: la dichiarazione vuole i periodi/);
    // Senza fine, il periodo si ripete ogni anno dal suo giorno: anche dopo un 29 febbraio.
    const a = merge({}).aree[0]!;
    expect(governancePeriod(a, '2030-07-31')).toMatchObject({
      dal: '2029-08-01',
      al: '2030-07-31',
    });
    expect(governanceDeclaration(a, '2026-09-30')).toMatchObject({ entroIl: '2026-09-30' });
    expect(governanceDeclaration(a, '2026-10-01')).toMatchObject({ entroIl: '2027-09-30' });
    const leap = merge({
      periodi: [{ dal: '2024-02-29', al: null, gruppo: 'x', media_aft: false, fonte: 'x' }],
      dichiarazione: undefined,
    }).aree[0]!;
    expect(governancePeriod(leap, '2025-03-01')).toMatchObject({ dal: '2025-02-28' });
  });
});

describe('governo clinico: la scheda per paziente (D410)', () => {
  const one = file().indicatori[0]!;
  const sheet = (over: Record<string, unknown> = {}) => ({
    titolo: 'Scheda',
    fonte: 'Fonte',
    nota: null,
    popolazione: 'adulti',
    entro_il: '07-31',
    testata: [{ tipo: 'medico', id: 'medico', titolo: 'Medico', colonna: 'Medico' }],
    campi: [
      { tipo: 'ingresso_rete', id: 'dal', titolo: 'Dal', colonna: 'Dal' },
      { tipo: 'esame', id: 'hba1c', titolo: 'Glicata', colonna: 'HbA1c', esame: 'glicata' },
      { tipo: 'misure', id: 'pa', titolo: 'PA', colonna: 'PA', misure: ['pressione_sistolica'] },
      { tipo: 'a_mano', id: 'cad', titolo: 'CAD', colonna: 'CAD', lunghezza: 80 },
    ],
    ...over,
  });
  const merge = (scheda: unknown, periodi?: unknown) =>
    mergeGovernance([
      file({
        popolazioni: {
          adulti: { eta_min: 18 },
          diabetici: { eta_min: 18, problema_icd9: ['250'] },
        },
        esami: { glicata: { nome: 'Emoglobina glicata', loinc: ['4548-4'] } },
        aree: [
          {
            id: 'a',
            titolo: 'Area',
            fonte: 'Fonte',
            nota: null,
            ordine: 2,
            periodi: periodi ?? [
              {
                dal: '2024-08-01',
                al: '2026-07-31',
                gruppo: 'équipe',
                media_aft: false,
                fonte: 'x',
              },
              { dal: '2026-08-01', al: null, gruppo: 'AFT', media_aft: true, fonte: 'x' },
            ],
            scheda,
          } as never,
        ],
        indicatori: [one],
      }),
    ]);

  it('la popolazione e gli esami si risolvono per nome; i nomi sbagliati sono errori', () => {
    const a = merge(sheet()).aree[0]!;
    expect(a.scheda!.popolazione).toEqual({ eta_min: 18 });
    expect(a.scheda!.campi[1]).toMatchObject({
      esame: { chiave: 'glicata', nome: 'Emoglobina glicata', loinc: ['4548-4'] },
    });
    expect(() => merge(sheet({ popolazione: 'bambini' }))).toThrow(/«bambini» non è nel file/);
    const wrongExam = sheet().campi.map((c) => (c.id === 'hba1c' ? { ...c, esame: 'ldl' } : c));
    expect(() => merge(sheet({ campi: wrongExam }))).toThrow(/l'esame «ldl» non è nel file/);
    const twice = [...sheet().campi, sheet().campi[3]];
    expect(() => merge(sheet({ campi: twice }))).toThrow(/campo «cad» ripetuto nella scheda/);
    expect(() => merge(sheet(), [])).toThrow(/la scheda vuole i periodi/);
    expect(() => merge(sheet({ entro_il: '13-01' }))).toThrow();
    expect(() => merge(sheet({ campi: [] }))).toThrow();
  });

  it('i campi a mano: testo con la lunghezza, data, sì o no, scelte; gli esami con la data (D416)', () => {
    const extra = (c: Record<string, unknown>) =>
      merge(sheet({ campi: [...sheet().campi, { titolo: 'X', colonna: 'X', ...c }] }));
    const a = extra({
      tipo: 'a_mano',
      id: 'piede',
      formato: 'scelta',
      scelte: ['NORMALE', 'PATOLOGICO'],
      con_data: true,
    }).aree[0]!;
    expect(a.scheda!.campi.at(-1)).toMatchObject({
      sezione: 'esami',
      formato: 'scelta',
      con_data: true,
    });
    // Per difetto un testo, fra gli esami, senza data.
    expect(a.scheda!.campi[3]).toMatchObject({
      formato: 'testo',
      lunghezza: 80,
      con_data: false,
      sezione: 'esami',
    });
    expect(
      extra({
        tipo: 'a_mano',
        id: 'il',
        formato: 'data',
        sezione: 'paziente',
      }).aree[0]!.scheda!.campi.at(-1),
    ).toMatchObject({ sezione: 'paziente' });
    expect(() => extra({ tipo: 'a_mano', id: 'x', formato: 'testo' })).toThrow(
      /campo «x»: la lunghezza va data ai testi/,
    );
    expect(() => extra({ tipo: 'a_mano', id: 'x', formato: 'si_no', lunghezza: 2 })).toThrow(
      /la lunghezza va data ai testi, e solo a loro/,
    );
    expect(() => extra({ tipo: 'a_mano', id: 'x', formato: 'scelta' })).toThrow(
      /campo «x»: le scelte vanno date/,
    );
    expect(() => extra({ tipo: 'a_mano', id: 'x', lunghezza: 9, scelte: ['A', 'B'] })).toThrow(
      /le scelte vanno date ai campi a scelta, e solo a loro/,
    );
    expect(() => extra({ tipo: 'a_mano', id: 'x', formato: 'data', con_data: true })).toThrow(
      /campo «x»: una data non ha un’altra data/,
    );
    expect(() => extra({ tipo: 'a_mano', id: 'x', formato: 'ora' })).toThrow();
    expect(() => extra({ tipo: 'a_mano', id: 'x', lunghezza: 1001 })).toThrow();
    expect(() => extra({ tipo: 'fumo', id: 'x', sezione: 'testata' })).toThrow();
    // Le unità del portale vanno solo con gli esami e le misure.
    expect(
      extra({
        tipo: 'esame',
        id: 'g2',
        esame: 'glicata',
        unita_portale: ['mmol/mol', '%'],
      }).aree[0]!.scheda!.campi.at(-1),
    ).toMatchObject({ unita_portale: ['mmol/mol', '%'] });
    expect(() => extra({ tipo: 'esame', id: 'g2', esame: 'glicata', unita_portale: [] })).toThrow();
    expect(() => extra({ tipo: 'fumo', id: 'x', unita_portale: ['kg'] })).toThrow();
  });

  it('dalla cartella: inizio del problema, fumo, terapia in corso e problemi aperti (D416)', () => {
    const extra = (c: Record<string, unknown>, popolazione = 'adulti') =>
      merge(
        sheet({
          popolazione,
          campi: [...sheet().campi, { titolo: 'X', colonna: 'X', sezione: 'paziente', ...c }],
        }),
      );
    for (const tipo of ['fumo', 'terapia_in_corso', 'problemi_aperti'])
      expect(extra({ tipo, id: 'x' }).aree[0]!.scheda!.campi.at(-1)).toMatchObject({ tipo });
    // L'inizio del problema è quello dei problemi della popolazione: senza, non si sa quale.
    expect(
      extra({ tipo: 'inizio_problema', id: 'x' }, 'diabetici').aree[0]!.scheda!.popolazione,
    ).toMatchObject({ problema_icd9: ['250'] });
    expect(() => extra({ tipo: 'inizio_problema', id: 'x' })).toThrow(
      /l'inizio del problema vuole i problemi della popolazione/,
    );
  });

  it('il periodo è l’anno che finisce il giorno dell’invio, anche se i punteggi ne hanno due', () => {
    const a = merge(sheet()).aree[0]!;
    // Il periodo dei punteggi va dal 2024 al 2026: la scheda resta di un anno.
    expect(governanceSheetPeriod(a, '2026-12-05')).toMatchObject({
      periodo: { dal: '2026-08-01', al: '2027-07-31', gruppo: 'AFT' },
      entroIl: '2027-07-31',
      al: '2026-12-05',
    });
    expect(governanceSheetPeriod(a, '2026-12-05', 'precedente')).toMatchObject({
      periodo: { dal: '2025-08-01', al: '2026-07-31', gruppo: 'équipe' },
      entroIl: '2026-07-31',
      al: '2026-07-31',
    });
    expect(governanceSheetPeriod(a, '2026-07-31')).toMatchObject({
      periodo: { dal: '2025-08-01', al: '2026-07-31' },
      al: '2026-07-31',
    });
    expect(governanceSheetPeriod(a, '2025-03-01')).toMatchObject({
      periodo: { dal: '2024-08-01', al: '2025-07-31', gruppo: 'équipe' },
    });
    // Prima dei periodi dell'area la scheda non c'è; senza scheda nemmeno.
    expect(governanceSheetPeriod(a, '2025-03-01', 'precedente')).toBeNull();
    expect(governanceSheetPeriod({ ...a, scheda: undefined }, '2026-12-05')).toBeNull();
  });
});
