import { describe, expect, it } from 'vitest';
import {
  checkInfectiousDisease,
  infectiousDeadline,
  infectiousDeadlineState,
  infectiousDiseaseTransition,
  instantOfRomeInput,
  romeDateTime,
  romeDay,
  romeInput,
  type InfectiousDiseaseInput,
} from '../src/infectious-disease';

/**
 * Segnalazione di malattia infettiva all'ASL (D426): controlli di forma, termine di 12 o 48 ore
 * dalla rilevazione (DM 7/3/2022, art. 5, c. 1) e ciclo bozza, inviata, scartata. Pazienti
 * inventati.
 */
const NOW = new Date('2026-12-09T10:00:00Z'); // 11:00 a Roma

function report(over: Partial<InfectiousDiseaseInput> = {}): InfectiousDiseaseInput {
  return {
    disease: {
      listed: true,
      premalCode: '055',
      icd9: '055',
      name: 'MORBILLO',
      alert: true,
    },
    caseClass: 'possibile',
    detectedAt: '2026-12-09T07:30:00.000Z',
    outbreak: null,
    patient: {
      lastName: 'Bianchi',
      firstName: 'Lia',
      sex: 'F',
      birthDate: '2019-03-14',
      birthPlace: 'Comune Uno (XX)',
      fiscalCode: 'BNCLIA19C54Z999X',
      otherId: null,
      citizenship: 'italiana',
      occupation: null,
      residence: 'Via Prova 1, Comune Uno',
      residenceAsl: 'ASL di prova',
      domicile: null,
      domicileAsl: null,
      phone: '0110000000',
    },
    symptomsOnset: '2026-12-07',
    symptomsPlace: 'Comune Uno',
    diagnosisDate: null,
    hospital: {
      admitted: false,
      facility: null,
      ward: null,
      reason: null,
      admittedOn: null,
      dischargedOn: null,
    },
    clinicalInfo: 'Febbre ed esantema',
    epidemiologicalInfo: null,
    laboratory: { kind: null, sampleDate: null, detail: null },
    notes: null,
    notice: {
      given: true,
      on: '2026-12-09',
      to: 'alla madre',
      reasonNot: null,
      controller: 'Studio di prova',
      dpo: null,
      dpoEmail: null,
      contacts: null,
    },
    doctor: {
      lastName: 'Verdi',
      firstName: 'Anna',
      role: 'Medico di medicina generale',
      phone: '0119999999',
      fax: null,
      email: null,
    },
    ...over,
  };
}

const fields = (c: InfectiousDiseaseInput) =>
  checkInfectiousDisease(c, { now: NOW }).problems.map((p) => p.field);

describe('segnalazione di malattia infettiva: controlli di forma (D426)', () => {
  it('una segnalazione completa non ha problemi né avvisi', () => {
    expect(checkInfectiousDisease(report(), { now: NOW })).toEqual({ problems: [], warnings: [] });
  });

  it('malattia, classificazione, rilevazione, paziente e informativa sono necessari', () => {
    const c = report({ disease: null, caseClass: null, detectedAt: null });
    c.patient = { ...c.patient, lastName: ' ', sex: null, birthDate: null };
    c.notice = { ...c.notice, given: null };
    expect(fields(c)).toEqual([
      'malattia',
      'classificazione',
      'rilevato',
      'paziente.cognome',
      'paziente.sesso',
      'paziente.nascita',
      'informativa',
    ]);
  });

  it('fuori elenco l’allerta la sceglie il medico: finché non sceglie è un problema', () => {
    const outside = (alert: boolean | null) =>
      report({
        disease: { listed: false, premalCode: null, icd9: null, name: 'Malattia X', alert },
      });
    expect(fields(outside(null))).toEqual(['allerta']);
    expect(fields(outside(false))).toEqual([]);
    expect(fields(outside(true))).toEqual([]);
  });

  it('una malattia dell’elenco senza codice PREMAL o senza allerta va scelta di nuovo', () => {
    expect(
      fields(
        report({
          disease: { listed: true, premalCode: null, icd9: '055', name: 'MORBILLO', alert: true },
        }),
      ),
    ).toEqual(['malattia']);
    expect(
      fields(
        report({
          disease: { listed: true, premalCode: '055', icd9: '055', name: 'MORBILLO', alert: null },
        }),
      ),
    ).toEqual(['malattia']);
  });

  it('date e ore: valide, non dopo adesso; dimissione non prima del ricovero', () => {
    expect(fields(report({ detectedAt: '2026-12-09T10:30:00.000Z' }))).toEqual(['rilevato']);
    // Un minuto di tolleranza sull'orologio.
    expect(fields(report({ detectedAt: '2026-12-09T10:00:30.000Z' }))).toEqual([]);
    expect(fields(report({ detectedAt: 'ieri' }))).toEqual(['rilevato']);
    expect(fields(report({ symptomsOnset: '2026-12-10', diagnosisDate: '2026-02-30' }))).toEqual([
      'sintomi',
      'diagnosi',
    ]);
    const hospital = {
      admitted: true,
      facility: 'Ospedale di prova',
      ward: null,
      reason: null,
      admittedOn: '2026-12-08',
      dischargedOn: '2026-12-07',
    };
    expect(fields(report({ hospital }))).toEqual(['ricovero.al']);
    expect(
      fields(report({ hospital: { ...hospital, admitted: null, dischargedOn: null } })),
    ).toEqual(['ricovero']);
  });

  it('informativa: data se data, motivo se non data', () => {
    const notice = report().notice;
    expect(fields(report({ notice: { ...notice, on: null } }))).toEqual(['informativa.il']);
    expect(fields(report({ notice: { ...notice, given: false, on: null } }))).toEqual([
      'informativa.motivo',
    ]);
    expect(
      fields(
        report({
          notice: { ...notice, given: false, on: null, reasonNot: 'Paziente non cosciente' },
        }),
      ),
    ).toEqual([]);
  });

  it('i dati che servono all’indagine dell’ASL, se mancano, sono avvisi', () => {
    const c = report();
    c.patient = { ...c.patient, fiscalCode: null, residence: null, phone: null };
    c.doctor = { ...c.doctor, phone: null };
    const { problems, warnings } = checkInfectiousDisease(c, { now: NOW });
    expect(problems).toEqual([]);
    expect(warnings.map((w) => w.field)).toEqual([
      'paziente.codice',
      'paziente.residenza',
      'paziente.telefono',
      'medico.telefono',
    ]);
  });

  it('testi troppo lunghi o con caratteri non ammessi', () => {
    expect(fields(report({ notes: 'x'.repeat(2001), clinicalInfo: 'a\u0001b' }))).toEqual([
      'clinica',
      'note',
    ]);
  });
});

