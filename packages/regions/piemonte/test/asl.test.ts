import { findHealthUnit, healthUnitLabel, healthUnitsOfRegion } from '@mmg/domain';
import { describe, expect, it } from 'vitest';

/**
 * Le aziende sanitarie del Piemonte nell'elenco del Ministero (D267): il codice ASL del medico
 * entra nel `client_id` e in `X-Gestionale` della Regione (REL-STC-01 V08, 4.3.1 e 4.2.5).
 */
describe('aziende sanitarie del Piemonte nell’elenco del Ministero (D267)', () => {
  it('il Piemonte ha le dodici aziende del 2026, con la 301 dell’esempio della V08', () => {
    const piemonte = healthUnitsOfRegion('PIEMONTE')!;
    expect(piemonte.map((a) => a.code)).toEqual([
      '203',
      '204',
      '205',
      '206',
      '207',
      '208',
      '209',
      '210',
      '211',
      '212',
      '213',
      '301',
    ]);
    expect(findHealthUnit('301', 'PIEMONTE')?.name).toBe("ASL CITTA' DI TORINO");
    expect(healthUnitLabel(findHealthUnit('301', 'Piemonte')!)).toBe("301 – ASL CITTA' DI TORINO");
    // TO1 e TO2 sono nel file del Ministero fino al 2016; dal 2017 c'è la 301.
    expect(findHealthUnit('201', 'PIEMONTE')).toBeNull();
    expect(findHealthUnit('202', 'PIEMONTE')).toBeNull();
  });
  it('la regione si riconosce anche scritta in minuscolo, con gli spazi', () => {
    expect(healthUnitsOfRegion('piemonte ')).toHaveLength(12);
  });
});
