import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  INAIL_ERROR_FIELDS,
  INAIL_ERROR_KINDS,
  INAIL_ERROR_MESSAGES,
  INAIL_ERROR_SUBJECTS,
  INAIL_ERRORS_VERSION,
} from '@mmg/integrations';
import { readXlsx } from '@mmg/reference';
import { describe, expect, it } from 'vitest';

/**
 * La decodifica degli errori del servizio dei gestionali dell'INAIL (D319) è il file ufficiale
 * «CMI-CodificaErrori» v1.5, copiato in `packages/integrations/inail-ufficiale/`: ogni foglio
 * del programma è uguale al foglio del file, riga per riga. Una codifica nuova fa diventare rossa
 * questa prova finché le tabelle non si aggiornano.
 */
const file = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'packages',
  'integrations',
  'inail-ufficiale',
  '20260513-CMI-CodificaErrori_v1.5.xlsx',
);
const bytes = new Uint8Array(readFileSync(file));

/** Le righe di un foglio, senza l'intestazione e le righe vuote, con i testi senza spazi in coda. */
function sheet(name: string): Record<string, string> {
  const { rows } = readXlsx(bytes, { sheet: name });
  expect(rows[0]!.slice(0, 2)).toEqual(['Codice', 'Descrizione']);
  return Object.fromEntries(
    rows
      .slice(1)
      .filter((r) => (r[0] ?? '').trim() !== '')
      .map((r) => [r[0]!.trim(), (r[1] ?? '').trim()]),
  );
}

describe('codifica degli errori dell’INAIL nel programma (D319)', () => {
  it('la versione è quella del file, in produzione dal 13/05/2026', () => {
    expect(INAIL_ERRORS_VERSION).toBe('1.5');
    const versions = readXlsx(bytes, { sheet: 'Tabella delle versioni' }).rows.map((r) => r[0]);
    expect(versions).toContain('V1.5');
    expect(versions.filter((v) => /^V\d/.test(v ?? '')).at(-1)).toBe('V1.5');
  });

  it.each([
    ['Tipologia', INAIL_ERROR_KINDS, 2],
    ['Soggetto', INAIL_ERROR_SUBJECTS, 7],
    ['Campo', INAIL_ERROR_FIELDS, 87],
    ['Messaggio', INAIL_ERROR_MESSAGES, 21],
  ] as const)('foglio «%s» uguale al file', (name, table, count) => {
    const official = sheet(name);
    expect(Object.keys(official)).toHaveLength(count);
    expect({ ...table }).toEqual(official);
  });
});
