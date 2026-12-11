import { describe, expect, it } from 'vitest';
import {
  parseStudioScaleText,
  STUDIO_SCALE_LIMITS,
  studioScaleKey,
  studioScaleText,
} from '../src/studio-scales';

// Una scala inventata: nessun testo di una scala vera nel repository (D468).
const TESTO = `Scala di prova della passeggiata
Fonte: quaderno dello studio, pagina 3
Istruzioni: una risposta per voce.

Uscire di casa
Da solo = 2
Con aiuto: 1
Non esce (0)

Salire le scale
Senza fatica 2 punti
Con il corrimano - 1
Non sale – 0 punti
`;

describe('scale dello studio: lettura del testo (D468)', () => {
  it('legge nome, fonte, istruzioni, voci e risposte con i punti, e il minimo e il massimo', () => {
    const r = parseStudioScaleText(TESTO);
    expect(r).toEqual({
      ok: true,
      scala: {
        nome: 'Scala di prova della passeggiata',
        fonte: 'quaderno dello studio, pagina 3',
        istruzioni: 'una risposta per voce.',
        voci: [
          {
            testo: 'Uscire di casa',
            opzioni: [
              { testo: 'Da solo', punti: 2 },
              { testo: 'Con aiuto', punti: 1 },
              { testo: 'Non esce', punti: 0 },
            ],
          },
          {
            testo: 'Salire le scale',
            opzioni: [
              { testo: 'Senza fatica', punti: 2 },
              { testo: 'Con il corrimano', punti: 1 },
              { testo: 'Non sale', punti: 0 },
            ],
          },
        ],
        minimo: 0,
        massimo: 4,
      },
    });
  });

  it('il testo riscritto si rilegge uguale', () => {
    const r = parseStudioScaleText(TESTO);
    if (!r.ok) throw new Error(r.errori.join(' '));
    const again = parseStudioScaleText(studioScaleText(r.scala));
    expect(again).toEqual(r);
  });

  it('rifiuta la scala senza fonte, la voce con una sola risposta e i punti oltre 100', () => {
    const r = parseStudioScaleText('Scala\nVoce\nSì = 1\nAltra voce\nSì = 120\nNo = 0');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errori).toContain('Manca la fonte: una riga che comincia con «Fonte:».');
    expect(r.errori).toContain('Riga 5: i punti di una risposta vanno da 0 a 100.');
    expect(r.errori.some((e) => e.startsWith('La voce «Voce» ha una sola risposta'))).toBe(true);
  });

  it('rifiuta la risposta prima di una voce, quella senza testo e quella ripetuta', () => {
    const r = parseStudioScaleText('Scala\nFonte: x\nSì = 1\nVoce\n= 2\nNo 0\nno 1');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errori).toEqual(
      expect.arrayContaining([
        'Riga 3: una risposta prima della prima voce.',
        'Riga 5: una risposta senza testo, solo con i punti.',
        'Riga 7: la voce «Voce» ha già la risposta «no».',
      ]),
    );
  });

  it('un numero attaccato a una lettera non è un punteggio: la riga apre una voce', () => {
    const r = parseStudioScaleText('Scala\nFonte: x\nVitamina B12\nBassa = 1\nNormale = 0');
    expect(r.ok && r.scala.voci.map((v) => v.testo)).toEqual(['Vitamina B12']);
  });

  it('rifiuta il testo vuoto, le voci ripetute e il totale con più di tre cifre', () => {
    expect(parseStudioScaleText('  \n ')).toEqual({
      ok: false,
      errori: ['Il testo è vuoto: la prima riga è il nome.'],
    });
    const many = Array.from(
      { length: 11 },
      (_, i) => `Voce ${String.fromCharCode(65 + i)}\nSì = 100\nNo = 0`,
    );
    const r = parseStudioScaleText(
      ['Scala', 'Fonte: x', ...many, 'Voce A', 'Sì 1', 'No 0'].join('\n'),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errori).toContain('La voce «Voce A» è scritta due volte.');
    expect(r.errori).toContain(
      `Il totale più alto è 1101: il totale si scrive con al più tre cifre.`,
    );
    expect(STUDIO_SCALE_LIMITS.maxTotal).toBe(999);
  });

  it('la chiave viene dal nome, senza accenti, con il prefisso dello studio', () => {
    expect(studioScaleKey('Àbilità quotidiane (versione dello studio)')).toBe(
      'studio-abilita-quotidiane-versione-dello-studio',
    );
    expect(studioScaleKey('!!!')).toBe('studio-scala');
  });
});
