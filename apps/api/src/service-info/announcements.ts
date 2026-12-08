import { and, asc, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { serviceAnnouncement } from '../db/schema';
import { isSundayOrHoliday, workingDaysBetween } from './holidays';

/**
 * Avvisi di SCRIPT nel programma (D406): manutenzioni programmate e cambiamenti in arrivo che
 * toccano il lavoro. Li scrive chi gestisce il servizio, dal server (`announcements-cli.ts`);
 * l'interfaccia li mostra a chi lavora, nel loro periodo.
 */
export type AnnouncementKind = 'maintenance' | 'change';

/** Un avviso come lo vede l'interfaccia. */
export interface Announcement {
  id: string;
  tipo: 'manutenzione' | 'cambiamento';
  testo: string;
  inizio: string;
  fine: string | null;
}

const KIND_WORD: Record<AnnouncementKind, Announcement['tipo']> = {
  maintenance: 'manutenzione',
  change: 'cambiamento',
};

/** Gli avvisi da mostrare a `at`: dal loro `showFrom` alla fine della manutenzione o al rilascio. */
export async function activeAnnouncements(db: Database, at: Date): Promise<Announcement[]> {
  const rows = await db
    .select()
    .from(serviceAnnouncement)
    .where(
      and(
        lte(serviceAnnouncement.showFrom, at),
        or(
          gt(serviceAnnouncement.endsAt, at),
          and(isNull(serviceAnnouncement.endsAt), gt(serviceAnnouncement.startsAt, at)),
        ),
      ),
    )
    .orderBy(asc(serviceAnnouncement.startsAt));
  return rows.map((r) => ({
    id: r.id,
    tipo: KIND_WORD[r.kind as AnnouncementKind],
    testo: r.text,
    inizio: r.startsAt.toISOString(),
    fine: r.endsAt?.toISOString() ?? null,
  }));
}

/** Tutti gli avvisi, per chi gestisce il servizio: i più recenti prima. */
export async function listAnnouncements(db: Database) {
  return db
    .select()
    .from(serviceAnnouncement)
    .orderBy(sql`${serviceAnnouncement.startsAt} desc`);
}

/** Toglie un avviso (scritto per errore o annullato). Vero se c'era. */
export async function removeAnnouncement(db: Database, id: string): Promise<boolean> {
  const gone = await db
    .delete(serviceAnnouncement)
    .where(eq(serviceAnnouncement.id, id))
    .returning({ id: serviceAnnouncement.id });
  return gone.length > 0;
}

export interface NewAnnouncement {
  kind: AnnouncementKind;
  text: string;
  startsAt: Date;
  endsAt: Date | null;
  showFrom: Date;
  author: string;
}

/** Gli errori di un avviso, in chiaro: con uno solo l'avviso non si scrive. */
export function announcementErrors(a: NewAnnouncement): string[] {
  const errors: string[] = [];
  const text = a.text.trim();
  if (!text) errors.push('Il testo è vuoto.');
  if (text.length > 400) errors.push(`Il testo ha ${text.length} caratteri: al più 400.`);
  if (!a.author.trim()) errors.push('Manca chi scrive l’avviso.');
  if (a.kind === 'maintenance' && !a.endsAt) errors.push('Una manutenzione vuole la fine.');
  if (a.kind === 'change' && a.endsAt)
    errors.push('Un cambiamento ha solo il giorno del rilascio: niente fine.');
  if (a.endsAt && a.endsAt <= a.startsAt) errors.push('La fine viene prima dell’inizio.');
  if (a.showFrom > a.startsAt) errors.push('L’avviso comincerebbe a vedersi dopo l’inizio.');
  return errors;
}

const ROME_DAY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' });
const ROME_HOUR = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Minuti dalla mezzanotte, ora di Roma. */
function romeMinutes(at: Date): number {
  const [h, m] = ROME_HOUR.format(at).split(':').map(Number);
  return h! * 60 + m!;
}

/**
 * I livelli di servizio (punti 2.1 e 2.2): una manutenzione fra le 22 e le 6, oppure la domenica
 * e nei festivi nazionali, al più 4 ore; ogni avviso, manutenzione o cambiamento in arrivo, si
 * vede almeno 5 giorni lavorativi interi prima (D406). Sono avvisi per chi scrive, non errori: una
 * correzione urgente si annuncia lo stesso, e la manutenzione conta come indisponibilità se cade
 * fuori da queste fasce (punti 2.2 e 2.3).
 */
export function announcementWarnings(a: NewAnnouncement): string[] {
  const warnings: string[] = [];
  if (a.kind === 'maintenance' && a.endsAt) {
    const hours = (a.endsAt.getTime() - a.startsAt.getTime()) / 3_600_000;
    if (hours > 4) warnings.push(`Dura ${hours.toFixed(1).replace('.', ',')} ore: al più 4.`);
    // Ogni minuto della manutenzione cade in una fascia ammessa: si guarda ogni quarto d'ora.
    for (let t = a.startsAt.getTime(); t < a.endsAt.getTime(); t += 15 * 60_000) {
      const at = new Date(t);
      const m = romeMinutes(at);
      const night = m >= 22 * 60 || m < 6 * 60;
      if (!night && !isSundayOrHoliday(ROME_DAY.format(at))) {
        warnings.push(
          'Cade fuori dalle fasce delle manutenzioni (dalle 22 alle 6, la domenica e i festivi nazionali): conta come indisponibilità.',
        );
        break;
      }
    }
  }
  const notice = workingDaysBetween(ROME_DAY.format(a.showFrom), ROME_DAY.format(a.startsAt));
  if (notice < 5)
    warnings.push(
      `Si vede con ${notice === 1 ? '1 giorno lavorativo intero' : `${notice} giorni lavorativi interi`} di anticipo: ne servono almeno 5.`,
    );
  return warnings;
}

/** Scrive un avviso dopo i controlli; gli errori in chiaro, insieme. */
export async function addAnnouncement(
  db: Database,
  a: NewAnnouncement,
): Promise<{ id: string } | { errors: string[] }> {
  const errors = announcementErrors(a);
  if (errors.length) return { errors };
  const [row] = await db
    .insert(serviceAnnouncement)
    .values({
      kind: a.kind,
      text: a.text.trim(),
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      showFrom: a.showFrom,
      author: a.author.trim(),
    })
    .returning({ id: serviceAnnouncement.id });
  return { id: row!.id };
}

/**
 * «AAAA-MM-GG HH:MM», ora di Roma, come istante; il database fa il conto con l'ora legale. Nullo
 * se il testo non è una data e un'ora vere.
 */
export async function romeTime(db: Database, text: string): Promise<Date | null> {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})$/.exec(text.trim());
  if (!m) return null;
  try {
    const { rows } = await db.execute<{ at: string }>(
      sql`select to_char((${`${m[1]} ${m[2]}`}::timestamp at time zone 'Europe/Rome') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at`,
    );
    // Una data che non esiste (31 aprile) o un'ora oltre le 23:59 Postgres le rifiuta.
    return rows[0] ? new Date(rows[0].at) : null;
  } catch {
    return null;
  }
}
