import { describe, expect, it } from 'vitest';
import { buildFiscalCode } from '../src/codice-fiscale';
import {
  checkSs3Certificate,
  ss3CertificateTransition,
  ss3Deadline,
  type Ss3CertificateInput,
} from '../src/ss3-certificate';

/**
 * Certificato medico mod. SS3 dell'INPS (D428): campi obbligatori del modello SS3 e del servizio
 * online, date, termine di 90 giorni della domanda e ciclo bozza, inviato, scartato. Pazienti
 * inventati, nati in comuni immaginari.
 */
const TODAY = '2026-12-09';

function certificate(over: Partial<Ss3CertificateInput> = {}): Ss3CertificateInput {
  return {
    patient: {
      lastName: 'Verdi',
      firstName: 'Marta',
      fiscalCode: buildFiscalCode({
        surname: 'Verdi',
        name: 'Marta',
        birthDate: '1970-05-12',
        sex: 'F',
        placeCode: 'X001',
      }),
      sex: 'F',
      birthDate: '1970-05-12',
      birthPlace: 'Comune Uno (XX)',
      document: {
        kind: 'Carta d’identità',
        number: 'CA00000XX',
        issuedBy: 'Comune Uno',
        issuedOn: '2022-03-01',
      },
    },
    workHistory: 'Impiegata dal 1995; prima operaia.',
    medicalHistory: 'Anamnesi di prova, con un ricovero nel 2025.',
    examination: 'Obiettività di prova.',
    therapy: 'Terapia di prova.',
    diagnosis: 'Diagnosi di prova.',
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

const messages = (c: Ss3CertificateInput, today = TODAY) =>
  checkSs3Certificate(c, { today }).problems.map((i) => i.message);

describe('certificato medico mod. SS3 (D428)', () => {
  it('un certificato completo non ha problemi né avvisi', () => {
    expect(checkSs3Certificate(certificate(), { today: TODAY })).toEqual({
      problems: [],
      warnings: [],
    });
  });

  it('i campi obbligatori del modello SS3 (AP42) e del servizio dell’INPS', () => {
    const c = certificate();
    const empty = certificate({
      patient: {
        lastName: ' ',
        firstName: null,
        fiscalCode: null,
        sex: null,
        birthDate: null,
        birthPlace: null,
        document: { kind: null, number: '', issuedBy: null, issuedOn: null },
      },
      workHistory: null,
      medicalHistory: ' ',
      examination: null,
      therapy: null,
      diagnosis: '',
      doctor: { lastName: null, firstName: null, orderNumber: ' ', place: null, date: null },
    });
    expect(messages(empty)).toEqual([
      'Manca la data del certificato',
      'Paziente: manca il cognome',
      'Paziente: manca il nome',
      'Paziente: manca il codice fiscale',
      'Manca la data di nascita',
      'Documento di riconoscimento: manca il tipo',
      'Documento di riconoscimento: manca il numero',
      'Documento di riconoscimento: manca chi l’ha rilasciato',
      'Manca la data di rilascio del documento',
      'Manca il campo «Anamnesi lavorativa pregressa e occupazione attuale»',
      'Manca il campo «Anamnesi remota e prossima (in particolare evidenza ricoveri ospedalieri)»',
      'Manca il campo «Obiettività»',
      'Manca il campo «Terapia»',
      'Manca il campo «Diagnosi»',
      'Medico: manca il cognome',
      'Medico: manca il nome',
      'Medico: manca il numero di iscrizione all’ordine',
      'Manca il luogo del certificato',
    ]);
    // Sesso e luogo di nascita li prende il servizio dall'archivio dell'INPS: non obbligatori.
    expect(messages({ ...c, patient: { ...c.patient, sex: null, birthPlace: null } })).toEqual([]);
  });

  it('codice fiscale, sesso e caratteri non ammessi', () => {
    const c = certificate();
    const good = c.patient.fiscalCode!;
    const bad = good.slice(0, 15) + (good[15] === 'A' ? 'B' : 'A');
    expect(messages({ ...c, patient: { ...c.patient, fiscalCode: bad } })).toEqual([
      'Paziente: codice fiscale non valido',
    ]);
    expect(messages({ ...c, patient: { ...c.patient, sex: 'X' as unknown as 'M' } })).toEqual([
      'Paziente: il sesso è M o F',
    ]);
    expect(messages({ ...c, diagnosis: 'Diagnosi\u0001' })).toEqual([
      'Diagnosi: contiene un carattere non ammesso',
    ]);
  });

  it('le date: esistono, non prima del 1900, non dopo oggi, in ordine', () => {
    const c = certificate();
    expect(messages({ ...c, doctor: { ...c.doctor, date: '2026-02-30' } })).toEqual([
      'Data del certificato: non valida',
    ]);
    expect(messages({ ...c, doctor: { ...c.doctor, date: '2026-12-10' } })).toEqual([
      'Data del certificato: non dopo oggi',
    ]);
    expect(messages({ ...c, patient: { ...c.patient, birthDate: '1899-12-31' } })).toEqual([
      'Data di nascita: non prima del 01/01/1900',
    ]);
    expect(
      messages({
        ...c,
        doctor: { ...c.doctor, date: '2026-12-01' },
        patient: { ...c.patient, birthDate: '2026-12-02' },
      }),
    ).toContain('Data di nascita: non dopo la data del certificato');
    const doc = (issuedOn: string) => ({
      ...c,
      patient: { ...c.patient, document: { ...c.patient.document, issuedOn } },
    });
    expect(messages(doc('2026-12-10'))).toEqual(['Data di rilascio del documento: non dopo oggi']);
    expect(messages(doc('1969-01-01'))).toEqual([
      'Data di rilascio del documento: non prima della nascita',
    ]);
  });

  it('la domanda entro 90 giorni dal rilascio del certificato (circolare INPS n. 91/2012)', () => {
    expect(ss3Deadline('2026-12-09')).toBe('2027-03-09');
    expect(ss3Deadline('2026-03-01')).toBe('2026-05-30');
    // Nell'ora legale il giorno resta quello.
    expect(ss3Deadline('2026-03-28')).toBe('2026-06-26');
  });

  it('bozza, inviato, scartato', () => {
    expect(ss3CertificateTransition('draft', 'edit')).toEqual({ ok: true, to: 'draft' });
    expect(ss3CertificateTransition('draft', 'record_sending')).toEqual({ ok: true, to: 'sent' });
    expect(ss3CertificateTransition('draft', 'discard')).toEqual({ ok: true, to: 'discarded' });
    for (const event of ['edit', 'record_sending', 'discard'] as const) {
      expect(ss3CertificateTransition('sent', event)).toEqual({
        ok: false,
        reason: 'Certificato già inviato all’INPS: nel servizio non si modifica più, e qui nemmeno',
      });
      expect(ss3CertificateTransition('discarded', event)).toEqual({
        ok: false,
        reason: 'Certificato scartato: non si modifica',
      });
    }
  });
});