describe('termine della segnalazione (art. 5, c. 1)', () => {
  it('12 ore con l’allerta, 48 senza, dalla rilevazione; da stabilire senza l’allerta', () => {
    expect(infectiousDeadline('2026-12-09T07:30:00.000Z', true)).toEqual({
      hours: 12,
      by: '2026-12-09T19:30:00.000Z',
    });
    expect(infectiousDeadline('2026-12-09T07:30:00.000Z', false)).toEqual({
      hours: 48,
      by: '2026-12-11T07:30:00.000Z',
    });
    expect(infectiousDeadline('2026-12-09T07:30:00.000Z', null)).toEqual({ hours: null, by: null });
    expect(infectiousDeadline(null, true)).toEqual({ hours: 12, by: null });
  });

  it('in tempo fino al termine compreso, poi scaduto', () => {
    const d = infectiousDeadline('2026-12-09T07:30:00.000Z', true);
    expect(infectiousDeadlineState(d, new Date('2026-12-09T19:30:00Z'))).toBe('in_time');
    expect(infectiousDeadlineState(d, new Date('2026-12-09T19:31:00Z'))).toBe('late');
    expect(infectiousDeadlineState({ by: null }, NOW)).toBe('unknown');
  });

  it('ora di Roma, anche al cambio dell’ora legale', () => {
    expect(romeDateTime('2026-12-09T07:30:00.000Z')).toBe('09/12/2026, 08:30');
    expect(romeDateTime('2026-07-01T07:30:00.000Z')).toBe('01/07/2026, 09:30');
    // 48 ore attraverso il passaggio all'ora solare (25/10/2026): l'istante è giusto, l'ora di
    // Roma cambia di uno.
    const d = infectiousDeadline('2026-10-24T08:00:00.000Z', false);
    expect(romeDateTime(d.by!)).toBe('26/10/2026, 09:00');
    expect(romeDay(new Date('2026-12-08T23:30:00Z'))).toBe('2026-12-09');
    expect(romeDateTime('non è una data')).toBe('');
  });

  it('i campi data e ora della pagina con l’ora di Roma, qualunque sia il fuso del computer', () => {
    expect(romeInput('2026-12-09T07:30:00.000Z')).toBe('2026-12-09T08:30');
    expect(romeInput('2026-07-01T07:30:00.000Z')).toBe('2026-07-01T09:30');
    expect(romeInput('2026-12-09T23:59:00.000Z')).toBe('2026-12-10T00:59');
    expect(romeInput(null)).toBe('');
    expect(romeInput('non è una data')).toBe('');
    expect(instantOfRomeInput('2026-12-09T08:30')).toBe('2026-12-09T07:30:00.000Z');
    expect(instantOfRomeInput('2026-07-01T09:30')).toBe('2026-07-01T07:30:00.000Z');
    // Il 29/3/2026 le 2 diventano le 3: le 2:30 non ci sono, valgono le 3:30.
    expect(instantOfRomeInput('2026-03-29T02:30')).toBe('2026-03-29T01:30:00.000Z');
    // Il 25/10/2026 le 3 tornano le 2: le 2:30 sono due volte, vale la seconda.
    expect(instantOfRomeInput('2026-10-25T02:30')).toBe('2026-10-25T01:30:00.000Z');
    for (const iso of ['2026-01-15T23:59:00.000Z', '2026-06-30T22:00:00.000Z'])
      expect(instantOfRomeInput(romeInput(iso))).toBe(iso);
    for (const bad of ['2026-02-30T10:00', '2026-12-09T24:00', '2026-12-09', '', null])
      expect(instantOfRomeInput(bad)).toBeNull();
  });
});

describe('ciclo della segnalazione', () => {
  it('bozza, inviata o scartata; inviata e scartata non si cambiano', () => {
    expect(infectiousDiseaseTransition('draft', 'edit')).toEqual({ ok: true, to: 'draft' });
    expect(infectiousDiseaseTransition('draft', 'record_sending')).toEqual({
      ok: true,
      to: 'sent',
    });
    expect(infectiousDiseaseTransition('draft', 'discard')).toEqual({ ok: true, to: 'discarded' });
    for (const from of ['sent', 'discarded'] as const)
      for (const event of ['edit', 'record_sending', 'discard'] as const)
        expect(infectiousDiseaseTransition(from, event).ok).toBe(false);
  });
});
