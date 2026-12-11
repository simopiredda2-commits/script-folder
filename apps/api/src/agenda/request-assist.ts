import { can } from '@mmg/domain';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { logAccess } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import { patientRequest, therapy, type RequestMessage } from '../db/schema';
import { HttpError } from '../http/errors';
import { guardPatient } from '../patients/access';
import { listPrescribedServices } from '../prescriptions/prescribed';
import { studioDate } from '../prescriptions/rules-check';
import type { createAgendaService } from './service';

/**
 * Il pulsante dell'IA su ogni richiesta (D462, richiesta di Simone del 10/12/2026): l'operatore,
 * medico o segreteria, sceglie se farlo intervenire. Per una richiesta di ricetta riconosce nelle
 * parole del paziente le sue terapie in corso e, con la conferma di chi lavora la richiesta,
 * prepara le bozze per il medico, che le convalida con la firma; per un allegato in PDF o in
 * immagine porta il referto alla lettura dei valori (D370), che il medico conferma (D371). Per una
 * richiesta di impegnativa riconosce le visite e gli esami già prescritti al paziente (D463, D464):
 * la segreteria li sceglie per il medico, il medico li mette nella ricetta in corso e la firma.
 *
 * Non è un dispositivo medico (regola 3): non propone farmaci, visite o esami nuovi né dosi,
 * riconosce solo quali delle terapie e delle prestazioni già in cartella il paziente ha nominato,
 * come una ricerca. Tutto si calcola qui,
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

/**
 * Parole che non nominano una visita o un esame: articoli, preposizioni e parole d'uso comune
 * (D464). Non sono mai nomi di una prestazione.
 */
const NOT_A_SERVICE = new Set([
  'della',
  'delle',
  'dello',
  'degli',
  'nella',
  'nelle',
  'nello',
  'negli',
  'sulla',
  'sulle',
  'sullo',
  'sugli',
  'alla',
  'alle',
  'allo',
  'agli',
  'dalla',
  'dalle',
  'dallo',
  'dagli',
  'come',
  'dopo',
  'prima',
  'senza',
  'oppure',
  'anche',
  'ogni',
  'fino',
  'altro',
  'altri',
  'altra',
  'altre',
  'oltre',
  'mediante',
  'eventuale',
  'eventuali',
  'incluso',
  'inclusa',
  'inclusi',
  'compreso',
  'compresa',
  'compresi',
  'escluso',
  'esclusi',
  'associabile',
  'singolo',
  'singola',
  'singoli',
  'codice',
  'codici',
  'impegnativa',
  'impegnative',
  'ricetta',
  'ricette',
  'grazie',
  'buongiorno',
  'buonasera',
  'dottore',
  'dottoressa',
  'vorrei',
  'potrei',
  'avere',
  'serve',
  'servono',
  'bisogno',
  'fare',
  'farmi',
  'prenotare',
]);

/** Parole di tre lettere che non sono sigle di un esame (PSA, TSH, ECG). */
const NOT_AN_ACRONYM = new Set([
  'del',
  'dei',
  'dal',
  'dai',
  'con',
  'per',
  'nel',
  'nei',
  'sul',
  'sui',
  'all',
  'una',
  'uno',
  'non',
  'piu',
  'die',
  'ore',
  'due',
  'tre',
  'max',
  'min',
  'via',
  'gli',
  'tra',
  'fra',
  'gia',
  'sua',
  'suo',
  'che',
  'chi',
  'cui',
  'mio',
  'mia',
]);

/**
 * Parole che da sole non distinguono una prestazione da un'altra: contano solo con un nome che la
 * distingue, per scegliere fra prestazioni con lo stesso nome («visita cardiologica»).
 */
