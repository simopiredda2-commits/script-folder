import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACCREDITED_MODULES,
  EXCLUDED_MODULES,
  moduleFingerprint,
  recordedFingerprint,
  REPO_ROOT,
} from '../src/fse/module-fingerprint';

/**
 * Impronta dei moduli del CDA2 e del colloquio con il Gateway (D305): un rilascio è equivalente a
 * quello accreditato solo se non li cambia (README di it-fse-accreditamento-v2).
 */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.ts')) out.push(relative(REPO_ROOT, p));
    }
  };
  walk(join(REPO_ROOT, dir));
  return out;
}

describe('impronta dei moduli del Fascicolo (D305)', () => {
  it('l’impronta registrata è quella dei moduli di oggi', () => {
    const recorded = recordedFingerprint();
    expect(recorded.modules).toEqual([...ACCREDITED_MODULES]);
    expect(
      moduleFingerprint(),
      'I moduli del CDA2 o del colloquio con il Gateway sono cambiati: il rilascio non è equivalente ' +
        'a quello accreditato e la fase 1 va rifatta. Aggiornare l’impronta con ' +
        '«pnpm --filter @mmg/integrations accreditamento:impronta» e annotare il cambiamento in ' +
        'docs/avanzamento.md.',
    ).toBe(recorded.sha256);
  });

  it('ogni file del Fascicolo è nell’impronta o escluso con il motivo', () => {
    const excluded = (f: string) =>
      Object.keys(EXCLUDED_MODULES).some((e) => (e.endsWith('/') ? f.startsWith(e) : f === e));
    const files = [
      ...filesUnder('packages/integrations/src/fse'),
      ...filesUnder('apps/api/src/fse'),
    ];
    expect(files.length).toBeGreaterThan(15);
    const unlisted = files.filter((f) => !ACCREDITED_MODULES.includes(f) && !excluded(f));
    expect(unlisted, 'File del Fascicolo da mettere nell’impronta o tra gli esclusi').toEqual([]);
  });

  it('l’impronta cambia se cambia un modulo', () => {
    const all = moduleFingerprint();
    expect(moduleFingerprint(ACCREDITED_MODULES.slice(1))).not.toBe(all);
    expect(moduleFingerprint([...ACCREDITED_MODULES].reverse())).not.toBe(all);
  });
});
