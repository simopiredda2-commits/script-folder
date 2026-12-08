import { describe, expect, it } from 'vitest';
import { announcementWarnings, type NewAnnouncement } from '../src/service-info/announcements';
import {
  easterSunday,
  isWorkingDay,
  nationalHolidays,
  workingDaysBetween,
} from '../src/service-info/holidays';

/**
 * Festivi nazionali e fasce delle manutenzioni (D405, D406), sulle leggi lette su Normattiva
 * l'8/12/2026: legge n. 260/1949, art. 2; legge n. 54/1977, art. 1; DPR n. 792/1985, art. 1;
 * legge n. 336/2000, art. 1.
 */
describe('festivi nazionali (D406)', () => {
  it('la Pasqua dell’algoritmo di Meeus', () => {
    expect(easterSunday(2000)).toBe('2000-04-23');
    expect(easterSunday(2019)).toBe('2019-04-21');
    expect(easterSunday(2024)).toBe('2024-03-31');
    expect(easterSunday(2025)).toBe('2025-04-20');
    expect(easterSunday(2026)).toBe('2026-04-05');
    expect(easterSunday(2027)).toBe('2027-03-28');
  });

  it('i giorni delle leggi, con il 4 ottobre dal 2026 e senza i giorni tolti nel 1977', () => {
    expect(nationalHolidays(2026)).toEqual([
      '2026-01-01',
      '2026-01-06',
      '2026-04-06',
      '2026-04-25',
      '2026-05-01',
      '2026-06-02',
      '2026-08-15',
      '2026-10-04',
      '2026-11-01',
      '2026-12-08',
      '2026-12-25',
      '2026-12-26',
    ]);
    expect(nationalHolidays(2025)).not.toContain('2025-10-04');
    expect(nationalHolidays(2025)).toContain('2025-04-21');
    for (const removed of ['03-19', '06-29', '11-04'])
      expect(nationalHolidays(2027).map((d) => d.slice(5))).not.toContain(removed);
  });

  it('i giorni lavorativi: dal lunedì al venerdì, fuori dai festivi', () => {
    expect(isWorkingDay('2026-12-08')).toBe(false);
    expect(isWorkingDay('2026-12-09')).toBe(true);
    expect(isWorkingDay('2026-12-12')).toBe(false);
    expect(isWorkingDay('2026-12-13')).toBe(false);
    expect(workingDaysBetween('2026-12-01', '2026-12-12')).toBe(7);
    expect(workingDaysBetween('2026-12-11', '2026-12-12')).toBe(0);
  });
});

describe('fasce delle manutenzioni (livelli di servizio, 2.1 e 2.2)', () => {
  const maintenance = (from: string, to: string, shown: string): NewAnnouncement => ({
    kind: 'maintenance',
    text: 'Prova.',
    startsAt: new Date(from),
    endsAt: new Date(to),
    showFrom: new Date(shown),
    author: 'Operatore di prova',
  });

  it('di notte, di domenica o in un festivo, annunciata in tempo: nessun avvertimento', () => {
    // Ore di Roma in dicembre: UTC + 1.
    expect(
      announcementWarnings(
        maintenance('2026-12-12T21:00:00Z', '2026-12-13T00:30:00Z', '2026-12-01T08:00:00Z'),
      ),
    ).toEqual([]);
    expect(
      announcementWarnings(
        maintenance('2026-12-20T09:00:00Z', '2026-12-20T11:00:00Z', '2026-12-10T08:00:00Z'),
      ),
    ).toEqual([]);
    expect(
      announcementWarnings(
        maintenance('2026-12-08T09:00:00Z', '2026-12-08T11:00:00Z', '2026-11-27T08:00:00Z'),
      ),
    ).toEqual([]);
  });

  it('di giorno in un giorno feriale, troppo lunga o annunciata tardi: gli avvertimenti', () => {
    const w = announcementWarnings(
      maintenance('2026-12-15T04:00:00Z', '2026-12-15T09:30:00Z', '2026-12-11T08:00:00Z'),
    );
    expect(w).toHaveLength(3);
    expect(w[0]).toContain('5,5 ore');
    expect(w[1]).toContain('conta come indisponibilità');
    expect(w[2]).toBe('Si vede con 1 giorno lavorativo intero di anticipo: ne servono almeno 5.');
    // Un cambiamento non ha fasce né durata, ma lo stesso preavviso (D406): da venerdì 4/12 a
    // martedì 15/12 ci sono 5 giorni lavorativi interi (7, 9, 10, 11 e 14: l'8 è festivo).
    const change = (shown: string): NewAnnouncement => ({
      ...maintenance('2026-12-15T09:00:00Z', '2026-12-15T09:00:00Z', shown),
      kind: 'change',
      endsAt: null,
    });
    expect(announcementWarnings(change('2026-12-04T08:00:00Z'))).toEqual([]);
    expect(announcementWarnings(change('2026-12-07T08:00:00Z'))).toEqual([
      'Si vede con 4 giorni lavorativi interi di anticipo: ne servono almeno 5.',
    ]);
  });
});
