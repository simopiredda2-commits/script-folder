import { REGIONAL_PACKAGES } from '@mmg/regions';
import { describe, expect, it } from 'vitest';
import { loadHomeCareCatalog } from '../../../src/home-care';

const piemonte = REGIONAL_PACKAGES.find((p) => p.key === 'piemonte')!;

describe('cure domiciliari del Piemonte: AIR 2024, art. 35 e norma finale 12 (D353)', () => {
  const c = loadHomeCareCatalog(piemonte);

  it('ADP-PID si aggiunge ad ADI e ADP', () => {
    expect(c.assistenze.map((a) => a.codice)).toEqual(['ADI', 'ADP', 'ADP-PID']);
    expect(c.versione).toBe('2026-12-04.1 + 2026-12-04.1');
  });

  it('i compensi dell’AIR, e l’accesso in ADI a 27 euro al posto dei 18,90 dell’ACN', () => {
    expect(Object.fromEntries(c.voci.map((v) => [v.codice, v.compenso]))).toEqual({
      'ADI-ACCESSO': '27.00',
      'ADP-ACCESSO': '18.90',
      'ADI-APERTURA': '75.00',
      'ADI-DIMISSIONE': '75.00',
      'PID-SCHEDA': '75.00',
      'PID-VISITA': '40.00',
    });
    const adi = c.voci.find((v) => v.codice === 'ADI-ACCESSO')!;
    expect(adi.atto).toMatch(/31-8647/);
    expect(adi.fonte).toMatch(/art\. 35, comma 3/);
  });

  it('ogni visita ADP-PID si registra sul portale della Regione, senza un giorno del mese', () => {
    expect(c.riepiloghi.find((r) => r.assistenza === 'ADP-PID')).toMatchObject({
      entro_il_giorno: null,
      fonte: 'AIR 2024, norma finale 12',
    });
  });
});
