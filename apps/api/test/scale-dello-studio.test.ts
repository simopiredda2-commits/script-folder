import { and, desc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, studioScale } from '../src/db/schema';
import { buildExport } from '../src/export/export';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';
import { studioDayFrom } from './helpers/dates';

interface Listed {
  id: string;
  chiave: string;
  versione: string;
  nome: string;
  fonte: string;
  voci: number;
  minimo: number;
  massimo: number;
  testo: string;
  autore: string;
  ritirataIl: string | null;
}

// Una scala inventata: nessun testo di una scala vera nel repository (D468).
const TESTO = `Scala di prova della passeggiata
Fonte: quaderno dello studio di prova, pagina 3

Uscire di casa
Da solo = 2
Con aiuto = 1
Non esce = 0

Salire le scale
Senza fatica = 2
Con il corrimano = 1
Non sale = 0`;

/**
 * Le scale dello studio (D468): le aggiunge un titolare, con la dichiarazione del diritto di
 * usarle; si compilano come quelle del catalogo; una versione nuova ritira la vecchia; si ritirano e
 * non si cancellano. Studio, medici e scala inventati.
 */
describe('scale dello studio (D468)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let substitute: string;
  let admin: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    substitute = await login(s, 'sostituto');
    admin = await login(s, 'amministratore');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (method: 'GET' | 'POST', url: string, cookie: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const list = async (cookie = doctor) => {
    const res = await req('GET', '/api/studio/scale', cookie);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ scale: Listed[]; puoScrivere: boolean }>();
  };
  const lastAdminLog = async () =>
    (
      await t.db
        .select()
        .from(accessLog)
        .where(and(eq(accessLog.action, 'amministrazione'), eq(accessLog.studioId, s.studioId)))
        .orderBy(desc(accessLog.at))
        .limit(1)
    )[0];
  const register = (chiave: string, versione: string, risposte: object, punteggio = '3') =>
    req('POST', `/api/pazienti/${s.richPatient}/voci`, doctor, {
      tipo: 'esame_obiettivo',
      data: studioDayFrom(s.clock.now(), 0),
      punteggio,
      modulo: { chiave, versione, risposte },
    });

  it('solo un titolare la aggiunge, con la dichiarazione; i tentativi negati vanno nel registro', async () => {
    expect((await list(substitute)).puoScrivere).toBe(false);
    expect((await list(admin)).puoScrivere).toBe(false);
    const denied = await req('POST', '/api/studio/scale', substitute, {
      testo: TESTO,
      dichiarazione: true,
    });
    expect(denied.statusCode).toBe(403);
    expect((await lastAdminLog())?.outcome).toBe('negato');
    const noDecl = await req('POST', '/api/studio/scale', doctor, { testo: TESTO });
    expect(noDecl.statusCode).toBe(400);
    expect(noDecl.json<{ errore: string }>().errore).toMatch(/diritto di usare la scala/);
    const bad = await req('POST', '/api/studio/scale', doctor, {
      testo: 'Scala senza fonte\nVoce\nSì = 1',
      dichiarazione: true,
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json<{ errore: string }>().errore).toMatch(/Manca la fonte/);
  });

  it('aggiunta, si compila come le scale del catalogo, senza somma', async () => {
    const res = await req('POST', '/api/studio/scale', doctor, {
      testo: TESTO,
      dichiarazione: true,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      chiave: 'studio-scala-di-prova-della-passeggiata',
      versione: 'v1',
    });
    const log = await lastAdminLog();
    expect(log?.outcome).toBe('riuscito');
    expect(log?.details).toMatchObject({ area: 'scale dello studio', azione: 'aggiunta' });
    const [one] = (await list()).scale;
    expect(one).toMatchObject({ nome: 'Scala di prova della passeggiata', voci: 2, minimo: 0 });
    expect(one!.massimo).toBe(4);

    const catalog = await req('GET', '/api/scale', doctor);
    expect(catalog.json<{ scale: { chiave: string }[] }>().scale.map((x) => x.chiave)).toContain(
      'studio-scala-di-prova-della-passeggiata',
    );
    const full = await req('GET', '/api/scale/studio-scala-di-prova-della-passeggiata/v1', doctor);
    expect(full.json()).toMatchObject({
      scala: {
        fonti: [],
        dello_studio: { fonte: 'quaderno dello studio di prova, pagina 3' },
        voci: [{ chiave: 'v1', testo: 'Uscire di casa' }, { chiave: 'v2' }],
      },
    });
    // Il totale lo scrive il medico: 3 non è la somma delle risposte (2 + 0), e va bene.
    const ok = await register('studio-scala-di-prova-della-passeggiata', 'v1', {
      v1: 'r1',
      v2: 'r3',
    });
    expect(ok.statusCode, ok.body).toBe(201);
    const tooHigh = await register(
      'studio-scala-di-prova-della-passeggiata',
      'v1',
      { v1: 'r1', v2: 'r3' },
      '5',
    );
    expect(tooHigh.statusCode).toBe(400);
  });

  it('un nome già in uso vuole una versione nuova, che ritira la vecchia', async () => {
    const again = await req('POST', '/api/studio/scale', doctor, {
      testo: TESTO,
      dichiarazione: true,
    });
    expect(again.statusCode).toBe(409);
    const [v1] = (await list()).scale;
    const v2 = await req('POST', '/api/studio/scale', doctor, {
      testo: TESTO.replace('Non sale = 0', 'Non sale = 0\nCon due persone = 0'),
      dichiarazione: true,
      sostituisce: v1!.id,
    });
    expect(v2.statusCode, v2.body).toBe(200);
    expect(v2.json()).toMatchObject({ versione: 'v2' });
    const all = (await list()).scale;
    expect(all.map((x) => [x.versione, x.ritirataIl === null])).toEqual([
      ['v2', true],
      ['v1', false],
    ]);
    // La versione ritirata non si compila più; la nuova sì.
    const old = await register('studio-scala-di-prova-della-passeggiata', 'v1', {
      v1: 'r1',
      v2: 'r3',
    });
    expect(old.statusCode).toBe(400);
    const now = await register('studio-scala-di-prova-della-passeggiata', 'v2', {
      v1: 'r1',
      v2: 'r4',
    });
    expect(now.statusCode, now.body).toBe(201);
  });

  it('si ritira e non si cancella né si cambia; l’esportazione ha tutte le versioni', async () => {
    const [current] = (await list()).scale;
    const res = await req('POST', `/api/studio/scale/${current!.id}/ritira`, doctor);
    expect(res.statusCode, res.body).toBe(200);
    expect((await lastAdminLog())?.details).toMatchObject({ azione: 'ritiro' });
    expect((await req('POST', `/api/studio/scale/${current!.id}/ritira`, doctor)).statusCode).toBe(
      409,
    );
    const catalog = await req('GET', '/api/scale', doctor);
    expect(JSON.stringify(catalog.json())).not.toContain('studio-scala-di-prova');
    await expect(
      t.db.execute(sql`delete from studio_scale where id = ${current!.id}`),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/non si cancella/) } });
    await expect(
      t.db.update(studioScale).set({ name: 'Altro' }).where(eq(studioScale.id, current!.id)),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/non cambia più/) } });

    const exported = await buildExport(t.db, s.archives.titolare, s.clock.now());
    const rows = exported.tabelle.studio_scale as { version: number }[];
    expect(rows?.map((r) => r.version)).toEqual([1, 2]);
  });
});
