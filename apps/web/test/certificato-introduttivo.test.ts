// @vitest-environment node
import {
  emptyPreReform,
  type DisabilityCertificateInput,
} from '@mmg/domain/disability-certificate';
import { describe, expect, it } from 'vitest';
import { bodyOf, isPdf } from '../src/lib/disability-certificate';

/**
 * Il corpo del certificato medico introduttivo per il servizio (D427): i documenti come allegati,
 * il medico senza il nome, le date svuotate nella pagina come null. Paziente inventato.
 */
function certificate(): DisabilityCertificateInput {
  return {
    procedure: 'reform',
    kind: 'introductory',
    integrates: null,
    patient: {
      lastName: 'Verdi',
      firstName: 'Marta',
      fiscalCode: null,
      birthDate: '',
      birthPlace: 'Comune Uno (XX)',
      mobile: '333 000 0001',
      email: '',
      pec: null,
      healthCardNumber: null,
      document: {
        kind: 'Carta d’identità',
        number: null,
        issuedBy: null,
        issuedOn: '',
        expiresOn: '2032-03-01',
      },
      residence: { street: null, number: null, town: null, province: null, postalCode: null },
      domicile: null,
    },
    representative: {
      role: 'tutore',
      lastName: 'Ferri',
      firstName: 'Paolo',
      fiscalCode: null,
      birthDate: '',
      birthPlace: null,
    },
    elderly: { chronicDisease: null, functionalDecline: null },
    informed: true,
    assessments: [],
    alreadyDisabledFor: null,
    history: null,
    course: null,
    diagnosis: null,
    icd9: [{ code: '250.00', description: 'Dal catalogo' }],
    declarations: [],
    recordsOnly: false,
    proactiveServices: false,
    domicileElection: { kind: 'nessuna', association: null, name: null, address: null },
    documents: [
      { attachmentId: 'a1', name: 'relazione.pdf', size: 300_000, mimeType: 'application/pdf' },
    ],
    preReform: emptyPreReform(),
    doctor: {
      lastName: 'Marchi',
      firstName: 'Elena',
      orderNumber: '12345',
      place: 'Comune Uno',
      date: '',
    },
  };
}

describe('certificato medico introduttivo: il corpo per il servizio (D427)', () => {
  it('documenti come allegati, medico senza il nome, date vuote come null', () => {
    const body = bodyOf(certificate()).certificato;
    expect(body.documents).toEqual([{ attachmentId: 'a1' }]);
    expect(body.doctor).toEqual({ orderNumber: '12345', place: 'Comune Uno', date: null });
    expect(body.patient.birthDate).toBeNull();
    expect(body.patient.document).toMatchObject({ issuedOn: null, expiresOn: '2032-03-01' });
    expect(body.representative).toMatchObject({ role: 'tutore', birthDate: null });
    // Gli altri testi li pulisce il servizio; i codici restano come sono.
    expect(body.patient.email).toBe('');
    expect(body.icd9).toEqual([{ code: '250.00', description: 'Dal catalogo' }]);
    const none = bodyOf({ ...certificate(), representative: null }).certificato;
    expect(none.representative).toBeNull();
  });

  it('il certificato di prima (D436): la procedura e i suoi campi vanno al servizio come sono', () => {
    const preReform = {
      ...emptyPreReform(),
      sex: 'F' as const,
      purposes: ['invalidita' as const],
      walking: 'non_mi_esprimo' as const,
      intellectualDisability: { code: '317', description: null },
    };
    const body = bodyOf({ ...certificate(), procedure: 'pre_reform', preReform }).certificato;
    expect(body.procedure).toBe('pre_reform');
    expect(body.preReform).toEqual(preReform);
  });

  it('solo PDF per il servizio dell’INPS', () => {
    expect(isPdf({ nome: 'relazione.pdf', tipo: 'application/octet-stream' })).toBe(true);
    expect(isPdf({ nome: 'scansione', tipo: 'application/pdf' })).toBe(true);
    expect(isPdf({ nome: 'foto.jpg', tipo: 'image/jpeg' })).toBe(false);
  });
});

describe('certificato integrativo (D437)', () => {
  it('manda solo il numero: il collegamento al certificato inviato lo fa il programma', () => {
    const b = bodyOf({
      ...certificate(),
      kind: 'supplementary',
      integrates: { certificateId: 'collegato', inpsNumber: '0001' },
    });
    expect(b.certificato.kind).toBe('supplementary');
    expect(b.certificato.integrates).toEqual({ inpsNumber: '0001' });
  });
});
