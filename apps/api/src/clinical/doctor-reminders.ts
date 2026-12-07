import { entryTypeOf } from '@mmg/domain';
import { and, asc, eq, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm';
import type { Database } from '../db/client';
import type { Actor } from '../auth/service';
import { clinicalEntry, patient, therapy } from '../db/schema';
import { visibleArchives } from '../patients/access';
import { entryKindLabel, entryTexts } from '../patients/timeline';

/** Un testo lungo accorciato a una riga di Oggi, sull'ultima parola intera (D314). */
export function shortText(text: string | null, max = 140): string | null {
  const t = text?.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`;
}

/** Un promemoria scritto dal medico, su una voce della cartella o su una terapia. */
export interface DoctorReminder {
  voceId: string | null;
  terapiaId: string | null;
  pazienteId: string;
  nome: string;
  cognome: string;
  /** La data «Promemoria il» scritta dal medico. */
  data: string;
  /** Il tipo della voce per la pagina delle voci del paziente; null per le terapie. */
  tipo: string | null;
  etichetta: string;
  titolo: string;
  testo: string | null;
  note: string | null;
  /** Vero se chi guarda può segnarlo come fatto o spostarlo: chi scrive le voci dell'archivio. */
  puoSegnare: boolean;
}

/**
 * I promemoria che il medico scrive sulle voci della cartella e sulle terapie, non ancora fatti
 * (D314, D376): lo scadenzario di Oggi, fino al giorno, e l'elenco di tutti, anche futuri (D391).
 * Il programma non propone controlli da sé (D294): mostra solo le date scritte dal medico. Li vede
 * chi legge le voci dell'archivio; le voci e le terapie riservate chi le legge, le voci annullate
 * nessuno. Null a chi non legge le voci: niente elenco, non uno vuoto. Dal più vecchio; a parità
 * di giorno, per paziente. Con `limit`, al più tanti per tipo: `cutFrom` è il giorno da cui
 * l'elenco non è più completo (null se lo è).
 */
export async function doctorReminders(
  db: Database,
  actor: Actor,
  options: { upTo?: string; limit?: number } = {},
): Promise<{ rows: DoctorReminder[]; cutFrom: string | null } | null> {
  const entryArchives = await visibleArchives(db, actor, 'clinical.diary.read');
  if (!entryArchives.length) return null;
  const writeArchives = await visibleArchives(db, actor, 'clinical.write');
  const reservedArchives = await visibleArchives(db, actor, 'reserved.read');
  const { upTo: until, limit } = options;

  const entriesQuery = db
    .select({
      id: clinicalEntry.id,
      kind: clinicalEntry.kind,
      note: clinicalEntry.notes,
      data: clinicalEntry.reminderOn,
      pazienteId: patient.id,
      nome: patient.firstName,
      cognome: patient.lastName,
      archivio: patient.archiveId,
    })
    .from(clinicalEntry)
    .innerJoin(patient, eq(patient.id, clinicalEntry.patientId))
    .where(
      and(
        inArray(patient.archiveId, entryArchives),
        eq(clinicalEntry.status, 'active'),
        isNotNull(clinicalEntry.reminderOn),
        until ? lte(clinicalEntry.reminderOn, until) : undefined,
        isNull(clinicalEntry.reminderDoneAt),
        reservedArchives.length
          ? or(eq(clinicalEntry.reserved, false), inArray(patient.archiveId, reservedArchives))
          : eq(clinicalEntry.reserved, false),
      ),
    )
    .orderBy(
      asc(clinicalEntry.reminderOn),
      asc(patient.lastName),
      asc(patient.firstName),
      asc(clinicalEntry.id),
    )
    .$dynamic();
  const entries = await (limit === undefined ? entriesQuery : entriesQuery.limit(limit + 1));
  // I promemoria sulle terapie, come sulle voci (D376): agli stessi, con le stesse riservate.
  const therapiesQuery = db
    .select({
      id: therapy.id,
      farmaco: therapy.drugName,
      note: therapy.doctorNotes,
      data: therapy.reminderOn,
      pazienteId: patient.id,
      nome: patient.firstName,
      cognome: patient.lastName,
      archivio: patient.archiveId,
    })
    .from(therapy)
    .innerJoin(patient, eq(patient.id, therapy.patientId))
    .where(
      and(
        inArray(patient.archiveId, entryArchives),
        isNotNull(therapy.reminderOn),
        until ? lte(therapy.reminderOn, until) : undefined,
        isNull(therapy.reminderDoneAt),
        reservedArchives.length
          ? or(eq(therapy.reserved, false), inArray(patient.archiveId, reservedArchives))
          : eq(therapy.reserved, false),
      ),
    )
    .orderBy(asc(therapy.reminderOn), asc(therapy.id))
    .$dynamic();
  const therapies = await (limit === undefined ? therapiesQuery : therapiesQuery.limit(limit + 1));

  // Oltre il limite l'elenco si ferma al giorno del primo promemoria escluso, per tutti e due i tipi:
  // fino al giorno prima è completo, e chi guarda lo sa (niente tagli muti).
  const cutFrom =
    [entries, therapies]
      .filter((rows) => limit !== undefined && rows.length > limit)
      .map((rows) => rows[limit!]!.data!)
      .sort()[0] ?? null;
  const keptEntries = cutFrom ? entries.filter((r) => r.data! < cutFrom) : entries;
  const keptTherapies = cutFrom ? therapies.filter((r) => r.data! < cutFrom) : therapies;
  const texts = await entryTexts(
    db,
    keptEntries.map((r) => r.id),
  );

  const rows = [
    ...keptEntries.map((r): DoctorReminder => {
      const text = texts.get(r.id);
      return {
        voceId: r.id,
        terapiaId: null,
        pazienteId: r.pazienteId,
        nome: r.nome,
        cognome: r.cognome,
        data: r.data!,
        tipo: entryTypeOf(r.kind) ?? null,
        etichetta: entryKindLabel(r.kind),
        titolo: shortText(text?.titolo ?? entryKindLabel(r.kind))!,
        testo: shortText(text?.testo ?? null),
        note: shortText(r.note),
        puoSegnare: writeArchives.includes(r.archivio),
      };
    }),
    ...keptTherapies.map((r): DoctorReminder => ({
      voceId: null,
      terapiaId: r.id,
      pazienteId: r.pazienteId,
      nome: r.nome,
      cognome: r.cognome,
      data: r.data!,
      tipo: null,
      etichetta: 'Terapia',
      titolo: shortText(r.farmaco)!,
      testo: shortText(r.note),
      note: null,
      puoSegnare: writeArchives.includes(r.archivio),
    })),
  ].sort(
    (a, b) =>
      a.data.localeCompare(b.data) ||
      a.cognome.localeCompare(b.cognome, 'it') ||
      a.nome.localeCompare(b.nome, 'it'),
  );
  return { rows, cutFrom };
}
