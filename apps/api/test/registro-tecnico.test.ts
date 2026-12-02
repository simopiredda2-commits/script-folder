import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { patient } from '../src/db/schema';
import { loggedError, OMITTED_VALUE } from '../src/logging';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Registro tecnico del servizio senza dati dei pazienti (D324, procedura per gli incidenti): delle
 * richieste metodo, rotta e indirizzo di chi chiede, mai l'indirizzo con i parametri; degli errori
 * tipo, codici e righe del codice, il messaggio solo dove si sa che non ha valori. Le righe si
 * leggono da un flusso, come le scriverebbe il servizio sull'uscita standard.
 */

interface LogLine {
  level: number;
  msg?: string;
  req?: { method?: string; route?: string | null; url?: string; remoteAddress?: string };
  res?: { statusCode?: number };
  err?: Record<string, unknown> & { cause?: Record<string, unknown> };
  route?: string;
}

/** Un codice fiscale inventato, con il formato giusto, che non è nei dati delle prove. */
const CF = 'PRVLGG80A01L219X';

describe('registro tecnico del servizio', () => {
  let t: TestDatabase;
  let s: Scenario;
  let cookie: string;
  const lines: string[] = [];
  const entries = () => lines.map((l) => JSON.parse(l) as LogLine);

  beforeAll(async () => {
    t = await createTestDatabase();
    const stream = new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(...chunk.toString('utf-8').split('\n').filter(Boolean));
        done();
      },
    });
    s = await createScenario(t.db, {}, { logger: { stream } });
    cookie = await login(s, 'titolare');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const get = (url: string) => s.app.inject({ method: 'GET', url, headers: { cookie } });

  it('delle richieste metodo, rotta e indirizzo: mai i parametri, gli identificativi, i dati cercati', async () => {
    const [p] = await s.db.select().from(patient).where(eq(patient.id, s.patients.titolare[0]!));
    const before = lines.length;
    for (const q of [p!.lastName, p!.fiscalCode, `${p!.lastName} ${p!.firstName}`]) {
      const found = await get(`/api/pazienti?q=${encodeURIComponent(q)}`);
      expect(found.statusCode, found.body).toBe(200);
      expect(found.json<{ pazienti: { id: string }[] }>().pazienti.map((x) => x.id)).toContain(
        p!.id,
      );
    }
    expect((await get(`/api/pazienti/${p!.id}`)).statusCode).toBe(200);
    // Una richiesta senza rotta: niente del suo indirizzo, nemmeno nel messaggio.
    const missing = await get(`/api/non-esiste/${p!.fiscalCode}?q=${p!.lastName}`);
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ errore: 'Indirizzo non trovato' });

    const written = lines.slice(before).join('\n');
    for (const value of [p!.id, p!.firstName, p!.lastName, p!.fiscalCode, 'q='])
      expect(written, value).not.toContain(value);
    const requests = entries()
      .slice(before)
      .filter((e) => e.req)
      .map((e) => `${e.req!.method} ${e.req!.route}`);
    expect(requests).toEqual([
      'GET /api/pazienti',
      'GET /api/pazienti',
      'GET /api/pazienti',
      'GET /api/pazienti/:id',
      'GET null',
    ]);
    expect(entries().some((e) => e.req && 'url' in e.req)).toBe(false);
    // Le risposte ci sono, con il codice: servono a chi gestisce il servizio.
    expect(
      entries()
        .slice(before)
        .filter((e) => e.res)
        .map((e) => e.res!.statusCode),
    ).toEqual([200, 200, 200, 200, 404]);
  });

  it('un corpo che non è JSON o è troppo grande: errore di chi chiede, senza il testo ricevuto', async () => {
    const before = lines.length;
    const post = (payload: string) =>
      s.app.inject({
        method: 'POST',
        url: '/api/pazienti',
        headers: { cookie, 'content-type': 'application/json' },
        payload,
      });
    const broken = await post(`{"codiceFiscale": ${CF}}`);
    expect(broken.statusCode).toBe(400);
    expect(broken.json()).toEqual({ errore: 'Richiesta non valida' });
    const huge = await post(JSON.stringify({ note: CF.repeat(80_000) }));
    expect(huge.statusCode).toBe(413);
    expect(huge.json()).toEqual({ errore: 'Dati inviati troppo grandi' });
    const written = lines.slice(before).join('\n');
    expect(written).not.toContain(CF);
    // Non sono errori del servizio: nessuna riga d'errore.
    expect(
      entries()
        .slice(before)
        .filter((e) => e.level >= 50),
    ).toEqual([]);
  });

  it('un errore del database: tipo, codici e righe del codice; né i valori né il dettaglio', async () => {
    const text = 'Testo clinico inventato per la prova del registro tecnico';
    // Un guasto apposta, solo in questo database di prova: il dettaglio cita la riga, come quello
    // di un vincolo violato («Failing row contains …»).
    await t.pool.query(`create function prova_registro_tecnico() returns trigger
      language plpgsql as $$ begin
        raise exception using errcode = '23514', message = 'guasto di prova del registro tecnico',
          detail = 'Failing row contains (' || new.text || ')';
      end $$`);
    await t.pool.query(
      'create trigger prova_registro_tecnico before insert on diary_detail for each row execute function prova_registro_tecnico()',
    );
    const before = lines.length;
    try {
      const res = await s.app.inject({
        method: 'POST',
        url: `/api/pazienti/${s.richPatient}/voci`,
        headers: { cookie },
        payload: { tipo: 'diario', data: '2026-09-15', contatto: 'studio', testo: text },
      });
      expect(res.statusCode, res.body).toBe(500);
      expect(res.json()).toEqual({ errore: 'Errore interno' });
    } finally {
      await t.pool.query('drop trigger prova_registro_tecnico on diary_detail');
      await t.pool.query('drop function prova_registro_tecnico()');
    }
    const written = lines.slice(before).join('\n');
    for (const value of [text, 'Failing row', s.richPatient])
      expect(written, value).not.toContain(value);
    const errors = entries()
      .slice(before)
      .filter((e) => e.level >= 50);
    expect(errors).toHaveLength(1);
    const [e] = errors;
    expect(e!.msg).toBe('Errore interno');
    expect(e!.route).toBe('/api/pazienti/:id/voci');
    expect(e!.err!.type).toBe('DrizzleQueryError');
    expect(e!.err!.message).toMatch(/^Failed query: insert into "diary_detail"/);
    expect(e!.err!.message).not.toContain('params');
    expect(e!.err!.stack).toMatch(/\n\s+at /);
    expect(e!.err!.cause).toMatchObject({
      type: 'DatabaseError',
      message: 'guasto di prova del registro tecnico',
      code: '23514',
      severity: 'ERROR',
    });
    expect(e!.err!.cause).not.toHaveProperty('detail');
  });

  it('PostgreSQL: il valore citato non si scrive, anche con le virgolette dentro', async () => {
    const failure = async (query: ReturnType<typeof sql>) => {
      try {
        await t.db.execute(query);
      } catch (err) {
        return loggedError(err);
      }
      throw new Error('la query doveva fallire');
    };
    await t.pool.query('create table prova_registro_tecnico (cf text primary key)');
    try {
      await t.db.execute(sql`insert into prova_registro_tecnico (cf) values (${CF})`);
      const duplicate = await failure(sql`insert into prova_registro_tecnico (cf) values (${CF})`);
      expect(JSON.stringify(duplicate)).not.toContain(CF);
      expect(duplicate.message).toBe(
        'Failed query: insert into prova_registro_tecnico (cf) values ($1)',
      );
      expect(duplicate.cause).toMatchObject({
        code: '23505',
        constraint: 'prova_registro_tecnico_pkey',
        table: 'prova_registro_tecnico',
      });
    } finally {
      await t.pool.query('drop table prova_registro_tecnico');
    }
    // Classe 22: il valore dopo i due punti, in mezzo al messaggio, con le virgolette dentro.
    for (const [query, expected] of [
      [sql`select ${CF}::uuid`, `invalid input syntax for type uuid: ${OMITTED_VALUE}`],
      [
        sql`select ${'4000000000'}::integer`,
        `value ${OMITTED_VALUE} is out of range for type integer`,
      ],
      [
        sql`select ${`${CF}" o "${CF}`}::uuid`,
        `invalid input syntax for type uuid: ${OMITTED_VALUE}`,
      ],
    ] as const) {
      const logged = await failure(query);
      expect(JSON.stringify(logged)).not.toContain(CF);
      expect(JSON.stringify(logged)).not.toContain('4000000000');
      expect((logged.cause as { message: string }).message).toBe(expected);
    }
  });

  it('gli altri messaggi non si scrivono: JSON.parse, Node, il programma; le cause sì', () => {
    const thrown = (f: () => unknown) => {
      try {
        f();
      } catch (err) {
        return err;
      }
      throw new Error('doveva sollevare un errore');
    };
    const errors = [
      thrown(() => JSON.parse(`{"codiceFiscale": ${CF}}`)),
      // In un modulo: modalità rigorosa, e V8 cita la stringa nel messaggio.
      thrown(() => {
        (CF as unknown as { campo: number }).campo = 1;
      }),
      // Node cita l'argomento sbagliato: «Received type string ('…')».
      thrown(() => Buffer.alloc(CF as unknown as number)),
      new Error(`Paziente ${CF} non trovato`),
    ];
    for (const err of errors) {
      expect((err as Error).message, String(err)).toContain(CF.slice(0, 6));
      const logged = loggedError(err);
      expect(logged.message).toBe('');
      expect(JSON.stringify(logged), String(err)).not.toContain(CF);
    }
    // Il tipo resta: dice di che errore si tratta.
    expect(errors.map((e) => loggedError(e).type)).toEqual([
      'SyntaxError',
      'TypeError',
      'TypeError',
      'Error',
    ]);
    const wrapped = loggedError(new Error(`Invio di ${CF}`, { cause: errors[0] }));
    expect(wrapped.cause).toMatchObject({ type: 'SyntaxError', message: '' });
    expect(loggedError(CF)).toEqual({ type: 'string', message: '', stack: '' });
  });

  it('i trigger del database scrivono testi fissi o stati, mai valori di una riga', () => {
    const dir = join(import.meta.dirname, '..', 'migrations');
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql'));
    expect(files.length).toBeGreaterThan(60);
    /** Gli argomenti ammessi nei messaggi: il motivo fisso di mmg_forbid e gli stati. */
    const allowed = new Set(['reason', 'old.status', 'new.status']);
    let raises = 0;
    for (const file of files) {
      const text = readFileSync(join(dir, file), 'utf-8');
      // Il messaggio non si costruisce con USING MESSAGE: si vede solo nel testo fra apici.
      expect(text, file).not.toMatch(/using\s+message\b/i);
      for (const m of text.matchAll(
        /\braise\s+(?:exception\s+|warning\s+|notice\s+)?'((?:[^']|'')*)'([^;]*);/gi,
      )) {
        raises++;
        const args = m[2]!
          .replace(/\busing\b[\s\S]*$/i, '')
          .split(',')
          .map((a) => a.trim().toLowerCase())
          .filter(Boolean);
        expect(args.length, `${file}: ${m[0]}`).toBe((m[1]!.match(/%/g) ?? []).length);
        for (const arg of args) expect(allowed.has(arg), `${file}: ${m[0]}`).toBe(true);
      }
      for (const m of text.matchAll(/perform\s+mmg_forbid\(([^)]*)\)/gi))
        expect(m[1]!.trim(), file).toBe('TG_ARGV[0]');
    }
    expect(raises).toBeGreaterThan(2);
  });
});
