import { describe, expect, it } from 'vitest';
import { buildFiscalCode } from '../src/codice-fiscale';
import {
  checkDisabilityCertificate,
  codeInCategory,
  disabilityCertificateTransition,
  documentationFor,
  emptyPreReform,
  isElderly,
  isMinor,
  oldProcedure,
  oldProcedureDeadline,
  type DisabilityCertificateInput,
  type DisabilityDocumentationEntry,
} from '../src/disability-certificate';

/**
 * Certificato medico introduttivo dell'INPS (D427): campi obbligatori del servizio, minori,
 * ultrasettantenni (legge 50/2026), codici ICD-9-CM, documenti, documentazione del DM 94/2025 e
 * ciclo bozza, inviato, scartato. Pazienti inventati, nati in comuni immaginari.
 */
const TODAY = '2026-12-09';
const cf = (surname: string, name: string, birthDate: string, sex: 'M' | 'F') =>
  buildFiscalCode({ surname, name, birthDate, sex, placeCode: 'X001' });

function certificate(over: Partial<DisabilityCertificateInput> = {}): DisabilityCertificateInput {
  return {
    procedure: 'reform',
    kind: 'introductory',
    integrates: null,
    patient: {
      lastName: 'Verdi',
      firstName: 'Marta',
      fiscalCode: cf('Verdi', 'Marta', '1980-05-12', 'F'),
      birthDate: '1980-05-12',
      birthPlace: 'Comune Uno (XX)',
      mobile: '333 000 0001',
      email: 'marta.verdi@example.invalid',
      pec: null,
      healthCardNumber: '80380000000000000001',
      document: {
        kind: 'Carta d’identità',
        number: 'CA00000XX',
        issuedBy: 'Comune Uno',
        issuedOn: '2022-03-01',
        expiresOn: '2032-05-12',
      },
      residence: {
        street: 'Via Immaginaria',
        number: '1',
        town: 'Comune Uno',
        province: 'XX',
        postalCode: '10100',
      },
      domicile: null,
    },
    representative: null,
    elderly: { chronicDisease: null, functionalDecline: null },
    informed: true,
    assessments: ['collocamento_mirato'],
    alreadyDisabledFor: null,
    history: 'Anamnesi e catamnesi di prova, con gli esiti delle terapie.',
    course: 'Decorso cronico.',
    diagnosis: 'Diagnosi di prova.',
    icd9: [{ code: '340', description: 'Sclerosi multipla' }],
    declarations: [],
    recordsOnly: false,
    proactiveServices: true,
    domicileElection: { kind: 'nessuna', association: null, name: null, address: null },
    documents: [
      { attachmentId: 'a1', name: 'relazione.pdf', size: 300_000, mimeType: 'application/pdf' },
    ],
    preReform: emptyPreReform(),
    doctor: {
      lastName: 'Rossi',
      firstName: 'Anna',
      orderNumber: '12345',
      place: 'Comune Uno',
      date: TODAY,
    },
    ...over,
  };
}

const check = (c: DisabilityCertificateInput, knownCodes?: Set<string>) =>
  checkDisabilityCertificate(c, { today: TODAY, knownCodes });
const fields = (issues: { field: string }[]) => issues.map((i) => i.field);

