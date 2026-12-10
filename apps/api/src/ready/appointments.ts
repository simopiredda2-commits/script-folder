import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { ReadyError, type ReadyAppointment } from '@mmg/integrations';
import { logAccess } from '../audit/access-log';
import type { Database } from '../db/client';
import { appointment, archive, patient, readyLink, readyListArchive } from '../db/schema';
import { inCareAt } from '../governance/engine';
import { HttpError } from '../http/errors';
import { studioDate } from '../prescriptions/rules-check';
import type { ReadyService } from './service';

const MINUTE = 60_000;
/** Quanto avanti si guarda il calendario dell'app al giro di ogni pochi minuti. */
const AHEAD_DAYS = 14;

const plusDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Il calendario dell'app dello studio nell'Agenda (Ready!, scambio 4, D449, D451). Con il
 * collegamento acceso il calendario vero è quello dell'app: la cartella lo rilegge all'apertura
 * dell'Agenda e di Oggi e ogni pochi minuti, e prenota, sposta e annulla prima nell'app. Passano
 * codice fiscale, cognome, nome, inizio, durata, motivo e stato; le note no. Gli appuntamenti dei
 * pazienti degli archivi collegati vanno al titolare dell'archivio; quelli di chi non è fra loro
 * occupano l'orario, senza il nome, nell'Agenda del medico dell'unico archivio collegato.
 */
