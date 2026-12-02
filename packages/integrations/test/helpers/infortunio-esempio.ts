import { buildFiscalCode, INAIL_ITALY, type WorkInjuryInput } from '@mmg/domain';

/**
 * Certificati di infortunio inventati (regola 1): codici fiscali calcolati su un comune che non
 * esiste (X001), codici di comune, CAP e ASL solo nel formato dello schema.
 */
export const TODAY = '2026-12-02';

const DOCTOR_CF = buildFiscalCode({
  surname: 'Inventata',
  name: 'Medica',
  birthDate: '1970-03-04',
  sex: 'F',
  placeCode: 'X001',
});
const WORKER_CF = buildFiscalCode({
  surname: 'Prova',
  name: 'Lavoratore',
  birthDate: '1985-07-09',
  sex: 'M',
  placeCode: 'X001',
});

const ITALY = (istatCode: string) => ({ nation: INAIL_ITALY, istatCode });

/** Solo i campi obbligatori. */
export function minimalInjury(over: Partial<WorkInjuryInput> = {}): WorkInjuryInput {
  return {
    identifier: '1',
    type: 'P',
    visitIstat: '000001',
    visitDate: TODAY,
    infectiousDisease: false,
    diagnosis: 'Distorsione della caviglia destra',
    objectiveExam: 'Tumefazione e dolore alla mobilizzazione',
    prognosis: { kind: 'normal', start: TODAY, end: '2026-12-09' },
    event: {
      date: '2026-12-01',
      place: 'Magazzino',
      location: ITALY('000001'),
      causes: 'Caduta da una scala durante lo scarico della merce',
    },
    employer: {},
    doctor: { fiscalCode: DOCTOR_CF, lastName: 'Inventata', firstName: 'Medica' },
    worker: {
      fiscalCode: WORKER_CF,
      lastName: 'Prova',
      firstName: 'Lavoratore',
      sex: 'M',
      birthDate: '1985-07-09',
      citizenship: INAIL_ITALY,
      birthPlace: ITALY('000001'),
      email: 'lavoratore@example.invalid',
      residence: {
        street: 'Via delle Prove',
        number: '1',
        postalCode: '00000',
        place: ITALY('000001'),
        asl: 'XX001',
      },
    },
    ...over,
  };
}

/** Tutti i campi facoltativi scritti. */
export function completeInjury(over: Partial<WorkInjuryInput> = {}): WorkInjuryInput {
  const c = minimalInjury();
  return {
    ...c,
    type: 'C',
    priorInjuries: true,
    priorInjuriesNotes: 'Frattura dello stesso arto anni fa',
    prescriptions: 'Riposo, ghiaccio, arto sollevato',
    doctorNotes: 'Controllo fra una settimana',
    recognizedDisabilities: false,
    recognizedDisabilitiesNotes: 'Nessuna',
    hospitalized: true,
    hospital: 'Ospedale di prova',
    event: {
      ...c.event,
      time: '10:30',
      street: 'Via del Magazzino',
      number: '2/A',
      leftWorkDate: '2026-12-01',
      leftWorkTime: '11:05',
      examsDone: 'Radiografia della caviglia',
    },
    employer: {
      name: 'Azienda di prova',
      street: 'Via dell’Azienda',
      number: '3',
      postalCode: '00000',
      istatCode: '000001',
      asl: 'XX001',
      task: 'Magazziniere',
    },
    worker: {
      ...c.worker,
      pec: 'lavoratore@pec.example.invalid',
      phone: { prefix: '39', number: '0110000000' },
      mobile: { prefix: '39', number: '3330000000' },
      domicile: {
        street: 'Via del Domicilio',
        number: '4',
        postalCode: '00000',
        place: ITALY('000002'),
        asl: 'XX002',
      },
      careDomicile: {
        street: 'Via delle Cure',
        number: '5',
        postalCode: '00000',
        place: ITALY('000003'),
        asl: 'XX003',
        careOf: 'Citofono Prova',
      },
    },
    ...over,
  };
}
