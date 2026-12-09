import { describe, expect, it } from 'vitest';
import * as glucose from '../src/glucose';
import {
  GLUCOSE_MAX_DAYS,
  GLUCOSE_MAX_READINGS,
  checkGlucoseDiary,
  glucoseDayFrom,
  glucoseFromTable,
  glucoseReadingText,
  glucoseReadingsFromText,
  glucoseReadingsText,
  glucoseTimeFrom,
  guessGlucoseColumns,
  guessGlucoseDayFormat,
  parseGlucose,
  sortGlucoseReadings,
  type GlucoseReading,
} from '../src/glucose';

/**
 * Glicemie del glucometro del paziente (D424): controlli di forma, mai sul valore. Il programma
 * registra e mostra i valori come sono: nessun allarme, banda, colore, media o conteggio dei valori
 * «alti» o «bassi» (regola 3).
 */

const plus = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const reading = (over: Partial<GlucoseReading> = {}): GlucoseReading => ({
  on: '2026-12-01',
  at: null,
  moment: 'prima_colazione',
  value: '112',
  unit: 'mg/dL',
  ...over,
});

describe('valori delle glicemie (D424)', () => {
  it('in mg/dL un intero positivo di al più tre cifre, in mmol/L al più due cifre e un decimale', () => {
    expect(parseGlucose('112', 'mg/dL')).toEqual({ value: '112' });
    expect(parseGlucose(' 98 ', 'mg/dL')).toEqual({ value: '98' });
    expect(parseGlucose('007', 'mg/dL')).toEqual({ value: '7' });
    expect(parseGlucose('6,2', 'mmol/L')).toEqual({ value: '6.2' });
    expect(parseGlucose('6.0', 'mmol/L')).toEqual({ value: '6' });
    expect(parseGlucose('12', 'mmol/L')).toEqual({ value: '12' });
    for (const bad of ['', '0', '1000', '112,5', '-5', 'HI', '1e2'])
      expect(parseGlucose(bad, 'mg/dL')).toHaveProperty('error');
    for (const bad of ['', '0', '0,0', '100', '6,25', 'LO'])
      expect(parseGlucose(bad, 'mmol/L')).toHaveProperty('error');
  });

  it('nessun valore è «alto» o «basso»: 30 e 600 mg/dL passano come 100, perché li misura il paziente', () => {
    for (const v of ['20', '30', '600', '999'])
      expect(checkGlucoseDiary({ on: '2026-12-01', readings: [reading({ value: v })] })).toEqual(
        [],
      );
    // Il modulo non ha soglie, intervalli né giudizi: nessun nome che li suggerisca.
    const names = Object.keys(glucose).join(' ').toLowerCase();
    for (const word of ['target', 'range', 'high', 'low', 'hypo', 'hyper', 'average', 'mean'])
      expect(names).not.toContain(word);
  });

  it('i controlli della voce: almeno un valore, non oltre il limite, nei giorni giusti', () => {
    expect(checkGlucoseDiary({ on: '2026-12-01', readings: [] })).toEqual([
      'Glicemie: serve almeno un valore',
    ]);
    const many = Array.from({ length: GLUCOSE_MAX_READINGS + 1 }, (_, i) =>
      reading({
        on: plus('2026-01-01', i % 300),
        at: `0${i % 10}:${String(i % 60).padStart(2, '0')}`,
      }),
    );
    expect(checkGlucoseDiary({ on: '2026-12-01', readings: many })).toContain(
      `Glicemie: al più ${GLUCOSE_MAX_READINGS} valori per voce`,
    );
    expect(
      checkGlucoseDiary({ on: '2026-12-01', readings: [reading({ on: '2026-12-02' })] }),
    ).toEqual([
      'Glicemie: il valore del 02/12/2026, prima di colazione viene dopo la data della voce',
    ]);
    // Il giorno della voce e i 366 giorni prima vanno; il giorno prima ancora no.
    const first = plus('2026-12-01', -GLUCOSE_MAX_DAYS);
    expect(checkGlucoseDiary({ on: '2026-12-01', readings: [reading({ on: first })] })).toEqual([]);
    expect(
      checkGlucoseDiary({
        on: '2026-12-01',
        readings: [reading({ on: plus(first, -1), at: '07:30' })],
      }),
    ).toEqual([
      `Glicemie: i valori stanno nei ${GLUCOSE_MAX_DAYS} giorni fino alla data della voce, e quello del ${plus(first, -1).split('-').reverse().join('/')} alle 07:30 è più vecchio`,
    ]);
  });

  it('l’ora hh:mm, il valore nella forma della sua unità, nessuna riga ripetuta', () => {
    expect(checkGlucoseDiary({ on: '2026-12-01', readings: [reading({ at: '7:30' })] })).toEqual([
      'Glicemie: l’ora si scrive hh:mm (il valore del 01/12/2026)',
    ]);
    expect(
      checkGlucoseDiary({
        on: '2026-12-01',
        readings: [reading({ value: '6,25', unit: 'mmol/L', moment: 'dopo_pranzo' })],
      }),
    ).toEqual([
      'Glicemia in mmol/L: un numero positivo, al più due cifre e un decimale (il valore del 01/12/2026, dopo pranzo)',
    ]);
    // Uguali dopo la lettura del numero: 112 e 112,0 non sono due valori.
    expect(
      checkGlucoseDiary({
        on: '2026-12-01',
        readings: [
          reading({ value: '6,2', unit: 'mmol/L' }),
          reading({ value: '6.2', unit: 'mmol/L' }),
        ],
      }),
    ).toEqual(['Glicemie: il valore del 01/12/2026, prima di colazione, 6,2 mmol/L, è ripetuto']);
    // Stesso valore in un altro momento o con un'altra ora: due misure.
    expect(
      checkGlucoseDiary({
        on: '2026-12-01',
        readings: [reading(), reading({ moment: 'dopo_colazione' }), reading({ at: '07:30' })],
      }),
    ).toEqual([]);
  });

  it('in ordine per giorno, ora e momento; i valori senza ora dopo quelli con l’ora', () => {
    const sorted = sortGlucoseReadings([
      reading({ on: '2026-12-02', moment: 'prima_colazione' }),
      reading({ on: '2026-12-01', moment: 'prima_di_dormire' }),
      reading({ on: '2026-12-01', moment: 'prima_colazione' }),
      reading({ on: '2026-12-01', at: '23:10', moment: 'non_indicato' }),
    ]);
    expect(sorted.map((r) => `${r.on} ${r.at ?? '-'} ${r.moment}`)).toEqual([
      '2026-12-01 23:10 non_indicato',
      '2026-12-01 - prima_colazione',
      '2026-12-01 - prima_di_dormire',
      '2026-12-02 - prima_colazione',
    ]);
  });
});

