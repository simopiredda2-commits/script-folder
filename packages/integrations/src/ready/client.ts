import { signedHeaders } from './signature';
import {
  ReadyError,
  type NewReadyAppointment,
  type ReadyAnswer,
  type ReadyAppointment,
  type ReadyAttachment,
  type ReadyClient,
  type ReadyListResult,
  type ReadyPatient,
  type ReadyMessage,
  type ReadyRequest,
  type ReadySettings,
} from './types';

/** Il limite degli allegati dell'app: 5 MB. */
export const READY_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;

/**
 * L'indirizzo dell'app: HTTPS, o HTTP solo sul computer stesso, per il simulatore delle prove.
 * Senza credenziali nell'indirizzo, senza frammento.
 */
export function readyBaseUrl(raw: string): URL {
  const url = new URL(raw.trim());
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
    throw new Error('L’indirizzo dell’app deve usare HTTPS');
  if (url.username || url.password || url.hash)
    throw new Error('L’indirizzo dell’app non può avere credenziali o frammenti');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

/** Le chiamate firmate verso l'app dello studio (D451). */
export class HttpReadyClient implements ReadyClient {
  private readonly base: URL;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  private readonly timeoutMs: number;

  constructor(
    private readonly options: {
      baseUrl: string;
      key: string;
      fetch?: typeof fetch;
      now?: () => Date;
      timeoutMs?: number;
    },
  ) {
    this.base = readyBaseUrl(options.baseUrl);
    this.fetchImpl = options.fetch ?? fetch;
    this.now = options.now ?? (() => new Date());
    this.timeoutMs = options.timeoutMs ?? 20_000;
  }

  private async call(method: string, path: string, body?: unknown): Promise<Response> {
    const url = new URL(path, this.base);
    const text = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string> = {
      ...signedHeaders(this.options.key, method, url.pathname + url.search, text, this.now()),
      accept: 'application/json',
    };
    if (body !== undefined) headers['content-type'] = 'application/json';
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method,
        headers,
        body: body === undefined ? undefined : text,
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new ReadyError(0, `App non raggiungibile: ${(err as Error).message}`);
    }
    if (!res.ok) {
      let message = `L’app ha risposto ${res.status}`;
      try {
        const data = (await res.json()) as { errore?: unknown };
        if (typeof data.errore === 'string') message = `${message}: ${data.errore}`;
      } catch {
        // risposta senza JSON: resta il codice
      }
      throw new ReadyError(res.status, message);
    }
    return res;
  }

  private async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    return (await (await this.call(method, path, body)).json()) as T;
  }

  status() {
    return this.json<{ versione: string }>('GET', 'stato');
  }

  replacePatientList(assistiti: ReadyPatient[]) {
    return this.json<ReadyListResult>('PUT', 'elenco', { assistiti });
  }

  requestsSince(since: string | null) {
    const q = since ? `?dal=${encodeURIComponent(since)}` : '';
    return this.json<{ richieste: ReadyRequest[]; ora: string }>('GET', `richieste${q}`);
  }

  async attachment(requestId: string, attachmentId: string): Promise<ReadyAttachment> {
    const res = await this.call(
      'GET',
      `richieste/${encodeURIComponent(requestId)}/allegati/${encodeURIComponent(attachmentId)}`,
    );
    const dati = new Uint8Array(await res.arrayBuffer());
    if (dati.byteLength > READY_ATTACHMENT_MAX_BYTES)
      throw new ReadyError(413, 'Allegato più grande di 5 MB');
    const disposition = res.headers.get('content-disposition') ?? '';
    const nome = /filename\*=UTF-8''([^;]+)/.exec(disposition)?.[1];
    return {
      nome: nome ? decodeURIComponent(nome) : 'allegato',
      tipo: res.headers.get('content-type')?.split(';')[0] ?? 'application/octet-stream',
      dati,
    };
  }

  async takeRequest(requestId: string) {
    await this.call('POST', `richieste/${encodeURIComponent(requestId)}/presa-in-carico`, {});
  }

  async moveRequest(requestId: string, stato: 'da_trattare' | 'per_medico') {
    await this.call('POST', `richieste/${encodeURIComponent(requestId)}/stato`, { stato });
  }

  async answerRequest(requestId: string, answer: ReadyAnswer) {
    await this.call('POST', `richieste/${encodeURIComponent(requestId)}/risposta`, answer);
  }

  async appointments(from: string, to: string) {
    const q = `?dal=${encodeURIComponent(from)}&al=${encodeURIComponent(to)}`;
    return (await this.json<{ appuntamenti: ReadyAppointment[] }>('GET', `appuntamenti${q}`))
      .appuntamenti;
  }

  createAppointment(a: NewReadyAppointment) {
    return this.json<ReadyAppointment>('POST', 'appuntamenti', a);
  }

  moveAppointment(id: string, inizio: string, durata: number) {
    return this.json<ReadyAppointment>('PUT', `appuntamenti/${encodeURIComponent(id)}`, {
      inizio,
      durata,
    });
  }

  async cancelAppointment(id: string) {
    await this.call('DELETE', `appuntamenti/${encodeURIComponent(id)}`);
  }

  settings() {
    return this.json<ReadySettings>('GET', 'impostazioni');
  }

  saveSettings(s: ReadySettings) {
    return this.json<ReadySettings>('PUT', 'impostazioni', s);
  }

  sendMessage(m: ReadyMessage) {
    return this.json<{ destinatari: number }>('POST', 'messaggi', m);
  }
}
