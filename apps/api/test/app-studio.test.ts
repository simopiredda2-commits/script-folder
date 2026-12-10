import { buildFiscalCode } from '@mmg/domain';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, patient, patientChoice } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { emailForApp, mobileForApp } from '../src/ready/app-list';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

const lines = (body: string) =>
  body
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split('\r\n');

/**
 * L'app dello studio (Ready!, D449, D451). Scambio 1: il file degli assistiti in carico, con le
 * intestazioni che l'importazione dell'app riconosce, solo per il titolare. Scambio 2: i soli codici
 * fiscali dei trovati di una ricerca del medico, con un nome di file che non dice il criterio.
 */
describe('file per l’app dello studio (D451)', () => {
  let t: TestDatabase;
  let s: Scenario;
  const cookies: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: new Date('2026-12-10T10:00:00Z') });
    for (const who of ['titolare', 'collega', 'segreteria', 'sostituto'] as const)
      cookies[who] = await login(s, who);
    const rows = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(patient)
        .values(
          [
            ['Elenco Uno', 'F', '+39 333 123 4567', 'uno@esempio.it', 'active', '1915-05-04'],
            ['Elenco Due', 'M', '011 123456', 'non-valida', 'active', '1915-05-05'],
            ['Elenco Tre', 'M', '3471234567', null, 'revoked', '1915-05-06'],
          ].map(([surname, sex, phone, email, status, birth]) => ({
            studioId: s.studioId,
            archiveId: s.archives.titolare,
            firstName: 'Prova',
            lastName: surname!,
            sex: sex as 'M' | 'F',
            birthDate: birth!,
            fiscalCode: buildFiscalCode({
              surname: surname!,
              name: 'Prova',
              sex: sex as 'M' | 'F',
              birthDate: birth!,
              placeCode: 'X001',
            }),
            phone,
            email,
            status: status as 'active' | 'revoked',
          })),
        )
        .returning({ id: patient.id }),
    );
    // In carico: con la scelta del titolare in corso, come nella ricerca e nel governo clinico.
    await t.db.insert(patientChoice).values(
      // Il terzo, revocato, non ha la scelta in corso: non è in carico.
      rows.slice(0, 2).map((r) => ({
        patientId: r.id,
        doctorUserId: s.users.titolare.id,
        chosenOn: '2020-01-01',
        source: 'manual' as const,
      })),
    );
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('cellulare e posta elettronica: solo quelli che l’app può usare', () => {
    expect(mobileForApp('+39 333 123 4567')).toBe('3331234567');
    expect(mobileForApp('0039-347.123.4567')).toBe('3471234567');
    expect(mobileForApp('011 123456')).toBe('');
    expect(mobileForApp(null)).toBe('');
    expect(emailForApp(' uno@esempio.it ')).toBe('uno@esempio.it');
    expect(emailForApp('non-valida')).toBe('');
  });

  it('scambio 1: gli assistiti in carico del titolare, nel registro con quante righe', async () => {
    const list = await s.app.inject({
      method: 'GET',
      url: '/api/app-studio/archivi',
      headers: { cookie: cookies.titolare! },
    });
    expect(list.json()).toEqual({
      archivi: [{ id: s.archives.titolare, nome: expect.any(String), automatico: false }],
      collegamento: false,
    });
    const res = await s.app.inject({
      method: 'GET',
      url: `/api/archivi/${s.archives.titolare}/elenco-app`,
      headers: { cookie: cookies.titolare! },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="elenco-app-2026-12-10.csv"',
    );
    const rows = lines(res.body);
    expect(rows[0]).toBe('codice fiscale;cognome;nome;email;cellulare');
    const ours = rows.filter((r) => r.includes(';Elenco '));
    expect(ours.map((r) => r.split(';').slice(1))).toEqual([
      ['Elenco Due', 'Prova', '', ''],
      ['Elenco Uno', 'Prova', 'uno@esempio.it', '3331234567'],
    ]);
    // Ogni codice fiscale è di 16 caratteri, come vuole l'importazione dell'app.
    expect(rows.slice(1).every((r) => /^[A-Z0-9]{16};/.test(r))).toBe(true);
    const [log] = await t.db
      .select()
      .from(accessLog)
      .where(
        and(eq(accessLog.action, 'esportazione_elenco_app'), eq(accessLog.outcome, 'consentito')),
      );
    expect(log).toMatchObject({
      userId: s.users.titolare.id,
      patientId: null,
      details: { archivio: s.archives.titolare, righe: rows.length - 1 },
    });
  });

  it('scambio 1: né la segreteria, né il sostituto, né il collega su un archivio non suo', async () => {
    for (const who of ['segreteria', 'sostituto', 'collega'] as const) {
      const res = await s.app.inject({
        method: 'GET',
        url: `/api/archivi/${s.archives.titolare}/elenco-app`,
        headers: { cookie: cookies[who]! },
      });
      expect(res.statusCode, who).toBe(403);
    }
    const denied = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.action, 'esportazione_elenco_app'), eq(accessLog.outcome, 'negato')));
    expect(denied).toHaveLength(3);
    const seg = await s.app.inject({
      method: 'GET',
      url: '/api/app-studio/archivi',
      headers: { cookie: cookies.segreteria! },
    });
    expect(seg.json()).toEqual({ archivi: [], collegamento: false });
  });

  it('scambio 2: i soli codici fiscali dei trovati, con un nome di file neutro', async () => {
    const criteri = { eta_min: 110 };
    const res = await s.app.inject({
      method: 'POST',
      url: '/api/ricerche/codici-fiscali',
      headers: { cookie: cookies.titolare! },
      payload: { criteri },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="codici-fiscali-2026-12-10.csv"',
    );
    const rows = lines(res.body);
    expect(rows[0]).toBe('codice fiscale');
    expect(rows.slice(1)).toHaveLength(2);
    expect(rows.slice(1).every((r) => /^[A-Z0-9]{16}$/.test(r))).toBe(true);
    const logged = await t.db
      .select()
      .from(accessLog)
      .where(eq(accessLog.action, 'esportazione_codici_fiscali_app'));
    expect(logged).toHaveLength(2);
    expect(logged[0]).toMatchObject({ outcome: 'consentito', details: { criteri, trovati: 2 } });
    // La segreteria non costruisce elenchi con i dati clinici (D450).
    const seg = await s.app.inject({
      method: 'POST',
      url: '/api/ricerche/codici-fiscali',
      headers: { cookie: cookies.segreteria! },
      payload: { criteri },
    });
    expect(seg.statusCode).toBe(403);
  });
});
