import { describe, expect, it } from 'vitest';
import {
  defaultDiagnosisClassification,
  ICD10IM_DIAGNOSIS_PATTERN,
  ICD10IM_FROM,
  problemIcd9Code,
} from '../src/pss';
import {
  ANAMNESIS_KIND,
  CONTACT_KIND,
  ENTRY_KIND,
  ENTRY_TYPES,
  MEASURES,
  checkActEnd,
  checkPregnancyCounts,
  PREGNANCY_COUNTS,
  checkLabReference,
  checkPeriod,
  checkProblemDates,
  entryTypeOf,
  keyOf,
  measureByKey,
  parseMeasureValue,
} from '../src/clinical';

describe('voci cliniche: tipi e controlli formali', () => {
  it('ogni tipo dell’interfaccia ha il suo tipo nel database, e ritorno', () => {
    for (const t of ENTRY_TYPES) expect(entryTypeOf(ENTRY_KIND[t])).toBe(t);
    // Dalla tappa 15 vaccinazioni ed esami di laboratorio si scrivono; i referti hanno la loro pagina.
    expect(entryTypeOf('vaccination')).toBe('vaccinazione');
    expect(entryTypeOf('lab_result')).toBe('esame_laboratorio');
    expect(entryTypeOf('report')).toBeUndefined();
    expect(keyOf(CONTACT_KIND, 'televisit')).toBe('televisita');
    expect(keyOf(ANAMNESIS_KIND, 'remote_pathological')).toBe('patologica_remota');
  });

  it('i parametri dei requisiti, con la loro unità', () => {
    expect(MEASURES.map((m) => m.label)).toEqual([
      'Pressione sistolica',
      'Pressione diastolica',
      'Peso',
      'Altezza',
      'BMI',
      'Glicemia',
      'Saturazione',
    ]);
    expect(measureByKey('saturazione')).toMatchObject({ unit: '%', max: 100 });
  });

  it('il valore di un parametro: numero positivo, virgola o punto, due decimali', () => {
    const peso = measureByKey('peso')!;
    expect(parseMeasureValue('72,5', peso)).toEqual({ value: '72.5' });
    expect(parseMeasureValue(' 80 ', peso)).toEqual({ value: '80' });
    expect(parseMeasureValue('72.50', peso)).toEqual({ value: '72.5' });
    for (const bad of ['', 'abc', '72,555', '-3', '1e3', '72,5 kg', '12345'])
      expect(parseMeasureValue(bad, peso), bad).toHaveProperty('error');
    expect(parseMeasureValue('0', peso)).toEqual({
      error: 'Peso: il valore dev’essere maggiore di zero',
    });
    const sat = measureByKey('saturazione')!;
    expect(parseMeasureValue('100', sat)).toEqual({ value: '100' });
    expect(parseMeasureValue('100,1', sat)).toHaveProperty('error');
  });

  it('le date di un problema', () => {
    const today = '2026-11-18';
    expect(checkProblemDates({ state: 'attivo', onsetOn: '2026-01-01' }, today)).toEqual([]);
    expect(
      checkProblemDates(
        { state: 'risolto', onsetOn: '2026-01-01', resolvedOn: '2026-02-01' },
        today,
      ),
    ).toEqual([]);
    expect(checkProblemDates({ state: 'risolto' }, today)).toEqual([
      'Problema risolto: manca la data di risoluzione',
    ]);
    expect(checkProblemDates({ state: 'attivo', resolvedOn: '2026-02-01' }, today)).toEqual([
      'Problema attivo: la data di risoluzione va solo sui problemi risolti',
    ]);
    expect(checkProblemDates({ state: 'attivo', onsetOn: '2026-11-19' }, today)).toEqual([
      'Inizio del problema: la data è nel futuro',
    ]);
    expect(
      checkProblemDates(
        { state: 'risolto', onsetOn: '2026-03-01', resolvedOn: '2026-02-01' },
        today,
      ),
    ).toEqual(['La risoluzione non può venire prima dell’inizio']);
  });

  it('l’intervallo di un esame: minimo e massimo sono numeri, il minimo non supera il massimo', () => {
    expect(checkLabReference({})).toEqual([]);
    expect(checkLabReference({ minimo: '4,0', massimo: '6.0' })).toEqual([]);
    // Intervalli negativi e numeri scritti con i punti delle migliaia, come sul referto.
    expect(checkLabReference({ minimo: '-2', massimo: '+2' })).toEqual([]);
    expect(checkLabReference({ minimo: '150.000', massimo: '450.000' })).toEqual([]);
    expect(checkLabReference({ minimo: '1.234,5' })).toEqual([]);
    expect(checkLabReference({ massimo: '< 200' })).toEqual([
      'Massimo dell’intervallo: scrivi un numero; un intervallo scritto in altro modo va nel testo',
    ]);
    expect(checkLabReference({ minimo: 'basso' })).toHaveLength(1);
    expect(checkLabReference({ minimo: '7,1', massimo: '4,0' })).toEqual([
      'Intervallo: il minimo è più grande del massimo',
    ]);
    // Con più separatori il numero non si legge senza dubbi: niente confronto, nessun falso errore.
    expect(checkLabReference({ minimo: '1.234,5', massimo: '2' })).toEqual([]);
    // Spazi e vuoti come «non scritto».
    expect(checkLabReference({ minimo: '  ', massimo: '' })).toEqual([]);
  });

  it('periodi e fine degli atti delle voci del caso 476 (D309)', () => {
    expect(checkPeriod('Ricovero', '2026-01-10', '2026-01-15', '2026-12-01')).toEqual([]);
    expect(checkPeriod('Ricovero', '2026-01-10', '2026-01-05', '2026-12-01')).toEqual([
      'Ricovero: la fine viene prima dell’inizio',
    ]);
    expect(checkPeriod('Ricovero', '2026-12-10', null, '2026-12-01')).toEqual([
      'Ricovero: l’inizio è nel futuro',
    ]);
    // Senza «oggi» (il piano di cura), le date nel futuro vanno bene.
    expect(checkPeriod('Prevista', '2027-01-10', '2027-02-10', null)).toEqual([]);
    expect(checkActEnd('Rete', 'conclusa', null)).toEqual([
      'Rete: con lo stato «Conclusa» serve la data di fine',
    ]);
    expect(checkActEnd('Rete', 'in_corso', '2026-01-01')).toEqual([
      'Rete: la data di fine va solo con lo stato «Conclusa» o «Interrotta»',
    ]);
    expect(checkActEnd('Rete', 'interrotta', '2026-01-01')).toEqual([]);
    expect(checkActEnd('Rete', 'sospesa', null)).toEqual([]);
  });

  it('i numeri della storia ostetrica (D310): interi da 0 a 99, solo i codici previsti', () => {
    expect(PREGNANCY_COUNTS.map((c) => c.code)).toHaveLength(11);
    expect(new Set(PREGNANCY_COUNTS.map((c) => c.code)).size).toBe(11);
    expect(checkPregnancyCounts({ '11996-6': 2, '11636-8': 0 })).toEqual([]);
    expect(checkPregnancyCounts({ '11996-6': -1 })).toEqual([
      'Gravidanze: serve un numero intero da 0 a 99',
    ]);
    expect(checkPregnancyCounts({ '11614-5': 1.5 })).toEqual([
      'Aborti spontanei: serve un numero intero da 0 a 99',
    ]);
    // Oltre le due cifre è quasi sempre un errore di battitura (il database ne terrebbe di più).
    expect(checkPregnancyCounts({ '11996-6': 99 })).toEqual([]);
    expect(checkPregnancyCounts({ '11996-6': 100 })).toEqual([
      'Gravidanze: serve un numero intero da 0 a 99',
    ]);
    expect(checkPregnancyCounts({ '8665-2': 1 })).toEqual([
      'Gravidanze e parto: il codice 8665-2 non è fra i numeri previsti',
    ]);
  });
});

