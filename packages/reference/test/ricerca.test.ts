import { describe, expect, it } from 'vitest';
import {
  indexServices,
  loadServiceSearchData,
  normalizeSearchText,
  parseServiceSearchData,
  searchServices,
  SERVICE_SEARCH_DATA,
  type SearchableService,
} from '../src';

/**
 * Ricerca delle prestazioni per parole chiave (D153), con righe inventate nella forma di un
 * catalogo regionale. Le righe vere dei cataloghi delle regioni si provano nei loro pacchetti.
 */
const DATA = loadServiceSearchData(SERVICE_SEARCH_DATA);
const ROWS: [string, string, string, string][] = [
  ['P1', '87.24', 'Diagnostica Per Immagini', 'RADIOGRAFIA DI PROVA DEL RACHIDE LOMBO SACRALE'],
  ['P2', '88.93.4', 'Diagnostica Per Immagini', 'RM DI PROVA DEL RACHIDE LOMBOSACRALE'],
  ['P3', '90.68.1', 'Laboratorio', 'IGE SPECIFICHE DI PROVA: ARACHIDE'],
  ['P4', '90.37.4', 'Laboratorio', 'POTASSIO DI PROVA [S]'],
];
const items: SearchableService[] = ROWS.map(
  ([regionalCode, nationalCode, branch, description]) => ({
    regionalCode,
    nationalCode,
    branch,
    description,
  }),
);
const index = indexServices(items, DATA);
const codes = (query: string) => searchServices(index, query, 50).map((h) => h.item.regionalCode);

describe('ricerca delle prestazioni per parole chiave (D153)', () => {
  it('una parola trova le prestazioni che la contengono, non le parole che la contengono dentro', () => {
    expect(codes('rachide').sort()).toEqual(['P1', 'P2']);
    expect(codes('lombosacrale').sort()).toEqual(['P1', 'P2']);
    expect(codes('k')).toEqual(['P4']);
    expect(codes('')).toEqual([]);
  });
});

describe('dati della ricerca', () => {
  it('ogni sigla e ogni termine hanno la fonte; i termini sono scritti come si cercano', () => {
    for (const m of DATA.materiali) expect(m.fonte.length, m.sigla).toBeGreaterThan(0);
    for (const g of DATA.sinonimi) {
      expect(g.fonte.length).toBeGreaterThan(0);
      for (const t of [...g.termini, ...g.sigle]) expect(normalizeSearchText(t)).toBe(t);
    }
  });

  it('dati sbagliati non entrano: termine scritto male, termine in due gruppi, sigla ripetuta', () => {
    const base = { versione: '1', nota: 'prova', materiali: [], sinonimi: [] };
    const group = (termini: string[]) => ({ termini, sigle: [], nelCatalogo: 'X', fonte: 'prova' });
    expect(() => parseServiceSearchData({ ...base, sinonimi: [group(['K', 'potassio'])] })).toThrow(
      /va scritto come «k»/,
    );
    expect(() =>
      parseServiceSearchData({
        ...base,
        sinonimi: [group(['k', 'potassio']), group(['k', 'kappa'])],
      }),
    ).toThrow(/in due gruppi/);
    const material = { sigla: 'S', significato: 'siero', fonte: 'prova' };
    expect(() => parseServiceSearchData({ ...base, materiali: [material, material] })).toThrow(
      /ripetuta/,
    );
  });
});
