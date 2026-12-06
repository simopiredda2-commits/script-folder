import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachment, attachmentContent, clinicalEntry, reportDetail } from '../src/db/schema';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Il referto di laboratorio letto nel browser si registra con i suoi esami (D370): una voce
 * «referto» con il laboratorio e il file, nella stessa transazione degli esami.
 */
describe('Referto di laboratorio letto nel browser (D370)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const post = (cookie: string, payload: object) =>
    s.app.inject({
      method: 'POST',
      url: `/api/pazienti/${s.richPatient}/esami`,
      headers: { cookie },
      payload,
    });
  // Un PDF inventato: basta la firma dei primi byte.
  const pdf = Buffer.from('%PDF-1.4\n% referto inventato per la prova\n%%EOF\n');
  const file = (bytes: Buffer) => ({
    nome: 'referto-inventato.pdf',
    tipo: 'application/pdf',
    contenuto: bytes.toString('base64'),
  });
  const body = {
    data: '2026-09-20',
    laboratorio: 'Laboratorio di prova Alfa srl',
    riservata: true,
    risultati: [{ esame: 'Glucosio', valore: '92', unita: 'mg/dl', minimo: '70', massimo: '99' }],
  };
  const entriesOfPatient = async () =>
    (
      await t.db
        .select({ id: clinicalEntry.id })
        .from(clinicalEntry)
        .where(eq(clinicalEntry.patientId, s.richPatient))
    ).length;

  it('esami e file insieme: voce «referto» con laboratorio, riservatezza degli esami e allegato', async () => {
    const res = await post(doctor, { ...body, referto: file(pdf) });
    expect(res.statusCode, res.body).toBe(201);
    const { ids, referto } = res.json<{ ids: string[]; referto: string }>();
    expect(ids).toHaveLength(1);
    const [entry] = await t.db.select().from(clinicalEntry).where(eq(clinicalEntry.id, referto));
    expect(entry).toMatchObject({
      patientId: s.richPatient,
      kind: 'report',
      occurredOn: '2026-09-20',
      reserved: true,
      obscured: false,
    });
    const [detail] = await t.db
      .select()
      .from(reportDetail)
      .where(eq(reportDetail.entryId, referto));
    expect(detail).toMatchObject({
      title: 'Referto di laboratorio',
      facility: 'Laboratorio di prova Alfa srl',
    });
    const [att] = await t.db.select().from(attachment).where(eq(attachment.entryId, referto));
    expect(att).toMatchObject({
      filename: 'referto-inventato.pdf',
      mediaType: 'application/pdf',
      sizeBytes: pdf.length,
      sha256: createHash('sha256').update(pdf).digest('hex'),
    });
    const [content] = await t.db
      .select()
      .from(attachmentContent)
      .where(eq(attachmentContent.attachmentId, att!.id));
    expect(Buffer.from(content!.content).equals(pdf)).toBe(true);
    // Il file mostra gli stessi valori: è riservato come gli esami.
    const [lab] = await t.db.select().from(clinicalEntry).where(eq(clinicalEntry.id, ids[0]!));
    expect(lab!.reserved).toBe(true);
  });

  it('senza il file, nessuna voce «referto»', async () => {
    const res = await post(doctor, body);
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json<{ referto: string | null }>().referto).toBeNull();
  });

  it('un referto di 4 MB passa: il corpo della richiesta ha il limite dei file', async () => {
    const big = Buffer.concat([pdf, Buffer.alloc(4 * 1024 * 1024, 0x20)]);
    const res = await post(doctor, { ...body, referto: file(big) });
    expect(res.statusCode, res.body.slice(0, 200)).toBe(201);
    const [stored] = await t.db
      .select({ size: attachment.sizeBytes })
      .from(attachment)
      .where(eq(attachment.entryId, res.json<{ referto: string }>().referto));
    expect(stored?.size).toBe(big.length);
  });

  it('un file che non è del tipo dichiarato ferma anche gli esami', async () => {
    const before = await entriesOfPatient();
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    const res = await post(doctor, { ...body, referto: file(jpeg) });
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatch(/non è del tipo dichiarato/);
    expect(await entriesOfPatient()).toBe(before);
  });

  it('la segreteria non registra esami né referti', async () => {
    const before = await entriesOfPatient();
    const res = await post(secretary, { ...body, referto: file(pdf) });
    expect(res.statusCode).toBe(403);
    expect(await entriesOfPatient()).toBe(before);
  });
});
