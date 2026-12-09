import {
  RELATIVE_ROLES,
  relativeIssues,
  relativeLabel,
  relativeRole,
  relativeRoleOfDb,
  relativeSchema,
  representationOn,
  type RelativeInput,
} from '@mmg/domain';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { assertNoIssues } from '../clinical/entries';
import type { Database } from '../db/client';
import { patientRelative } from '../db/schema';
import type { Tx } from '../db/tx';
import { HttpError } from '../http/errors';

/**
 * Genitori, tutori e familiari di riferimento del paziente (D316, requisito lombardo F1.5): chi
 * sono, i recapiti e, per il consenso, chi rappresenta il paziente oggi secondo la legge 219/2017
 * (le regole stanno in `@mmg/domain`, `representationOn`). Li scrive chi gestisce l'anagrafica,
 * segreteria compresa; non si cancellano: «Togli» scrive chi e quando.
 */

type RelativeRow = typeof patientRelative.$inferSelect;

/** Il familiare come lo mostra la cartella, con la rappresentanza di oggi e il perché. */
export function relativeView(r: RelativeRow, patientBirthDate: string, today: string) {
  const role = relativeRoleOfDb(r.role)!;
  const rep = representationOn(
    {
      role: r.role,
      healthRepresentation: r.healthRepresentation,
      informationDelegate: r.informationDelegate,
      validFrom: r.validFrom,
      validTo: r.validTo,
      removed: r.removedAt !== null,
    },
    patientBirthDate,
    today,
  );
  return {
    id: r.id,
    ruolo: role.key,
    ruoloNome: role.label,
    relazione: r.relationship,
    cognome: r.lastName,
    nome: r.firstName,
    codiceFiscale: r.fiscalCode,
    telefono: r.phone,
    email: r.email,
    rappresentanzaSanitaria: r.healthRepresentation,
    provvedimento: r.courtOrder,
    dal: r.validFrom,
    al: r.validTo,
    note: r.notes,
    /** Assiste il paziente nella vita di ogni giorno (D421). */
    assiste: r.assists,
    /** Incaricato dal paziente di ricevere le informazioni e di esprimere il consenso (D421). */
    incaricato: r.informationDelegate,
    etichetta: relativeLabel(r),
    rappresenta: rep.represents,
    perche: rep.reason,
  };
}
export type RelativeView = ReturnType<typeof relativeView>;

/** Il corpo di una richiesta, controllato: i campi e i problemi in chiaro (400). */
export function parseRelative(body: unknown): RelativeInput {
  const r = relativeSchema.parse(body);
  assertNoIssues(relativeIssues(r));
  return r;
}

const columns = (b: RelativeInput) => ({
  role: relativeRole(b.ruolo).db,
  relationship: b.relazione || null,
  lastName: b.cognome,
  firstName: b.nome,
  fiscalCode: b.codiceFiscale || null,
  phone: b.telefono || null,
  email: b.email || null,
  // La rappresentanza in ambito sanitario vale solo per l'amministratore di sostegno.
  healthRepresentation: b.ruolo === 'amministratore_sostegno' && !!b.rappresentanzaSanitaria,
  courtOrder: b.provvedimento || null,
  validFrom: b.dal || null,
  validTo: b.al || null,
  notes: b.note || null,
  assists: !!b.assiste,
  informationDelegate: !!b.incaricato,
});

/** La stessa persona (codice fiscale) con lo stesso ruolo c'è già: si cambia quella. */
async function assertNotTwice(tx: Tx, patientId: string, b: RelativeInput, except?: string) {
  if (!b.codiceFiscale) return;
  const same = await tx
    .select({ id: patientRelative.id })
    .from(patientRelative)
    .where(
      and(
        eq(patientRelative.patientId, patientId),
        eq(patientRelative.fiscalCode, b.codiceFiscale),
        eq(patientRelative.role, relativeRole(b.ruolo).db),
        isNull(patientRelative.removedAt),
      ),
    );
  if (same.some((r) => r.id !== except))
    throw new HttpError(409, 'Questa persona è già fra i familiari, con lo stesso ruolo');
}

