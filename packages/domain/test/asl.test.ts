import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ASL_CODE,
  ASL_LIST,
  ASL_SOURCE,
  findHealthUnit,
  healthUnitLabel,
  healthUnitsOfRegion,
} from '../src';

/**
 * Elenco delle ASL dal dataset del Ministero della Salute (D267): è il controllo del codice ASL
 * del medico, che entra, dove la regione lo chiede, nel modo in cui il programma si presenta alla
 * regione (D266, D301). Le aziende di una regione con il suo pacchetto si provano nel pacchetto.
 */
describe('elenco delle ASL del Ministero (D267)', () => {
  it('codici di tre cifre, unici dentro ogni regione', () => {
    expect(ASL_LIST.length).toBe(106);
    const seen = new Set<string>();
    for (const a of ASL_LIST) {
      expect(a.code, a.name).toMatch(ASL_CODE);
      expect(a.regionCode, a.regionName).toMatch(/^\d{3}$/);
      const key = `${a.regionCode}-${a.code}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
  });

  it('la regione si riconosce dal nome scritto nei dati dello studio', () => {
    expect(healthUnitsOfRegion('emilia romagna ')).toHaveLength(8);
    expect(healthUnitsOfRegion('Valle d’Aosta')).toHaveLength(1);
    expect(healthUnitsOfRegion("VALLE D'AOSTA")).toHaveLength(1);
    expect(healthUnitsOfRegion('Emilia-Romagna')).toHaveLength(8);
    expect(healthUnitsOfRegion('Atlantide')).toBeNull();
    expect(healthUnitsOfRegion(null)).toBeNull();
    // Lo stesso codice cambia significato da una regione all'altra: senza regione vale il primo.
    expect(findHealthUnit('301', 'LOMBARDIA')).toBeNull();
    expect(findHealthUnit('321', 'LOMBARDIA')?.regionName).toBe('LOMBARDIA');
    expect(findHealthUnit('301')).toBe(ASL_LIST.find((a) => a.code === '301'));
    expect(findHealthUnit('999')).toBeNull();
  });

  it('come appare un’azienda in un elenco: codice e nome, con la regione se serve', () => {
    const unit = findHealthUnit('321', 'LOMBARDIA')!;
    expect(healthUnitLabel(unit)).toBe(`321 – ${unit.name}`);
    expect(healthUnitLabel(unit, true)).toBe(`321 – ${unit.name} (LOMBARDIA)`);
  });

  it('l’impronta del file del Ministero è quella registrata in docs/provenienze.md', () => {
    const doc = readFileSync(
      join(import.meta.dirname, '..', '..', '..', 'docs', 'provenienze.md'),
      'utf8',
    );
    const row = doc.split('\n').find((l) => l.includes('ASL_2010-2026.csv'));
    expect(row, 'riga del dataset delle ASL in docs/provenienze.md').toBeDefined();
    expect(row).toContain(ASL_SOURCE.sha256);
    expect(row).toContain(ASL_SOURCE.bytes.toLocaleString('it-IT'));
    expect(ASL_SOURCE.year).toBe(2026);
  });
});
