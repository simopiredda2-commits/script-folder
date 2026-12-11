import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BACKUP_RETENTION_DAYS,
  backupsClearFrom,
  classify,
  contractTerms,
  eraseStudio,
  loadSchemaGraph,
  planErasure,
  rewriteTables,
  tablesToRewrite,
} from '../src/admin/studio-erasure';
import { logAccess } from '../src/audit/access-log';
import {
  checkRestoredDatabase,
  inSnapshot,
  readFingerprint,
  restoreProblems,
} from '../src/backup/restore-check';
import { createPool } from '../src/db/client';
import { doctorProfile, patient } from '../src/db/schema';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

describe('termini del contratto e dei salvataggi (D408)', () => {
  it('si cancella dal 31° giorno dopo la fine del contratto, entro il 60°', () => {
    expect(contractTerms('2026-01-31')).toEqual({ from: '2026-03-03', by: '2026-04-01' });
    expect(contractTerms('2026-12-31')).toEqual({ from: '2027-01-31', by: '2027-03-01' });
  });

  it('il giorno da cui nessun salvataggio ha più i dati: 33 giorni, ora di Roma', () => {
    expect(backupsClearFrom(new Date('2026-12-08T20:00:00Z'))).toBe('2027-01-10');
    // Alle 23:50 di Roma il giornale si archivia il giorno dopo.
    expect(backupsClearFrom(new Date('2026-12-08T22:50:00Z'))).toBe('2027-01-11');
  });

  it('i giorni di conservazione sono quelli della pulizia dei salvataggi (D407)', () => {
    const script = readFileSync(
      new URL('../../../deploy/salvataggi/pulizia', import.meta.url),
      'utf8',
    );
    expect(script).toContain(`giorni=\${MMG_CONSERVAZIONE_GIORNI:-${BACKUP_RETENTION_DAYS}}`);
    expect(script).toContain('--min-age "$((giorni + 1))d" "$MMG_REMOTO/giornale"');
  });
});

/**
 * Due studi nella stessa AFT (D161): il collega dello studio B consulta un paziente dello studio A
 * e ci registra un'attività. Si cancella prima B, che resta come traccia nei registri di A, poi A,
 * che non lascia niente; infine ciò che restava di B. Pazienti e medici inventati.
 */
