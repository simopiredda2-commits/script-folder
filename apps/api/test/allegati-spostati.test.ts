import { drugItemKey } from '@mmg/domain';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  itemAttachmentsForChronology,
  itemTracesForChronology,
} from '../src/clinical/item-attachments';
import {
  accessLog,
  attachment,
  attachmentContent,
  attachmentFlag,
  attachmentTrace,
  changeHistory,
  therapy,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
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

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);
const file = (nome: string) => ({
  nome,
  tipo: 'application/pdf',
  contenuto: pdf(nome).toString('base64'),
});

interface Listing {
  allegati: {
    id: string;
    nome: string;
    arrivato: { il: string; da: string | null } | null;
    segnalato: { il: string; da: string | null } | null;
  }[];
  tracce: { id: string; il: string; da: string | null; motivo: string }[];
  puoAprire: boolean;
  puoSegnalare: boolean;
}

/**
 * «Sposta in un'altra cartella» (D394, punto 5; D397): il documento finito nella cartella del
 * paziente sbagliato va, con la sua storia, nella cartella del paziente giusto, sulla stessa voce;
 * se il paziente giusto non è fra gli assistiti dello studio, il file si cancella. Nella cartella
 * sbagliata resta solo la traccia; il registro tiene le due cartelle. La segreteria segnala, il
 * medico sposta (regola 5). Il database apre la porta a un allegato solo, con la sua traccia.
 */
