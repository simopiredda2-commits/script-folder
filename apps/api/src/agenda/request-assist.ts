import { can } from '@mmg/domain';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { logAccess } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { patientRequest, therapy, type RequestMessage } from '../db/schema';
import { HttpError } from '../http/errors';
import { guardPatient } from '../patients/access';
import type { createAgendaService } from './service';

/**
 * Il pulsante dell'IA su ogni richiesta (D462, richiesta di Simone del 10/12/2026): l'operatore,
 * medico o segreteria, sceglie se farlo intervenire. Per una richiesta di ricetta riconosce nelle
 * parole del paziente le sue terapie in corso e, con la conferma di chi lavora la richiesta,
 * prepara le bozze per il medico, che le convalida con la firma; per un allegato in PDF o in
 * immagine porta il referto alla lettura dei valori (D370), che il medico conferma (D371).
 *
 * Non è un dispositivo medico (regola 3): non propone farmaci nuovi né dosi, riconosce solo quali
 * delle terapie già in cartella il paziente ha nominato, come una ricerca. Tutto si calcola qui,
 * senza servizi esterni (regola 7).
 */

/** Parole che non distinguono un farmaco: sali, forme, confezioni, parole d'uso comune. */
const NOT_A_NAME = new Set([
  'acido',
  'sodio',
  'sodico',
  'sodica',
  'potassio',
  'potassico',
  'potassica',
  'magnesio',
  'cloridrato',
  'idrocloruro',
  'dicloridrato',
  'maleato',
  'besilato',
  'mesilato',
  'tartrato',
  'succinato',
  'fumarato',
  'citrato',
  'solfato',
  'fosfato',
  'idrato',
  'monoidrato',
  'diidrato',
  'triidrato',
  'emiidrato',
  'sesquiidrato',
  'bromuro',
  'ioduro',
  'acetato',
  'lattato',
  'gluconato',
  'carbonato',
  'ossido',
  'sale',
  'sali',
  'base',
  'anidro',
  'propionato',
  'dipropionato',
  'furoato',
  'valerato',
  'butirrato',
  'compresse',
  'compressa',
  'capsule',
  'capsula',
  'rigide',
  'molli',
  'rivestite',
  'film',
  'gastroresistenti',
  'gastroresistente',
  'rilascio',
  'prolungato',
  'modificato',
  'orale',
  'orali',
  'soluzione',
  'sospensione',
  'gocce',
  'sciroppo',
  'bustine',
  'bustina',
  'polvere',
  'granulato',
  'crema',
  'pomata',
  'unguento',
  'spray',
  'nasale',
  'cerotto',
  'cerotti',
  'transdermico',
  'iniettabile',
  'fiale',
  'fiala',
  'flacone',
  'flaconcino',
  'siringa',
  'siringhe',
  'preriempita',
  'penna',
  'blister',
  'confezione',
  'confezioni',
  'dose',
  'dosi',
  'microgrammi',
  'milligrammi',
  'unita',
  'farmaco',
  'farmaci',
  'medicina',
  'medicine',
  'medicinale',
  'medicinali',
  'ricetta',
  'ricette',
  'dimostrativo',
  'dimostrativa',
  'prova',
]);

/** Le lettere senza accenti, in minuscolo. */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Le parole di almeno quattro lettere. */
const wordsOf = (s: string) =>
  fold(s)
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 4);

/** Distanza di modifica fra due parole (inserire, togliere, cambiare una lettera). */
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(
        prev[j]! + 1,
        cur[j - 1]! + 1,
        prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    prev = cur;
  }
  return prev[b.length]!;
}

/**
 * La parola del paziente nomina il farmaco: uguale, o con la fine diversa («cardioaspirina» per
 * CARDIOASPIRIN), o con una lettera sbagliata (due, nelle parole lunghe).
 */
function names(token: string, term: string): boolean {
  if (token === term) return true;
  if (
    Math.min(token.length, term.length) >= 5 &&
    Math.abs(token.length - term.length) <= 3 &&
    (token.startsWith(term) || term.startsWith(token))
  )
    return true;
  return term.length >= 6 && editDistance(token, term) <= (term.length >= 9 ? 2 : 1);
}

/** «Le solite», «le stesse ricette», «tutte le terapie»: il paziente chiede quelle di sempre. */
const USUAL =
  /\b(solit[aeio]|abitual[ei]|(tutt[aeio]|stess[aei]) (le |i |gli )?(mie |miei )?(terapie|ricette|farmaci|medicine|medicinali|pastiglie|compresse))\b/;

/** I nomi con cui si riconosce una terapia: il primo del farmaco e quelli del principio attivo. */
export function therapyTerms(t: { drugName: string; activeIngredient: string | null }) {
  const brand = wordsOf(t.drugName).find((w) => !NOT_A_NAME.has(w));
  const ingredient = wordsOf(t.activeIngredient ?? '').filter(
    (w) => w.length >= 5 && !NOT_A_NAME.has(w),
  );
  return [...new Set([...(brand ? [brand] : []), ...ingredient])];
}

/**
 * Quali terapie il paziente nomina nel testo (D462): per ognuna le parole trovate. Con nessuna
 * nominata e «le solite» nel testo, `usual` è vero.
 */
export function matchTherapies<
  T extends { id: string; drugName: string; activeIngredient: string | null },
>(text: string, therapies: T[]): { found: Map<string, string[]>; usual: boolean } {
  const tokens = [...new Set(wordsOf(text))].filter((w) => !NOT_A_NAME.has(w));
  const found = new Map<string, string[]>();
  for (const t of therapies) {
    const terms = therapyTerms(t);
    const hits = tokens.filter((tok) => terms.some((term) => names(tok, term)));
    if (hits.length) found.set(t.id, hits);
  }
  return { found, usual: found.size === 0 && USUAL.test(fold(text)) };
}

