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
  labPosition,
  checkPeriod,
  checkProblemDates,
  entryTypeOf,
  isActiveProblemStatus,
  PROBLEM_STATUS_KEYS,
  PROBLEM_STATUSES,
  problemStatusDef,
  type ProblemStatus,
  checkMeasureLimits,
  checkScreening,
  bloodGroupValue,
  ABO_GROUPS,
  RH_FACTORS,
  SCREENING_PROGRAMS,
  SCREENING_PROGRAM_TESTS,
  SCREENING_TESTS,
  SCREENING_TEST_DB,
  WORK_INSURED_KIND_DB,
  WORK_SECTOR_DB,
  ADVANCE_DIRECTIVE_ACT_DB,
  ADVANCE_DIRECTIVE_ACTS,
  ADVANCE_DIRECTIVE_FORM_DB,
  ADVANCE_DIRECTIVE_FORMS,
  INFORMED_CONSENT_MODE_DB,
  INFORMED_CONSENT_MODES,
  INFORMED_CONSENT_OUTCOME_DB,
  INFORMED_CONSENT_OUTCOMES,
  ADVANCE_DIRECTIVE_MINOR,
  checkAdvanceDirective,
  checkAdvanceDirectiveAge,
  compareWithLimit,
  keyOf,
  measureByKey,
  measureLimitsText,
  measureUnits,
  parseMeasureValue,
} from '../src/clinical';
import { INSURED_KINDS, WORK_SECTORS } from '../src/occupational-disease';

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

  it('i parametri dei requisiti, con la loro unità; polso e respiro dal D312', () => {
    expect(MEASURES.map((m) => m.label)).toEqual([
      'Pressione sistolica',
      'Pressione diastolica',
      'Frequenza cardiaca',
      'Frequenza respiratoria',
      'Peso',
      'Altezza',
      'BMI',
      'Circonferenza vita',
      'Glicemia',
      'Saturazione',
    ]);
    // La circonferenza vita, che chiede la gestione integrata del diabete (D365).
    expect(measureByKey('circonferenza_vita')).toMatchObject({ unit: 'cm' });
    expect(measureByKey('saturazione')).toMatchObject({ unit: '%', max: 100 });
    expect(measureByKey('frequenza_cardiaca')).toMatchObject({ unit: 'battiti/min' });
    expect(measureByKey('frequenza_respiratoria')).toMatchObject({ unit: 'atti/min' });
    // Le unità ammesse, la principale per prima (D312).
    expect(measureUnits(measureByKey('peso')!).map((u) => u.unit)).toEqual(['kg', 'g']);
    expect(measureUnits(measureByKey('altezza')!).map((u) => u.unit)).toEqual(['cm', 'm']);
    expect(measureUnits(measureByKey('glicemia')!).map((u) => u.unit)).toEqual(['mg/dL']);
  });

  it('il valore di un parametro: numero positivo, virgola o punto, due decimali', () => {
    const peso = measureByKey('peso')!;
    expect(parseMeasureValue('72,5', peso)).toEqual({ value: '72.5', unit: 'kg' });
    expect(parseMeasureValue(' 80 ', peso)).toEqual({ value: '80', unit: 'kg' });
    expect(parseMeasureValue('72.50', peso)).toEqual({ value: '72.5', unit: 'kg' });
    for (const bad of ['', 'abc', '72,555', '-3', '1e3', '72,5 kg', '12345'])
      expect(parseMeasureValue(bad, peso), bad).toHaveProperty('error');
    expect(parseMeasureValue('0', peso)).toEqual({
      error: 'Peso: il valore dev’essere maggiore di zero',
    });
    const sat = measureByKey('saturazione')!;
    expect(parseMeasureValue('100', sat)).toEqual({ value: '100', unit: '%' });
    expect(parseMeasureValue('100,1', sat)).toHaveProperty('error');
  });

  it('il valore in un’altra unità del parametro: grammi fino a 5 cifre, metri (D312)', () => {
    const peso = measureByKey('peso')!;
    expect(parseMeasureValue('3450', peso, { unit: 'g' })).toEqual({ value: '3450', unit: 'g' });
    expect(parseMeasureValue('12345', peso, { unit: 'g' })).toEqual({
      value: '12345',
      unit: 'g',
    });
    expect(parseMeasureValue('123456', peso, { unit: 'g' })).toHaveProperty('error');
    const altezza = measureByKey('altezza')!;
    expect(parseMeasureValue('1,75', altezza, { unit: 'm' })).toEqual({
      value: '1.75',
      unit: 'm',
    });
    expect(parseMeasureValue('175', altezza, { unit: 'm' })).toHaveProperty('error');
    expect(parseMeasureValue('80', peso, { unit: 'lb' })).toEqual({
      error: 'Peso: l’unità lb non è fra quelle del parametro (kg, g)',
    });
    // Senza unità, la principale.
    expect(parseMeasureValue('170', altezza, { unit: null })).toEqual({
      value: '170',
      unit: 'cm',
    });
  });

  it('i limiti dello studio, nell’unità principale, valgono anche per le altre unità (D312)', () => {
    const peso = measureByKey('peso')!;
    const limits = { min: 0.3, max: 400 };
    expect(parseMeasureValue('400', peso, { limits })).toEqual({ value: '400', unit: 'kg' });
    expect(parseMeasureValue('400,01', peso, { limits })).toEqual({
      error:
        'Peso: il valore è fuori dai limiti dello studio (da 0,3 a 400 kg): controlla che non sia un errore di battitura',
    });
    // 300 g sono 0,3 kg: sul limite, dentro; 299 g fuori. Il confronto è esatto, senza decimali binari.
    expect(parseMeasureValue('300', peso, { unit: 'g', limits })).toEqual({
      value: '300',
      unit: 'g',
    });
    expect(parseMeasureValue('299', peso, { unit: 'g', limits })).toHaveProperty('error');
    const altezza = measureByKey('altezza')!;
    expect(parseMeasureValue('2,5', altezza, { unit: 'm', limits: { max: 250 } })).toEqual({
      value: '2.5',
      unit: 'm',
    });
    expect(parseMeasureValue('2,51', altezza, { unit: 'm', limits: { max: 250 } })).toHaveProperty(
      'error',
    );
    // Senza limiti scritti, nessun controllo in più.
    expect(parseMeasureValue('999', peso, { limits: { min: null, max: null } })).toEqual({
      value: '999',
      unit: 'kg',
    });
  });

  it('il confronto con un limite è esatto anche dove i decimali binari sbagliano', () => {
    // 0,1 + 0,2 non fa 0,3 in virgola mobile; qui sì.
    expect(compareWithLimit(0.3, 0, 0.3)).toBe(0);
    expect(compareWithLimit(300, -3, 0.3)).toBe(0);
    expect(compareWithLimit(1.75, 2, 175)).toBe(0);
    expect(compareWithLimit(1.76, 2, 175)).toBeGreaterThan(0);
    // In virgola mobile 0,07 × 100 fa 7,000000000000001 e 4,35 × 100 fa 434,99999999999994: un
    // valore sul limite risulterebbe fuori.
    expect(compareWithLimit(0.07, 2, 7)).toBe(0);
    expect(compareWithLimit(4.35, 2, 435)).toBe(0);
  });

  it('i limiti che lo studio scrive: positivi, due decimali, minimo sotto il massimo (D312)', () => {
    const peso = measureByKey('peso')!;
    expect(checkMeasureLimits(peso, { min: 0.3, max: 400 })).toEqual([]);
    expect(checkMeasureLimits(peso, { min: null, max: null })).toEqual([]);
    expect(checkMeasureLimits(peso, { min: 400, max: 400 })).toEqual([
      'Peso: il minimo dev’essere minore del massimo',
    ]);
    expect(checkMeasureLimits(peso, { min: 0 })).toEqual([
      'Peso: il minimo dev’essere un numero maggiore di zero, al più con due decimali',
    ]);
    expect(checkMeasureLimits(peso, { max: 1.234 })).toEqual([
      'Peso: il massimo dev’essere un numero maggiore di zero, al più con due decimali',
    ]);
    const sat = measureByKey('saturazione')!;
    expect(checkMeasureLimits(sat, { min: 50, max: 100 })).toEqual([]);
    expect(checkMeasureLimits(sat, { max: 101 })).toEqual([
      'Saturazione: il massimo non può superare 100 %',
    ]);
    expect(measureLimitsText(peso, { min: 0.3, max: 400 })).toBe('da 0,3 a 400 kg');
    expect(measureLimitsText(peso, { max: 400 })).toBe('fino a 400 kg');
    expect(measureLimitsText(peso, { min: 1 })).toBe('da 1 kg in su');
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
    // La data di risoluzione va solo sui problemi risolti, qualunque sia l'altro stato (D313).
    expect(checkProblemDates({ state: 'non_attivo', resolvedOn: '2026-02-01' }, today)).toEqual([
      'Problema non attivo: la data di risoluzione va solo sui problemi risolti',
    ]);
    for (const state of ['sospetto', 'ricorrente', 'intermittente', 'non_attivo'] as const)
      expect(checkProblemDates({ state, onsetOn: '2026-01-01' }, today)).toEqual([]);
  });

  it('gli stati del problema: sei, nell’ordine; attivi e corrispondenza nel Profilo (D313)', () => {
    expect(PROBLEM_STATUS_KEYS).toEqual([
      'attivo',
      'sospetto',
      'ricorrente',
      'intermittente',
      'non_attivo',
      'risolto',
    ]);
    expect(PROBLEM_STATUSES.map((s) => s.label)).toEqual([
      'Attivo',
      'Sospetto',
      'Ricorrente',
      'Intermittente',
      'Non attivo',
      'Risolto',
    ]);
    // In corso: attivo, sospetto, ricorrente, intermittente; non attivo e risolto no.
    expect(PROBLEM_STATUS_KEYS.filter(isActiveProblemStatus)).toEqual([
      'attivo',
      'sospetto',
      'ricorrente',
      'intermittente',
    ]);
    // Nel Profilo: due codici del Ministero; il risolto chiuso con la data; il sospetto fuori.
    expect(Object.fromEntries(PROBLEM_STATUSES.map((s) => [s.key, s.pss]))).toEqual({
      attivo: 'active',
      sospetto: null,
      ricorrente: 'active',
      intermittente: 'active',
      non_attivo: 'inactive',
      risolto: 'resolved',
    });
    expect(() => problemStatusDef('chiuso' as ProblemStatus)).toThrow(/sconosciuto/);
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

  it('il valore rispetto all’intervallo del referto (D369): solo numeri che si leggono senza dubbi', () => {
    const glucose = { minimo: '70', massimo: '99' };
    expect(labPosition('98', glucose)).toBeNull();
    expect(labPosition('112', glucose)).toBe('above');
    expect(labPosition('65', glucose)).toBe('below');
    // Gli estremi sono dentro l'intervallo.
    expect(labPosition('99', glucose)).toBeNull();
    expect(labPosition('70', glucose)).toBeNull();
    // La virgola e il punto dei decimali, anche mescolati fra valore ed estremi.
    expect(labPosition('6,4', { minimo: '4,0', massimo: '6.0' })).toBe('above');
    expect(labPosition('0,30', { minimo: '0.350', massimo: '4,94' })).toBe('below');
    // Un estremo solo.
    expect(labPosition('130', { massimo: '115' })).toBe('above');
    expect(labPosition('35', { minimo: '40' })).toBe('below');
    expect(labPosition('-3', { minimo: '-2', massimo: '+2' })).toBe('below');
    // Il punto con tre cifre può essere delle migliaia: quell'estremo non si confronta.
    expect(labPosition('250', { minimo: '150.000', massimo: '450.000' })).toBeNull();
    expect(labPosition('1.040', { minimo: '1.005', massimo: '1.030' })).toBeNull();
    expect(labPosition('1.234,5', { massimo: '2' })).toBeNull();
    // Un valore o un intervallo scritti come testo si leggono sul referto.
    expect(labPosition('negativo', glucose)).toBeNull();
    expect(labPosition('< 5', glucose)).toBeNull();
    expect(labPosition('112', { ...glucose, intervallo: '70–99 a digiuno' })).toBeNull();
    expect(labPosition('112', {})).toBeNull();
    expect(labPosition(null, glucose)).toBeNull();
    expect(labPosition(' 112 ', { minimo: ' ', massimo: ' 99 ' })).toBe('above');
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

describe('screening oncologici, lavoro e gruppo sanguigno (D420)', () => {
  it('ogni test appartiene ad almeno uno screening, e ogni valore ha il suo nel database', () => {
    const used = new Set(SCREENING_PROGRAMS.flatMap((p) => SCREENING_PROGRAM_TESTS[p]));
    expect([...used].sort()).toEqual([...SCREENING_TESTS].sort());
    expect(new Set(Object.values(SCREENING_TEST_DB)).size).toBe(SCREENING_TESTS.length);
    expect(Object.keys(WORK_INSURED_KIND_DB).sort()).toEqual([...INSURED_KINDS].sort());
    expect(Object.keys(WORK_SECTOR_DB).sort()).toEqual([...WORK_SECTORS].sort());
  });

  it('il test deve essere dello screening scelto; l’approfondimento vuole il nome dell’esame', () => {
    expect(checkScreening('mammella', 'mammografia', undefined)).toEqual([]);
    expect(checkScreening('cervice_uterina', 'test_hpv', undefined)).toEqual([]);
    expect(checkScreening('colon_retto', 'rettosigmoidoscopia', undefined)).toEqual([]);
    expect(checkScreening('mammella', 'pap_test', undefined)).toEqual([
      'Pap test: non è un test dello screening scelto (cancro della mammella)',
    ]);
    expect(checkScreening('colon_retto', 'approfondimento', undefined)).toEqual([
      'Approfondimento: manca il nome dell’esame',
    ]);
    expect(checkScreening('colon_retto', 'approfondimento', ' ')).toEqual([
      'Approfondimento: manca il nome dell’esame',
    ]);
    expect(checkScreening('colon_retto', 'approfondimento', 'Colonscopia')).toEqual([]);
  });

  it('il gruppo sanguigno si scrive sempre allo stesso modo', () => {
    expect(ABO_GROUPS.flatMap((abo) => RH_FACTORS.map((rh) => bloodGroupValue(abo, rh)))).toEqual([
      'O Rh (D) positivo',
      'O Rh (D) negativo',
      'A Rh (D) positivo',
      'A Rh (D) negativo',
      'B Rh (D) positivo',
      'B Rh (D) negativo',
      'AB Rh (D) positivo',
      'AB Rh (D) negativo',
    ]);
  });
});

describe('DAT e consenso informato (D421)', () => {
  it('ogni atto, forma, esito e modo ha il suo valore nel database, senza doppioni', () => {
    const pairs: [readonly string[], Record<string, string>][] = [
      [ADVANCE_DIRECTIVE_ACTS, ADVANCE_DIRECTIVE_ACT_DB],
      [ADVANCE_DIRECTIVE_FORMS, ADVANCE_DIRECTIVE_FORM_DB],
      [INFORMED_CONSENT_OUTCOMES, INFORMED_CONSENT_OUTCOME_DB],
      [INFORMED_CONSENT_MODES, INFORMED_CONSENT_MODE_DB],
    ];
    for (const [keys, db] of pairs) {
      expect(Object.keys(db).sort()).toEqual([...keys].sort());
      expect(new Set(Object.values(db)).size).toBe(keys.length);
    }
  });

  it('la dichiarazione verbale vale solo per la revoca (art. 4, c. 6)', () => {
    expect(checkAdvanceDirective('revocate', 'revoca_verbale', {})).toEqual([]);
    expect(checkAdvanceDirective('espresse', 'revoca_verbale', {})).toEqual([
      'DAT: la dichiarazione verbale vale solo per la revoca (art. 4, c. 6)',
    ]);
    expect(checkAdvanceDirective('espresse', 'atto_pubblico', {})).toEqual([]);
  });

  it('le DAT solo dal paziente maggiorenne nel giorno della voce (art. 4, c. 1; D423)', () => {
    // Il giorno prima dei 18 anni no, il giorno dei 18 anni sì.
    expect(checkAdvanceDirectiveAge('2008-03-15', '2026-03-14')).toEqual([ADVANCE_DIRECTIVE_MINOR]);
    expect(checkAdvanceDirectiveAge('2008-03-15', '2026-03-15')).toEqual([]);
    expect(checkAdvanceDirectiveAge('1950-01-01', '2026-12-09')).toEqual([]);
    // Nato il 29 febbraio: maggiorenne dal 1° marzo, negli anni senza 29 febbraio.
    expect(checkAdvanceDirectiveAge('2008-02-29', '2026-02-28')).toEqual([ADVANCE_DIRECTIVE_MINOR]);
    expect(checkAdvanceDirectiveAge('2008-02-29', '2026-03-01')).toEqual([]);
    expect(ADVANCE_DIRECTIVE_MINOR).toBe(
      'DAT: le esprime la persona maggiorenne, e nel giorno della voce il paziente era minorenne (art. 4, c. 1)',
    );
  });

  it('il fiduciario ha cognome e nome; con la revoca non si indica', () => {
    const named = { lastName: 'Fida', firstName: 'Anna', phone: '000 0000001', accepted: true };
    expect(checkAdvanceDirective('espresse', 'atto_pubblico', named)).toEqual([]);
    for (const partial of [{ lastName: 'Fida' }, { phone: '000 0000001' }, { accepted: true }])
      expect(checkAdvanceDirective('espresse', 'stato_civile', partial)).toEqual([
        'DAT: del fiduciario servono cognome e nome',
      ]);
    // Gli spazi non sono un nome.
    expect(
      checkAdvanceDirective('espresse', 'stato_civile', { lastName: ' ', firstName: 'Anna' }),
    ).toEqual(['DAT: del fiduciario servono cognome e nome']);
    expect(checkAdvanceDirective('revocate', 'atto_pubblico', named)).toEqual([
      'DAT: con la revoca non si indica il fiduciario',
    ]);
    expect(checkAdvanceDirective('revocate', 'atto_pubblico', { accepted: false })).toEqual([]);
  });
});
