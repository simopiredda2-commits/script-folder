import { describe, expect, it } from 'vitest';
import {
  isTsSpecialization,
  SimulatedGateway,
  TS_SPECIALIZATIONS,
  tsAddress,
  tsPhone,
  whiteDoctorProblems,
  whiteSchemaProblems,
  type PrescriptionMessage,
  type ServiceAuth,
} from '../src';

/** Credenziali e dati inventati: il codice fiscale ha il luogo di nascita con la X (D12). */
const auth: ServiceAuth = { username: 'utente-di-prova', password: 'parola-di-prova', pin: '1234' };
const address = {
  street: 'Via di Prova 1',
  postalCode: '00000',
  municipality: 'Comune di prova',
  province: 'TO',
};
const doctor = {
  userId: 'u1',
  name: 'Dott.ssa di prova',
  fiscalCode: 'MRCLNE70A41X001X',
  orderNumber: 'PROVA-0001',
  tsSpecialization: 'F',
  address,
  phone: '000 0000001',
};
const white = (over: Partial<PrescriptionMessage> = {}): PrescriptionMessage => ({
  localId: 'b1',
  kind: 'white',
  patientFiscalCode: 'RTOLNI50C54X101X',
  doctor,
  lines: [{ drugName: 'Farmaco di prova', quantity: 1, painTherapy: false }],
  compiledAt: '2026-12-10',
  ...over,
});

describe('ricetta bianca: dati del medico per il Sistema TS (specifiche del 12/11/2026, D447)', () => {
  it('indirMedico: via e civico, CAP, città e provincia separati da «|», come nell’esempio delle specifiche', () => {
    expect(
      tsAddress({
        street: 'Via Mario Carucci, 99',
        postalCode: '00143',
        municipality: 'Roma',
        province: 'RM',
      }),
    ).toBe('Via Mario Carucci, 99|00143|Roma|RM');
    // Un «|» nei dati non deve spezzare i campi; la sigla si scrive in maiuscolo.
    expect(tsAddress({ ...address, street: 'Via A | B 2', province: 'to' })).toBe(
      'Via A B 2|00000|Comune di prova|TO',
    );
    for (const broken of [
      { ...address, street: ' ' },
      { ...address, postalCode: '1010' },
      { ...address, municipality: null },
      { ...address, province: 'Torino' },
    ])
      expect(tsAddress(broken)).toBeNull();
    expect(tsAddress(null)).toBeNull();
  });

  it('telefMedico: «+39|» e il numero con il suo prefisso, come negli esempi; altri prefissi internazionali no', () => {
    expect(tsPhone('06 1234 5678')).toBe('+39|0612345678');
    expect(tsPhone('+39 333 1234567890')).toBe('+39|3331234567890');
    expect(tsPhone('0039 011/123.45-67')).toBe('+39|0111234567');
    expect(tsPhone('+41 22 123 45 67')).toBeNull();
    expect(tsPhone('12345')).toBeNull();
    expect(tsPhone('')).toBeNull();
    expect(tsPhone(null)).toBeNull();
  });

  it('codSpecializzazione: le 14 lettere della classificazione del Sistema TS, F per il medico di medicina generale', () => {
    expect(TS_SPECIALIZATIONS.map((s) => s.code).join('')).toBe('ABCDFGHIKPTUXZ');
    expect(TS_SPECIALIZATIONS.find((s) => s.code === 'F')!.label).toBe(
      'Medico di medicina generale',
    );
    expect(isTsSpecialization('F')).toBe(true);
    expect(isTsSpecialization('E')).toBe(false);
    expect(isTsSpecialization(null)).toBe(false);
  });

  it('dice con parole sue che cosa manca dei dati obbligatori del medico', () => {
    expect(whiteDoctorProblems(doctor)).toEqual([]);
    expect(whiteDoctorProblems({})).toEqual([
      'il codice fiscale del medico',
      'la lettera della specializzazione delle credenziali del Sistema TS (F per il medico di medicina generale)',
      'il numero di iscrizione all’albo',
      'l’indirizzo dello studio: via e numero civico, CAP di 5 cifre, comune e sigla della provincia',
      'un telefono italiano del medico o dello studio (le cifre, anche con +39 davanti)',
    ]);
  });

  it('il simulatore rifiuta come il Sistema TS la richiesta fuori dallo schema: «Errore non gestito»', async () => {
    const ts = new SimulatedGateway('sistema_ts');
    const missing = await ts.send(
      white({ doctor: { ...doctor, orderNumber: null, phone: '+41 22 123 45 67' } }),
      auth,
    );
    expect(missing.outcome).toBe('rejected');
    if (missing.outcome === 'rejected') {
      expect(missing.code).toBe('SIM-SCHEMA');
      expect(missing.message).toMatch(
        /^Errore non gestito: .*numero di iscrizione all’albo.*telefono/,
      );
    }
    expect(whiteSchemaProblems(white({ lines: [{ drugName: 'X', quantity: 100 }] }))).toEqual([
      'riga 1: la quantità da 1 a 99',
    ]);
    // Con i dati che servono la ricetta passa, e il simulatore dà l'NRBE e il promemoria.
    const ok = await ts.send(white(), auth);
    expect(ok.outcome).toBe('accepted');
    if (ok.outcome === 'accepted') expect(ok.nre).toMatch(/^SIMB\d{12}$/);
  });

  it('le ricette del SSN non hanno questi controlli: i dati del medico li compila il servizio della regione', async () => {
    const sar = new SimulatedGateway('regional');
    const r = await sar.send(
      white({ kind: 'pharma_ssn', doctor: { userId: 'u1', name: 'Dott.ssa di prova' } }),
      auth,
    );
    expect(r.outcome).toBe('accepted');
  });
});
