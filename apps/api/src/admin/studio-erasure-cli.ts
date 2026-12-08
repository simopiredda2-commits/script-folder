/**
 * Cancellazione dei dati di uno studio alla fine del contratto, dal server (D408; condizioni del
 * servizio, art. 13; accordo sul trattamento dei dati, clausola 10, lettera d):
 *
 *   pnpm studio:cancella -- --elenco                  gli studi, con utenti e pazienti
 *   pnpm studio:cancella -- --studio ID --mostra      che cosa si cancella, senza cambiare niente
 *   pnpm studio:cancella -- --studio ID --conferma --righe N --contratto-finito-il AAAA-MM-GG
 *                                                     cancella e stampa l'attestazione
 *
 * Si cancella con il servizio fermo (systemctl stop mmg-servizio) e dopo un salvataggio completo:
 * il comando si rifiuta se ci sono altri collegamenti al database. --righe è il numero che stampa
 * --mostra: se nel frattempo i dati sono cambiati, non si cancella niente. Il contratto deve essere
 * finito da più di 30 giorni (art. 13.1: per 30 giorni lo studio consulta ed esporta); oltre i 60
 * il comando cancella e avvisa del ritardo (art. 13.2). Dopo la cancellazione riscrive le tabelle
 * toccate, perché nei file del database non restino le righe tolte. Ogni uso va nel registro degli
 * accessi senza studio, come riga di chi gestisce il servizio: resta anche dopo la cancellazione.
 * Non applica migrazioni. La procedura è in docs/procedure/fine-del-contratto.md.
 */
import { parseArgs } from 'node:util';
import { logAccess } from '../audit/access-log';
import { loadConfig } from '../config';
import { createDatabase, createPool } from '../db/client';
import { visibleText } from '../security/plain-text';
import {
  backupsClearFrom,
  contractTerms,
  eraseStudio,
  ErasureError,
  planErasure,
  rewriteTables,
  romeDay,
  tablesSize,
  tablesToRewrite,
  type ErasurePlan,
} from './studio-erasure';

const COMMAND = 'pnpm studio:cancella --';

