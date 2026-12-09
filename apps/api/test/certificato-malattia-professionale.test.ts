import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildFiscalCode, INAIL_ITALY } from '@mmg/domain';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, doctorProfile, patient, studio } from '../src/db/schema';
import { studioDate } from '../src/prescriptions/rules-check';
import { addImaginaryInailTowns } from '../src/reference/imaginary-towns';
import { middayOf } from './helpers/dates';
import { insertInailTestTables } from './helpers/inail-tables';
import { importOccupationalDiseaseList } from './helpers/occupational-list';
import { pdfText } from './helpers/pdf-text';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Certificato di malattia professionale all'INAIL nel servizio (D320): bozza proposta dalla
 * cartella, controlli con le tabelle dell'INAIL e con l'elenco dell'art. 139, scheda per il
 * servizio online, numero dell'INAIL, denuncia dell'art. 139, scarto, continuativo, permessi,
 * registro degli accessi e Oggi. Lavoratore e medico inventati, nati in comuni immaginari.
 */
const WORKER_CF = buildFiscalCode({
  surname: 'Inventato',
  name: 'Lavoratore',
  birthDate: '1965-07-09',
  sex: 'M',
  placeCode: 'X001',
});
const DOCTOR_CF = buildFiscalCode({
  surname: 'Marchi',
  name: 'Elena',
  birthDate: '1970-03-04',
  sex: 'F',
  placeCode: 'X002',
});