describe('le glicemie in una riga, per la stampa e l’importazione (D424)', () => {
  it('si scrivono e si rileggono uguali, con l’ora facoltativa', () => {
    const readings: GlucoseReading[] = [
      reading({ at: '07:30' }),
      reading({ moment: 'dopo_pranzo', value: '6.8', unit: 'mmol/L' }),
      reading({ on: '2026-11-30', at: '22:05', moment: 'non_indicato', value: '131' }),
    ];
    const text = glucoseReadingsText(readings);
    expect(text).toBe(
      '01/12/2026 07:30 prima di colazione 112 mg/dL; 01/12/2026 dopo pranzo 6,8 mmol/L; 30/11/2026 22:05 non indicato 131 mg/dL',
    );
    expect(glucoseReadingsFromText(text)).toEqual({ readings });
    expect(glucoseReadingText(reading({ moment: 'notte' }))).toBe('01/12/2026 notte 112 mg/dL');
  });

  it('si leggono con spazi e maiuscole diversi; un pezzo che non si legge ferma tutto', () => {
    expect(glucoseReadingsFromText(' 1/12/2026  7.05  Prima di cena 140 MG/DL ;; ')).toEqual({
      readings: [reading({ at: '07:05', moment: 'prima_cena', value: '140' })],
    });
    for (const bad of [
      '01/12/2026 prima di colazione 112',
      '01/12/2026 a merenda 112 mg/dL',
      '31/11/2026 prima di colazione 112 mg/dL',
      '01/12/2026 25:10 prima di colazione 112 mg/dL',
      '01/12/2026 prima di colazione 112 mg/dL; 02/12/2026 dopo cena',
    ]) {
      const r = glucoseReadingsFromText(bad);
      expect(r).toHaveProperty('error');
      expect('error' in r && r.error).toMatch(/^Glicemie: il valore n\. \d \(«.+»\) non si legge/);
    }
  });
});

