import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, patient, studio } from '../src/db/schema';
import { middayOf } from './helpers/dates';
import { importInfectiousDiseaseList } from './helpers/infectious-list';
import { pdfText } from './helpers/pdf-text';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Segnalazione di malattia infettiva all'ASL nel servizio (D426): elenco dell'allegato A, bozza
 * proposta dalla cartella, controlli, termine di 12 o 48 ore, invio registrato, scarto, scheda e
 * informativa in PDF, permessi, registro degli accessi e Oggi. Paziente e studio inventati.
 */
describe('segnalazione di malattia infettiva all’ASL (D426)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let titolare: string;
  let segreteria: string;
  let sostituto: string;
  let work: string;
  let draftId = '';
  let proposed: Record<string, unknown> = {};
  let person = { lastName: '', firstName: '', fiscalCode: '' };

  const req = (cookie: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const base = (id: string) => `/api/segnalazioni-malattie-infettive/${id}`;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: middayOf(new Date()) });
    await t.db
      .update(patient)
      .set({
        residenceStreet: 'Via delle Prove',
        residenceNumber: '3',
        residencePostalCode: '10100',
        residenceTown: 'Comune di prova',
        residenceProvince: 'TO',
        asl: 'ASL di prova',
        phone: '+39 000 0000001',
        occupation: 'Insegnante',
      })
      .where(eq(patient.id, s.richPatient));
    const [row] = await t.db
      .select({
        lastName: patient.lastName,
        firstName: patient.firstName,
        fiscalCode: patient.fiscalCode,
      })
      .from(patient)
      .where(eq(patient.id, s.richPatient));
    person = row!;
    await t.db
      .update(studio)
      .set({ name: 'Studio medico di prova', pec: 'studio@pec.example.invalid' })
      .where(eq(studio.id, s.studioId));
    titolare = await login(s, 'titolare');
    segreteria = await login(s, 'segreteria');
    sostituto = await login(s, 'sostituto');
    work = mkdtempSync(join(tmpdir(), 'mmg-malattie-infettive-'));
  }, 60_000);
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  it('senza l’elenco importato la ricerca lo dice, e il controllo avvisa', async () => {
    const res = await req(titolare, 'GET', '/api/malattie-infettive');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ disponibile: false, malattie: [], totale: 0 });
    const draft = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/malattie-infettive`);
    const id = draft.json().id as string;
    const put = await req(titolare, 'PUT', base(id), {
      segnalazione: {
        ...draft.json().segnalazione,
        disease: { listed: true, premalCode: '0701', icd9: '070.1', name: 'Epatite', alert: true },
      },
    });
    // Senza l'elenco la malattia resta come l'ha mandata la pagina.
    expect(put.json().segnalazione.disease.name).toBe('Epatite');
    const check = (await req(titolare, 'POST', `${base(id)}/controlla`)).json();
    expect(check.avvisi).toContain(
      'L’elenco delle malattie infettive non è nelle banche dati: la malattia non è controllata con l’elenco',
    );
    const discarded = await req(titolare, 'POST', `${base(id)}/scarta`, { motivo: 'Per prova' });
    expect(discarded.statusCode).toBe(200);
  });

  it('l’elenco dell’allegato A: tutto senza parole, per nome, per codice ICD-9-CM o PREMAL', async () => {
    expect(await importInfectiousDiseaseList(t.db, work)).toEqual(['importato']);
    const all = (await req(titolare, 'GET', '/api/malattie-infettive')).json();
    expect(all).toMatchObject({ disponibile: true, totale: 80, controllatoDa: 'Persona di prova' });
    expect(all.malattie).toHaveLength(80);
    expect(all.atto).toMatch(/7 agosto 2026/);
    const lyme = (await req(titolare, 'GET', '/api/malattie-infettive?q=lyme')).json();
    expect(lyme.malattie.map((m: { codicePremal: string }) => m.codicePremal)).toEqual(['08881']);
    const arbo = (await req(titolare, 'GET', '/api/malattie-infettive?q=066.3')).json();
    expect(arbo.totale).toBe(3);
    const zika = (await req(titolare, 'GET', '/api/malattie-infettive?q=0663zi')).json();
    expect(zika.malattie).toHaveLength(1);
    expect(zika.malattie[0]).toMatchObject({ codicePremal: '0663ZI', allerta: true });
  });

  it('la bozza proposta dalla cartella: paziente, titolare e contatti dell’informativa', async () => {
    const res = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/malattie-infettive`);
    expect(res.statusCode, res.body).toBe(201);
    const r = res.json();
    draftId = r.id;
    expect(r).toMatchObject({
      stato: 'draft',
      etichettaStato: 'Bozza',
      rilevatoIl: s.clock.now().toISOString(),
      termine: { ore: null, entro: null, stato: 'unknown' },
      modificabile: true,
      inviabile: true,
      scartabile: true,
      invio: null,
      medico: { role: 'Medico di medicina generale' },
    });
    expect(r.destinatarioProposto).toBe(
      'Servizio di Igiene e Sanità Pubblica (SISP) – ASL di prova',
    );
    proposed = r.segnalazione;
    expect(proposed).not.toHaveProperty('doctor');
    expect(proposed).toMatchObject({
      disease: null,
      patient: {
        ...person,
        otherId: null,
        residence: 'Via delle Prove 3, 10100 Comune di prova (TO)',
        residenceAsl: 'ASL di prova',
        phone: '+39 000 0000001',
        occupation: 'Insegnante',
      },
      notice: {
        given: null,
        controller: 'Studio medico di prova',
        contacts: 'studio@pec.example.invalid',
      },
    });
  });

  it('solo il medico, e solo chi l’ha scritta la cambia', async () => {
    const url = `/api/pazienti/${s.richPatient}/malattie-infettive`;
    expect((await req(segreteria, 'GET', url)).statusCode).toBe(403);
    expect((await req(segreteria, 'POST', url)).statusCode).toBe(403);
    expect((await req(segreteria, 'GET', '/api/oggi')).json().code.malattieInfettive).toBeNull();
    const put = await req(sostituto, 'PUT', base(draftId), { segnalazione: proposed });
    expect(put.statusCode).toBe(403);
    const [denied] = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.action, 'modifica_segnalazione_malattia_infettiva'),
          eq(accessLog.outcome, 'negato'),
        ),
      );
    expect(denied?.details).toMatchObject({ motivo: 'la segnalazione è di un altro medico' });
  });

  it('la malattia dell’elenco si prende dall’elenco: nome, codici e allerta del decreto', async () => {
    const res = await req(titolare, 'PUT', base(draftId), {
      segnalazione: {
        ...proposed,
        disease: { listed: true, premalCode: '0701', icd9: null, name: 'altro', alert: false },
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const r = res.json();
    expect(r.segnalazione.disease).toEqual({
      listed: true,
      premalCode: '0701',
      icd9: '070.1',
      name: 'EPATITE VIRALE A',
      alert: true,
    });
    expect(r.termine.ore).toBe(12);
    expect(r.termine.entro).toBe(new Date(s.clock.now().getTime() + 12 * 3_600_000).toISOString());
    expect(r.termine.stato).toBe('in_time');
  });

  it('i controlli dicono che cosa manca; l’invio non si registra finché ci sono problemi', async () => {
    const check = (await req(titolare, 'POST', `${base(draftId)}/controlla`)).json();
    const fields = check.problemi.map((p: { field: string }) => p.field);
    expect(fields).toEqual(expect.arrayContaining(['classificazione', 'informativa']));
    const sending = {
      inviataIl: s.clock.now().toISOString(),
      mezzo: 'pec',
      destinatario: 'Servizio di Igiene e Sanità Pubblica (SISP) – ASL di prova',
    };
    const refused = await req(titolare, 'POST', `${base(draftId)}/invio`, sending);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().dettagli.problemi.length).toBeGreaterThan(0);
  });

  it('l’invio registrato: dopo il rilevamento, non dopo adesso, con l’informativa prima', async () => {
    const today = s.clock.now().toISOString().slice(0, 10);
    const put = await req(titolare, 'PUT', base(draftId), {
      segnalazione: {
        ...proposed,
        disease: { listed: true, premalCode: '0701', icd9: null, name: '', alert: null },
        caseClass: 'probabile',
        notice: { ...(proposed.notice as object), given: true, on: today, to: 'alla paziente' },
      },
    });
    expect(put.statusCode, put.body).toBe(200);
    const check = (await req(titolare, 'POST', `${base(draftId)}/controlla`)).json();
    expect(check.problemi).toEqual([]);
    const at = (ms: number) => new Date(s.clock.now().getTime() + ms).toISOString();
    const sending = { mezzo: 'pec', destinatario: 'SISP – ASL di prova', nota: 'Ricevuta 1' };
    const early = await req(titolare, 'POST', `${base(draftId)}/invio`, {
      ...sending,
      inviataIl: at(-3_600_000),
    });
    expect(early.statusCode).toBe(400);
    const future = await req(titolare, 'POST', `${base(draftId)}/invio`, {
      ...sending,
      inviataIl: at(3_600_000),
    });
    expect(future.statusCode).toBe(400);
    const ok = await req(titolare, 'POST', `${base(draftId)}/invio`, {
      ...sending,
      inviataIl: at(0),
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({
      stato: 'sent',
      modificabile: false,
      inviabile: false,
      scartabile: false,
      termine: { ore: 12, stato: 'in_time' },
      invio: {
        mezzo: 'pec',
        etichettaMezzo: 'Posta elettronica certificata',
        destinatario: 'SISP – ASL di prova',
        nota: 'Ricevuta 1',
      },
    });
    expect((await req(titolare, 'PUT', base(draftId), { segnalazione: proposed })).statusCode).toBe(
      409,
    );
    expect(
      (await req(titolare, 'POST', `${base(draftId)}/scarta`, { motivo: 'per prova' })).statusCode,
    ).toBe(409);
  });

  it('la scheda e l’informativa in PDF, dalla segnalazione inviata', async () => {
    const res = await req(titolare, 'GET', `${base(draftId)}/scheda`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    const text = (await pdfText(res.rawPayload)).replace(/\s+/g, ' ');
    expect(text).toContain('Segnalazione di malattia infettiva');
    expect(text).toContain('Malattia: EPATITE VIRALE A');
    expect(text).toContain('Codice della malattia nel sistema PREMAL: 0701');
    expect(text).toContain('Classificazione del caso: Probabile');
    expect(text).toContain('Destinatario: SISP – ASL di prova');
    expect(text).toContain('Mezzo: Posta elettronica certificata');
    const info = await req(titolare, 'GET', `${base(draftId)}/informativa`);
    expect(info.statusCode).toBe(200);
    const notice = (await pdfText(info.rawPayload)).replace(/\s+/g, ' ');
    expect(notice).toContain('La presente Struttura Sanitaria Studio medico di prova, titolare');
    expect(notice).toContain('Il Responsabile della Protezione dei Dati è ________________,');
    expect(notice).toContain('(studio@pec.example.invalid)');
    expect(notice).toContain('con le modalità di indicate sul sito istituzionale del Garante');
  });

  it('fuori elenco l’allerta la sceglie il medico: senza, il termine non si sa', async () => {
    const res = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/malattie-infettive`);
    const id = res.json().id as string;
    const put = async (alert: boolean | null) =>
      (
        await req(titolare, 'PUT', base(id), {
          segnalazione: {
            ...res.json().segnalazione,
            disease: {
              listed: false,
              premalCode: null,
              icd9: null,
              name: 'Malattia inusuale',
              alert,
            },
          },
        })
      ).json();
    expect((await put(null)).termine).toMatchObject({ ore: null, stato: 'unknown' });
    const check = (await req(titolare, 'POST', `${base(id)}/controlla`)).json();
    expect(check.problemi.map((p: { field: string }) => p.field)).toContain('allerta');
    expect((await put(false)).termine.ore).toBe(48);
    // Un codice dell'elenco che l'elenco in uso non ha: da scegliere di nuovo.
    await req(titolare, 'PUT', base(id), {
      segnalazione: {
        ...res.json().segnalazione,
        disease: { listed: true, premalCode: '99999', icd9: null, name: 'Inventata', alert: false },
      },
    });
    const unknown = (await req(titolare, 'POST', `${base(id)}/controlla`)).json();
    expect(unknown.problemi.map((p: { message: string }) => p.message)).toContain(
      'Il codice 99999 non è nell’elenco in uso: scegliere di nuovo la malattia',
    );
    expect((await put(false)).termine.ore).toBe(48);
    // In Oggi la bozza con il termine, senza la malattia.
    const oggi = (await req(titolare, 'GET', '/api/oggi')).json().code.malattieInfettive;
    expect(oggi.bozze).toHaveLength(2);
    const mine = oggi.bozze.find((b: { id: string }) => b.id === id);
    expect(mine).toMatchObject({ termine: { ore: 48 }, statoTermine: 'in_time' });
    expect(JSON.stringify(oggi)).not.toMatch(/inusuale/i);
    // Scartata con il motivo: resta, e non si stampa più.
    const discarded = await req(titolare, 'POST', `${base(id)}/scarta`, {
      motivo: 'Scritta per errore',
    });
    expect(discarded.json()).toMatchObject({
      stato: 'discarded',
      scarto: { motivo: 'Scritta per errore' },
    });
    expect((await req(titolare, 'GET', `${base(id)}/scheda`)).statusCode).toBe(409);
  });

  it('l’informativa si dà prima della segnalazione: la sua data non dopo l’invio', async () => {
    const res = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/malattie-infettive`);
    const id = res.json().id as string;
    const day = 86_400_000;
    const at = (ms: number) => new Date(s.clock.now().getTime() + ms).toISOString();
    const today = s.clock.now().toISOString().slice(0, 10);
    const put = await req(titolare, 'PUT', base(id), {
      rilevatoIl: at(-3 * day),
      segnalazione: {
        ...res.json().segnalazione,
        disease: { listed: true, premalCode: '08881', icd9: null, name: '', alert: null },
        caseClass: 'confermato',
        notice: { ...res.json().segnalazione.notice, given: true, on: today, to: 'al paziente' },
      },
    });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json().termine.ore).toBe(48);
    const sending = { mezzo: 'portale', destinatario: 'SISP – ASL di prova' };
    const before = await req(titolare, 'POST', `${base(id)}/invio`, {
      ...sending,
      inviataIl: at(-2 * day),
    });
    expect(before.statusCode).toBe(400);
    expect(before.json().errore).toBe(
      'L’informativa si dà prima della segnalazione (art. 4, c. 3): la sua data è dopo l’invio',
    );
    // Inviata adesso, oltre le 48 ore dal rilevamento: si registra, con il termine superato.
    const late = await req(titolare, 'POST', `${base(id)}/invio`, { ...sending, inviataIl: at(0) });
    expect(late.statusCode, late.body).toBe(200);
    expect(late.json().termine).toMatchObject({ ore: 48, stato: 'late' });
  });

  it('senza il nome del servizio nel pacchetto, il destinatario con le parole del decreto', async () => {
    await t.db.update(studio).set({ regionName: null }).where(eq(studio.id, s.studioId));
    const r = (await req(titolare, 'GET', base(draftId))).json();
    expect(r.destinatarioProposto).toBe(
      'Struttura preposta dell’Azienda sanitaria competente per territorio (ASL di prova)',
    );
  });

  it('il registro degli accessi, lo storico e niente cancellazioni', async () => {
    const actions = await t.db
      .select({ action: accessLog.action })
      .from(accessLog)
      .where(eq(accessLog.patientId, s.richPatient));
    const seen = actions.map((a) => a.action);
    for (const a of [
      'bozza_segnalazione_malattia_infettiva',
      'invio_segnalazione_malattia_infettiva',
      'scheda_segnalazione_malattia_infettiva',
      'informativa_segnalazione_malattia_infettiva',
      'scarto_segnalazione_malattia_infettiva',
    ])
      expect(seen, a).toContain(a);
    await expect(t.db.execute(sql`delete from infectious_disease_report`)).rejects.toThrow();
    await expect(
      t.db.execute(sql`update ref_infectious_disease set alert = not alert`),
    ).rejects.toThrow();
  });
});
