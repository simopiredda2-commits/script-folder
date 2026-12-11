import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, patient, refDrug, referenceDataset } from '../src/db/schema';
import { importInfectiousDiseaseList } from './helpers/infectious-list';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * «Cerca nelle fonti» (D366, D460): si accende per lo studio; si cerca senza un paziente e senza
 * dati dei pazienti nella domanda; nel registro ogni ricerca con il servizio, le fonti e le
 * versioni, anche quella fermata, mai la domanda. Il testo si legge solo negli atti ufficiali; delle
 * schede tecniche e delle linee guida, la sezione o il titolo e il collegamento. I farmaci sono
 * inventati, come i pazienti.
 */
describe('Cerca nelle fonti (D460)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let work: string;
  let doctor: string;
  let secretary: string;
  let admin: string;

  const BDF = 'https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/999/farmaci';

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    work = mkdtempSync(join(tmpdir(), 'mmg-fonti-'));
    expect(await importInfectiousDiseaseList(t.db, work)).not.toContain('errore');
    const [d] = await t.db
      .insert(referenceDataset)
      .values({
        kind: 'farmaci',
        series: 'farmaci-prova-fonti',
        title: 'Anagrafica dei farmaci di prova',
        mappingVersion: '1',
        origin: 'sync',
        sha256: 'prova-fonti',
        bytes: 1,
        validFrom: '2026-01-01',
        validFromBasis: 'scaricamento',
        rows: 3,
        importedBy: 'prova',
      })
      .returning();
    await t.db.insert(refDrug).values([
      {
        datasetId: d!.id,
        aic: '123456011',
        name: 'PARACETAMOLO PROVA',
        activeIngredient: 'PARACETAMOLO',
        rcpLink: `${BDF}/123456/stampati?ts=RCP`,
      },
      // Il collegamento è di un altro medicinale: non si mostra (D391).
      {
        datasetId: d!.id,
        aic: '654321011',
        name: 'PARACETAMOLO ALTRO PROVA',
        activeIngredient: 'PARACETAMOLO',
        rcpLink: `${BDF}/111111/stampati?ts=RCP`,
      },
      {
        datasetId: d!.id,
        aic: '777777011',
        name: 'ASSOCIAZIONE PROVA',
        activeIngredient: 'PARACETAMOLO/CODEINA',
        rcpLink: `${BDF}/777777/stampati?ts=RCP`,
      },
    ]);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    admin = await login(s, 'amministratore');
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  const call = (cookie: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, payload });
  const search = (cookie: string, domanda: string, fonti: string[] = ['atti', 'aifa', 'iss']) =>
    call(cookie, 'POST', '/api/fonti/ricerca', { domanda, fonti });
  const logged = async (userId: string) =>
    (
      await t.db
        .select({
          outcome: accessLog.outcome,
          details: accessLog.details,
          patientId: accessLog.patientId,
        })
        .from(accessLog)
        .where(and(eq(accessLog.action, 'ricerca_fonti'), eq(accessLog.userId, userId)))
        .orderBy(accessLog.id)
    ).map((r): Record<string, unknown> & { outcome: string; patientId: string | null } => ({
      ...(r.details as Record<string, unknown>),
      outcome: r.outcome,
      patientId: r.patientId,
    }));

  it('spenta per difetto: la accende l’amministratore in Strumenti › Studio', async () => {
    const off = await search(doctor, 'morbillo');
    expect(off.statusCode).toBe(409);
    expect(off.json().errore).toMatch(/spenta per lo studio.*Strumenti › Studio/);
    expect((await logged(s.users.titolare.id)).at(-1)).toMatchObject({
      outcome: 'negato',
      motivo: 'spenta per lo studio',
      patientId: null,
    });
    expect((await call(doctor, 'GET', '/api/io')).json().ricercaFonti).toBe(false);
    const before = (await call(admin, 'GET', '/api/studio')).json().moduli;
    expect(before.ricercaFonti).toBe(false);
    expect(
      (await call(secretary, 'PUT', '/api/studio', { moduli: { ricercaFonti: true } })).statusCode,
    ).toBe(403);
    expect(
      (await call(admin, 'PUT', '/api/studio', { moduli: { ricercaFonti: 'sì' } })).statusCode,
    ).toBe(400);
    expect(
      (await call(admin, 'PUT', '/api/studio', { moduli: { ricercaFonti: true } })).statusCode,
    ).toBe(200);
    const after = (await call(admin, 'GET', '/api/studio')).json().moduli;
    expect(after).toMatchObject({
      ricercaFonti: true,
      propostaCodici: before.propostaCodici,
      schedaDiMorte: before.schedaDiMorte,
    });
    expect((await call(doctor, 'GET', '/api/io')).json().ricercaFonti).toBe(true);
  });

  it('negli atti ufficiali il testo, con le parole evidenziate; nel registro le versioni, non la domanda', async () => {
    const res = await search(secretary, 'Quando si segnala il morbillo?', ['atti']);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.servizio).toBe('indice delle fonti del programma');
    expect(body.gruppi.map((g: { fonte: string }) => g.fonte)).toEqual(['atti']);
    const hit = body.gruppi[0].risultati.find((r: { titolo: string }) =>
      /morbillo/i.test(r.titolo),
    );
    expect(hit).toMatchObject({ tipo: 'atto', motivo: null, etichettaData: 'in vigore dal' });
    expect(hit.testo).toMatch(/morbillo/i);
    expect(hit.evidenze.titolo.length + hit.evidenze.testo.length).toBeGreaterThan(0);
    // «segnala» non è nelle fonti: non conta.
    expect(body.nonTrovate).toContain('segnala');
    const entry = (await logged(s.users.segreteria.id)).at(-1)!;
    expect(entry).toMatchObject({
      outcome: 'consentito',
      servizio: 'indice delle fonti del programma',
      fonti: ['atti'],
      patientId: null,
    });
    expect(entry.versione).toMatch(/in vigore dal/);
    expect(entry.risultati).toBeGreaterThan(0);
    expect(JSON.stringify(entry).toLowerCase()).not.toContain('morbillo');
  });

  it('le schede del programma: il passo dove si può riprodurre, altrimenti il motivo', async () => {
    const nota = (await search(doctor, 'LDL Nota 13', ['atti'])).json().gruppi[0].risultati;
    expect(nota[0]).toMatchObject({ tipo: 'scheda', motivo: null });
    expect(nota[0].testo).toMatch(/Colesterolo LDL/);
    const esh = (await search(doctor, 'pressione ESH', ['atti'])).json().gruppi[0].risultati;
    const card = esh.find((r: { tipo: string }) => r.tipo === 'scheda');
    expect(card.testo).toBeNull();
    expect(card.motivo).toBeTruthy();
    expect(card.collegamenti.length).toBeGreaterThan(0);
  });

  it('schede tecniche: le sezioni nominate e il collegamento all’AIFA, senza il testo (D391)', async () => {
    const res = await search(doctor, 'Paracetamolo: controindicazioni in gravidanza', ['aifa']);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.nonTrovate).toEqual([]);
    const [single, combo] = body.gruppi[0].risultati;
    expect(single).toMatchObject({
      tipo: 'scheda_tecnica',
      titolo: 'PARACETAMOLO',
      dove: 'sezione 4.3 Controindicazioni; sezione 4.6 Gravidanza ed allattamento',
      testo: null,
      collegamenti: [{ etichetta: 'PARACETAMOLO PROVA', url: `${BDF}/123456/stampati?ts=RCP` }],
    });
    expect(single.motivo).toMatch(/sito dell’AIFA/);
    expect(combo).toMatchObject({ titolo: 'PARACETAMOLO/CODEINA' });
    expect(body.gruppi[0].risultati).toHaveLength(2);
  });

  it('linee guida dell’ISS: il titolo, chi l’ha prodotta e il collegamento, senza il testo', async () => {
    const [hit] = (await search(doctor, 'endometriosi', ['iss'])).json().gruppi[0].risultati;
    expect(hit).toMatchObject({
      tipo: 'linea_guida',
      titolo: 'Gestione dell’endometriosi',
      testo: null,
      collegamenti: [
        { etichetta: 'Sul sito dell’ISS', url: 'https://www.iss.it/-/gestione-endometriosi' },
      ],
    });
    expect(hit.dove).toMatch(/^Produttore: SIGO/);
    expect(hit.motivo).toMatch(/Istituto Superiore di Sanità/);
  });

  it('con un codice fiscale o con il nome e il cognome di un paziente dello studio non si cerca', async () => {
    const cf = await search(doctor, 'terapia di RSSMRA80A01H501U');
    expect(cf.statusCode).toBe(400);
    expect(cf.json().errore).toMatch(/codice fiscale/);
    const [p] = await t.db
      .select({ first: patient.firstName, last: patient.lastName })
      .from(patient)
      .where(eq(patient.id, s.patients.titolare[0]!));
    const name = await search(
      doctor,
      `diabete di ${p!.first.toUpperCase()} ${p!.last.toLowerCase()}`,
    );
    expect(name.statusCode).toBe(400);
    expect(name.json().errore).toMatch(/nome e il cognome di un paziente/);
    const entries = (await logged(s.users.titolare.id)).slice(-2);
    expect(entries.map((e) => [e.outcome, e.motivo])).toEqual([
      ['negato', 'codice fiscale nella domanda'],
      ['negato', 'nome e cognome di un paziente nella domanda'],
    ]);
    // Parole intere: un nome come «Ivo» sta anche dentro «motivo» (caduta del giro 1177 di «CI»).
    const words = new Set(
      JSON.stringify(entries)
        .toLowerCase()
        .split(/[^a-zà-ÿ0-9]+/),
    );
    expect(JSON.stringify(entries).toLowerCase()).not.toContain('rssmra');
    for (const word of [p!.first.toLowerCase(), p!.last.toLowerCase()])
      for (const part of word.split(/[^a-zà-ÿ]+/).filter(Boolean))
        expect(words.has(part), part).toBe(false);
    // Il cognome da solo no: spesso è il nome di una malattia.
    expect((await search(doctor, p!.last, ['iss'])).statusCode).toBe(200);
  });

  it('la domanda e le fonti si controllano', async () => {
    expect((await search(doctor, '   ')).statusCode).toBe(400);
    expect((await search(doctor, 'morbillo', [])).statusCode).toBe(400);
    expect((await search(doctor, 'morbillo', ['altro'])).statusCode).toBe(400);
    expect((await search(doctor, 'x'.repeat(501))).statusCode).toBe(400);
  });
});
