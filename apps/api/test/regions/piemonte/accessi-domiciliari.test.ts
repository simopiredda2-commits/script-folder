import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createScenario, login, type Scenario } from '../../helpers/scenario';
import { createTestDatabase, type TestDatabase } from '../../helpers/test-db';

/**
 * Le cure domiciliari dell'accordo integrativo del Piemonte (AIR 2024, art. 35 e norma finale 12,
 * D353): l'accesso dell'ADI a 27 euro al posto dei 18,90 dell'ACN, l'attivazione e la dimissione,
 * e la presa in carico ADP-PID con la scheda e la visita, che si rendicontano a ogni visita sul
 * portale della Regione. Il resto degli accessi a domicilio si prova nel nucleo.
 */
describe('cure domiciliari dell’AIR del Piemonte (D353)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor = '';
  const req = (method: 'GET' | 'POST', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie: doctor }, ...(payload ? { payload } : {}) });

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: new Date('2026-11-20T11:00:00Z') });
    doctor = await login(s, 'titolare');
  });
  afterAll(async () => t?.drop());

  it('il catalogo dello studio ha le voci dell’AIR accanto a quelle dell’ACN', async () => {
    const c = (await req('GET', '/api/cure-domiciliari/catalogo')).json<{
      assistenze: { codice: string }[];
      voci: { codice: string; compenso: string | null; atto: string }[];
    }>();
    expect(c.assistenze.map((a) => a.codice)).toEqual(['ADI', 'ADP', 'ADP-PID']);
    const amount = Object.fromEntries(c.voci.map((v) => [v.codice, v.compenso]));
    expect(amount).toMatchObject({
      'ADI-ACCESSO': '27.00',
      'ADI-APERTURA': '75.00',
      'ADI-DIMISSIONE': '75.00',
      'ADP-ACCESSO': '18.90',
      'PID-SCHEDA': '75.00',
      'PID-VISITA': '40.00',
    });
    expect(c.voci.find((v) => v.codice === 'ADI-ACCESSO')!.atto).toMatch(/31-8647/);
  });

  it('la prima visita ADP-PID con la scheda; il riepilogo senza il giorno 10', async () => {
    const [p] = s.patients.titolare;
    const res = await req('POST', `/api/pazienti/${p}/voci`, {
      tipo: 'diario',
      data: '2026-10-07',
      contatto: 'domicilio',
      testo: 'Prima visita domiciliare',
      accesso: {
        inizio: '10:00',
        fine: '10:45',
        assistenza: 'ADP-PID',
        voci: ['PID-SCHEDA', 'PID-VISITA'],
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    const r = (
      await req('GET', `/api/archivi/${s.archives.titolare}/accessi-domiciliari?mese=2026-10`)
    ).json<{
      accessi: { importo: number }[];
      perAssistenza: { codice: string; riepilogo: { entroIl: string | null; contenuto: string } }[];
    }>();
    expect(r.accessi.map((a) => a.importo)).toEqual([115]);
    expect(r.perAssistenza[0]).toMatchObject({
      codice: 'ADP-PID',
      riepilogo: { entroIl: null, contenuto: expect.stringMatching(/portale della Regione/) },
    });
  });
});
