import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { APPOINTMENT_DURATIONS } from '@mmg/domain';
import { z } from 'zod';
import { logAccess } from '../audit/access-log';
import type { Database } from '../db/client';
import { archive, readyLink, readyListArchive } from '../db/schema';
import { visibleArchives } from '../patients/access';
import { studioDate } from '../prescriptions/rules-check';
import { appListCsv, appListRows } from '../ready/app-list';
import type { ReadyRequests } from '../ready/requests';
import {
  closeReviewBody,
  itemBody,
  resolveOwner,
  reviewChoice,
} from '../clinical/item-attachments';
import type { ReadyService } from '../ready/service';
import { HttpError } from './errors';

const PERMISSION = 'patient_app_list.export' as const;
const idParams = z.object({ id: z.uuid() });
const settingsBody = z.object({
  attivo: z.boolean(),
  indirizzo: z.string().max(500).nullish(),
  chiave: z.string().max(500).nullish(),
});
const toggleBody = z.object({ attivo: z.boolean() });
const requestParams = z.object({ richiestaId: z.uuid() });
const attachmentParams = requestParams.extend({ allegatoId: z.string().min(1).max(200) });
const askBody = z.object({ testo: z.string().max(2000) });
const clock = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Ora nel formato HH:MM');
const calendarBody = z
  .object({
    orari: z
      .array(z.object({ giorno: z.number().int().min(1).max(7), dalle: clock, alle: clock }))
      .max(21),
    tipi: z
      .array(
        z.object({
          motivo: z.enum(['visita', 'referti']),
          durata: z
            .number()
            .int()
            .refine((d) => (APPOINTMENT_DURATIONS as readonly number[]).includes(d), {
              message: 'Durata non prevista',
            }),
          prenotabile: z.boolean(),
        }),
      )
      .min(1)
      .max(2),
  })
  .strict();

/**
 * L'app dello studio (Ready!, D449, D451). Scambio 1: l'elenco degli assistiti in carico, in un
 * CSV che l'importazione di Ready! legge già. Il file non resta nel programma: si fa a richiesta e
 * si scarica. Nel registro chi, quando, l'archivio e quante righe, senza il contenuto.
 */