describe('il file del glucometro (D424)', () => {
  it('il giorno nei formati dei glucometri, con l’ora nella stessa cella', () => {
    expect(glucoseDayFrom('01/12/2026', 'gg/mm/aaaa')).toEqual({ on: '2026-12-01', rest: '' });
    expect(glucoseDayFrom('1.12.2026 07:30', 'gg/mm/aaaa')).toEqual({
      on: '2026-12-01',
      rest: '07:30',
    });
    expect(glucoseDayFrom('01-12-26', 'gg/mm/aa')).toEqual({ on: '2026-12-01', rest: '' });
    expect(glucoseDayFrom('2026-12-01T07:30:00', 'aaaa-mm-gg')).toEqual({
      on: '2026-12-01',
      rest: '07:30:00',
    });
    expect(glucoseDayFrom('12/01/2026 7:30 PM', 'mm/gg/aaaa')).toEqual({
      on: '2026-12-01',
      rest: '7:30 PM',
    });
    for (const bad of ['31/11/2026', '01/12/20267', '2026-12-01X', 'Data', ''])
      expect(glucoseDayFrom(bad, bad.startsWith('2026') ? 'aaaa-mm-gg' : 'gg/mm/aaaa')).toBeNull();
  });

  it('l’ora: 24 ore, con i secondi, con il punto, con AM e PM; vuota è nessuna ora', () => {
    expect(glucoseTimeFrom('7:30')).toEqual({ at: '07:30' });
    expect(glucoseTimeFrom('07:30:15')).toEqual({ at: '07:30' });
    expect(glucoseTimeFrom('07.30')).toEqual({ at: '07:30' });
    expect(glucoseTimeFrom('7:30 PM')).toEqual({ at: '19:30' });
    expect(glucoseTimeFrom('12:05 a.m.')).toEqual({ at: '00:05' });
    expect(glucoseTimeFrom('')).toEqual({ at: null });
    for (const bad of ['24:00', '7:60', '13:00 PM', 'mattina'])
      expect(glucoseTimeFrom(bad)).toBeNull();
  });

  const csv = [
    ['Glucometro dimostrativo', '', '', ''],
    ['Data', 'Ora', 'Glicemia (mg/dL)', 'Note'],
    ['01/12/2026', '07:30', '112', ''],
    ['01/12/2026', '13:15', '148 mg/dL', 'dopo pranzo'],
    ['01/12/2026', '13:15', '148', ''],
    ['02/12/2026', '07:20', 'HI', ''],
    ['02/12/2026', '07:25', '11a', ''],
    ['03/12/2026', '7.40', '96', ''],
    ['30/11/2026', '22:00', '120', ''],
  ];

  it('le colonne proposte dal contenuto, e il formato del giorno italiano a parità', () => {
    expect(guessGlucoseColumns(csv)).toEqual({ day: 0, time: 1, value: 2 });
    expect(guessGlucoseDayFormat(csv, 0)).toBe('gg/mm/aaaa');
    // 03/04/2026 si legge in tutti e due i formati: vince quello italiano.
    expect(guessGlucoseDayFormat([['03/04/2026']], 0)).toBe('gg/mm/aaaa');
    expect(guessGlucoseDayFormat([['12/31/2026'], ['01/02/2026']], 0)).toBe('mm/gg/aaaa');
    // Giorno e ora nella stessa cella.
    expect(
      guessGlucoseColumns([
        ['2026-12-01 07:30', '6,1'],
        ['2026-12-01 13:00', '7,4'],
      ]),
    ).toEqual({ day: 0, time: 'giorno', value: 1 });
  });

  it('i valori del file: il momento non si ricava dall’ora, e ogni riga saltata si conta', () => {
    const r = glucoseFromTable(
      csv,
      { dayColumn: 0, timeColumn: 1, valueColumn: 2, dayFormat: 'gg/mm/aaaa', unit: 'mg/dL' },
      [1, 2, 4, 5, 6, 7, 8, 9, 10],
    );
    expect(r.readings).toEqual([
      reading({ on: '2026-11-30', at: '22:00', moment: 'non_indicato', value: '120' }),
      reading({ at: '07:30', moment: 'non_indicato' }),
      reading({ at: '13:15', moment: 'non_indicato', value: '148' }),
      reading({ on: '2026-12-03', at: '07:40', moment: 'non_indicato', value: '96' }),
    ]);
    // L'intestazione, il nome del glucometro, «HI» e «11a» sono saltati; la riga uguale si conta a parte.
    expect(r.skipped).toBe(4);
    expect(r.repeated).toBe(1);
    expect(r.firstProblem).toEqual({
      row: 8,
      reason: 'Glicemia in mg/dL: un numero intero positivo, al più tre cifre: «11a»',
    });
    const period = glucoseFromTable(csv, {
      dayColumn: 0,
      timeColumn: 1,
      valueColumn: 2,
      dayFormat: 'gg/mm/aaaa',
      unit: 'mg/dL',
      from: '2026-12-01',
      to: '2026-12-01',
    });
    expect(period.readings.map((x) => x.at)).toEqual(['07:30', '13:15']);
    expect(period.outside).toBe(2);
  });

  it('un formato del giorno sbagliato si dice, con la riga', () => {
    const r = glucoseFromTable(csv, {
      dayColumn: 0,
      timeColumn: null,
      valueColumn: 2,
      dayFormat: 'aaaa-mm-gg',
      unit: 'mg/dL',
    });
    expect(r.readings).toEqual([]);
    expect(r.firstProblem).toEqual({
      row: 3,
      reason: 'il giorno «01/12/2026» non è nel formato aaaa-mm-gg',
    });
  });
});
