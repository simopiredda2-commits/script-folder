import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, labLimit } from '../src/db/schema';
import { buildExport } from '../src/export/export';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Il limite di una scheda delle linee guida scelto dal medico per il paziente (D369, punto 2;
 * D374; D445): solo chi scrive in cartella lo sceglie o lo toglie, fra quelli della scheda; si
 * registra chi e quando; nulla si modifica o si cancella.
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

describe('Limite delle schede delle linee guida scelto dal medico (D445)', () => {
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

  const call = (cookie: string, method: 'GET' | 'POST', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, payload });
  const limits = () => `/api/pazienti/${s.richPatient}/limiti-esami`;
  const ldl = (fascia: string) => ({
    scheda: 'ldl-nota13',
    versione: 'determina-dg-26-2023',
    fascia,
  });
  const logged = async (action: 'limite_esame_scelto' | 'limite_esame_tolto', userId: string) =>
    (
      await t.db
        .select({ outcome: accessLog.outcome })
        .from(accessLog)
        .where(and(eq(accessLog.action, action), eq(accessLog.userId, userId)))
    ).map((r) => r.outcome);

  it('le schede si leggono con la sessione: cinque, con la pressione', async () => {
    const res = await call(secretary, 'GET', '/api/schede-linee-guida');
    expect(res.statusCode).toBe(200);
    const keys = (res.json() as { schede: { chiave: string }[] }).schede.map((c) => c.chiave);
    expect(keys).toContain('ldl-nota13');
    expect(keys).toContain('pressione-esh-2023');
    expect((await s.app.inject({ method: 'GET', url: '/api/schede-linee-guida' })).statusCode).toBe(
      401,
    );
  });

  it('il medico sceglie il limite; si legge con gli esami, con chi l’ha scelto', async () => {
    const res = await call(doctor, 'POST', limits(), ldl('alto'));
    expect(res.statusCode, res.body).toBe(201);
    const exams = (await call(doctor, 'GET', `/api/pazienti/${s.richPatient}/esami`)).json() as {
      limiti: {
        scheda: string;
        fascia: string;
        op: string;
        max: number;
        testo: string;
        sceltoDa: string;
        unita: string;
      }[];
    };
    expect(exams.limiti).toEqual([
      expect.objectContaining({
        scheda: 'ldl-nota13',
        fascia: 'alto',
        op: '<',
        max: 100,
        testo: '< 100 mg/dL',
        unita: 'mg/dL',
        sceltoDa: 'Dott.ssa Elena Marchi',
      }),
    ]);
    expect(await logged('limite_esame_scelto', s.users.titolare.id)).toEqual(['consentito']);
  });

  it('un’altra scelta toglie quella di prima, che resta con chi e quando', async () => {
    expect((await call(doctor, 'POST', limits(), ldl('moltoalto'))).statusCode).toBe(201);
    const rows = await t.db
      .select()
      .from(labLimit)
      .where(eq(labLimit.patientId, s.richPatient))
      .orderBy(labLimit.chosenAt);
    expect(rows.map((r) => [r.bandKey, r.endedBy !== null])).toEqual([
      ['alto', true],
      ['moltoalto', false],
    ]);
  });

  it('niente fasce senza limite, schede sconosciute o versioni vecchie', async () => {
    const egfr = { scheda: 'filtrato-kdigo-2024', versione: '2024', fascia: 'g5' };
    expect((await call(doctor, 'POST', limits(), egfr)).statusCode).toBe(422);
    const bp = { scheda: 'pressione-esh-2023', versione: '2023', fascia: 'ottimale' };
    expect((await call(doctor, 'POST', limits(), bp)).statusCode).toBe(422);
    const old = { ...ldl('alto'), versione: 'determina-vecchia' };
    expect((await call(doctor, 'POST', limits(), old)).statusCode).toBe(409);
  });

  it('la segreteria non sceglie e non toglie: respinta, e il tentativo resta nel registro', async () => {
    expect((await call(secretary, 'POST', limits(), ldl('alto'))).statusCode).toBe(403);
    expect((await call(secretary, 'POST', `${limits()}/ldl-nota13/togli`)).statusCode).toBe(403);
    expect(await logged('limite_esame_scelto', s.users.segreteria.id)).toEqual(['negato']);
    expect(await logged('limite_esame_tolto', s.users.segreteria.id)).toEqual(['negato']);
  });

  it('il medico toglie il limite: niente più limiti in vigore; togliere di nuovo è 404', async () => {
    const res = await call(doctor, 'POST', `${limits()}/ldl-nota13/togli`);
    expect(res.statusCode, res.body).toBe(200);
    const exams = (await call(doctor, 'GET', `/api/pazienti/${s.richPatient}/esami`)).json() as {
      limiti: unknown[];
    };
    expect(exams.limiti).toEqual([]);
    expect((await call(doctor, 'POST', `${limits()}/ldl-nota13/togli`)).statusCode).toBe(404);
  });

  it('il database non lascia cancellare, modificare o riaprire un limite, né due in vigore', async () => {
    const [row] = await t.db.select().from(labLimit).where(eq(labLimit.patientId, s.richPatient));
    await rejectsWith(t.db.delete(labLimit).where(eq(labLimit.id, row!.id)), /non si cancellano/);
    await rejectsWith(
      t.db.execute(
        sql`update lab_limit set ended_at = null, ended_by = null where id = ${row!.id}`,
      ),
      /Un limite tolto non cambia più/,
    );
    expect((await call(doctor, 'POST', limits(), ldl('medio'))).statusCode).toBe(201);
    const [active] = await t.db
      .select()
      .from(labLimit)
      .where(and(eq(labLimit.patientId, s.richPatient), sql`${labLimit.endedAt} is null`));
    await rejectsWith(
      t.db.update(labLimit).set({ label: '< 200 mg/dL' }).where(eq(labLimit.id, active!.id)),
      /non si modifica/,
    );
    await rejectsWith(
      t.db.insert(labLimit).values({
        patientId: s.richPatient,
        cardKey: 'ldl-nota13',
        cardVersion: 'x',
        bandKey: 'alto',
        operator: '<',
        high: '100',
        unit: 'mg/dL',
        label: '< 100 mg/dL',
        bandName: 'rischio alto',
        source: 'Nota 13',
        chosenBy: s.users.titolare.id,
      }),
      /lab_limit_active/,
    );
  });

  it('l’esportazione completa ha i limiti, anche quelli tolti', async () => {
    const doc = await buildExport(t.db, s.archives.titolare, new Date());
    const rows = doc.tabelle.lab_limit!;
    // «Rischio alto» e «rischio molto alto» tolti, «rischio medio» in vigore.
    expect(rows.map((r) => r.band_key).sort()).toEqual(['alto', 'medio', 'moltoalto']);
    expect(rows.some((r) => r.ended_at !== null)).toBe(true);
  });
});
