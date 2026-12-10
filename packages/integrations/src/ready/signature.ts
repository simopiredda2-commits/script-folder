import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * La firma delle chiamate fra la cartella e l'app dello studio (Ready!, D449, D451). La cartella
 * chiama sempre e firma ogni chiamata con la chiave dello studio: HMAC-SHA256 su metodo, percorso
 * con la query, ora, identificativo della chiamata e impronta SHA-256 del corpo. Le intestazioni
 * sono proprie, perché alcuni hosting condivisi tolgono «Authorization». L'app rifiuta un'ora
 * lontana più di 5 minuti e un identificativo già visto.
 */
export const SIGNATURE_HEADERS = {
  time: 'x-firma-ora',
  id: 'x-firma-id',
  signature: 'x-firma',
} as const;

export const SIGNATURE_WINDOW_MS = 5 * 60_000;

const sha256 = (body: Uint8Array | string) => createHash('sha256').update(body).digest('hex');

/** Il testo che si firma, una parte per riga. */
export function canonicalCall(
  method: string,
  path: string,
  time: string,
  id: string,
  body: Uint8Array | string,
): string {
  return [method.toUpperCase(), path, time, id, sha256(body)].join('\n');
}

export function signCall(
  key: string,
  method: string,
  path: string,
  time: string,
  id: string,
  body: Uint8Array | string,
): string {
  return createHmac('sha256', key)
    .update(canonicalCall(method, path, time, id, body))
    .digest('hex');
}

/** Le intestazioni di una chiamata firmata adesso. L'ora è in UTC, al secondo. */
export function signedHeaders(
  key: string,
  method: string,
  path: string,
  body: Uint8Array | string,
  now: Date = new Date(),
  id: string = randomUUID(),
): Record<string, string> {
  const time = new Date(Math.floor(now.getTime() / 1000) * 1000)
    .toISOString()
    .replace('.000Z', 'Z');
  return {
    [SIGNATURE_HEADERS.time]: time,
    [SIGNATURE_HEADERS.id]: id,
    [SIGNATURE_HEADERS.signature]: signCall(key, method, path, time, id, body),
  };
}

export type SignatureCheck = { ok: true } | { ok: false; reason: string };

/**
 * Il controllo che fa l'app, qui per il simulatore e per le prove: firma giusta, ora nella
 * finestra, identificativo mai visto. `seen` tiene gli identificativi già usati.
 */
export function verifyCall(
  key: string,
  method: string,
  path: string,
  headers: Record<string, string | string[] | undefined>,
  body: Uint8Array | string,
  now: Date,
  seen: Set<string>,
): SignatureCheck {
  const one = (name: string) => {
    const v = headers[name];
    return Array.isArray(v) ? v[0] : v;
  };
  const time = one(SIGNATURE_HEADERS.time);
  const id = one(SIGNATURE_HEADERS.id);
  const signature = one(SIGNATURE_HEADERS.signature);
  if (!time || !id || !signature) return { ok: false, reason: 'firma mancante' };
  const at = Date.parse(time);
  if (!Number.isFinite(at) || Math.abs(now.getTime() - at) > SIGNATURE_WINDOW_MS)
    return { ok: false, reason: 'ora fuori dalla finestra' };
  const expected = Buffer.from(signCall(key, method, path, time, id, body), 'hex');
  const given = Buffer.from(signature, 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return { ok: false, reason: 'firma non valida' };
  if (seen.has(id)) return { ok: false, reason: 'chiamata già usata' };
  seen.add(id);
  return { ok: true };
}
