import { EXEMPTION_CATALOG, type PssCdaInput } from '../../src/fse/cda';

/** Dati inventati (regola 1): codici fiscali con un comune che non esiste (X001). */
const place = { istatCode: '999999', city: 'Comune di prova', province: 'XX' };
export function sampleInput(over: Partial<PssCdaInput> = {}): PssCdaInput {
  const created = new Date('2026-11-18T09:30:00Z');
  return {
    document: {
      id: { root: '2.999.1.1', extension: 'PSS.1' },
      setId: { root: '2.999.1.1', extension: 'PSS.1' },
      version: 1,
      createdAt: created,
      confidentiality: 'N',
    },
    patient: {
      fiscalCode: 'PRVPZN70A41X001X',
      firstName: 'Paziente',
      lastName: 'Di Prova',
      sex: 'F',
      birthDate: '1970-01-01',
      birthPlace: place,
      address: { ...place, postalCode: '00000', street: 'Via Inventata 1' },
    },
    author: {
      fiscalCode: 'MDCPRV65B12X001Y',
      firstName: 'Medica',
      lastName: 'Inventata',
      prefix: 'Dott.ssa',
      telecoms: {
        phone: '000 0000000',
        email: 'studio@esempio.invalid',
        pec: 'medico@pec.invalid',
      },
      time: created,
    },
    custodian: {
      id: { root: '2.999.2', extension: 'CUSTODE' },
      name: 'Custode di prova',
      address: { ...place, street: 'Via del Custode 2' },
    },
    legalAuthenticatorTime: created,
    serviceTime: created,
    allergies: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        type: { code: 'DALG', display: 'Drug Allergy' },
        agent: { code: 'J01CA04', system: 'ATC', display: 'Amoxicillina' },
        status: 'active',
        onsetOn: '2010-05-01',
        criticality: 'H',
        comment: 'Orticaria diffusa & prurito <grave>',
      },
      {
        id: '00000000-0000-4000-8000-000000000002',
        type: { code: 'ALG', display: 'Allergy' },
        agent: { code: '288328004', system: 'ALLERGENI', display: "Veleno d'api" },
        status: 'inactive',
        onsetOn: '2001-07-10',
        endOn: '2015-01-01',
      },
      {
        id: '00000000-0000-4000-8000-000000000003',
        type: { code: 'FINT', display: 'Food Intolerance' },
        agent: { text: 'Latte vaccino' },
        status: 'active',
      },
    ],
    therapies: [
      {
        id: '00000000-0000-4000-8000-000000000011',
        drug: {
          aic: '000000001',
          atc: 'C09AA02',
          name: 'Farmaco di prova 20 mg',
          atcName: 'Enalapril',
        },
        route: { code: 'PO', display: 'Swallow, oral', label: 'per bocca' },
        startOn: '2020-03-01',
        status: 'active',
        dosage: '1 compressa al mattino',
      },
      {
        id: '00000000-0000-4000-8000-000000000012',
        drug: { atc: 'A10AE04', name: 'Insulina di prova', atcName: 'Insulina glargine' },
        route: { code: 'SQ', display: 'Injection, subcutaneous' },
        startOn: '2021-01-15',
        status: 'active',
      },
    ],
    problems: [
      {
        id: '00000000-0000-4000-8000-000000000021',
        code: { code: '250.00', system: 'ICD9CM', display: 'Diabete mellito tipo II' },
        text: 'Diabete mellito di tipo 2',
        state: 'active',
        chronic: true,
        onsetOn: '2019-06-01',
      },
      {
        id: '00000000-0000-4000-8000-000000000022',
        code: {
          code: 'Z90.4',
          system: 'ORGANI_MANCANTI',
          display: 'Mancanza di parti del tratto digerente',
        },
        text: 'Colecistectomia',
        state: 'resolved',
        chronic: false,
        onsetOn: '2012-02-01',
        resolvedOn: '2012-03-01',
      },
    ],
    familyHistory: [
      {
        id: '00000000-0000-4000-8000-000000000031',
        relative: { code: 'FTH', display: 'Padre', sex: 'M' },
        code: { code: '410.9', display: 'Infarto miocardico acuto' },
        text: 'Infarto del padre',
        onsetAge: 55,
      },
    ],
    vitals: [
      {
        id: '00000000-0000-4000-8000-000000000041',
        loinc: '29463-7',
        label: 'Peso',
        value: '70',
        unit: 'kg',
        measuredOn: '2026-11-01',
      },
      {
        id: '00000000-0000-4000-8000-000000000042',
        loinc: '8480-6',
        label: 'Pressione sistolica',
        value: '130',
        unit: 'mm[Hg]',
        measuredOn: '2026-11-01',
      },
    ],
    lifestyle: [
      {
        id: '00000000-0000-4000-8000-000000000051',
        loinc: '72166-2',
        label: 'Fumo',
        text: 'Ex fumatrice dal 2015',
        recordedOn: '2026-10-01',
      },
    ],
    motorCapacity: { code: 'LA21285-4', display: 'Autonomo', since: '2026-01-10' },
    exemptions: [
      {
        id: '00000000-0000-4000-8000-000000000061',
        code: '031',
        codeSystem: EXEMPTION_CATALOG,
        display: 'Esenzione di prova in corso',
        fromOn: '2020-01-10',
        toOn: '2027-01-10',
        active: true,
      },
      {
        id: '00000000-0000-4000-8000-000000000062',
        code: 'E01',
        codeSystem: EXEMPTION_CATALOG,
        display: 'Esenzione di prova scaduta',
        fromOn: null,
        toOn: '2024-12-31',
        active: false,
      },
    ],
    vaccinations: [
      {
        id: '00000000-0000-4000-8000-000000000071',
        vaccine: { text: 'Vaccino antinfluenzale di prova' },
        givenOn: '2025-10-20',
        lot: 'LOTTO-PROVA-1',
        doseNumber: 1,
        comment: 'Nessuna reazione riferita',
      },
      {
        id: '00000000-0000-4000-8000-000000000072',
        vaccine: { code: 'J07BB02', system: 'ATC', display: 'Vaccino di prova con ATC' },
        givenOn: null,
        lot: null,
        doseNumber: null,
        comment: null,
      },
      {
        // Il vaccino dalla banca dati (D310): AIC di una confezione dell'anagrafica AIFA pubblica,
        // con l'ATC come traduzione.
        id: '00000000-0000-4000-8000-000000000073',
        vaccine: { code: '043132036', system: 'AIC', display: 'FLUARIX TETRA', atc: 'J07BB02' },
        givenOn: '2026-10-20',
        lot: 'LOTTO-PROVA-2',
        doseNumber: 1,
        comment: null,
      },
    ],
    pregnancies: [
      {
        id: '00000000-0000-4000-8000-000000000081',
        text: 'Due gravidanze, due parti a termine',
        recordedOn: '2026-09-01',
        // I numeri della storia ostetrica (D310).
        counts: [
          { code: '11996-6', display: 'Gravidanze', value: 2 },
          { code: '11639-2', display: 'Nascite nei termini', value: 2 },
        ],
      },
      {
        id: '00000000-0000-4000-8000-000000000082',
        text: '',
        recordedOn: '2026-09-01',
        counts: [{ code: '11614-5', display: 'Aborti spontanei', value: 0 }],
      },
    ],
    labResults: [
      {
        id: '00000000-0000-4000-8000-000000000091',
        analyte: 'Glicemia',
        value: '98',
        unit: 'mg/dL',
        referenceLow: '70',
        referenceHigh: '100',
        referenceText: null,
        performedOn: '2026-10-15',
        // Con il codice LOINC e l'unità UCUM: valore PQ e intervallo IVL_PQ (D310).
        loinc: { code: '2345-7', display: 'Glucose [Mass/Vol]' },
        ucum: true,
      },
      {
        id: '00000000-0000-4000-8000-000000000092',
        analyte: 'Emoglobina glicata',
        value: '5,6',
        unit: '%',
        referenceLow: null,
        referenceHigh: null,
        referenceText: 'fino a 6,0',
        performedOn: '2026-10-15',
        loinc: { code: '4548-4', display: 'HbA1c (Bld) [Mass fraction]' },
        ucum: true,
      },
      {
        id: '00000000-0000-4000-8000-000000000093',
        analyte: 'Esame di prova senza unità né riferimento',
        value: 'negativo',
        unit: null,
        referenceLow: null,
        referenceHigh: null,
        referenceText: null,
        performedOn: '2026-11-02',
      },
    ],
    // Le sezioni che mancavano al caso 476 (D309), con i codici dei dizionari del Ministero.
    devices: [
      {
        id: '00000000-0000-4000-8000-0000000000a1',
        cnd: { code: 'J010103', display: 'PACE MAKER IMPIANTABILI BICAMERALI' },
        text: 'Pacemaker bicamerale di prova',
        suppliedOn: '2019-05-10',
      },
      {
        id: '00000000-0000-4000-8000-0000000000a2',
        cnd: { code: 'J0101', display: 'PACE MAKER IMPIANTABILI' },
        text: 'Dispositivo di prova con la data non nota',
        suppliedOn: null,
      },
    ],
    carePlan: [
      {
        id: '00000000-0000-4000-8000-0000000000b1',
        kind: 'medication',
        // Il farmaco dell'esempio del Ministero (PSS.xml di it-fse-support).
        drug: { aic: '035606033', atc: 'B01AX05', name: 'ARIXTRA*2,5MG/0,5MLSC 10SIR.' },
        text: 'Terapia di prova prevista',
        fromOn: '2026-12-15',
        toOn: '2027-01-15',
      },
      {
        id: '00000000-0000-4000-8000-0000000000b2',
        kind: 'encounter',
        type: { code: 'AMB', display: 'Ambulatoriale' },
        text: 'Visita di controllo di prova',
        fromOn: '2027-02-01',
        toOn: null,
      },
      {
        id: '00000000-0000-4000-8000-0000000000b3',
        kind: 'procedure',
        code: { code: '88.72', display: 'Diagnostica ecografica del cuore' },
        text: 'Ecocardiogramma di prova',
        fromOn: '2027-03-01',
        toOn: null,
      },
      {
        id: '00000000-0000-4000-8000-0000000000b4',
        kind: 'procedure',
        code: null,
        text: 'Procedura di prova senza codice',
        fromOn: '2027-03-10',
        toOn: '2027-03-12',
      },
      {
        // L'esame da fare, con il codice LOINC (D310).
        id: '00000000-0000-4000-8000-0000000000b5',
        kind: 'exam',
        loinc: { code: '4548-4', display: 'HbA1c (Bld) [Mass fraction]' },
        text: 'Emoglobina glicata di controllo di prova',
        fromOn: '2027-04-01',
        toOn: null,
      },
    ],
    procedures: [
      {
        id: '00000000-0000-4000-8000-0000000000c1',
        code: {
          code: '37.80',
          display:
            'Inserzione di pace-maker permanente, iniziale o sostituzione; tipo di strumento non specificato',
        },
        text: 'Impianto di pacemaker di prova',
        status: 'completed',
        fromOn: '2019-05-10',
        toOn: '2019-05-12',
        reason: { code: '426.0', display: 'Blocco atrioventricolare completo' },
        encounter: {
          id: '00000000-0000-4000-8000-0000000000d1',
          type: { code: 'IMP', display: 'Ricovero' },
          facility: 'Ospedale di prova',
          fromOn: '2019-05-09',
          toOn: '2019-05-14',
          reason: null,
        },
      },
      {
        id: '00000000-0000-4000-8000-0000000000c2',
        code: { code: '88.72', display: 'Diagnostica ecografica del cuore' },
        text: 'Procedura di prova in corso',
        status: 'active',
        fromOn: '2026-11-20',
        toOn: null,
        reason: null,
        encounter: null,
      },
    ],
    encounters: [
      {
        id: '00000000-0000-4000-8000-0000000000d1',
        type: { code: 'IMP', display: 'Ricovero' },
        facility: 'Ospedale di prova',
        fromOn: '2019-05-09',
        toOn: '2019-05-14',
        reason: 'Ricovero di prova',
      },
      {
        id: '00000000-0000-4000-8000-0000000000d2',
        type: { code: 'CARD', display: 'Cardiologia' },
        facility: 'Ambulatorio di cardiologia di prova',
        fromOn: '2026-10-01',
        toOn: null,
        reason: null,
      },
    ],
    organDonation: {
      id: '00000000-0000-4000-8000-0000000000e1',
      choice: 'consent',
      declaredOn: '2018-06-07',
      where: 'In Comune, al rinnovo della carta d’identità',
    },
    diseaseNetworks: [
      {
        id: '00000000-0000-4000-8000-0000000000f1',
        // Il codice dell'esempio del Ministero (PSS.xml di it-fse-support): un catalogo regionale.
        network: {
          code: 'XX',
          system: '2.16.840.1.113883.2.9.2.30.3.1.3.6.10.1',
          display: 'Rete IMA',
        },
        status: 'active',
        fromOn: null,
        toOn: null,
        comment: 'Nota di prova sulla rete',
      },
      {
        id: '00000000-0000-4000-8000-0000000000f2',
        network: { text: 'Rete di prova senza catalogo' },
        status: 'completed',
        fromOn: '2020-01-01',
        toOn: '2024-12-31',
        comment: null,
      },
    ],
    ...over,
  };
}
