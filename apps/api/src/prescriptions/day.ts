import { can } from '@mmg/domain';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { logAccessForPatients } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import {
  historicalPrescription,
  patient,
  prescription,
  prescriptionLine,
  therapy,
} from '../db/schema';
import { guardPatient, visibleArchives } from '../patients/access';
import { revealsReserved } from './historical';
import { isServiceLine } from './history';
import { studioDate } from './rules-check';

/**
 * I farmaci prescritti in un giorno dello studio (D356), nella pagina «Ricette», sotto le
 * confermate (proposta di Simone del 5/12/2026): per tutti i pazienti di cui chi guarda legge la
 * terapia, o per uno solo. Contano solo le ricette prescritte davvero: inviate o stampate su
 * carta, anche quelle già archiviate dalle confermate, e quelle fatte con un altro programma ancora
 * valide. Una bozza, una ricetta da firmare, non partita o annullata non è una prescrizione
 * (D245, D259). Le righe sono quelle dei farmaci prescritti della cartella (D152): la data
 * «Ultima ricetta» di un farmaco porta qui, e qui il farmaco c'è.
 */

export const dayQuery = z
  .object({
    /** Il giorno, AAAA-MM-GG; senza, oggi nello studio. */
    il: z.iso.date().optional(),
    /** Un paziente solo: l'accesso passa dalla sua guardia. */
    paziente: z.uuid().optional(),
  })
  .strict();

/** Stati in cui la ricetta è stata prescritta davvero, come per i farmaci prescritti (D245). */
const PRESCRIBED = ['sent', 'paper'] as const;

export interface DayPatient {
  id: string;
  nome: string;
  cognome: string;
  codiceFiscale: string;
}

export interface DayDrug {
  farmaco: string;
  principioAttivo: string | null;
  aic: string | null;
  /** Confezioni (o quantità); null se la ricetta fatta con un altro programma non le dice. */
  confezioni: number | null;
}

export interface DayPrescription {
  id: string;
  /** Il tipo della ricetta; null per quelle fatte con un altro programma. */
  tipo: string | null;
  stato: 'sent' | 'paper' | 'altro_programma';
  /** L'invio o la stampa; null per quelle fatte con un altro programma, che non dicono l'ora. */
  ora: Date | null;
  nre: string | null;
  /** Chi l'ha firmata; per quelle fatte con un altro programma, il prescrittore se c'è. */
  medico: string | null;
  /** Il programma di prima, se l'importazione lo dice. */
  programma: string | null;
  farmaci: DayDrug[];
}

export interface DayGroup {
  paziente: DayPatient;
  ricette: DayPrescription[];
}

const drugName = (l: {
  drugName: string | null;
  activeIngredient: string | null;
  drugAic: string | null;
}) => l.drugName ?? l.activeIngredient ?? (l.drugAic ? `AIC ${l.drugAic}` : '');