export function registerReadyRoutes(
  app: FastifyInstance,
  deps: { db: Database; now: () => Date; ready: ReadyService; requests: ReadyRequests },
) {
  const { db, now, ready, requests } = deps;
  const admin = (roles: readonly string[]) => {
    if (!roles.includes('administrator'))
      throw new HttpError(
        403,
        'Il collegamento con l’app lo imposta l’amministratore dello studio',
      );
  };

  /** Gli archivi di cui l'utente scarica l'elenco: per il titolare, il suo. */
  app.get('/api/app-studio/archivi', async (req) => {
    const actor = req.actor!;
    const ids = await visibleArchives(db, actor, PERMISSION);
    const rows = ids.length
      ? await db
          .select({ id: archive.id, nome: archive.name, incluso: readyListArchive.archiveId })
          .from(archive)
          .leftJoin(readyListArchive, eq(readyListArchive.archiveId, archive.id))
          .where(and(eq(archive.studioId, actor.studioId), inArray(archive.id, ids)))
          .orderBy(asc(archive.name))
      : [];
    const [link] = await db
      .select({ attivo: readyLink.enabled })
      .from(readyLink)
      .where(eq(readyLink.studioId, actor.studioId));
    return {
      archivi: rows.map((r) => ({ id: r.id, nome: r.nome, automatico: r.incluso !== null })),
      collegamento: link?.attivo ?? false,
    };
  });

  /**
   * Scambio 5: il titolare sceglie se il suo archivio manda l'elenco all'app ogni notte e dopo
   * un cambio. Come lo scaricamento, solo per il suo archivio.
   */
  app.put('/api/archivi/:id/elenco-app/automatico', async (req) => {
    const actor = req.actor!;
    const archiveId = idParams.parse(req.params).id;
    const b = toggleBody.parse(req.body);
    if (!(await visibleArchives(db, actor, PERMISSION)).includes(archiveId))
      throw new HttpError(403, 'L’invio dell’elenco lo sceglie il titolare dell’archivio');
    return ready.setArchive(actor, archiveId, b.attivo);
  });

  /** Il collegamento dello studio con l'app: indirizzo, chiave (mai mostrata), ultimo elenco. */
  app.get('/api/studio/app', async (req) => ({
    ...(await ready.settings(req.actor!.studioId)),
    puoModificare: req.actor!.roles.includes('administrator'),
  }));

  app.put('/api/studio/app', async (req) => {
    admin(req.actor!.roles);
    return ready.save(req.actor!, settingsBody.parse(req.body));
  });

  app.post('/api/studio/app/prova', async (req) => {
    admin(req.actor!.roles);
    return ready.test(req.actor!);
  });

  /**
   * Versione completa: le fasce e i tipi di appuntamento del calendario dell'app, che si
   * impostano da qui. Li legge chi vede il collegamento, li cambia l'amministratore.
   */
  app.get('/api/studio/app/calendario', async (req) => ready.calendar(req.actor!.studioId));

  app.put('/api/studio/app/calendario', async (req) => {
    admin(req.actor!.roles);
    return ready.saveCalendar(req.actor!, calendarBody.parse(req.body));
  });

  /** L'elenco mandato subito, dall'amministratore (per esempio dopo aver acceso il collegamento). */
  app.post('/api/studio/app/elenco', async (req) => {
    admin(req.actor!.roles);
    const r = await ready.sendList(req.actor!.studioId, 'a_mano', req.actor);
    return r ?? { righe: 0, ricevuti: 0, scartati: [] };
  });

  app.get('/api/archivi/:id/elenco-app', async (req, reply) => {
    const actor = req.actor!;
    const archiveId = idParams.parse(req.params).id;
    const allowed = await visibleArchives(db, actor, PERMISSION);
    if (!allowed.includes(archiveId)) {
      await logAccess(db, {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'esportazione_elenco_app',
        outcome: 'negato',
        workstation: actor.workstation,
        details: { archivio: archiveId, permesso: PERMISSION },
      });
      throw new HttpError(403, 'L’elenco per l’app lo scarica il titolare dell’archivio');
    }
    const rows = await appListRows(db, archiveId, studioDate(now()));
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'esportazione_elenco_app',
      outcome: 'consentito',
      workstation: actor.workstation,
      details: { archivio: archiveId, righe: rows.length },
    });
    void reply.header('content-type', 'text/csv; charset=utf-8');
    void reply.header(
      'content-disposition',
      `attachment; filename="elenco-app-${studioDate(now())}.csv"`,
    );
    return appListCsv(rows);
  });

  /**
   * Scambio 3: le richieste dall'app, lette adesso («Aggiorna»), per chi gestisce le richieste;
   * la domanda al paziente; gli allegati aperti o tenuti in cartella dal medico.
   */
  app.post('/api/richieste/aggiorna', async (req) => {
    const actor = req.actor!;
    if (!(await visibleArchives(db, actor, 'patient_request.manage')).length)
      throw new HttpError(403, 'Le richieste dei pazienti le gestiscono i medici e la segreteria');
    return requests.sync(actor.studioId, actor);
  });

  app.post('/api/richieste/:richiestaId/al-paziente', async (req) =>
    requests.askPatient(
      req.actor!,
      requestParams.parse(req.params).richiestaId,
      askBody.parse(req.body).testo,
    ),
  );

  app.get('/api/richieste/:richiestaId/allegati/:allegatoId', async (req, reply) => {
    const p = attachmentParams.parse(req.params);
    const file = await requests.openAttachment(req.actor!, p.richiestaId, p.allegatoId);
    const safe = file.tipo !== 'application/octet-stream';
    const name = file.nome.replace(/[^\w .()-]/g, '_').slice(0, 120) || 'allegato';
    void reply.header('content-type', file.tipo);
    void reply.header('cache-control', 'no-store');
    void reply.header('x-content-type-options', 'nosniff');
    void reply.header(
      'content-disposition',
      `${safe ? 'inline' : 'attachment'}; filename="${name}"`,
    );
    return reply.send(Buffer.from(file.dati));
  });

  app.post('/api/richieste/:richiestaId/allegati/:allegatoId/tieni', async (req) => {
    const p = attachmentParams.parse(req.params);
    return requests.keepAttachment(req.actor!, p.richiestaId, p.allegatoId);
  });

  // La scelta sul documento dall'app (D472): della segreteria o del medico, una volta sola.
  app.post('/api/richieste/:richiestaId/allegati/:allegatoId/scelta', async (req) => {
    const p = attachmentParams.parse(req.params);
    const { scelta } = z.object({ scelta: reviewChoice }).strict().parse(req.body);
    return requests.chooseAttachment(req.actor!, p.richiestaId, p.allegatoId, scelta);
  });

  // Il medico toglie il segno «da analizzare»: dati in cartella, oppure analizzato (D472).
  app.post('/api/richieste/:richiestaId/allegati/:allegatoId/analizzato', async (req) => {
    const p = attachmentParams.parse(req.params);
    const { esito } = closeReviewBody.pick({ esito: true }).strict().parse(req.body);
    return requests.analyzeAttachment(req.actor!, p.richiestaId, p.allegatoId, esito);
  });

  // Il documento sulla voce di un farmaco, di una visita o di un esame (D376, D472).
  app.post('/api/richieste/:richiestaId/allegati/:allegatoId/voce', async (req) => {
    const p = attachmentParams.parse(req.params);
    const body = itemBody.parse(req.body);
    return requests.attachToItem(
      req.actor!,
      p.richiestaId,
      p.allegatoId,
      async (tx, patientId, reserved) => {
        const { owner } = await resolveOwner(tx, patientId, body, reserved, body.nomeVoce);
        return {
          owner,
          label: body.nomeVoce ?? ('itemLabel' in owner ? owner.itemLabel : 'Terapia'),
        };
      },
    );
  });

  // I dati del documento in cartella dalla pagina degli esami: la lettura o la voce (D472).
  app.post('/api/richieste/:richiestaId/allegati/:allegatoId/in-cartella', async (req) => {
    const p = attachmentParams.parse(req.params);
    const link = z
      .object({ lettura: z.uuid().optional(), voce: z.uuid().optional() })
      .strict()
      .refine((b) => !!b.lettura !== !!b.voce, 'La lettura, oppure la voce')
      .parse(req.body);
    return requests.linkRecord(req.actor!, p.richiestaId, p.allegatoId, link);
  });
}
