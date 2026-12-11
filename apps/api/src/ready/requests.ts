import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { ATTACHMENT_MAX_BYTES, can, sniffAttachmentType } from '@mmg/domain';
import { ReadyError, type ReadyRequest } from '@mmg/integrations';
import { logAccess, type AccessAction } from '../audit/access-log';
import { storeAttachment, type AttachmentOwner } from '../clinical/followup';
import type { Database } from '../db/client';
import {
  appUser,
  clinicalEntry,
  labReading,
  patient,
  patientRequest,
  readyLink,
  readyListArchive,
  reportDetail,
  type AppRequestAttachment,
  type RequestMessage,
} from '../db/schema';
import { withActor, type Tx } from '../db/tx';
import { inCareAt } from '../governance/engine';
import { HttpError } from '../http/errors';
import type { Actor } from '../auth/service';
import { guardPatient, visibleArchives } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import type { ReadyService } from './service';

/**
 * Un numero di ricetta elettronica (NRE) nel testo, anche scritto a gruppi: alla app non va
 * (D450). Il paziente lo riceve con il promemoria, per le strade della ricetta; con il codice
 * fiscale, il numero basta a ritirare il farmaco.
 */
export function containsNre(text: string): boolean {
  // Parole e numeri interi, uniti a gruppi vicini: il numero è fatto di gruppi interi.
  const tokens = text
    .toUpperCase()
    .split(/[^0-9A-Z]+/)
    .filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    let joined = '';
    for (let j = i; j < tokens.length && joined.length < 15; j++) {
      joined += tokens[j];
      if (joined.length === 15 && /^[0-9A-Z]{5}[0-7][0-9]{9}$/.test(joined)) return true;
    }
  }
  return false;
}

export const NRE_IN_REPLY =
  'La risposta all’app non porta il numero della ricetta (NRE): il paziente lo riceve con il promemoria';

/** Le date dell'app che non si leggono non diventano la data della richiesta. */
const validDate = (iso: string) => (Number.isNaN(Date.parse(iso)) ? null : new Date(iso));

const FINAL = new Set(['trattato', 'non_accolto']);
/** Gli stati della cartella delle richieste ancora da lavorare (D461). */
const WORKING = new Set(['open', 'for_doctor', 'waiting_patient']);

/** La conversazione dell'app nella forma della cartella: testo pulito, date che si leggono. */
function appMessages(r: ReadyRequest): RequestMessage[] | null {
  if (!Array.isArray(r.messaggi)) return null;
  return r.messaggi
    .filter((m) => (m.da === 'paziente' || m.da === 'studio') && m.testo?.trim())
    .map((m) => ({
      id: m.id,
      da: m.da,
      autore: m.autore?.trim().slice(0, 200) || null,
      testo: m.testo.trim().slice(0, 2000),
      il: validDate(m.il)?.toISOString() ?? new Date(0).toISOString(),
    }))
    .slice(-100);
}

/** Il paziente ha risposto: l'ultimo messaggio è suo, dopo una domanda dello studio. */
export function patientAnswered(messages: readonly RequestMessage[]): boolean {
  const last = messages.at(-1);
  return last?.da === 'paziente' && messages.some((m) => m.da === 'studio');
}

/**
 * Le richieste dei pazienti dall'app dello studio (Ready!, scambio 3, D449, D451). La cartella le
 * legge ogni pochi minuti e con «Aggiorna»; entrano solo quelle dei pazienti in carico degli
 * archivi che mandano l'elenco, le altre restano nell'app. Una richiesta non diventa mai una
 * ricetta da sola: è una richiesta, che il medico o la segreteria trattano. La risposta al paziente
 * è solo testo, senza il numero della ricetta (D450). Gli allegati restano nell'app: si aprono, e
 * il medico li tiene in cartella se servono.
 */
