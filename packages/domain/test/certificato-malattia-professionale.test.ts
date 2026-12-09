import { describe, expect, it } from 'vitest';
import {
  art139Due,
  buildFiscalCode,
  checkOccupationalDisease,
  checkOccupationalDiseaseTables,
  INAIL_ITALY,
  type InailMunicipality,
  OCCUPATIONAL_DISEASE_CODE_PATTERN,
  OCCUPATIONAL_DISEASE_MAX_DISEASES,
  OCCUPATIONAL_DISEASE_TYPE_LABELS,
  OCCUPATIONAL_DISEASE_TYPES,
  occupationalDiseaseDeadline,
  occupationalDiseaseTransition,
  type OccupationalDiseaseInput,
  type WorkInjuryTables,
} from '../src';

/**
 * Certificato medico di malattia professionale all'INAIL (D320): i controlli di forma del manuale
 * del servizio online (V1.1) e del Mod. 5 SS bis, il termine, il ciclo e la denuncia dell'art. 139.
 * Medico e lavoratore inventati, nati in comuni che non esistono (X001, X002, regola 1); codici di
 * comune e di ASL solo nel formato.
 */
const doctorCf = buildFiscalCode({
  surname: 'Prova',
  name: 'Medica',
  birthDate: '1970-03-04',
  sex: 'F',
  placeCode: 'X002',
});
const workerCf = buildFiscalCode({
  surname: 'Inventato',
  name: 'Lavoratore',
  birthDate: '1965-07-09',
  sex: 'M',
  placeCode: 'X001',
});
const TODAY = '2026-12-02';

function valid(): OccupationalDiseaseInput {
  return {
    type: 'primo',
    issueDate: TODAY,
    issueIstat: '000001',
    worker: {
      fiscalCode: workerCf,
      lastName: 'Inventato',
      firstName: 'Lavoratore',
      sex: 'M',
      birthDate: '1965-07-09',
      citizenship: INAIL_ITALY,
      birthPlace: { nation: INAIL_ITALY, istatCode: '000001' },
      email: 'lavoratore@example.invalid',
      residence: {
        street: 'Via delle Prove',
        number: '1',
        postalCode: '00000',
        place: { nation: INAIL_ITALY, istatCode: '000001' },
        asl: 'XX001',
      },
    },
    work: {
      currentlyWorking: true,
      insuredKind: 'dipendente',
      last: {
        name: 'Officina di prova',
        from: '2001-03-01',
        istatCode: '000001',
        postalCode: '00000',
        street: 'Via del Lavoro',
        number: '2',
        sector: 'industria',
        subsector: 'Metallurgia. Fabbricazione di prodotti in metallo',
        task: 'Saldatore',
      },
      lastIsCausing: true,
      risk: 'Rumore otolesivo',
      riskList: 'I',
      previous: [
        { from: '1990-01', to: '2000-12', employer: 'Carpenteria di prova', task: 'Operaio' },
      ],
    },
    diseases: [
      {
        inList: true,
        list: 'I',
        code: 'I.2.01.',
        description: 'IPOACUSIA PERCETTIVA BILATERALE',
        icd10: 'H83.3',
        firstDiagnosisDate: '2026-11-20',
      },
    ],
    prognosis: { kind: 'absent' },
    anamnesis: { remote: 'Nulla di rilievo', priorSequelae: false },
    objectiveExam: 'Esame audiometrico con deficit bilaterale',
    doctor: { fiscalCode: doctorCf, lastName: 'Prova', firstName: 'Medica' },
  };
}

const fields = (c: OccupationalDiseaseInput) =>
  checkOccupationalDisease(c, { today: TODAY }).map((i) => i.field);

