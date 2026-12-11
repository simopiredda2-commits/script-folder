import { describe, expect, it } from 'vitest';
import { REGIONAL_PACKAGES } from '@mmg/regions';
import { loadScaleCatalog } from '../../../src/scales';

const national = loadScaleCatalog(null);

describe('scale del pacchetto del Piemonte (D467)', () => {
  it('la sintesi della valutazione sanitaria della Cartella Geriatrica dell’UVG', () => {
    const piemonte = REGIONAL_PACKAGES.find((p) => p.key === 'piemonte')!;
    const regional = loadScaleCatalog(piemonte);
    const added = regional.filter((s) => !national.some((n) => n.chiave === s.chiave));
    expect(added.map((s) => [s.chiave, s.versione, s.minimo, s.massimo])).toEqual([
      ['uvg-sintesi-sanitaria', 'piemonte-dd-381-2016', 0, 14],
    ]);
    const s = added[0]!;
    // Il punteggio sanitario della D.D. 381/2016: Barthel funzionale e mobilità da 0 a 3,
    // IADL, SPMSQ, A.Di.Co. e D.M.I. da 0 a 2, con i punti della sintesi a pagina 38.
    expect(s.voci.map((v) => [v.chiave, v.opzioni.map((o) => o.punti)])).toEqual([
      ['barthel-funzionale', [0, 2, 3]],
      ['barthel-mobilita', [0, 2, 3]],
      ['iadl', [0, 1, 2]],
      ['spmsq', [0, 1, 2]],
      ['adico', [0, 1, 2]],
      ['dmi', [0, 1, 2]],
    ]);
    expect(s.fonti[0]!.sha256).toBe(
      '2576cfd5f3b13feefd71d6aa2b1366f25de2e31751d833919bde48bcc872bc04',
    );
    expect(s.controllato_da).toBeNull();
    // Nessuna scala di altri autori: il catalogo della regione è quello nazionale più la sintesi.
    expect(regional.map((r) => r.chiave).sort()).toEqual(
      [...national.map((n) => n.chiave), s.chiave].sort(),
    );
  });
});
