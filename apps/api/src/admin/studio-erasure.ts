import type pg from 'pg';

/**
 * Cancellazione dei dati di uno studio alla fine del contratto (D408; condizioni del servizio,
 * art. 13; accordo sul trattamento dei dati, clausola 9.1, lettera d). Si fa dal server, con il
 * servizio fermo, in una sola transazione: o tutto o niente.
 *
 * Che cosa si cancella lo dicono le chiavi esterne del database, non un elenco scritto a mano:
 * lo studio, poi ogni riga legata allo studio, ai suoi archivi, ai suoi pazienti e alle altre righe
 * cancellate, e le righe che nominano solo i suoi utenti. Le tabelle che le chiavi esterne non
 * bastano a dire vanno classificate qui sotto: una tabella nuova che non lo è ferma il comando.
 *
 * Due eccezioni, perché i dati di un altro studio non si toccano mai:
 * - un utente dello studio nominato dai dati di un altro studio (il registro dell'AFT, le
 *   consultazioni dei pazienti degli altri studi nel registro degli accessi) resta come «traccia»:
 *   il nome e i ruoli, senza credenziali, contatti né altri dati, sospeso; con lui resta lo
 *   studio, con il solo nome;
 * - il registro degli accessi è una catena di impronte comune a tutti gli studi: le righe dello
 *   studio restano al loro posto senza i dati (numero, ora e impronte), legate a un evento
 *   «cancellazione_studio» che dice quante sono e l'impronta del loro elenco (migrazione 0094).
 *
 * I trigger che proteggono i dati (storia, divieto di cancellare) si spengono tabella per tabella
 * dentro la transazione e si riaccendono prima della fine: gli altri non li vedono mai spenti.
 */

/** Tabelle che riguardano una persona, con la colonna che la nomina: si cancellano con l'utente. */
export const USER_TABLES: Readonly<Record<string, string>> = {
  aft_member: 'user_id',
  auth_challenge: 'user_id',
  chat_member: 'user_id',
  chat_message: 'author_user_id',
  chat_presence: 'user_id',
  chat_read: 'user_id',
  doctor_profile: 'user_id',
  identity_request: 'user_id',
  nre_lot: 'doctor_user_id',
  regional_authorization_request: 'user_id',
  service_credential: 'user_id',
  service_credential_event: 'user_id',
  service_session: 'user_id',
  session: 'user_id',
};

/**
 * Tabelle comuni a più studi: una riga si cancella se l'ha creata lo studio e nessuno la usa più.
 * Le conversazioni della chat (D479): quelle dell'AFT sono di più studi; i messaggi, i partecipanti
 * e le letture degli utenti dello studio se ne vanno con loro, e una conversazione se ne va se l'ha
 * aperta lo studio e non ha più messaggi, partecipanti o letture di altri studi.
 */
export const SHARED_TABLES: readonly string[] = ['aft', 'chat_conversation'];

/** Tabelle di tutto il servizio, senza dati di uno studio: non si toccano. */
export const GLOBAL_TABLES: readonly string[] = [
  'login_source',
  'reference_dataset',
  'reference_update_run',
  'registry_sync_run',
  'schema_migrations',
  'service_announcement',
];

/** Registro degli accessi e storia delle modifiche: si trattano a parte. */
const SPECIAL_TABLES = ['access_log', 'change_history'];

/** Le banche dati pubbliche (D159) sono di tutto il servizio. */
const isGlobal = (t: string) => GLOBAL_TABLES.includes(t) || t.startsWith('ref_');

interface Fk {
  child: string;
  column: string;
  parent: string;
  notNull: boolean;
}

interface Table {
  name: string;
  columns: string[];
  pk: string[];
}

export interface SchemaGraph {
  tables: Map<string, Table>;
  fks: Fk[];
}

/** Errore che il comando mostra così com'è. */
export class ErasureError extends Error {}

const q = (name: string) => `"${name.replaceAll('"', '""')}"`;

