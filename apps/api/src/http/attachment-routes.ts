import { can } from '@mmg/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { decodeFile, FILE_BODY_LIMIT, storeAttachment } from '../clinical/followup';
import { logAccess } from '../audit/access-log';
import { openScansForItem } from '../clinical/phone-scan';
import { openDesktopScansForItem } from '../clinical/desktop-scanner';
import {
  addBody,
  closeItemFlag,
  closeReview,
  closeReviewBody,
  insertReview,
  flagBody,
  flagItemAttachment,
  itemQuery,
  listItemAttachments,
  listItemTraces,
  moveBody,
  moveItemAttachment,
  loadItemAttachment,
  removeBody,
  removeItemAttachments,
  renameBody,
  renameItemAttachments,
  resolveOwner,
  servedName,
} from '../clinical/item-attachments';
import type { Database } from '../db/client';
import { withActor } from '../db/tx';
import { guardPatient } from '../patients/access';

const params = z.object({ id: z.uuid() });
const fileParams = z.object({ id: z.uuid(), allegatoId: z.uuid() });

/**
 * Allegati sulla singola voce (D376, D389): l'elenco lo vede chi legge le terapie; allega il
 * medico, e la segreteria per i documenti che riceve; apre, cambia il nome e toglie solo il medico.
 * Ogni richiesta è un accesso alla cartella e si registra; la guardia viene prima di ogni controllo.
 */