describe('«Sposta in un’altra cartella» per il documento del paziente sbagliato (D397)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let wrong: string;
  let right: string;
  let normal: string;
  let moved: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    wrong = s.richPatient;
    right = s.patients.titolare.find((p) => p !== wrong)!;
    const therapies = await t.db.select().from(therapy).where(eq(therapy.patientId, wrong));
    normal = therapies.find((x) => !x.reserved)!.id;
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const base = (patient = wrong) => `/api/pazienti/${patient}/allegati-voce`;
  const get = (cookie: string, url: string) =>
    s.app.inject({ method: 'GET', url, headers: { cookie } });
  const post = (cookie: string, url: string, payload: unknown) =>
    s.app.inject({ method: 'POST', url, headers: { cookie }, payload: payload as object });
  const list = async (cookie: string, query = `terapia=${normal}`, patient = wrong) => {
    const res = await get(cookie, `${base(patient)}?${query}`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Listing>();
  };
  const add = async (nome: string) => {
    const res = await post(doctor, base(), { terapia: normal, file: file(nome), scelta: 'medico' });
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const logRows = (action: string, patient: string) =>
    t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.action, action), eq(accessLog.patientId, patient)));

  it('la segreteria segnala che è di un altro paziente; il medico la vede e la chiude: «È di questo paziente»', async () => {
    const id = await add('Lettera da controllare.pdf');
    const own = await list(secretary);
    expect(own).toMatchObject({ puoAprire: false, puoSegnalare: true });
    expect((await post(secretary, `${base()}/segnala`, { allegato: id })).statusCode).toBe(201);
    expect((await post(secretary, `${base()}/segnala`, { allegato: id })).statusCode).toBe(409);
    const seen = (await list(doctor)).allegati.find((a) => a.id === id)!;
    expect(seen.segnalato).toEqual({ il: expect.any(String), da: expect.any(String) });
    // Chiude il medico, non la segreteria; e una volta sola.
    expect((await post(secretary, `${base()}/segnala/chiudi`, { allegato: id })).statusCode).toBe(
      403,
    );
    expect((await post(doctor, `${base()}/segnala/chiudi`, { allegato: id })).statusCode).toBe(200);
    expect((await list(doctor)).allegati.find((a) => a.id === id)!.segnalato).toBeNull();
    expect((await post(doctor, `${base()}/segnala/chiudi`, { allegato: id })).statusCode).toBe(409);
    expect(
      (await logRows('allegato_segnalato', wrong)).filter((r) => r.outcome === 'consentito'),
    ).toHaveLength(2);
    expect(await logRows('segnalazione_allegato_chiusa', wrong)).toHaveLength(3);
  });

  it('il medico sposta il documento: il file e la sua storia nella cartella giusta, sulla stessa voce; in quella sbagliata solo la traccia', async () => {
    moved = await add('Referto di Rossi Mario.pdf');
    const renamed = await post(doctor, `${base()}/nomi`, {
      nomi: [{ id: moved, nome: 'Referto Rossi Mario, esami del sangue.pdf' }],
    });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect((await post(secretary, `${base()}/segnala`, { allegato: moved })).statusCode).toBe(201);
    // La segreteria segnala, non sposta (regola 5).
    const refused = await post(secretary, `${base()}/sposta`, {
      allegato: moved,
      paziente: right,
      motivo: 'Di un altro paziente',
    });
    expect(refused.statusCode).toBe(403);

    const res = await post(doctor, `${base()}/sposta`, {
      allegato: moved,
      paziente: right,
      motivo: 'Referto di un altro paziente, arrivato con la posta',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ spostato: moved });

    // Nella cartella sbagliata: la traccia, con chi, quando e il motivo; nessun dato dell'altro.
    const left = await list(doctor);
    expect(left.allegati.map((a) => a.id)).not.toContain(moved);
    expect(left.tracce).toEqual([
      {
        id: expect.any(String),
        il: expect.any(String),
        da: expect.any(String),
        motivo: 'Referto di un altro paziente, arrivato con la posta',
      },
    ]);
    expect(JSON.stringify(left)).not.toMatch(/Rossi|esami del sangue/);
    expect(JSON.stringify(left)).not.toContain(right);
    const [trace] = await t.db
      .select()
      .from(attachmentTrace)
      .where(eq(attachmentTrace.patientId, wrong));
    expect(JSON.stringify(trace)).not.toMatch(/Rossi|esami del sangue/);
    expect(trace).toMatchObject({ therapyId: normal, itemKey: null, attachmentId: moved });
    expect((await get(doctor, `${base()}/${moved}`)).statusCode).toBe(404);
    const chronology = await itemAttachmentsForChronology(t.db, wrong, true);
    expect(chronology.map(({ a }) => a.id)).not.toContain(moved);
    const traces = await itemTracesForChronology(t.db, wrong, true);
    expect(traces.map(({ t: x }) => x.id)).toEqual([trace!.id]);
    // La segnalazione si è chiusa con lo spostamento.
    const [flag] = await t.db
      .select()
      .from(attachmentFlag)
      .where(eq(attachmentFlag.attachmentId, moved));
    expect(flag!.closedAt).not.toBeNull();

    // Nella cartella giusta: lo stesso allegato, con il nome, il file e lo storico, sulla voce del
    // farmaco della terapia (la sua chiave), con chi l'ha portato e quando.
    const [th] = await t.db.select().from(therapy).where(eq(therapy.id, normal));
    const [row] = await t.db.select().from(attachment).where(eq(attachment.id, moved));
    expect(row).toMatchObject({
      patientId: right,
      therapyId: null,
      itemKind: 'farmaco',
      itemKey: drugItemKey(th!),
      itemLabel: th!.drugName,
      filename: 'Referto Rossi Mario, esami del sangue.pdf',
      movedBy: s.users.titolare.id,
    });
    const [content] = await t.db
      .select()
      .from(attachmentContent)
      .where(eq(attachmentContent.attachmentId, moved));
    expect(Buffer.from(content!.content).equals(pdf('Referto di Rossi Mario.pdf'))).toBe(true);
    const history = await t.db
      .select()
      .from(changeHistory)
      .where(and(eq(changeHistory.tableName, 'attachment'), eq(changeHistory.rowId, moved)));
    expect(history.map((h) => h.operation)).toEqual(['INSERT', 'UPDATE', 'UPDATE']);
    const there = await list(
      doctor,
      `tipo=farmaco&chiave=${encodeURIComponent(drugItemKey(th!))}`,
      right,
    ).catch(() => null);
    // La voce si vede fra gli allegati se il paziente giusto ha quel farmaco; sempre in cronologia.
    if (there) expect(there.allegati.find((a) => a.id === moved)?.arrivato).toBeTruthy();
    const arrived = await itemAttachmentsForChronology(t.db, right, true);
    expect(arrived.map(({ a }) => a.id)).toContain(moved);
    const open = await get(doctor, `${base(right)}/${moved}`);
    expect(open.statusCode).toBe(200);
    expect(Buffer.from(open.rawPayload).equals(pdf('Referto di Rossi Mario.pdf'))).toBe(true);

    // Il registro tiene le due cartelle: in quella sbagliata con la traccia e la cartella giusta.
    const fromRows = (await logRows('allegato_spostato', wrong)).filter(
      (r) => (r.details as { allegato?: string }).allegato === moved,
    );
    expect(fromRows.map((r) => r.details)).toEqual([
      { allegato: moved, traccia: trace!.id, verso: right },
    ]);
    const toRows = (await logRows('allegato_spostato', right)).filter(
      (r) => (r.details as { allegato?: string }).allegato === moved,
    );
    expect(toRows.map((r) => r.details)).toEqual([
      { allegato: moved, da: wrong, voce: th!.drugName },
    ]);
    // Dalla cartella sbagliata non si ritrova più.
    const again = await post(doctor, `${base()}/sposta`, {
      allegato: moved,
      paziente: right,
      motivo: 'Di nuovo',
    });
    expect(again.statusCode).toBe(404);
  });

  it('il paziente giusto non è fra gli assistiti dello studio: il file si cancella, con la stessa traccia', async () => {
    const id = await add('Documento di chi non è assistito.pdf');
    const res = await post(doctor, `${base()}/sposta`, {
      allegato: id,
      fuoriDalloStudio: true,
      motivo: 'Di una persona che non è assistita dallo studio',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ cancellato: id });
    expect(await t.db.select().from(attachment).where(eq(attachment.id, id))).toEqual([]);
    expect(
      await t.db.select().from(attachmentContent).where(eq(attachmentContent.attachmentId, id)),
    ).toEqual([]);
    const left = await list(doctor);
    expect(left.tracce.map((x) => x.motivo)).toContain(
      'Di una persona che non è assistita dallo studio',
    );
    expect(JSON.stringify(left)).not.toContain('non è assistito.pdf');
    const rows = (await logRows('allegato_spostato', wrong)).filter(
      (r) => (r.details as { allegato?: string }).allegato === id,
    );
    expect(rows.map((r) => r.details)).toEqual([
      {
        allegato: id,
        traccia: expect.any(String),
        cancellato: 'non è fra gli assistiti dello studio',
      },
    ]);
  });

  it('richieste sbagliate e permessi: un paziente solo, non sé stesso, non in un archivio senza accesso; un allegato tolto no', async () => {
    const id = await add('Da non spostare.pdf');
    const ask = (body: object) =>
      post(doctor, `${base()}/sposta`, { allegato: id, motivo: 'Prova', ...body });
    expect((await ask({})).statusCode).toBe(400);
    expect((await ask({ paziente: right, fuoriDalloStudio: true })).statusCode).toBe(400);
    expect((await ask({ paziente: wrong })).statusCode).toBe(400);
    expect((await ask({ paziente: s.patients.collega[0] })).statusCode).toBe(403);
    expect(
      (await post(doctor, `${base()}/sposta`, { allegato: id, paziente: right, motivo: ' ' }))
        .statusCode,
    ).toBe(400);
    const [row] = await t.db.select().from(attachment).where(eq(attachment.id, id));
    expect(row!.patientId).toBe(wrong);
    expect(
      (await post(doctor, `${base()}/togli`, { allegati: [id], motivo: 'Doppio' })).statusCode,
    ).toBe(200);
    expect((await ask({ paziente: right })).statusCode).toBe(409);
    expect((await ask({ fuoriDalloStudio: true })).statusCode).toBe(409);
  });

  it('il database: senza la porta e la traccia l’allegato non cambia cartella e non si cancella; la traccia non cambia', async () => {
    const author = s.users.titolare.id;
    const id = await add('Protetto.pdf');
    const open = (tx: Parameters<Parameters<typeof withActor>[2]>[0]) =>
      tx.execute(sql`select set_config('app.attachment_move', ${id}, true)`);
    const move = { patientId: right, movedAt: new Date(), movedBy: author };
    // Senza la porta.
    await rejectsWith(
      withActor(t.db, author, (tx) => tx.update(attachment).set(move).where(eq(attachment.id, id))),
      /si cambiano solo il nome/,
    );
    await rejectsWith(
      withActor(t.db, author, (tx) =>
        tx.delete(attachmentContent).where(eq(attachmentContent.attachmentId, id)),
      ),
      /non si modificano e non si cancellano/,
    );
    await rejectsWith(
      withActor(t.db, author, (tx) => tx.delete(attachment).where(eq(attachment.id, id))),
      /non si cancellano/,
    );
    // Con la porta ma senza la traccia.
    await rejectsWith(
      withActor(t.db, author, async (tx) => {
        await open(tx);
        await tx.update(attachment).set(move).where(eq(attachment.id, id));
      }),
      /si cambiano solo il nome/,
    );
    await rejectsWith(
      withActor(t.db, author, async (tx) => {
        await open(tx);
        await tx.delete(attachmentContent).where(eq(attachmentContent.attachmentId, id));
      }),
      /non si modificano e non si cancellano/,
    );
    // Con la porta e la traccia: solo la cartella e la voce, in un'altra cartella, il contenuto
    // prima della riga.
    const withTrace = (
      work: (tx: Parameters<Parameters<typeof withActor>[2]>[0]) => Promise<unknown>,
    ) =>
      withActor(t.db, author, async (tx) => {
        await tx.insert(attachmentTrace).values({
          patientId: wrong,
          attachmentId: id,
          therapyId: normal,
          removedAt: new Date(),
          removedBy: author,
          removeReason: 'Prova',
        });
        await open(tx);
        await work(tx);
      });
    await rejectsWith(
      withTrace((tx) =>
        tx
          .update(attachment)
          .set({ ...move, filename: 'altro.pdf' })
          .where(eq(attachment.id, id)),
      ),
      /cambia solo la cartella e la voce/,
    );
    await rejectsWith(
      withTrace((tx) =>
        tx
          .update(attachment)
          .set({ ...move, patientId: wrong })
          .where(eq(attachment.id, id)),
      ),
      /nella cartella di un altro paziente/,
    );
    await rejectsWith(
      withTrace((tx) =>
        tx.update(attachment).set({ patientId: right }).where(eq(attachment.id, id)),
      ),
      /nella cartella di un altro paziente/,
    );
    await rejectsWith(
      withTrace((tx) => tx.delete(attachment).where(eq(attachment.id, id))),
      /non si cancellano/,
    );
    const [row] = await t.db.select().from(attachment).where(eq(attachment.id, id));
    expect(row!.patientId).toBe(wrong);
    // La traccia non cambia e non si cancella; la segnalazione si chiude una volta sola.
    const [trace] = await t.db.select().from(attachmentTrace).limit(1);
    await rejectsWith(
      withActor(t.db, author, (tx) =>
        tx
          .update(attachmentTrace)
          .set({ removeReason: 'Altro' })
          .where(eq(attachmentTrace.id, trace!.id)),
      ),
      /non cambia/,
    );
    await rejectsWith(
      withActor(t.db, author, (tx) =>
        tx.delete(attachmentTrace).where(eq(attachmentTrace.id, trace!.id)),
      ),
      /non si cancellano/,
    );
    const [closed] = await t.db
      .select()
      .from(attachmentFlag)
      .where(sql`${attachmentFlag.closedAt} is not null`)
      .limit(1);
    await rejectsWith(
      withActor(t.db, author, (tx) =>
        tx
          .update(attachmentFlag)
          .set({ closedAt: null, closedBy: null })
          .where(eq(attachmentFlag.id, closed!.id)),
      ),
      /si chiude, una volta sola/,
    );
  });
});
