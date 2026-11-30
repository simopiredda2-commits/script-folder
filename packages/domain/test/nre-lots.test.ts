import { describe, expect, it } from 'vitest';
import {
  composeNre,
  NRE_LOT_SIZE,
  nreLotPrefix,
  nreLotProblem,
  nreProblem,
  splitNre,
  type NreLotCode,
} from '../src';

/**
 * Un lotto inventato, nella forma dei lotti da 1000 NRE (D269): regione, raggruppamento,
 * identificativo e codice del lotto. L'esempio della regione che li dà sta nel suo pacchetto.
 */
const LOT: NreLotCode = { regionCode: '999', groupCode: 'ZZ', lotType: '4', lotCode: '123000' };

describe('lotti di NRE (D269)', () => {
  it('da un lotto la cartella genera da …000 a …999', () => {
    expect(NRE_LOT_SIZE).toBe(1000);
    expect(nreLotPrefix(LOT)).toBe('999ZZ4123000');
    expect(composeNre(LOT, 0)).toBe('999ZZ4123000000');
    expect(composeNre(LOT, 999)).toBe('999ZZ4123000999');
    expect(composeNre(LOT, 42)).toBe('999ZZ4123000042');
    for (const n of [0, 1, 500, 999]) expect(nreProblem(composeNre(LOT, n))).toBeNull();
  });

  it('fuori dal lotto non si genera niente', () => {
    expect(() => composeNre(LOT, 1000)).toThrow(/Progressivo fuori dal lotto: 1000/);
    expect(() => composeNre(LOT, -1)).toThrow(/Progressivo fuori dal lotto/);
    expect(() => composeNre(LOT, 1.5)).toThrow(/Progressivo fuori dal lotto/);
  });

  it('un lotto in un’altra forma si rifiuta, con il motivo', () => {
    expect(nreLotProblem(LOT)).toBeNull();
    expect(nreLotProblem({ ...LOT, regionCode: '10' })).toMatch(/regione/);
    expect(nreLotProblem({ ...LOT, groupCode: 'a0' })).toMatch(/raggruppamento/);
    expect(nreLotProblem({ ...LOT, lotType: '8' })).toMatch(/identificativo del lotto/);
    // Un codice di 5 o 7 cifre non è quello di un lotto da 1000: gli NRE non tornerebbero di 15.
    expect(nreLotProblem({ ...LOT, lotCode: '00000' })).toMatch(/6 cifre/);
    expect(nreLotProblem({ ...LOT, lotCode: '0000000' })).toMatch(/6 cifre/);
    expect(() => composeNre({ ...LOT, lotCode: '12345' }, 0)).toThrow(/6 cifre/);
  });

  it('dall’NRE si torna al lotto e al progressivo', () => {
    expect(splitNre('999ZZ4123000042')).toEqual({ prefix: '999ZZ4123000', progressive: 42 });
    expect(splitNre('999ZZ412300004X')).toBeNull();
    expect(splitNre('999ZZ412300004')).toBeNull();
  });
});