describe('cancellazione dei dati di uno studio alla fine del contratto (D408)', () => {
  let t: TestDatabase;
  let a: Scenario;
  let b: Scenario;
  let pool: pg.Pool;
  const cookies = { aTitolare: '', aSegreteria: '', bTitolare: '' };
  const ids: Record<'a' | 'b', { studio: string; users: string[]; patients: string[] }> = {
    a: { studio: '', users: [], patients: [] },
    b: { studio: '', users: [], patients: [] },
  };
  let bDoctorName = '';
  let aRowNamingB = '';

  const req = (
    s: Scenario,
    cookie: string,
    method: 'GET' | 'POST',
    url: string,
    payload?: object,
  ) => s.app.inject({ method, url, headers: { cookie }, payload });

  /** Le righe che nominano lo studio, i suoi utenti o i suoi pazienti, per tabella e colonna. */
  const leftovers = async (of: { studio: string; users: string[]; patients: string[] }) => {
    const c = await pool.connect();
    try {
      const g = await loadSchemaGraph(c);
      const lists: Record<string, string[]> = {
        studio: [of.studio],
        app_user: of.users,
        patient: of.patients,
      };
      const out: Record<string, number> = {};
      const count = async (table: string, column: string, list: string[]) => {
        const r = await c.query<{ n: number }>(
          `select count(*)::int as n from "${table}" where "${column}" = any($1::uuid[])`,
          [list],
        );
        return r.rows[0]!.n;
      };
      for (const fk of g.fks) {
        const list = lists[fk.parent];
        if (!list) continue;
        const n = await count(fk.child, fk.column, list);
        if (n > 0) out[`${fk.child}.${fk.column}`] = n;
      }
      for (const [table, list] of Object.entries(lists)) {
        const n = await count(table, 'id', list);
        if (n > 0) out[table] = n;
      }
      return out;
    } finally {
      c.release();
    }
  };

  /**
   * Il servizio è fermo: i collegamenti dei programmi delle prove si chiudono (si riaprono da soli).
   * pg_terminate_backend non aspetta: il collegamento chiuso resta nell'elenco finché il suo processo
   * non è uscito, e sotto il carico di tutte le prove la cancellazione lo contava ancora (prove
   * complete dell'8/12/2026). Si chiude e si riguarda finché non ne resta nessuno.
   */
  const stopOthers = async () => {
    for (let i = 0; i < 200; i += 1) {
      const r = await pool.query<{ n: number }>(
        `select count(pg_terminate_backend(pid))::int as n from pg_stat_activity
         where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'`,
      );
      if (r.rows[0]!.n === 0) return;
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error('Gli altri collegamenti al database restano aperti.');
  };

  const chainBroken = async () =>
    (await pool.query<{ b: string | null }>('select mmg_access_log_verify()::text as b')).rows[0]!
      .b;

  const filenodes = async (tables: string[]) =>
    Object.fromEntries(
      (
        await pool.query<{ t: string; n: string }>(
          'select t, pg_relation_filenode(t)::text as n from unnest($1::text[]) t',
          [tables],
        )
      ).rows.map((r) => [r.t, r.n]),
    );

  beforeAll(async () => {
    t = await createTestDatabase();
    a = await createScenario(t.db, { name: 'Studio A di prova' });
    b = await createScenario(t.db, { name: 'Studio B di prova' });
    pool = createPool(t.url, { max: 1 });
    await t.db
      .update(doctorProfile)
      .set({ regionalCode: 'MMG-PROVA-B1' })
      .where(eq(doctorProfile.userId, b.users.titolare.id));
    await t.db
      .update(doctorProfile)
      .set({ regionalCode: 'MMG-PROVA-B2' })
      .where(eq(doctorProfile.userId, b.users.collega.id));
    cookies.aTitolare = await login(a, 'titolare');
    cookies.aSegreteria = await login(a, 'segreteria');
    cookies.bTitolare = await login(b, 'titolare');
    for (const [k, s] of [
      ['a', a],
      ['b', b],
    ] as const) {
      ids[k].studio = s.studioId;
      ids[k].users = (
        await pool.query<{ id: string }>('select id from app_user where studio_id = $1', [
          s.studioId,
        ])
      ).rows.map((r) => r.id);
      ids[k].patients = (
        await t.db.select({ id: patient.id }).from(patient).where(eq(patient.studioId, s.studioId))
      ).map((r) => r.id);
    }
    bDoctorName = (
      await pool.query<{ n: string }>('select display_name as n from app_user where id = $1', [
        b.users.titolare.id,
      ])
    ).rows[0]!.n;

    // L'AFT: A la crea e invita il titolare di B, che accetta; A condivide, il paziente consente.
    const created = await req(a, cookies.aTitolare, 'POST', '/api/aft', { nome: 'AFT di prova' });
    expect(created.statusCode, created.body).toBe(201);
    const aftId = created.json<{ id: string }>().id;
    const invited = await req(a, cookies.aTitolare, 'POST', `/api/aft/${aftId}/inviti`, {
      codiceRegionale: 'MMG-PROVA-B1',
    });
    expect(invited.statusCode, invited.body).toBe(201);
    const pending = (await req(b, cookies.bTitolare, 'GET', '/api/aft')).json<{
      inviti: { id: string }[];
    }>();
    const accepted = await req(
      b,
      cookies.bTitolare,
      'POST',
      `/api/aft/inviti/${pending.inviti[0]!.id}/accetta`,
    );
    expect(accepted.statusCode, accepted.body).toBe(200);
    const shared = await req(a, cookies.aTitolare, 'POST', `/api/aft/${aftId}/condivisione`, {
      condivide: true,
    });
    expect(shared.statusCode, shared.body).toBe(200);
    const consent = await req(
      a,
      cookies.aSegreteria,
      'POST',
      `/api/pazienti/${a.richPatient}/consensi`,
      { tipo: 'aft_condivisione', stato: 'dato', data: '2026-11-18' },
    );
    expect(consent.statusCode, consent.body).toBe(201);
    const [p] = await t.db.select().from(patient).where(eq(patient.id, a.richPatient));
    // Gli orologi dei due scenari avanzano a ogni accesso: B si allinea ad A, perché l'AFT creata
    // da A valga già anche per B.
    const lag = a.clock.now().getTime() - b.clock.now().getTime();
    if (lag > 0) b.clock.advance(lag);
    const consulted = await req(b, cookies.bTitolare, 'POST', '/api/aft/consultazione', {
      codiceFiscale: p!.fiscalCode,
      motivo: 'Visita nell’ambulatorio serale dell’AFT',
    });
    expect(consulted.statusCode, consulted.body).toBe(200);
    const done = await req(b, cookies.bTitolare, 'POST', '/api/aft/attivita', {
      codiceFiscale: p!.fiscalCode,
      tipologia: 'ambulatorio',
      esito: 'Controllo pressorio di prova nella norma',
    });
    expect(done.statusCode, done.body).toBe(201);
    // La chat interna (D479): A entra per primo e scrive nell'AFT, collegando il paziente che ha
    // dato il consenso, nello studio e nella conversazione a due con B; B risponde nell'AFT e a due,
    // e scrive nel suo studio con un allegato. Cancellato B, restano solo i messaggi di A.
    const chatOf = async (s: Scenario, cookie: string) =>
      (await req(s, cookie, 'GET', '/api/chat')).json<{
        conversazioni: { id: string; ambito: string }[];
      }>().conversazioni;
    const write = async (s: Scenario, cookie: string, id: string, body: object) => {
      const w = await req(s, cookie, 'POST', `/api/chat/${id}/messaggi`, body);
      expect(w.statusCode, w.body).toBe(201);
    };
    const chatA = await chatOf(a, cookies.aTitolare);
    const aftChat = chatA.find((x) => x.ambito === 'aft')!.id;
    await write(a, cookies.aTitolare, aftChat, {
      testo: 'Messaggio di A nell’AFT',
      pazienteId: a.richPatient,
    });
    await write(a, cookies.aTitolare, chatA.find((x) => x.ambito === 'studio')!.id, {
      testo: 'Riunione di A',
    });
    const pair = await req(a, cookies.aTitolare, 'POST', '/api/chat/diretta', {
      ambito: 'aft',
      utenteId: b.users.titolare.id,
    });
    expect(pair.statusCode, pair.body).toBe(200);
    const pairId = pair.json<{ id: string }>().id;
    await write(a, cookies.aTitolare, pairId, { testo: 'Ciao da A' });
    const chatB = await chatOf(b, cookies.bTitolare);
    await write(b, cookies.bTitolare, aftChat, { testo: 'Messaggio di B nell’AFT' });
    await write(b, cookies.bTitolare, pairId, { testo: 'Ciao da B' });
    await write(b, cookies.bTitolare, chatB.find((x) => x.ambito === 'studio')!.id, {
      testo: 'Riunione di B',
      allegati: [
        {
          nome: 'ordine.pdf',
          tipo: 'application/pdf',
          contenuto: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'),
        },
      ],
    });
    // Una riga del registro di A che nomina il titolare di B senza un paziente: è di A, e resta.
    await logAccess(t.db, {
      studioId: ids.a.studio,
      userId: b.users.titolare.id,
      action: 'impostazioni_aft',
      outcome: 'riuscito',
      details: { prova: 'riga del registro di A' },
    });
    aRowNamingB = (
      await pool.query<{ id: string }>(
        "select id::text from access_log where details ->> 'prova' = 'riga del registro di A'",
      )
    ).rows[0]!.id;
  });
  afterAll(async () => {
    await pool?.end();
    await a?.app.close();
    await b?.app.close();
    await t?.drop();
  });

  it('ogni tabella ha una regola per la cancellazione, e le chiavi esterne non hanno cicli', async () => {
    const c = await pool.connect();
    try {
      const plan = classify(await loadSchemaGraph(c));
      expect(plan.unclassified).toEqual([]);
      expect(plan.order[0]).toBe('studio');
      expect(plan.order).toContain('patient');
      // Il registro degli accessi e la storia delle modifiche si trattano a parte.
      expect(plan.order).not.toContain('access_log');
      expect(plan.order).not.toContain('change_history');
    } finally {
      c.release();
    }
  });

  it('il piano non cambia niente; con il servizio acceso non si cancella', async () => {
    const before = await inSnapshot(pool, readFingerprint);
    const plan = await planErasure(pool, ids.b.studio);
    expect(await inSnapshot(pool, readFingerprint)).toEqual(before);
    expect(plan.tables.find((x) => x.table === 'patient')?.rows).toBe(ids.b.patients.length);
    expect(plan.tables.find((x) => x.table === 'app_user')?.rows).toBe(ids.b.users.length - 1);
    // Il titolare di B è nei registri di A: l'attività dell'AFT e la consultazione.
    expect(plan.traces).toEqual([
      {
        id: b.users.titolare.id,
        displayName: bDoctorName,
        referencedBy: ['access_log', 'aft_activity'],
      },
    ]);
    expect(plan.studioTrace).toBe(true);
    // I programmi delle prove hanno collegamenti aperti, come il servizio acceso.
    await a.app.inject({ method: 'GET', url: '/api/aft', headers: { cookie: cookies.aTitolare } });
    await expect(
      eraseStudio(pool, {
        studioId: ids.b.studio,
        expectedTotal: plan.total,
        contractEnd: '2026-10-01',
      }),
    ).rejects.toThrow(/altri \d+ collegamenti al database: si cancella con il servizio fermo/);
    await stopOthers();
    await expect(
      eraseStudio(pool, {
        studioId: ids.b.studio,
        expectedTotal: plan.total + 1,
        contractEnd: '2026-10-01',
      }),
    ).rejects.toThrow(`Le righe da cancellare sono ${plan.total}, non ${plan.total + 1}`);
    expect(await inSnapshot(pool, readFingerprint)).toEqual(before);
  });

  it('cancella lo studio del collega: di B restano solo il nome e il medico nominato nei registri di A', async () => {
    const plan = await planErasure(pool, ids.b.studio);
    const tables = tablesToRewrite(plan);
    expect(tables).toEqual(expect.arrayContaining(['access_log', 'app_user', 'patient', 'studio']));
    const before = await filenodes(tables);
    await stopOthers();
    const r = await eraseStudio(pool, {
      studioId: ids.b.studio,
      expectedTotal: plan.total,
      contractEnd: '2026-10-01',
    });
    expect(r.plan).toEqual(plan);
    await rewriteTables(pool, tables);
    const after = await filenodes(tables);
    for (const table of tables) expect(after[table], table).not.toBe(before[table]);

    expect(await chainBroken()).toBeNull();
    expect(
      restoreProblems(await checkRestoredDatabase(pool, { encryptionKey: a.encryptionKey })),
    ).toEqual([]);
    const event = await pool.query<{ details: Record<string, unknown>; studio_id: string | null }>(
      'select details, studio_id from access_log where seq = $1',
      [r.event.seq],
    );
    expect(event.rows[0]).toMatchObject({
      studio_id: null,
      details: {
        studio: ids.b.studio,
        contratto_finito_il: '2026-10-01',
        righe_cancellate: plan.accessLog,
      },
    });

    // Restano lo studio, con il solo nome, e il titolare, senza credenziali; i registri di A lo nominano.
    const left = await leftovers(ids.b);
    expect(Object.keys(left).sort()).toEqual(
      [
        'access_log.user_id',
        'aft_activity.doctor_user_id',
        'app_user',
        'app_user.studio_id',
        'studio',
      ].sort(),
    );
    expect(left.app_user).toBe(1);
    const trace = (await pool.query('select * from app_user where id = $1', [b.users.titolare.id]))
      .rows[0] as Record<string, unknown>;
    expect(trace).toMatchObject({
      username: `cancellato-${b.users.titolare.id}`,
      display_name: bDoctorName,
      email: null,
      password_hash: '',
      status: 'suspended',
      totp_secret_enc: null,
      identity_fiscal_code: null,
    });
    // Il medico curante di A vede ancora chi ha fatto che cosa sui suoi pazienti.
    const list = (await req(a, cookies.aTitolare, 'GET', '/api/aft/attivita')).json<{
      attivita: { medico: string; esito: string }[];
    }>();
    expect(list.attivita).toEqual([
      expect.objectContaining({
        medico: bDoctorName,
        esito: 'Controllo pressorio di prova nella norma',
      }),
    ]);
    const own = (
      await req(a, cookies.aTitolare, 'GET', `/api/pazienti/${a.richPatient}/consultazioni-aft`)
    ).json<{ consultazioni: { studio: string }[] }>();
    expect(own.consultazioni.map((x) => x.studio)).toContain('Studio B di prova');
    const kept = await pool.query(
      'select studio_id, user_id, action from access_log where id = $1',
      [aRowNamingB],
    );
    expect(kept.rows).toEqual([
      { studio_id: ids.a.studio, user_id: b.users.titolare.id, action: 'impostazioni_aft' },
    ]);
    // La chat: di B non resta niente; i messaggi di A restano, nell'AFT e nella conversazione a due.
    const chat = await pool.query<{ body: string }>('select body from chat_message order by body');
    expect(chat.rows.map((x) => x.body)).toEqual([
      'Ciao da A',
      'Messaggio di A nell’AFT',
      'Riunione di A',
    ]);
    expect(
      (await pool.query('select 1 from chat_conversation where studio_id = $1', [ids.b.studio]))
        .rowCount,
    ).toBe(0);
    expect((await pool.query('select 1 from chat_attachment')).rowCount).toBe(0);
    // Un secondo piano non trova niente da cancellare.
    expect((await planErasure(pool, ids.b.studio)).total).toBe(0);
  });

  it('la catena rivela una riga svuotata ritoccata e un evento con un numero sbagliato', async () => {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query('alter table access_log disable trigger user');
      const erased = await c.query<{ seq: string; erased_by: string }>(
        'select seq, erased_by from access_log where erased_by is not null order by seq limit 1',
      );
      const seq = erased.rows[0]!.seq;
      await c.query('savepoint s');
      await c.query("update access_log set action = 'consultazione' where seq = $1", [seq]);
      expect((await c.query('select mmg_access_log_verify()::text as b')).rows[0].b).toBe(seq);
      await c.query('rollback to savepoint s');
      await c.query(
        `update access_log set details = jsonb_set(details, '{righe_cancellate}', '1')
         where seq = $1`,
        [erased.rows[0]!.erased_by],
      );
      expect((await c.query('select mmg_access_log_verify()::text as b')).rows[0].b).toBe(
        erased.rows[0]!.erased_by,
      );
    } finally {
      await c.query('rollback');
      c.release();
    }
    expect(await chainBroken()).toBeNull();
  });

  it('cancella lo studio che ha creato l’AFT: non resta niente, e B non ha più riferimenti', async () => {
    const plan = await planErasure(pool, ids.a.studio);
    expect(plan.traces).toEqual([]);
    expect(plan.studioTrace).toBe(false);
    expect(plan.tables.map((x) => x.table)).toEqual(
      expect.arrayContaining(['aft', 'aft_activity', 'aft_member', 'patient', 'studio']),
    );
    await stopOthers();
    const r = await eraseStudio(pool, {
      studioId: ids.a.studio,
      expectedTotal: plan.total,
      contractEnd: '2026-10-01',
    });
    await rewriteTables(pool, tablesToRewrite(r.plan));
    expect(await leftovers(ids.a)).toEqual({});
    expect((await pool.query('select 1 from chat_conversation')).rowCount).toBe(0);
    expect(await chainBroken()).toBeNull();
    expect(
      restoreProblems(await checkRestoredDatabase(pool, { encryptionKey: a.encryptionKey })),
    ).toEqual([]);

    // Ciò che restava di B ora non è più nominato da nessuno: si finisce di cancellare.
    const rest = await planErasure(pool, ids.b.studio);
    expect(rest.tables).toEqual([
      { table: 'studio', rows: 1 },
      { table: 'app_user', rows: 1 },
    ]);
    expect(rest.traces).toEqual([]);
    await stopOthers();
    await eraseStudio(pool, {
      studioId: ids.b.studio,
      expectedTotal: rest.total,
      contractEnd: '2026-10-01',
    });
    expect(await leftovers(ids.b)).toEqual({});
    expect(await chainBroken()).toBeNull();
  });
});
