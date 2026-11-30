import { supplyCategoriesFor, supplyIssues } from '@mmg/domain';
import { describe, expect, it } from 'vitest';
import { piemonte } from '../index';
import { PIEMONTE_SUPPLY_RULES } from '../supplies';

/**
 * Le regole del Piemonte per i presidi (D2, D238, D303), dal vademecum della Regione per i malati
 * cronici (2023), cap. 6: le medicazioni avanzate la prima volta dallo specialista, poi dal medico
 * di famiglia per al massimo 6 mesi.
 */
describe('presidi nel pacchetto del Piemonte (D303)', () => {
  it('il manifesto dà le regole, e la parte dei presidi è nel pacchetto', () => {
    expect(piemonte.supplies).toBe(PIEMONTE_SUPPLY_RULES);
    expect(piemonte.parts.find((p) => p.part === 'supplies')?.where).toBe('package');
  });

  it('medicazioni avanzate: specialista prima, poi il medico di famiglia per al massimo 6 mesi', () => {
    const base = {
      category: 'medicazione_avanzata' as const,
      prescriber: 'mmg' as const,
      startOn: '2026-11-18',
      firstSpecialist: 'Specialista inventato',
      firstSpecialistOn: '2026-10-01',
    };
    expect(supplyIssues({ ...base, months: 6 }, PIEMONTE_SUPPLY_RULES)).toEqual([]);
    expect(supplyIssues({ ...base, months: 7 }, PIEMONTE_SUPPLY_RULES)).toEqual([
      'Medicazioni avanzate: il medico di famiglia le prescrive per al massimo 6 mesi',
    ]);
  });

  it('le fonti del vademecum dopo quelle del DPCM LEA', () => {
    const source = (key: string) =>
      supplyCategoriesFor(PIEMONTE_SUPPLY_RULES).find((c) => c.key === key)!.source;
    expect(source('diabetici')).toBe(
      'DPCM 12/1/2017 (LEA), art. 13 e allegato 3; Regione Piemonte, vademecum per i malati cronici (2023), cap. 6: piano di automonitoraggio glicemico',
    );
    expect(source('medicazione_tradizionale')).toBe(
      'Regione Piemonte, vademecum per i malati cronici (2023), cap. 6.5',
    );
    expect(source('medicazione_avanzata')).toMatch(/cap\. 6\.5: la prima volta lo specialista/);
  });
});