const USAGE = [
  `Uso: ${COMMAND} --elenco`,
  `     ${COMMAND} --studio ID --mostra`,
  `     ${COMMAND} --studio ID --conferma --righe N --contratto-finito-il AAAA-MM-GG`,
].join('\n');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const mib = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MiB`;

/** Il piano, come lo legge chi gestisce il servizio. I nomi li hanno scritti gli studi. */
function printPlan(plan: ErasurePlan, size: number, tables: string[]) {
  console.log(`Studio «${visibleText(plan.studio.name)}» (${plan.studio.id}).`);
  if (plan.total === 0) {
    console.log('Non c’è niente da cancellare.');
    return;
  }
  console.log('Righe da cancellare, per tabella:');
  for (const t of plan.tables) console.log(`  ${t.table.padEnd(40)}${t.rows}`);
  console.log(`Registro degli accessi: ${plan.accessLog} righe restano senza i dati.`);
  console.log(`Storia delle modifiche: ${plan.history} righe si tolgono.`);
  if (plan.traces.length > 0) {
    console.log(
      'Restano come tracce, con il solo nome e senza credenziali, gli utenti nominati nei registri di altri studi:',
    );
    for (const u of plan.traces)
      console.log(`  ${visibleText(u.displayName)} (${u.id}): ${u.referencedBy.join(', ')}`);
  }
  if (plan.studioTrace)
    console.log('Lo studio resta con il solo nome, perché altri registri lo nominano.');
  console.log(
    `Tabelle da riscrivere dopo la cancellazione: ${tables.length}, ${mib(size)}; serve almeno altrettanto spazio libero sul disco dei dati.`,
  );
  console.log(`In tutto: ${plan.total} righe.`);
  console.log('Per cancellare, con il servizio fermo e dopo un salvataggio completo:');
  console.log(
    `  ${COMMAND} --studio ${plan.studio.id} --conferma --righe ${plan.total} --contratto-finito-il AAAA-MM-GG`,
  );
}

/** L'attestazione: si conserva e si manda allo studio con la conferma scritta (art. 13.2). */
function printAttestation(
  r: Awaited<ReturnType<typeof eraseStudio>>,
  contractEnd: string,
  rewritten: string[],
  notRewritten: string[],
) {
  const at = r.event.at;
  const time = new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome',
    hour: '2-digit',
    minute: '2-digit',
  }).format(at);
  const rows = r.plan.tables.reduce((s, t) => s + t.rows, 0);
  console.log('');
  console.log('ATTESTAZIONE DI CANCELLAZIONE DEI DATI DELLO STUDIO');
  console.log(
    `Studio:                   «${visibleText(r.plan.studio.name)}» (${r.plan.studio.id})`,
  );
  console.log(`Contratto finito il:      ${contractEnd}`);
  console.log(`Cancellazione:            ${romeDay(at)}, ore ${time} (ora di Roma)`);
  console.log(
    `Dati dello studio:        ${rows} righe cancellate in ${r.plan.tables.length} tabelle`,
  );
  for (const t of r.plan.tables) console.log(`  ${t.table.padEnd(40)}${t.rows}`);
  console.log(
    `Registro degli accessi:   ${r.plan.accessLog} righe svuotate; restano numero, ora e impronte, perché la catena resti verificabile`,
  );
  console.log(`Storia delle modifiche:   ${r.plan.history} righe tolte`);
  console.log(
    `Tracce:                   ${r.plan.traces.length === 0 ? 'nessuna' : `${r.plan.traces.length} utenti con il solo nome, nominati nei registri di altri studi`}${r.plan.studioTrace ? '; lo studio con il solo nome' : ''}`,
  );
  console.log(
    `Evento nel registro:      n. ${r.event.seq}, impronta ${r.event.hash} (dichiara le righe svuotate e la loro impronta)`,
  );
  console.log(
    `Tabelle riscritte:        ${rewritten.length}${notRewritten.length > 0 ? `; DA RISCRIVERE ANCORA: ${notRewritten.join(', ')}` : ''}`,
  );
  console.log(
    `Copie di salvataggio:     i dati restano solo nei salvataggi di prima, cifrati e bloccati per 30 giorni; la pulizia di ogni notte li toglie: dal ${backupsClearFrom(at)} nessuna copia li contiene più.`,
  );
}

let values: {
  elenco?: boolean;
  studio?: string;
  mostra?: boolean;
  conferma?: boolean;
  righe?: string;
  'contratto-finito-il'?: string;
};
try {
  ({ values } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== '--'),
    options: {
      elenco: { type: 'boolean' },
      studio: { type: 'string' },
      mostra: { type: 'boolean' },
      conferma: { type: 'boolean' },
      righe: { type: 'string' },
      'contratto-finito-il': { type: 'string' },
    },
  }));
} catch (err) {
  const code = (err as { code?: string }).code;
  console.error(
    code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION'
      ? 'Opzione sconosciuta.'
      : code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE'
        ? 'Valore non valido per un’opzione (per --studio serve l’identificativo che stampa --elenco).'
        : 'Opzioni non valide.',
  );
  console.error(USAGE);
  process.exit(1);
}

const modes = [values.elenco, values.mostra, values.conferma].filter(Boolean).length;
const studioId = values.studio ?? '';
const contractEnd = values['contratto-finito-il'] ?? '';
const expected = Number(values.righe);
const problem =
  modes !== 1
    ? 'Serve una e una sola fra --elenco, --mostra e --conferma.'
    : values.elenco
      ? values.studio !== undefined
        ? '--elenco non vuole --studio.'
        : null
      : !UUID.test(studioId)
        ? 'Per --studio serve l’identificativo dello studio che stampa --elenco.'
        : values.mostra
          ? null
          : !/^\d+$/.test(values.righe ?? '') || expected < 1
            ? 'Per --righe serve il numero che stampa --mostra.'
            : !/^\d{4}-\d{2}-\d{2}$/.test(contractEnd) ||
                new Date(`${contractEnd}T00:00:00Z`).toISOString().slice(0, 10) !== contractEnd
              ? 'Per --contratto-finito-il serve la data della fine del contratto, AAAA-MM-GG.'
              : null;
if (problem) {
  console.error(problem);
  console.error(USAGE);
  process.exit(1);
}

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const db = createDatabase(pool);
const log = (azione: string, extra: Record<string, unknown> = {}) =>
  logAccess(db, {
    action: 'amministrazione',
    outcome: 'riuscito',
    details: { area: 'studi', azione, tramite: 'comando del server', ...extra },
  });
try {
  if (values.elenco) {
    const r = await pool.query<{
      id: string;
      name: string;
      created: string;
      users: string;
      patients: string;
    }>(
      `select s.id, s.name, to_char(s.created_at at time zone 'Europe/Rome', 'YYYY-MM-DD') as created,
         (select count(*) from app_user u where u.studio_id = s.id) as users,
         (select count(*) from patient p where p.studio_id = s.id) as patients
       from studio s order by s.created_at, s.name`,
    );
    for (const s of r.rows)
      console.log(
        `${s.id}  «${visibleText(s.name)}», dal ${s.created}: ${s.users} utenti, ${s.patients} pazienti`,
      );
    if (r.rows.length === 0) console.log('Nessuno studio.');
    await log('elenco_studi');
  } else if (values.mostra) {
    const plan = await planErasure(pool, studioId);
    const tables = tablesToRewrite(plan);
    printPlan(plan, await tablesSize(pool, tables), tables);
    await log('piano_cancellazione', { studio: studioId, righe: plan.total });
  } else {
    const terms = contractTerms(contractEnd);
    const today = romeDay(new Date());
    if (today < terms.from) {
      throw new ErasureError(
        `Il contratto è finito il ${contractEnd}: fino al ${previousDay(terms.from)} compreso lo studio consulta ed esporta i suoi dati (art. 13.1). Si cancella dal ${terms.from}.`,
      );
    }
    if (today > terms.by) {
      console.error(
        `Attenzione: il termine dell’articolo 13.2 per cancellare è scaduto il ${terms.by}. Si cancella lo stesso; il ritardo va detto allo studio nella conferma scritta.`,
      );
    }
    const r = await eraseStudio(pool, {
      studioId,
      expectedTotal: expected,
      contractEnd,
    });
    const tables = tablesToRewrite(r.plan);
    const rewritten: string[] = [];
    try {
      await rewriteTables(pool, tables, (t) => rewritten.push(t));
    } catch (err) {
      console.error(
        `La cancellazione è confermata, ma la riscrittura delle tabelle si è fermata: ${(err as Error).message}`,
      );
      console.error(
        'Si libera spazio sul disco dei dati e si riscrivono quelle che restano, una per una, con VACUUM (FULL, ANALYZE) (docs/procedure/fine-del-contratto.md).',
      );
      process.exitCode = 1;
    }
    printAttestation(
      r,
      contractEnd,
      rewritten,
      tables.filter((t) => !rewritten.includes(t)),
    );
  }
} catch (err) {
  console.error(err instanceof ErasureError ? err.message : (err as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}

function previousDay(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
