import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRODUCT_NAME } from '../brand';
import { findNameOccurrences } from './nome-prodotto';

describe('nome del prodotto', () => {
  it('compare solo in packages/brand: mai in apps/, packages/, sync/, fixtures/, scripts/, deploy/, scanner/', () => {
    const found = findNameOccurrences();
    const report = found.map((o) => `${o.file}:${o.line}  ${o.text}`).join('\n');
    expect(found, `Nome del prodotto fuori da packages/brand:\n${report}`).toEqual([]);
  });

  it('la ricerca funziona: senza eccezione trova il nome in packages/brand/brand.ts', () => {
    const found = findNameOccurrences(undefined, ['packages/brand'], null);
    expect(found.some((o) => o.file.endsWith('brand.ts') && o.line > 0)).toBe(true);
  });

  it('una copia di terzi si salta solo finché ha l’impronta dell’originale (D305)', () => {
    const root = mkdtempSync(join(tmpdir(), 'nome-'));
    try {
      mkdirSync(join(root, 'packages', 'terzi'), { recursive: true });
      const rel = join('packages', 'terzi', 'vocabolario.xsd');
      const content = `<xs:enumeration value="${PRODUCT_NAME.toUpperCase()}"/>\n`;
      writeFileSync(join(root, rel), content);
      const original = createHash('sha256').update(content).digest('hex');
      // Con l'impronta dell'originale la copia si salta.
      expect(findNameOccurrences(root, ['packages'], null, new Map([[rel, original]]))).toEqual([]);
      // Con un'altra impronta (il file è cambiato) si controlla come gli altri.
      const changed = findNameOccurrences(
        root,
        ['packages'],
        null,
        new Map([[rel, '0'.repeat(64)]]),
      );
      expect(changed.map((o) => o.file)).toEqual([rel]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
