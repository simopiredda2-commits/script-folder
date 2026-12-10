import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { verifyCall } from './signature';
import type {
  ReadyAnswer,
  ReadyAppointment,
  ReadyMessage,
  ReadyPatient,
  ReadyRequest,
  ReadySettings,
} from './types';

/** Un codice fiscale di persona fisica, anche con le lettere dell'omocodia. */
const FISCAL_CODE =
  /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-EHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/;

export interface ReadySimulatorState {
  assistiti: ReadyPatient[];
  richieste: Map<string, ReadyRequest>;
  allegati: Map<string, { nome: string; tipo: string; dati: Uint8Array }>;
  risposte: { richiesta: string; risposta: ReadyAnswer }[];
  appuntamenti: Map<string, ReadyAppointment>;
  impostazioni: ReadySettings;
  /** I messaggi ai gruppi, con i soli destinatari che sono nell'elenco dell'app. */
  messaggi: ReadyMessage[];
  /** Ogni chiamata ricevuta, con l'esito, senza il contenuto: il registro dell'app. */
  chiamate: { metodo: string; percorso: string; esito: number }[];
}

export interface ReadySimulator {
  url: string;
  state: ReadySimulatorState;
  /** Una richiesta arrivata dall'app, con gli allegati. */
  addRequest(
    r: Partial<ReadyRequest> & Pick<ReadyRequest, 'codiceFiscale' | 'cognome' | 'nome'>,
    files?: { nome: string; tipo: string; dati: Uint8Array }[],
  ): ReadyRequest;
  addAppointment(a: Omit<ReadyAppointment, 'id'>): ReadyAppointment;
  /** Chi ha scritto la richiesta risponde a una domanda dello studio (D461): torna da trattare. */
  patientReplies(requestId: string, testo: string): void;
  close(): Promise<void>;
}

/**
 * La scadenza del simulatore: 48 ore dopo l'arrivo. È una scelta del simulatore per le prove, non
 * la regola di Ready!, che la scrive nella richiesta (D461).
 */
export const SIMULATOR_DUE_HOURS = 48;

