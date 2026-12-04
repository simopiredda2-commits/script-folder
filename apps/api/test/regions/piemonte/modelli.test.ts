import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { studio } from '../../../src/db/schema';
import { loadRegionalTemplates, templatesForRegion } from '../../../src/templates/catalog';
import { pdfText } from '../../helpers/pdf-text';
import { createScenario, login, type Scenario } from '../../helpers/scenario';
import { createTestDatabase, type TestDatabase } from '../../helpers/test-db';

/**
 * I modelli del pacchetto del Piemonte (D347): il modulo di consenso informato alle vaccinazioni dei
 * medici di medicina generale, dalla D.D. 579/2026. Lo vedono solo gli studi del Piemonte.
 */
describe('modelli del pacchetto del Piemonte (D347)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (method: 'GET' | 'POST', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie: doctor }, ...(payload ? { payload } : {}) });
  const base = () => `/api/pazienti/${s.richPatient}/certificati-modelli`;
  const keys = async () =>
    (await req('GET', '/api/modelli'))
      .json<{ ufficiali: { chiave: string }[] }>()
      .ufficiali.map((x) => x.chiave);

  it('il consenso alle vaccinazioni della D.D. 579/2026, con il testo del modulo', () => {
    const [c, ...others] = loadRegionalTemplates('piemonte');
    expect(others).toEqual([]);
    expect(c).toMatchObject({
      key: 'consenso-vaccinazioni',
      title: 'MODULO DI CONSENSO INFORMATO ALLA/E VACCINAZIONE/I',
      version: '2026-09-16',
      official: true,
      signature: 'Timbro e Firma del Medico',
    });
    expect(c!.source?.url).toMatch(/\/2026\/38\/attach\/dda1400000579_11200\.pdf$/);
    // I cinque punti di «DICHIARO», con il refuso del modulo com'è.
    expect(c!.body.filter((p) => p.startsWith('– di '))).toHaveLength(5);
    expect(c!.body.join(' ')).toContain(
      'di aver compreso le rispose alle richieste di chiarimento',
    );
    // Le due dichiarazioni, ognuna con la sua firma.
    expect(c!.body.filter((p) => /^(ACCONSENTO E AUTORIZZO|RIFIUTO)\n/.test(p))).toHaveLength(2);
    expect(templatesForRegion('piemonte').map((x) => x.key)).toContain('consenso-vaccinazioni');
    expect(templatesForRegion(null).map((x) => x.key)).not.toContain('consenso-vaccinazioni');
  });

  it('lo studio del Piemonte lo vede e lo rilascia; uno studio senza pacchetto non lo vede', async () => {
    expect(await keys()).toContain('consenso-vaccinazioni');
    const issued = await req('POST', base(), {
      modello: 'consenso-vaccinazioni',
      valori: { vaccinazioni: 'anti-herpes zoster' },
      luogo: 'Comune di prova',
    });
    expect(issued.statusCode, issued.body).toBe(201);
    const pdf = await req('GET', `${base()}/${issued.json<{ id: string }>().id}/pdf`);
    const text = (await pdfText(new Uint8Array(pdf.rawPayload))).replace(/\s+/g, ' ');
    expect(text).toContain('MODULO DI CONSENSO INFORMATO ALLA/E VACCINAZIONE/I');
    expect(text).toContain('In relazione alla/e vaccinazione/i anti-herpes zoster');
    expect(text).toContain('ACCONSENTO E AUTORIZZO');
    expect(text).toContain('Firma della persona che rifiuta il vaccino');
    expect(text).toContain('Timbro e Firma del Medico');

    await t.db.update(studio).set({ regionName: null }).where(eq(studio.id, s.studioId));
    expect(await keys()).not.toContain('consenso-vaccinazioni');
    expect(await keys()).toContain('sportivo-non-agonistico');
    const refused = await req('POST', base(), {
      modello: 'consenso-vaccinazioni',
      valori: { vaccinazioni: 'anti-herpes zoster' },
      luogo: 'Comune di prova',
    });
    expect(refused.statusCode).toBe(404);
  });
});
