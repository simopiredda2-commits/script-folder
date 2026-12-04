import { REGIONAL_PACKAGES } from '@mmg/regions';
import { describe, expect, it } from 'vitest';
import { influenzaListDeadline, loadInfluenzaCatalog } from '../../../src/influenza';

const piemonte = REGIONAL_PACKAGES.find((p) => p.key === 'piemonte')!;

describe('antinfluenzale nel Piemonte: AIR 2024, art. 37, punto 7, e nota del 25/09/2026 (D354)', () => {
  const c = loadInfluenzaCatalog(piemonte);

  it('l’elenco dei vaccinati: categoria fino a 64 anni, entro il 31 gennaio dell’anno dopo', () => {
    expect(c.versione).toBe('2026-12-04.1 + 2026-12-04.1');
    expect(c.elenco).toMatchObject({
      categoria_fino_a_anni: 64,
      entro_il: { giorno: 31, mese: 1 },
      fonte: 'AIR 2024, art. 37, punto 7',
    });
    expect(c.elenco!.atto).toMatch(/31-8647/);
    expect(c.elenco!.contenuto).toMatch(/ultra-sessantaquattrenni/);
    expect(c.elenco!.compenso).toMatch(/allegato 6/);
    expect(influenzaListDeadline('2026-2027', c.elenco)).toBe('2027-01-31');
  });

  it('la stagione 2026-2027: dal 13 ottobre per i medici, con il personale scolastico', () => {
    const s = c.stagioni.find((x) => x.stagione === '2026-2027')!;
    expect(s.inizio).toBe('2026-10-13');
    expect(s.atti[1]).toMatch(/prot\. 22528 del 25\/09\/2026/);
    expect(s.registrazione).toMatch(/Anagrafe Vaccinale Nazionale/);
    expect(s.categorie).toHaveLength(30);
    expect(s.categorie.at(-1)).toMatchObject({
      codice: 'PERSONALE-SCOLASTICO',
      gruppo: 'SERVIZI-LAVORATORI',
      fonte: expect.stringMatching(/vaccinazione-antinfluenzale-2026/),
    });
  });
});
