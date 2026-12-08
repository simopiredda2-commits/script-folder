import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './nome-prodotto';

/**
 * Contratti di SCRIPT con gli studi (D395, D404). L'accordo sul trattamento dei dati usa le
 * clausole contrattuali tipo della Commissione (decisione di esecuzione (UE) 2021/915), che non si
 * modificano (clausola 2): qui si controlla che il testo delle clausole sia ancora quello copiato
 * dalla fonte e confrontato parola per parola l'8/12/2026, con le opzioni scelte (`docs/contratti`,
 * `docs/provenienze.md`). Le parole si confrontano senza punteggiatura, spazi e maiuscole, che
 * Prettier e l'impaginazione possono cambiare.
 */
const ACCORDO = 'docs/contratti/accordo-trattamento-dati.md';
const PAROLE = 3145;
const IMPRONTA = '3173b22e273ddb85d436600cdef801e25c60f0bc275119992f54181d6c44fef9';

function clausole(): string {
  const text = readFileSync(join(repoRoot, ACCORDO), 'utf-8');
  const start = text.indexOf('## Sezione I\n');
  const end = text.indexOf('## Allegato I ');
  expect(start, 'inizio delle clausole').toBeGreaterThan(0);
  expect(end, 'fine delle clausole').toBeGreaterThan(start);
  return text.slice(start, end);
}

describe("clausole tipo nell'accordo sul trattamento dei dati", () => {
  it('sono il testo della decisione (UE) 2021/915, parola per parola', () => {
    const words =
      clausole()
        .toLowerCase()
        .match(/[a-zàèéìòù0-9]+/g) ?? [];
    expect(words.length).toBe(PAROLE);
    expect(createHash('sha256').update(words.join(' ')).digest('hex')).toBe(IMPRONTA);
  });

  it('non lasciano opzioni aperte', () => {
    const text = clausole();
    expect(text).not.toMatch(/OPZIONE|SPECIFICARE|scegliere l'opzione/);
    expect(text).toContain('con un anticipo di almeno 30 giorni');
  });
});
