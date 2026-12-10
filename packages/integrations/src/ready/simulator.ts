import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  MemoryReadyApp,
  type NewReadyRequest,
  type ReadyFile,
  type ReadySimulatorState,
} from './memory';
import { verifyCall } from './signature';
import {
  ReadyError,
  type NewReadyAppointment,
  type ReadyAnswer,
  type ReadyAppointment,
  type ReadyMessage,
  type ReadyPatient,
  type ReadyRequest,
  type ReadySettings,
} from './types';

export { SIMULATOR_DUE_HOURS, type ReadySimulatorState } from './memory';

export interface ReadySimulator {
  url: string;
  state: ReadySimulatorState;
  /** Una richiesta arrivata dall'app, con gli allegati. */
  addRequest(r: NewReadyRequest, files?: ReadyFile[]): ReadyRequest;
  addAppointment(a: Omit<ReadyAppointment, 'id'>): ReadyAppointment;
  /** Chi ha scritto la richiesta risponde a una domanda dello studio (D461): torna da trattare. */
  patientReplies(requestId: string, testo: string): void;
  close(): Promise<void>;
}

/**
 * Il simulatore dell'app dello studio (D451): un piccolo servizio sul computer stesso, con le
 * chiamate del contratto e il controllo della firma che deve fare l'app. Lo stato e le chiamate
 * sono quelli dell'app in memoria (memory.ts). Nelle prove nessuna chiamata a servizi veri
 * (regola 7).
 */
export async function startReadySimulator(options: {
  key: string;
  now?: () => Date;
  /** Il percorso dell'app sotto l'indirizzo del simulatore. */
  basePath?: string;
}): Promise<ReadySimulator> {
  const now = options.now ?? (() => new Date());
  const basePath = options.basePath ?? '/app/v1/';
  const seen = new Set<string>();
  const app = new MemoryReadyApp(now);
  const state = app.state;

  const read = (req: IncomingMessage) =>
    new Promise<Buffer>((resolve, reject) => {
      const parts: Buffer[] = [];
      req.on('data', (c: Buffer) => parts.push(c));
      req.on('end', () => resolve(Buffer.concat(parts)));
      req.on('error', reject);
    });

  function send(res: ServerResponse, status: number, data: unknown) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const method = req.method ?? 'GET';
    const target = req.url ?? '/';
    const body = await read(req);
    const done = (status: number, data: unknown) => {
      state.chiamate.push({ metodo: method, percorso: target.split('?')[0]!, esito: status });
      send(res, status, data);
    };
    const check = verifyCall(options.key, method, target, req.headers, body, now(), seen);
    if (!check.ok) return done(401, { errore: check.reason });
    const url = new URL(target, 'http://simulatore');
    if (!url.pathname.startsWith(basePath)) return done(404, { errore: 'percorso sconosciuto' });
    const parts = url.pathname.slice(basePath.length).split('/').map(decodeURIComponent);
    const json = <T>() => (body.length ? JSON.parse(body.toString('utf8')) : {}) as T;
    /** La chiamata all'app: la risposta, o l'errore che darebbe l'app con il suo stato. */
    const call = async (answer: () => Promise<unknown>) => {
      try {
        return done(200, (await answer()) ?? {});
      } catch (err) {
        if (err instanceof ReadyError) return done(err.status, { errore: err.message });
        throw err;
      }
    };

    if (method === 'GET' && parts[0] === 'stato' && parts.length === 1)
      return call(() => app.status());
    if (method === 'PUT' && parts[0] === 'elenco' && parts.length === 1)
      return call(() => app.replacePatientList(json<{ assistiti: ReadyPatient[] }>().assistiti));

    if (parts[0] === 'richieste') {
      if (method === 'GET' && parts.length === 1)
        return call(() => app.requestsSince(url.searchParams.get('dal')));
      const id = parts[1] ?? '';
      if (!state.richieste.has(id)) return done(404, { errore: 'richiesta sconosciuta' });
      if (method === 'GET' && parts[2] === 'allegati' && parts[3] && parts.length === 4) {
        const file = await app.attachment(id, parts[3]).catch((err: unknown) => {
          if (err instanceof ReadyError) return err;
          throw err;
        });
        if (file instanceof ReadyError) return done(file.status, { errore: file.message });
        state.chiamate.push({ metodo: method, percorso: url.pathname, esito: 200 });
        res.writeHead(200, {
          'content-type': file.tipo,
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.nome)}`,
        });
        return res.end(Buffer.from(file.dati));
      }
      if (method === 'POST' && parts[2] === 'presa-in-carico' && parts.length === 3)
        return call(() => app.takeRequest(id));
      if (method === 'POST' && parts[2] === 'stato' && parts.length === 3)
        return call(() =>
          app.moveRequest(id, json<{ stato: 'da_trattare' | 'per_medico' }>().stato),
        );
      if (method === 'POST' && parts[2] === 'risposta' && parts.length === 3)
        return call(() => app.answerRequest(id, json<ReadyAnswer>()));
      return done(404, { errore: 'chiamata sconosciuta' });
    }

    if (parts[0] === 'impostazioni' && parts.length === 1) {
      if (method === 'GET') return call(() => app.settings());
      if (method === 'PUT') return call(() => app.saveSettings(json<ReadySettings>()));
    }

    if (method === 'POST' && parts[0] === 'messaggi' && parts.length === 1)
      return call(() => app.sendMessage(json<ReadyMessage>()));

    if (parts[0] === 'appuntamenti') {
      if (method === 'GET' && parts.length === 1)
        return call(async () => ({
          appuntamenti: await app.appointments(
            url.searchParams.get('dal') ?? '',
            url.searchParams.get('al') ?? '',
          ),
        }));
      if (method === 'POST' && parts.length === 1)
        return call(() => app.createAppointment(json<NewReadyAppointment>()));
      const id = parts[1] ?? '';
      if (!state.appuntamenti.has(id) || parts.length !== 2)
        return done(404, { errore: 'appuntamento sconosciuto' });
      if (method === 'PUT') {
        const b = json<{ inizio?: string; durata?: number }>();
        return call(() => app.moveAppointment(id, b.inizio ?? '', Number(b.durata)));
      }
      if (method === 'DELETE') return call(() => app.cancelAppointment(id));
    }
    return done(404, { errore: 'chiamata sconosciuta' });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) send(res, 500, { errore: 'errore del simulatore' });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}${basePath}`,
    state,
    addRequest: (r, files) => app.addRequest(r, files),
    patientReplies: (requestId, testo) => app.patientReplies(requestId, testo),
    addAppointment: (a) => app.addAppointment(a),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