/** I tipi di file che la lettura dei referti sa leggere (D370). */
const READABLE = new Set(['application/pdf', 'image/jpeg', 'image/png']);

const prepareInput = z
  .object({
    terapie: z.array(z.uuid()).min(1, 'Scegli almeno una terapia').max(20),
    /** Le ricette di questa richiesta sono già state preparate: si preparano di nuovo. */
    ancora: z.boolean().optional(),
  })
  .strict();

export function createRequestAssist(deps: {
  db: Database;
  now: () => Date;
  agenda: ReturnType<typeof createAgendaService>;
  prepareRepeat: (actor: Actor, patientId: string, body: unknown) => Promise<string[]>;
}) {
  const { db, now, agenda } = deps;

  /** Il testo che dice che cosa chiede il paziente: la richiesta e le sue risposte. */
  const patientWords = (text: string | null, messages: RequestMessage[] | null) =>
    [text ?? '', ...(messages ?? []).filter((m) => m.da === 'paziente').map((m) => m.testo)].join(
      '\n',
    );

  return {
    /** Che cosa propone l'IA per la richiesta, senza cambiare niente (D462). */
    async propose(actor: Actor & { workstation?: string }, rawId: unknown) {
      const id = z.uuid().parse(rawId);
      const { r } = await agenda.manageable(actor, id);
      const allegati = (r.appAttachments ?? []).map((a) => ({
        id: a.id,
        nome: a.nome,
        tipo: a.tipo,
        leggibile: READABLE.has(a.tipo),
      }));
      const preparate = r.assisted ?? [];
      if (r.kind !== 'therapy_repeat') {
        await logAccess(db, {
          studioId: actor.studioId,
          userId: actor.userId,
          patientId: r.patientId,
          action: 'richiesta_ia',
          outcome: 'consentito',
          workstation: actor.workstation,
          details: { richiestaId: id, proposta: 'allegati', allegati: allegati.length },
        });
        return { tipo: 'altro' as const, terapie: [], solite: false, allegati, preparate };
      }
      // Le terapie come le vede chi lavora la richiesta: la segreteria senza le riservate.
      const { context } = await guardPatient(
        db,
        actor,
        r.patientId,
        'therapy.read',
        'richiesta_ia',
        undefined,
        { richiestaId: id },
      );
      const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
      const rows = await db
        .select()
        .from(therapy)
        .where(
          and(
            eq(therapy.patientId, r.patientId),
            inArray(therapy.status, ['active', 'suspended']),
            reservedAllowed ? undefined : eq(therapy.reserved, false),
          ),
        )
        .orderBy(therapy.drugName);
      const { found, usual } = matchTherapies(patientWords(r.text, r.messages), rows);
      const terapie = rows.map((t) => {
        const allowed = can(actor, 'prescription.draft_repeat', {
          ...context,
          resource: { therapyKind: t.kind, reserved: t.reserved },
          now: now(),
        }).allowed;
        const motivo =
          t.status !== 'active'
            ? 'sospesa'
            : !allowed
              ? t.kind === 'chronic'
                ? 'la ripete solo il medico'
                : 'non è cronica: la prescrive il medico'
              : null;
        const parole = found.get(t.id) ?? [];
        return {
          id: t.id,
          farmaco: t.drugName,
          principioAttivo: t.activeIngredient,
          posologia:
            [[t.dose, t.doseUnit].filter(Boolean).join(' '), t.frequency]
              .filter(Boolean)
              .join(', ') || null,
          ripetibile: motivo === null,
          motivo,
          parole,
          proposta: motivo === null && (parole.length > 0 || usual),
        };
      });
      return { tipo: 'ricetta' as const, terapie, solite: usual, allegati, preparate };
    },

    /**
     * Prepara le ricette delle terapie scelte (D462), con le regole della ripetizione (D37): per
     * il medico, che le convalida con la firma. La richiesta passa al medico.
     */
    async prepare(actor: Actor & { workstation?: string }, rawId: unknown, body: unknown) {
      const id = z.uuid().parse(rawId);
      const input = prepareInput.parse(body);
      const { r } = await agenda.manageable(actor, id);
      if (r.kind !== 'therapy_repeat')
        throw new HttpError(409, 'L’IA prepara le ricette solo per le richieste di ricetta');
      if (r.status !== 'open' && r.status !== 'for_doctor')
        throw new HttpError(409, 'La richiesta non è da trattare: le ricette non si preparano');
      if (r.assisted?.length && !input.ancora)
        throw new HttpError(
          409,
          'Le ricette di questa richiesta sono già preparate: per prepararle di nuovo, confermalo',
        );
      const ricette = await deps.prepareRepeat(actor, r.patientId, { terapie: input.terapie });
      const drugs = await db
        .select({ name: therapy.drugName })
        .from(therapy)
        .where(and(eq(therapy.patientId, r.patientId), inArray(therapy.id, input.terapie)));
      await db
        .update(patientRequest)
        .set({
          assisted: [
            ...(r.assisted ?? []),
            {
              il: now().toISOString(),
              da: actor.displayName,
              ricette,
              farmaci: drugs.map((d) => d.name),
            },
          ],
        })
        .where(eq(patientRequest.id, id));
      if (!r.takenBy) await agenda.takeRequest(actor, id);
      if (r.status === 'open') await agenda.setRequestStatus(actor, id, { stato: 'for_doctor' });
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        patientId: r.patientId,
        action: 'richiesta_ia',
        outcome: 'consentito',
        workstation: actor.workstation,
        details: { richiestaId: id, ricette: ricette.length, terapie: input.terapie.length },
      });
      return { ricette, stato: 'for_doctor' as const };
    },
  };
}