export function createReadyRequests(deps: { db: Database; now: () => Date; ready: ReadyService }) {
  const { db, now, ready } = deps;

  /** I pazienti in carico degli archivi che mandano l'elenco, per codice fiscale. */
  async function patientsByCode(studioId: string, codes: string[]) {
    const out = new Map<string, string>();
    if (!codes.length) return out;
    const archives = (
      await db
        .select({ id: readyListArchive.archiveId })
        .from(readyListArchive)
        .where(eq(readyListArchive.studioId, studioId))
    ).map((r) => r.id);
    if (!archives.length) return out;
    const inCare = new Set(
      (await inCareAt(db, archives, studioDate(now()))).map((r) => r.patientId),
    );
    const rows = await db
      .select({ id: patient.id, code: patient.fiscalCode })
      .from(patient)
      .where(
        and(
          eq(patient.studioId, studioId),
          inArray(patient.archiveId, archives),
          inArray(sql<string>`upper(trim(${patient.fiscalCode}))`, codes),
        ),
      );
    for (const r of rows) if (inCare.has(r.id)) out.set(r.code.trim().toUpperCase(), r.id);
    return out;
  }

  /** Una richiesta nuova o cambiata nell'app, dentro la transazione della lettura. */
  async function apply(tx: Tx, studioId: string, r: ReadyRequest, patientId: string, at: Date) {
    const attachments: AppRequestAttachment[] = r.allegati.map((a) => ({
      id: a.id,
      nome: a.nome,
      tipo: a.tipo,
      byte: a.byte,
    }));
    // Riga bloccata fino alla fine della lettura: chi apre o tiene un allegato intanto aspetta, e
    // la fusione non perde chi l'ha visto né la voce in cartella (D471).
    const [existing] = await tx
      .select()
      .from(patientRequest)
      .where(and(eq(patientRequest.externalId, r.id), eq(patientRequest.patientId, patientId)))
      .for('update');
    const fromApp = appMessages(r);
    const due = r.scadenza ? validDate(r.scadenza) : undefined;
    const writer =
      r.scrittoDa === undefined ? undefined : r.scrittoDa?.trim().slice(0, 200) || null;
    if (!existing) {
      // Una richiesta già chiusa nell'app (per esempio rilette dall'inizio) non si apre qui.
      if (FINAL.has(r.stato)) return 'ignorata' as const;
      const [row] = await tx
        .insert(patientRequest)
        .values({
          patientId,
          kind: r.tipo === 'farmaci' ? 'therapy_repeat' : 'referral',
          text: r.testo.trim().slice(0, 2000) || null,
          // Come nell'app (D461): per il medico, in attesa del paziente o da trattare.
          status:
            r.stato === 'per_medico'
              ? 'for_doctor'
              : r.stato === 'attesa_paziente'
                ? 'waiting_patient'
                : 'open',
          createdAt: validDate(r.arrivataIl) ?? at,
          createdBy: null,
          source: 'app',
          externalId: r.id,
          appAttachments: attachments,
          dueAt: due ?? null,
          writtenBy: writer ?? null,
          messages: fromApp?.length ? fromApp : null,
          takenAt: r.presaInCaricoIl ? (validDate(r.presaInCaricoIl) ?? null) : null,
        })
        .returning({ id: patientRequest.id });
      await logAccess(tx, {
        studioId,
        userId: null,
        patientId,
        action: 'richiesta_registrazione',
        outcome: 'consentito',
        details: { richiestaId: row!.id, origine: 'app', allegati: attachments.length },
      });
      return 'nuova' as const;
    }
    // Il paziente aggiunge testo o allegati, per esempio dopo una domanda dello studio. Restano
    // la voce in cui il medico l'ha tenuto e chi l'ha visto (D471).
    const kept = new Map((existing.appAttachments ?? []).map((a) => [a.id, a]));
    const merged = attachments.map((a) => {
      const k = kept.get(a.id);
      if (!k) return a;
      const { voceId, vistoDa, vistoDaId, vistoIl, scelta, analisi, allegatoId, voce, letturaId } =
        k;
      return {
        ...a,
        ...(voceId ? { voceId } : {}),
        ...(vistoIl ? { vistoDa, vistoDaId, vistoIl } : {}),
        // E la scelta sul documento, con i dati in cartella (D472).
        ...(scelta ? { scelta } : {}),
        ...(analisi ? { analisi } : {}),
        ...(allegatoId ? { allegatoId, voce } : {}),
        ...(letturaId ? { letturaId } : {}),
      };
    });
    // La conversazione è quella dell'app; un'app senza conversazione cambia il testo, che entra
    // come risposta del paziente (D461).
    const before = existing.messages ?? [];
    const text = r.testo.trim().slice(0, 2000);
    const lastPatient = [
      existing.text,
      ...before.filter((m) => m.da === 'paziente').map((m) => m.testo),
    ].at(-1);
    const messages =
      fromApp ??
      (text && text !== lastPatient
        ? [
            ...before,
            {
              da: 'paziente' as const,
              autore: existing.writtenBy,
              testo: text,
              il: (validDate(r.cambiataIl) ?? at).toISOString(),
            },
          ]
        : before);
    // Chiusa nell'app da chi la usa da sé: qui si chiude anche, senza un'altra risposta.
    const closedThere = FINAL.has(r.stato) && WORKING.has(existing.status);
    // Il paziente ha risposto alla domanda: torna da trattare, come in Ready!.
    const answered =
      existing.status === 'waiting_patient' &&
      (r.stato === 'da_trattare' || patientAnswered(messages)) &&
      messages.length > before.length;
    await tx
      .update(patientRequest)
      .set({
        appAttachments: merged,
        messages: messages.length ? messages : null,
        ...(due !== undefined ? { dueAt: due } : {}),
        ...(writer !== undefined ? { writtenBy: writer } : {}),
        ...(answered && !closedThere ? { status: 'open' as const } : {}),
        ...(closedThere
          ? {
              status: r.stato === 'trattato' ? ('done' as const) : ('rejected' as const),
              outcome: existing.outcome ?? 'Chiusa nell’app',
              handledAt: at,
              replySentAt: at,
              replyError: null,
            }
          : {}),
      })
      .where(eq(patientRequest.id, existing.id));
    return 'aggiornata' as const;
  }

  /** Legge le richieste nuove o cambiate dall'ultima lettura. */
  async function sync(studioId: string, actor?: Actor & { workstation?: string }) {
    const l = await ready.linkOf(studioId);
    const client = ready.clientOf(l);
    if (!l || !client) throw new HttpError(409, 'Il collegamento con l’app è spento');
    const at = now();
    let batch: { richieste: ReadyRequest[]; ora: string };
    try {
      batch = await client.requestsSince(l.requestsCursor);
    } catch (err) {
      const message = err instanceof ReadyError ? err.message : 'Richieste non lette dall’app';
      await db
        .update(readyLink)
        .set({ requestsCheckedAt: at, requestsError: message })
        .where(eq(readyLink.studioId, studioId));
      throw new HttpError(502, message);
    }
    const codes = [...new Set(batch.richieste.map((r) => r.codiceFiscale.trim().toUpperCase()))];
    const byCode = await patientsByCode(studioId, codes);
    const counts = { lette: batch.richieste.length, nuove: 0, aggiornate: 0, nonAbbinate: 0 };
    await db.transaction(async (tx) => {
      for (const r of batch.richieste) {
        const patientId = byCode.get(r.codiceFiscale.trim().toUpperCase());
        if (!patientId) {
          counts.nonAbbinate++;
          continue;
        }
        const done = await apply(tx, studioId, r, patientId, at);
        if (done === 'nuova') counts.nuove++;
        if (done === 'aggiornata') counts.aggiornate++;
      }
      await tx
        .update(readyLink)
        .set({
          requestsCheckedAt: at,
          requestsCursor: batch.ora,
          requestsError: null,
          requestsUnmatched: counts.nonAbbinate,
        })
        .where(eq(readyLink.studioId, studioId));
      if (counts.lette)
        await logAccess(tx, {
          studioId,
          userId: actor?.userId ?? null,
          action: 'lettura_richieste_app',
          outcome: 'riuscito',
          workstation: actor?.workstation ?? null,
          details: {
            lette: counts.lette,
            nuove: counts.nuove,
            aggiornate: counts.aggiornate,
            non_abbinate: counts.nonAbbinate,
          },
        });
    });
    return counts;
  }

  /** Il giro su tutti gli studi con il collegamento acceso. */
  async function syncAll(onError?: (err: unknown) => void) {
    const links = await db
      .select({ studioId: readyLink.studioId })
      .from(readyLink)
      .where(eq(readyLink.enabled, true));
    for (const { studioId } of links)
      try {
        await sync(studioId);
      } catch (err) {
        if (!(err instanceof HttpError && err.statusCode === 502)) onError?.(err);
      }
  }

  async function loadRequest(id: string) {
    const [r] = await db
      .select({
        r: patientRequest,
        studioId: patient.studioId,
        archiveId: patient.archiveId,
        handler: appUser.displayName,
      })
      .from(patientRequest)
      .innerJoin(patient, eq(patient.id, patientRequest.patientId))
      .leftJoin(appUser, eq(appUser.id, patientRequest.handledBy))
      .where(eq(patientRequest.id, id));
    return r ?? null;
  }

  /**
   * Dopo un cambio di stato nella cartella: presa in carico, o la risposta con l'esito. Se l'app
   * non risponde, l'errore resta sulla richiesta e la risposta riparte al giro dopo; il cambio
   * nella cartella vale comunque.
   */
  async function reply(requestId: string, previous?: string): Promise<void> {
    const loaded = await loadRequest(requestId);
    if (!loaded || loaded.r.source !== 'app' || !loaded.r.externalId) return;
    const { r, studioId } = loaded;
    const externalId = loaded.r.externalId;
    const setError = async (replyError: string) => {
      await db.update(patientRequest).set({ replyError }).where(eq(patientRequest.id, r.id));
    };
    const client = ready.clientOf(await ready.linkOf(studioId));
    if (!client) return setError('Il collegamento con l’app è spento');
    try {
      // Per il medico, o di nuovo da trattare dal medico o dall'attesa del paziente: lo stato
      // nell'app (D461).
      if (
        r.status === 'for_doctor' ||
        (r.status === 'open' && (previous === 'for_doctor' || previous === 'waiting_patient'))
      ) {
        await client.moveRequest(
          externalId,
          r.status === 'for_doctor' ? 'per_medico' : 'da_trattare',
        );
        await db
          .update(patientRequest)
          .set({ replyError: null })
          .where(eq(patientRequest.id, r.id));
        return;
      }
      if (r.status !== 'done' && r.status !== 'rejected') return;
      await client.answerRequest(externalId, {
        esito: r.status === 'done' ? 'trattato' : 'non_accolto',
        testo: r.outcome ?? '',
        autore: loaded.handler ?? 'Lo studio',
      });
      await db
        .update(patientRequest)
        .set({ replySentAt: now(), replyError: null })
        .where(eq(patientRequest.id, r.id));
      await logAccess(db, {
        studioId,
        userId: r.handledBy,
        patientId: r.patientId,
        action: 'risposta_app',
        outcome: 'riuscito',
        details: { richiestaId: r.id, esito: r.status },
      });
    } catch (err) {
      await setError(err instanceof ReadyError ? err.message : 'Risposta non arrivata all’app');
    }
  }

  /** La presa in carico nell'app (D461): già presa lì non è un errore. */
  async function take(requestId: string): Promise<void> {
    const loaded = await loadRequest(requestId);
    if (!loaded || loaded.r.source !== 'app' || !loaded.r.externalId) return;
    const client = ready.clientOf(await ready.linkOf(loaded.studioId));
    const setError = async (replyError: string | null) => {
      await db.update(patientRequest).set({ replyError }).where(eq(patientRequest.id, loaded.r.id));
    };
    if (!client) return setError('Il collegamento con l’app è spento');
    try {
      await client.takeRequest(loaded.r.externalId);
      await setError(null);
    } catch (err) {
      if (err instanceof ReadyError && err.status === 409) return setError(null);
      await setError(
        err instanceof ReadyError ? err.message : 'Presa in carico non arrivata all’app',
      );
    }
  }

  /** Le risposte che non sono arrivate all'app: si riprovano, poche per giro. */
  async function retryReplies() {
    const pending = await db
      .select({ id: patientRequest.id })
      .from(patientRequest)
      .innerJoin(patient, eq(patient.id, patientRequest.patientId))
      .innerJoin(readyLink, eq(readyLink.studioId, patient.studioId))
      .where(
        and(
          eq(patientRequest.source, 'app'),
          inArray(patientRequest.status, ['done', 'rejected']),
          isNull(patientRequest.replySentAt),
          eq(readyLink.enabled, true),
        ),
      )
      .limit(50);
    for (const { id } of pending) await reply(id);
  }

  /** La richiesta dell'app, per chi gestisce le richieste di quell'archivio. */
  async function manageable(actor: Actor, requestId: string) {
    const loaded = await loadRequest(requestId);
    if (!loaded || loaded.studioId !== actor.studioId)
      throw new HttpError(404, 'Richiesta non trovata');
    if (!(await visibleArchives(db, actor, 'patient_request.manage')).includes(loaded.archiveId))
      throw new HttpError(403, 'Il paziente è di un archivio di cui non gestisci le richieste');
    if (loaded.r.source !== 'app' || !loaded.r.externalId)
      throw new HttpError(409, 'La richiesta non viene dall’app');
    const client = ready.clientOf(await ready.linkOf(actor.studioId));
    if (!client) throw new HttpError(409, 'Il collegamento con l’app è spento');
    return { ...loaded, externalId: loaded.r.externalId, client };
  }

  /** Una domanda al paziente nell'app: la richiesta è «in attesa del paziente» (D461). */
  async function askPatient(
    actor: Actor & { workstation?: string },
    requestId: string,
    text: string,
  ) {
    const testo = text.trim();
    if (!testo) throw new HttpError(400, 'Scrivi che cosa serve dal paziente');
    if (containsNre(testo)) throw new HttpError(400, NRE_IN_REPLY);
    const m = await manageable(actor, requestId);
    const [me] = await db
      .select({ name: appUser.displayName })
      .from(appUser)
      .where(eq(appUser.id, actor.userId));
    try {
      await m.client.answerRequest(m.externalId, {
        esito: 'attesa_paziente',
        testo,
        autore: me?.name ?? 'Lo studio',
      });
    } catch (err) {
      throw new HttpError(502, err instanceof ReadyError ? err.message : 'Domanda non arrivata');
    }
    if (m.r.status === 'done' || m.r.status === 'rejected')
      throw new HttpError(409, 'La richiesta è già chiusa');
    // Nella conversazione subito; alla lettura dopo arriva quella dell'app, con la domanda.
    await db
      .update(patientRequest)
      .set({
        status: 'waiting_patient',
        messages: [
          ...(m.r.messages ?? []),
          {
            da: 'studio',
            autore: me?.name ?? null,
            testo: testo.slice(0, 2000),
            il: now().toISOString(),
          },
        ],
      })
      .where(eq(patientRequest.id, m.r.id));
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: m.r.patientId,
      action: 'risposta_app',
      outcome: 'riuscito',
      workstation: actor.workstation ?? null,
      details: { richiestaId: m.r.id, esito: 'attesa_paziente' },
    });
    return { id: m.r.id };
  }

  async function fetchAttachment(m: Awaited<ReturnType<typeof manageable>>, attachmentId: string) {
    if (!(m.r.appAttachments ?? []).some((a) => a.id === attachmentId))
      throw new HttpError(404, 'Allegato non trovato');
    try {
      return await m.client.attachment(m.externalId, attachmentId);
    } catch (err) {
      throw new HttpError(502, err instanceof ReadyError ? err.message : 'Allegato non arrivato');
    }
  }

  /**
   * Chi apre l'allegato è un medico se scrive nella cartella del paziente: allora l'allegato
   * risulta visto dal medico (D471). La segreteria lo apre e lo lavora, e non lo segna.
   */
  async function seenByDoctor(actor: Actor, m: Awaited<ReturnType<typeof manageable>>) {
    return (await visibleArchives(db, actor, 'clinical.write')).includes(m.archiveId);
  }

  async function markSeen(actor: Actor, requestId: string, attachmentId: string) {
    const [me] = await db
      .select({ name: appUser.displayName })
      .from(appUser)
      .where(eq(appUser.id, actor.userId));
    const at = now().toISOString();
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ appAttachments: patientRequest.appAttachments })
        .from(patientRequest)
        .where(eq(patientRequest.id, requestId))
        .for('update');
      const list = row?.appAttachments ?? [];
      if (!list.some((a) => a.id === attachmentId && !a.vistoIl)) return;
      await tx
        .update(patientRequest)
        .set({
          appAttachments: list.map((a) =>
            a.id === attachmentId && !a.vistoIl
              ? { ...a, vistoDa: me?.name ?? '', vistoDaId: actor.userId, vistoIl: at }
              : a,
          ),
        })
        .where(eq(patientRequest.id, requestId));
    });
  }

  /** Apre un allegato dall'app, senza tenerlo: nel registro chi l'ha aperto. */
  async function openAttachment(
    actor: Actor & { workstation?: string },
    requestId: string,
    attachmentId: string,
  ) {
    const m = await manageable(actor, requestId);
    const file = await fetchAttachment(m, attachmentId);
    const doctor = await seenByDoctor(actor, m);
    if (doctor) await markSeen(actor, m.r.id, attachmentId);
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: m.r.patientId,
      action: 'lettura_allegato_app',
      outcome: 'consentito',
      workstation: actor.workstation ?? null,
      details: { richiestaId: m.r.id, allegato: attachmentId, ...(doctor ? { medico: true } : {}) },
    });
    const type = sniffAttachmentType(file.dati);
    return { nome: file.nome, tipo: type ?? 'application/octet-stream', dati: file.dati };
  }

  /**
   * Il medico tiene in cartella un allegato dell'app: una voce «referto» con il file, come i
   * documenti arrivati da fuori. Solo PDF, JPEG e PNG, entro il limite degli allegati.
   */
  async function keepAttachment(
    actor: Actor & { workstation?: string },
    requestId: string,
    attachmentId: string,
  ) {
    const m = await manageable(actor, requestId);
    const logAction: AccessAction = 'allegato_app_in_cartella';
    await guardPatient(db, actor, m.r.patientId, 'clinical.write', logAction);
    const already = (m.r.appAttachments ?? []).find((a) => a.id === attachmentId)?.voceId;
    if (already) return { voceId: already };
    // Lo tiene in cartella chi ci scrive: un medico, che così l'ha visto (D471).
    await markSeen(actor, m.r.id, attachmentId);
    const file = await fetchAttachment(m, attachmentId);
    const bytes = Buffer.from(file.dati);
    const type = sniffAttachmentType(bytes);
    if (!type) throw new HttpError(400, 'In cartella si tengono PDF, JPEG e PNG');
    if (bytes.length > ATTACHMENT_MAX_BYTES)
      throw new HttpError(400, 'Il file supera il limite degli allegati');
    const day = studioDate(now());
    const voceId = await withActor(db, actor.userId, async (tx) => {
      const [entry] = await tx
        .insert(clinicalEntry)
        .values({
          patientId: m.r.patientId,
          kind: 'report',
          occurredOn: day,
          authorUserId: actor.userId,
          notes: `Dalla richiesta dell’app del ${studioDate(m.r.createdAt).split('-').reverse().join('/')}`,
        })
        .returning({ id: clinicalEntry.id });
      await tx.insert(reportDetail).values({
        entryId: entry!.id,
        title: 'Documento dall’app dello studio',
        facility: null,
      });
      await storeAttachment(
        tx,
        m.r.patientId,
        { entryId: entry!.id },
        { nome: file.nome.slice(0, 200) || 'documento', tipo: type },
        bytes,
        actor.userId,
      );
      const [fresh] = await tx
        .select({ appAttachments: patientRequest.appAttachments })
        .from(patientRequest)
        .where(eq(patientRequest.id, m.r.id))
        .for('update');
      await tx
        .update(patientRequest)
        .set({
          appAttachments: (fresh?.appAttachments ?? []).map((a) =>
            a.id === attachmentId ? { ...a, voceId: entry!.id } : a,
          ),
        })
        .where(eq(patientRequest.id, m.r.id));
      return entry!.id;
    });
    return { voceId };
  }

  /**
   * La richiesta dall'app dello studio, per chi ne gestisce le richieste, anche con il collegamento
   * spento: la scelta sul documento è un dato dello studio (D472).
   */
  async function ownRequest(actor: Actor, requestId: string) {
    const loaded = await loadRequest(requestId);
    if (!loaded || loaded.studioId !== actor.studioId)
      throw new HttpError(404, 'Richiesta non trovata');
    if (!(await visibleArchives(db, actor, 'patient_request.manage')).includes(loaded.archiveId))
      throw new HttpError(403, 'Il paziente è di un archivio di cui non gestisci le richieste');
    if (loaded.r.source !== 'app') throw new HttpError(409, 'La richiesta non viene dall’app');
    return loaded;
  }

  async function userName(userId: string) {
    const [me] = await db
      .select({ name: appUser.displayName })
      .from(appUser)
      .where(eq(appUser.id, userId));
    return me?.name ?? '';
  }

  /** Cambia un allegato della richiesta sotto lucchetto: ricontrolla, poi scrive (D472). */
  async function updateAttachment(
    requestId: string,
    attachmentId: string,
    change: (a: AppRequestAttachment) => AppRequestAttachment,
  ) {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ appAttachments: patientRequest.appAttachments })
        .from(patientRequest)
        .where(eq(patientRequest.id, requestId))
        .for('update');
      const list = row?.appAttachments ?? [];
      const a = list.find((x) => x.id === attachmentId);
      if (!a) throw new HttpError(404, 'Allegato non trovato');
      const next = change(a);
      await tx
        .update(patientRequest)
        .set({ appAttachments: list.map((x) => (x.id === attachmentId ? next : x)) })
        .where(eq(patientRequest.id, requestId));
    });
  }

  /**
   * La scelta sul documento (D472), della segreteria o del medico: da analizzare dal medico, oppure
   * chiuso con i dati in cartella, che ci devono essere: il documento tenuto in cartella o messo
   * su una voce, oppure la lettura del referto. Una volta sola; il programma non sceglie.
   */
  async function chooseAttachment(
    actor: Actor & { workstation?: string },
    requestId: string,
    attachmentId: string,
    choice: 'medico' | 'cartella',
  ) {
    const m = await ownRequest(actor, requestId);
    const name = await userName(actor.userId);
    const at = now().toISOString();
    await updateAttachment(m.r.id, attachmentId, (a) => {
      if (a.scelta) throw new HttpError(409, 'La scelta su questo documento è già fatta');
      if (choice === 'cartella' && !inRecord(a)) throw new HttpError(409, NOT_IN_RECORD);
      return { ...a, scelta: { strada: choice, da: name, daId: actor.userId, il: at } };
    });
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: m.r.patientId,
      action: choice === 'medico' ? 'documento_da_analizzare' : 'documento_chiuso_in_cartella',
      outcome: 'riuscito',
      workstation: actor.workstation ?? null,
      details: { richiestaId: m.r.id, allegato: attachmentId },
    });
    return { scelta: choice };
  }

  /**
   * Il medico toglie il segno «da analizzare» (D472): i dati sono in cartella, oppure il documento
   * è analizzato. Solo chi scrive nella cartella del paziente; aprire il file non basta.
   */
  async function analyzeAttachment(
    actor: Actor & { workstation?: string },
    requestId: string,
    attachmentId: string,
    outcome: 'cartella' | 'analizzato',
  ) {
    const m = await ownRequest(actor, requestId);
    await guardPatient(db, actor, m.r.patientId, 'clinical.write', 'documento_analizzato');
    const name = await userName(actor.userId);
    const at = now().toISOString();
    await updateAttachment(m.r.id, attachmentId, (a) => {
      if (a.scelta?.strada !== 'medico' || a.analisi)
        throw new HttpError(409, 'Il documento non è da analizzare dal medico');
      if (outcome === 'cartella' && !inRecord(a)) throw new HttpError(409, NOT_IN_RECORD);
      const by = { da: name, daId: actor.userId, il: at };
      return {
        ...a,
        analisi: { esito: outcome, ...by },
        // Chi l'ha analizzato l'ha visto (D471).
        ...(a.vistoIl ? {} : { vistoDa: name, vistoDaId: actor.userId, vistoIl: at }),
      };
    });
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: m.r.patientId,
      action: 'documento_analizzato',
      outcome: 'riuscito',
      workstation: actor.workstation ?? null,
      details: { richiestaId: m.r.id, allegato: attachmentId, esito: outcome },
    });
    return { esito: outcome };
  }

  /**
   * Il documento dall'app sulla voce di un farmaco, di una visita o di un esame (D376, D472): lo
   * mette anche la segreteria, come i documenti che riceve. Solo PDF, JPEG e PNG.
   */
  async function attachToItem(
    actor: Actor & { workstation?: string },
    requestId: string,
    attachmentId: string,
    target: (
      tx: Tx,
      patientId: string,
      reservedAllowed: boolean,
    ) => Promise<{ owner: AttachmentOwner; label: string }>,
  ) {
    const m = await manageable(actor, requestId);
    const { context } = await guardPatient(
      db,
      actor,
      m.r.patientId,
      'attachment.add',
      'nuovo_allegato',
    );
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    const current = (m.r.appAttachments ?? []).find((a) => a.id === attachmentId);
    if (!current) throw new HttpError(404, 'Allegato non trovato');
    if (current.allegatoId) throw new HttpError(409, 'Il documento è già su una voce');
    const file = await fetchAttachment(m, attachmentId);
    const bytes = Buffer.from(file.dati);
    const type = sniffAttachmentType(bytes);
    if (!type) throw new HttpError(400, 'Sulle voci si allegano PDF, JPEG e PNG');
    if (bytes.length > ATTACHMENT_MAX_BYTES)
      throw new HttpError(400, 'Il file supera il limite degli allegati');
    const result = await withActor(db, actor.userId, async (tx) => {
      const { owner, label } = await target(tx, m.r.patientId, reservedAllowed);
      const id = await storeAttachment(
        tx,
        m.r.patientId,
        owner,
        { nome: file.nome.slice(0, 200) || 'documento', tipo: type },
        bytes,
        actor.userId,
      );
      return { id, label };
    });
    await updateAttachment(m.r.id, attachmentId, (a) => ({
      ...a,
      allegatoId: result.id,
      voce: result.label,
    }));
    return { allegatoId: result.id, voce: result.label };
  }

  /**
   * I dati del documento in cartella dalla pagina degli esami (D472): la lettura preparata per il
   * medico, oppure la voce del referto o del primo esame registrato. Della cartella del paziente.
   */
  async function linkRecord(
    actor: Actor & { workstation?: string },
    requestId: string,
    attachmentId: string,
    link: { lettura?: string; voce?: string },
  ) {
    const m = await ownRequest(actor, requestId);
    if (link.lettura) {
      await guardPatient(
        db,
        actor,
        m.r.patientId,
        'lab_report.prepare',
        'allegato_app_in_cartella',
      );
      const [r] = await db
        .select({ id: labReading.id })
        .from(labReading)
        .where(and(eq(labReading.id, link.lettura), eq(labReading.patientId, m.r.patientId)));
      if (!r) throw new HttpError(404, 'Lettura non trovata');
    } else {
      await guardPatient(db, actor, m.r.patientId, 'clinical.write', 'allegato_app_in_cartella');
      const [e] = await db
        .select({ id: clinicalEntry.id })
        .from(clinicalEntry)
        .where(and(eq(clinicalEntry.id, link.voce!), eq(clinicalEntry.patientId, m.r.patientId)));
      if (!e) throw new HttpError(404, 'Voce non trovata');
    }
    await updateAttachment(m.r.id, attachmentId, (a) =>
      link.lettura ? { ...a, letturaId: link.lettura } : { ...a, voceId: a.voceId ?? link.voce },
    );
    return { inCartella: true };
  }

  return {
    sync,
    syncAll,
    reply,
    take,
    retryReplies,
    askPatient,
    openAttachment,
    keepAttachment,
    chooseAttachment,
    analyzeAttachment,
    attachToItem,
    linkRecord,
  };
}

/** I dati del documento sono in cartella: tenuto in cartella, su una voce, o letto (D472). */
export const inRecord = (a: AppRequestAttachment) => !!(a.voceId || a.allegatoId || a.letturaId);

const NOT_IN_RECORD =
  'Prima i dati in cartella: il documento tenuto in cartella o messo su una voce, oppure la lettura del referto';

/** Le scelte senza le quali la richiesta non si chiude (D472): ogni documento dall'app ne ha una. */
export function unchosen(list: readonly AppRequestAttachment[] | null | undefined): number {
  return (list ?? []).filter((a) => !a.scelta).length;
}

export type ReadyRequests = ReturnType<typeof createReadyRequests>;
