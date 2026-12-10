import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, createPool } from '../src/db/client';
import { grantServiceRole } from '../src/db/service-role';
import { createScenario, login } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Il ruolo del servizio (D442): con i permessi dati dopo le migrazioni il programma funziona,
 * ma non cambia tabelle, trigger e funzioni, non svuota le tabelle e non tocca le migrazioni.
 */
describe('il servizio con un ruolo che non è il proprietario delle tabelle (D442)', () => {
  let t: TestDatabase;
  let service: pg.Pool;
  const role = `mmg_servizio_${randomBytes(4).toString('hex')}`;
  const admin = () => new pg.Client({ connectionString: process.env.DATABASE_URL });

  beforeAll(async () => {
    const c = admin();
    await c.connect();
    await c.query(`create role ${role} login password 'servizio-di-prova'`);
    await c.end();
    t = await createTestDatabase();
    await grantServiceRole(t.pool, role);
    const url = new URL(t.url);
    url.username = role;
    url.password = 'servizio-di-prova';
    service = createPool(url.toString());
  });

  afterAll(async () => {
    await service?.end();
    await t?.drop();
    const c = admin();
    await c.connect();
    await c.query(`drop role if exists ${role}`);
    await c.end();
  });

  it('lo scenario delle prove gira tutto con il ruolo del servizio, accesso compreso', async () => {
    const s = await createScenario(createDatabase(service));
    try {
      const cookie = await login(s, 'titolare');
      const list = await s.app.inject({
        method: 'GET',
        url: '/api/pazienti',
        headers: { cookie },
      });
      expect(list.statusCode, list.body).toBe(200);
    } finally {
      await s.app.close();
    }
  });

  it('non spegne i trigger, non cambia né svuota le tabelle, non tocca le migrazioni', async () => {
    for (const statement of [
      'alter table access_log disable trigger user',
      'drop trigger if exists access_log_immutable on access_log',
      'truncate access_log',
      'drop table patient cascade',
      'alter table patient add column prova text',
      'create table prova (id int)',
      'create or replace function mmg_access_log_verify() returns bigint language sql as $$ select null::bigint $$',
      "delete from schema_migrations where tag = '0000_prima_migrazione'",
      'truncate schema_migrations',
      "create trigger prova before insert on patient for each row execute function mmg_forbid_change('prova')",
    ])
      await expect(service.query(statement), statement).rejects.toMatchObject({ code: '42501' });
    // Le righe del registro restano protette dai trigger anche per lui.
    await expect(service.query('delete from access_log')).rejects.toThrow();
    expect((await service.query('select count(*) from schema_migrations')).rowCount).toBe(1);
    // Una tabella di una migrazione futura: i permessi vengono da soli.
    await t.pool.query('create table dopo_le_migrazioni (id serial primary key, nota text)');
    await service.query(`insert into dopo_le_migrazioni (nota) values ('nuova')`);
    expect((await service.query('select nota from dopo_le_migrazioni')).rows).toEqual([
      { nota: 'nuova' },
    ]);
  });

  it('il ruolo deve esistere e non può essere quello delle migrazioni', async () => {
    await expect(grantServiceRole(t.pool, 'mmg_servizio_assente')).rejects.toThrow(/non c'è/);
    const me = (await t.pool.query<{ u: string }>('select current_user as u')).rows[0]!.u;
    await expect(grantServiceRole(t.pool, me)).rejects.toThrow(/diverso/);
    await expect(grantServiceRole(t.pool, 'x"; drop table patient; --')).rejects.toThrow(
      /non valido/,
    );
  });
});
