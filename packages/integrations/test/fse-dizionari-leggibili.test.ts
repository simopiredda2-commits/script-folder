import { describe, expect, it } from 'vitest';
import {
  FSE_DICTIONARIES,
  fseDictionary,
  icd9Procedures,
  readableDescription,
  searchDictionary,
} from '../src';

/**
 * Le descrizioni dei dizionari del Ministero con i caratteri persi (D309): i file restano come
 * sono, il lettore le corregge per mostrarle, solo nei casi senza dubbi.
 */
describe('descrizioni leggibili dei dizionari del Ministero (D309)', () => {
  it('le regole: trattino, apostrofo, «À» maiuscola, «più» e «à»', () => {
    expect(readableDescription('ADATTATORI E CONNETTORI ??? ALTRI')).toBe(
      'ADATTATORI E CONNETTORI – ALTRI',
    );
    expect(readableDescription('Sostituzione totale dell???anca')).toBe(
      'Sostituzione totale dell’anca',
    );
    expect(readableDescription('Inserzione percutanea di stent nell??? arteria carotidea')).toBe(
      'Inserzione percutanea di stent nell’arteria carotidea',
    );
    expect(readableDescription('COTILI A DOPPIA MOBILIT???')).toBe('COTILI A DOPPIA MOBILITÀ');
    expect(readableDescription('Procedure su quattro o pi?? vasi')).toBe(
      'Procedure su quattro o più vasi',
    );
    expect(readableDescription('Biopsia della cavit?? orale')).toBe('Biopsia della cavità orale');
    // Le lettere greche di alcuni codici della CND restano come sono: non si indovinano.
    expect(readableDescription('???-ENDORFINA')).toBe('???-ENDORFINA');
  });

  it('le procedure ICD-9-CM: nessun carattere perso dopo la correzione', () => {
    const procedures = icd9Procedures();
    expect(procedures).toHaveLength(4461);
    expect(procedures.filter((p) => p.description.includes('?'))).toEqual([]);
  });

  it('la CND: restano undici descrizioni, nessuna di protesi o impianti', () => {
    // Nove lettere greche della diagnostica in vitro (W) e due puntini di sospensione (Z):
    // non si indovinano.
    const left = fseDictionary(FSE_DICTIONARIES.devices)
      .filter((d) => d.description.includes('?'))
      .map((d) => d.code);
    expect(left).toEqual([
      'W01010126',
      'W0102050206',
      'W0102060502',
      'W0102100107',
      'W0102100205',
      'W0102100503',
      'W0103020405',
      'W01030601',
      'W01030603',
      'Z120306',
      'Z12050402',
    ]);
  });

  it('la ricerca: parole in qualunque ordine, senza accenti, o il codice', () => {
    const procedures = icd9Procedures();
    expect(searchDictionary(procedures, 'anca totale sostituzione').map((p) => p.code)).toContain(
      '81.51',
    );
    expect(searchDictionary(procedures, 'piu vasi').map((p) => p.code)).toContain('00.43');
    expect(searchDictionary(procedures, '81.5').map((p) => p.code)).toEqual(
      expect.arrayContaining(['81.5', '81.51', '81.52']),
    );
    expect(searchDictionary(procedures, '   ')).toEqual([]);
    expect(searchDictionary(fseDictionary(FSE_DICTIONARIES.devices), 'pace', 5)).toHaveLength(5);
  });
});
