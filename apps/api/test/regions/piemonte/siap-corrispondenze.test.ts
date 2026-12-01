import { describe, expect, it } from 'vitest';
import { ppipMappings } from '../../../src/siap/ppip-mapping';

/**
 * La corrispondenza della voce dell'accordo integrativo regionale del Piemonte fra le prestazioni
 * aggiuntive con il dettaglio della tipologia «PIPP» del SIAP (D291), da controllare.
 */
describe('corrispondenze del SIAP per l’accordo regionale del Piemonte (D291)', () => {
  const m = ppipMappings();

  it('la voce AIR35.4 ha il suo dettaglio; nella serie dell’ACN è «Altro»', () => {
    expect(m.detail('piemonte-prestazioni-aggiuntive', 'AIR35.4')).toBe(10);
    expect(m.detail('acn-prestazioni-aggiuntive', 'AIR35.4')).toBe(m.other);
  });
});
