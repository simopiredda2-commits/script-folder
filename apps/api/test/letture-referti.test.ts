import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessLog,
  attachment,
  clinicalEntry,
  labReading,
  labReadingContent,
  labResultDetail,
  patient,
} from '../src/db/schema';
import { buildExport } from '../src/export/export';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * La segreteria prepara la lettura di un referto di laboratorio, il medico la conferma (D366,
 * punto 3; D371): in cartella entrano solo i valori confermati dal medico, con il file; si registra
 * chi ha preparato e chi ha deciso; nulla si cancella.
 */
/** L'errore di un trigger arriva come causa dell'errore della query. */
async function rejectsWith(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  try {
    await promise;
  } catch (err) {
    const e = err as { message: string; cause?: { message: string } };
    expect(e.cause?.message ?? e.message).toMatch(pattern);
    return;
  }
  throw new Error(`Doveva fallire con ${pattern}`);
}

describe('Letture dei referti preparate per il medico (D371)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let colleague: string;
  let fiscalCode: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    colleague = await login(s, 'collega');
    const [p] = await t.db
      .select({ cf: patient.fiscalCode })
      .from(patient)
      .where(eq(patient.id, s.richPatient));
    fiscalCode = p!.cf;
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const base = () => `/api/pazienti/${s.richPatient}/letture-referti`;
  const call = (cookie: string, method: 'GET' | 'POST', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, payload });
  // PDF inventati: basta la firma dei primi byte; il testo cambia l'impronta.
  const pdf = (n: number) => Buffer.from(`%PDF-1.4\n% referto inventato ${n}\n%%EOF\n`);
  const prepared = (n: number, extra: object = {}) => ({
    data: '2026-09-20',
    laboratorio: 'Laboratorio di prova Alfa srl',
    codiceFiscale: fiscalCode,
    metodo: 'scansione',
    risultati: [
      { esame: 'Glucosio', valore: '92', unita: 'mg/dl', minimo: '70', massimo: '99' },
      { esame: 'Colesterolo totale', valore: '2l0', unita: 'mg/dl', daControllare: true },
    ],
    referto: {
      nome: `referto-inventato-${n}.pdf`,
      tipo: 'application/pdf',
      contenuto: pdf(n).toString('base64'),
    },
    ...extra,
  });
  const reading = async (id: string) =>
    (await t.db.select().from(labReading).where(eq(labReading.id, id)))[0]!;
  const content = async (id: string) =>
    (await t.db.select().from(labReadingContent).where(eq(labReadingContent.readingId, id)))[0];

  let first: string;

  it('la segreteria prepara: lettura in attesa con il file, chi l’ha preparata, accesso registrato', async () => {
    const res = await call(secretary, 'POST', base(), prepared(1));
    expect(res.statusCode, res.body).toBe(201);
    first = res.json<{ id: string }>().id;
    expect(await reading(first)).toMatchObject({
      patientId: s.richPatient,
      status: 'pending',
      reportDate: '2026-09-20',
      laboratory: 'Laboratorio di prova Alfa srl',
      fiscalCode,
      method: 'scansione',
      fileName: 'referto-inventato-1.pdf',
      mediaType: 'application/pdf',
      sizeBytes: pdf(1).length,
      sha256: createHash('sha256').update(pdf(1)).digest('hex'),
      preparedBy: s.users.segreteria.id,
      decidedBy: null,
    });
    expect(Buffer.from((await content(first))!.content).equals(pdf(1))).toBe(true);
    const logged = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.action, 'lettura_referto_preparata'),
          eq(accessLog.userId, s.users.segreteria.id),
        ),
      );
    expect(logged.map((l) => l.outcome)).toEqual(['consentito']);
    // Nessun esame in cartella finché il medico non conferma.
    const exams = await t.db
      .select({ id: labResultDetail.entryId })
      .from(labResultDetail)
      .innerJoin(clinicalEntry, eq(clinicalEntry.id, labResultDetail.entryId))
      .where(
        and(eq(clinicalEntry.patientId, s.richPatient), eq(labResultDetail.analyte, 'Glucosio')),
      );
    expect(exams).toEqual([]);
  });

  it('il codice fiscale del referto, se manca o è diverso, va controllato; lo stesso file non si prepara due volte', async () => {
    const noCf = await call(secretary, 'POST', base(), prepared(2, { codiceFiscale: undefined }));
    expect(noCf.statusCode).toBe(400);
    expect(noCf.json().errore).toMatch(/non riporta il codice fiscale/);
    const other = await call(
      secretary,
      'POST',
      base(),
      prepared(2, { codiceFiscale: 'ZZZZZZ00A00Z000Z' }),
    );
    expect(other.statusCode).toBe(400);
    expect(other.json().errore).toMatch(/diverso da quello del paziente/);
    const checked = await call(
      secretary,
      'POST',
      base(),
      prepared(2, { codiceFiscale: undefined, pazienteControllato: true }),
    );
    expect(checked.statusCode, checked.body).toBe(201);
    const again = await call(secretary, 'POST', base(), prepared(1));
    expect(again.statusCode).toBe(409);
    // Senza file non si prepara.
    const noFile: Record<string, unknown> = prepared(3);
    delete noFile.referto;
    expect((await call(secretary, 'POST', base(), noFile)).statusCode).toBe(400);
    // I controlli degli esami valgono anche qui: niente data nel futuro.
    const future = await call(secretary, 'POST', base(), prepared(3, { data: '2099-01-01' }));
    expect(future.statusCode).toBe(400);
  });

  it('la segreteria vede le letture in attesa ma non i valori, il file o la conferma; un altro titolare nulla', async () => {
    const list = await call(secretary, 'GET', base());
    expect(list.statusCode).toBe(200);
    const body = list.json<{
      letture: { id: string; esami: number; daControllare: number; preparataDa: { id: string } }[];
      puoConfermare: boolean;
    }>();
    expect(body.puoConfermare).toBe(false);
    expect(body.letture.find((l) => l.id === first)).toMatchObject({
      esami: 2,
      daControllare: 1,
      preparataDa: { id: s.users.segreteria.id },
    });
    expect((await call(secretary, 'GET', `${base()}/${first}`)).statusCode).toBe(403);
    expect((await call(secretary, 'GET', `${base()}/${first}/file`)).statusCode).toBe(403);
    expect(
      (await call(secretary, 'POST', `${base()}/${first}/conferma`, { data: '2026-09-20' }))
        .statusCode,
    ).toBe(403);
    expect((await call(colleague, 'GET', base())).statusCode).toBe(403);
    expect((await call(colleague, 'POST', base(), prepared(4))).statusCode).toBe(403);
  });

  it('il medico apre la lettura e il file, corregge un valore e conferma: esami, referto con il file, lettura confermata', async () => {
    const list = await call(doctor, 'GET', base());
    expect(list.json<{ puoConfermare: boolean }>().puoConfermare).toBe(true);
    const detail = await call(doctor, 'GET', `${base()}/${first}`);
    expect(detail.statusCode).toBe(200);
    expect(detail.json().lettura).toMatchObject({
      codiceFiscale: fiscalCode,
      metodo: 'scansione',
      risultati: [{ esame: 'Glucosio' }, { esame: 'Colesterolo totale', daControllare: true }],
    });
    const file = await call(doctor, 'GET', `${base()}/${first}/file`);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-security-policy']).toBe('sandbox');
    expect(file.rawPayload.equals(pdf(1))).toBe(true);

    const res = await call(doctor, 'POST', `${base()}/${first}/conferma`, {
      data: '2026-09-20',
      laboratorio: 'Laboratorio di prova Alfa srl',
      risultati: [
        { esame: 'Glucosio', valore: '92', unita: 'mg/dl', minimo: '70', massimo: '99' },
        { esame: 'Colesterolo totale', valore: '210', unita: 'mg/dl' },
      ],
    });
    expect(res.statusCode, res.body).toBe(201);
    const { ids, referto } = res.json<{ ids: string[]; referto: string }>();
    expect(ids).toHaveLength(2);
    const values = await t.db
      .select({ name: labResultDetail.analyte, value: labResultDetail.value })
      .from(labResultDetail)
      .where(eq(labResultDetail.entryId, ids[1]!));
    expect(values).toEqual([{ name: 'Colesterolo totale', value: '210' }]);
    const [entry] = await t.db.select().from(clinicalEntry).where(eq(clinicalEntry.id, referto));
    expect(entry).toMatchObject({ kind: 'report', authorUserId: s.users.titolare.id });
    const [att] = await t.db.select().from(attachment).where(eq(attachment.entryId, referto));
    expect(att?.sha256).toBe(createHash('sha256').update(pdf(1)).digest('hex'));
    expect(await reading(first)).toMatchObject({
      status: 'confirmed',
      decidedBy: s.users.titolare.id,
      reportEntryId: referto,
      preparedBy: s.users.segreteria.id,
    });
    // Il file è passato all'allegato: una copia sola.
    expect(await content(first)).toBeUndefined();
    expect((await call(doctor, 'GET', `${base()}/${first}/file`)).statusCode).toBe(404);
    const twice = await call(doctor, 'POST', `${base()}/${first}/conferma`, {
      data: '2026-09-20',
      risultati: [{ esame: 'Glucosio', valore: '92' }],
    });
    expect(twice.statusCode).toBe(409);
  });

  it('la conferma chiede il controllo del paziente se il codice fiscale del referto manca', async () => {
    const [pending] = await t.db
      .select()
      .from(labReading)
      .where(
        and(eq(labReading.status, 'pending'), eq(labReading.fileName, 'referto-inventato-2.pdf')),
      );
    const rows = { data: '2026-09-20', risultati: [{ esame: 'Glucosio', valore: '95' }] };
    const blocked = await call(doctor, 'POST', `${base()}/${pending!.id}/conferma`, rows);
    expect(blocked.statusCode).toBe(400);
    expect(blocked.json().errore).toMatch(/non riporta il codice fiscale/);
    expect((await reading(pending!.id)).status).toBe('pending');
  });

  it('chi ha preparato può scartare la sua lettura con il motivo; quella di un altro la scarta il medico', async () => {
    const mine = (await call(secretary, 'POST', base(), prepared(5))).json<{ id: string }>().id;
    const noReason = await call(secretary, 'POST', `${base()}/${mine}/scarta`, {});
    expect(noReason.statusCode).toBe(400);
    const ok = await call(secretary, 'POST', `${base()}/${mine}/scarta`, {
      motivo: 'File del paziente sbagliato',
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(await reading(mine)).toMatchObject({
      status: 'discarded',
      decidedBy: s.users.segreteria.id,
      discardReason: 'File del paziente sbagliato',
    });
    // Il file resta, scartato.
    expect(await content(mine)).toBeDefined();

    const doctors = (await call(doctor, 'POST', base(), prepared(6))).json<{ id: string }>().id;
    const notHers = await call(secretary, 'POST', `${base()}/${doctors}/scarta`, { motivo: 'X' });
    expect(notHers.statusCode).toBe(403);
    const byDoctor = await call(doctor, 'POST', `${base()}/${doctors}/scarta`, {
      motivo: 'Referto già registrato',
    });
    expect(byDoctor.statusCode).toBe(200);
    expect(
      (await call(doctor, 'POST', `${base()}/${doctors}/scarta`, { motivo: 'X' })).statusCode,
    ).toBe(409);
  });

  it('nel database la lettura non si cancella e non si modifica; il file si toglie solo dopo la conferma', async () => {
    const [pending] = await t.db.select().from(labReading).where(eq(labReading.status, 'pending'));
    const id = pending!.id;
    await rejectsWith(
      t.db.execute(sql`update lab_reading set results = '[]'::jsonb where id = ${id}`),
      /non si modifica/,
    );
    await rejectsWith(
      t.db.execute(sql`update lab_reading set laboratory = 'altro' where id = ${first}`),
      /già stata confermata o scartata/,
    );
    await rejectsWith(
      t.db.execute(sql`delete from lab_reading where id = ${first}`),
      /non si cancellano/,
    );
    await rejectsWith(
      t.db.execute(sql`delete from lab_reading_content where reading_id = ${id}`),
      /si toglie solo/,
    );
    await rejectsWith(
      t.db.execute(sql`update lab_reading_content set content = '\\x00' where reading_id = ${id}`),
      /non si modifica/,
    );
    await rejectsWith(
      t.db.execute(sql`insert into lab_reading_content values (${first}, '\\x00')`),
      /solo a una lettura in attesa/,
    );
  });

  it('«Oggi»: il medico vede i referti da confermare, la segreteria no', async () => {
    const today = await call(doctor, 'GET', '/api/oggi');
    const code = today.json<{
      code: { refertiDaConfermare: { letturaId: string; pazienteId: string; esami: number }[] };
    }>().code;
    expect(code.refertiDaConfermare.length).toBeGreaterThan(0);
    expect(code.refertiDaConfermare.every((r) => r.pazienteId === s.richPatient)).toBe(true);
    expect(code.refertiDaConfermare.map((r) => r.letturaId)).not.toContain(first);
    const hers = await call(secretary, 'GET', '/api/oggi');
    expect(
      hers.json<{ code: { refertiDaConfermare: unknown } }>().code.refertiDaConfermare,
    ).toBeNull();
  });

  it('esportazione: le letture nelle tabelle, i file di quelle in attesa o scartate nella loro sezione', async () => {
    const doc = await buildExport(t.db, s.archives.titolare, new Date());
    const ids = doc.tabelle.lab_reading!.map((r) => r.id);
    expect(ids).toContain(first);
    const files = doc.letture_referti.map((f) => f.id);
    expect(files).not.toContain(first);
    expect(files.length).toBe(ids.length - 1);
    expect(doc.conteggi.letture_referti).toBe(files.length);
    expect(doc.impronte.letture_referti).toMatch(/^[0-9a-f]{64}$/);
  });
});
