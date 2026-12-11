import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, changeHistory } from '../src/db/schema';
import { studioReportWords } from '../src/db/schema/studio-admin';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Le parole delle frasi del refertante (D473, D476): le scrive un medico titolare in Strumenti; il
 * programma non ne ha di sue. Le leggono tutti nello studio, perché le frasi si mostrano a chi
 * sceglie sul referto, segreteria compresa. Ogni scrittura e ogni tentativo negato nel registro.
 */
describe('parole delle frasi del refertante (D473)', () => {
  let t: TestDatabase;
  let s: Scenario;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const url = '/api/studio/frasi-refertante';
  const get = async (cookie: string) => {
    const res = await s.app.inject({ method: 'GET', url, headers: { cookie } });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{
      parole: string[];
      da: string | null;
      il: string | null;
      puoScrivere: boolean;
    }>();
  };
  const put = (cookie: string, payload: unknown) =>
    s.app.inject({ method: 'PUT', url, headers: { cookie }, payload: payload as object });

  it('all’inizio nessuna parola: il programma non ne propone', async () => {
    const secretary = await login(s, 'segreteria');
    expect(await get(secretary)).toEqual({ parole: [], da: null, il: null, puoScrivere: false });
    expect((await get(await login(s, 'titolare'))).puoScrivere).toBe(true);
  });

  it('le scrive un titolare: pulite, senza doppioni; le legge anche la segreteria', async () => {
    const doctor = await login(s, 'titolare');
    const res = await put(doctor, {
      parole: ['  Si  consiglia ', '', 'si consiglia', 'approfond', 'Rivalutazione'],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ parole: ['Si consiglia', 'approfond', 'Rivalutazione'] });
    const read = await get(await login(s, 'segreteria'));
    expect(read.parole).toEqual(['Si consiglia', 'approfond', 'Rivalutazione']);
    expect(read.da).toBe('Dott.ssa Elena Marchi');
    // Si cambiano tutte insieme; la storia tiene quelle di prima.
    expect((await put(doctor, { parole: ['approfond'] })).statusCode).toBe(200);
    expect((await get(doctor)).parole).toEqual(['approfond']);
    const history = await t.db
      .select()
      .from(changeHistory)
      .where(eq(changeHistory.tableName, 'studio_report_words'));
    expect(history.map((h) => h.operation).sort()).toEqual(['INSERT', 'UPDATE']);
    const done = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.action, 'amministrazione'), eq(accessLog.outcome, 'riuscito')));
    expect(done.map((l) => l.details).filter((d) => JSON.stringify(d).includes('frasi'))).toEqual([
      { area: 'frasi del refertante', azione: 'parole', parole: 3 },
      { area: 'frasi del refertante', azione: 'parole', parole: 1 },
    ]);
  });

  it('segreteria, sostituto e amministratore non le scrivono: 403, nel registro', async () => {
    for (const who of ['segreteria', 'sostituto', 'amministratore'] as const) {
      const res = await put(await login(s, who), { parole: ['urgente'] });
      expect(res.statusCode, who).toBe(403);
      expect(res.body).toMatch(/le scrivono i medici titolari/);
    }
    const denied = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.action, 'amministrazione'), eq(accessLog.outcome, 'negato')));
    expect(
      denied.filter((l) => JSON.stringify(l.details).includes('studio.report_words')),
    ).toHaveLength(3);
    expect((await get(await login(s, 'titolare'))).parole).toEqual(['approfond']);
  });

  it('i limiti: troppe, troppo lunghe, troppo corte, campi in più', async () => {
    const doctor = await login(s, 'titolare');
    const many = Array.from({ length: 101 }, (_, i) => `parola${i}`);
    const tooMany = await put(doctor, { parole: many });
    expect(tooMany.statusCode).toBe(400);
    expect(tooMany.body).toMatch(/Al più 100 parole/);
    const long = await put(doctor, { parole: ['x'.repeat(61)] });
    expect(long.statusCode).toBe(400);
    expect(long.body).toMatch(/Al più 60 caratteri/);
    const short = await put(doctor, { parole: ['ab'] });
    expect(short.statusCode).toBe(400);
    expect(short.body).toMatch(/Almeno 3 lettere/);
    expect((await put(doctor, { parole: ['urgente'], altro: 1 })).statusCode).toBe(400);
    expect((await get(doctor)).parole).toEqual(['approfond']);
  });

  it('nel database: non si cancellano, al più 100', async () => {
    await expect(
      t.db.delete(studioReportWords).where(eq(studioReportWords.studioId, s.studioId)),
    ).rejects.toThrow();
    await expect(
      t.db.execute(
        sql`update studio_report_words set words = array_fill('x'::text, array[101]) where studio_id = ${s.studioId}`,
      ),
    ).rejects.toThrow();
    await expect(t.db.execute(sql`truncate studio_report_words`)).rejects.toThrow();
  });
});
