import { composeNre, nreLotPrefix, nreProblem, splitNre, type NreLotCode } from '@mmg/domain';
import { describe, expect, it } from 'vitest';

/** L'esempio della V06 del SAR (4.1, p. 10–11): lotto «010 A0 4 000000» (D269). */
const V06: NreLotCode = { regionCode: '010', groupCode: 'A0', lotType: '4', lotCode: '000000' };

describe('lotti di NRE della Regione Piemonte: l’esempio della V06 (D269)', () => {
  it('dal lotto dell’esempio la cartella genera da …000 a …999, e ci torna', () => {
    expect(nreLotPrefix(V06)).toBe('010A04000000');
    expect(composeNre(V06, 0)).toBe('010A04000000000');
    expect(composeNre(V06, 999)).toBe('010A04000000999');
    for (const n of [0, 1, 500, 999]) expect(nreProblem(composeNre(V06, n))).toBeNull();
    expect(splitNre('010A04000000042')).toEqual({ prefix: '010A04000000', progressive: 42 });
  });
});
