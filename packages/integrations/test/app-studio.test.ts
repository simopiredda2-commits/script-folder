import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HttpReadyClient,
  ReadyError,
  readyBaseUrl,
  signCall,
  signedHeaders,
  startReadySimulator,
  verifyCall,
  type ReadySimulator,
} from '../src';

const KEY = 'chiave-di-prova-dello-studio';
const CF = 'RSSMRA80A01X001Y';

/** Il canale con l'app dello studio (Ready!, D451): firma, client e simulatore. */
describe('canale con l’app dello studio (D451)', () => {
  let sim: ReadySimulator;
  let clock = new Date('2026-12-10T09:00:00Z');
  const now = () => clock;
  const client = () => new HttpReadyClient({ baseUrl: sim.url, key: KEY, now });

  beforeAll(async () => {
    sim = await startReadySimulator({ key: KEY, now });
  });
  afterAll(async () => {
    await sim?.close();
  });

  it('la firma copre metodo, percorso, ora, identificativo e corpo', () => {
    const h = signedHeaders(KEY, 'PUT', '/app/v1/elenco', '{}', clock, 'id-1');
    expect(h).toEqual({
      'x-firma-ora': '2026-12-10T09:00:00Z',
      'x-firma-id': 'id-1',
      'x-firma': signCall(KEY, 'PUT', '/app/v1/elenco', '2026-12-10T09:00:00Z', 'id-1', '{}'),
    });
    const ok = (headers: Record<string, string>, body = '{}', path = '/app/v1/elenco') =>
      verifyCall(KEY, 'PUT', path, headers, body, clock, new Set());
    expect(ok(h)).toEqual({ ok: true });
    expect(ok(h, '{"x":1}')).toEqual({ ok: false, reason: 'firma non valida' });
    expect(ok(h, '{}', '/app/v1/elenco?x=1')).toEqual({ ok: false, reason: 'firma non valida' });
    expect(verifyCall('altra', 'PUT', '/app/v1/elenco', h, '{}', clock, new Set())).toEqual({
      ok: false,
      reason: 'firma non valida',
    });
    const late = new Date(clock.getTime() + 5 * 60_000 + 1000);
    expect(verifyCall(KEY, 'PUT', '/app/v1/elenco', h, '{}', late, new Set())).toEqual({
      ok: false,
      reason: 'ora fuori dalla finestra',
    });
    const seen = new Set<string>();
    verifyCall(KEY, 'PUT', '/app/v1/elenco', h, '{}', clock, seen);
    expect(verifyCall(KEY, 'PUT', '/app/v1/elenco', h, '{}', clock, seen)).toEqual({
      ok: false,
      reason: 'chiamata già usata',
    });
  });

  it('l’indirizzo è HTTPS, o HTTP solo sul computer stesso', () => {
    expect(readyBaseUrl('https://studio.esempio.it/app/v1').href).toBe(
      'https://studio.esempio.it/app/v1/',
    );
    expect(() => readyBaseUrl('http://studio.esempio.it/app/')).toThrow(/https/);
    expect(() => readyBaseUrl('https://u:p@studio.esempio.it/')).toThrow(/credenziali/);
    expect(readyBaseUrl('http://127.0.0.1:8080/app/').protocol).toBe('http:');
  });

  it('elenco, richieste e appuntamenti con il simulatore', async () => {
    const c = client();
    expect(await c.status()).toEqual({ versione: 'simulatore' });
    const list = await c.replacePatientList([
      { codiceFiscale: CF, cognome: 'Rossi', nome: 'Maria', email: '', cellulare: '' },
      { codiceFiscale: 'SBAGLIATO', cognome: 'Bianchi', nome: 'Luca', email: '', cellulare: '' },
    ]);
    expect(list).toEqual({
      ricevuti: 1,
      scartati: [{ riga: 2, motivo: 'codice fiscale non valido' }],
    });
    expect(sim.state.assistiti.map((a) => a.codiceFiscale)).toEqual([CF]);

    const r = sim.addRequest(
      { codiceFiscale: CF, cognome: 'Rossi', nome: 'Maria', testo: 'Ripetere' },
      [{ nome: 'referto.pdf', tipo: 'application/pdf', dati: new Uint8Array([37, 80, 68, 70]) }],
    );
    const { richieste, ora } = await c.requestsSince(null);
    expect(richieste.map((x) => x.id)).toEqual([r.id]);
    expect(ora).toBe(clock.toISOString());
    const file = await c.attachment(r.id, r.allegati[0]!.id);
    expect(file).toEqual({
      nome: 'referto.pdf',
      tipo: 'application/pdf',
      dati: new Uint8Array([37, 80, 68, 70]),
    });
    await c.takeRequest(r.id);
    await expect(c.takeRequest(r.id)).rejects.toMatchObject({ status: 409 });
    clock = new Date(clock.getTime() + 60_000);
    await c.answerRequest(r.id, {
      esito: 'trattato',
      testo: 'Ricetta pronta.',
      autore: 'Lo studio',
    });
    expect(sim.state.richieste.get(r.id)?.stato).toBe('trattato');
    expect((await c.requestsSince(ora)).richieste).toHaveLength(1);

    const a = await c.createAppointment({
      codiceFiscale: CF,
      cognome: 'Rossi',
      nome: 'Maria',
      inizio: '2026-12-11T09:00:00+01:00',
      durata: 15,
      motivo: 'visita',
    });
    expect(a.stato).toBe('confermato');
    expect(await c.moveAppointment(a.id, '2026-12-11T10:00:00+01:00', 20)).toMatchObject({
      durata: 20,
    });
    expect((await c.appointments('2026-12-11', '2026-12-11')).map((x) => x.id)).toEqual([a.id]);
    await c.cancelAppointment(a.id);
    expect(sim.state.appuntamenti.get(a.id)?.stato).toBe('disdetto');
  });

  it('una chiave sbagliata non passa, e l’errore lo dice', async () => {
    const wrong = new HttpReadyClient({ baseUrl: sim.url, key: 'altra', now });
    const err = await wrong.status().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReadyError);
    expect(err).toMatchObject({ status: 401, message: 'L’app ha risposto 401: firma non valida' });
    expect(sim.state.chiamate.at(-1)).toEqual({
      metodo: 'GET',
      percorso: '/app/v1/stato',
      esito: 401,
    });
  });
});
