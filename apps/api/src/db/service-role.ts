import type pg from 'pg';

/**
 * Il ruolo del servizio (D442, D324): in produzione il servizio si collega al database con un
 * ruolo che legge e scrive i dati, ma non è il proprietario delle tabelle. Non può quindi spegnere
 * o togliere i trigger che proteggono il registro degli accessi e lo storico, né cambiare tabelle e
 * funzioni, né svuotarle. Le migrazioni le applica il proprietario, che dopo ogni giro rinnova
 * questi permessi; quelli delle tabelle nuove vengono da soli (privilegi per difetto).
 */
const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

export async function grantServiceRole(pool: pg.Pool, role: string): Promise<void> {
  if (!ROLE_NAME.test(role)) throw new Error(`Nome del ruolo del servizio non valido: «${role}».`);
  const client = await pool.connect();
  try {
    const found = await client.query<{ me: string; db: string; exists: boolean }>(
      `select current_user as me, current_database() as db,
              exists (select 1 from pg_roles where rolname = $1) as exists`,
      [role],
    );
    const { me, db, exists } = found.rows[0]!;
    if (!exists)
      throw new Error(
        `Il ruolo del servizio «${role}» non c'è: si crea con «createuser --pwprompt ${role}» (docs/procedure/messa-in-produzione.md).`,
      );
    if (me === role)
      throw new Error(
        'Il ruolo del servizio deve essere diverso da quello che applica le migrazioni.',
      );
    const r = `"${role}"`;
    await client.query('begin');
    for (const statement of [
      `grant connect on database "${db.replaceAll('"', '""')}" to ${r}`,
      `grant usage on schema public to ${r}`,
      `grant select, insert, update, delete on all tables in schema public to ${r}`,
      `revoke insert, update, delete on schema_migrations from ${r}`,
      `grant usage, select, update on all sequences in schema public to ${r}`,
      `grant execute on all functions in schema public to ${r}`,
      `alter default privileges in schema public grant select, insert, update, delete on tables to ${r}`,
      `alter default privileges in schema public grant usage, select, update on sequences to ${r}`,
      `alter default privileges in schema public grant execute on functions to ${r}`,
    ])
      await client.query(statement);
    await client.query('commit');
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