export async function loadSchemaGraph(c: pg.ClientBase): Promise<SchemaGraph> {
  const tables = await c.query<{ name: string; columns: string[]; pk: string[] }>(`
    select c.relname as name,
      array(select a.attname::text from pg_attribute a
            where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped order by a.attnum) as columns,
      array(select a.attname::text from pg_index i join pg_attribute a
              on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
            where i.indrelid = c.oid and i.indisprimary order by a.attnum) as pk
    from pg_class c
    where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace`);
  const fks = await c.query<Fk>(`
    select cl.relname as child, a.attname as column, pl.relname as parent, a.attnotnull as "notNull"
    from pg_constraint k
    join pg_class cl on cl.oid = k.conrelid
    join pg_class pl on pl.oid = k.confrelid
    join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
    where k.contype = 'f' and k.connamespace = 'public'::regnamespace
    order by 1, 2`);
  return {
    tables: new Map(tables.rows.map((t) => [t.name, t])),
    fks: fks.rows,
  };
}

/** Come si tratta ogni tabella, dalle chiavi esterne e dalle classificazioni qui sopra. */
export interface Classification {
  /** Tabelle con righe dello studio, dai genitori ai figli. */
  order: string[];
  /** Per ogni tabella, le chiavi esterne che dicono di chi è la riga. */
  ownership: Map<string, Fk[]>;
  /** Per ogni tabella, le chiavi esterne che nominano solo un autore (utente o riga comune). */
  authorship: Map<string, Fk[]>;
  /** Tabelle che nessuna regola copre: il comando si ferma. */
  unclassified: string[];
}

export function classify(g: SchemaGraph): Classification {
  const byChild = new Map<string, Fk[]>();
  for (const fk of g.fks) byChild.set(fk.child, [...(byChild.get(fk.child) ?? []), fk]);
  const isOwnershipFk = (fk: Fk, owned: Set<string>) =>
    fk.parent === 'app_user'
      ? USER_TABLES[fk.child] === fk.column
      : owned.has(fk.parent) && !SHARED_TABLES.includes(fk.parent);

  // Tabelle con righe dello studio: si parte dallo studio e si seguono le chiavi esterne che dicono
  // di chi è una riga; gli utenti dello studio (app_user.studio_id) e le tabelle delle persone.
  const owned = new Set<string>(['studio']);
  for (let grown = true; grown;) {
    grown = false;
    for (const fk of g.fks) {
      // Il registro degli accessi e la storia delle modifiche si trattano a parte.
      if (fk.child === fk.parent || owned.has(fk.child) || SPECIAL_TABLES.includes(fk.child))
        continue;
      if (isOwnershipFk(fk, owned)) {
        owned.add(fk.child);
        grown = true;
      }
    }
  }
  for (const t of SHARED_TABLES) if (g.tables.has(t)) owned.add(t);

  const unclassified: string[] = [];
  for (const name of g.tables.keys()) {
    if (owned.has(name) || SPECIAL_TABLES.includes(name)) continue;
    // Una tabella che nomina righe dello studio senza esserne parte va classificata.
    const touches = (byChild.get(name) ?? []).some((fk) => owned.has(fk.parent));
    if (touches || !isGlobal(name)) unclassified.push(name);
  }
  for (const t of [...Object.keys(USER_TABLES), ...SHARED_TABLES]) {
    if (g.tables.has(t) && !owned.has(t)) unclassified.push(t);
  }

  const ownership = new Map<string, Fk[]>();
  const authorship = new Map<string, Fk[]>();
  for (const t of owned) {
    const fks = (byChild.get(t) ?? []).filter((fk) => owned.has(fk.parent));
    ownership.set(
      t,
      fks.filter((fk) => fk.child !== fk.parent && isOwnershipFk(fk, owned)),
    );
    authorship.set(
      t,
      fks.filter((fk) => !isOwnershipFk(fk, owned) || fk.child === fk.parent),
    );
  }

  // Dai genitori ai figli: le chiavi esterne fra tabelle diverse non hanno cicli (provato dalla
  // prova del comando); se ne nascesse uno, il comando si ferma.
  const order: string[] = [];
  const done = new Set<string>();
  const visiting = new Set<string>();
  const visit = (t: string) => {
    if (done.has(t)) return;
    if (visiting.has(t))
      throw new ErasureError(`Chiavi esterne in ciclo attorno alla tabella ${t}.`);
    visiting.add(t);
    for (const fk of byChild.get(t) ?? []) {
      if (fk.parent !== t && owned.has(fk.parent)) visit(fk.parent);
    }
    visiting.delete(t);
    done.add(t);
    order.push(t);
  };
  for (const t of [...owned].sort()) visit(t);

  return { order, ownership, authorship, unclassified: unclassified.sort() };
}

