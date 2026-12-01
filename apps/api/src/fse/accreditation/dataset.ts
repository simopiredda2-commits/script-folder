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
        vaccine: { text: 'Vaccino antinfluenzale di prova' },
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
      },
    ],
  };
}
