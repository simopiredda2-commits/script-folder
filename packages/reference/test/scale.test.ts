import { describe, expect, it } from 'vitest';
import { REGIONAL_PACKAGES } from '@mmg/regions';
import {
  checkScaleAnswers,
  findScale,
  loadScaleCatalog,
  loadSourceTables,
  parseScales,
  scaleAnswersText,
  type ScaleFile,
} from '../src/scales';

const catalog = loadScaleCatalog(null);
const scale = (key: string) => catalog.find((s) => s.chiave === key)!;

describe('catalogo delle scale (D383, D390)', () => {
  it('ha le scale trascritte, con il punteggio più alto delle fonti', () => {
    const ranges = Object.fromEntries(catalog.map((s) => [s.chiave, [s.minimo, s.massimo]]));
    // I massimi delle fonti: la Tab. 2 della Nota 97 va da 0 a 9, la GDS breve ha 15 domande.
    // Katz e Lawton non ci sono più: sono scale di altri autori, che lo studio aggiunge fra le
    // sue se ha il diritto di usarle (D468).
    expect(ranges).toEqual({
      'cha2ds2-va': [0, 8],
      'cha2ds2-vasc': [0, 9],
      'gds-15': [0, 15],
      'has-bled': [0, 9],
    });
  });

  it('le chiavi «studio-…» sono delle scale dello studio: un file non le usa (D468)', () => {
    const file = JSON.parse(JSON.stringify(scale('has-bled'))) as Record<string, unknown>;
    delete file.minimo;
    delete file.massimo;
    expect(() =>
      parseScales([{ file: 'prova.json', data: { ...file, chiave: 'studio-prova' } }]),
    ).toThrow(/sono delle scale dello studio/);
  });

  it('la tabella della Nota 97 ha una riga per ogni totale possibile', () => {
    const s = scale('cha2ds2-vasc');
    expect(s.tabella_fonte!.righe.map((r) => r[0])).toEqual(
      Array.from({ length: s.massimo + 1 }, (_, i) => String(i)),
    );
  });

  it('ogni documento scaricato ha l’impronta, e ogni scala la licenza e chi la deve controllare', () => {
    for (const s of catalog) {
      expect(s.licenza.length).toBeGreaterThan(20);
      expect(s.controllato_da).toBeNull();
      expect(s.fonti.every((f) => f.sha256 && f.letto_il)).toBe(true);
    }
  });

  it('la GDS breve: una risposta su due vale un punto', () => {
    const s = scale('gds-15');
    expect(s.voci).toHaveLength(15);
    for (const v of s.voci) expect(v.opzioni.map((o) => o.punti).sort()).toEqual([0, 1]);
  });

  it('le scale di un pacchetto regionale si aggiungono a quelle nazionali', () => {
    for (const pkg of REGIONAL_PACKAGES) {
      const keys = loadScaleCatalog(pkg).map((s) => s.chiave);
      for (const n of catalog) expect(keys).toContain(n.chiave);
    }
  });

  it('rifiuta una scala doppia, voci doppie e righe zoppe', () => {
    const base = JSON.parse(JSON.stringify(scale('has-bled'))) as ScaleFile & {
      minimo?: number;
      massimo?: number;
    };
    delete base.minimo;
    delete base.massimo;
    const twice = () =>
      parseScales([
        { file: 'a', data: base },
        { file: 'b', data: base },
      ]);
    expect(twice).toThrow(/c'è già/);
    const dupItem = { ...base, voci: [base.voci[0]!, base.voci[0]!] };
    expect(() => parseScales([{ file: 'a', data: dupItem }])).toThrow(/stessa chiave/);
    const badRow = {
      ...base,
      tabella_fonte: { titolo: 't', colonne: ['a', 'b'], righe: [['1']], note: [] },
    };
    expect(() => parseScales([{ file: 'a', data: badRow }])).toThrow(/celle/);
  });
});

describe('risposte del medico', () => {
  const s = findScale(catalog, 'cha2ds2-vasc', 'aifa-nota-97-2026')!;
  const all = Object.fromEntries(s.voci.map((v) => [v.chiave, v.opzioni[0]!.chiave]));

  it('accetta tutte le risposte e un totale nel campo, senza confrontarlo con la somma', () => {
    expect(checkScaleAnswers(s, all, 0)).toEqual([]);
    // La somma è 0, il medico scrive 3: il programma non corregge il medico (D383).
    expect(checkScaleAnswers(s, all, 3)).toEqual([]);
  });

  it('chiede ogni risposta, tra quelle della voce, e un totale intero tra minimo e massimo', () => {
    const missing: Record<string, string> = { ...all };
    delete missing.eta;
    expect(checkScaleAnswers(s, missing, 1)).toEqual(['Manca la risposta a «Età».']);
    expect(checkScaleAnswers(s, { ...all, eta: '90' }, 1)[0]).toMatch(/non è tra quelle/);
    expect(checkScaleAnswers(s, { ...all, altro: 'si' }, 1)[0]).toMatch(/non è della scala/);
    expect(checkScaleAnswers(s, all, 10)[0]).toMatch(/da 0 a 9/);
    expect(checkScaleAnswers(s, all, 1.5)[0]).toMatch(/intero/);
  });

  it('scrive le risposte in testo, con i punti della fonte e il totale del medico', () => {
    const text = scaleAnswersText(s, { ...all, eta: '75-e-oltre' }, 2);
    expect(text).toContain('A Età: Età ≥75 anni — 2 punti');
    expect(text).toContain('C Scompenso cardiaco congestizio: No — 0 punti');
    expect(text.split('\n').at(-1)).toBe('Totale scritto dal medico: 2');
  });
});

describe('tabelle delle fonti', () => {
  it('le classi del BMI dell’OMS, con le soglie in ordine', () => {
    const [bmi] = loadSourceTables();
    expect(bmi!.chiave).toBe('bmi-oms');
    expect(bmi!.tabella_fonte.righe.map((r) => r[1])).toEqual([
      '<18,50',
      '18,50-24,99',
      '≥25,00',
      '25,00-29,99',
      '30,00-34,99',
      '35,00-39,99',
      '≥40,00',
    ]);
  });
});