const GENERIC_SERVICE = new Set([
  'visita',
  'visite',
  'esame',
  'esami',
  'controllo',
  'controlli',
  'primo',
  'successiva',
  'successivo',
  'completo',
  'completa',
  'totale',
  'analisi',
  'test',
  'dosaggio',
  'determinazione',
  'ricerca',
  'sangue',
  'accesso',
  'quantitativo',
  'quantitativa',
  'qualitativo',
  'qualitativa',
  'semplice',
  'specialistica',
  'specialistico',
  'valutazione',
  'prestazione',
  'prestazioni',
  'reflex',
]);

/** Le parole del nome della prestazione: la descrizione fino al primo punto o punto e virgola. */
export function serviceTerms(description: string) {
  const head = fold(description).split(/\.(?:\s|$)|;/)[0] ?? '';
  const words = [...new Set(head.split(/[^a-z]+/))];
  const long = words.filter((w) => w.length >= 4 && !NOT_A_SERVICE.has(w));
  return {
    /** I nomi che distinguono la prestazione, e le sigle di tre lettere. */
    names: [
      ...long.filter((w) => !GENERIC_SERVICE.has(w)),
      ...words.filter((w) => w.length === 3 && !NOT_AN_ACRONYM.has(w)),
    ],
    generic: long.filter((w) => GENERIC_SERVICE.has(w)),
  };
}

/** Stessa radice: «cardiologo» per CARDIOLOGICA, «oculista» per OCULISTICA. */
function sameStem(a: string, b: string): boolean {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n >= 6 && n >= Math.min(a.length, b.length) - 3;
}

/** La parola del paziente nomina la parola della prestazione; le sigle solo uguali. */
const namesService = (token: string, term: string) =>
  term.length === 3 || token.length === 3
    ? token === term
    : names(token, term) || sameStem(token, term);

/**
 * «Gli stessi esami», «le solite analisi», «per ripeterli»: il paziente chiede le visite e gli
 * esami dell'ultima volta, senza nominarli (D464).
 */
const USUAL_SERVICES =
  /\b(solit[aeio]|abitual[ei]|di sempre|stess[aeio]|medesim[aeio]|ripeter(e|li|le|lo|la)|rifar(e|li|le|lo|la)|ripetizione)\b/;

/** Il codice del catalogo scritto nel testo, intero: 89.7 non è 89.7A.3, né 90.27.1 è 90.27.11. */
const writesCode = (text: string, code: string) =>
  new RegExp(
    `(^|[^0-9a-z.])${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![0-9a-z]|\\.[0-9a-z])`,
    'i',
  ).test(text);

/**
 * Quali visite ed esami già prescritti il paziente nomina nel testo (D464): per ognuna le parole
 * trovate. Una prestazione è nominata quando una parola del paziente ne nomina il nome, non solo
 * «visita» o «esame». Se la stessa parola nomina più prestazioni, restano quelle con più parole
 * trovate: «ecografia della tiroide» nomina l'ecografia della tiroide, non quella dell'addome. Con
 * nessuna nominata e «gli stessi esami» nel testo, `usual` è vero.
 */
export function matchServices<T extends { id: string; codice: string; descrizione: string }>(
  text: string,
  services: T[],
): { found: Map<string, string[]>; usual: boolean } {
  const folded = fold(text);
  const tokens = [...new Set(folded.split(/[^a-z]+/))].filter(
    (w) => (w.length >= 4 && !NOT_A_SERVICE.has(w)) || (w.length === 3 && !NOT_AN_ACRONYM.has(w)),
  );
  const hits = services.map((s) => {
    const { names: own, generic } = serviceTerms(s.descrizione);
    const named = own.filter((term) => tokens.some((tok) => namesService(tok, term)));
    const words = tokens.filter((tok) => own.some((term) => namesService(tok, term)));
    const code = writesCode(text, s.codice) ? [s.codice] : [];
    const supporting = tokens.filter((tok) => generic.some((term) => namesService(tok, term)));
    const score = (named.length + code.length) * 10 + supporting.length;
    return { s, words: [...code, ...words], supporting, score };
  });
  // Per ogni parola, il punteggio più alto fra le prestazioni che nomina.
  const best = new Map<string, number>();
  for (const h of hits) for (const w of h.words) best.set(w, Math.max(best.get(w) ?? 0, h.score));
  const found = new Map<string, string[]>();
  for (const h of hits)
    if (h.words.some((w) => best.get(w) === h.score))
      found.set(h.s.id, [...h.words, ...h.supporting]);
  return { found, usual: found.size === 0 && USUAL_SERVICES.test(folded) };
}

