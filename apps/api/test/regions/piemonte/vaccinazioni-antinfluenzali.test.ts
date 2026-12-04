import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { patient } from '../../../src/db/schema';
import { withActor } from '../../../src/db/tx';
import { createScenario, login, type Scenario } from '../../helpers/scenario';
import { createTestDatabase, type TestDatabase } from '../../helpers/test-db';

/**
 * L'elenco dei vaccinati contro l'influenza dell'accordo integrativo del Piemonte (AIR 2024,
 * art. 37, punto 7, D354): con la data di nascita e, per chi non ha più di 64 anni, la categoria,
 * entro il 31 gennaio dell'anno dopo; la nota della Regione del 25/09/2026 e il personale
 * scolastico della pagina della Regione. Il resto dell'elenco si prova nel nucleo.
 */
describe('elenco dei vaccinati antinfluenzali dell’AIR del Piemonte (D354)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor = '';
  const req = (method: 'GET' | 'POST', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie: doctor }, ...(payload ? { payload } : {}) });
  const vaccinate = async (patientId: string, body: object) => {
    const res = await req('POST', `/api/pazienti/${patientId}/voci`, {
      tipo: 'vaccinazione',
      data: '2026-10-20',
      vaccino: 'Vaccino antinfluenzale di prova',
      stagione: '2026-2027',
      ...body,
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  // Le età dell'esempio: 64 anni compiuti e 65 anni compiuti il giorno della vaccinazione.
  const born = (patientId: string, birthDate: string) =>
    withActor(t.db, s.users.titolare.id, (tx) =>
      tx.update(patient).set({ birthDate }).where(eq(patient.id, patientId)),
    );

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: new Date('2026-11-20T11:00:00Z') });
    doctor = await login(s, 'titolare');
  });
  afterAll(async () => t?.drop());

  it('il catalogo dello studio ha la regola dell’AIR e la categoria della Regione', async () => {
    const c = (await req('GET', '/api/antinfluenzale/catalogo')).json<{
      stagioni: { stagione: string; inizio: string | null; categorie: { codice: string }[] }[];
      elenco: { categoria_fino_a_anni: number | null; fonte: string } | null;
    }>();
    expect(c.elenco).toMatchObject({
      categoria_fino_a_anni: 64,
      fonte: 'AIR 2024, art. 37, punto 7',
    });
    const season = c.stagioni.find((x) => x.stagione === '2026-2027')!;
    expect(season.inizio).toBe('2026-10-13');
    expect(season.categorie.map((x) => x.codice)).toContain('PERSONALE-SCOLASTICO');
  });

  it('la categoria manca solo fino a 64 anni; scadenza il 31/01/2027', async () => {
    const [a, b, c] = s.patients.titolare;
    await born(a!, '1962-10-20');
    await born(b!, '1961-10-20');
    await born(c!, '1990-03-15');
    const young = await vaccinate(a!, {});
    const old = await vaccinate(b!, {});
    const teacher = await vaccinate(c!, { categoria: 'PERSONALE-SCOLASTICO' });
    const res = await req(
      'GET',
      `/api/archivi/${s.archives.titolare}/vaccinazioni-antinfluenzali?stagione=2026-2027`,
    );
    expect(res.statusCode, res.body).toBe(200);
    const r = res.json<{
      elenco: { entroIl: string | null; categoriaFinoAAnni: number | null };
      vaccinati: { voce: string; eta: number; categoriaMancante: boolean }[];
      categorieMancanti: number;
    }>();
    expect(r.elenco).toMatchObject({ entroIl: '2027-01-31', categoriaFinoAAnni: 64 });
    const row = (id: string) => r.vaccinati.find((v) => v.voce === id)!;
    expect(row(young)).toMatchObject({ eta: 64, categoriaMancante: true });
    expect(row(old)).toMatchObject({ eta: 65, categoriaMancante: false });
    expect(row(teacher)).toMatchObject({ eta: 36, categoriaMancante: false });
    expect(r.categorieMancanti).toBe(1);
  });
});
