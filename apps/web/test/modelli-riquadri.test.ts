import { describe, expect, it } from 'vitest';
import {
  conditionText,
  fieldRuns,
  fieldShown,
  shownValues,
  type TemplateField,
} from '../src/lib/templates';

/**
 * Le righe della tabella dei dispositivi del modello avanzato per l'assorbenza (D458): un campo per
 * dispositivo, visibile solo con le classi in cui si prescrive, nel riquadro del suo dispositivo.
 */
const field = (key: string, over: Partial<TemplateField> = {}): TemplateField => ({
  key,
  label: key,
  type: 'numero',
  required: false,
  ...over,
});

const fields: TemplateField[] = [
  field('giudizio', { type: 'scelta', options: ['Lieve', 'Grave', 'Gravissima'] }),
  field('a1', {
    group: 'Pannolone',
    onlyWhen: { field: 'giudizio', values: ['Grave', 'Gravissima'] },
  }),
  field('a2', { group: 'Pannolone', onlyWhen: { field: 'giudizio', values: ['Gravissima'] } }),
  field('b1', { group: 'Mutanda', onlyWhen: { field: 'giudizio', values: ['Lieve'] } }),
  field('nota', { type: 'testo', onlyWhen: { field: 'giudizio', value: 'Lieve' } }),
];

describe('campi con più valori e riquadri (D458)', () => {
  it('un campo si vede con uno dei valori della condizione', () => {
    const shown = (giudizio: string) =>
      fields.filter((f) => fieldShown(f, { giudizio })).map((f) => f.key);
    expect(shown('Grave')).toEqual(['giudizio', 'a1']);
    expect(shown('Gravissima')).toEqual(['giudizio', 'a1', 'a2']);
    expect(shown('Lieve')).toEqual(['giudizio', 'b1', 'nota']);
    expect(shown('')).toEqual(['giudizio']);
  });

  it('i valori dei campi che non si vedono più non partono', () => {
    expect(shownValues(fields, { giudizio: 'Lieve', a1: '30', b1: '60' })).toEqual({
      giudizio: 'Lieve',
      b1: '60',
    });
  });

  it('i campi di un riquadro insieme, una volta; gli altri da soli', () => {
    const runs = fieldRuns(fields.filter((f) => fieldShown(f, { giudizio: 'Gravissima' })));
    expect(runs.map((r) => [r.group, r.fields.map((f) => f.key)])).toEqual([
      [undefined, ['giudizio']],
      ['Pannolone', ['a1', 'a2']],
    ]);
    expect(fieldRuns(fields).map((r) => r.group)).toEqual([
      undefined,
      'Pannolone',
      'Mutanda',
      undefined,
    ]);
  });

  it('i valori della condizione nei messaggi', () => {
    expect(conditionText({ field: 'giudizio', value: 'Lieve' })).toBe('«Lieve»');
    expect(conditionText({ field: 'giudizio', values: ['Grave', 'Gravissima'] })).toBe(
      '«Grave» o «Gravissima»',
    );
    expect(conditionText({ field: 'giudizio', values: ['Lieve', 'Grave', 'Gravissima'] })).toBe(
      '«Lieve», «Grave» o «Gravissima»',
    );
  });
});
