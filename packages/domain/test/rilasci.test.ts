import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROGRAM_VERSION, VERSION_PATTERN } from '../src/release';

/** Numerazione dei rilasci (D306): la versione del programma è l'ultima del registro. */
const REGISTER = join(import.meta.dirname, '..', '..', '..', 'docs', 'rilasci.md');
/** L'impronta dei moduli del CDA2 e del Gateway (D305), aggiornata da `accreditamento:impronta`. */
const FINGERPRINT = join(
  import.meta.dirname,
  '..',
  '..',
  'integrations',
  'accreditamento',
  'impronta-moduli.json',
);

/** Le righe dei rilasci, divise nelle colonne. */
const releaseRows = () =>
  readFileSync(REGISTER, 'utf8')
    .split('\n')
    .filter((l) => /^\|\s*\d+\.\d+\.\d+\s*\|/.test(l))
    .map((l) => l.split('|').map((c) => c.trim()));

const parts = (v: string) => v.split('.').map(Number);
const compare = (a: string, b: string) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return 0;
};

describe('rilasci (D306)', () => {
  it('la versione del programma è X.Y.Z ed è l’ultima del registro, in ordine crescente', () => {
    expect(PROGRAM_VERSION).toMatch(VERSION_PATTERN);
    const versions = releaseRows().map((cells) => cells[1]!);
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.at(-1)).toBe(PROGRAM_VERSION);
    for (let i = 1; i < versions.length; i++)
      expect(compare(versions[i - 1]!, versions[i]!), versions[i]).toBeLessThan(0);
  });

  it('l’ultimo rilascio ha l’impronta dei moduli del Gateway di oggi (D305)', () => {
    // Se i moduli cambiano, il rilascio non è equivalente a quello accreditato: la riga nuova del
    // registro lo deve dire con l'impronta nuova, non con quella del rilascio di prima.
    const { sha256 } = JSON.parse(readFileSync(FINGERPRINT, 'utf8')) as { sha256: string };
    const shown = releaseRows().at(-1)![4]!.replace(/[`…]/g, '');
    expect(shown).toMatch(/^[0-9a-f]{12,64}$/);
    expect(sha256.startsWith(shown), `${shown} contro ${sha256}`).toBe(true);
  });

  it('una versione scritta male non passa', () => {
    for (const bad of ['1.0', '1.0.0.0', '01.0.0', 'v1.0.0', '1.0.0-beta'])
      expect(VERSION_PATTERN.test(bad), bad).toBe(false);
    expect(VERSION_PATTERN.test('0.10.3')).toBe(true);
  });
});