export function createReadyAppointments(deps: {
  db: Database;
  now: () => Date;
  ready: ReadyService;
}) {
  const { db, now, ready } = deps;

  /** I pazienti in carico degli archivi collegati, con il titolare: per codice fiscale. */
  async function patientsOf(studioId: string) {
    const archives = await db
      .select({ id: readyListArchive.archiveId, owner: archive.ownerUserId })
      .from(readyListArchive)
      .innerJoin(archive, eq(archive.id, readyListArchive.archiveId))
      .where(eq(readyListArchive.studioId, studioId));
    const byCode = new Map<string, { patientId: string; doctorId: string }>();
    if (!archives.length) return { byCode, archives };
    const inCare = new Set(
      (
        await inCareAt(
          db,
          archives.map((a) => a.id),
          studioDate(now()),
        )
      ).map((r) => r.patientId),
    );
    const rows = await db
      .select({ id: patient.id, code: patient.fiscalCode, archiveId: patient.archiveId })
      .from(patient)
      .where(
        and(
          eq(patient.studioId, studioId),
          inArray(
            patient.archiveId,
            archives.map((a) => a.id),
          ),
        ),
      );
    const owner = new Map(archives.map((a) => [a.id, a.owner]));
    for (const r of rows)
      if (inCare.has(r.id))
        byCode.set(r.code.trim().toUpperCase(), {
          patientId: r.id,
          doctorId: owner.get(r.archiveId)!,
        });
    return { byCode, archives };
  }

  /** Il cliente dell'app, se il collegamento è acceso e c'è un archivio collegato. */
  async function linked(studioId: string) {
    const client = ready.clientOf(await ready.linkOf(studioId));
    return client;
  }

  /**
   * Rilegge il calendario dell'app fra due giorni (compresi) e lo porta nell'Agenda. Gli
   * appuntamenti dell'app tolti o disdetti nell'app si annullano anche qui.
   */
  async function refresh(studioId: string, from: string, to: string) {
    const client = await linked(studioId);
    if (!client) return null;
    let list: ReadyAppointment[];
    try {
      list = await client.appointments(from, to);
    } catch (err) {
      return { errore: err instanceof ReadyError ? err.message : 'Calendario dell’app non letto' };
    }
    const { byCode, archives } = await patientsOf(studioId);
    // Chi non è fra i pazienti collegati occupa l'orario del medico dell'unico archivio collegato.
    const soleDoctor = archives.length === 1 ? archives[0]!.owner : null;
    const at = now();
    const seen: string[] = [];
    await db.transaction(async (tx) => {
      for (const a of list) {
        const start = new Date(a.inizio);
        if (Number.isNaN(start.getTime()) || !(a.durata > 0)) continue;
        const match = byCode.get(a.codiceFiscale.trim().toUpperCase()) ?? null;
        const doctorId = match?.doctorId ?? soleDoctor;
        if (!doctorId) continue;
        seen.push(a.id);
        const values = {
          patientId: match?.patientId ?? null,
          doctorUserId: doctorId,
          startsAt: start,
          endsAt: new Date(start.getTime() + Math.round(a.durata) * MINUTE),
          kind: 'office' as const,
          status: a.stato === 'disdetto' ? ('cancelled' as const) : ('booked' as const),
          // Il motivo dell'app, senza le note; per chi non è fra i pazienti solo l'orario.
          notes: match
            ? a.motivo === 'referti'
              ? 'Dall’app: referti'
              : 'Dall’app: visita'
            : 'Occupato dall’app',
          cancelReason: a.stato === 'disdetto' ? 'Disdetto nell’app' : null,
        };
        await tx
          .insert(appointment)
          .values({
            studioId,
            ...values,
            createdBy: null,
            createdAt: at,
            source: 'app',
            externalId: a.id,
          })
          .onConflictDoUpdate({
            target: [appointment.studioId, appointment.externalId],
            targetWhere: sql`${appointment.externalId} is not null`,
            // Un appuntamento della cartella mandato all'app tiene paziente, medico, tipo e note.
            set: {
              startsAt: values.startsAt,
              endsAt: values.endsAt,
              status: values.status,
              cancelReason: values.cancelReason,
              patientId: sql`case when ${appointment.source} = 'app' then excluded.patient_id else ${appointment.patientId} end`,
              doctorUserId: sql`case when ${appointment.source} = 'app' then excluded.doctor_user_id else ${appointment.doctorUserId} end`,
              notes: sql`case when ${appointment.source} = 'app' then excluded.notes else ${appointment.notes} end`,
              updatedAt: at,
            },
          });
      }
      // Nell'intervallo, gli appuntamenti dell'app che l'app non ha più: annullati.
      const fromAt = new Date(`${from}T00:00:00Z`);
      const toAt = new Date(`${plusDays(to, 1)}T00:00:00Z`);
      await tx
        .update(appointment)
        .set({ status: 'cancelled', cancelReason: 'Tolto nell’app', updatedAt: at })
        .where(
          and(
            eq(appointment.studioId, studioId),
            sql`${appointment.externalId} is not null`,
            eq(appointment.status, 'booked'),
            gte(appointment.startsAt, fromAt),
            lt(appointment.startsAt, toAt),
            seen.length ? sql`${appointment.externalId} not in ${seen}` : sql`true`,
          ),
        );
    });
    await logAccess(db, {
      studioId,
      userId: null,
      action: 'lettura_calendario_app',
      outcome: 'riuscito',
      details: { dal: from, al: to, appuntamenti: list.length },
    });
    return { errore: null };
  }

  /** Il giro su tutti gli studi collegati: oggi e le prossime due settimane. */
  async function refreshAll(onError?: (err: unknown) => void) {
    const links = await db
      .select({ studioId: readyLink.studioId })
      .from(readyLink)
      .where(eq(readyLink.enabled, true));
    const today = studioDate(now());
    for (const { studioId } of links)
      try {
        await refresh(studioId, today, plusDays(today, AHEAD_DAYS));
      } catch (err) {
        onError?.(err);
      }
  }

  /** Il paziente è fra quelli collegati: l'appuntamento va nel calendario dell'app. */
  async function codeOf(studioId: string, patientId: string) {
    const { byCode } = await patientsOf(studioId);
    for (const [code, p] of byCode) if (p.patientId === patientId) return code;
    return null;
  }

  const refused = (err: unknown): never => {
    throw new HttpError(
      err instanceof ReadyError && err.status >= 400 && err.status < 500 ? 409 : 502,
      err instanceof ReadyError
        ? `Il calendario dell’app non ha accettato: ${err.message}`
        : 'Il calendario dell’app non risponde',
    );
  };

  /**
   * Prenota prima nell'app: se l'app rifiuta (orario preso), non si prenota. Null se
   * l'appuntamento resta solo nella cartella (collegamento spento, paziente non collegato,
   * impegno del medico).
   */
  async function create(
    studioId: string,
    patientId: string | null,
    startsAt: Date,
    minutes: number,
  ): Promise<string | null> {
    if (!patientId) return null;
    const client = await linked(studioId);
    if (!client) return null;
    const code = await codeOf(studioId, patientId);
    if (!code) return null;
    const [p] = await db
      .select({ nome: patient.firstName, cognome: patient.lastName })
      .from(patient)
      .where(eq(patient.id, patientId));
    try {
      const created = await client.createAppointment({
        codiceFiscale: code,
        cognome: p!.cognome,
        nome: p!.nome,
        inizio: startsAt.toISOString(),
        durata: minutes,
        motivo: 'visita',
      });
      return created.id;
    } catch (err) {
      return refused(err);
    }
  }

  async function move(studioId: string, externalId: string, startsAt: Date, minutes: number) {
    const client = await linked(studioId);
    if (!client)
      throw new HttpError(409, 'L’appuntamento è dell’app: si sposta con il collegamento acceso');
    try {
      await client.moveAppointment(externalId, startsAt.toISOString(), minutes);
    } catch (err) {
      refused(err);
    }
  }

  async function cancel(studioId: string, externalId: string) {
    const client = await linked(studioId);
    if (!client)
      throw new HttpError(409, 'L’appuntamento è dell’app: si annulla con il collegamento acceso');
    try {
      await client.cancelAppointment(externalId);
    } catch (err) {
      refused(err);
    }
  }

  return { refresh, refreshAll, create, move, cancel };
}

export type ReadyAppointments = ReturnType<typeof createReadyAppointments>;
