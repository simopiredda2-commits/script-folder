import { INR_LOINC_CODES } from '@mmg/domain';
import { loincEntry } from '@mmg/integrations';
import { and, eq, ne } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessLog,
  anticoagulationDetail,
  archive,
  clinicalEntry,
  patient,
  therapy,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { studioDate } from '../src/prescriptions/rules-check';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Control {
  terapia: string | null;
  farmaco: string;
  inr: string;
  fonteInr: string;
  esame: string | null;
  intervalloDa: string | null;
  intervalloA: string | null;
  unitaDose: string;
  dosi: { giorno: string; dose: string }[];
  prossimoControllo: string;
}

/**
 * Diario della terapia anticoagulante orale (D422): un controllo per voce, con l'INR e da dove
 * viene, le dosi di ogni giorno e il prossimo controllo scritti dal medico. Il programma non
 * propone la dose: qui si provano i controlli formali, i legami con la terapia e con il referto,
 * la fascia, la scheda per il paziente, la cartella stampata, l'esportazione e la reimportazione.
 * Pazienti, farmaci e valori inventati (regola 1).
 */
describe('Diario della terapia anticoagulante orale (D422)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let day: (offset: number) => string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    // Il titolare lascia leggere il riepilogo alla segreteria (D30): le voci riservate no.
    await t.db
      .update(archive)
      .set({ secretaryCanReadSummary: true })
      .where(eq(archive.id, s.archives.titolare));
    day = (offset: number) => studioDate(new Date(s.clock.now().getTime() + offset * 86_400_000));
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (method: 'GET' | 'POST', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie: doctor }, ...(payload ? { payload } : {}) });
  const base = () => `/api/pazienti/${s.richPatient}`;
  /** Un controllo del giorno `offset` con le dosi di `length` giorni, fino al prossimo. */
  const control = (offset: number, length: number, extra: Record<string, unknown> = {}) => ({
    tipo: 'tao',
    data: day(offset),
    ...('terapia' in extra ? {} : { farmaco: 'Anticoagulante di prova' }),
    inr: '2,4',
    fonteInr: 'studio',
    unitaDose: 'compresse',
    dosi: Array.from({ length }, (_, i) => ({
      giorno: day(offset + i),
      dose: i % 2 ? '1/2' : '1',
    })),
    prossimoControllo: day(offset + length),
    ...extra,
  });
  const write = async (body: object) => {
    const res = await req('POST', `${base()}/voci`, body);
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const refused = async (body: object, message: string) => {
    const res = await req('POST', `${base()}/voci`, body);
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json<{ errore: string }>().errore).toBe(message);
  };
  const controls = async () => {
    const res = await req('GET', `${base()}/voci?tipo=tao`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ voci: { id: string; data: string; dettaglio: Control }[] }>().voci;
  };
  const summary = async (cookie = doctor) => {
    const res = await s.app.inject({ method: 'GET', url: base(), headers: { cookie } });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ riepilogo: { tao: Record<string, unknown> | null } }>().riepilogo.tao;
  };
  const lab = (offset: number, fields: Record<string, string>) =>
    write({ tipo: 'esame_laboratorio', data: day(offset), ...fields });

  it('i codici LOINC dell’INR sono nel dizionario del Ministero, con «INR» nella descrizione', () => {
    for (const code of INR_LOINC_CODES)
      expect(loincEntry(code)?.description, code).toMatch(/\bINR\b/);
  });

  it('un controllo: l’INR, le dosi di ogni giorno e il prossimo controllo, come li scrive il medico', async () => {
    const id = await write(
      control(-30, 7, { intervalloDa: '2', intervalloA: '3,0', note: 'Indicazioni di prova' }),
    );
    const c = (await controls()).find((v) => v.id === id)!;
    expect(c.dettaglio).toEqual({
      terapia: null,
      farmaco: 'Anticoagulante di prova',
      inr: '2.4',
      fonteInr: 'studio',
      esame: null,
      intervalloDa: '2',
      intervalloA: '3',
      unitaDose: 'compresse',
      dosi: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ giorno: day(-30 + i), dose: i % 2 ? '1/2' : '1' })),
      prossimoControllo: day(-23),
    });
    expect(await summary()).toEqual({
      data: day(-30),
      farmaco: 'Anticoagulante di prova',
      inr: '2.4',
      prossimoControllo: day(-23),
    });
  });

  it('controlli formali: il prossimo controllo, le dosi, l’intervallo, l’INR, il farmaco', async () => {
    await refused(
      { ...control(-20, 7), prossimoControllo: day(-20) },
      'TAO: il prossimo controllo viene dopo questo',
    );
    const missing = control(-20, 7);
    missing.dosi.pop();
    await refused(missing, 'TAO: serve la dose di ogni giorno fino al prossimo controllo');
    const blank = control(-20, 7);
    blank.dosi[3]!.dose = ' ';
    await refused(blank, 'TAO: serve la dose di ogni giorno fino al prossimo controllo');
    const shifted = control(-20, 7);
    shifted.dosi[0]!.giorno = day(-21);
    await refused(shifted, 'TAO: serve la dose di ogni giorno fino al prossimo controllo');
    const semicolon = control(-20, 7);
    semicolon.dosi[2]!.dose = '1; 1/2';
    await refused(semicolon, 'TAO: la dose non contiene «;», che separa i giorni');
    await refused(control(-100, 91), 'TAO: al più 90 giorni di dosi fino al prossimo controllo');
    await refused(
      control(-20, 7, { intervalloDa: '2' }),
      'TAO: dell’intervallo servono tutti e due gli estremi',
    );
    await refused(
      control(-20, 7, { intervalloDa: '3', intervalloA: '2,5' }),
      'TAO: il primo estremo dell’intervallo è minore del secondo',
    );
    await refused(
      control(-20, 7, { intervalloDa: 'due', intervalloA: '3' }),
      'TAO: gli estremi dell’intervallo sono numeri, con al più due decimali',
    );
    for (const inr of ['0', 'alto', '2,345', '123'])
      await refused(control(-20, 7, { inr }), 'INR: un numero positivo, con al più due decimali');
    const noDrug: Record<string, unknown> = control(-20, 7);
    delete noDrug.farmaco;
    await refused(noDrug, 'TAO: serve il farmaco, dalla terapia del paziente o scritto');
    const [own] = await t.db
      .select({ id: therapy.id })
      .from(therapy)
      .where(and(eq(therapy.patientId, s.richPatient), eq(therapy.reserved, false)));
    await refused(
      { ...control(-20, 7, { terapia: own!.id }), farmaco: 'Altro nome' },
      'TAO: il farmaco è quello della terapia scelta',
    );
    // Il referto va con l'INR del referto, e il programma non giudica il valore: 9,5 si scrive.
    await refused(
      control(-20, 7, { esame: own!.id }),
      'TAO: l’esame del referto va con l’INR del referto',
    );
    await write(control(-20, 7, { inr: '9,5' }));
  });

  it('il farmaco dalla terapia del paziente; l’INR dal referto del paziente', async () => {
    const [own] = await t.db
      .select({ id: therapy.id, name: therapy.drugName })
      .from(therapy)
      .where(and(eq(therapy.patientId, s.richPatient), eq(therapy.reserved, false)));
    const fromTherapy = await write(control(-16, 7, { terapia: own!.id }));
    expect((await controls()).find((v) => v.id === fromTherapy)!.dettaglio).toMatchObject({
      terapia: own!.id,
      farmaco: own!.name,
    });

    // La terapia di un altro paziente non si collega.
    const other = s.patients.titolare.find((p) => p !== s.richPatient)!;
    const [foreign] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(therapy)
        .values({
          patientId: other,
          drugName: 'Farmaco di un altro paziente',
          kind: 'chronic',
          startOn: day(-60),
          createdBy: s.users.titolare.id,
        })
        .returning({ id: therapy.id }),
    );
    await refused(
      control(-16, 7, { terapia: foreign!.id }),
      'La terapia scelta non è fra quelle del paziente',
    );

    // Gli esami dell'INR: per codice LOINC o, senza codice, per il nome.
    const byCode = await lab(-9, {
      esame: 'Tempo di protrombina',
      valore: '2,6',
      codiceLoinc: '6301-6',
    });
    const byName = await lab(-10, { esame: 'PT INR', valore: '2.1' });
    const glucose = await lab(-9, { esame: 'Glucosio', valore: '90', unita: 'mg/dL' });
    const sources = await req('GET', `${base()}/tao`);
    expect(sources.statusCode, sources.body).toBe(200);
    const body = sources.json<{
      esami: { id: string; valore: string }[];
      terapie: { farmaco: string; inCorso: boolean }[];
      puoScrivere: boolean;
    }>();
    expect(body.esami.map((e) => e.id).sort()).toEqual([byCode, byName].sort());
    expect(body.terapie.map((x) => x.farmaco)).toEqual(
      expect.arrayContaining([own!.name, 'Farmaco riservato di prova']),
    );
    expect(body.terapie.map((x) => x.farmaco)).not.toContain('Farmaco di un altro paziente');
    expect(body.puoScrivere).toBe(true);
    const read = await t.db
      .select({ id: accessLog.id })
      .from(accessLog)
      .where(and(eq(accessLog.patientId, s.richPatient), eq(accessLog.action, 'lettura_tao')));
    expect(read.length).toBeGreaterThan(0);

    const fromLab = await write(control(-9, 7, { fonteInr: 'referto', esame: byCode, inr: '2,6' }));
    expect((await controls()).find((v) => v.id === fromLab)!.dettaglio).toMatchObject({
      fonteInr: 'referto',
      esame: byCode,
      inr: '2.6',
    });
    await write(control(-9, 7, { fonteInr: 'referto', esame: byName, inr: '2,10' }));
    await refused(
      control(-9, 7, { fonteInr: 'referto', esame: byCode, inr: '2,5' }),
      'TAO: l’INR è diverso da quello del referto',
    );
    await refused(
      control(-9, 7, { fonteInr: 'referto', esame: glucose, inr: '90' }),
      'L’esame scelto non è un INR fra quelli del paziente',
    );
    await refused(
      control(-12, 7, { fonteInr: 'referto', esame: byCode, inr: '2,6' }),
      'TAO: il referto viene dopo il controllo',
    );
    // Un esame annullato non vale più.
    const annulled = await lab(-9, { esame: 'INR', valore: '3,0' });
    const out = await req('POST', `${base()}/voci/${annulled}/annulla`, { motivo: 'Prova' });
    expect(out.statusCode, out.body).toBe(200);
    await refused(
      control(-9, 7, { fonteInr: 'referto', esame: annulled, inr: '3' }),
      'L’esame scelto non è un INR fra quelli del paziente',
    );
  });

  it('la scheda per il paziente in PDF; la fascia con l’ultimo controllo non annullato', async () => {
    const before = await summary();
    const latest = await write(control(-2, 14, { inr: '2,2', note: 'Indicazioni di prova' }));
    expect(await summary()).toMatchObject({
      data: day(-2),
      inr: '2.2',
      prossimoControllo: day(12),
    });

    const pdf = await req('GET', `${base()}/voci/${latest}/scheda-tao`);
    expect(pdf.statusCode, pdf.body).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const printed = await t.db
      .select({ id: accessLog.id })
      .from(accessLog)
      .where(
        and(eq(accessLog.patientId, s.richPatient), eq(accessLog.action, 'stampa_scheda_tao')),
      );
    expect(printed).toHaveLength(1);

    // Un'altra voce, o la voce di un altro paziente: non è un controllo della TAO del paziente.
    const [notTao] = await t.db
      .select({ id: clinicalEntry.id })
      .from(clinicalEntry)
      .where(
        and(eq(clinicalEntry.patientId, s.richPatient), ne(clinicalEntry.kind, 'anticoagulation')),
      );
    expect((await req('GET', `${base()}/voci/${notTao!.id}/scheda-tao`)).statusCode).toBe(404);
    const other = s.patients.titolare.find((p) => p !== s.richPatient)!;
    expect((await req('GET', `/api/pazienti/${other}/voci/${latest}/scheda-tao`)).statusCode).toBe(
      404,
    );

    // Annullato il controllo, la scheda non si stampa e la fascia torna al controllo di prima.
    const out = await req('POST', `${base()}/voci/${latest}/annulla`, { motivo: 'Prova' });
    expect(out.statusCode, out.body).toBe(200);
    expect((await req('GET', `${base()}/voci/${latest}/scheda-tao`)).statusCode).toBe(404);
    expect(await summary()).toEqual(before);

    // Un controllo riservato più nuovo: il medico lo vede nella fascia; la segreteria niente,
    // perché il controllo di prima sarebbe sbagliato. Annullato, torna il controllo di prima.
    expect(before).toMatchObject({ inr: expect.any(String) });
    expect(await summary(secretary)).toEqual(before);
    const reserved = await write(control(-1, 7, { inr: '3,1', riservata: true }));
    expect(await summary()).toMatchObject({ data: day(-1), inr: '3.1' });
    expect(await summary(secretary)).toBeNull();
    const undo = await req('POST', `${base()}/voci/${reserved}/annulla`, { motivo: 'Prova' });
    expect(undo.statusCode, undo.body).toBe(200);
    expect(await summary(secretary)).toEqual(before);
  });

  it('cartella stampata: la sezione della TAO, con le dosi in una riga', async () => {
    const res = await req('GET', `${base()}/cartella-stampata?formato=testo`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.body).toContain('Terapia anticoagulante orale (TAO)');
    expect(res.body).toMatch(/Dosi, dal giorno del controllo: 1; 1\/2; 1; 1\/2; 1; 1\/2; 1/);
    expect(res.body).toContain('Da dove viene l’INR: Misurato in studio');
  });

  it('esportazione e reimportazione: i controlli con le dosi; il legame con la terapia e il referto no', async () => {
    const exported = await req('GET', '/api/esportazione');
    expect(exported.statusCode).toBe(200);
    const [source] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    const sourceRows = await t.db
      .select({ d: anticoagulationDetail })
      .from(anticoagulationDetail)
      .innerJoin(clinicalEntry, eq(clinicalEntry.id, anticoagulationDetail.entryId))
      .where(and(eq(clinicalEntry.patientId, s.richPatient), eq(clinicalEntry.status, 'active')));

    const target = await createScenario(t.db);
    try {
      const cookie = await login(target, 'titolare');
      const up = await target.app.inject({
        method: 'POST',
        url: '/api/importazioni',
        headers: { cookie },
        payload: {
          nome: 'esportazione.json',
          contenuto: Buffer.from(exported.body).toString('base64'),
        },
      });
      expect(up.statusCode, up.body).toBe(201);
      const a = up.json<{ id: string; mappaturaProposta: unknown }>();
      expect(up.body).toContain('controlli della TAO legati a una terapia o a un referto');
      for (const step of ['prova', 'importa']) {
        const res = await target.app.inject({
          method: 'POST',
          url: `/api/importazioni/${a.id}/${step}`,
          headers: { cookie },
          payload: { mappatura: a.mappaturaProposta },
        });
        expect(res.statusCode, res.body).toBe(200);
      }
      const [p] = await t.db
        .select({ id: patient.id })
        .from(patient)
        .where(
          and(eq(patient.studioId, target.studioId), eq(patient.fiscalCode, source!.fiscalCode)),
        );
      const imported = await t.db
        .select({ d: anticoagulationDetail })
        .from(anticoagulationDetail)
        .innerJoin(clinicalEntry, eq(clinicalEntry.id, anticoagulationDetail.entryId))
        .where(eq(clinicalEntry.patientId, p!.id));
      const shape = (r: { d: typeof anticoagulationDetail.$inferSelect }) => ({
        drugName: r.d.drugName,
        inr: Number(r.d.inr),
        inrSource: r.d.inrSource,
        targetLow: r.d.targetLow === null ? null : Number(r.d.targetLow),
        targetHigh: r.d.targetHigh === null ? null : Number(r.d.targetHigh),
        doseUnit: r.d.doseUnit,
        doses: r.d.doses,
        nextControlOn: r.d.nextControlOn,
      });
      const sort = (x: ReturnType<typeof shape>[]) =>
        x.sort((m, n) => `${m.nextControlOn}${m.inr}`.localeCompare(`${n.nextControlOn}${n.inr}`));
      expect(sort(imported.map(shape))).toEqual(sort(sourceRows.map(shape)));
      expect(imported.every((r) => r.d.therapyId === null && r.d.labResultEntryId === null)).toBe(
        true,
      );
    } finally {
      await target.app.close();
    }
  });
});
