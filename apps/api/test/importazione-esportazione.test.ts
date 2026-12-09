import { FSE_DICTIONARIES, fseDictionaryEntry } from '@mmg/integrations';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  advanceDirectiveDetail,
  allergyDetail,
  anamnesisCount,
  anamnesisDetail,
  clinicalEntry,
  deviceDetail,
  diaryDetail,
  encounterDetail,
  exemption,
  historicalPrescription,
  informedConsentDetail,
  labResultDetail,
  measurementDetail,
  patient,
  prescription,
  prescriptionLine,
  problemDetail,
  procedureDetail,
  screeningDetail,
  therapy,
  vaccinationDetail,
  workDetail,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Trasferimento di un archivio tra due studi che usano il programma (tappa 15): l'esportazione
 * completa del primo (docs/esportazione.md) si importa nel secondo, con la mappatura proposta,
 * senza doppioni a una seconda importazione. Due studi inventati nello stesso database di prova.
 */
describe('importazione della nostra esportazione in un altro studio', () => {
  let t: TestDatabase;
  let source: Scenario;
  let target: Scenario;
  let exported: string;
  let doctor: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    source = await createScenario(t.db);
    const rich = source.richPatient;
    const author = source.users.titolare.id;
    // Altre voci del paziente ricco: parametro, vaccinazione, esame, ricetta inviata e passata.
    await withActor(t.db, author, async (tx) => {
      const entry = async (kind: typeof clinicalEntry.$inferInsert.kind) =>
        (
          await tx
            .insert(clinicalEntry)
            .values({ patientId: rich, kind, occurredOn: '2026-10-01', authorUserId: author })
            .returning({ id: clinicalEntry.id })
        )[0]!.id;
      // Una nota annullata nello studio d'origine: resta nell'esportazione, non si importa.
      const [annulled] = await tx
        .insert(clinicalEntry)
        .values({
          patientId: rich,
          kind: 'diary',
          occurredOn: '2026-10-02',
          authorUserId: author,
          status: 'annulled',
          annulledAt: new Date(),
          annulledBy: author,
          annulReason: 'Scritta nella cartella sbagliata (prova)',
        })
        .returning({ id: clinicalEntry.id });
      await tx
        .insert(diaryDetail)
        .values({ entryId: annulled!.id, contactType: 'office', text: 'Nota annullata inventata' });
      // Un problema in ICD-10-IM con il codice ICD-9-CM scelto per le uscite (D311).
      await tx.insert(problemDetail).values({
        entryId: await entry('problem'),
        icdCode: 'I10',
        icdSystem: 'ICD-10-IM',
        icd9OutputCode: '401.9',
        description: 'Problema di prova in ICD-10-IM',
      });
      // Un problema ricorrente e uno non attivo (D313): tornano con il loro stato.
      await tx.insert(problemDetail).values({
        entryId: await entry('problem'),
        description: 'Problema ricorrente di prova',
        state: 'recurrent',
      });
      await tx.insert(problemDetail).values({
        entryId: await entry('problem'),
        description: 'Problema non attivo di prova',
        state: 'inactive',
      });
      // Screening e lavoro (D420): tornano con tutti i loro campi.
      await tx.insert(screeningDetail).values({
        entryId: await entry('screening'),
        program: 'colorectal',
        test: 'follow_up',
        testName: 'Colonscopia di prova',
        result: 'negative',
      });
      await tx.insert(workDetail).values({
        entryId: await entry('work'),
        employer: 'Datore di prova S.r.l.',
        startedOn: '2001-02-01',
        endedOn: '2019-06-30',
        insuredKind: 'other',
        insuredOther: 'Socio lavoratore di prova',
        street: 'Via di Prova',
        streetNumber: '3/B',
        postalCode: '00000',
        istatCode: '000000',
        sector: 'industry',
        subsector: 'Sotto-settore di prova',
        task: 'Mansione di prova',
        exposures: 'Esposizione di prova',
      });
      // DAT e consenso informato (D421): tornano con tutti i loro campi; il legame del consenso
      // con la procedura no, e lo dice una nota (il consenso è più sotto, dopo l'intervento).
      await tx.insert(advanceDirectiveDetail).values({
        entryId: await entry('advance_directive'),
        act: 'expressed',
        form: 'health_facility',
        whereKept: 'Copia nella struttura di prova',
        fiduciaryLastName: 'Fida',
        fiduciaryFirstName: 'Anna',
        fiduciaryPhone: '000 0000102',
        fiduciaryEmail: 'anna.fida@example.org',
        fiduciaryAccepted: true,
      });
      await tx.insert(measurementDetail).values({
        entryId: await entry('measurement'),
        measure: 'Peso',
        value: '70.5',
        unit: 'kg',
      });
      // Un peso in grammi (D312): torna con la sua unità.
      await tx.insert(measurementDetail).values({
        entryId: await entry('measurement'),
        measure: 'Peso',
        value: '3450',
        unit: 'g',
      });
      await tx.insert(vaccinationDetail).values({
        entryId: await entry('vaccination'),
        vaccine: 'Vaccino inventato',
        lot: 'L-1',
        doseNumber: 2,
      });
      await tx.insert(labResultDetail).values({
        entryId: await entry('lab_result'),
        analyte: 'Analita inventato',
        value: '5,4',
        unit: 'mmol/L',
      });
      // I dati in codice (D310) e le voci del caso 476 (D309) tornano dall'esportazione (D322):
      // l'esame con il LOINC, i numeri della storia ostetrica, protesi, intervento e ricovero.
      await tx.insert(labResultDetail).values({
        entryId: await entry('lab_result'),
        analyte: 'Glicemia di prova',
        value: '98',
        unit: 'mg/dL',
        loincCode: '2345-7',
      });
      const pregnancy = await entry('anamnesis');
      await tx
        .insert(anamnesisDetail)
        .values({ entryId: pregnancy, section: 'pregnancies', text: 'Due gravidanze di prova' });
      await tx.insert(anamnesisCount).values([
        { entryId: pregnancy, code: '11996-6', value: 2 },
        { entryId: pregnancy, code: '11639-2', value: 2 },
      ]);
      await tx.insert(deviceDetail).values({
        entryId: await entry('device'),
        cndCode: 'J010103',
        cndDescription: fseDictionaryEntry(FSE_DICTIONARIES.devices, 'J010103')!.description,
        description: 'Pacemaker di prova',
        suppliedOn: '2019-05-10',
      });
      const stay = await entry('encounter');
      await tx.insert(encounterDetail).values({
        entryId: stay,
        typeCode: 'IMP',
        typeDescription: fseDictionaryEntry(FSE_DICTIONARIES.encounterTypes, 'IMP')!.description,
        facility: 'Ospedale di prova',
        endedOn: '2026-10-05',
        reason: 'Ricovero di prova',
      });
      // L'intervento durante il ricovero: il legame resta nell'esportazione.
      const implant = await entry('procedure');
      await tx.insert(procedureDetail).values({
        entryId: implant,
        code: '37.80',
        description: 'Impianto di pacemaker di prova',
        state: 'completed',
        endedOn: '2026-10-03',
        reasonCode: '426.0',
        reasonDescription: 'Diagnosi di prova',
        encounterEntryId: stay,
        facility: 'Ospedale di prova',
      });
      await tx.insert(informedConsentDetail).values({
        entryId: await entry('informed_consent'),
        treatment: 'Trattamento di prova',
        outcome: 'revoked',
        mode: 'device',
        expressedBy: 'Anna Fida (figlia)',
        informationWaived: true,
        procedureEntryId: implant,
      });
      const [p] = await tx
        .insert(prescription)
        .values({
          patientId: rich,
          archiveId: source.archives.titolare,
          kind: 'pharma_ssn',
          status: 'sent',
          nre: '000000000000000',
          preparedBy: author,
          signedBy: author,
          sentAt: new Date('2026-09-15T09:00:00Z'),
        })
        .returning({ id: prescription.id });
      await tx.insert(prescriptionLine).values({
        prescriptionId: p!.id,
        position: 1,
        drugName: 'Farmaco di prova 5 mg',
        activeIngredient: 'principio di prova',
        quantity: 2,
      });
      await tx.insert(historicalPrescription).values({
        patientId: rich,
        archiveId: source.archives.titolare,
        kind: 'prestazione',
        prescribedOn: '2025-05-05',
        serviceCode: '90.27.1',
        serviceDescription: 'Prestazione inventata',
        recordedBy: author,
      });
    });
    const cookie = await login(source, 'titolare');
    const res = await source.app.inject({
      method: 'GET',
      url: '/api/esportazione',
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    exported = res.body;
    target = await createScenario(t.db);
    doctor = await login(target, 'titolare');
  });
  afterAll(async () => {
    await source?.app.close();
    await target?.app.close();
    await t?.drop();
  });

  async function importAll(body: string) {
    const up = await target.app.inject({
      method: 'POST',
      url: '/api/importazioni',
      headers: { cookie: doctor },
      payload: { nome: 'esportazione.json', contenuto: Buffer.from(body).toString('base64') },
    });
    expect(up.statusCode, up.body).toBe(201);
    const a = up.json<{
      id: string;
      formato: string;
      mappaturaProposta: unknown;
      note: string[];
    }>();
    expect(a.formato).toBe('mmg-esportazione');
    expect(a.mappaturaProposta).not.toBeNull();
    const mappatura = a.mappaturaProposta;
    for (const step of ['prova', 'importa']) {
      const res = await target.app.inject({
        method: 'POST',
        url: `/api/importazioni/${a.id}/${step}`,
        headers: { cookie: doctor },
        payload: { mappatura },
      });
      expect(res.statusCode, res.body).toBe(200);
      if (step === 'importa')
        return { analysis: a, result: res.json<{ conteggi: Record<string, number> }>() };
    }
    throw new Error('non raggiunto');
  }

  it('pazienti, voci cliniche, esenzioni, terapie e ricette arrivano nell’archivio del nuovo titolare', async () => {
    const { analysis, result } = await importAll(exported);
    expect(result.conteggi).toMatchObject({ scartate: 0, pazientiNuovi: 5 });
    expect(analysis.note).toContain(
      '1 consensi informati legati a un intervento o a una procedura: il legame non si importa da qui (resta nell’esportazione)',
    );
    expect(analysis.note).toContain(
      '1 interventi legati a una visita o a un ricovero: il legame non si importa da qui (resta nell’esportazione)',
    );
    const sourcePatients = await t.db
      .select()
      .from(patient)
      .where(eq(patient.archiveId, source.archives.titolare));
    const imported = await t.db
      .select()
      .from(patient)
      .where(eq(patient.archiveId, target.archives.titolare));
    // Nell'archivio d'arrivo ci sono i suoi pazienti e, in più, tutti quelli dell'esportazione.
    const sourceCodes = sourcePatients.map((p) => p.fiscalCode).sort();
    expect(
      imported
        .map((p) => p.fiscalCode)
        .filter((c) => sourceCodes.includes(c))
        .sort(),
    ).toEqual(sourceCodes);
    expect(imported).toHaveLength(target.patients.titolare.length + sourceCodes.length);
    const [richSource] = await t.db
      .select()
      .from(patient)
      .where(eq(patient.id, source.richPatient));
    const rich = imported.find((p) => p.fiscalCode === richSource!.fiscalCode)!;
    expect(rich).toMatchObject({
      firstName: richSource!.firstName,
      lastName: richSource!.lastName,
      birthDate: richSource!.birthDate,
      studioId: target.studioId,
    });
    const entries = await t.db
      .select()
      .from(clinicalEntry)
      .where(eq(clinicalEntry.patientId, rich.id));
    expect(entries.map((e) => e.kind).sort()).toEqual(
      [
        'allergy',
        'anamnesis',
        'device',
        'diary',
        'diary',
        'encounter',
        'lab_result',
        'lab_result',
        'measurement',
        'measurement',
        'problem',
        'problem',
        'problem',
        'problem',
        'procedure',
        'screening',
        'vaccination',
        'work',
        'advance_directive',
        'informed_consent',
      ].sort(),
    );
    for (const e of entries) expect(e.authorUserId).toBe(target.users.titolare.id);
    const ids = entries.map((e) => e.id);
    // Screening e lavoro (D420), campo per campo.
    expect(
      await t.db.select().from(screeningDetail).where(inArray(screeningDetail.entryId, ids)),
    ).toMatchObject([
      {
        program: 'colorectal',
        test: 'follow_up',
        testName: 'Colonscopia di prova',
        result: 'negative',
      },
    ]);
    expect(
      await t.db.select().from(workDetail).where(inArray(workDetail.entryId, ids)),
    ).toMatchObject([
      {
        employer: 'Datore di prova S.r.l.',
        startedOn: '2001-02-01',
        endedOn: '2019-06-30',
        insuredKind: 'other',
        insuredOther: 'Socio lavoratore di prova',
        street: 'Via di Prova',
        streetNumber: '3/B',
        postalCode: '00000',
        istatCode: '000000',
        sector: 'industry',
        subsector: 'Sotto-settore di prova',
        task: 'Mansione di prova',
        exposures: 'Esposizione di prova',
      },
    ]);
    // DAT e consenso informato (D421), campo per campo; il consenso senza il legame.
    expect(
      await t.db
        .select()
        .from(advanceDirectiveDetail)
        .where(inArray(advanceDirectiveDetail.entryId, ids)),
    ).toMatchObject([
      {
        act: 'expressed',
        form: 'health_facility',
        whereKept: 'Copia nella struttura di prova',
        fiduciaryLastName: 'Fida',
        fiduciaryFirstName: 'Anna',
        fiduciaryPhone: '000 0000102',
        fiduciaryEmail: 'anna.fida@example.org',
        fiduciaryAccepted: true,
      },
    ]);
    expect(
      await t.db
        .select()
        .from(informedConsentDetail)
        .where(inArray(informedConsentDetail.entryId, ids)),
    ).toMatchObject([
      {
        treatment: 'Trattamento di prova',
        outcome: 'revoked',
        mode: 'device',
        expressedBy: 'Anna Fida (figlia)',
        informationWaived: true,
        procedureEntryId: null,
      },
    ]);
    const diary = await t.db.select().from(diaryDetail).where(inArray(diaryDetail.entryId, ids));
    expect(diary.map((d) => d.text).sort()).toEqual(
      ['Nota riservata di prova.', 'Visita di controllo, paziente inventato.'].sort(),
    );
    // La nota riservata resta riservata.
    const reserved = entries.find(
      (e) => e.id === diary.find((d) => d.text.startsWith('Nota'))!.entryId,
    );
    expect(reserved!.reserved).toBe(true);
    const problems = await t.db
      .select()
      .from(problemDetail)
      .where(inArray(problemDetail.entryId, ids));
    expect(problems.find((x) => x.icdCode === '000.0')).toMatchObject({
      description: 'Problema di prova',
      icdSystem: 'ICD-9-CM',
      icd9OutputCode: null,
    });
    // ICD-10-IM torna com'era, con il codice ICD-9-CM scelto (D311).
    expect(problems.find((x) => x.icdCode === 'I10')).toMatchObject({
      description: 'Problema di prova in ICD-10-IM',
      icdSystem: 'ICD-10-IM',
      icd9OutputCode: '401.9',
    });
    // Gli stati del problema tornano com'erano (D313).
    expect(
      problems
        .filter((x) => x.description.endsWith('di prova') && x.state !== 'active')
        .map((x) => [x.description, x.state])
        .sort(),
    ).toEqual([
      ['Problema non attivo di prova', 'inactive'],
      ['Problema ricorrente di prova', 'recurrent'],
    ]);
    expect(
      (await t.db.select().from(allergyDetail).where(inArray(allergyDetail.entryId, ids)))[0],
    ).toMatchObject({ substance: 'Sostanza di prova', drugRelated: true });
    const weights = await t.db
      .select()
      .from(measurementDetail)
      .where(inArray(measurementDetail.entryId, ids));
    expect(weights.map((w) => [w.measure, w.value, w.unit]).sort()).toEqual(
      [
        ['Peso', '3450', 'g'],
        ['Peso', '70.5', 'kg'],
      ].sort(),
    );
    expect(
      (
        await t.db.select().from(vaccinationDetail).where(inArray(vaccinationDetail.entryId, ids))
      )[0],
    ).toMatchObject({ vaccine: 'Vaccino inventato', lot: 'L-1', doseNumber: 2 });
    const labs = await t.db
      .select()
      .from(labResultDetail)
      .where(inArray(labResultDetail.entryId, ids));
    expect(labs.find((l) => l.analyte === 'Analita inventato')).toMatchObject({
      value: '5,4',
      unit: 'mmol/L',
      loincCode: null,
    });
    // Il codice LOINC torna, con la descrizione del dizionario (D310, D322).
    expect(labs.find((l) => l.analyte === 'Glicemia di prova')).toMatchObject({
      value: '98',
      loincCode: '2345-7',
      loincDescription: expect.any(String),
    });
    // I numeri della storia ostetrica tornano con l'anamnesi (D322).
    const [pregnancyNote] = await t.db
      .select()
      .from(anamnesisDetail)
      .where(
        and(inArray(anamnesisDetail.entryId, ids), eq(anamnesisDetail.section, 'pregnancies')),
      );
    expect(pregnancyNote!.text).toBe('Due gravidanze di prova');
    expect(
      (
        await t.db
          .select()
          .from(anamnesisCount)
          .where(eq(anamnesisCount.entryId, pregnancyNote!.entryId))
      )
        .map((c) => [c.code, c.value])
        .sort(),
    ).toEqual([
      ['11639-2', 2],
      ['11996-6', 2],
    ]);
    // Protesi, ricovero e intervento (D309, D322); il legame dell'intervento con il ricovero no.
    expect(
      (await t.db.select().from(deviceDetail).where(inArray(deviceDetail.entryId, ids)))[0],
    ).toMatchObject({
      cndCode: 'J010103',
      cndDescription: fseDictionaryEntry(FSE_DICTIONARIES.devices, 'J010103')!.description,
      description: 'Pacemaker di prova',
      suppliedOn: '2019-05-10',
    });
    expect(
      (await t.db.select().from(encounterDetail).where(inArray(encounterDetail.entryId, ids)))[0],
    ).toMatchObject({
      typeCode: 'IMP',
      facility: 'Ospedale di prova',
      endedOn: '2026-10-05',
      reason: 'Ricovero di prova',
    });
    expect(
      (await t.db.select().from(procedureDetail).where(inArray(procedureDetail.entryId, ids)))[0],
    ).toMatchObject({
      code: '37.80',
      description: 'Impianto di pacemaker di prova',
      state: 'completed',
      endedOn: '2026-10-03',
      reasonCode: '426.0',
      reasonDescription: 'Diagnosi di prova',
      encounterEntryId: null,
      facility: 'Ospedale di prova',
    });
    expect(await t.db.select().from(exemption).where(eq(exemption.patientId, rich.id))).toEqual([
      expect.objectContaining({ code: 'P00', validFrom: '2026-01-01' }),
    ]);
    const therapies = await t.db.select().from(therapy).where(eq(therapy.patientId, rich.id));
    expect(therapies.map((x) => [x.drugName, x.reserved]).sort()).toEqual(
      [
        ['Farmaco di prova 5 mg', false],
        ['Farmaco riservato di prova', true],
      ].sort(),
    );
    const past = await t.db
      .select()
      .from(historicalPrescription)
      .where(
        and(
          eq(historicalPrescription.patientId, rich.id),
          eq(historicalPrescription.archiveId, target.archives.titolare),
        ),
      );
    expect(
      past.map((h) => [h.kind, h.drugName ?? h.serviceDescription, h.prescribedOn]).sort(),
    ).toEqual(
      [
        ['farmaco', 'Farmaco di prova 5 mg', '2026-09-15'],
        ['prestazione', 'Prestazione inventata', '2025-05-05'],
      ].sort(),
    );
    expect(past.find((h) => h.kind === 'farmaco')).toMatchObject({
      nre: '000000000000000',
      quantity: 2,
      prescriberName: 'Dott.ssa Elena Marchi',
    });
  });

  it('la stessa esportazione una seconda volta: nulla di nuovo', async () => {
    const before = await t.db.select().from(clinicalEntry);
    const { result } = await importAll(exported);
    expect(result.conteggi).toMatchObject({ scritte: 0, scartate: 0, pazientiNuovi: 0 });
    expect((await t.db.select().from(clinicalEntry)).length).toBe(before.length);
  });

  it('un’esportazione cambiata dopo essere stata creata non entra', async () => {
    const doc = JSON.parse(exported) as { tabelle: { diary_detail: { text: string }[] } };
    doc.tabelle.diary_detail[0]!.text = 'Testo cambiato dopo l’esportazione';
    const res = await target.app.inject({
      method: 'POST',
      url: '/api/importazioni',
      headers: { cookie: doctor },
      payload: {
        nome: 'esportazione.json',
        contenuto: Buffer.from(JSON.stringify(doc)).toString('base64'),
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ errore: string }>().errore).toMatch(/modificata dopo essere stata creata/);
  });
});