describe('certificato medico introduttivo (D427)', () => {
  it('un certificato completo non ha problemi né avvisi', () => {
    expect(check(certificate())).toEqual({ problems: [], warnings: [] });
  });

  it('i campi obbligatori del servizio dell’INPS', () => {
    const c = certificate({
      informed: false,
      history: ' ',
      course: null,
      diagnosis: '',
      icd9: [],
      documents: [],
    });
    c.patient = {
      ...c.patient,
      lastName: null,
      firstName: '',
      fiscalCode: null,
      birthPlace: null,
      mobile: null,
      healthCardNumber: null,
      document: { kind: null, number: null, issuedBy: null, issuedOn: null, expiresOn: null },
      residence: { street: null, number: null, town: null, province: null, postalCode: null },
    };
    c.doctor = { lastName: null, firstName: null, orderNumber: null, place: null, date: null };
    expect(fields(check(c).problems).sort()).toEqual(
      [
        'medico.data',
        'paziente.cognome',
        'paziente.nome',
        'paziente.codiceFiscale',
        'paziente.luogoNascita',
        'paziente.cellulare',
        'paziente.tessera',
        'documento.tipo',
        'documento.numero',
        'documento.rilasciatoDa',
        'documento.emissione',
        'documento.scadenza',
        'residenza.indirizzo',
        'residenza.civico',
        'residenza.comune',
        'residenza.provincia',
        'residenza.cap',
        'informato',
        'anamnesi',
        'decorso',
        'diagnosi',
        'icd9',
        'documenti',
        'medico.cognome',
        'medico.nome',
        'medico.iscrizione',
        'medico.luogo',
      ].sort(),
    );
  });

  it('formati: codice fiscale, cellulare, email, PEC, provincia, CAP, tessera, iscrizione', () => {
    const c = certificate();
    c.patient = {
      ...c.patient,
      fiscalCode: 'VRDMRT80E52X001A',
      mobile: '333-abc',
      email: 'non-è-una-email',
      pec: 'pec@',
      healthCardNumber: '1234',
      residence: { ...c.patient.residence, province: 'Torino', postalCode: '1010' },
    };
    c.doctor = { ...c.doctor, orderNumber: '012345' };
    const r = check(c);
    expect(fields(r.problems)).toEqual([
      'paziente.codiceFiscale',
      'paziente.cellulare',
      'paziente.email',
      'paziente.pec',
      'residenza.provincia',
      'residenza.cap',
      'medico.iscrizione',
    ]);
    expect(fields(r.warnings)).toEqual(['paziente.tessera']);
    // Un cellulare estero, con il + e gli spazi.
    c.patient.mobile = '+41 79 000 00 00';
    expect(fields(check(c).problems)).not.toContain('paziente.cellulare');
  });

  it('il documento d’identità dev’essere valido alla data del certificato', () => {
    const c = certificate();
    c.patient.document = { ...c.patient.document, expiresOn: '2026-12-08' };
    expect(check(c).problems).toContainEqual({
      field: 'documento.scadenza',
      message: 'Documento d’identità scaduto: ne serve uno valido',
    });
    c.patient.document = { ...c.patient.document, issuedOn: '2027-01-01', expiresOn: '2026-12-31' };
    expect(fields(check(c).problems)).toEqual(['documento.emissione', 'documento.scadenza']);
    c.patient.document = { ...c.patient.document, issuedOn: '2026-02-30', expiresOn: '2030-01-01' };
    expect(check(c).problems).toContainEqual({
      field: 'documento.emissione',
      message: 'Data di emissione del documento: non valida',
    });
  });

  it('la data del certificato non dopo oggi; testi al più 1000 caratteri', () => {
    const c = certificate({ history: 'x'.repeat(1001), diagnosis: 'y'.repeat(1000) });
    c.doctor = { ...c.doctor, date: '2026-12-10' };
    const r = check(c);
    expect(r.problems).toContainEqual({
      field: 'medico.data',
      message: 'Data del certificato: non dopo oggi',
    });
    expect(fields(r.problems)).toContain('anamnesi');
    expect(fields(r.problems)).not.toContain('diagnosi');
  });

  it('minori: il rappresentante legale, il cellulare suo, niente WHODAS', () => {
    const birth = '2015-06-01';
    const c = certificate({ recordsOnly: true });
    c.patient = {
      ...c.patient,
      birthDate: birth,
      fiscalCode: cf('Verdi', 'Luca', birth, 'M'),
      firstName: 'Luca',
      mobile: null,
    };
    expect(isMinor(c, TODAY)).toBe(true);
    const r = check(c);
    expect(r.problems).toContainEqual({
      field: 'rappresentante',
      message: 'Paziente minorenne: servono i dati del rappresentante legale',
    });
    expect(r.problems).toContainEqual({
      field: 'paziente.cellulare',
      message: 'Manca il cellulare del rappresentante legale',
    });
    expect(fields(r.warnings)).not.toContain('agliAtti');

    c.patient.mobile = '333 000 0002';
    c.representative = {
      role: 'genitore_dichiarante',
      lastName: 'Verdi',
      firstName: 'Marta',
      fiscalCode: cf('Verdi', 'Marta', '1980-05-12', 'F'),
      birthDate: '1980-05-12',
      birthPlace: 'Comune Uno (XX)',
    };
    expect(check(c)).toEqual({ problems: [], warnings: [] });
    c.representative = { ...c.representative, role: null, fiscalCode: 'XYZ', birthDate: null };
    expect(fields(check(c).problems)).toEqual([
      'rappresentante.qualita',
      'rappresentante.codiceFiscale',
      'rappresentante.nascita',
    ]);
    // Il giorno del diciottesimo compleanno non è più minorenne.
    c.patient.birthDate = '2008-12-09';
    expect(isMinor(c, TODAY)).toBe(false);
  });

  it('dai 70 anni: le due condizioni della legge 50/2026 e la procedura previgente', () => {
    const birth = '1956-12-09'; // 70 anni oggi
    const c = certificate();
    c.patient = { ...c.patient, birthDate: birth, fiscalCode: cf('Verdi', 'Marta', birth, 'F') };
    expect(isElderly(c, TODAY)).toBe(true);
    expect(fields(check(c).problems)).toEqual(['anziano.cronica', 'anziano.autonomia']);
    c.elderly = { chronicDisease: true, functionalDecline: false };
    expect(check(c).problems).toEqual([]);
    expect(oldProcedure(c, TODAY)).toBe(false);
    c.elderly = { chronicDisease: true, functionalDecline: true };
    expect(oldProcedure(c, TODAY)).toBe(true);
    // Con tutte e due vale il certificato di prima: quello della riforma non si manda.
    expect(fields(check(c).problems)).toEqual(['procedura']);
    expect(oldProcedureDeadline('2026-12-09')).toBe('2027-03-09');
    // Il giorno prima dei 70 anni le condizioni non si chiedono.
    c.doctor = { ...c.doctor, date: '2026-12-08' };
    expect(isElderly(c, TODAY)).toBe(false);
    expect(oldProcedure(c, TODAY)).toBe(false);
  });

  it('il certificato di prima (D436): dai 70 anni, con le due condizioni, fino al 31/12/2027', () => {
    const birth = '1950-03-01';
    const c = certificate({
      procedure: 'pre_reform',
      elderly: { chronicDisease: true, functionalDecline: true },
      preReform: {
        ...emptyPreReform(),
        sex: 'F',
        asl: 'ASL di prova',
        purposes: ['invalidita', 'handicap'],
        walking: 'no',
        dailyLife: 'non_mi_esprimo',
        anffas: false,
        intellectualDisability: { code: '317', description: null },
      },
      declarations: ['neoplasia', 'fatto_di_terzi'],
      // Nel certificato di prima non ci sono: non si controllano.
      informed: false,
      course: null,
      icd9: [],
      documents: [],
      domicileElection: { kind: 'patronato', association: null, name: null, address: null },
    });
    c.patient = {
      ...c.patient,
      birthDate: birth,
      fiscalCode: cf('Verdi', 'Marta', birth, 'F'),
      mobile: null,
      healthCardNumber: null,
      document: { kind: null, number: null, issuedBy: null, issuedOn: null, expiresOn: null },
    };
    expect(check(c)).toEqual({ problems: [], warnings: [] });
    expect(oldProcedure(c, TODAY)).toBe(true);
    // I campi obbligatori del servizio.
    const empty = {
      ...c,
      diagnosis: ' ',
      preReform: emptyPreReform(),
      declarations: ['anffas' as const],
      doctor: { ...c.doctor, place: null },
    };
    expect(fields(check(empty).problems)).toEqual([
      'paziente.sesso',
      'paziente.asl',
      'diagnosi',
      'finalita',
      'deambulazione',
      'attiQuotidiani',
      'anffas',
      'certifica',
      'medico.luogo',
    ]);
    // Codici: al più cinque, validi, nel catalogo; anche quello della disabilità intellettiva.
    const coded = {
      ...c,
      icd9: [{ code: '340', description: null }],
      preReform: { ...c.preReform, intellectualDisability: { code: 'X9', description: null } },
    };
    expect(check(coded, new Set(['317'])).problems.map((i) => i.message)).toEqual([
      'Codice ICD-9-CM che non è nel catalogo in uso: 340',
      'Codice ICD-9-CM non valido: X9',
    ]);
    // Prima dei 70 anni, senza una delle condizioni, dopo il 31/12/2027: il certificato della riforma.
    const young = { ...c, patient: { ...c.patient, birthDate: '1960-01-01' } };
    young.patient.fiscalCode = cf('Verdi', 'Marta', '1960-01-01', 'F');
    expect(fields(check(young).problems)).toEqual(['procedura']);
    expect(
      check({ ...c, elderly: { chronicDisease: true, functionalDecline: false } }).problems,
    ).toEqual([
      {
        field: 'procedura',
        message:
          'Senza tutte e due le condizioni vale il certificato della riforma (legge 50/2026)',
      },
    ]);
    expect(
      fields(check({ ...c, elderly: { chronicDisease: null, functionalDecline: true } }).problems),
    ).toEqual(['anziano.cronica']);
    const late = { ...c, doctor: { ...c.doctor, date: '2028-01-02' } };
    expect(fields(checkDisabilityCertificate(late, { today: '2028-01-03' }).problems)).toEqual([
      'procedura',
    ]);
    expect(oldProcedure(late, '2028-01-03')).toBe(false);
    expect(oldProcedure({ ...c, doctor: { ...c.doctor, date: '2027-12-31' } }, '2028-01-03')).toBe(
      true,
    );
  });

  it('l’integrativo di prima (D437): visita domiciliare o risposte per l’accompagnamento', () => {
    const birth = '1950-03-01';
    const c = certificate({
      procedure: 'pre_reform',
      kind: 'supplementary',
      integrates: { certificateId: null, inpsNumber: 'INPS-0001' },
      // Le due condizioni non si ripetono; fine della domanda e ANFFAS non ci sono.
      elderly: { chronicDisease: null, functionalDecline: null },
      preReform: { ...emptyPreReform(), sex: 'F', asl: 'ASL di prova' },
      declarations: [],
      informed: false,
      icd9: [],
      documents: [],
    });
    c.patient = { ...c.patient, birthDate: birth, fiscalCode: cf('Verdi', 'Marta', birth, 'F') };
    const notice =
      'L’integrativo di prima si trasmette se la domanda è già presentata e abbinata al certificato introduttivo; la visita domiciliare si chiede almeno 5 giorni prima della visita ambulatoriale (circolare INPS n. 42/2025, par. 1.2)';
    // Senza richiesta di visita né risposte non serve.
    expect(check(c).problems.map((i) => i.message)).toEqual([
      'L’integrativo di prima serve a chiedere la visita domiciliare o a dare le risposte per l’indennità di accompagnamento (circolare INPS n. 42/2025, par. 1.2)',
    ]);
    // La sola richiesta di visita domiciliare basta; l'avviso dice quando si trasmette.
    expect(check({ ...c, declarations: ['intrasportabilita'] })).toEqual({
      problems: [],
      warnings: [{ field: 'procedura', message: notice }],
    });
    // Anche una sola delle due risposte.
    expect(check({ ...c, preReform: { ...c.preReform, walking: 'si' } }).problems).toEqual([]);
    // Le altre attestazioni non ci sono.
    expect(
      fields(check({ ...c, declarations: ['intrasportabilita', 'neoplasia'] }).problems),
    ).toEqual(['certifica']);
    // Il numero del certificato introduttivo che integra.
    expect(
      fields(
        check({
          ...c,
          declarations: ['intrasportabilita'],
          integrates: { certificateId: null, inpsNumber: '' },
        }).problems,
      ),
    ).toEqual(['integra']);
  });

  it('codici ICD-9-CM: da uno a cinque, validi, senza ripetizioni, nel catalogo', () => {
    const codes = ['340', '250.00', '299', 'V45.1', 'E888.9', '401.9'];
    const c = certificate({ icd9: codes.map((code) => ({ code, description: null })) });
    expect(check(c).problems).toEqual([{ field: 'icd9', message: 'Codici ICD-9-CM: al più 5' }]);
    c.icd9 = [
      { code: '34', description: null },
      { code: '340', description: null },
      { code: '340', description: null },
    ];
    expect(check(c).problems.map((p) => p.message)).toEqual([
      'Codice ICD-9-CM non valido: 34',
      'Codice ICD-9-CM ripetuto: 340',
    ]);
    c.icd9 = [{ code: '250.00', description: null }];
    expect(check(c, new Set(['250', '250.0'])).problems).toEqual([
      { field: 'icd9', message: 'Codice ICD-9-CM che non è nel catalogo in uso: 250.00' },
    ]);
    expect(check(c, new Set(['250.00'])).problems).toEqual([]);
  });

  it('documenti: almeno un PDF, al più 2 MB', () => {
    const c = certificate({
      documents: [
        { attachmentId: 'a', name: 'foto.jpg', size: 10, mimeType: 'image/jpeg' },
        {
          attachmentId: 'b',
          name: 'grande.pdf',
          size: 2 * 1024 * 1024 + 1,
          mimeType: 'application/pdf',
        },
        { attachmentId: 'c', name: 'quasi.pdf', size: 2_000_001, mimeType: null },
        { attachmentId: 'd', name: 'giusto.PDF', size: 2_000_000, mimeType: null },
      ],
    });
    const r = check(c);
    expect(r.problems.map((p) => p.message)).toEqual([
      'foto.jpg: il servizio dell’INPS accetta solo PDF',
      'grande.pdf: più di 2 MB',
    ]);
    expect(r.warnings.map((w) => w.message)).toEqual([
      'quasi.pdf: vicino ai 2 MB; se il servizio dell’INPS lo rifiuta, va ridotto',
    ]);
  });

  it('valutazione agli atti ed elezione di domicilio', () => {
    const c = certificate({
      recordsOnly: true,
      domicileElection: { kind: 'associazione', association: null, name: ' ', address: null },
    });
    const r = check(c);
    expect(fields(r.problems)).toEqual([
      'domicilioEletto.associazione',
      'domicilioEletto.denominazione',
    ]);
    expect(fields(r.warnings)).toEqual(['agliAtti']);
    c.domicileElection = { kind: 'patronato', association: null, name: null, address: null };
    expect(check(c).problems).toEqual([
      {
        field: 'domicilioEletto.denominazione',
        message: 'Elezione di domicilio: manca il patronato',
      },
    ]);
    c.domicileElection = {
      kind: 'associazione',
      association: 'UICI',
      name: 'Sede di prova',
      address: null,
    };
    expect(check(c).problems).toEqual([]);
  });

  it('documentazione del DM 94/2025: la categoria ICD-9-CM, senza il diabete di tipo I', () => {
    expect(codeInCategory('250.00', '250', '1 3')).toBe(true);
    expect(codeInCategory('250.02', '250', '1 3')).toBe(true);
    expect(codeInCategory('250.01', '250', '1 3')).toBe(false);
    expect(codeInCategory('250.93', '250', '1 3')).toBe(false);
    expect(codeInCategory('250', '250', '1 3')).toBe(true);
    expect(codeInCategory('250.4', '250', '1 3')).toBe(true);
    expect(codeInCategory('2500', '250', null)).toBe(false);
    expect(codeInCategory('299.80', '299', null)).toBe(true);
    expect(codeInCategory('340', '340', null)).toBe(true);
    expect(codeInCategory('341.0', '340', null)).toBe(false);

    const entry = (
      pathology: string,
      category: string,
      position: number,
      excludedFifthDigits: string | null = null,
    ): DisabilityDocumentationEntry => ({
      pathology,
      category,
      excludedFifthDigits,
      part: '2.1',
      level: 1,
      item: `Voce ${position}`,
      position,
    });
    const entries = [
      entry('Sclerosi multipla', '340', 3),
      entry('Diabete mellito di tipo 2', '250', 2, '1 3'),
      entry('Diabete mellito di tipo 2', '250', 1, '1 3'),
      entry('Disturbo dello spettro autistico', '299', 4),
    ];
    const found = documentationFor(['250.01', '340', '250.00', '250.02'], entries);
    expect(found.map((g) => [g.pathology, g.codes, g.entries.map((e) => e.position)])).toEqual([
      ['Diabete mellito di tipo 2', ['250.00', '250.02'], [1, 2]],
      ['Sclerosi multipla', ['340'], [3]],
    ]);
    expect(documentationFor(['250.01', '401.9'], entries)).toEqual([]);
  });

  it('bozza, inviato, scartato', () => {
    expect(disabilityCertificateTransition('draft', 'edit')).toEqual({ ok: true, to: 'draft' });
    expect(disabilityCertificateTransition('draft', 'record_sending')).toEqual({
      ok: true,
      to: 'sent',
    });
    expect(disabilityCertificateTransition('draft', 'discard')).toEqual({
      ok: true,
      to: 'discarded',
    });
    for (const e of ['edit', 'record_sending', 'discard'] as const) {
      expect(disabilityCertificateTransition('sent', e).ok).toBe(false);
      expect(disabilityCertificateTransition('discarded', e).ok).toBe(false);
    }
  });
});
