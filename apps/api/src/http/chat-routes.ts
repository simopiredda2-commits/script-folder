import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Actor } from '../auth/service';
import { unrefTimer } from '../timers';
import {
  type ChatEvent,
  type ChatEvents,
  type ChatService,
  directBody,
  editBody,
  groupBody,
  memberBody,
  readBody,
  sendBody,
} from '../chat/service';
import { FILE_BODY_LIMIT } from '../clinical/followup';
import { HttpError } from './errors';

const idParams = z.object({ id: z.uuid() });
const pageQuery = z.object({ prima: z.iso.datetime({ offset: true }).optional() }).strict();

export interface ChatRoutesOptions {
  service: ChatService;
  events: ChatEvents;
  /** Il canale degli avvisi in tempo reale; spento, la pagina chiede lo stato a intervalli. */
  stream: boolean;
  /** Ogni quanto il canale ricontrolla la sessione e dice di essere vivo. */
  heartbeatMs: number;
  /** La sessione della richiesta, ricontrollata senza contarla come attività. */
  sessionOk: (token: string | undefined) => Promise<boolean>;
  sessionCookie: string;
}

/**
 * La chat interna (D479). Le rotte che la pagina chiama da sola (lo stato, gli avvisi, i messaggi
 * nuovi, il «letto») non contano come attività: una chat aperta non tiene aperta una sessione
 * lasciata senza nessuno.
 */
export function registerChatRoutes(app: FastifyInstance, o: ChatRoutesOptions) {
  const { service } = o;

  app.get('/api/chat', async (req) => ({
    ...(await service.overview(req.actor!)),
    tempoReale: o.stream,
  }));

  app.get('/api/chat/stato', { config: { passive: true } }, async (req) => ({
    ...(await service.state(req.actor!)),
    tempoReale: o.stream,
  }));

  const readMessages = (actor: Actor, params: unknown, query: unknown) => {
    const { id } = idParams.parse(params);
    const { prima } = pageQuery.parse(query);
    return service.messages(actor, id, prima ? new Date(prima) : undefined);
  };
  app.get('/api/chat/:id/messaggi', async (req) => readMessages(req.actor!, req.params, req.query));
  // La stessa lettura chiesta dalla pagina quando arriva un avviso: non è attività.
  app.get('/api/chat/:id/aggiornamento', { config: { passive: true } }, async (req) =>
    readMessages(req.actor!, req.params, req.query),
  );

  app.post(
    '/api/chat/:id/messaggi',
    { bodyLimit: FILE_BODY_LIMIT + 64 * 1024 },
    async (req, reply) => {
      const { id } = idParams.parse(req.params);
      const messageId = await service.send(req.actor!, id, sendBody.parse(req.body));
      return reply.status(201).send({ id: messageId });
    },
  );

  app.patch('/api/chat/messaggi/:id', async (req) => {
    const { id } = idParams.parse(req.params);
    await service.edit(req.actor!, id, editBody.parse(req.body));
    return { ok: true };
  });

  app.post('/api/chat/messaggi/:id/ritira', async (req) => {
    const { id } = idParams.parse(req.params);
    await service.withdraw(req.actor!, id);
    return { ok: true };
  });

  app.post('/api/chat/:id/letto', { config: { passive: true } }, async (req) => {
    const { id } = idParams.parse(req.params);
    await service.markRead(req.actor!, id, readBody.parse(req.body));
    return { ok: true };
  });

  app.post('/api/chat/diretta', async (req) => ({
    id: await service.openDirect(req.actor!, directBody.parse(req.body)),
  }));

  app.post('/api/chat/gruppi', async (req, reply) => {
    const id = await service.createGroup(req.actor!, groupBody.parse(req.body));
    return reply.status(201).send({ id });
  });

  app.post('/api/chat/:id/partecipanti', async (req) => {
    const { id } = idParams.parse(req.params);
    await service.addMember(req.actor!, id, memberBody.parse(req.body));
    return { ok: true };
  });

  app.post('/api/chat/:id/esci', async (req) => {
    const { id } = idParams.parse(req.params);
    await service.leave(req.actor!, id);
    return { ok: true };
  });

  // Un allegato si apre nel browser, isolato come gli allegati della cartella.
  app.get('/api/chat/allegati/:id', async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const f = await service.attachment(req.actor!, id);
    return reply
      .header('content-type', f.tipo)
      .header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.nome)}`)
      .header('content-security-policy', 'sandbox')
      .header('cache-control', 'no-store')
      .send(f.contenuto);
  });

  // Gli avvisi in tempo reale: un flusso di eventi del server, senza servizi esterni (regole 7 e 8).
  // Ogni avviso dice solo quale conversazione rileggere; la sessione si ricontrolla a ogni battito,
  // e con la sessione bloccata o scaduta il flusso si chiude.
  const open = new Set<() => void>();
  app.get('/api/chat/eventi', { config: { passive: true } }, async (req, reply) => {
    if (!o.stream) throw new HttpError(404, 'Indirizzo non trovato');
    const actor = req.actor!;
    const token = req.cookies[o.sessionCookie];
    await service.touch(actor.userId);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      // nginx non trattiene gli eventi (deploy/nginx/mmg.conf).
      'x-accel-buffering': 'no',
      connection: 'keep-alive',
    });
    res.write('retry: 5000\n\n');
    const send = (event: string, data: unknown) =>
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(beat);
      unsubscribe();
      open.delete(close);
      res.end();
    };
    const unsubscribe = o.events.subscribe(actor.userId, (e: ChatEvent) => send('chat', e));
    const beat = unrefTimer(
      setInterval(() => {
        void (async () => {
          try {
            if (!(await o.sessionOk(token))) {
              send('fine', { motivo: 'sessione' });
              close();
              return;
            }
            await service.touch(actor.userId);
            res.write(': battito\n\n');
          } catch {
            close();
          }
        })();
      }, o.heartbeatMs),
    );
    open.add(close);
    req.raw.on('close', close);
    send('pronto', { ok: true });
  });
  // Allo spegnimento del servizio i flussi aperti si chiudono, o la chiusura li aspetterebbe.
  app.addHook('preClose', (done) => {
    for (const close of [...open]) close();
    done();
  });
}
