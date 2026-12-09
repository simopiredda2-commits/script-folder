// @vitest-environment node
import type { Ss3CertificateInput } from '@mmg/domain/ss3-certificate';
import { describe, expect, it } from 'vitest';
import { ss3BodyOf } from '../src/lib/ss3-certificate';

/**
 * Il corpo del certificato medico mod. SS3 per il servizio (D428): il medico senza il nome, le
 * date svuotate nella pagina come null. Paziente inventato.
 */
function certificate(): Ss3CertificateInput {
  return {
    patient: {
      lastName: 'Verdi',
      firstName: 'Marta',
      fiscalCode: null,
      sex: 'F',
      birthDate: '',
      birthPlace: 'Comune Uno (XX)',
      document: { kind: 'Carta d’identità', number: null, issuedBy: '', issuedOn: '' },
    },
    workHistory: 'Impiegata.',
    medicalHistory: null,
    examination: '',
    therapy: null,
    diagnosis: 'Diagnosi di prova.',
    doctor: {
      lastName: 'Marchi',
      firstName: 'Elena',
      orderNumber: '12345',
      place: 'Comune Uno',
      date: '',
    },
  };
}

describe('certificato medico mod. SS3: il corpo per il servizio (D428)', () => {
  it('medico senza il nome, date vuote come null, il resto come lo scrive la pagina', () => {
    const body = ss3BodyOf(certificate()).certificato;
    expect(body.doctor).toEqual({ orderNumber: '12345', place: 'Comune Uno', date: null });
    expect(body.patient.birthDate).toBeNull();
    expect(body.patient.document).toEqual({
      kind: 'Carta d’identità',
      number: null,
      issuedBy: '',
      issuedOn: null,
    });
    // Gli altri testi li pulisce il servizio.
    expect(body.examination).toBe('');
    expect(body.patient.sex).toBe('F');
    expect(body.diagnosis).toBe('Diagnosi di prova.');
  });
});
