import { describe, expect, it } from 'vitest';
import { REGIONAL_PACKAGES } from '../src';

/**
 * L'anagrafe regionale degli assistiti dei pacchetti (D302): ogni pacchetto che la dà ha il nome
 * con tutte le sue parole, una variabile per l'ora del controllo di ogni notte nella forma delle
 * variabili d'ambiente, diversa da quella degli altri pacchetti, e un servizio che si crea; nel
 * manifesto la parte dell'anagrafe sta «nel pacchetto» se e solo se il pacchetto la dà.
 */
describe('anagrafe regionale dei pacchetti (D302)', () => {
  const withRegistry = REGIONAL_PACKAGES.filter((p) => p.integrations?.registry);

  it('nome con tutte le parole, variabile del giro di notte nella forma giusta e unica', () => {
    for (const p of withRegistry) {
      const r = p.integrations!.registry!;
      for (const [k, v] of Object.entries(r.names)) {
        expect(typeof v, `${p.key}: ${k}`).toBe('string');
        expect(v.trim(), `${p.key}: ${k}`).not.toBe('');
      }
      // Ogni parola con la preposizione contiene il nome.
      for (const k of ['the', 'in', 'from', 'with', 'of', 'on'] as const)
        expect(r.names[k], `${p.key}: ${k}`).toContain(r.names.name);
      expect(r.nightRunVariable).toMatch(/^[A-Z][A-Z0-9_]*$/);
    }
    const variables = withRegistry.map((p) => p.integrations!.registry!.nightRunVariable);
    expect(new Set(variables).size).toBe(variables.length);
  });

  it('il servizio dell’anagrafe si crea, con il suo ambiente', () => {
    for (const p of withRegistry) {
      const g = p.integrations!.registry!.gateway({ now: () => new Date('2026-11-30T09:00:00Z') });
      expect(['simulator', 'test', 'production']).toContain(g.environment);
      expect(typeof g.findByFiscalCode).toBe('function');
      expect(typeof g.getProfile).toBe('function');
      expect(typeof g.onNotification).toBe('function');
    }
  });

  it('nel manifesto la parte dell’anagrafe è nel pacchetto se e solo se il pacchetto la dà', () => {
    for (const p of REGIONAL_PACKAGES) {
      const part = p.parts.find((x) => x.part === 'registry');
      expect(part?.where === 'package', p.key).toBe(!!p.integrations?.registry);
    }
  });
});