export function registerAttachmentRoutes(app: FastifyInstance, db: Database, now: () => Date) {
  const scoped = { config: { patientScoped: true } };
  const base = '/api/pazienti/:id/allegati-voce';

  app.get(base, scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'therapy.read', 'lettura_allegati_voce');
    const at = { ...context, now: now() };
    const item = await resolveOwner(
      db,
      id,
      itemQuery.parse(req.query),
      can(actor, 'reserved.read', at).allowed,
    );
    const canAdd = can(actor, 'attachment.add', at).allowed;
    return {
      allegati: await listItemAttachments(db, id, item),
      // Le scansioni dal telefono di chi guarda, aperte sulla voce (D418): dopo un'altra pagina
      // o un altro giorno, il documento arrivato si ritrova qui da confermare.
      scansioni: canAdd ? await openScansForItem(db, id, item, actor.userId, at.now) : [],
      // E quelle con lo scanner di un PC (D433): da prendere, in corso o arrivate.
      scansioniScanner: canAdd
        ? await openDesktopScansForItem(db, id, item, actor.userId, at.now)
        : [],
      // I documenti tolti perché di un altro paziente: solo la traccia (D397).
      tracce: await listItemTraces(db, id, item),
      puoAllegare: canAdd,
      // Aprire, cambiare il nome, togliere e spostare: il medico (D376, D397).
      puoAprire: can(actor, 'clinical.write', at).allowed,
      // Segnalare che un allegato è di un altro paziente: chi allega, anche la segreteria (D397).
      puoSegnalare: canAdd,
    };
  });

  app.post(base, { ...scoped, bodyLimit: FILE_BODY_LIMIT }, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'attachment.add', 'nuovo_allegato');
    const body = addBody.parse(req.body);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    const { owner } = await resolveOwner(db, id, body, reservedAllowed, body.nomeVoce);
    const bytes = decodeFile(body.file);
    const at = now();
    const newId = await withActor(db, actor.userId, async (tx) => {
      const attachmentId = await storeAttachment(tx, id, owner, body.file, bytes, actor.userId, at);
      // La scelta di chi allega (D472): da analizzare dal medico, o chiuso con i dati in cartella.
      await insertReview(tx, id, attachmentId, body.scelta, { userId: actor.userId, at });
      return attachmentId;
    });
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: id,
      action: body.scelta === 'medico' ? 'documento_da_analizzare' : 'documento_chiuso_in_cartella',
      outcome: 'riuscito',
      workstation: actor.workstation,
      details: { allegato: newId },
    });
    return reply.status(201).send({ id: newId });
  });

  /** Il file, servito com'è arrivato e senza script; il nome è quello che si vede. */
  app.get(`${base}/:allegatoId`, scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.write', 'lettura_allegato');
    const { allegatoId } = fileParams.parse(req.params);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    const { a, c } = await loadItemAttachment(db, id, allegatoId, reservedAllowed);
    const name = servedName(a.filename, a.mediaType);
    return reply
      .header('content-type', a.mediaType)
      .header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`)
      .header('content-security-policy', 'sandbox')
      .header('cache-control', 'no-store')
      .send(c.content);
  });

  app.post(`${base}/nomi`, scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.write', 'nome_allegato');
    const { nomi } = renameBody.parse(req.body);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    await withActor(db, actor.userId, (tx) => renameItemAttachments(tx, id, nomi, reservedAllowed));
    return { allegati: nomi.length };
  });

  app.post(`${base}/togli`, scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.write', 'allegato_tolto');
    const { allegati, motivo } = removeBody.parse(req.body);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    await withActor(db, actor.userId, (tx) =>
      removeItemAttachments(
        tx,
        id,
        allegati,
        motivo,
        { userId: actor.userId, at: now() },
        reservedAllowed,
      ),
    );
    return { allegati: allegati.length };
  });

  /**
   * «Sposta in un'altra cartella» (D394, punto 5; D397): il medico, che scrive nelle due cartelle.
   * Il registro degli accessi tiene le due cartelle; quella sbagliata ha solo la traccia.
   */
  app.post(`${base}/sposta`, scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.write', 'allegato_spostato');
    const body = moveBody.parse(req.body);
    if (body.paziente)
      await guardPatient(db, actor, body.paziente, 'clinical.write', 'allegato_spostato');
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    const by = { userId: actor.userId, at: now() };
    const out = await withActor(db, actor.userId, (tx) =>
      moveItemAttachment(
        tx,
        id,
        body.allegato,
        body.paziente ?? null,
        body.motivo,
        by,
        reservedAllowed,
      ),
    );
    const entry = {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'allegato_spostato' as const,
      outcome: 'consentito' as const,
      workstation: actor.workstation,
    };
    await logAccess(db, {
      ...entry,
      patientId: id,
      details: {
        allegato: body.allegato,
        traccia: out.traccia,
        ...(body.paziente
          ? { verso: body.paziente }
          : { cancellato: 'non è fra gli assistiti dello studio' }),
      },
    });
    if (body.paziente)
      await logAccess(db, {
        ...entry,
        patientId: body.paziente,
        details: { allegato: body.allegato, da: id, voce: out.voce },
      });
    return body.paziente ? { spostato: body.allegato } : { cancellato: body.allegato };
  });

  /** La segreteria segnala che l'allegato è di un altro paziente (D397, regola 5). */
  app.post(`${base}/segnala`, scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'attachment.add', 'allegato_segnalato');
    const { allegato } = flagBody.parse(req.body);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    await withActor(db, actor.userId, (tx) =>
      flagItemAttachment(tx, id, allegato, { userId: actor.userId, at: now() }, reservedAllowed),
    );
    return reply.status(201).send({ segnalato: allegato });
  });

  /**
   * Il medico toglie il segno «da analizzare» (D472), con una scelta: dati in cartella, oppure
   * analizzato. Solo il medico; la segreteria sceglie quando allega, non toglie il segno.
   */
  app.post(`${base}/analizzato`, scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'clinical.write', 'documento_analizzato');
    const { allegato, esito } = closeReviewBody.parse(req.body);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    await withActor(db, actor.userId, (tx) =>
      closeReview(tx, id, allegato, esito, { userId: actor.userId, at: now() }, reservedAllowed),
    );
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: id,
      action: 'documento_analizzato',
      outcome: 'riuscito',
      workstation: actor.workstation,
      details: { allegato, esito },
    });
    return { allegato, esito };
  });

  /** Il medico chiude la segnalazione: l'allegato è di questo paziente (D397). */
  app.post(`${base}/segnala/chiudi`, scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(
      db,
      actor,
      id,
      'clinical.write',
      'segnalazione_allegato_chiusa',
    );
    const { allegato } = flagBody.parse(req.body);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    await withActor(db, actor.userId, (tx) =>
      closeItemFlag(tx, id, allegato, { userId: actor.userId, at: now() }, reservedAllowed),
    );
    return { chiuso: allegato };
  });
}
