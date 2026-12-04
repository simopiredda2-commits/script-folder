/**
 * Il Profilo del paziente di prova per la fase 1 dell'accreditamento (D305). Dati inventati
 * (regola 1), con i codici fiscali fittizi della lista del Ministero: nelle chiamate al Gateway di
 * prova vanno solo quelli (README di it-fse-accreditamento-v2). Nome, cognome, sesso e data di
 * nascita sono quelli che i codici fiscali dicono; il comune è quello inventato delle prove.
 * Le voci cliniche sono di prova, con i codici dei dizionari del Ministero e, per le diagnosi, il
 * testo del catalogo ICD-9-CM 2007 (packages/reference/data/trascrizioni/icd9cm).
 */

import { EXEMPTION_CATALOG, type PssCdaInput } from '@mmg/integrations';

const PLACE = { istatCode: '999999', city: 'Comune di prova', province: 'XX' };

/** `patientCf` e `doctorCf` dalla lista del Ministero (per esempio il primo e il sesto). */
export function accreditationInput(patientCf: string, doctorCf: string, at: Date): PssCdaInput {
  return {
    document: {
      id: { root: '2.999.1.1', extension: 'PSS.ACCREDITAMENTO.1' },
      idAuthority: 'Ente di prova',
      setId: { root: '2.999.1.1', extension: 'PSS.ACCREDITAMENTO.1' },
      version: 1,
      createdAt: at,
      confidentiality: 'N',
    },
    patient: {
      fiscalCode: patientCf,
      firstName: 'Prima',
      lastName: 'Prova',
      sex: 'F',
      birthDate: '2000-01-01',
      birthPlace: PLACE,
      address: { ...PLACE, postalCode: '00000', street: 'Via di Prova 1' },
    },
    author: {
      fiscalCode: doctorCf,
      firstName: 'Nuovo',
      lastName: 'Test',
      prefix: 'Dott.',
      telecoms: {
        phone: '000 0000000',
        email: 'studio@esempio.invalid',
        pec: 'medico@pec.invalid',
      },
      time: at,
    },
    custodian: {
      id: { root: '2.999.2', extension: 'CUSTODE' },
      name: 'Custode di prova',
      address: { ...PLACE, street: 'Via del Custode 2' },
    },
    legalAuthenticatorTime: at,
    serviceTime: at,
    allergies: [
      {
        id: '00000000-0000-4000-8000-0000000000a1',
        type: { code: 'DALG', display: 'Drug Allergy' },
        agent: { code: 'J01CA04', system: 'ATC', display: 'Amoxicillina' },
        status: 'active',
        onsetOn: '2015-05-01',
        criticality: 'H',
        comment: 'Orticaria diffusa',
      },
    ],
    therapies: [
      {
        id: '00000000-0000-4000-8000-0000000000b1',
        drug: { atc: 'C09AA02', name: 'Farmaco di prova 20 mg', atcName: 'Enalapril' },
        route: { code: 'PO', display: 'Swallow, oral', label: 'per bocca' },
        startOn: '2024-03-01',
        status: 'active',
        dosage: '1 compressa al mattino',
      },
    ],
    problems: [
      {
        id: '00000000-0000-4000-8000-0000000000c1',
        code: {
          code: '401.9',
          system: 'ICD9CM',
          display: 'Ipertensione essenziale non specificata',
        },
        text: 'Ipertensione arteriosa',
        state: 'active',
        chronic: true,
        onsetOn: '2024-02-01',
      },
    ],
    familyHistory: [
      {
        id: '00000000-0000-4000-8000-0000000000d1',
        relative: { code: 'MTH', display: 'Madre', sex: 'F' },
        code: {
          code: '250.00',
          display:
            'Diabete mellito, tipo II o non specificato, non definito se scompensato, senza menzione di complicazioni',
        },
        text: 'Diabete della madre',
        onsetAge: 60,
        recordedOn: '2026-09-01',
      },
    ],
    vitals: [
      {
        id: '00000000-0000-4000-8000-0000000000e1',
        loinc: '29463-7',
        label: 'Peso',
        value: '62',
        unit: 'kg',
        measuredOn: '2026-11-01',
      },
    ],
    lifestyle: [
      {
        id: '00000000-0000-4000-8000-0000000000f1',
        loinc: '72166-2',
        label: 'Fumo',
        text: 'Non fumatrice',
        recordedOn: '2026-10-01',
      },
    ],
    motorCapacity: { code: 'LA21285-4', display: 'Autonomo', since: '2026-01-10' },
    // Le sezioni con i dati già in cartella (D307).
    exemptions: [
      {
        id: '00000000-0000-4000-8000-000000000101',
        code: '031',
        codeSystem: EXEMPTION_CATALOG,
        display: null,
        fromOn: '2024-02-01',
        toOn: null,
        active: true,
      },
    ],
    vaccinations: [
      {
        id: '00000000-0000-4000-8000-000000000111',
        // Il vaccino scelto dalla banca dati dei farmaci (D310): AIC e ATC dell'anagrafica AIFA.
        vaccine: {
          code: '043132036',
          system: 'AIC',
          display: 'FLUARIX TETRA',
          atc: 'J07BB02',
        },
        givenOn: '2025-10-20',
        lot: 'LOTTO-PROVA-1',
        doseNumber: 1,
        comment: null,
      },
    ],
    pregnancies: [
      {
        id: '00000000-0000-4000-8000-000000000121',
        text: 'Nessuna gravidanza',
        recordedOn: '2026-09-01',
        // I numeri della storia ostetrica con i codici LOINC della guida (D310).
        counts: [{ code: '11996-6', display: 'Gravidanze', value: 0 }],
      },
    ],
    labResults: [
      {
        id: '00000000-0000-4000-8000-000000000131',
        analyte: 'Glicemia',
        value: '98',
        unit: 'mg/dL',
        referenceLow: '70',
        referenceHigh: '100',
        referenceText: null,
        performedOn: '2026-10-15',
        // L'esame con il codice LOINC e l'unità UCUM dei dizionari del Ministero (D310).
        loinc: { code: '2345-7', display: 'Glucose [Mass/Vol]' },
        ucum: true,
      },
    ],
    // Le sezioni che mancavano ai casi 476 e 477 (D309), con i codici dei dizionari del Ministero.
    devices: [
      {
        id: '00000000-0000-4000-8000-000000000141',
        cnd: { code: 'J010103', display: 'PACE MAKER IMPIANTABILI BICAMERALI' },
        text: 'Pacemaker bicamerale',
        suppliedOn: '2019-05-10',
      },
    ],
    carePlan: [
      {
        id: '00000000-0000-4000-8000-000000000151',
        kind: 'medication',
        // Il farmaco dell'esempio del Ministero (PSS.xml di it-fse-support).
        drug: { aic: '035606033', atc: 'B01AX05', name: 'ARIXTRA*2,5MG/0,5MLSC 10SIR.' },
        text: 'Terapia prevista dopo il controllo',
        fromOn: '2026-12-15',
        toOn: '2027-01-15',
      },
      {
        id: '00000000-0000-4000-8000-000000000152',
        kind: 'encounter',
        type: { code: 'AMB', display: 'Ambulatoriale' },
        text: 'Controllo cardiologico',
        fromOn: '2027-02-01',
        toOn: null,
      },
    ],
    procedures: [
      {
        id: '00000000-0000-4000-8000-000000000161',
        code: {
          code: '37.80',
          display:
            'Inserzione di pace-maker permanente, iniziale o sostituzione; tipo di strumento non specificato',
        },
        text: 'Impianto di pacemaker',
        status: 'completed',
        fromOn: '2019-05-10',
        toOn: '2019-05-10',
        reason: { code: '426.0', display: 'Blocco atrioventricolare completo' },
        encounter: {
          id: '00000000-0000-4000-8000-000000000171',
          type: { code: 'IMP', display: 'Ricovero' },
          facility: 'Ospedale di prova',
          fromOn: '2019-05-09',
          toOn: '2019-05-14',
          reason: null,
        },
      },
    ],
    encounters: [
      {
        id: '00000000-0000-4000-8000-000000000171',
        type: { code: 'IMP', display: 'Ricovero' },
        facility: 'Ospedale di prova',
        fromOn: '2019-05-09',
        toOn: '2019-05-14',
        reason: 'Blocco atrioventricolare',
      },
    ],
    organDonation: {
      id: '00000000-0000-4000-8000-000000000181',
      choice: 'consent',
      declaredOn: '2018-06-07',
      where: 'In Comune',
    },
    // La rete con il solo nome: il catalogo della regione con i codici è da completare (D309).
    diseaseNetworks: [
      {
        id: '00000000-0000-4000-8000-000000000191',
        network: { text: 'Rete di patologia di prova' },
        status: 'active',
        fromOn: '2020-01-01',
        toOn: null,
        comment: null,
      },
    ],
  };
}
