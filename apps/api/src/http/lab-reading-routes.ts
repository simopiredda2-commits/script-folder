import { can } from '@mmg/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { FILE_BODY_LIMIT } from '../clinical/followup';
import {
  confirmReading,
  confirmReadingBody,
  discardReading,
  discardReadingBody,
  loadReading,
  pendingReadings,
  prepareReading,
  prepareReadingBody,
  readingFile,
} from '../clinical/lab-readings';
import type { Database } from '../db/client';
import { withActor } from '../db/tx';
import { guardPatient } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';

const params = z.object({ id: z.uuid() });
/** Il secondo parametro si legge dopo il controllo del paziente, che scrive il registro anche quando nega. */
const readingParams = z.object({ letturaId: z.uuid() });

/**
 * Letture dei referti di laboratorio preparate per il medico (D366, punto 3; D371): chi ha il
 * permesso le prepara con il file, il medico le apre, le corregge se serve e le conferma o le scarta.
 */
export function registerLabReadingRoutes(app: FastifyInstance, db: Database, now: () => Date) {
  const scoped = { config: { patientScoped: true } };
  const base = '/api/pazienti/:id/letture-referti';

  app.post(base, { ...scoped, bodyLimit: FILE_BODY_LIMIT }, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { patient } = await guardPatient(
      db,
      actor,
      id,
      'lab_report.prepare',
      'lettura_referto_preparata',
    );
    const body = prepareReadingBody.parse(req.body);
    const readingId = await withActor(db, actor.userId, (tx) =>
      prepareReading(tx, id, patient.fiscalCode, actor.userId, body, studioDate(now())),
    );
    return reply.status(201).send({ id: readingId });
  });

  /** Le letture in attesa del paziente; chi può confermarle, e chi sta guardando. */
  app.get(base, scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(
      db,
      actor,
      id,
      'lab_report.prepare',
      'lettura_letture_referti',
    );
    return {
      letture: await pendingReadings(db, id),
      puoConfermare: can(actor, 'clinical.write', { ...context, now: now() }).allowed,
      utente: actor.userId,
    };
  });

  app.get(`${base}/:letturaId`, scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardPatient(db, actor, id, 'clinical.write', 'lettura_letture_referti');
    const { letturaId } = readingParams.parse(req.params);
    return { lettura: await loadReading(db, id, letturaId) };
  });

  /** Il file della lettura, per il medico che la confronta con i valori; senza script. */
  app.get(`${base}/:letturaId/file`, scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardPatient(db, actor, id, 'clinical.write', 'lettura_letture_referti');
    const { letturaId } = readingParams.parse(req.params);
    const f = await readingFile(db, id, letturaId);
    return reply
      .header('content-type', f.tipo)
      .header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.nome)}`)
      .header('content-security-policy', 'sandbox')
      .header('cache-control', 'no-store')
      .send(f.contenuto);
  });

  app.post(`${base}/:letturaId/conferma`, scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { patient } = await guardPatient(
      db,
      actor,
      id,
      'clinical.write',
      'lettura_referto_confermata',
    );
    const { letturaId } = readingParams.parse(req.params);
    const body = confirmReadingBody.parse(req.body);
    const at = now();
    const saved = await withActor(db, actor.userId, (tx) =>
      confirmReading(tx, id, patient.fiscalCode, letturaId, actor.userId, body, studioDate(at), at),
    );
    return reply.status(201).send(saved);
  });

  /** Lo scarto con il motivo: il medico, o chi l'ha preparata. */
  app.post(`${base}/:letturaId/scarta`, scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(
      db,
      actor,
      id,
      'lab_report.prepare',
      'lettura_referto_scartata',
    );
    const { letturaId } = readingParams.parse(req.params);
    const { motivo } = discardReadingBody.parse(req.body);
    const at = now();
    const canConfirm = can(actor, 'clinical.write', { ...context, now: at }).allowed;
    await withActor(db, actor.userId, (tx) =>
      discardReading(tx, id, letturaId, actor.userId, motivo, canConfirm, at),
    );
    return { id: letturaId, stato: 'scartata' };
  });
}
