// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  bodyOf,
  detectedAtProblem,
  diseaseFromList,
  diseaseTitle,
  formOf,
  problemsOf,
  type InfectiousDisease,
  type ListedInfectiousDisease,
} from '../src/lib/infectious-disease';

/**
 * Il modulo della segnalazione di malattia infettiva (D426): dalla segnalazione del servizio ai
 * campi della pagina, con il rilevamento nell'ora di Roma, dai campi al corpo per il servizio, e
 * dalla riga dell'elenco dell'allegato A alla malattia. Paziente inventato.
 */
function report(over: Partial<InfectiousDisease['segnalazione']> = {}): InfectiousDisease {
  return {
    id: '00000000-0000-4000-8000-000000000021',
    pazienteId: '00000000-0000-4000-8000-000000000022',
    medicoId: '00000000-0000-4000-8000-000000000023',
    stato: 'draft',
    etichettaStato: 'Bozza',
    rilevatoIl: '2026-12-09T07:30:00.000Z',
    termine: { ore: null, entro: null, stato: 'unknown' },
    segnalazione: {
      disease: null,
      caseClass: null,
      outbreak: null,
      patient: {
        lastName: 'Inventata',
        firstName: 'Paziente',
        sex: 'F',
        birthDate: '1980-01-01',
        birthPlace: 'Comune immaginario',
        fiscalCode: 'NVNPZN80A41X001A',
        otherId: null,
        citizenship: null,
        occupation: 'Insegnante',
        residence: 'Via delle Prove 3, 10100 Comune di prova (TO)',
        residenceAsl: 'ASL di prova',
        domicile: null,
        domicileAsl: null,
        phone: '+39 000 0000001',
      },
      symptomsOnset: null,
      symptomsPlace: null,
      diagnosisDate: null,
      hospital: {
        admitted: null,
        facility: null,
        ward: null,
        reason: null,
        admittedOn: null,
        dischargedOn: null,
      },
      clinicalInfo: null,
      epidemiologicalInfo: null,
      laboratory: { kind: null, sampleDate: null, detail: null },
      notes: null,
      notice: {
        given: null,
        on: null,
        to: null,
        reasonNot: null,
        controller: 'Studio medico di prova',
        dpo: null,
        dpoEmail: null,
        contacts: 'studio@pec.example.invalid',
      },
      ...over,
    },
    medico: {
      lastName: 'Inventato',
      firstName: 'Medico',
      role: 'Medico di medicina generale',
      phone: null,
      fax: null,
      email: null,
    },
    destinatarioProposto: 'Servizio di prova – ASL di prova',
    invio: null,
    scarto: null,
    modificabile: true,
    scartabile: true,
    inviabile: true,
  };
}

const LYME: ListedInfectiousDisease = {
  codice: '088.81',
  malattia: 'BORRELIOSI',
  testoStampato: '088.81 – BORRELIOSI',
  codicePremal: '08881',
  malattiaPremal: 'MALATTIA DI LYME (BORRELIOSI)',
  allerta: false,
  notaTrascrizione: null,
  notaDecreto: null,
};

describe('modulo della segnalazione di malattia infettiva (D426)', () => {
  it('il rilevamento nel campo data e ora con l’ora di Roma, e ritorno', () => {
    const f = formOf(report());
    expect(f.rilevatoIl).toBe('2026-12-09T08:30');
    expect(bodyOf(f).rilevatoIl).toBe('2026-12-09T07:30:00.000Z');
    expect(detectedAtProblem(f)).toBeNull();
    expect(detectedAtProblem({ rilevatoIl: '' })).toBe('Manca quando è stato rilevato il caso');
    expect(detectedAtProblem({ rilevatoIl: '2026-02-30T10:00' })).toBe(
      'Rilevato il: data e ora non valide',
    );
    expect(bodyOf({ ...f, rilevatoIl: '2026-02-30T10:00' })).not.toHaveProperty('rilevatoIl');
  });

  it('la malattia dell’elenco con nome, codici e allerta del decreto', () => {
    expect(diseaseFromList(LYME)).toEqual({
      listed: true,
      premalCode: '08881',
      icd9: '088.81',
      name: 'BORRELIOSI',
      alert: false,
    });
    const f = formOf(report({ disease: diseaseFromList(LYME) }));
    expect(bodyOf(f).segnalazione.disease).toEqual(diseaseFromList(LYME));
    expect(diseaseTitle(f.segnalazione)).toBe('BORRELIOSI');
    expect(diseaseTitle(report().segnalazione)).toBe('Malattia da scegliere');
  });

  it('fuori elenco: senza codici; vuota e senza allerta non è una malattia', () => {
    const out = (name: string, alert: boolean | null) =>
      bodyOf(
        formOf(report({ disease: { listed: false, premalCode: 'X', icd9: 'Y', name, alert } })),
      ).segnalazione.disease;
    expect(out('  Malattia inusuale ', true)).toEqual({
      listed: false,
      premalCode: null,
      icd9: null,
      name: 'Malattia inusuale',
      alert: true,
    });
    expect(out('   ', null)).toBeNull();
    expect(out('', false)).toMatchObject({ name: '', alert: false });
  });

  it('i testi vuoti come null; ricovero e informativa solo per la scelta fatta', () => {
    const f = formOf(
      report({
        hospital: {
          admitted: false,
          facility: 'Ospedale di prova',
          ward: '',
          reason: null,
          admittedOn: '2026-12-01',
          dischargedOn: null,
        },
        notice: {
          given: false,
          on: '2026-12-09',
          to: 'alla paziente',
          reasonNot: ' Paziente non raggiungibile ',
          controller: '  ',
          dpo: null,
          dpoEmail: null,
          contacts: null,
        },
        notes: '  ',
      }),
    );
    const b = bodyOf(f).segnalazione;
    expect(b.hospital).toEqual({
      admitted: false,
      facility: null,
      ward: null,
      reason: null,
      admittedOn: null,
      dischargedOn: null,
    });
    expect(b.notice).toMatchObject({
      given: false,
      on: null,
      to: null,
      reasonNot: 'Paziente non raggiungibile',
      controller: null,
    });
    expect(b.notes).toBeNull();
    const given = bodyOf(
      formOf(
        report({
          hospital: { ...f.segnalazione.hospital, admitted: true },
          notice: { ...f.segnalazione.notice, given: true },
        }),
      ),
    ).segnalazione;
    expect(given.hospital).toMatchObject({
      facility: 'Ospedale di prova',
      admittedOn: '2026-12-01',
    });
    expect(given.notice).toMatchObject({ on: '2026-12-09', to: 'alla paziente', reasonNot: null });
  });

  it('i problemi del rifiuto dell’invio, per elencarli', () => {
    const problemi = [{ field: 'informativa', message: 'Manca l’informativa al paziente' }];
    expect(problemsOf({ problemi })).toEqual(problemi);
    expect(problemsOf(undefined)).toEqual([]);
    expect(problemsOf({ altro: 1 })).toEqual([]);
  });
});
