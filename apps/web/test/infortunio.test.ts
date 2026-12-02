// @vitest-environment node
import { INAIL_ITALY } from '@mmg/domain/work-injury';
import { describe, expect, it } from 'vitest';
import { bodyOf, formOf, type WorkInjury } from '../src/lib/work-injury';

/**
 * Il modulo del certificato di infortunio (D318): dal certificato del servizio ai campi della
 * pagina, e dai campi al corpo per il servizio. Lavoratore inventato, nato in un comune immaginario
 * (X001): il codice fiscale non può essere di una persona vera.
 */
function certificate(over: Partial<WorkInjury['certificato']> = {}): WorkInjury {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    pazienteId: '00000000-0000-4000-8000-000000000002',
    medicoId: '00000000-0000-4000-8000-000000000003',
    stato: 'draft',
    etichettaStato: 'Bozza',
    identificativo: '7',
    tipo: 'P',
    etichettaTipo: 'Primo',
    dataVisita: '2026-12-02',
    termine: { il: '2026-12-03', stato: 'in_time' },
    giorniPrognosi: null,
    certificato: {
      visitIstat: '001272',
      infectiousDisease: false,
      diagnosis: '',
      prognosis: { kind: 'none' },
      event: {
        date: '',
        place: '',
        location: { nation: INAIL_ITALY, istatCode: null },
        causes: '',
      },
      employer: { task: 'Magazziniere' },
      worker: {
        fiscalCode: 'NVNLRT85L09X001Z',
        lastName: 'Inventato',
        firstName: 'Lavoratore',
        sex: 'M',
        birthDate: '1985-07-09',
        citizenship: '',
        birthPlace: { nation: INAIL_ITALY, istatCode: '999001' },
        email: null,
        phone: { prefix: '39', number: '0000000000' },
        mobile: null,
        residence: {
          street: 'Via delle Prove',
          number: '1',
          postalCode: '10121',
          place: { nation: INAIL_ITALY, istatCode: '001272' },
          asl: 'TO301',
        },
      },
      ...over,
    },
    medico: { fiscalCode: '', lastName: 'Prova', firstName: 'Medica' },
    primoId: null,
    fileId: null,
    protocollo: null,
    inviatoIl: null,
    scarto: null,
    modificabile: true,
    riapribile: false,
    scartabile: true,
    protocolloDaSegnare: false,
    continuabile: false,
    inviabile: true,
    invioInterrotto: false,
    invio: {
      canale: null,
      idInail: null,
      sede: null,
      partitoIl: null,
      tipoErrore: null,
      messaggio: null,
      errori: [],
      avvisi: [],
      giaRicevuto: false,
    },
  };
}

describe('modulo del certificato di infortunio (D318)', () => {
  it('dal certificato ai campi: testi vuoti al posto dei null, domicili non scelti', () => {
    const f = formOf(certificate());
    expect(f.c.deathDate).toBe('');
    expect(f.c.event.time).toBe('');
    expect(f.c.worker.mobile).toEqual({ prefix: '39', number: '' });
    expect(f.c.worker.domicile.place).toEqual({
      nation: INAIL_ITALY,
      istatCode: '',
      foreignTown: '',
    });
    expect(f.conDomicilio).toBe(false);
    expect(f.conDomicilioCure).toBe(false);
  });

  it('una registrazione vuota non ferma la pagina', () => {
    const empty = certificate();
    empty.certificato = {} as WorkInjury['certificato'];
    const f = formOf(empty);
    expect(f.c.event.place).toBe('');
    expect(f.c.worker.sex).toBe('M');
    expect(f.c.prognosis).toEqual({ kind: 'none' });
  });

  it('dai campi al corpo: i testi vuoti come null, le parti non scelte non si mandano', () => {
    const f = formOf(certificate());
    f.c.diagnosis = '  Distorsione della caviglia  ';
    f.c.prognosis = { kind: 'normal', start: '2026-12-02', end: '' };
    f.c.judicialAutopsy = true; // senza la data del decesso non va
    f.c.worker.citizenship = 'w001';
    const b = bodyOf(f).certificato;
    expect(b.diagnosis).toBe('Distorsione della caviglia');
    expect(b.prognosis).toEqual({ kind: 'normal', start: '2026-12-02', end: null });
    expect(b.judicialAutopsy).toBeNull();
    expect(b.deathDate).toBeNull();
    expect(b.worker.citizenship).toBe(INAIL_ITALY);
    expect(b.worker.mobile).toBeNull();
    expect(b.worker.phone).toEqual({ prefix: '39', number: '0000000000' });
    expect(b.worker.domicile).toBeNull();
    expect(b.worker.careDomicile).toBeNull();
    expect(b.employer).toEqual({
      name: null,
      street: null,
      number: null,
      postalCode: null,
      istatCode: null,
      asl: null,
      task: 'Magazziniere',
    });
  });

  it('un luogo all’estero perde codice ISTAT, CAP e ASL; uno in Italia il comune estero', () => {
    const f = formOf(certificate());
    f.conDomicilio = true;
    f.c.worker.residence = {
      street: 'Rue Imaginaire',
      number: '3',
      postalCode: '10121',
      asl: 'TO301',
      place: { nation: 'z110', istatCode: '001272', foreignTown: 'Città immaginaria' },
    };
    f.c.worker.domicile = {
      street: 'Via del Domicilio',
      number: '4',
      postalCode: '10121',
      asl: 'TO301',
      place: { nation: INAIL_ITALY, istatCode: '001272', foreignTown: 'Altrove' },
    };
    const w = bodyOf(f).certificato.worker;
    expect(w.residence).toEqual({
      street: 'Rue Imaginaire',
      number: '3',
      postalCode: null,
      asl: null,
      place: { nation: 'Z110', istatCode: null, foreignTown: 'Città immaginaria' },
    });
    expect(w.domicile).toEqual({
      street: 'Via del Domicilio',
      number: '4',
      postalCode: '10121',
      asl: 'TO301',
      place: { nation: INAIL_ITALY, istatCode: '001272', foreignTown: null },
    });
  });
});
