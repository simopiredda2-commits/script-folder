import { can } from '@mmg/domain';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  adminDevices,
  checkPairing,
  confirmDesktopScan,
  createDesktopScan,
  createPairing,
  desktopScanBody,
  desktopScanFile,
  desktopScanStatus,
  deviceFailBody,
  deviceFromHeader,
  devicesForUse,
  deviceUploadBody,
  discardDesktopScan,
  failDesktopScan,
  pairBody,
  pairingCheckBody,
  pairingNameBody,
  pair,
  receiveDesktopScan,
  revokeDevice,
  unpairDevice,
  waitBody,
  waitForRequest,
} from '../clinical/desktop-scanner';
import { FILE_BODY_LIMIT } from '../clinical/followup';
import { itemBody, resolveOwner } from '../clinical/item-attachments';
import { confirmScanBody, scanParams } from '../clinical/phone-scan';
import { logAccess } from '../audit/access-log';
import type { Database } from '../db/client';
import { guardPatient } from '../patients/access';

const params = z.object({ id: z.uuid() });
const requestParams = z.object({ richiestaId: z.uuid() });

/**
 * Lo scanner del PC (D378, D419, D432, D433). Il programma sul PC, senza sessione e con la sua
 * credenziale: l'abbinamento con il codice, la domanda che aspetta le richieste, il PDF o l'errore,
 * l'abbinamento tolto da sé. In Strumenti l'amministratore crea il codice, vede i PC e toglie
 * l'abbinamento. Negli allegati della voce chi allega chiede la scansione, guarda il documento
 * arrivato, lo allega o lo scarta: ogni richiesta sul paziente è un accesso alla cartella e si
 * registra, con la guardia prima di ogni controllo.
 */
export function registerDesktopScannerRoutes(app: FastifyInstance, db: Database, now: () => Date) {
  // Il programma: nessuna sessione; la credenziale nell'intestazione Authorization.
  const pub = { config: { public: true } };
  const device = (req: FastifyRequest) => deviceFromHeader(db, req.headers.authorization);

  app.post('/api/programma-scanner/abbinamento/verifica', pub, async (req) =>
    checkPairing(db, pairingCheckBody.parse(req.body).codice, now()),
  );
  app.post('/api/programma-scanner/abbinamento', pub, async (req, reply) =>
    reply.status(201).send(await pair(db, pairBody.parse(req.body), now())),
  );
  app.post('/api/programma-scanner/attesa', pub, async (req, reply: FastifyReply) => {
    const d = await device(req);
    const body = waitBody.parse(req.body ?? {});
    // Se il programma chiude la domanda, l'attesa finisce subito.
    const stop = new AbortController();
    reply.raw.once('close', () => stop.abort());
    return { richiesta: await waitForRequest(db, d, body, stop.signal, now) };
  });
  app.post(
    '/api/programma-scanner/richieste/:richiestaId/documento',
    { ...pub, bodyLimit: FILE_BODY_LIMIT },
    async (req, reply) => {
      const d = await device(req);
      const { richiestaId } = requestParams.parse(req.params);
      const body = deviceUploadBody.parse(req.body);
      return reply.status(201).send(await receiveDesktopScan(db, d, richiestaId, body, now()));
    },
  );
  app.post('/api/programma-scanner/richieste/:richiestaId/errore', pub, async (req) => {
    const d = await device(req);
    const { richiestaId } = requestParams.parse(req.params);
    return failDesktopScan(db, d, richiestaId, deviceFailBody.parse(req.body), now());
  });
  app.post('/api/programma-scanner/togli', pub, async (req) =>
    unpairDevice(db, await device(req), now()),
  );

  // Strumenti: l'amministratore.
  app.get('/api/amministrazione/scanner', async (req) => adminDevices(db, req.actor!, now()));
  app.post('/api/amministrazione/scanner', async (req, reply) => {
    const { nome } = pairingNameBody.parse(req.body);
    return reply.status(201).send(await createPairing(db, req.actor!, nome, now()));
  });
  app.post('/api/amministrazione/scanner/:id/togli', async (req) => {
    const { id } = params.parse(req.params);
    return revokeDevice(db, req.actor!, id, now());
  });

  /** I PC abbinati e i loro scanner, per scegliere: niente della cartella. */
  app.get('/api/scanner', async (req) => devicesForUse(db, req.actor!.studioId, now()));

  // Negli allegati della voce.
  const scoped = { config: { patientScoped: true } };
  const base = '/api/pazienti/:id/allegati-voce/scanner';

  app.post(base, scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    const { context } = await guardPatient(db, actor, id, 'attachment.add', 'scansione_scanner');
    const body = desktopScanBody.parse(req.body);
    const voce = itemBody.parse(body.voce);
    const reservedAllowed = can(actor, 'reserved.read', { ...context, now: now() }).allowed;
    const item = await resolveOwner(db, id, voce, reservedAllowed, voce.nomeVoce);
    return reply.status(201).send(await createDesktopScan(db, id, item, actor, body, now()));
  });

  /** Il documento arrivato, servito senza script, da guardare prima della conferma. */
  app.get(`${base}/:scansioneId`, scoped, async (req, reply) => {
    const actor = req.actor!;
    const { id } = params.parse(req.params);
    await guardPatient(db, actor, id, 'attachment.add', 'lettura_scansione_scanner');
    const { scansioneId } = scanParams.parse(req.params);
    const bytes = await desktopScanFile(db, id, scansioneId, actor.userId);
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
    const allegato = await confirmDesktopScan(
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
    await discardDesktopScan(db, id, scansioneId, actor.userId, now());
    return { scartata: scansioneId };
  });

  /**
   * Lo stato per chi aspetta lo scanner: solo a chi ha chiesto la scansione, senza niente della
   * cartella. Non è un accesso alla cartella: la pagina lo chiede ogni pochi secondi.
   */
  app.get('/api/scansioni-scanner/:scansioneId', async (req) => {
    const { scansioneId } = z.object({ scansioneId: z.uuid() }).parse(req.params);
    return desktopScanStatus(db, scansioneId, req.actor!.userId, now());
  });
}
