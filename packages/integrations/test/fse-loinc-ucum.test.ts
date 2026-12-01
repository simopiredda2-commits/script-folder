import { describe, expect, it } from 'vitest';
import {
  FSE_DICTIONARIES,
  fseDictionary,
  loincCodes,
  loincEntry,
  searchDictionary,
  ucumUnit,
} from '../src';

/**
 * Il dizionario LOINC intero e le unità UCUM del Ministero (D310): gli esami si scelgono dal
 * dizionario che il Gateway conosce, le unità si riconoscono solo se sono un codice UCUM esatto.
 */
describe('LOINC e UCUM del Ministero (D310)', () => {
  it('il codice LOINC si trova con la descrizione del file, in inglese', () => {
    expect(loincEntry('2345-7')).toEqual({ code: '2345-7', description: 'Glucose [Mass/Vol]' });
    expect(loincEntry('4548-4')?.description).toBe('HbA1c (Bld) [Mass fraction]');
    expect(loincEntry('9999-9')).toBeUndefined();
    expect(loincCodes()).toHaveLength(109334);
  });

  it('la ricerca: prima il codice, poi le descrizioni che cominciano con la parola, le più corte', () => {
    const codes = (q: string, n = 6) => searchDictionary(loincCodes(), q, n).map((e) => e.code);
    expect(codes('2345')[0]).toBe('2345-7');
    expect(codes('glucose bld', 1)).toEqual(['2339-0']);
    expect(codes('hba1c')).toContain('4548-4');
    // Le parole in italiano non ci sono: il dizionario del Ministero è in inglese.
    expect(codes('colesterolo')).toEqual([]);
  });

  it('l’unità UCUM è esatta: maiuscole e minuscole contano', () => {
    expect(ucumUnit('mg/dL')?.description).toBe('milligram per deciliter');
    expect(ucumUnit('mg/dl')).toBeUndefined();
    expect(ucumUnit('mmol/L')).toBeDefined();
    expect(ucumUnit('%')).toBeDefined();
    expect(fseDictionary(FSE_DICTIONARIES.ucum)).toHaveLength(1357);
    expect(
      searchDictionary(fseDictionary(FSE_DICTIONARIES.ucum), 'milligram deciliter', 1).map(
        (e) => e.code,
      ),
    ).toEqual(['mg/dL']);
  });
});
