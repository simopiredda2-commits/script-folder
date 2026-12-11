import {
  parseStudioScaleText,
  STUDIO_SCALE_DECLARATION,
  studioScaleKey,
  type StudioScaleItem,
} from '@mmg/domain';
import type { Scale } from '@mmg/reference';
import { and, asc, desc, eq, isNull, max } from 'drizzle-orm';
import type { Database } from '../db/client';
import { appUser, studioScale } from '../db/schema';
import type { Tx } from '../db/tx';
import { HttpError } from '../http/errors';

/**
 * Le scale dello studio (D468): quelle che lo studio ha il diritto di usare e che il produttore del
 * programma non distribuisce (Barthel, Lawton, Katz e le altre di altri autori, D467). Le scrive un
 * titolare nel testo semplice di `parseStudioScaleText`, con la dichiarazione dello studio; si
 * compilano come le scale del catalogo, che non cambia.
 */

type Reader = Pick<Database, 'select'> | Tx;

const columns = {
  id: studioScale.id,
  chiave: studioScale.scaleKey,
  versione: studioScale.version,
  nome: studioScale.name,
  fonte: studioScale.source,
  istruzioni: studioScale.instructions,
  voci: studioScale.items,
  testo: studioScale.sourceText,
  dichiarazione: studioScale.declaration,
  autore: appUser.displayName,
  il: studioScale.createdAt,
  ritirataIl: studioScale.withdrawnAt,
};

export type StudioScaleRow = {
  id: string;
  chiave: string;
  versione: number;
  nome: string;
  fonte: string;
  istruzioni: string | null;
  voci: StudioScaleItem[];
  testo: string;
  dichiarazione: string;
  autore: string;
  il: Date;
  ritirataIl: Date | null;
};

/** La scala dello studio come una scala del catalogo: chiavi delle voci e risposte in ordine. */
export function studioScaleAsScale(r: StudioScaleRow): Scale {
  const voci = r.voci.map((v, i) => ({
    chiave: `v${i + 1}`,
    testo: v.testo,
    opzioni: v.opzioni.map((o, j) => ({ chiave: `r${j + 1}`, testo: o.testo, punti: o.punti })),
  }));
  const sum = (pick: (p: number[]) => number) =>
    voci.reduce((t, v) => t + pick(v.opzioni.map((o) => o.punti)), 0);
  return {
    chiave: r.chiave,
    versione: `v${r.versione}`,
    nome: r.nome,
    titolo: r.nome,
    ...(r.istruzioni ? { istruzioni: r.istruzioni } : {}),
    voci,
    note_fonte: [],
    fonti: [],
    licenza: r.dichiarazione,
    note_trascrizione: [],
    scritto_da: r.autore,
    scritto_il: r.il.toISOString().slice(0, 10),
    controllato_da: null,
    minimo: sum((p) => Math.min(...p)),
    massimo: sum((p) => Math.max(...p)),
    dello_studio: { fonte: r.fonte, dichiarazione: r.dichiarazione },
  };
}

/** Le scale dello studio, dalla più recente; senza `tutte`, solo quelle non ritirate. */
export async function studioScalesOf(
  db: Reader,
  studioId: string,
  opts: { tutte?: boolean } = {},
): Promise<StudioScaleRow[]> {
  const where = opts.tutte
    ? eq(studioScale.studioId, studioId)
    : and(eq(studioScale.studioId, studioId), isNull(studioScale.withdrawnAt));
  return db
    .select(columns)
    .from(studioScale)
    .innerJoin(appUser, eq(appUser.id, studioScale.authorUserId))
    .where(where)
    .orderBy(asc(studioScale.name), desc(studioScale.version));
}

/**
 * Aggiunge una scala, o la versione nuova di una scala non ritirata (`sostituisce`), che ritira la
 * vecchia. La chiave viene dal nome; una scala in uso con lo stesso nome si cambia con una versione
 * nuova, non se ne aggiunge un'altra.
 */
export async function addStudioScale(
  tx: Tx,
  input: { studioId: string; userId: string; testo: string; sostituisce?: string },
  now: Date,
): Promise<{ id: string; chiave: string; versione: number; ritirata: string | null }> {
  const parsed = parseStudioScaleText(input.testo);
  if (!parsed.ok) throw new HttpError(400, parsed.errori.join(' '), { problemi: parsed.errori });
  const s = parsed.scala;
  let key = studioScaleKey(s.nome);
  let replaced: string | null = null;
  if (input.sostituisce) {
    const [old] = await tx
      .select({
        id: studioScale.id,
        chiave: studioScale.scaleKey,
        ritirata: studioScale.withdrawnAt,
      })
      .from(studioScale)
      .where(and(eq(studioScale.id, input.sostituisce), eq(studioScale.studioId, input.studioId)))
      .for('update');
    if (!old) throw new HttpError(404, 'Scala dello studio non trovata');
    if (old.ritirata) throw new HttpError(409, 'La scala è già ritirata: se ne aggiunge una nuova');
    key = old.chiave;
    replaced = old.id;
  } else {
    const [active] = await tx
      .select({ id: studioScale.id })
      .from(studioScale)
      .where(
        and(
          eq(studioScale.studioId, input.studioId),
          eq(studioScale.scaleKey, key),
          isNull(studioScale.withdrawnAt),
        ),
      );
    if (active)
      throw new HttpError(
        409,
        `C’è già una scala dello studio con questo nome: se ne scrive una versione nuova`,
      );
  }
  const [last] = await tx
    .select({ v: max(studioScale.version) })
    .from(studioScale)
    .where(and(eq(studioScale.studioId, input.studioId), eq(studioScale.scaleKey, key)));
  const version = (last?.v ?? 0) + 1;
  if (replaced)
    await tx
      .update(studioScale)
      .set({ withdrawnAt: now, withdrawnBy: input.userId })
      .where(eq(studioScale.id, replaced));
  const [row] = await tx
    .insert(studioScale)
    .values({
      studioId: input.studioId,
      scaleKey: key,
      version,
      name: s.nome,
      source: s.fonte,
      instructions: s.istruzioni,
      items: s.voci,
      sourceText: input.testo.replace(/\r\n?/g, '\n').trim(),
      declaration: STUDIO_SCALE_DECLARATION,
      authorUserId: input.userId,
      createdAt: now,
    })
    .returning({ id: studioScale.id });
  return { id: row!.id, chiave: key, versione: version, ritirata: replaced };
}

/** Ritira una scala dello studio: non si propone più; le scale compilate restano. */
export async function withdrawStudioScale(
  tx: Tx,
  input: { studioId: string; userId: string; id: string },
  now: Date,
): Promise<{ chiave: string; versione: number }> {
  const [old] = await tx
    .select({
      chiave: studioScale.scaleKey,
      versione: studioScale.version,
      ritirata: studioScale.withdrawnAt,
    })
    .from(studioScale)
    .where(and(eq(studioScale.id, input.id), eq(studioScale.studioId, input.studioId)))
    .for('update');
  if (!old) throw new HttpError(404, 'Scala dello studio non trovata');
  if (old.ritirata) throw new HttpError(409, 'La scala è già ritirata');
  await tx
    .update(studioScale)
    .set({ withdrawnAt: now, withdrawnBy: input.userId })
    .where(eq(studioScale.id, input.id));
  return { chiave: old.chiave, versione: old.versione };
}
