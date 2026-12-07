import { can } from '@mmg/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { decodeFile, FILE_BODY_LIMIT, storeAttachment } from '../clinical/followup';
import {
  addBody,
  itemQuery,
  listItemAttachments,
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
    return {
      allegati: await listItemAttachments(db, id, item),
      puoAllegare: can(actor, 'attachment.add', at).allowed,
      // Aprire, cambiare il nome e togliere: il medico (D376).
      puoAprire: can(actor, 'clinical.write', at).allowed,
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
    const newId = await withActor(db, actor.userId, (tx) =>
      storeAttachment(tx, id, owner, body.file, bytes, actor.userId),
    );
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
}
