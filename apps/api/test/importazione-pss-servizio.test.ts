import { buildFiscalCode } from '@mmg/domain';
import { buildPssCda } from '@mmg/integrations';
import { and, eq, inArray } from 'drizzle-orm';
import { strToU8 } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleInput } from '../../../packages/integrations/test/helpers/pss-esempio';
import {
  allergyDetail,
  anamnesisCount,
  anamnesisDetail,
  clinicalEntry,
  deviceDetail,
  encounterDetail,
  exemption,
  labResultDetail,
  patient,
  procedureDetail,
  therapy,
} from '../src/db/schema';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Il Profilo Sanitario Sintetico in CDA2 caricato nell'importazione (D322): la mappatura proposta,
 * con il tipo di terapia e le confezioni scelti dal medico, scrive le voci con gli stessi controlli
 * dell'inserimento a mano; una seconda importazione dello stesso Profilo non aggiunge niente. Il
 * Profilo è quello che scrive il programma, con il paziente inventato delle sue prove (regola 1).
 */

const CF = buildFiscalCode({
  surname: 'Di Prova',
  name: 'Paziente',
  birthDate: '1970-01-01',
  sex: 'F',
  placeCode: 'X001',
});

interface Part {
  destinazione: string;
  campi: Record<string, unknown>;
}