export interface ErasurePlan {
  studio: { id: string; name: string };
  /** Righe da cancellare, per tabella (solo le tabelle con almeno una riga). */
  tables: { table: string; rows: number }[];
  /** Righe del registro degli accessi che restano senza i dati. */
  accessLog: number;
  /** Righe della storia delle modifiche delle righe cancellate. */
  history: number;
  /** Utenti che restano come traccia, con le tabelle degli altri studi che li nominano. */
  traces: { id: string; displayName: string; referencedBy: string[] }[];
  /** Lo studio resta con il solo nome (perché restano tracce o righe del registro di altri). */
  studioTrace: boolean;
  /** Numero da ripetere nella conferma: righe cancellate, svuotate e tolte dalla storia. */
  total: number;
}

interface Sets {
  plan: ErasurePlan;
  /** Tabella temporanea con le chiavi delle righe da cancellare, per tabella. */
  temp: Map<string, string>;
  classification: Classification;
  graph: SchemaGraph;
}

/**
 * Calcola, in tabelle temporanee della transazione, le righe da cancellare. Non cambia niente:
 * serve a --mostra (in una transazione di sola lettura) e a --conferma.
 */
async function computeSets(c: pg.ClientBase, studioId: string): Promise<Sets> {
  const found = await c.query<{ id: string; name: string }>(
    'select id, name from studio where id = $1',
    [studioId],
  );
  const studioRow = found.rows[0];
  if (!studioRow) throw new ErasureError(`Lo studio ${studioId} non c'è.`);

  const graph = await loadSchemaGraph(c);
  const classification = classify(graph);
  if (classification.unclassified.length > 0) {
    throw new ErasureError(
      `Tabelle senza una regola per la cancellazione: ${classification.unclassified.join(', ')}. ` +
        'Vanno classificate in apps/api/src/admin/studio-erasure.ts prima di cancellare.',
    );
  }
  const { order, ownership, authorship } = classification;
  const temp = new Map(order.map((t, i) => [t, `cancella_${i}`]));
  const keyOf = (t: string) => {
    const table = graph.tables.get(t)!;
    if (table.columns.includes('id')) return 'id';
    if (table.columns.includes('entry_id')) return 'entry_id';
    return null;
  };
  const inSet = (alias: string, fk: Fk) =>
    `${alias}.${q(fk.column)} in (select id from ${temp.get(fk.parent)})`;

  // 1. Le righe dello studio, dai genitori ai figli.
  for (const t of order) {
    const table = graph.tables.get(t)!;
    const own = ownership.get(t)!;
    // Le chiavi di una tabella verso sé stessa (per esempio chi ha confermato un utente) non dicono
    // di chi è la riga.
    const userFks = authorship.get(t)!.filter((fk) => fk.parent === 'app_user' && fk.child !== t);
    let where: string;
    if (t === 'studio') where = 't.id = $1';
    else if (SHARED_TABLES.includes(t))
      where = 'false'; // dopo, quando si sa chi resta
    else {
      const byOwner = own.map((fk) => inSet('t', fk));
      // Righe senza un proprietario che nominano solo utenti dello studio (per esempio una ricerca
      // salvata senza archivio): sono dello studio.
      const orphan =
        userFks.length > 0
          ? [
              `(${[...own.map((fk) => `t.${q(fk.column)} is null`), `(${userFks.map((fk) => inSet('t', fk)).join(' or ')})`].join(' and ')})`,
            ]
          : [];
      const parts = [...byOwner, ...orphan];
      where = parts.length > 0 ? parts.join(' or ') : 'false';
    }
    const key = keyOf(t);
    const cols = [...new Set([...table.pk, ...(key ? [key] : [])])];
    await c.query(
      `create temp table ${temp.get(t)} on commit drop as
       select ${cols.map((x) => `t.${q(x)}`).join(', ')} from ${q(t)} t where ${where}`,
      t === 'studio' ? [studioId] : [],
    );
    if (table.columns.includes('id')) await c.query(`create index on ${temp.get(t)} (id)`);
    await c.query(`analyze ${temp.get(t)}`);
  }

  // 2. Le righe comuni (l'AFT): si cancellano quelle create dallo studio che nessuna riga che
  //    resta usa più.
  const pkMatch = (t: string, a: string, b: string) =>
    graph.tables
      .get(t)!
      .pk.map((x) => `${a}.${q(x)} = ${b}.${q(x)}`)
      .join(' and ');
  const keeps = (fk: Fk, alias: string) =>
    `exists (select 1 from ${q(fk.child)} x where x.${q(fk.column)} = ${alias}.id
       and not exists (select 1 from ${temp.get(fk.child)} d where ${pkMatch(fk.child, 'd', 'x')}))`;
  // Dai figli ai genitori: una conversazione dell'AFT che resta tiene l'AFT (D479).
  const sharedOrder = [...SHARED_TABLES].sort((x, y) => order.indexOf(y) - order.indexOf(x));
  for (const t of sharedOrder) {
    if (!temp.has(t)) continue;
    const users = authorship.get(t)!.filter((fk) => fk.parent === 'app_user');
    const children = graph.fks.filter((fk) => fk.parent === t && temp.has(fk.child));
    const where = [
      `(${users.map((fk) => inSet('t', fk)).join(' or ') || 'false'})`,
      ...children.map((fk) => `not ${keeps(fk, 't')}`),
    ].join(' and ');
    await c.query(`insert into ${temp.get(t)} select t.id from ${q(t)} t where ${where}`);
  }

  // 3. Una riga dello studio legata anche a dati che restano: non deve succedere. Ci si ferma.
  for (const t of order) {
    for (const fk of ownership.get(t)!) {
      const mixed = await c.query<{ n: string }>(
        `select count(*) as n from ${q(t)} t join ${temp.get(t)} d on ${pkMatch(t, 'd', 't')}
         where t.${q(fk.column)} is not null and not ${inSet('t', fk)}`,
      );
      if (Number(mixed.rows[0]!.n) > 0) {
        throw new ErasureError(
          `${mixed.rows[0]!.n} righe di ${t} sono dello studio ma ${t}.${fk.column} nomina dati che restano: ci si ferma.`,
        );
      }
    }
  }

  // 4. Registro degli accessi: le righe dello studio restano senza i dati. Le consultazioni dei
  //    pazienti di altri studi da parte dei medici dello studio sono dei registri di quegli studi.
  await c.query(
    `create temp table cancella_registro on commit drop as
     select l.id from access_log l
     where l.erased_by is null and (
       l.patient_id in (select id from ${temp.get('patient')})
       or ((l.studio_id = $1 or l.user_id in (select id from ${temp.get('app_user')}))
           and l.patient_id is null and (l.studio_id is null or l.studio_id = $1)))`,
    [studioId],
  );
  await c.query('create index on cancella_registro (id)');

  // 5. Chi resta come traccia: gli utenti dello studio nominati da righe che restano.
  const referencedBy = new Map<string, Set<string>>();
  const note = (rows: { id: string }[], table: string) => {
    for (const r of rows) referencedBy.set(r.id, (referencedBy.get(r.id) ?? new Set()).add(table));
  };
  for (const fk of graph.fks) {
    // Anche gli utenti di altri studi che ne nominano uno dello studio (app_user verso sé stessa).
    if (fk.parent !== 'app_user' || !temp.has(fk.child)) continue;
    const kept = await c.query<{ id: string }>(
      `select distinct t.${q(fk.column)} as id from ${q(fk.child)} t
       where ${inSet('t', fk)}
         and not exists (select 1 from ${temp.get(fk.child)} d where ${pkMatch(fk.child, 'd', 't')})`,
    );
    note(kept.rows, fk.child);
  }
  note(
    (
      await c.query<{ id: string }>(
        `select distinct l.user_id as id from access_log l
         where l.user_id in (select id from ${temp.get('app_user')})
           and l.id not in (select id from cancella_registro)`,
      )
    ).rows,
    'access_log',
  );
  // Altre righe che restano e nominano righe cancellate: non deve succedere. Ci si ferma.
  for (const fk of graph.fks) {
    if (fk.parent === 'app_user' || !temp.has(fk.parent) || fk.child === fk.parent) continue;
    if (fk.parent === 'studio' && fk.child === 'access_log') continue; // lo studio resta, sotto
    const childSet = temp.get(fk.child);
    const kept =
      fk.child === 'access_log'
        ? `t.id not in (select id from cancella_registro)`
        : childSet
          ? `not exists (select 1 from ${childSet} d where ${pkMatch(fk.child, 'd', 't')})`
          : 'true';
    const n = await c.query<{ n: string }>(
      `select count(*) as n from ${q(fk.child)} t where ${inSet('t', fk)} and ${kept}`,
    );
    if (Number(n.rows[0]!.n) > 0) {
      throw new ErasureError(
        `${n.rows[0]!.n} righe di ${fk.child} che restano nominano ${fk.parent} da cancellare (${fk.child}.${fk.column}): ci si ferma.`,
      );
    }
  }
  const traceIds = [...referencedBy.keys()];
  const studioLogKept = await c.query<{ n: string }>(
    `select count(*) as n from access_log l
     where l.studio_id = $1 and l.id not in (select id from cancella_registro)`,
    [studioId],
  );
  const studioTrace = traceIds.length > 0 || Number(studioLogKept.rows[0]!.n) > 0;

  // 6. La storia delle modifiche delle righe cancellate, comprese le tracce (la loro storia ha i
  //    dati di prima).
  await c.query('create temp table cancella_storia (id bigint) on commit drop');
  for (const t of order) {
    const key = keyOf(t);
    if (!key) continue;
    await c.query(
      `insert into cancella_storia
       select h.id from change_history h join ${temp.get(t)} d on h.row_id = d.${q(key)}::text
       where h.table_name = $1`,
      [t],
    );
  }

  // Le tracce non si cancellano.
  if (traceIds.length > 0) {
    await c.query(`delete from ${temp.get('app_user')} where id = any($1::uuid[])`, [traceIds]);
  }
  if (studioTrace) await c.query(`delete from ${temp.get('studio')}`);

  const tables: ErasurePlan['tables'] = [];
  for (const t of order) {
    const n = await c.query<{ n: string }>(`select count(*) as n from ${temp.get(t)}`);
    if (Number(n.rows[0]!.n) > 0) tables.push({ table: t, rows: Number(n.rows[0]!.n) });
  }
  const count = async (sql: string) => Number((await c.query<{ n: string }>(sql)).rows[0]!.n);
  const accessLog = await count('select count(*) as n from cancella_registro');
  const history = await count('select count(*) as n from cancella_storia');
  const names = await c.query<{ id: string; display_name: string }>(
    'select id, display_name from app_user where id = any($1::uuid[]) order by display_name',
    [traceIds],
  );
  const plan: ErasurePlan = {
    studio: studioRow,
    tables,
    accessLog,
    history,
    traces: names.rows.map((u) => ({
      id: u.id,
      displayName: u.display_name,
      referencedBy: [...(referencedBy.get(u.id) ?? [])].sort(),
    })),
    studioTrace,
    total: tables.reduce((s, t) => s + t.rows, 0) + accessLog + history,
  };
  return { plan, temp, classification, graph };
}