export async function prescriptionsOfDay(
  db: Database,
  now: () => Date,
  actor: Actor,
  query: z.infer<typeof dayQuery>,
) {
  const day = query.il ?? studioDate(now());
  const patientId = query.paziente ?? null;
  let only: DayPatient | null = null;
  // Archivi dove le terapie riservate si leggono, o il permesso sul paziente solo.
  let reservedOk: (archiveId: string) => boolean;
  let archives: string[] = [];
  if (patientId) {
    const { patient: p, context } = await guardPatient(
      db,
      actor,
      patientId,
      'therapy.read',
      'lettura_ricette_del_giorno',
    );
    only = { id: p.id, nome: p.firstName, cognome: p.lastName, codiceFiscale: p.fiscalCode };
    const allowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    reservedOk = () => allowed;
  } else {
    // Gli stessi archivi della cartella: chi legge la terapia del paziente (D242).
    archives = await visibleArchives(db, actor, 'therapy.read');
    const reserved = new Set(await visibleArchives(db, actor, 'reserved.read'));
    reservedOk = (id) => reserved.has(id);
  }
  const empty = {
    il: day,
    paziente: only,
    pazienti: [] as DayGroup[],
    totali: { pazienti: 0, ricette: 0, confezioni: 0, senzaQuantita: 0 },
  };
  if (!patientId && archives.length === 0) return empty;

  // Il paziente solo, o i pazienti degli archivi visibili: come nella cartella, l'archivio è quello
  // del paziente, non quello della ricetta.
  const whose = patientId
    ? eq(patient.id, patientId)
    : and(eq(patient.studioId, actor.studioId), inArray(patient.archiveId, archives));
  // Il momento della prescrizione: invio o stampa (come `when` dei farmaci prescritti).
  const at = sql`coalesce(${prescription.sentAt}, ${prescription.paperPrintedAt}, ${prescription.preparedAt})`;
  const ours = await db
    .select({
      id: prescription.id,
      patientId: patient.id,
      archiveId: patient.archiveId,
      nome: patient.firstName,
      cognome: patient.lastName,
      codiceFiscale: patient.fiscalCode,
      tipo: prescription.kind,
      stato: prescription.status,
      nre: prescription.nre,
      sentAt: prescription.sentAt,
      paperPrintedAt: prescription.paperPrintedAt,
      preparedAt: prescription.preparedAt,
      medico: sql<
        string | null
      >`(select u.display_name from app_user u where u.id = ${prescription.signedBy})`,
    })
    .from(prescription)
    .innerJoin(patient, eq(patient.id, prescription.patientId))
    .where(
      and(
        whose,
        inArray(prescription.status, [...PRESCRIBED]),
        // Il giorno dello studio (Europe/Rome, come `studioDate`).
        sql`(${at} at time zone 'Europe/Rome')::date = ${day}::date`,
      ),
    );
  const past = await db
    .select({
      h: historicalPrescription,
      archiveId: patient.archiveId,
      nome: patient.firstName,
      cognome: patient.lastName,
      codiceFiscale: patient.fiscalCode,
    })
    .from(historicalPrescription)
    .innerJoin(patient, eq(patient.id, historicalPrescription.patientId))
    .where(
      and(
        whose,
        eq(historicalPrescription.kind, 'farmaco'),
        isNull(historicalPrescription.annulledAt),
        eq(historicalPrescription.prescribedOn, day),
      ),
    )
    // Un ordine fisso anche fra le righe registrate insieme.
    .orderBy(
      asc(historicalPrescription.createdAt),
      asc(historicalPrescription.nre),
      asc(historicalPrescription.drugName),
      asc(historicalPrescription.id),
    );

  // Le terapie riservate dei pazienti dove non si leggono: le loro righe non si vedono, e nemmeno
  // le ricette passate che le rivelerebbero (come nei farmaci prescritti e nella cronologia).
  const unsure = [
    ...new Set(
      [
        ...ours.map((r) => ({ p: r.patientId, a: r.archiveId })),
        ...past.map((r) => ({ p: r.h.patientId, a: r.archiveId })),
      ]
        .filter((r) => !reservedOk(r.a))
        .map((r) => r.p),
    ),
  ];
  const reserved = unsure.length
    ? await db
        .select({
          id: therapy.id,
          patientId: therapy.patientId,
          drugAic: therapy.drugAic,
          activeIngredient: therapy.activeIngredient,
          drugName: therapy.drugName,
        })
        .from(therapy)
        .where(and(inArray(therapy.patientId, unsure), eq(therapy.reserved, true)))
    : [];
  const hiddenTherapies = new Set(reserved.map((t) => t.id));

  const lines = ours.length
    ? await db
        .select()
        .from(prescriptionLine)
        .where(
          inArray(
            prescriptionLine.prescriptionId,
            ours.map((r) => r.id),
          ),
        )
        .orderBy(asc(prescriptionLine.position))
    : [];

  const groups = new Map<string, DayGroup>();
  const groupOf = (id: string, r: { nome: string; cognome: string; codiceFiscale: string }) => {
    let g = groups.get(id);
    if (!g) {
      g = {
        paziente: { id, nome: r.nome, cognome: r.cognome, codiceFiscale: r.codiceFiscale },
        ricette: [],
      };
      groups.set(id, g);
    }
    return g;
  };

  const ourEntries = ours
    .map((r) => ({ r, ora: r.sentAt ?? r.paperPrintedAt ?? r.preparedAt }))
    .sort((a, b) => a.ora.getTime() - b.ora.getTime());
  for (const { r, ora } of ourEntries) {
    const farmaci = lines
      .filter(
        (l) =>
          l.prescriptionId === r.id &&
          !isServiceLine(l) &&
          !(l.therapyId && hiddenTherapies.has(l.therapyId)),
      )
      .map((l) => ({
        farmaco: drugName(l),
        principioAttivo: l.activeIngredient,
        aic: l.drugAic,
        confezioni: l.quantity,
      }));
    // Una ricetta di sole prestazioni, o di sole righe riservate, qui non c'è.
    if (farmaci.length === 0) continue;
    groupOf(r.patientId, r).ricette.push({
      id: r.id,
      tipo: r.tipo,
      stato: r.stato as 'sent' | 'paper',
      ora,
      nre: r.nre,
      medico: r.medico,
      programma: null,
      farmaci,
    });
  }

  // Le ricette fatte con un altro programma: una riga per farmaco, riunite per NRE.
  const pastGroups = new Map<string, DayPrescription>();
  for (const { h, ...r } of past) {
    if (
      !reservedOk(r.archiveId) &&
      revealsReserved(
        h,
        reserved.filter((t) => t.patientId === h.patientId),
      )
    )
      continue;
    const key = `${h.patientId}:${h.nre ?? h.id}`;
    let entry = pastGroups.get(key);
    if (!entry) {
      entry = {
        id: `passata:${h.id}`,
        tipo: null,
        stato: 'altro_programma',
        ora: null,
        nre: h.nre,
        medico: h.prescriberName,
        programma: h.sourceProgram,
        farmaci: [],
      };
      pastGroups.set(key, entry);
      groupOf(h.patientId, r).ricette.push(entry);
    }
    entry.farmaci.push({
      farmaco: drugName(h),
      principioAttivo: h.activeIngredient,
      aic: h.drugAic,
      confezioni: h.quantity,
    });
  }

  // Per cognome e nome, come le altre sezioni della pagina; dentro, dalla prima ricetta del giorno.
  const pazienti = [...groups.values()].sort(
    (a, b) =>
      a.paziente.cognome.localeCompare(b.paziente.cognome, 'it', { sensitivity: 'base' }) ||
      a.paziente.nome.localeCompare(b.paziente.nome, 'it', { sensitivity: 'base' }) ||
      a.paziente.id.localeCompare(b.paziente.id),
  );
  for (const g of pazienti)
    g.ricette.sort((a, b) =>
      a.ora && b.ora ? a.ora.getTime() - b.ora.getTime() : a.ora ? -1 : b.ora ? 1 : 0,
    );

  // Prima di restituire i dati, il registro: una riga per paziente mostrato. Il paziente solo è già
  // registrato dalla sua guardia.
  if (!patientId)
    await logAccessForPatients(
      db,
      pazienti.map((g) => g.paziente.id),
      {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'lettura_ricette_del_giorno',
        outcome: 'consentito',
        workstation: actor.workstation,
        details: { il: day },
      },
    );

  const drugs = pazienti.flatMap((g) => g.ricette.flatMap((r) => r.farmaci));
  return {
    ...empty,
    pazienti,
    totali: {
      pazienti: pazienti.length,
      ricette: pazienti.reduce((n, g) => n + g.ricette.length, 0),
      confezioni: drugs.reduce((n, d) => n + (d.confezioni ?? 0), 0),
      senzaQuantita: drugs.filter((d) => d.confezioni === null).length,
    },
  };
}