describe('importazione di un Profilo Sanitario Sintetico in CDA2', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  const document = buildPssCda(
    sampleInput({ patient: { ...sampleInput().patient, fiscalCode: CF } }),
  );

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  async function importPss() {
    const up = await s.app.inject({
      method: 'POST',
      url: '/api/importazioni',
      headers: { cookie: doctor },
      payload: {
        nome: 'profilo.xml',
        contenuto: Buffer.from(strToU8(document)).toString('base64'),
      },
    });
    expect(up.statusCode, up.body).toBe(201);
    const a = up.json<{
      id: string;
      formato: string;
      mappaturaProposta: { parti: Part[]; programma?: string };
      note: string[];
    }>();
    expect(a.formato).toBe('cda-pss');
    // Tipo di terapia e confezioni non sono nel Profilo: li sceglie il medico (D322).
    const mappatura = structuredClone(a.mappaturaProposta);
    for (const p of mappatura.parti)
      if (p.destinazione === 'terapie')
        Object.assign(p.campi, { tipo: { costante: 'cronica' }, confezioni: { costante: '1' } });
    const prova = await s.app.inject({
      method: 'POST',
      url: `/api/importazioni/${a.id}/prova`,
      headers: { cookie: doctor },
      payload: { mappatura },
    });
    expect(prova.statusCode, prova.body).toBe(200);
    const run = await s.app.inject({
      method: 'POST',
      url: `/api/importazioni/${a.id}/importa`,
      headers: { cookie: doctor },
      payload: { mappatura },
    });
    expect(run.statusCode, run.body).toBe(200);
    return run.json<{
      conteggi: Record<string, number>;
      rapporto: { riga: number; esito: string; motivi: string[]; destinazione: string }[];
    }>();
  }

  it('le voci del Profilo entrano nella cartella del paziente, con i controlli della scheda', async () => {
    const result = await importPss();
    expect(result.conteggi).toMatchObject({ pazientiNuovi: 1, scartate: 1 });
    // L'esenzione senza la data d'inizio: il programma non la ricostruisce.
    expect(
      result.rapporto.filter((r) => r.esito === 'scartata').map((r) => [r.destinazione, r.motivi]),
    ).toEqual([['esenzioni', ['«Valida dal»: manca']]]);
    const [p] = await t.db.select().from(patient).where(eq(patient.fiscalCode, CF));
    expect(p).toMatchObject({
      lastName: 'Di Prova',
      firstName: 'Paziente',
      birthDate: '1970-01-01',
    });
    const entries = await t.db
      .select()
      .from(clinicalEntry)
      .where(eq(clinicalEntry.patientId, p!.id));
    const ids = entries.map((e) => e.id);
    expect(entries.map((e) => e.kind).sort()).toEqual(
      [
        'allergy',
        'allergy',
        'allergy',
        'anamnesis',
        'anamnesis',
        'anamnesis',
        'device',
        'device',
        'encounter',
        'encounter',
        'functional_status',
        'lab_result',
        'lab_result',
        'lab_result',
        'measurement',
        'measurement',
        'problem',
        'problem',
        'procedure',
        'procedure',
        'risk_factor',
        'vaccination',
        'vaccination',
        'vaccination',
      ].sort(),
    );
    expect(
      (await t.db.select().from(allergyDetail).where(inArray(allergyDetail.entryId, ids))).map(
        (a) => a.substance,
      ),
    ).toContain('Amoxicillina');
    // I numeri della storia ostetrica con la loro nota, e quelli senza nota in una voce loro.
    const notes = await t.db
      .select()
      .from(anamnesisDetail)
      .where(
        and(inArray(anamnesisDetail.entryId, ids), eq(anamnesisDetail.section, 'pregnancies')),
      );
    const counts = await t.db
      .select()
      .from(anamnesisCount)
      .where(
        inArray(
          anamnesisCount.entryId,
          notes.map((n) => n.entryId),
        ),
      );
    const byText = (text: string) =>
      counts
        .filter((c) => c.entryId === notes.find((n) => n.text === text)!.entryId)
        .map((c) => [c.code, c.value])
        .sort();
    expect(byText('Due gravidanze, due parti a termine')).toEqual([
      ['11639-2', 2],
      ['11996-6', 2],
    ]);
    expect(byText('Aborti spontanei: 0')).toEqual([['11614-5', 0]]);
    expect(
      (await t.db.select().from(labResultDetail).where(inArray(labResultDetail.entryId, ids)))
        .map((l) => [l.analyte, l.loincCode])
        .sort(),
    ).toEqual(
      [
        ['Emoglobina glicata', '4548-4'],
        ['Esame di prova senza unità né riferimento', null],
        ['Glicemia', '2345-7'],
      ].sort(),
    );
    expect(
      (await t.db.select().from(deviceDetail).where(inArray(deviceDetail.entryId, ids)))
        .map((d) => d.cndCode)
        .sort(),
    ).toEqual(['J0101', 'J010103']);
    expect(
      (await t.db.select().from(procedureDetail).where(inArray(procedureDetail.entryId, ids)))
        .map((d) => [d.code, d.state, d.endedOn])
        .sort(),
    ).toEqual([
      ['37.80', 'completed', '2019-05-12'],
      ['88.72', 'active', null],
    ]);
    expect(
      (await t.db.select().from(encounterDetail).where(inArray(encounterDetail.entryId, ids)))
        .map((d) => [d.typeCode, d.endedOn])
        .sort(),
    ).toEqual([
      ['CARD', null],
      ['IMP', '2019-05-14'],
    ]);
    expect(await t.db.select().from(exemption).where(eq(exemption.patientId, p!.id))).toEqual([
      expect.objectContaining({ code: '031', validFrom: '2020-01-10' }),
    ]);
    const therapies = await t.db.select().from(therapy).where(eq(therapy.patientId, p!.id));
    expect(therapies.map((x) => [x.drugName, x.kind, x.frequency]).sort()).toEqual(
      [
        ['Farmaco di prova 20 mg', 'chronic', '1 compressa al mattino'],
        ['Insulina di prova', 'chronic', null],
      ].sort(),
    );
  });

  it('lo stesso Profilo una seconda volta: nulla di nuovo', async () => {
    const before = (await t.db.select().from(clinicalEntry)).length;
    const result = await importPss();
    expect(result.conteggi).toMatchObject({ scritte: 0, pazientiNuovi: 0 });
    expect((await t.db.select().from(clinicalEntry)).length).toBe(before);
  });
});