/** Il piano della cancellazione, senza cambiare niente. */
export async function planErasure(pool: pg.Pool, studioId: string): Promise<ErasurePlan> {
  const c = await pool.connect();
  try {
    // Una transazione che si annulla sempre: le tabelle temporanee e le loro statistiche non
    // si scrivono in una transazione di sola lettura.
    await c.query('begin');
    const { plan } = await computeSets(c, studioId);
    return plan;
  } finally {
    await c.query('rollback').catch(() => undefined);
    c.release();
  }
}

export interface ErasureResult {
  plan: ErasurePlan;
  /** Numero e impronta dell'evento «cancellazione_studio» nel registro degli accessi. */
  event: { seq: number; hash: string; at: Date };
}

/**
 * Cancella i dati dello studio. `expectedTotal` è il numero che --mostra ha stampato: se nel
 * frattempo i dati sono cambiati, non si cancella niente.
 */
export async function eraseStudio(
  pool: pg.Pool,
  input: { studioId: string; expectedTotal: number; contractEnd: string },
): Promise<ErasureResult> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query("set local statement_timeout = 0; set local lock_timeout = '10s'");
    const others = await c.query<{ n: string }>(
      `select count(*) as n from pg_stat_activity
       where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'`,
    );
    if (Number(others.rows[0]!.n) > 0) {
      throw new ErasureError(
        `Ci sono altri ${others.rows[0]!.n} collegamenti al database: si cancella con il servizio fermo (systemctl stop mmg-servizio).`,
      );
    }
    const { plan, temp, classification, graph } = await computeSets(c, input.studioId);
    if (plan.total === 0) throw new ErasureError('Non c’è niente da cancellare.');
    if (plan.total !== input.expectedTotal) {
      throw new ErasureError(
        `Le righe da cancellare sono ${plan.total}, non ${input.expectedTotal}: i dati sono cambiati dopo --mostra. Si rilegge con --mostra.`,
      );
    }
    const withoutTriggers = async (table: string, sql: string, params: unknown[] = []) => {
      await c.query(`alter table ${q(table)} disable trigger user`);
      await c.query(sql, params);
      await c.query(`alter table ${q(table)} enable trigger user`);
    };

    // 1. Il registro degli accessi: le righe dello studio restano senza i dati, legate all'evento
    //    che si scrive subito dopo. Il blocco è quello del trigger della catena.
    await c.query('select pg_advisory_xact_lock(4620119)');
    const next =
      Number(
        (await c.query<{ n: string }>('select coalesce(max(seq), 0) as n from access_log')).rows[0]!
          .n,
      ) + 1;
    await withoutTriggers(
      'access_log',
      `update access_log set studio_id = null, user_id = null, patient_id = null, workstation = null,
         action = '', outcome = '', details = '{}'::jsonb, erased_by = $1
       where id in (select id from cancella_registro)`,
      [next],
    );
    const event = await c.query<{ seq: string; hash: string; at: Date }>(
      `insert into access_log (action, outcome, workstation, details)
       values ('cancellazione_studio', 'riuscito', 'comando del server',
         jsonb_build_object('studio', $1::text, 'contratto_finito_il', $2::text,
           'righe_cancellate', $3::bigint, 'impronta', mmg_access_log_erased_digest($4)))
       returning seq, hash, at`,
      [input.studioId, input.contractEnd, plan.accessLog, next],
    );
    const ev = event.rows[0]!;
    if (Number(ev.seq) !== next) throw new ErasureError('Numero dell’evento inatteso.');

    // 2. Le tracce: nome e ruoli, nient'altro; non entrano più.
    if (plan.traces.length > 0) {
      await withoutTriggers(
        'app_user',
        `update app_user set username = 'cancellato-' || id::text, email = null, password_hash = '',
           status = 'suspended', suspended_by_service = true, totp_secret_enc = null,
           totp_enabled_at = null, totp_last_step = null, failed_logins = 0, locked_until = null,
           must_change_password = false, awaiting_confirmation = false,
           confirmation_requested_by = null, confirmation_requested_at = null,
           confirmation_issues_password = false, confirmed_by = null, failed_codes = 0,
           identity_fiscal_code = null, identity_linked_at = null
         where id = any($1::uuid[])`,
        [plan.traces.map((t) => t.id)],
      );
    }
    if (plan.studioTrace) {
      // Restano il nome, il tipo e la regione (la usano i giri di notte, che per lo studio non
      // trovano più niente); indirizzo, contatti e intestazione si tolgono.
      const keep = new Set(['id', 'name', 'kind', 'created_at', 'region_name']);
      const studio = graph.tables.get('studio')!;
      const sets = studio.columns
        .filter((col) => !keep.has(col))
        .map((col) => `${q(col)} = default`);
      await withoutTriggers('studio', `update studio set ${sets.join(', ')} where id = $1`, [
        input.studioId,
      ]);
    }

    // 3. Le righe dello studio, dai figli ai genitori.
    for (const t of [...classification.order].reverse()) {
      const pk = graph.tables.get(t)!.pk;
      const match = pk.map((x) => `t.${q(x)} = d.${q(x)}`).join(' and ');
      await withoutTriggers(t, `delete from ${q(t)} t using ${temp.get(t)} d where ${match}`);
    }

    // 4. La storia delle modifiche di quelle righe.
    await withoutTriggers(
      'change_history',
      'delete from change_history where id in (select id from cancella_storia)',
    );

    // 5. Controlli prima di confermare: la catena è integra e dello studio non resta niente
    //    oltre alle tracce.
    const broken = await c.query<{ b: string | null }>('select mmg_access_log_verify()::text as b');
    if (broken.rows[0]!.b !== null) {
      throw new ErasureError(
        `La catena del registro risulterebbe rotta alla riga ${broken.rows[0]!.b}.`,
      );
    }
    for (const fk of graph.fks) {
      if (fk.parent !== 'studio' || fk.child === 'app_user' || fk.child === 'access_log') continue;
      const left = await c.query<{ n: string }>(
        `select count(*) as n from ${q(fk.child)} where ${q(fk.column)} = $1`,
        [input.studioId],
      );
      if (Number(left.rows[0]!.n) > 0) {
        throw new ErasureError(`Restano ${left.rows[0]!.n} righe di ${fk.child} dello studio.`);
      }
    }
    await c.query('commit');
    return { plan, event: { seq: next, hash: ev.hash, at: ev.at } };
  } catch (e) {
    await c.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

/** Le tabelle toccate dalla cancellazione: righe cancellate, svuotate o ridotte a traccia. */
export function tablesToRewrite(plan: ErasurePlan): string[] {
  const tables = new Set(plan.tables.map((t) => t.table));
  if (plan.accessLog > 0) tables.add('access_log');
  if (plan.history > 0) tables.add('change_history');
  if (plan.traces.length > 0) tables.add('app_user');
  if (plan.studioTrace) tables.add('studio');
  return [...tables].sort();
}

/** Lo spazio che occupano, indici compresi: riscrivendole ne serve altrettanto libero sul disco. */
export async function tablesSize(pool: pg.Pool, tables: string[]): Promise<number> {
  const r = await pool.query<{ n: string | null }>(
    'select sum(pg_total_relation_size(to_regclass(quote_ident(t)))) as n from unnest($1::text[]) t',
    [tables],
  );
  return Number(r.rows[0]!.n ?? 0);
}

/**
 * Riscrive le tabelle toccate (VACUUM FULL), dopo la conferma e fuori dalla transazione, dove VACUUM
 * non può stare. Una riga cancellata resta nei file del database finché il suo spazio non si
 * riusa, e una riga svuotata lascia la sua versione di prima: la tabella riscritta non le ha più,
 * con i suoi indici; ANALYZE rifà le statistiche, che tengono anche valori delle colonne (D408).
 */
export async function rewriteTables(
  pool: pg.Pool,
  tables: string[],
  done?: (table: string) => void,
): Promise<void> {
  for (const t of tables) {
    await pool.query(`vacuum (full, analyze) ${q(t)}`);
    done?.(t);
  }
}

/**
 * Giorni dopo i quali la pulizia toglie i salvataggi completi (MMG_CONSERVAZIONE_GIORNI in
 * deploy/salvataggi/pulizia, D407); il giornale delle modifiche un giorno dopo. Una prova controlla
 * che siano gli stessi.
 */
export const BACKUP_RETENTION_DAYS = 31;

const addDays = (isoDate: string, days: number) => {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Il giorno di Roma di un istante, come AAAA-MM-GG. */
export const romeDay = (d: Date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(d);

/**
 * I termini dell'articolo 13 delle condizioni del servizio, per un contratto finito il giorno dato:
 * per 30 giorni lo studio consulta ed esporta (il giorno della fine non si conta), poi SCRIPT
 * cancella entro altri 30.
 */
export function contractTerms(contractEnd: string): { from: string; by: string } {
  return { from: addDays(contractEnd, 31), by: addDays(contractEnd, 60) };
}

/**
 * Il primo giorno in cui nessuna copia di salvataggio contiene più i dati. Il giornale delle
 * modifiche con la cancellazione si archivia entro 15 minuti e la pulizia, ogni notte dopo il
 * salvataggio delle 1:30, lo toglie quando ha più di BACKUP_RETENTION_DAYS + 1 giorni: al più tardi
 * la notte di 33 giorni dopo. I salvataggi completi con i dati sono di prima e vanno via prima.
 */
export function backupsClearFrom(erasedAt: Date): string {
  return addDays(romeDay(new Date(erasedAt.getTime() + 15 * 60_000)), BACKUP_RETENTION_DAYS + 2);
}
