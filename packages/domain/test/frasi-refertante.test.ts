import { describe, expect, it } from 'vitest';
import {
  cleanReportWords,
  reporterPhrases,
  reportWordsProblems,
  REPORT_WORDS_LIMITS,
  searchForm,
  sentencesOf,
} from '../src/report-phrases';

// Un referto inventato, con la tabella dei valori e le conclusioni del refertante su più righe.
const REPORT = [
  'LABORATORIO DI PROVA',
  'GLUCOSIO 104 mg/dl 70-99',
  'COLESTEROLO TOTALE 218 mg/dl',
  '',
  'Conclusioni: quadro da valutare. Si consiglia',
  'approfondimento ecografico entro 30 giorni. Dott. Rossi Prova',
  'Si consiglia approfondimento ecografico entro 30 giorni.',
  'Controllo consigliabile; nessuna urgenza.',
  'Esame RIAPPROFONDIRE non è una parola.',
].join('\n');

describe('frasi del refertante (D473)', () => {
  it('senza maiuscole e senza accenti', () => {
    expect(searchForm('Approfondìre È')).toBe('approfondire e');
  });

  it('le parole dello studio: spazi, righe vuote e doppioni via; resta la prima com’è scritta', () => {
    expect(
      cleanReportWords(['  Si  consiglia ', '', 'si consiglia', 'APPROFOND', 'approfònd']),
    ).toEqual(['Si consiglia', 'APPROFOND']);
    expect(
      reportWordsProblems(['consiglia', 'ab', 'x'.repeat(REPORT_WORDS_LIMITS.length + 1)]),
    ).toEqual([
      `Al più ${REPORT_WORDS_LIMITS.length} caratteri per riga: «xxxxxxxxxxxxxxxxxxxx…»`,
      'Almeno 3 lettere o cifre per riga: «ab»',
    ]);
    const many = Array.from({ length: REPORT_WORDS_LIMITS.words + 1 }, (_, i) => `parola${i}`);
    expect(reportWordsProblems(many)).toEqual([
      `Al più ${REPORT_WORDS_LIMITS.words} parole o espressioni`,
    ]);
    expect(reportWordsProblems([])).toEqual([]);
  });

  it('le frasi: la riga che continua si unisce, le righe della tabella restano righe', () => {
    expect(sentencesOf(REPORT)).toEqual([
      'LABORATORIO DI PROVA',
      'GLUCOSIO 104 mg/dl 70-99',
      'COLESTEROLO TOTALE 218 mg/dl',
      'Conclusioni: quadro da valutare.',
      'Si consiglia approfondimento ecografico entro 30 giorni.',
      'Dott.',
      'Rossi Prova',
      'Si consiglia approfondimento ecografico entro 30 giorni.',
      'Controllo consigliabile; nessuna urgenza.',
      'Esame RIAPPROFONDIRE non è una parola.',
    ]);
  });

  it('le frasi con le parole, tali e quali, nell’ordine e senza doppioni; la parola si cerca all’inizio delle parole', () => {
    expect(reporterPhrases(REPORT, ['approfond', 'CONSIGLI', 'urgente'])).toEqual([
      {
        text: 'Si consiglia approfondimento ecografico entro 30 giorni.',
        words: ['approfond', 'CONSIGLI'],
      },
      { text: 'Controllo consigliabile; nessuna urgenza.', words: ['CONSIGLI'] },
    ]);
    // Un'espressione di più parole trova anche le parole su righe diverse, unite.
    expect(reporterPhrases(REPORT, ['si   consiglia approfondimento']).map((p) => p.text)).toEqual([
      'Si consiglia approfondimento ecografico entro 30 giorni.',
    ]);
    // I caratteri delle espressioni regolari sono lettere come le altre.
    expect(reporterPhrases('Valore (alto) da rivedere.\nAltro.', ['(alto)'])).toEqual([
      { text: 'Valore (alto) da rivedere.', words: ['(alto)'] },
    ]);
  });

  it('senza parole o senza testo, nessuna frase: il programma non ha parole sue', () => {
    expect(reporterPhrases(REPORT, [])).toEqual([]);
    expect(reporterPhrases(REPORT, ['  '])).toEqual([]);
    expect(reporterPhrases('', ['consiglia'])).toEqual([]);
  });
});
