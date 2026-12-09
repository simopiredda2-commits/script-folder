import { describe, expect, it } from 'vitest';
import {
  ANTICOAGULATION_MAX_DAYS,
  anticoagulantDosesFromText,
  anticoagulantDosesText,
  anticoagulationDays,
  checkAnticoagulation,
  isInrResult,
  parseInr,
  type AnticoagulationCheck,
} from '../src/clinical';

/**
 * Diario della terapia anticoagulante orale (D422): controlli di forma, mai sul valore. Il
 * programma non propone la dose e non dice se l'INR è dentro o fuori dall'intervallo (regola 3).
 */

const plus = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('INR e giorni della TAO (D422)', () => {
  it('l’INR: un numero positivo con al più due decimali, con la virgola o il punto', () => {
    expect(parseInr('2,5')).toEqual({ value: '2.5' });
    expect(parseInr(' 2.50 ')).toEqual({ value: '2.5' });
    expect(parseInr('3')).toEqual({ value: '3' });
    expect(parseInr('1,05')).toEqual({ value: '1.05' });
    expect(parseInr('10,1')).toEqual({ value: '10.1' });
    for (const bad of ['', '0', '0,0', '-1', '2,555', '123', 'abc', '2,5,1', '2 5', ',5'])
      expect(parseInr(bad), bad).toEqual({
        error: 'INR: un numero positivo, con al più due decimali',
      });
  });

  it('l’esame dell’INR: per codice LOINC; senza codice, per il nome', () => {
    for (const code of ['6301-6', '34714-6', '38875-1', '46418-0', '5895-7'])
      expect(isInrResult({ analyte: 'Esame', loincCode: code }), code).toBe(true);
    // Il codice, se c'è, decide: un altro codice non è un INR anche se il nome lo dice.
    expect(isInrResult({ analyte: 'INR', loincCode: '2345-7' })).toBe(false);
    expect(isInrResult({ analyte: 'INR' })).toBe(true);
    expect(isInrResult({ analyte: 'Tempo di protrombina (inr)', loincCode: null })).toBe(true);
    expect(isInrResult({ analyte: 'PT-INR' })).toBe(true);
    expect(isInrResult({ analyte: 'Ferritina' })).toBe(false);
    expect(isInrResult({ analyte: 'INRA' })).toBe(false);
  });

  it('i giorni dal controllo al giorno prima del prossimo, anche al cambio dell’ora', () => {
    expect(anticoagulationDays('2026-03-27', '2026-03-31')).toEqual([
      '2026-03-27',
      '2026-03-28',
      '2026-03-29',
      '2026-03-30',
    ]);
    expect(anticoagulationDays('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
    expect(anticoagulationDays('2026-12-09', '2026-12-09')).toEqual([]);
    expect(anticoagulationDays('2026-12-09', '2026-12-01')).toEqual([]);
  });

  it('le dosi in una riga e di nuovo per giorno, dal giorno del controllo', () => {
    const doses = [
      { on: '2026-12-30', dose: '1' },
      { on: '2026-12-31', dose: '1/2' },
      { on: '2027-01-01', dose: '3/4' },
    ];
    const text = anticoagulantDosesText(doses);
    expect(text).toBe('1; 1/2; 3/4');
    expect(anticoagulantDosesFromText(text, '2026-12-30')).toEqual(doses);
    expect(anticoagulantDosesFromText(' 5 ;2,5', '2026-12-09')).toEqual([
      { on: '2026-12-09', dose: '5' },
      { on: '2026-12-10', dose: '2,5' },
    ]);
    expect(anticoagulantDosesFromText('1; 1', 'non è una data')).toEqual([]);
  });
});

describe('Controlli formali di un controllo della TAO (D422)', () => {
  const on = '2026-12-09';
  const ok: AnticoagulationCheck = {
    on,
    nextControlOn: plus(on, 3),
    doses: [0, 1, 2].map((i) => ({ on: plus(on, i), dose: ['1', '1/2', '1'][i]! })),
    targetLow: '2',
    targetHigh: '3',
    source: 'studio',
  };

  it('un controllo scritto per intero non ha errori, anche senza intervallo', () => {
    expect(checkAnticoagulation(ok)).toEqual([]);
    expect(checkAnticoagulation({ ...ok, targetLow: null, targetHigh: ' ' })).toEqual([]);
    expect(checkAnticoagulation({ ...ok, source: 'referto', labResult: 'r1' })).toEqual([]);
  });

  it('il prossimo controllo dopo questo e non oltre il limite della scheda', () => {
    expect(checkAnticoagulation({ ...ok, nextControlOn: on, doses: [] })).toEqual([
      'TAO: il prossimo controllo viene dopo questo',
    ]);
    const limit = plus(on, ANTICOAGULATION_MAX_DAYS);
    const days = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ on: plus(on, i), dose: '1' }));
    expect(
      checkAnticoagulation({
        ...ok,
        nextControlOn: limit,
        doses: days(ANTICOAGULATION_MAX_DAYS),
      }),
    ).toEqual([]);
    expect(
      checkAnticoagulation({
        ...ok,
        nextControlOn: plus(limit, 1),
        doses: days(ANTICOAGULATION_MAX_DAYS + 1),
      }),
    ).toEqual(['TAO: al più 90 giorni di dosi fino al prossimo controllo']);
  });

  it('una dose per ogni giorno, nell’ordine, scritta e senza «;»', () => {
    const missing = 'TAO: serve la dose di ogni giorno fino al prossimo controllo';
    expect(checkAnticoagulation({ ...ok, doses: ok.doses.slice(0, 2) })).toEqual([missing]);
    expect(checkAnticoagulation({ ...ok, doses: [...ok.doses].reverse() })).toEqual([missing]);
    expect(
      checkAnticoagulation({ ...ok, doses: ok.doses.map((d, i) => (i ? d : { ...d, dose: ' ' })) }),
    ).toEqual([missing]);
    expect(
      checkAnticoagulation({
        ...ok,
        doses: ok.doses.map((d, i) => (i ? d : { ...d, dose: '1; 1' })),
      }),
    ).toEqual(['TAO: la dose non contiene «;», che separa i giorni']);
  });

  it('l’intervallo con tutti e due gli estremi, numeri, il primo minore', () => {
    expect(checkAnticoagulation({ ...ok, targetHigh: null })).toEqual([
      'TAO: dell’intervallo servono tutti e due gli estremi',
    ]);
    expect(checkAnticoagulation({ ...ok, targetLow: '', targetHigh: '3' })).toEqual([
      'TAO: dell’intervallo servono tutti e due gli estremi',
    ]);
    expect(checkAnticoagulation({ ...ok, targetLow: 'due' })).toEqual([
      'TAO: gli estremi dell’intervallo sono numeri, con al più due decimali',
    ]);
    expect(checkAnticoagulation({ ...ok, targetLow: '3', targetHigh: '3,0' })).toEqual([
      'TAO: il primo estremo dell’intervallo è minore del secondo',
    ]);
    expect(checkAnticoagulation({ ...ok, targetLow: '2,5', targetHigh: '3,5' })).toEqual([]);
  });

  it('l’esame del referto solo con l’INR del referto', () => {
    for (const source of ['studio', 'paziente'] as const)
      expect(checkAnticoagulation({ ...ok, source, labResult: 'r1' }), source).toEqual([
        'TAO: l’esame del referto va con l’INR del referto',
      ]);
  });
});
