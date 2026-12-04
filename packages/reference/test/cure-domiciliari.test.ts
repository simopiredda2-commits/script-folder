import { describe, expect, it } from 'vitest';
import { loadHomeCareCatalog, mergeHomeCare, type HomeCareFile } from '../src/home-care';

describe('cure domiciliari: il catalogo nazionale (D353)', () => {
  const c = loadHomeCareCatalog(null);

  it('ADI e ADP con il compenso per accesso dell’accordo nazionale', () => {
    expect(c.assistenze.map((a) => a.codice)).toEqual(['ADI', 'ADP']);
    expect(c.voci.map((v) => [v.codice, v.compenso])).toEqual([
      ['ADI-ACCESSO', '18.90'],
      ['ADP-ACCESSO', '18.90'],
    ]);
    expect(c.voci.every((v) => /allegato [89], art\. 5, comma 1/.test(v.fonte))).toBe(true);
  });

  it('il riepilogo al Distretto entro il giorno 10 del mese dopo', () => {
    expect(c.riepiloghi.map((r) => [r.assistenza, r.entro_il_giorno])).toEqual([
      ['ADI', 10],
      ['ADP', 10],
    ]);
  });

  it('una voce di un’assistenza che non c’è non entra', () => {
    const file: HomeCareFile = {
      versione: '2026-12-04.1',
      atto: 'Atto di prova',
      in_vigore_dal: '2026-01-01',
      trascritto_da: 'prova',
      trascritto_il: '2026-12-04',
      controllato_da: null,
      nota: 'prova',
      assistenze: [{ codice: 'ADI', nome: 'Assistenza domiciliare integrata', fonte: 'prova' }],
      voci: [
        {
          codice: 'XYZ-1',
          assistenza: 'XYZ',
          descrizione: 'prova',
          compenso: '1.00',
          fonte: 'prova',
        },
      ],
      riepiloghi: [],
    };
    expect(() => mergeHomeCare([file])).toThrow(/assistenza che non c'è \(XYZ\)/);
  });
});