async function current(tx: Tx, patientId: string, relativeId: string) {
  const [r] = await tx
    .select()
    .from(patientRelative)
    .where(and(eq(patientRelative.id, relativeId), eq(patientRelative.patientId, patientId)));
  if (!r) throw new HttpError(404, 'Familiare non trovato');
  if (r.removedAt) throw new HttpError(409, 'Il familiare è già stato tolto');
  return r;
}

export async function insertRelative(
  tx: Tx,
  patientId: string,
  userId: string,
  b: RelativeInput,
  at: Date,
) {
  await assertNotTwice(tx, patientId, b);
  const [row] = await tx
    .insert(patientRelative)
    .values({ patientId, ...columns(b), createdBy: userId, createdAt: at, updatedAt: at })
    .returning({ id: patientRelative.id });
  return row!.id;
}

/** Il familiare riscritto per intero: lo storico tiene la versione di prima. */
export async function updateRelative(
  tx: Tx,
  patientId: string,
  relativeId: string,
  b: RelativeInput,
  at: Date,
) {
  await current(tx, patientId, relativeId);
  await assertNotTwice(tx, patientId, b, relativeId);
  await tx
    .update(patientRelative)
    .set({ ...columns(b), updatedAt: at })
    .where(eq(patientRelative.id, relativeId));
}

/** «Togli»: la riga resta, con chi e quando; non si vede più fra i familiari. */
export async function removeRelative(
  tx: Tx,
  patientId: string,
  relativeId: string,
  userId: string,
  at: Date,
) {
  await current(tx, patientId, relativeId);
  await tx
    .update(patientRelative)
    .set({ removedAt: at, removedBy: userId, updatedAt: at })
    .where(eq(patientRelative.id, relativeId));
}

const ROLE_ORDER = new Map<string, number>(RELATIVE_ROLES.map((r, i) => [r.db, i]));

/** I familiari del paziente, quelli non tolti: prima genitori e tutori, poi gli altri. */
export async function relativesOf(
  db: Database | Tx,
  patientId: string,
  patientBirthDate: string,
  today: string,
): Promise<RelativeView[]> {
  const rows = await db
    .select()
    .from(patientRelative)
    .where(and(eq(patientRelative.patientId, patientId), isNull(patientRelative.removedAt)))
    .orderBy(
      asc(patientRelative.lastName),
      asc(patientRelative.firstName),
      asc(patientRelative.id),
    );
  return rows
    .sort((a, b) => (ROLE_ORDER.get(a.role) ?? 99) - (ROLE_ORDER.get(b.role) ?? 99))
    .map((r) => relativeView(r, patientBirthDate, today));
}

/**
 * Chi rappresenta il paziente oggi, per la fascia della cartella e per «Espresso da» nei
 * consensi: nome, ruolo, recapiti e perché.
 */
export async function representativesOf(
  db: Database | Tx,
  patientId: string,
  patientBirthDate: string,
  today: string,
) {
  return (await relativesOf(db, patientId, patientBirthDate, today))
    .filter((r) => r.rappresenta)
    .map((r) => ({
      id: r.id,
      etichetta: r.etichetta,
      ruoloNome: r.ruoloNome,
      nome: r.nome,
      cognome: r.cognome,
      telefono: r.telefono,
      email: r.email,
      perche: r.perche,
    }));
}

/** Chi assiste il paziente (D421), per la fascia della cartella: nome, relazione e telefono. */
export async function caregiversOf(
  db: Database | Tx,
  patientId: string,
  patientBirthDate: string,
  today: string,
) {
  return (await relativesOf(db, patientId, patientBirthDate, today))
    .filter((r) => r.assiste)
    .map((r) => ({ id: r.id, etichetta: r.etichetta, telefono: r.telefono }));
}
