import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog } from '../src/db/schema';
import { importCheckedTranscriptions } from './helpers/checked-transcriptions';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Codici ICD-9-CM proposti dalle parole del medico (D366, D446): si accendono per lo studio; li
 * chiede solo chi scrive in cartella; ogni richiesta va nel registro con il catalogo e la versione,
 * anche quella negata; nulla si scrive in cartella. Testi e paziente sono inventati.
 */
describe('Codici proposti dalle parole del medico (D446)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let work: string;
  let doctor: string;
  let secretary: string;
  let admin: string;
  let note: string;

  const NOTE =
    'Controllo. Diabete mellito tipo 2 in buon compenso con dieta e metformina. Ipertensione arteriosa nota, valori a domicilio nella norma.';

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    work = mkdtempSync(join(tmpdir(), 'mmg-codici-'));
    expect(await importCheckedTranscriptions(t.db, work, ['icd9cm'])).not.toContain('errore');
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    admin = await login(s, 'amministratore');
    const res = await call(doctor, 'POST', `/api/pazienti/${s.richPatient}/voci`, {
      tipo: 'diario',
      data: '2026-12-05',
      contatto: 'studio',
      testo: NOTE,
    });
    expect(res.statusCode, res.body).toBe(201);
    note = res.json<{ id: string }>().id;
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  const call = (cookie: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, payload });
  const propose = (cookie: string, payload: object) =>
    call(cookie, 'POST', `/api/pazienti/${s.richPatient}/codici-proposti`, payload);
  const setting = (on: boolean) =>
    call(admin, 'PUT', '/api/studio', { moduli: { propostaCodici: on } });
  const logged = async (userId: string) =>
    (
      await t.db
        .select({ outcome: accessLog.outcome, details: accessLog.details })
        .from(accessLog)
        .where(and(eq(accessLog.action, 'codici_proposti'), eq(accessLog.userId, userId)))
    ).map((r) => ({
      ...(r.details as { servizio?: unknown; versione?: unknown }),
      outcome: r.outcome,
    }));

  it('spenta per difetto: la accende l’amministratore in Strumenti › Studio', async () => {
    const off = await propose(doctor, { voce: note });
    expect(off.statusCode).toBe(409);
    expect(off.json().errore).toMatch(/spenta per lo studio.*Strumenti › Studio/);
    expect((await call(admin, 'GET', '/api/studio')).json().moduli.propostaCodici).toBe(false);
    expect((await call(doctor, 'GET', '/api/io')).json().propostaCodici).toBe(false);
    // Solo l'amministratore, con un sì o un no; la scheda di morte resta com'era.
    const before = (await call(admin, 'GET', '/api/studio')).json().moduli.schedaDiMorte;
    expect(
      (await call(secretary, 'PUT', '/api/studio', { moduli: { propostaCodici: true } }))
        .statusCode,
    ).toBe(403);
    expect(
      (await call(admin, 'PUT', '/api/studio', { moduli: { propostaCodici: 'sì' } })).statusCode,
    ).toBe(400);
    expect((await setting(true)).statusCode).toBe(200);
    const moduli = (await call(admin, 'GET', '/api/studio')).json().moduli;
    expect(moduli).toMatchObject({ propostaCodici: true, schedaDiMorte: before });
    expect((await call(doctor, 'GET', '/api/io')).json().propostaCodici).toBe(true);
  });

  it('dalla nota del diario: i codici, le parole del medico e dove sono', async () => {
    const res = await propose(doctor, { voce: note });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.disponibile).toBe(true);
    expect(body.testo).toBe(NOTE);
    expect(body.servizio).toBe('catalogo ICD-9-CM del programma');
    expect(
      body.proposte.map((p: { codice: string; frase: string }) => [p.codice, p.frase]),
    ).toEqual([
      ['250.00', 'Diabete mellito tipo 2'],
      ['401.9', 'Ipertensione arteriosa'],
    ]);
    for (const p of body.proposte as { inizio: number; fine: number; frase: string }[])
      expect(NOTE.slice(p.inizio, p.fine)).toBe(p.frase);
    expect(body.proposte[1].nome).toEqual({
      codice: '401',
      testo: 'ipertensione (arteriosa) (essenziale) (primaria) (sistemica)',
      tipo: 'termine incluso',
    });
    expect(body.proposte.every((p: { giaFraIProblemi: boolean }) => !p.giaFraIProblemi)).toBe(true);
  });

  it('con l’indice alfabetico (D455): le parole che il catalogo non ha come nome, e la sua versione', async () => {
    const res = await propose(doctor, { testo: 'Ipercolesterolemia. Faringite. Dolore lombare.' });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(
      body.proposte.map((p: { codice: string; nome: { tipo: string } }) => [p.codice, p.nome.tipo]),
    ).toEqual([
      ['272.0', 'indice alfabetico'],
      ['462', 'indice alfabetico'],
    ]);
    expect(body.proposte[0].nome.testo).toBe('Ipercolesterolemia 272.0');
    expect(body.versioni.map((v: { kind: string }) => v.kind).sort()).toEqual([
      'diagnosi',
      'diagnosi_indice',
      'diagnosi_sigle',
    ]);
  });

  it('con l’elenco delle sigle (D459): la sigla in maiuscolo porta alla voce dell’indice', async () => {
    const res = await propose(doctor, { testo: 'BPCO in follow-up. Non bpco.' });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(
      body.proposte.map((p: { codice: string; frase: string; nome: { tipo: string } }) => [
        p.codice,
        p.frase,
        p.nome.tipo,
      ]),
    ).toEqual([['496', 'BPCO', 'sigla']]);
    expect(body.proposte[0].nome.testo).toBe(
      'BPCO, Broncopneumopatia cronica ostruttiva: Malattia, malato › Polmone NIA › Ostruttiva (cronica) (COPD) 496',
    );
  });

  it('senza i segni del grassetto e dell’evidenziato: le parole sono quelle che il medico legge', async () => {
    const res = await propose(doctor, {
      testo: 'Controllo. ==Ipertensione arteriosa== nota; **diabete mellito tipo 2**.',
    });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.testo).toBe('Controllo. Ipertensione arteriosa nota; diabete mellito tipo 2.');
    expect(body.proposte.map((p: { frase: string }) => p.frase)).toEqual([
      'Ipertensione arteriosa',
      'diabete mellito tipo 2',
    ]);
  });

  it('dal testo del modulo; il codice già fra i problemi aperti lo dice', async () => {
    const problem = await call(doctor, 'POST', `/api/pazienti/${s.richPatient}/voci`, {
      tipo: 'problema',
      data: '2026-12-05',
      descrizione: 'Diabete mellito tipo 2',
      classificazione: 'ICD-9-CM',
      codice: '250.00',
      stato: 'attivo',
    });
    expect(problem.statusCode, problem.body).toBe(201);
    const res = await propose(doctor, { testo: 'Diabete mellito tipo 2. Padre iperteso.' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().proposte).toMatchObject([{ codice: '250.00', giaFraIProblemi: true }]);
    // Dal problema salvato: la sua descrizione.
    const fromProblem = await propose(doctor, { voce: problem.json<{ id: string }>().id });
    expect(fromProblem.json().proposte).toMatchObject([
      { codice: '250.00', giaFraIProblemi: true },
    ]);
  });

  it('nulla si scrive in cartella: le voci restano quelle di prima', async () => {
    const count = async () =>
      (await call(doctor, 'GET', `/api/pazienti/${s.richPatient}/voci?tipo=problema`)).json<{
        voci: unknown[];
      }>().voci.length;
    const before = await count();
    expect((await propose(doctor, { testo: 'Fibrillazione atriale. Gotta.' })).statusCode).toBe(
      200,
    );
    expect(await count()).toBe(before);
  });

  it('la segreteria no; voce, testo e tipo di voce sbagliati sono rifiutati', async () => {
    expect((await propose(secretary, { voce: note })).statusCode).toBe(403);
    expect((await propose(doctor, {})).statusCode).toBe(400);
    expect((await propose(doctor, { voce: note, testo: 'Gotta' })).statusCode).toBe(400);
    expect((await propose(doctor, { testo: 'x'.repeat(4001) })).statusCode).toBe(400);
    const allergy = await call(doctor, 'GET', `/api/pazienti/${s.richPatient}/voci?tipo=allergia`);
    const allergyId = allergy.json<{ voci: { id: string }[] }>().voci[0]!.id;
    expect((await propose(doctor, { voce: allergyId })).statusCode).toBe(400);
  });

  it('nel registro chi, quando, il catalogo e la versione, anche quando è negato', async () => {
    const mine = await logged(s.users.titolare.id);
    expect(mine.length).toBeGreaterThanOrEqual(5);
    expect(mine.every((r) => r.servizio === 'catalogo ICD-9-CM del programma')).toBe(true);
    expect(
      mine.every((r) => typeof r.versione === 'string' && /dal \d{4}-\d{2}-\d{2}/.test(r.versione)),
    ).toBe(true);
    expect((await logged(s.users.segreteria.id)).map((r) => r.outcome)).toEqual(['negato']);
  });

  it('spenta di nuovo, la proposta non parte', async () => {
    expect((await setting(false)).statusCode).toBe(200);
    expect((await propose(doctor, { voce: note })).statusCode).toBe(409);
  });
});
