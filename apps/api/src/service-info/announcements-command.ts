import { parseArgs } from 'node:util';
import type { Database } from '../db/client';
import { visibleText } from '../security/plain-text';
import {
  addAnnouncement,
  listAnnouncements,
  announcementWarnings,
  removeAnnouncement,
  romeTime,
  type AnnouncementKind,
} from './announcements';

/**
 * Il comando del server per gli avvisi di SCRIPT (D406), separato dalla connessione per provarlo:
 * `announcements-cli.ts` lo chiama con il database vero. Restituisce il codice di uscita.
 */
export const ANNOUNCEMENTS_USAGE = [
  'Uso: pnpm --filter @mmg/api avvisi -- --elenco',
  '     pnpm --filter @mmg/api avvisi -- --manutenzione --inizio "AAAA-MM-GG HH:MM" --fine "AAAA-MM-GG HH:MM" [--dal "AAAA-MM-GG HH:MM"] --testo TESTO --autore NOME',
  '     pnpm --filter @mmg/api avvisi -- --cambiamento --inizio "AAAA-MM-GG HH:MM" [--dal "AAAA-MM-GG HH:MM"] --testo TESTO --autore NOME',
  '     pnpm --filter @mmg/api avvisi -- --togli ID',
  'Le ore sono dello studio (Europe/Rome). Senza --dal l’avviso si vede da subito.',
].join('\n');

const ROME = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function runAnnouncementsCommand(
  db: Database,
  argv: string[],
  now: Date,
  print: (line: string) => void,
  printError: (line: string) => void,
): Promise<number> {
  let values: Record<string, string | boolean | undefined>;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        elenco: { type: 'boolean' },
        manutenzione: { type: 'boolean' },
        cambiamento: { type: 'boolean' },
        togli: { type: 'string' },
        inizio: { type: 'string' },
        fine: { type: 'string' },
        dal: { type: 'string' },
        testo: { type: 'string' },
        autore: { type: 'string' },
      },
      strict: true,
    }));
  } catch {
    // Gli errori di parseArgs sono in inglese: si dice in italiano che cosa non va.
    printError('Opzioni non riconosciute.');
    printError(ANNOUNCEMENTS_USAGE);
    return 1;
  }
  const actions = ['elenco', 'manutenzione', 'cambiamento', 'togli'].filter(
    (k) => values[k] !== undefined,
  );
  if (actions.length !== 1) {
    printError('Una sola azione: --elenco, --manutenzione, --cambiamento o --togli.');
    printError(ANNOUNCEMENTS_USAGE);
    return 1;
  }

  if (values.elenco) {
    const rows = await listAnnouncements(db);
    if (rows.length === 0) print('Nessun avviso.');
    for (const r of rows) {
      const end = r.endsAt ?? r.startsAt;
      const state = r.showFrom > now ? 'programmato' : end > now ? 'in vista' : 'finito';
      const when = r.endsAt
        ? `dal ${ROME.format(r.startsAt)} al ${ROME.format(r.endsAt)}`
        : `dal ${ROME.format(r.startsAt)}`;
      print(
        `${r.id}  ${r.kind === 'maintenance' ? 'manutenzione' : 'cambiamento'}  ${state}  ${when}  si vede dal ${ROME.format(r.showFrom)}  (${visibleText(r.author)})`,
      );
      print(`    ${visibleText(r.text)}`);
    }
    return 0;
  }

  if (typeof values.togli === 'string') {
    if (!UUID.test(values.togli)) {
      printError('--togli vuole l’identificativo stampato da --elenco.');
      return 1;
    }
    if (!(await removeAnnouncement(db, values.togli))) {
      printError('Nessun avviso con questo identificativo.');
      return 1;
    }
    print('Avviso tolto.');
    return 0;
  }

  const kind: AnnouncementKind = values.manutenzione ? 'maintenance' : 'change';
  const errors: string[] = [];
  const time = async (flag: 'inizio' | 'fine' | 'dal', required: boolean) => {
    const text = values[flag];
    if (typeof text !== 'string') {
      if (required) errors.push(`--${flag}: manca.`);
      return null;
    }
    const at = await romeTime(db, text);
    if (!at)
      errors.push(`--${flag}: «${visibleText(text)}» non è una data e un’ora (AAAA-MM-GG HH:MM).`);
    return at;
  };
  const startsAt = await time('inizio', true);
  const endsAt = await time('fine', kind === 'maintenance');
  const showFrom = (await time('dal', false)) ?? now;
  if (typeof values.testo !== 'string') errors.push('--testo: manca.');
  if (typeof values.autore !== 'string') errors.push('--autore: manca.');
  if (errors.length || !startsAt) {
    for (const e of errors) printError(e);
    printError(ANNOUNCEMENTS_USAGE);
    return 1;
  }
  const input = {
    kind,
    text: String(values.testo),
    startsAt,
    endsAt,
    showFrom,
    author: String(values.autore),
  };
  const r = await addAnnouncement(db, input);
  if ('errors' in r) {
    for (const e of r.errors) printError(e);
    return 1;
  }
  print(`Avviso scritto: ${r.id}`);
  for (const w of announcementWarnings(input)) print(`Attenzione: ${w}`);
  if (kind === 'maintenance')
    print('La manutenzione va annunciata anche per posta elettronica al referente di ogni studio.');
  return 0;
}