describe('problemi in ICD-10-IM (D311)', () => {
  it('per difetto ICD-10-IM dal 1/1/2027, e solo con l’elenco in uso alla data della voce', () => {
    expect(ICD10IM_FROM).toBe('2027-01-01');
    expect(defaultDiagnosisClassification('2026-12-31', true)).toBe('ICD-9-CM');
    expect(defaultDiagnosisClassification('2027-01-01', true)).toBe('ICD-10-IM');
    expect(defaultDiagnosisClassification('2027-01-01', false)).toBe('ICD-9-CM');
  });

  it('il codice per le uscite: quello del problema in ICD-9-CM, quello scelto in ICD-10-IM', () => {
    const p = (icdSystem: string, icdCode: string | null, icd9OutputCode: string | null) =>
      problemIcd9Code({ icdSystem, icdCode, icd9OutputCode });
    expect(p('ICD-9-CM', '401.9', null)).toBe('401.9');
    expect(p('ICD-10-IM', 'I10', '401.9')).toBe('401.9');
    expect(p('ICD-10-IM', 'I10', null)).toBeNull();
    expect(p('ICD-9-CM', null, null)).toBeNull();
    // Gli organi mancanti hanno il loro dizionario: nessun codice ICD-9-CM.
    expect(p('Organi mancanti (ICD-10)', 'Z90.4', null)).toBeNull();
  });

  it('la forma del codice ICD-10-IM', () => {
    for (const ok of ['I10', 'E11.9', 'M01.30', 'S72.0001'])
      expect(ICD10IM_DIAGNOSIS_PATTERN.test(ok), ok).toBe(true);
    for (const no of ['401.9', 'I1', 'E11.', 'IX', 'I10-I15', 'e11.9', 'E11.12345'])
      expect(ICD10IM_DIAGNOSIS_PATTERN.test(no), no).toBe(false);
  });
});