/** I tipi di file che la lettura dei referti sa leggere (D370). */
const READABLE = new Set(['application/pdf', 'image/jpeg', 'image/png']);

/** Stati in cui la ricetta è stata prescritta davvero: inviata o stampata su carta. */
const PRESCRIBED = new Set(['sent', 'paper']);

const servicesInput = z
  .object({
    /** I codici del catalogo delle visite e degli esami scelti, fra quelli già prescritti. */
    prestazioni: z
      .array(z.string().trim().min(1).max(40))
      .min(1, 'Scegli almeno una visita o un esame')
      .max(100),
  })
  .strict();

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

  type Managed = Awaited<ReturnType<typeof agenda.manageable>>['r'];

  /** Le visite e gli esami prescritti al paziente come li vede chi lavora la richiesta. */
  async function servicesSeenBy(actor: Actor & { workstation?: string }, id: string, r: Managed) {
    const { patient: p, context } = await guardPatient(
      db,
      actor,
      r.patientId,
      'therapy.read',
      'richiesta_ia',
      undefined,
      { richiestaId: id },
    );
    const at = { ...context, now: now() };
    const { prestazioni } = await listPrescribedServices(
      db,
      now,
      r.patientId,
      can(actor, 'reserved.read', at).allowed,
    );
    return {
      p,
      prestazioni,
      /** Il medico mette le voci nella ricetta; la segreteria le sceglie per lui (D259, D375). */
      doctor: can(actor, 'prescription.draft', at).allowed,
    };
  }

  /**
   * Per una richiesta di impegnativa (D463, D464): le visite e gli esami già prescritti, spuntati
   * quelli che il paziente nomina, quelli dell'ultima volta se chiede «gli stessi esami», e quelli
   * scelti dalla segreteria per il medico. Mai voci nuove (regola 3).
   */
  async function proposeServices(actor: Actor & { workstation?: string }, id: string, r: Managed) {
    const { p, prestazioni: list, doctor } = await servicesSeenBy(actor, id, r);
    const withCode = list.filter((x) => x.codice);
    const { found, usual } = matchServices(
      patientWords(r.text, r.messages),
      withCode.map((x) => ({ id: x.chiave, codice: x.codice!, descrizione: x.descrizione })),
    );
    /** Il giorno dell'ultima ricetta fatta davvero, qui o con un altro programma. */
    const lastDay = (x: (typeof list)[number]) =>
      [
        x.ultimoStato && PRESCRIBED.has(x.ultimoStato) && x.ultimaIl ? studioDate(x.ultimaIl) : '',
        x.altroProgramma.ultimaIl ?? '',
      ]
        .sort()
        .at(-1) || null;
    const days = new Map(list.map((x) => [x.chiave, lastDay(x)]));
    const latest = usual
      ? withCode
          .map((x) => days.get(x.chiave) ?? '')
          .sort()
          .at(-1) || null
      : null;
    // Le voci scelte dalla segreteria per il medico, l'ultima volta.
    const chosen = [...(r.assisted ?? [])].reverse().find((x) => x.esito === 'scelte');
    const chosenCodes = new Set((chosen?.prestazioni ?? []).map((x) => x.codice.toUpperCase()));
    const prestazioni = list
      .map((x) => {
        const parole = found.get(x.chiave) ?? [];
        const ultimaIl = days.get(x.chiave) ?? null;
        const sceltaDa =
          chosen && x.codice && chosenCodes.has(x.codice.toUpperCase()) ? chosen.da : null;
        const ultimaVolta = latest !== null && ultimaIl === latest;
        return {
          chiave: x.chiave,
          codice: x.codice,
          descrizione: x.descrizione,
          gruppo: x.gruppo,
          ultimaIl,
          parole,
          ultimaVolta,
          sceltaDa,
          motivo: x.codice ? null : 'senza il codice del catalogo: si cerca nella ricetta',
          proposta: !!x.codice && (parole.length > 0 || ultimaVolta || sceltaDa !== null),
        };
      })
      // Dalla più recente; a parità, per nome.
      .sort((a, b) =>
        (a.ultimaIl ?? '') === (b.ultimaIl ?? '')
          ? a.descrizione.localeCompare(b.descrizione, 'it')
          : (a.ultimaIl ?? '') < (b.ultimaIl ?? '')
            ? 1
            : -1,
      );
    return {
      tipo: 'impegnativa' as const,
      terapie: [],
      prestazioni,
      solite: usual,
      /** Il giorno dell'ultima volta, quando il paziente chiede «gli stessi esami». */
      ultimaVolta: latest,
      /** Il medico mette le voci nella ricetta; la segreteria le sceglie per il medico. */
      medico: doctor,
      deceduto: p.status === 'deceased',
    };
  }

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
      if (r.kind === 'referral')
        return { ...(await proposeServices(actor, id, r)), allegati, preparate };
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
        return {
          tipo: 'altro' as const,
          terapie: [],
          prestazioni: [],
          solite: false,
          allegati,
          preparate,
        };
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
      return {
        tipo: 'ricetta' as const,
        terapie,
        prestazioni: [],
        solite: usual,
        allegati,
        preparate,
      };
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

    /**
     * Le visite e gli esami scelti per l'impegnativa (D463, D464), solo fra quelli già prescritti.
     * La segreteria li sceglie per il medico; il medico li ha messi nella ricetta specialistica in
     * corso, come «Prescrivi di nuovo» (D375), e la firma. Il servizio non crea ricette: le compone
     * e le firma il medico. La richiesta passa al medico.
     */
    async chooseServices(actor: Actor & { workstation?: string }, rawId: unknown, body: unknown) {
      const id = z.uuid().parse(rawId);
      const input = servicesInput.parse(body);
      const { r } = await agenda.manageable(actor, id);
      if (r.kind !== 'referral')
        throw new HttpError(
          409,
          'L’IA propone visite ed esami solo per le richieste di impegnativa',
        );
      if (r.status !== 'open' && r.status !== 'for_doctor')
        throw new HttpError(409, 'La richiesta non è da trattare: le impegnative non si preparano');
      const { p, prestazioni: list, doctor } = await servicesSeenBy(actor, id, r);
      if (p.status === 'deceased')
        throw new HttpError(409, 'Il paziente risulta deceduto: la ricetta non si fa');
      const byCode = new Map(
        list.filter((x) => x.codice).map((x) => [x.codice!.toUpperCase(), x] as const),
      );
      const picked = [...new Set(input.prestazioni.map((c) => c.toUpperCase()))].map((c) =>
        byCode.get(c),
      );
      if (picked.some((x) => !x))
        throw new HttpError(
          422,
          'Si scelgono solo visite ed esami già prescritti al paziente: quelli nuovi li prescrive il medico nella ricetta',
        );
      const esito = doctor ? ('in_ricetta' as const) : ('scelte' as const);
      const prestazioni = picked.map((x) => ({ codice: x!.codice!, descrizione: x!.descrizione }));
      await db
        .update(patientRequest)
        .set({
          assisted: [
            ...(r.assisted ?? []),
            {
              il: now().toISOString(),
              da: actor.displayName,
              ricette: [],
              farmaci: [],
              prestazioni,
              esito,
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
        details: { richiestaId: id, prestazioni: prestazioni.length, esito },
      });
      return { prestazioni, esito, stato: 'for_doctor' as const };
    },
  };
}