describe('Certificato di malattia professionale INAIL (D320)', () => {
  it('quattro tipi, come il manuale e il Mod. 5 SS bis', () => {
    expect(OCCUPATIONAL_DISEASE_TYPES).toEqual([
      'primo',
      'continuativo',
      'definitivo',
      'riammissione',
    ]);
    expect(OCCUPATIONAL_DISEASE_TYPE_LABELS.riammissione).toBe('Riammissione in temporanea');
  });

  it('un certificato completo non ha problemi', () => {
    expect(checkOccupationalDisease(valid(), { today: TODAY })).toEqual([]);
  });

  it('lavoratore e medico con i controlli dell’infortunio', () => {
    const c = valid();
    c.worker.fiscalCode = 'XXXXXX00X00X000X';
    c.worker.email = null;
    c.doctor.lastName = '';
    expect(fields(c)).toEqual(
      expect.arrayContaining([
        'Medico.Cognome',
        'Lavoratore.Anagrafica.CodiceFiscale',
        'Lavoratore.Recapiti',
      ]),
    );
  });

  it('da 1 a 10 malattie; quelle dell’elenco con lista e codice coerenti', () => {
    const none = valid();
    none.diseases = [];
    expect(fields(none)).toContain('diagnosi');
    const many = valid();
    many.diseases = Array.from({ length: OCCUPATIONAL_DISEASE_MAX_DISEASES + 1 }, () => ({
      ...valid().diseases[0]!,
    }));
    expect(fields(many)).toContain('diagnosi');
    const wrongList = valid();
    wrongList.diseases[0]!.list = 'II';
    expect(checkOccupationalDisease(wrongList, { today: TODAY })).toContainEqual({
      field: 'diagnosi[0].codMalattia',
      message: 'Malattia: il codice I.2.01. è della lista I, non della II',
    });
    const badCode = valid();
    badCode.diseases[0]!.code = '1.6.30';
    expect(fields(badCode)).toContain('diagnosi[0].codMalattia');
    const outside = valid();
    outside.diseases[0] = {
      inList: false,
      description: 'Malattia non presente nell’elenco',
      icd10: 'J45.0',
      firstDiagnosisDate: '2026-11-20',
    };
    expect(fields(outside)).toEqual([]);
    outside.diseases[0].code = 'I.1.01.';
    expect(fields(outside)).toContain('diagnosi[0].codMalattia');
    const icd = valid();
    icd.diseases[0]!.icd10 = 'non un codice';
    expect(fields(icd)).toContain('diagnosi[0].codIcdx');
    icd.diseases[0]!.icd10 = 'C82-C85 C90';
    expect(fields(icd)).toEqual([]);
    expect(OCCUPATIONAL_DISEASE_CODE_PATTERN.test('III.6.10.01.')).toBe(true);
  });

  it('prima diagnosi: obbligatoria, non dopo il rilascio', () => {
    const c = valid();
    c.diseases[0]!.firstDiagnosisDate = '2026-12-03';
    expect(fields(c)).toContain('diagnosi[0].dataDiagnosi');
    c.diseases[0]!.firstDiagnosisDate = '';
    expect(fields(c)).toContain('diagnosi[0].dataDiagnosi');
  });

  it('un giorno che non esiste non è una data (D431)', () => {
    const c = valid();
    c.diseases[0]!.firstDiagnosisDate = '2026-02-30';
    expect(fields(c)).toContain('diagnosi[0].dataDiagnosi');
    c.diseases[0]!.firstDiagnosisDate = '2026-11-31';
    expect(fields(c)).toContain('diagnosi[0].dataDiagnosi');
  });

  it('prognosi e abbandono del lavoro come nel manuale (§ 4.3.1)', () => {
    const withPrognosis = valid();
    withPrognosis.prognosis = { kind: 'normal', start: TODAY, end: '2026-12-20' };
    // Con prognosi la data di abbandono del lavoro è obbligatoria.
    expect(fields(withPrognosis)).toEqual(['lavoro.dataAbbandonoLavoro']);
    withPrognosis.leftWorkDate = '2026-11-30';
    expect(fields(withPrognosis)).toEqual([]);
    withPrognosis.prognosis = { kind: 'normal', start: TODAY, end: '2026-12-01' };
    expect(fields(withPrognosis)).toEqual(['prognosiAl']);
    // Anche con la prognosi riservata la data di abbandono del lavoro è obbligatoria.
    const reserved = valid();
    reserved.prognosis = { kind: 'reserved', start: null };
    expect(fields(reserved)).toEqual(['prognosiDal', 'lavoro.dataAbbandonoLavoro']);
    reserved.leftWorkDate = '2026-11-30';
    expect(fields(reserved)).toEqual(['prognosiDal']);
    const missing = valid();
    missing.prognosis = { kind: 'none' };
    expect(fields(missing)).toEqual(['prognosi']);
  });

  it('morte e autopsia: la prognosi non si indica, l’autopsia solo con la morte', () => {
    const dead = valid();
    dead.deathDate = '2026-12-01';
    dead.prognosis = { kind: 'none' };
    dead.objectiveExam = null;
    dead.autopsy = true;
    expect(fields(dead)).toEqual([]);
    dead.prognosis = { kind: 'absent' };
    expect(fields(dead)).toEqual(['prognosi']);
    const alive = valid();
    alive.autopsy = true;
    expect(fields(alive)).toEqual(['autopsiaGiudiziaria']);
  });

  it('anamnesi lavorativa: datore, periodo, settore, mansione, rischio; l’altro datore se diverso', () => {
    const c = valid();
    c.work.currentlyWorking = false;
    expect(fields(c)).toEqual(['lavoro.ultimo.al']);
    c.work.last.to = '2000-01-01';
    expect(fields(c)).toEqual(['lavoro.ultimo.al']);
    c.work.last.to = '2026-06-30';
    c.work.risk = ' ';
    c.work.last.sector = null;
    c.work.insuredKind = 'altro';
    expect(fields(c)).toEqual([
      'lavoro.assicuratoAltro',
      'lavoro.ultimo.settore',
      'lavoro.rischio',
    ]);
    const other = valid();
    other.work.lastIsCausing = false;
    expect(fields(other)).toEqual(['lavoro.causa']);
    other.work.causing = {
      ...valid().work.last,
      name: 'Fonderia di prova',
      from: '1990-01-01',
      to: '2000-12-31',
    };
    expect(fields(other)).toEqual([]);
  });

  it('attività precedenti: al più sei, in mesi', () => {
    const c = valid();
    c.work.previous = Array.from({ length: 7 }, () => ({ employer: 'Ditta di prova' }));
    expect(fields(c)).toContain('lavoro.precedenti');
    const months = valid();
    months.work.previous = [{ employer: 'Ditta', from: '2000-13', to: '1999-01' }];
    expect(fields(months)).toEqual(['lavoro.precedenti[0].da']);
    months.work.previous = [{ employer: 'Ditta', from: '2000-05', to: '1999-01' }];
    expect(fields(months)).toEqual(['lavoro.precedenti[0].a']);
  });

  it('postumi: se sì, quali', () => {
    const c = valid();
    c.anamnesis.priorSequelae = true;
    expect(fields(c)).toEqual(['esitiDiAltreLesioniDesc']);
  });

  it('termine: le 24 del giorno dopo il rilascio', () => {
    expect(occupationalDiseaseDeadline('2026-12-31')).toBe('2027-01-01');
  });

  it('la denuncia dell’art. 139 solo con una malattia dell’elenco', () => {
    expect(art139Due(valid())).toBe(true);
    const outside = valid();
    outside.diseases[0]!.inList = false;
    expect(art139Due(outside)).toBe(false);
  });

  it('ciclo: bozza, inviato con il numero dell’INAIL, scartato; la denuncia dopo l’invio', () => {
    expect(occupationalDiseaseTransition('draft', 'record_protocol')).toEqual({
      ok: true,
      to: 'sent',
    });
    expect(occupationalDiseaseTransition('sent', 'edit').ok).toBe(false);
    expect(occupationalDiseaseTransition('sent', 'discard').ok).toBe(false);
    expect(occupationalDiseaseTransition('draft', 'discard')).toEqual({
      ok: true,
      to: 'discarded',
    });
    expect(occupationalDiseaseTransition('draft', 'record_art139').ok).toBe(false);
    expect(occupationalDiseaseTransition('sent', 'record_art139', { art139Due: true })).toEqual({
      ok: true,
      to: 'sent',
    });
    expect(occupationalDiseaseTransition('sent', 'record_art139', { art139Due: false }).ok).toBe(
      false,
    );
  });

  it('tabelle dell’INAIL: comune del rilascio, lavoratore e datori di lavoro', () => {
    const town = (istatCode: string, cadastralCode: string): InailMunicipality => ({
      istatCode,
      name: `Comune ${istatCode}`,
      provinceAbbr: 'XX',
      cadastralCode,
      validFrom: '1900-01-01',
      validTo: null,
      status: 'A',
    });
    const tables: WorkInjuryTables = {
      municipalities: (istat) => (istat === '000001' ? [town('000001', 'X001')] : []),
      aslCodes: (istat) => (istat === '000001' ? ['XX001'] : []),
      postalCodes: (istat) => (istat === '000001' ? ['00000'] : []),
      hasNation: (code) => code === INAIL_ITALY,
    };
    expect(checkOccupationalDiseaseTables(valid(), tables)).toEqual([]);
    const c = valid();
    c.issueIstat = '000002';
    c.work.last.postalCode = '11111';
    expect(checkOccupationalDiseaseTables(c, tables).map((i) => i.field)).toEqual([
      'comuneRilascio',
      'lavoro.ultimo.Cap',
    ]);
  });
});
