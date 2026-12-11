import { eq, sql } from 'drizzle-orm';
import { jpegPdf } from '@mmg/domain/jpeg-pdf';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, attachment, phoneScan, phoneScanContent, therapy } from '../src/db/schema';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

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

/** Un PDF vero, di tante pagine, come lo fa il telefono. */
async function pdfOf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([595, 842]);
  return Buffer.from(await doc.save());
}

interface Created {
  id: string;
  codice: string;
  scade: string;
}

/**
 * La scansione dal telefono (D377, D418): il PC chiede il codice del QR per una voce; il telefono,
 * senza accesso, vede solo la scadenza e manda un PDF una volta sola, prima che il codice scada; il
 * documento aspetta chi ha chiesto il codice, che lo guarda e lo conferma (diventa un allegato
 * della voce) o lo scarta. Il database tiene la richiesta e toglie il file solo alla fine.
 */
describe('Scansione dal telefono (D418)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let colleague: string;
  let secretary: string;
  let patientId: string;
  let normal: string;
  let reserved: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    colleague = await login(s, 'collega');
    secretary = await login(s, 'segreteria');
    patientId = s.richPatient;
    const therapies = await t.db.select().from(therapy).where(eq(therapy.patientId, patientId));
    normal = therapies.find((x) => !x.reserved)!.id;
    reserved = therapies.find((x) => x.reserved)!.id;
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const base = () => `/api/pazienti/${patientId}/allegati-voce`;
  const create = (cookie: string, payload: object) =>
    s.app.inject({ method: 'POST', url: `${base()}/telefono`, headers: { cookie }, payload });
  const phoneStatus = (codice: string) =>
    s.app.inject({ method: 'POST', url: '/api/telefono/scansione/stato', payload: { codice } });
  const send = (codice: string, bytes: Buffer) =>
    s.app.inject({
      method: 'POST',
      url: '/api/telefono/scansione',
      payload: { codice, contenuto: bytes.toString('base64') },
    });
  const poll = (cookie: string, id: string) =>
    s.app.inject({ method: 'GET', url: `/api/scansioni-telefono/${id}`, headers: { cookie } });
  const confirm = (cookie: string, id: string, nome = 'Referto dello specialista') =>
    s.app.inject({
      method: 'POST',
      url: `${base()}/telefono/${id}/conferma`,
      headers: { cookie },
      payload: { nome, scelta: 'cartella' },
    });
  const discard = (cookie: string, id: string) =>
    s.app.inject({
      method: 'POST',
      url: `${base()}/telefono/${id}/scarta`,
      headers: { cookie },
      payload: {},
    });
  const listing = async (cookie: string, owner: string) =>
    (
      await s.app.inject({
        method: 'GET',
        url: `${base()}?${owner}`,
        headers: { cookie },
      })
    ).json<{
      allegati: { id: string; nome: string }[];
      scansioni: { id: string; stato: string }[];
    }>();

  it('il codice vale dieci minuti per una voce; il telefono vede solo la scadenza', async () => {
    const res = await create(doctor, { terapia: normal });
    expect(res.statusCode).toBe(201);
    const c = res.json<Created>();
    expect(c.codice).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(c.scade).getTime() - s.clock.now().getTime()).toBe(10 * 60_000);
    // Del codice si tiene solo l'impronta.
    const [row] = await t.db.select().from(phoneScan).where(eq(phoneScan.id, c.id));
    expect(row!.tokenHash).not.toContain(c.codice);
    expect(row!.therapyId).toBe(normal);

    const st = await phoneStatus(c.codice);
    expect(st.statusCode).toBe(200);
    expect(st.json()).toEqual({ scade: c.scade, pagineMassime: 30, megabyteMassimi: 20 });
    expect((await poll(doctor, c.id)).json()).toMatchObject({ stato: 'attesa', pagine: null });
    expect((await listing(doctor, `terapia=${normal}`)).scansioni).toEqual([
      expect.objectContaining({ id: c.id, stato: 'attesa' }),
    ]);
    // Un codice inventato non dice niente.
    expect((await phoneStatus('A'.repeat(43))).statusCode).toBe(410);
  });

  it('il telefono manda un PDF una volta sola; un file sbagliato non consuma il codice', async () => {
    // Senza un codice valido il file non si guarda nemmeno: prima il codice, poi il file.
    expect((await send('A'.repeat(43), Buffer.from('non è un PDF'))).json()).toEqual({
      errore: 'Il codice non vale più: chiedine uno nuovo dal computer',
    });
    const c = (await create(doctor, { terapia: normal })).json<Created>();
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    expect((await send(c.codice, jpeg)).json()).toEqual({
      errore: 'Dal telefono arriva solo un PDF',
    });
    const broken = Buffer.from('%PDF-1.7\nnon è un PDF\n');
    expect((await send(c.codice, broken)).json()).toEqual({ errore: 'Il PDF non si legge' });
    expect((await send(c.codice, await pdfOf(31))).json()).toEqual({
      errore: 'Al più 30 pagine per volta',
    });

    const doc = await pdfOf(2);
    const ok = await send(c.codice, doc);
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toEqual({ pagine: 2 });
    expect((await send(c.codice, doc)).statusCode).toBe(410);
    expect((await phoneStatus(c.codice)).statusCode).toBe(410);
    expect((await poll(doctor, c.id)).json()).toMatchObject({
      stato: 'arrivata',
      pagine: 2,
      dimensione: doc.length,
    });
  });

  it('il PDF fatto di foto, come lo fa il telefono, si legge e passa', async () => {
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
    const doc = Buffer.from(
      jpegPdf([
        { jpeg: photo, width: 1500, height: 2000 },
        { jpeg: photo, width: 2000, height: 1500 },
        { jpeg: photo, width: 1000, height: 1000 },
      ]),
    );
    expect((await PDFDocument.load(doc)).getPageCount()).toBe(3);
    const c = (await create(doctor, { terapia: normal })).json<Created>();
    expect((await send(c.codice, doc)).json()).toEqual({ pagine: 3 });
    await discard(doctor, c.id);
  });

  it('solo chi ha chiesto il codice vede il documento e lo conferma', async () => {
    const c = (await create(doctor, { terapia: normal })).json<Created>();
    const doc = await pdfOf(1);
    await send(c.codice, doc);
    expect((await poll(colleague, c.id)).statusCode).toBe(404);
    expect((await poll(secretary, c.id)).statusCode).toBe(404);
    const other = await s.app.inject({
      method: 'GET',
      url: `${base()}/telefono/${c.id}`,
      headers: { cookie: secretary },
    });
    expect(other.statusCode).toBe(404);
    expect((await confirm(secretary, c.id)).statusCode).toBe(404);
    expect((await discard(secretary, c.id)).statusCode).toBe(404);
    expect((await listing(secretary, `terapia=${normal}`)).scansioni).toEqual([]);

    const file = await s.app.inject({
      method: 'GET',
      url: `${base()}/telefono/${c.id}`,
      headers: { cookie: doctor },
    });
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-security-policy']).toBe('sandbox');
    expect(file.rawPayload.equals(doc)).toBe(true);
  });

  it('la conferma fa l’allegato della voce e toglie il file in attesa', async () => {
    const c = (await create(doctor, { terapia: normal })).json<Created>();
    const doc = await pdfOf(3);
    await send(c.codice, doc);
    expect((await listing(doctor, `terapia=${normal}`)).scansioni).toContainEqual(
      expect.objectContaining({ id: c.id, stato: 'arrivata' }),
    );
    const res = await confirm(doctor, c.id, 'Lettera della cardiologia');
    expect(res.statusCode).toBe(201);
    const { allegato } = res.json<{ allegato: string }>();
    const [a] = await t.db.select().from(attachment).where(eq(attachment.id, allegato));
    expect(a).toMatchObject({
      therapyId: normal,
      filename: 'Lettera della cardiologia',
      mediaType: 'application/pdf',
      sizeBytes: doc.length,
    });
    const list = await listing(doctor, `terapia=${normal}`);
    expect(list.allegati.map((x) => x.nome)).toContain('Lettera della cardiologia');
    expect(list.scansioni.map((x) => x.id)).not.toContain(c.id);
    expect(
      await t.db.select().from(phoneScanContent).where(eq(phoneScanContent.scanId, c.id)),
    ).toEqual([]);
    expect((await poll(doctor, c.id)).json()).toMatchObject({ stato: 'confermata' });
    expect((await confirm(doctor, c.id)).statusCode).toBe(409);
    expect((await discard(doctor, c.id)).statusCode).toBe(409);

    const actions = (
      await t.db
        .select({ action: accessLog.action })
        .from(accessLog)
        .where(eq(accessLog.patientId, patientId))
    ).map((r) => r.action);
    for (const a of ['scansione_telefono', 'lettura_scansione_telefono', 'scansione_confermata'])
      expect(actions).toContain(a);
  });

  it('dopo dieci minuti il codice non vale più; la scansione si scarta', async () => {
    const c = (await create(doctor, { terapia: normal })).json<Created>();
    s.clock.advance(10 * 60_000 + 1000);
    // Dieci minuti senza far niente bloccano la sessione: si rientra.
    // Uno per volta: ogni accesso sposta l'orologio per il suo codice.
    doctor = await login(s, 'titolare');
    colleague = await login(s, 'collega');
    secretary = await login(s, 'segreteria');
    expect((await phoneStatus(c.codice)).statusCode).toBe(410);
    expect((await send(c.codice, await pdfOf(1))).statusCode).toBe(410);
    expect((await poll(doctor, c.id)).json()).toMatchObject({ stato: 'scaduta' });
    expect((await listing(doctor, `terapia=${normal}`)).scansioni.map((x) => x.id)).not.toContain(
      c.id,
    );
    expect((await confirm(doctor, c.id)).json()).toEqual({
      errore: 'Il documento non è ancora arrivato dal telefono',
    });
    expect((await discard(doctor, c.id)).statusCode).toBe(200);
    expect((await poll(doctor, c.id)).json()).toMatchObject({ stato: 'scartata' });
  });

  it('scartare un documento arrivato toglie il file; il codice scartato non vale più', async () => {
    const c = (await create(doctor, { terapia: normal })).json<Created>();
    await send(c.codice, await pdfOf(1));
    expect((await discard(doctor, c.id)).statusCode).toBe(200);
    expect(
      await t.db.select().from(phoneScanContent).where(eq(phoneScanContent.scanId, c.id)),
    ).toEqual([]);
    const waiting = (await create(doctor, { terapia: normal })).json<Created>();
    await discard(doctor, waiting.id);
    expect((await phoneStatus(waiting.codice)).statusCode).toBe(410);
    expect((await send(waiting.codice, await pdfOf(1))).statusCode).toBe(410);
  });

  it('la segreteria scansiona il documento che riceve, ma non sulla terapia riservata', async () => {
    expect((await create(secretary, { terapia: reserved })).statusCode).toBe(404);
    const c = (await create(secretary, { terapia: normal })).json<Created>();
    await send(c.codice, await pdfOf(1));
    expect((await confirm(secretary, c.id, 'Referto portato dal paziente')).statusCode).toBe(201);
    expect((await listing(doctor, `terapia=${normal}`)).allegati.map((x) => x.nome)).toContain(
      'Referto portato dal paziente',
    );
    // Il medico che non è dello studio del paziente non chiede codici.
    expect((await create(colleague, { terapia: normal })).statusCode).toBe(403);
  });

  it('il database tiene la richiesta e toglie il file solo alla fine', async () => {
    const c = (await create(doctor, { terapia: normal })).json<Created>();
    await rejectsWith(
      t.db.update(phoneScan).set({ tokenHash: 'x' }).where(eq(phoneScan.id, c.id)),
      /non si modifica/,
    );
    await rejectsWith(t.db.delete(phoneScan).where(eq(phoneScan.id, c.id)), /non si cancellano/);
    await rejectsWith(
      t.db
        .update(phoneScan)
        .set({
          receivedAt: new Date(Date.parse(c.scade) + 1000),
          pages: 1,
          sizeBytes: 1,
          sha256: 'x',
        })
        .where(eq(phoneScan.id, c.id)),
      /scaduto/,
    );
    await rejectsWith(
      t.db.insert(phoneScanContent).values({ scanId: c.id, content: Buffer.from('%PDF-') }),
      /arrivata e in attesa/,
    );
    await send(c.codice, await pdfOf(1));
    await rejectsWith(
      t.db.delete(phoneScanContent).where(eq(phoneScanContent.scanId, c.id)),
      /si toglie solo/,
    );
    await rejectsWith(
      t.db
        .update(phoneScan)
        .set({ outcome: 'confermata', closedAt: new Date() })
        .where(eq(phoneScan.id, c.id)),
      /con il suo allegato/,
    );
    await rejectsWith(t.db.execute(sql`truncate phone_scan_content`), /non si cancellano/);
  });

  it('l’esportazione ha le scansioni e i PDF ancora in attesa di conferma', async () => {
    const res = await s.app.inject({
      method: 'GET',
      url: '/api/esportazione',
      headers: { cookie: doctor },
    });
    expect(res.statusCode, res.body).toBe(200);
    const doc = res.json<{
      tabelle: { phone_scan: { id: string; outcome: string | null; sha256: string | null }[] };
      scansioni_telefono: { id: string; tipo: string; sha256: string; contenuto_base64: string }[];
    }>();
    const pending = doc.tabelle.phone_scan.filter((r) => r.outcome === null && r.sha256);
    expect(pending.length).toBeGreaterThan(0);
    expect(doc.scansioni_telefono.map((f) => f.id).sort()).toEqual(pending.map((r) => r.id).sort());
    for (const f of doc.scansioni_telefono) {
      expect(f.tipo).toBe('application/pdf');
      expect(Buffer.from(f.contenuto_base64, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
    }
    expect(doc.tabelle.phone_scan.some((r) => r.outcome === 'confermata')).toBe(true);
  });
});
