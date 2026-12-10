import { describe, expect, it } from 'vitest';
import {
  cardMatchesExam,
  limitLines,
  limitPosition,
  normalizeExamName,
  normalizeUnit,
  sameUnit,
  type CardExams,
} from '../src/lab-cards';

const ldl: CardExams = {
  loinc: ['13457-7', '18262-6', '2089-1'],
  nomi: ['\\bldl\\b'],
  esclusi: ['\\bhdl\\b', 'rapporto'],
  unita: 'mg/dL',
};
const glucose: CardExams = {
  loinc: ['1558-6', '2345-7'],
  nomi: ['glucosio', 'glicemia'],
  esclusi: [
    '\\d',
    'urin',
    'carico',
    'ogtt',
    '\\bpost',
    'prandial',
    'curva',
    '\\bmin',
    '\\bdopo\\b',
  ],
  unita: 'mg/dL',
};
const egfr: CardExams = {
  loinc: ['98979-8'],
  nomi: ['filtrat', '\\be?gfr\\b', '\\bvfg\\b'],
  esclusi: ['clearance', 'urin'],
  unita: 'mL/min/1,73 m²',
};

describe('schede accanto agli esami (D445)', () => {
  it('l’unità in un modo solo', () => {
    expect(normalizeUnit('mL/min/1,73 m²')).toBe('ml/min/1.73m2');
    expect(sameUnit('ml/min/1.73 mq', 'mL/min/1,73 m²')).toBe(true);
    expect(sameUnit('mg/dl', 'mg/dL')).toBe(true);
    expect(sameUnit('mmol/L', 'mg/dL')).toBe(false);
    expect(sameUnit('', '')).toBe(false);
    expect(normalizeExamName('Colesterolo LDL (calcolato)')).toBe('colesterolo ldl calcolato');
  });

  it('abbina la scheda dal codice LOINC o dal nome, sempre con la stessa unità', () => {
    expect(cardMatchesExam(ldl, { esame: 'Colesterolo LDL calcolato', unita: 'mg/dL' })).toBe(true);
    expect(cardMatchesExam(ldl, { esame: 'LDL', unita: 'mg/dl' })).toBe(true);
    expect(cardMatchesExam(ldl, { esame: 'Colesterolo LDL', unita: 'mmol/L' })).toBe(false);
    expect(cardMatchesExam(ldl, { esame: 'Rapporto LDL/HDL', unita: 'mg/dL' })).toBe(false);
    expect(cardMatchesExam(ldl, { esame: 'Colesterolo HDL', unita: 'mg/dL' })).toBe(false);
    // Con il codice vale il codice, non il nome.
    expect(
      cardMatchesExam(ldl, { esame: 'Colesterolo', unita: 'mg/dL', codiceLoinc: '13457-7' }),
    ).toBe(true);
    expect(
      cardMatchesExam(ldl, { esame: 'Colesterolo LDL', unita: 'mg/dL', codiceLoinc: '2093-3' }),
    ).toBe(false);
    expect(cardMatchesExam(glucose, { esame: 'GLUCOSIO', unita: 'mg/dL' })).toBe(true);
    expect(cardMatchesExam(glucose, { esame: 'Glicemia a digiuno', unita: 'mg/dL' })).toBe(true);
    for (const esame of ['Glucosio 120’', 'Glicemia post-prandiale', 'Glucosio nelle urine'])
      expect(cardMatchesExam(glucose, { esame, unita: 'mg/dL' }), esame).toBe(false);
    expect(cardMatchesExam(egfr, { esame: 'eGFR (CKD-EPI)', unita: 'ml/min/1,73m²' })).toBe(true);
    expect(cardMatchesExam(egfr, { esame: 'VFG stimata', unita: 'mL/min/1.73 mq' })).toBe(true);
    expect(
      cardMatchesExam(egfr, { esame: 'Clearance della creatinina', unita: 'mL/min/1,73 m²' }),
    ).toBe(false);
    expect(cardMatchesExam(egfr, { esame: 'Filtrato glomerulare', unita: 'mL/min' })).toBe(false);
  });

  it('confronta il valore con il limite scelto dal medico, ai bordi come la fonte', () => {
    const lt = {
      op: '<',
      max: 100,
      testo: '< 100 mg/dL',
      nome: 'rischio alto',
      unita: 'mg/dL',
    } as const;
    expect(limitPosition('99', 'mg/dL', lt)).toBeNull();
    expect(limitPosition('100', 'mg/dL', lt)).toBe('above');
    const le = { op: '≤', max: 125, testo: '≤ 125', nome: 'f', unita: 'mg/dL' } as const;
    expect(limitPosition('125', 'mg/dl', le)).toBeNull();
    expect(limitPosition('126', 'mg/dl', le)).toBe('above');
    const ge = { op: '≥', min: 60, testo: '≥ 60', nome: 'g2', unita: 'mL/min/1,73 m²' } as const;
    expect(limitPosition('60', 'mL/min/1,73 m²', ge)).toBeNull();
    expect(limitPosition('59', 'mL/min/1,73 m²', ge)).toBe('below');
    const gt = { op: '>', min: 40, testo: '> 40', nome: 'x', unita: 'mg/dL' } as const;
    expect(limitPosition('40', 'mg/dL', gt)).toBe('below');
    const between = {
      op: 'tra',
      min: 49,
      max: 58,
      testo: 'tra 49 e 58',
      nome: 'r',
      unita: 'mmol/mol',
    } as const;
    expect(limitPosition('49', 'mmol/mol', between)).toBeNull();
    expect(limitPosition('58', 'mmol/mol', between)).toBeNull();
    expect(limitPosition('48', 'mmol/mol', between)).toBe('below');
    expect(limitPosition('59', 'mmol/mol', between)).toBe('above');
    // Niente confronto con un'altra unità o con un valore che non si legge senza dubbi.
    expect(limitPosition('130', 'mmol/L', lt)).toBeNull();
    expect(limitPosition('1.040', 'mg/dL', lt)).toBeNull();
    expect(limitPosition('positivo', 'mg/dL', lt)).toBeNull();
    expect(limitLines(between)).toEqual([49, 58]);
    expect(limitLines(lt)).toEqual([100]);
  });
});
