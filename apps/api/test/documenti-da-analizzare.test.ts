import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, attachmentReview, changeHistory, therapy } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Il documento messo sulla voce (D472): chi allega, la segreteria o il medico, sceglie se resta da
 * analizzare dal medico o si chiude con i dati in cartella; il programma non sceglie. Il segno lo
 * toglie solo un medico, con una scelta; aprire il file non basta. Chi, che cosa e quando, nel
 * registro e nella storia; la scelta segue il documento spostato nella cartella giusta (D397).
 */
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

const file = (nome: string) => ({
  nome,
  tipo: 'application/pdf',
  contenuto: Buffer.from(`%PDF-1.4\n% ${nome}\n%%EOF\n`).toString('base64'),
});

interface Listing {
  allegati: {
    id: string;
    nome: string;
    scelta: {
      strada: 'medico' | 'cartella';
      da: string | null;
      chiuso: { esito: string; da: string | null } | null;
    } | null;
  }[];
}
interface Today {
  code: {
    documentiDaAnalizzare:
      | {
          allegatoId: string;
          documento: string;
          voce: string | null;
          pazienteId: string;
          collegamento: object | null;
        }[]
      | null;
  };
}

describe('documenti da analizzare dal medico (D472)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let patientId: string;
  let other: string;
  let normal: string;
  let forDoctor: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    patientId = s.richPatient;
    other = s.patients.titolare.find((p) => p !== patientId)!;
    const therapies = await t.db.select().from(therapy).where(eq(therapy.patientId, patientId));
    normal = therapies.find((x) => !x.reserved)!.id;
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const base = (patient = patientId) => `/api/pazienti/${patient}/allegati-voce`;
  const post = (cookie: string, url: string, payload: unknown) =>
    s.app.inject({ method: 'POST', url, headers: { cookie }, payload: payload as object });
  const list = async (cookie: string, patient = patientId) => {
    const res = await s.app.inject({
      method: 'GET',
      url: `${base(patient)}?terapia=${normal}`,
      headers: { cookie },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Listing>().allegati;
  };
  const today = async (cookie: string) =>
    (await s.app.inject({ method: 'GET', url: '/api/oggi', headers: { cookie } })).json<Today>()
      .code.documentiDaAnalizzare;
  const logs = (action: string) =>
    t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.action, action), eq(accessLog.studioId, s.studioId)));

  it('senza la scelta il documento non si allega; il programma non ne propone una', async () => {
    const none = await post(secretary, base(), { terapia: normal, file: file('Senza scelta.pdf') });
    expect(none.statusCode).toBe(400);
    expect(none.body).toMatch(/da analizzare dal medico o si chiude con i dati in cartella/);
    const wrong = await post(secretary, base(), {
      terapia: normal,
      file: file('Scelta sbagliata.pdf'),
      scelta: 'forse',
    });
    expect(wrong.statusCode).toBe(400);
    expect(await list(doctor)).toEqual([]);
  });

  it('la segreteria lo lascia da analizzare: «Oggi» del medico lo mostra, il registro dice chi', async () => {
    const res = await post(secretary, base(), {
      terapia: normal,
      file: file('Referto del cardiologo.pdf'),
      scelta: 'medico',
    });
    expect(res.statusCode, res.body).toBe(201);
    forDoctor = res.json<{ id: string }>().id;
    const [row] = await list(secretary);
    expect(row).toMatchObject({
      id: forDoctor,
      scelta: { strada: 'medico', da: 'Lucia Bassi', chiuso: null },
    });
    const listed = await today(doctor);
    expect(listed).toEqual([
      expect.objectContaining({
        allegatoId: forDoctor,
        documento: 'Referto del cardiologo.pdf',
        pazienteId: patientId,
        collegamento: { terapia: normal },
      }),
    ]);
    // La segreteria non toglie il segno, e in «Oggi» non ha l'elenco: lo toglie il medico.
    expect(await today(secretary)).toBeNull();
    const chosen = await logs('documento_da_analizzare');
    expect(
      chosen.map((l) => [l.userId, l.patientId, (l.details as { allegato: string }).allegato]),
    ).toEqual([[s.users.segreteria.id, patientId, forDoctor]]);
  });

  it('il segno lo toglie solo il medico, con una scelta e una volta sola', async () => {
    const close = (cookie: string, esito: string, allegato = forDoctor) =>
      post(cookie, `${base()}/analizzato`, { allegato, esito });
    expect((await close(secretary, 'analizzato')).statusCode).toBe(403);
    expect((await close(doctor, 'visto')).statusCode).toBe(400);
    // Aprire il file non basta.
    const opened = await s.app.inject({
      method: 'GET',
      url: `${base()}/${forDoctor}`,
      headers: { cookie: doctor },
    });
    expect(opened.statusCode).toBe(200);
    expect(await today(doctor)).toHaveLength(1);
    const ok = await close(doctor, 'analizzato');
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await close(doctor, 'cartella')).statusCode).toBe(409);
    expect((await list(doctor)).find((a) => a.id === forDoctor)!.scelta).toMatchObject({
      strada: 'medico',
      chiuso: { esito: 'analizzato', da: 'Dott.ssa Elena Marchi' },
    });
    expect(await today(doctor)).toEqual([]);
    const closed = await logs('documento_analizzato');
    expect(
      closed
        .filter((l) => l.outcome === 'riuscito')
        .map((l) => (l.details as { esito: string }).esito),
    ).toEqual(['analizzato']);
    // Chiuso con i dati in cartella: non c'è un segno da togliere.
    const inRecord = await post(doctor, base(), {
      terapia: normal,
      file: file('Esami già registrati.pdf'),
      scelta: 'cartella',
    });
    expect(inRecord.statusCode).toBe(201);
    const id = inRecord.json<{ id: string }>().id;
    expect((await close(doctor, 'analizzato', id)).statusCode).toBe(409);
    expect((await list(doctor)).find((a) => a.id === id)!.scelta).toMatchObject({
      strada: 'cartella',
      chiuso: null,
    });
    expect((await logs('documento_chiuso_in_cartella')).map((l) => l.userId)).toEqual([
      s.users.titolare.id,
    ]);
  });

  it('nel database: la scelta non cambia e non si cancella; si chiude una volta sola; storia', async () => {
    const [row] = await t.db
      .select()
      .from(attachmentReview)
      .where(eq(attachmentReview.attachmentId, forDoctor));
    await rejectsWith(
      withActor(t.db, s.users.titolare.id, (tx) =>
        tx
          .update(attachmentReview)
          .set({ route: 'data_in_record' })
          .where(eq(attachmentReview.id, row!.id)),
      ),
      /una volta sola/,
    );
    await rejectsWith(
      withActor(t.db, s.users.titolare.id, (tx) =>
        tx
          .update(attachmentReview)
          .set({ patientId: other })
          .where(eq(attachmentReview.id, row!.id)),
      ),
      /solo con il documento/,
    );
    await rejectsWith(
      withActor(t.db, s.users.titolare.id, (tx) =>
        tx.delete(attachmentReview).where(eq(attachmentReview.id, row!.id)),
      ),
      /non si cancellano/,
    );
    await rejectsWith(t.db.execute(sql`truncate attachment_review`), /non si cancellano/);
    // Nasce solo sul documento della stessa cartella.
    await rejectsWith(
      withActor(t.db, s.users.titolare.id, (tx) =>
        tx.insert(attachmentReview).values({
          patientId: other,
          attachmentId: forDoctor,
          route: 'for_doctor',
          chosenAt: new Date(),
          chosenBy: s.users.titolare.id,
        }),
      ),
      /stessa cartella/,
    );
    const history = await t.db
      .select()
      .from(changeHistory)
      .where(
        and(eq(changeHistory.tableName, 'attachment_review'), eq(changeHistory.rowId, row!.id)),
      );
    expect(history.map((h) => h.operation)).toEqual(['INSERT', 'UPDATE']);
  });

  it('la scelta segue il documento spostato nella cartella giusta', async () => {
    const res = await post(secretary, base(), {
      terapia: normal,
      file: file('Del paziente sbagliato.pdf'),
      scelta: 'medico',
    });
    const id = res.json<{ id: string }>().id;
    const moved = await post(doctor, `${base()}/sposta`, {
      allegato: id,
      motivo: 'Di un altro paziente',
      paziente: other,
    });
    expect(moved.statusCode, moved.body).toBe(200);
    const [row] = await t.db
      .select()
      .from(attachmentReview)
      .where(eq(attachmentReview.attachmentId, id));
    expect(row).toMatchObject({ patientId: other, route: 'for_doctor', closedAt: null });
    expect((await today(doctor))!.map((d) => [d.allegatoId, d.pazienteId])).toEqual([[id, other]]);
  });
});