describe('certificato di malattia professionale all’INAIL (D320)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let titolare: string;
  let segreteria: string;
  let sostituto: string;
  let today: string;
  let work: string;

  const req = (cookie: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: middayOf(new Date()) });
    today = studioDate(s.clock.now());
    await insertInailTestTables(t.db);
    expect(await addImaginaryInailTowns(t.db, 'prova')).toBe(999);
    await t.db
      .update(patient)
      .set({
        fiscalCode: WORKER_CF,
        lastName: 'Inventato',
        firstName: 'Lavoratore',
        sex: 'M',
        birthDate: '1965-07-09',
        birthPlaceCode: 'X001',
        birthPlaceName: 'Comune immaginario 1',
        residenceStreet: 'Via delle Prove',
        residenceNumber: '1',
        residencePostalCode: '10121',
        residenceTown: 'Torino',
        residenceProvince: 'TO',
        phone: '+39 000 0000000',
        email: 'lavoratore@example.invalid',
        occupation: 'Saldatore',
      })
      .where(eq(patient.id, s.richPatient));
    await t.db
      .update(studio)
      .set({ municipality: 'Torino', province: 'TO' })
      .where(eq(studio.id, s.studioId));
    await t.db
      .update(doctorProfile)
      .set({ fiscalCode: DOCTOR_CF, lastName: 'Marchi', firstName: 'Elena' })
      .where(eq(doctorProfile.userId, s.users.titolare.id));
    titolare = await login(s, 'titolare');
    segreteria = await login(s, 'segreteria');
    sostituto = await login(s, 'sostituto');
    work = mkdtempSync(join(tmpdir(), 'mmg-malattia-professionale-'));
  }, 60_000);
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  const importList = async () =>
    expect(await importOccupationalDiseaseList(t.db, work)).toEqual(['importato']);

  /** Il certificato completo: la bozza proposta più quello che scrive il medico. */
  const complete = (proposed: Record<string, unknown>) => ({
    ...proposed,
    worker: { ...(proposed.worker as object), citizenship: INAIL_ITALY },
    work: {
      currentlyWorking: true,
      insuredKind: 'dipendente',
      last: {
        name: 'Officina di prova',
        from: '2001-03-01',
        istatCode: '001272',
        postalCode: '10156',
        street: 'Via del Lavoro',
        number: '2',
        sector: 'industria',
        subsector: 'Metallurgia. Fabbricazione di prodotti in metallo',
        task: 'Saldatore',
      },
      workplace: { istatCode: '001272', postalCode: '10156', asl: 'TO301' },
      lastIsCausing: true,
      risk: 'RUMORE OTOLESIVO',
      riskList: 'I',
      previous: [{ from: '1990-01', to: '2000-12', employer: 'Carpenteria di prova' }],
    },
    diseases: [
      {
        inList: true,
        list: 'I',
        code: 'I.2.01.',
        description: 'IPOACUSIA PERCETTIVA BILATERALE',
        icd10: 'H83.3',
        firstDiagnosisDate: today,
      },
    ],
    prognosis: { kind: 'absent' },
    anamnesis: { remote: 'Nulla di rilievo', priorSequelae: false },
    objectiveExam: 'Esame audiometrico con deficit percettivo bilaterale',
  });

  let draftId: string;
  let proposed: Record<string, unknown>;

  it('la bozza proposta dalla cartella: comune dello studio, lavoratore, mansione', async () => {
    const res = await req(
      titolare,
      'POST',
      `/api/pazienti/${s.richPatient}/malattie-professionali`,
    );
    expect(res.statusCode, res.body).toBe(201);
    const c = res.json();
    draftId = c.id;
    expect(c).toMatchObject({
      stato: 'draft',
      tipo: 'primo',
      etichettaTipo: 'Primo',
      dataRilascio: today,
      numeroDaSegnare: true,
      modificabile: true,
      denuncia139: { dovuta: false, registrabile: false, inviataIl: null },
    });
    expect(c.termine.stato).toBe('in_time');
    proposed = c.certificato;
    expect(proposed).not.toHaveProperty('doctor');
    expect(c.medico).toEqual({ fiscalCode: DOCTOR_CF, lastName: 'Marchi', firstName: 'Elena' });
    expect(proposed).toMatchObject({
      issueIstat: '001272',
      prognosis: { kind: 'none' },
      work: { last: { task: 'Saldatore' }, lastIsCausing: true, previous: [] },
      worker: {
        fiscalCode: WORKER_CF,
        birthPlace: { nation: INAIL_ITALY, istatCode: '999001' },
        residence: { place: { nation: INAIL_ITALY, istatCode: '001272' }, asl: 'TO301' },
      },
    });
  });

  it('la segreteria non legge e non scrive i certificati di malattia professionale', async () => {
    const url = `/api/pazienti/${s.richPatient}/malattie-professionali`;
    expect((await req(segreteria, 'GET', url)).statusCode).toBe(403);
    expect((await req(segreteria, 'POST', url)).statusCode).toBe(403);
    expect(
      (await req(segreteria, 'GET', '/api/oggi')).json().code.malattieProfessionali,
    ).toBeNull();
  });

  it('controlli: che cosa manca, poi i codici con le tabelle e con l’elenco dell’art. 139', async () => {
    const empty = (
      await req(titolare, 'POST', `/api/malattie-professionali-certificati/${draftId}/controlla`)
    ).json();
    expect(empty.problemi.map((p: { field: string }) => p.field)).toEqual(
      expect.arrayContaining([
        'diagnosi',
        'lavoro.rischio',
        'prognosi',
        'Lavoratore.Anagrafica.Cittadinanza',
      ]),
    );
    const put = await req(titolare, 'PUT', `/api/malattie-professionali-certificati/${draftId}`, {
      certificato: complete(proposed),
    });
    expect(put.statusCode, put.body).toBe(200);
    // Senza l'elenco importato il codice non si controlla, e lo si dice.
    const before = (
      await req(titolare, 'POST', `/api/malattie-professionali-certificati/${draftId}/controlla`)
    ).json();
    expect(before.problemi).toEqual([]);
    expect(before.avvisi).toEqual([
      'L’elenco delle malattie dell’art. 139 non è nelle banche dati: i codici dell’elenco non sono controllati',
    ]);
    await importList();
    const wrong = complete(proposed);
    wrong.diseases[0]!.code = 'I.2.99.';
    await req(titolare, 'PUT', `/api/malattie-professionali-certificati/${draftId}`, {
      certificato: wrong,
    });
    const after = (
      await req(titolare, 'POST', `/api/malattie-professionali-certificati/${draftId}/controlla`)
    ).json();
    expect(after).toEqual({
      problemi: [
        {
          field: 'diagnosi[0].codMalattia',
          message: 'Malattia: il codice I.2.99. non è nell’elenco in uso',
        },
      ],
      avvisi: [],
    });
    const wrongCap = complete(proposed);
    wrongCap.work.last.postalCode = '00120';
    await req(titolare, 'PUT', `/api/malattie-professionali-certificati/${draftId}`, {
      certificato: wrongCap,
    });
    const cap = (
      await req(titolare, 'POST', `/api/malattie-professionali-certificati/${draftId}/controlla`)
    ).json();
    expect(cap.problemi).toEqual([
      {
        field: 'lavoro.ultimo.Cap',
        message: 'Ultimo datore di lavoro: il CAP 00120 non è del comune',
      },
    ]);
    await req(titolare, 'PUT', `/api/malattie-professionali-certificati/${draftId}`, {
      certificato: complete(proposed),
    });
  });

  it('un altro medico dell’archivio legge il certificato, non lo cambia, e il registro lo dice', async () => {
    const got = await req(sostituto, 'GET', `/api/malattie-professionali-certificati/${draftId}`);
    expect(got.statusCode).toBe(200);
    const put = await req(sostituto, 'PUT', `/api/malattie-professionali-certificati/${draftId}`, {
      tipo: 'definitivo',
    });
    expect(put.statusCode).toBe(403);
    const [denied] = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.action, 'modifica_certificato_malattia_professionale'),
          eq(accessLog.outcome, 'negato'),
        ),
      );
    expect(denied?.details).toMatchObject({ motivo: 'il certificato è di un altro medico' });
  });

  it('la scheda per il servizio online dell’INAIL, in PDF, con il promemoria della denuncia', async () => {
    const res = await req(
      titolare,
      'GET',
      `/api/malattie-professionali-certificati/${draftId}/scheda`,
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    const text = await pdfText(res.rawPayload);
    for (const s of [
      'scheda per il servizio online',
      'Dati del lavoratore',
      'Anamnesi lavorativa',
      'RUMORE OTOLESIVO',
      'I.2.01.',
      'IPOACUSIA PERCETTIVA BILATERALE',
      'Medico di famiglia',
      'Registro nazionale',
      'TORINO',
    ])
      expect(text).toContain(s);
  });

  it('Oggi: la bozza con il termine; dopo il numero dell’INAIL, la denuncia da registrare', async () => {
    const before = (await req(titolare, 'GET', '/api/oggi')).json().code.malattieProfessionali;
    // Con la bozza vuota dello scenario.
    expect(before.bozze).toContainEqual(
      expect.objectContaining({
        id: draftId,
        termine: expect.any(String),
        statoTermine: 'in_time',
      }),
    );
    expect(before.denunce139).toEqual([]);
    const sent = await req(
      titolare,
      'POST',
      `/api/malattie-professionali-certificati/${draftId}/numero`,
      {
        numero: 'MP-0001',
        inviatoIl: today,
      },
    );
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.json()).toMatchObject({
      stato: 'sent',
      numero: 'MP-0001',
      inviatoIl: today,
      modificabile: false,
      scartabile: false,
      denuncia139: { dovuta: true, registrabile: true },
    });
    const again = await req(
      titolare,
      'POST',
      `/api/malattie-professionali-certificati/${draftId}/numero`,
      {
        numero: 'MP-0002',
        inviatoIl: today,
      },
    );
    expect(again.statusCode).toBe(409);
    const edit = await req(titolare, 'PUT', `/api/malattie-professionali-certificati/${draftId}`, {
      tipo: 'definitivo',
    });
    expect(edit.statusCode).toBe(409);
    const mid = (await req(titolare, 'GET', '/api/oggi')).json().code.malattieProfessionali;
    expect(mid.bozze.map((b: { id: string }) => b.id)).not.toContain(draftId);
    expect(mid.denunce139.map((d: { id: string }) => d.id)).toEqual([draftId]);
  });

  it('la denuncia dell’art. 139: dopo l’invio, il giorno e a chi', async () => {
    const early = await req(
      titolare,
      'POST',
      `/api/malattie-professionali-certificati/${draftId}/denuncia-139`,
      {
        inviataIl: '2000-01-01',
        destinatari: 'ASL Città di Torino; Ispettorato territoriale del lavoro',
      },
    );
    expect(early.statusCode).toBe(400);
    const res = await req(
      titolare,
      'POST',
      `/api/malattie-professionali-certificati/${draftId}/denuncia-139`,
      {
        inviataIl: today,
        destinatari: 'ASL Città di Torino; Ispettorato territoriale del lavoro',
      },
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().denuncia139).toMatchObject({
      dovuta: true,
      inviataIl: today,
      destinatari: 'ASL Città di Torino; Ispettorato territoriale del lavoro',
    });
    const oggi = (await req(titolare, 'GET', '/api/oggi')).json().code.malattieProfessionali;
    expect(oggi.denunce139).toEqual([]);
  });

  it('continuativo dal certificato inviato: stessi dati, prognosi da scrivere, legato al primo', async () => {
    const res = await req(
      titolare,
      'POST',
      `/api/pazienti/${s.richPatient}/malattie-professionali`,
      {
        continuaDa: draftId,
      },
    );
    expect(res.statusCode, res.body).toBe(201);
    const c = res.json();
    expect(c).toMatchObject({ tipo: 'continuativo', primoId: draftId, stato: 'draft' });
    expect(c.certificato.prognosis).toEqual({ kind: 'none' });
    expect(c.certificato.diseases[0].code).toBe('I.2.01.');
    // Una bozza si scarta con il motivo; un certificato inviato no.
    const discarded = await req(
      titolare,
      'POST',
      `/api/malattie-professionali-certificati/${c.id}/scarta`,
      {
        motivo: 'Scritto per errore',
      },
    );
    expect(discarded.json()).toMatchObject({
      stato: 'discarded',
      scarto: { motivo: 'Scritto per errore' },
    });
    const notSent = await req(
      titolare,
      'POST',
      `/api/malattie-professionali-certificati/${draftId}/scarta`,
      {
        motivo: 'Scritto per errore',
      },
    );
    expect(notSent.statusCode).toBe(409);
  });

  it('i certificati non si cancellano e lo storico li tiene', async () => {
    // Il messaggio è quello del trigger: un rifiuto per un altro motivo (un legame con un altro
    // certificato) non basta.
    await expect(
      t.pool.query('delete from occupational_disease_certificate where id = $1', [draftId]),
    ).rejects.toThrow(/I dati dei pazienti non si cancellano/);
    await expect(t.pool.query('truncate occupational_disease_certificate cascade')).rejects.toThrow(
      /I dati dei pazienti non si cancellano/,
    );
    const actions = (
      await t.db
        .select({ action: accessLog.action })
        .from(accessLog)
        .where(eq(accessLog.patientId, s.richPatient))
    ).map((r) => r.action);
    for (const a of [
      'bozza_certificato_malattia_professionale',
      'controllo_certificato_malattia_professionale',
      'scheda_certificato_malattia_professionale',
      'protocollo_certificato_malattia_professionale',
      'denuncia_art139_malattia_professionale',
      'scarto_certificato_malattia_professionale',
    ])
      expect(actions).toContain(a);
  });

  it('con le voci «Lavoro» la bozza propone l’attività in corso e le precedenti (D420)', async () => {
    for (const body of [
      {
        tipo: 'lavoro',
        datore: 'Fonderia di prova',
        dal: '1990-03-01',
        al: '1999-12-31',
        assicurato: 'dipendente',
        comune: '001272',
        settore: 'industria',
        mansione: 'Fonditore',
        esposizioni: 'Silice di prova',
      },
      {
        tipo: 'lavoro',
        datore: 'Carpenteria di prova',
        dal: '2000-01-10',
        assicurato: 'altro',
        assicuratoAltro: 'Socio di cooperativa',
        via: 'Via di Prova',
        civico: '5',
        cap: '10121',
        comune: '001272',
        settore: 'artigianato',
        sottosettore: 'Carpenteria metallica',
        mansione: 'Saldatore',
        esposizioni: 'Fumi di saldatura di prova',
      },
    ]) {
      const r = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/voci`, {
        data: today,
        ...body,
      });
      expect(r.statusCode, r.body).toBe(201);
    }
    const res = await req(
      titolare,
      'POST',
      `/api/pazienti/${s.richPatient}/malattie-professionali`,
    );
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().certificato.work).toMatchObject({
      currentlyWorking: true,
      insuredKind: 'altro',
      insuredOther: 'Socio di cooperativa',
      last: {
        name: 'Carpenteria di prova',
        from: '2000-01-10',
        to: null,
        street: 'Via di Prova',
        number: '5',
        postalCode: '10121',
        istatCode: '001272',
        sector: 'artigianato',
        subsector: 'Carpenteria metallica',
        task: 'Saldatore',
      },
      lastIsCausing: true,
      risk: '',
      // Le attività precedenti come le chiede il certificato: mesi, nome del comune, settore.
      previous: [
        {
          from: '1990-03',
          to: '1999-12',
          employer: 'Fonderia di prova',
          town: 'TORINO',
          sector: 'Industria',
          risk: 'Silice di prova',
          task: 'Fonditore',
        },
      ],
    });
  });
});