/**
 * Il simulatore dell'app dello studio (D451): un piccolo servizio sul computer stesso, con le
 * chiamate del contratto e il controllo della firma che deve fare l'app. Nelle prove nessuna
 * chiamata a servizi veri (regola 7).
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
  const state: ReadySimulatorState = {
    assistiti: [],
    richieste: new Map(),
    allegati: new Map(),
    risposte: [],
    appuntamenti: new Map(),
    impostazioni: {
      orari: [{ giorno: 1, dalle: '09:00', alle: '12:00' }],
      tipi: [
        { motivo: 'visita', durata: 15, prenotabile: true },
        { motivo: 'referti', durata: 10, prenotabile: true },
      ],
    },
    messaggi: [],
    chiamate: [],
  };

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
    const json = () => (body.length ? (JSON.parse(body.toString('utf8')) as unknown) : {});

    if (method === 'GET' && parts[0] === 'stato' && parts.length === 1)
      return done(200, { versione: 'simulatore' });

    if (method === 'PUT' && parts[0] === 'elenco' && parts.length === 1) {
      const { assistiti } = json() as { assistiti?: ReadyPatient[] };
      if (!Array.isArray(assistiti)) return done(400, { errore: 'elenco mancante' });
      const scartati: { riga: number; motivo: string }[] = [];
      const kept: ReadyPatient[] = [];
      assistiti.forEach((a, i) => {
        if (!FISCAL_CODE.test(a.codiceFiscale ?? ''))
          scartati.push({ riga: i + 1, motivo: 'codice fiscale non valido' });
        else if (!a.cognome?.trim()) scartati.push({ riga: i + 1, motivo: 'cognome mancante' });
        else kept.push(a);
      });
      state.assistiti = kept;
      return done(200, { ricevuti: kept.length, scartati });
    }

    if (parts[0] === 'richieste') {
      if (method === 'GET' && parts.length === 1) {
        const since = url.searchParams.get('dal');
        // «dal» compreso: una richiesta cambiata nello stesso istante non si perde; la cartella
        // riconosce quelle che ha già.
        const list = [...state.richieste.values()].filter((r) => !since || r.cambiataIl >= since);
        return done(200, { richieste: list, ora: now().toISOString() });
      }
      const r = parts[1] ? state.richieste.get(parts[1]) : undefined;
      if (!r) return done(404, { errore: 'richiesta sconosciuta' });
      if (method === 'GET' && parts[2] === 'allegati' && parts[3] && parts.length === 4) {
        const file = r.allegati.some((a) => a.id === parts[3]) && state.allegati.get(parts[3]);
        if (!file) return done(404, { errore: 'allegato sconosciuto' });
        state.chiamate.push({ metodo: method, percorso: url.pathname, esito: 200 });
        res.writeHead(200, {
          'content-type': file.tipo,
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.nome)}`,
        });
        return res.end(Buffer.from(file.dati));
      }
      if (method === 'POST' && parts[2] === 'presa-in-carico' && parts.length === 3) {
        if (r.presaInCaricoIl) return done(409, { errore: 'richiesta già presa in carico' });
        r.presaInCaricoIl = now().toISOString();
        r.cambiataIl = r.presaInCaricoIl;
        return done(200, {});
      }
      if (method === 'POST' && parts[2] === 'stato' && parts.length === 3) {
        const { stato } = json() as { stato?: string };
        if (stato !== 'da_trattare' && stato !== 'per_medico')
          return done(400, { errore: 'stato non valido' });
        if (r.stato === 'trattato' || r.stato === 'non_accolto')
          return done(409, { errore: 'richiesta già chiusa' });
        r.stato = stato;
        r.cambiataIl = now().toISOString();
        return done(200, {});
      }
      if (method === 'POST' && parts[2] === 'risposta' && parts.length === 3) {
        const a = json() as Partial<ReadyAnswer>;
        if (
          !a.testo?.trim() ||
          !a.autore?.trim() ||
          !['trattato', 'non_accolto', 'attesa_paziente'].includes(a.esito ?? '')
        )
          return done(400, { errore: 'risposta incompleta' });
        state.risposte.push({ richiesta: r.id, risposta: a as ReadyAnswer });
        r.stato = a.esito!;
        r.cambiataIl = now().toISOString();
        // La domanda al paziente entra nella conversazione (D461).
        if (a.esito === 'attesa_paziente')
          (r.messaggi ??= []).push({
            id: randomUUID(),
            da: 'studio',
            autore: a.autore!,
            testo: a.testo!,
            il: r.cambiataIl,
          });
        return done(200, {});
      }
      return done(404, { errore: 'chiamata sconosciuta' });
    }

    if (parts[0] === 'impostazioni' && parts.length === 1) {
      if (method === 'GET') return done(200, state.impostazioni);
      if (method === 'PUT') {
        const s = json() as Partial<ReadySettings>;
        const time = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
        const okHours =
          Array.isArray(s.orari) &&
          s.orari.every(
            (o) =>
              Number.isInteger(o.giorno) &&
              o.giorno >= 1 &&
              o.giorno <= 7 &&
              time.test(o.dalle) &&
              time.test(o.alle) &&
              o.dalle < o.alle,
          );
        const okKinds =
          Array.isArray(s.tipi) &&
          s.tipi.every(
            (k) =>
              (k.motivo === 'visita' || k.motivo === 'referti') &&
              Number.isInteger(k.durata) &&
              k.durata > 0 &&
              typeof k.prenotabile === 'boolean',
          );
        if (!okHours || !okKinds) return done(400, { errore: 'impostazioni non valide' });
        state.impostazioni = { orari: s.orari!, tipi: s.tipi! };
        return done(200, state.impostazioni);
      }
    }

    if (method === 'POST' && parts[0] === 'messaggi' && parts.length === 1) {
      const m = json() as Partial<ReadyMessage>;
      const text = typeof m.testo === 'string' ? m.testo.trim() : '';
      if (
        !Array.isArray(m.codiciFiscali) ||
        !m.codiciFiscali.every((c) => FISCAL_CODE.test(c)) ||
        !text ||
        text.length > 1000
      )
        return done(400, { errore: 'messaggio non valido' });
      const known = new Set(state.assistiti.map((p) => p.codiceFiscale));
      const to = [...new Set(m.codiciFiscali)].filter((c) => known.has(c));
      state.messaggi.push({ codiciFiscali: to, testo: text });
      return done(200, { destinatari: to.length });
    }

    if (parts[0] === 'appuntamenti') {
      if (method === 'GET' && parts.length === 1) {
        const from = url.searchParams.get('dal') ?? '';
        const to = url.searchParams.get('al') ?? '';
        const list = [...state.appuntamenti.values()].filter(
          (a) => a.inizio.slice(0, 10) >= from && a.inizio.slice(0, 10) <= to,
        );
        return done(200, { appuntamenti: list });
      }
      if (method === 'POST' && parts.length === 1) {
        const a = json() as Omit<ReadyAppointment, 'id' | 'stato'>;
        if (!FISCAL_CODE.test(a.codiceFiscale ?? '') || !Date.parse(a.inizio) || !(a.durata > 0))
          return done(400, { errore: 'appuntamento incompleto' });
        const created: ReadyAppointment = { ...a, id: randomUUID(), stato: 'confermato' };
        state.appuntamenti.set(created.id, created);
        return done(200, created);
      }
      const a = parts[1] ? state.appuntamenti.get(parts[1]) : undefined;
      if (!a || parts.length !== 2) return done(404, { errore: 'appuntamento sconosciuto' });
      if (method === 'PUT') {
        const b = json() as { inizio?: string; durata?: number };
        if (!b.inizio || !Date.parse(b.inizio) || !(Number(b.durata) > 0))
          return done(400, { errore: 'orario non valido' });
        a.inizio = b.inizio;
        a.durata = Number(b.durata);
        return done(200, a);
      }
      if (method === 'DELETE') {
        a.stato = 'disdetto';
        return done(200, {});
      }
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
    addRequest(r, files = []) {
      const at = now().toISOString();
      const allegati = files.map((f) => {
        const id = randomUUID();
        state.allegati.set(id, f);
        return { id, nome: f.nome, tipo: f.tipo, byte: f.dati.byteLength };
      });
      const request: ReadyRequest = {
        id: randomUUID(),
        tipo: 'farmaci',
        testo: '',
        stato: 'da_trattare',
        arrivataIl: at,
        cambiataIl: at,
        presaInCaricoIl: null,
        scrittoDa: null,
        scadenza: new Date(
          Date.parse(r.arrivataIl ?? at) + SIMULATOR_DUE_HOURS * 3_600_000,
        ).toISOString(),
        messaggi: [],
        ...r,
        allegati,
      };
      state.richieste.set(request.id, request);
      return request;
    },
    patientReplies(requestId, testo) {
      const r = state.richieste.get(requestId);
      if (!r) throw new Error('richiesta sconosciuta');
      const at = now().toISOString();
      (r.messaggi ??= []).push({
        id: randomUUID(),
        da: 'paziente',
        autore: r.scrittoDa ?? `${r.nome} ${r.cognome}`,
        testo,
        il: at,
      });
      r.stato = 'da_trattare';
      r.cambiataIl = at;
    },
    addAppointment(a) {
      const created = { ...a, id: randomUUID() };
      state.appuntamenti.set(created.id, created);
      return created;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
