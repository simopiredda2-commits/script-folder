import { can } from '@mmg/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { FILE_BODY_LIMIT } from '../clinical/followup';
import { itemBody, resolveOwner } from '../clinical/item-attachments';
import {
  confirmScan,
  confirmScanBody,
  createScan,
  discardScan,
  phoneCodeBody,
  phoneScanStatus,
  phoneUploadBody,
  receivePhoneScan,
  scanFile,
  scanParams,
  scanStatus,
} from '../clinical/phone-scan';
import { logAccess } from '../audit/access-log';
import type { Database } from '../db/client';
import { guardPatient } from '../patients/access';

const params = z.object({ id: z.uuid() });

/**
 * Scansione dal telefono (D377, D418). Sul PC: il codice del QR per una voce, il documento
 * arrivato da guardare, la conferma e lo scarto; chi allega (il medico, e la segreteria per i
 * documenti che riceve), e solo per le proprie scansioni. Ogni richiesta sul paziente è un accesso
 * alla cartella e si registra; la guardia viene prima di ogni controllo. Sul telefono, senza
 * accesso: lo stato del codice e l'invio del PDF, senza niente della cartella.
 */
export function registerPhoneScanRoutes(app: FastifyInstance, db: Database, now: () => Date) {
  const scoped = { config: { patientScoped: true } };
  const base = '/api/pazienti/:id/allegati-voce/telefono';

  app.post(base, scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'attachment.add', 'scansione_telefono');
    const body = itemBody.parse(req.body);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    const item = await resolveOwner(db, id, body, reservedAllowed, body.nomeVoce);
    return reply.status(201).send(await createScan(db, id, item, actor.userId, now()));
  });

  /** Il documento arrivato, servito senza script, da guardare prima della conferma. */
  app.get(`${base}/:scansioneId`, scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardPatient(db, actor, id, 'attachment.add', 'lettura_scansione_telefono');
    const { scansioneId } = scanParams.parse(req.params);
    const bytes = await scanFile(db, id, scansioneId, actor.userId);
    return reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', "inline; filename*=UTF-8''scansione.pdf")
      .header('content-security-policy', 'sandbox')
      .header('cache-control', 'no-store')
      .send(bytes);
  });

  app.post(`${base}/:scansioneId/conferma`, scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'attachment.add', 'scansione_confermata');
    const { scansioneId } = scanParams.parse(req.params);
    const { nome, scelta } = confirmScanBody.parse(req.body);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    const allegato = await confirmScan(
      db,
      id,
      scansioneId,
      actor.userId,
      nome,
      scelta,
      reservedAllowed,
      now(),
    );
    // La scelta sul documento (D472), nel registro come per un file allegato.
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: id,
      action: scelta === 'medico' ? 'documento_da_analizzare' : 'documento_chiuso_in_cartella',
      outcome: 'riuscito',
      workstation: actor.workstation,
      details: { allegato },
    });
    return reply.status(201).send({ allegato });
  });

  app.post(`${base}/:scansioneId/scarta`, scoped, async (req) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardPatient(db, actor, id, 'attachment.add', 'scansione_scartata');
    const { scansioneId } = scanParams.parse(req.params);
    await discardScan(db, id, scansioneId, actor.userId, now());
    return { scartata: scansioneId };
  });

  /**
   * Lo stato per il PC che aspetta il telefono: solo a chi ha chiesto il codice, senza niente della
   * cartella. Non è un accesso alla cartella: il PC lo chiede ogni pochi secondi.
   */
  app.get('/api/scansioni-telefono/:scansioneId', async (req) => {
    const { scansioneId } = z.object({ scansioneId: z.uuid() }).parse(req.params);
    return scanStatus(db, scansioneId, req.actor!.userId, now());
  });

  // Il telefono: nessun accesso, solo il codice del QR.
  const pub = { config: { public: true } };
  app.post('/api/telefono/scansione/stato', pub, async (req) =>
    phoneScanStatus(db, phoneCodeBody.parse(req.body).codice, now()),
  );
  app.post('/api/telefono/scansione', { ...pub, bodyLimit: FILE_BODY_LIMIT }, async (req, reply) =>
    reply.status(201).send(await receivePhoneScan(db, phoneUploadBody.parse(req.body), now())),
  );
}
