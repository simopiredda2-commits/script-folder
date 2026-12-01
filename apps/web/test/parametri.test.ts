// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { limitsText, type MeasureSetting } from '../src/lib/clinical';
import { ageText } from '../src/lib/format';
import { monthsBefore } from '../src/pages/MeasurementsPage';

/** Un giorno di oggi a mezzogiorno, per non dipendere dall'ora della prova. */
const on = (day: string) => new Date(`${day}T12:00:00`);

describe('età in parole (D312)', () => {
  it('in giorni nel primo mese, in mesi fino ai due anni, poi in anni', () => {
    expect(ageText('2026-12-01', on('2026-12-01'))).toBe('0 giorni');
    expect(ageText('2026-11-30', on('2026-12-01'))).toBe('1 giorno');
    expect(ageText('2026-11-02', on('2026-12-01'))).toBe('29 giorni');
    expect(ageText('2026-11-01', on('2026-12-01'))).toBe('1 mese');
    expect(ageText('2026-06-15', on('2026-12-01'))).toBe('5 mesi');
    expect(ageText('2024-12-02', on('2026-12-01'))).toBe('23 mesi');
    expect(ageText('2024-12-01', on('2026-12-01'))).toBe('2 anni');
    expect(ageText('1995-12-12', on('2026-12-01'))).toBe('30 anni');
    // Un mese pieno si conta dal giorno di nascita: il 31 gennaio, a fine febbraio, non è ancora un mese.
    expect(ageText('2026-01-31', on('2026-02-28'))).toBe('28 giorni');
  });
});

describe('periodi del grafico dei parametri (D312)', () => {
  it('lo stesso giorno n mesi prima, o l’ultimo del mese se quel giorno non c’è', () => {
    expect(monthsBefore('2026-12-01', 3)).toBe('2026-09-01');
    expect(monthsBefore('2026-12-01', 12)).toBe('2025-12-01');
    expect(monthsBefore('2026-03-31', 1)).toBe('2026-02-28');
    expect(monthsBefore('2028-03-31', 1)).toBe('2028-02-29');
    expect(monthsBefore('2026-01-15', 60)).toBe('2021-01-15');
  });
});

describe('limiti dello studio in parole', () => {
  const peso: MeasureSetting = {
    chiave: 'peso',
    nome: 'Peso',
    unitaPrincipale: 'kg',
    unita: 'g',
    unitaPossibili: ['kg', 'g'],
    minimo: null,
    massimo: null,
    massimoFisico: null,
  };
  it('come nel servizio, nell’unità principale', () => {
    expect(limitsText(peso)).toBeNull();
    expect(limitsText({ ...peso, minimo: 0.3, massimo: 400 })).toBe('da 0,3 a 400 kg');
    expect(limitsText({ ...peso, massimo: 400 })).toBe('fino a 400 kg');
    expect(limitsText({ ...peso, minimo: 1 })).toBe('da 1 kg in su');
  });
});
