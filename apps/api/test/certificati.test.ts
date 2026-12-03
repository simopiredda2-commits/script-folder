import {
  SimulatedReminderSender,
  SimulatedSickLeaveGateway,
  type SimulatedSickLeaveOutcome,
} from '@mmg/integrations';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  healthUnitsOfRegion,
  PAPER_CERTIFICATE_PUBLIC_SECTOR,
  PAPER_CERTIFICATE_SOURCE,
  PAPER_CERTIFICATE_STEPS,
  PAPER_ONLY_ON_PAPER,
  PAPER_RECTIFICATION_REASON,
} from '@mmg/domain';
import {
  accessLog,
  certificateDelivery,
  certificateSubmission,
  doctorProfile,
  patient,
  serviceCredential,
  serviceSession,
  sickLeaveCertificate,
  studio,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import {
  PAPER_BENEFIT_ATTESTATION,
  PAPER_FOOTER,
  PAPER_SUBTITLE,
  RELEASE_FOOTER,
} from '../src/certificates/pdf';
import { studioDate } from '../src/prescriptions/rules-check';
import { pdfText } from './helpers/pdf-text';
import {
  createScenario,
  login,
  SCENARIO_ASL,
  SCENARIO_REGION,
  type Scenario,
} from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';
import { studioDayFrom } from './helpers/dates';

const DAY = 86_400_000;
const norm = (text: string) => text.replace(/\s+/g, ' ');
/** Codice della regione dello studio dello scenario, dall'elenco del Ministero della Salute. */
const regionCode = healthUnitsOfRegion(SCENARIO_REGION)![0]!.regionCode;

interface CertView {
  id: string;
  stato: string;
  tipo: string;
  dataInizio: string;
  dataFine: string;
  protocollo: string | null;
  rettificaDi: string | null;
  annullabile: boolean;
  rettificabile: boolean;
  errore: { tipo: string; codice: string | null; messaggio: string } | null;
  residenza: { via: string; civico: string; cap: string; comune: string; provincia: string };
  dataRilascio: string;
  cartaceo: { il: string; motivo: string } | null;
  suCarta: boolean;
  suCartaDopoRispostaMancata: boolean;
  rettificaDelCartaceoDel: string | null;
  rettificabileSuCarta: boolean;
  continuabile: boolean;
}

describe('certificati di malattia INPS (tappa 8)', () => {
  let t: TestDatabase;
  let s: Scenario;
  const c: Record<string, string> = {};
  let outcome: SimulatedSickLeaveOutcome = 'accepted';
  const inps = new SimulatedSickLeaveGateway({ decide: () => outcome, now: () => s.clock.now() });
  const sender = new SimulatedReminderSender();
  const today = () => studioDate(s.clock.now());
  const plus = (n: number) => studioDayFrom(s.clock.now(), n);

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { sickLeaveGateway: inps, reminderSender: sender });
    for (const who of ['titolare', 'segreteria', 'sostituto'] as const)
      c[who] = await login(s, who);
    // Recapiti e residenza inventati del lavoratore, per le consegne e la copia.
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(patient)
        .set({
          email: 'lavoratore@esempio.invalid',
          phone: '+39 000 0000001',
          employerEmail: 'datore@esempio.invalid',
          residenceStreet: 'Via dei Prova',
          residenceNumber: '',
          residencePostalCode: '10121',
          residenceTown: 'Torino',
          residenceProvince: 'to',
          birthDate: '1980-05-05',
        })
        .where(eq(patient.id, s.richPatient)),
    );
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (method: 'GET' | 'POST' | 'PUT', url: string, who = 'titolare', payload?: object) =>
    s.app.inject({ method, url, headers: { cookie: c[who]! }, ...(payload ? { payload } : {}) });
  const create = async (body: object = {}, who = 'titolare') => {
    const res = await req('POST', `/api/pazienti/${s.richPatient}/certificati`, who, body);
    expect(res.statusCode, res.body).toBe(201);
    return res.json<CertView>();
  };
  const good = () => ({
    tipo: 'I',
    visita: 'A',
    dataInizio: today(),
    dataFine: plus(2),
    codiceDiagnosi: '487.1',
    noteDiagnosi: 'Sindrome influenzale di prova',
  });
  const send = (id: string, who = 'titolare') =>
    req('POST', `/api/certificati/${id}/invia`, who, {});
  const sent = async (body: object = good()) => {
    const draft = await create(body);
    const res = await send(draft.id);
    expect(res.json(), res.body).toMatchObject({ esito: 'accepted' });
    return (await req('GET', `/api/certificati/${draft.id}`)).json<CertView>();
  };
  const pdf = async (id: string, which: 'copia' | 'attestato') => {
    const res = await req('GET', `/api/certificati/${id}/${which}`);
    expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    return norm(await pdfText(res.rawPayload));
  };

  it('solo il medico: la segreteria non vede e non prepara certificati, e resta nel registro', async () => {
    expect(
      (await req('GET', `/api/pazienti/${s.richPatient}/certificati`, 'segreteria')).statusCode,
    ).toBe(403);
    expect(
      (await req('POST', `/api/pazienti/${s.richPatient}/certificati`, 'segreteria', {}))
        .statusCode,
    ).toBe(403);
    const [last] = await t.db
      .select()
      .from(accessLog)
      .where(
        and(eq(accessLog.patientId, s.richPatient), eq(accessLog.action, 'certificato_bozza')),
      );
    expect(last!.outcome).toBe('negato');
  });

  it('la bozza parte dalla residenza in anagrafica, con la provincia in maiuscolo', async () => {
    const d = await create();
    expect(d).toMatchObject({
      stato: 'draft',
      tipo: 'I',
      dataInizio: today(),
      dataFine: today(),
      residenza: {
        via: 'Via dei Prova',
        civico: '',
        cap: '10121',
        comune: 'Torino',
        provincia: 'TO',
      },
    });
  });

  it('i controlli dell’INPS prima dell’invio, con i suoi codici; nessun invio se ce n’è uno', async () => {
    const d = await create({
      ...good(),
      dataRilascio: plus(-3),
      dataFine: plus(120),
      codiceDiagnosi: 'XYZ',
      residenza: { via: 'V', cap: '101', comune: 'Torino', provincia: 'TO' },
    });
    const before = inps.received.length;
    const res = await send(d.id);
    expect(res.statusCode).toBe(422);
    const codes = res
      .json<{ dettagli: { problemi: { code: string }[] } }>()
      .dettagli.problemi.map((p) => p.code);
    expect(codes).toEqual(expect.arrayContaining(['26', '25', '43', '421', '437']));
    expect(inps.received.length).toBe(before);
    const check = await req('POST', `/api/certificati/${d.id}/controlla`);
    expect(check.json<{ problemi: unknown[] }>().problemi.length).toBe(codes.length);
  });

  it('invio: protocollo e data di ricezione; senza credenziali nel messaggio; civico «SNC»', async () => {
    const cert = await sent();
    expect(cert).toMatchObject({ stato: 'sent', protocollo: expect.stringMatching(/^SIM\d{9}$/) });
    const msg = inps.received.at(-1)!;
    expect(msg.residence).toMatchObject({ number: 'SNC', province: 'TO' });
    expect(msg.sickness).toMatchObject({ type: 'I', visit: 'A', diagnosisCode: '487.1' });
    expect(inps.receivedAuth.at(-1)).toEqual({
      operation: 'invio',
      username: `sistema_ts-${s.users.titolare.username}`,
    });
    const [sub] = await t.db
      .select()
      .from(certificateSubmission)
      .where(eq(certificateSubmission.certificateId, cert.id));
    expect(sub).toMatchObject({
      operation: 'invio',
      outcome: 'accepted',
      environment: 'simulator',
    });
    expect(JSON.stringify(sub!.request)).not.toMatch(/parola-di-prova|password|"pin"/);
  });

  it('nel messaggio i codici della regione e dell’ASL del medico, controllati prima dell’invio (221, 222, 223)', async () => {
    const before = inps.received.length;
    await sent();
    expect(inps.received.at(-1)!.doctor).toMatchObject({ regionCode, aslCode: SCENARIO_ASL });
    const d = await create(good());
    const refused = async (code: string) => {
      const check = await req('POST', `/api/certificati/${d.id}/controlla`);
      expect(check.json<{ problemi: { code: string }[] }>().problemi.map((p) => p.code)).toContain(
        code,
      );
      const res = await send(d.id);
      expect(res.statusCode, res.body).toBe(422);
      expect(
        res
          .json<{ dettagli: { problemi: { code: string }[] } }>()
          .dettagli.problemi.map((p) => p.code),
      ).toContain(code);
    };
    const asl = (aslCode: string | null) =>
      t.db
        .update(doctorProfile)
        .set({ aslCode })
        .where(eq(doctorProfile.userId, s.users.titolare.id));
    const region = (regionName: string) =>
      t.db.update(studio).set({ regionName }).where(eq(studio.id, s.studioId));
    try {
      await asl(null);
      await refused('222');
      await asl('999');
      await refused('223');
      await asl(SCENARIO_ASL);
      await region('Regione inventata');
      await refused('221');
    } finally {
      await asl(SCENARIO_ASL);
      await region(SCENARIO_REGION);
    }
    expect(inps.received.length).toBe(before + 1);
    const res = await send(d.id);
    expect(res.json(), res.body).toMatchObject({ esito: 'accepted' });
  });

  it('per i certificati basta la credenziale del Sistema TS, senza codice di sessione (D102)', async () => {
    await t.db
      .delete(serviceSession)
      .where(
        and(
          eq(serviceSession.userId, s.users.titolare.id),
          eq(serviceSession.service, 'sistema_ts'),
        ),
      );
    await sent();
  });

  it('senza credenziali del Sistema TS l’invio si ferma prima, e il certificato resta in bozza', async () => {
    await t.db
      .delete(serviceCredential)
      .where(
        and(
          eq(serviceCredential.userId, s.users.collega.id),
          eq(serviceCredential.service, 'sistema_ts'),
        ),
      );
    c.collega = await login(s, 'collega');
    // Il collega ha un suo archivio: un suo paziente, adulto, con la residenza completa.
    const pid = s.patients.collega[0]!;
    await withActor(t.db, s.users.collega.id, (tx) =>
      tx.update(patient).set({ birthDate: '1980-01-01' }).where(eq(patient.id, pid)),
    );
    const d = await req('POST', `/api/pazienti/${pid}/certificati`, 'collega', {
      ...good(),
      residenza: {
        via: 'Via di Prova',
        civico: '3',
        cap: '10100',
        comune: 'Torino',
        provincia: 'TO',
      },
    });
    expect(d.statusCode, d.body).toBe(201);
    const before = inps.received.length;
    const res = await send(d.json<CertView>().id, 'collega');
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({
      dettagli: { codice: 'CREDENZIALI_MANCANTI', servizio: 'sistema-ts' },
    });
    expect(inps.received.length).toBe(before);
  });

  it('il sostituto firma con le proprie credenziali del Sistema TS', async () => {
    const d = await create(good(), 'sostituto');
    expect((await send(d.id, 'sostituto')).json()).toMatchObject({ esito: 'accepted' });
    expect(inps.receivedAuth.at(-1)!.username).toBe(`sistema_ts-${s.users.sostituto.username}`);
  });

  it('INPS non raggiungibile: errore, poi si riprova; rifiutato: si corregge e si rimanda', async () => {
    const d = await create(good());
    outcome = 'unreachable';
    expect((await send(d.id)).json()).toMatchObject({ esito: 'unreachable' });
    outcome = 'accepted';
    expect((await send(d.id)).json()).toMatchObject({ esito: 'accepted' });
    const r = await create(good());
    outcome = 'rejected';
    expect((await send(r.id)).json()).toMatchObject({ esito: 'rejected' });
    outcome = 'accepted';
    expect((await send(r.id)).statusCode).toBe(409);
    expect(
      (await req('PUT', `/api/certificati/${r.id}`, 'titolare', { noteDiagnosi: 'Corretta' }))
        .statusCode,
    ).toBe(200);
    expect((await send(r.id)).json()).toMatchObject({ esito: 'accepted' });
  });

  it('copia per il lavoratore (allegato A del DM 18/4/2012): tutti i dati inviati, DataRicezione e IdCertificato', async () => {
    const cert = await sent({ ...good(), trauma: true, agevolazioni: 'T' });
    const text = await pdf(cert.id, 'copia');
    for (const part of [
      'Copia cartacea per il lavoratore',
      'Certificato di malattia telematico',
      `Numero di protocollo univoco del certificato (PUC) ${cert.protocollo}`,
      'Data visita',
      'Rettifica del certificato (Numero di protocollo univoco del certificato rettificato) —',
      'DATI DEL MEDICO',
      'Cognome e nome Dott.ssa Elena Marchi',
      `Codice Regione ${regionCode}`,
      `Codice ASL/AO ${SCENARIO_ASL}`,
      'Codice struttura ricovero —',
      'Opera nel ruolo di: [X] Medico SSN [ ] Libero professionista',
      'DATI PROGNOSI',
      '[ ] Il lavoratore dichiara di aver completato la propria attività lavorativa alla data di visita',
      'Trattasi di: [X] Inizio [ ] Continuazione [ ] Ricaduta',
      'Visita: [X] Ambulatoriale [ ] Domiciliare [ ] Pronto Soccorso',
      'DATI DIAGNOSI',
      'Cod. Nosologico 487.1',
      '[X] La malattia è dovuta ad evento traumatico',
      'Note di diagnosi Sindrome influenzale di prova',
      '[X] Patologia grave che richiede terapia salvavita',
      '[ ] Malattia per la quale è stata riconosciuta la causa di servizio',
      '[ ] Stato patologico sotteso o connesso alla situazione di invalidità riconosciuta',
      'RESIDENZA O DOMICILIO ABITUALE (dati dichiarati dal lavoratore)',
      'Via dei Prova',
      'n. SNC',
      'REPERIBILITÀ DURANTE LA MALATTIA (dati dichiarati dal lavoratore',
      'DataRicezione',
      `IdCertificato ${cert.protocollo}`,
      RELEASE_FOOTER,
    ])
      expect(text, part).toContain(norm(part));
    // Il luogo del fac-simile del 2010 non c'è più (D325).
    expect(text).not.toContain('Luogo');
  });

  it('attestato per il datore di lavoro (allegato B): visita, trauma e agevolazioni, senza i dati della diagnosi', async () => {
    const cert = await sent({ ...good(), trauma: true, agevolazioni: 'I' });
    const text = await pdf(cert.id, 'attestato');
    for (const part of [
      'Copia cartacea per il datore di lavoro',
      'Attestato di malattia telematico',
      `Numero di protocollo univoco del certificato (PUC) ${cert.protocollo}`,
      'Opera nel ruolo di: [X] Medico SSN',
      'Visita: [X] Ambulatoriale',
      '[X] La malattia è dovuta ad evento traumatico',
      '[ ] Patologia grave che richiede terapia salvavita',
      '[X] Stato patologico sotteso o connesso alla situazione di invalidità riconosciuta',
      RELEASE_FOOTER,
    ])
      expect(text, part).toContain(norm(part));
    for (const absent of [
      '487.1',
      'Sindrome influenzale',
      'DATI DIAGNOSI',
      'Cod. Nosologico',
      'Note di diagnosi',
      'DataRicezione',
    ])
      expect(text, absent).not.toContain(absent);
    // Aprire il PDF non è una consegna (audit D259): la consegna su carta la segna chi la fa.
    const rows = () =>
      t.db.select().from(certificateDelivery).where(eq(certificateDelivery.certificateId, cert.id));
    expect(await rows()).toEqual([]);
    const paper = await req('POST', `/api/certificati/${cert.id}/consegna-carta`, 'titolare', {
      documento: 'attestato',
    });
    expect(paper.statusCode, paper.body).toBe(200);
    expect((await rows()).map((r) => [r.channel, r.outcome])).toEqual([
      ['stampa_attestato', 'consegnato'],
    ]);
    for (const bad of [{}, { documento: 'ricetta' }])
      expect(
        (await req('POST', `/api/certificati/${cert.id}/consegna-carta`, 'titolare', bad))
          .statusCode,
        JSON.stringify(bad),
      ).toBe(400);
    // Una bozza non si consegna.
    const draft = await create(good());
    const early = await req('POST', `/api/certificati/${draft.id}/consegna-carta`, 'titolare', {
      documento: 'copia',
    });
    expect(early.statusCode).toBe(409);
  });

  it('la copia resta quella dell’invio anche se poi cambiano l’anagrafica o l’ASL del medico', async () => {
    const cert = await sent();
    const before = await pdf(cert.id, 'copia');
    expect(before).toContain(`Codice ASL/AO ${SCENARIO_ASL}`);
    const otherAsl = healthUnitsOfRegion(SCENARIO_REGION)!.find(
      (u) => u.code !== SCENARIO_ASL,
    )!.code;
    const asl = (aslCode: string) =>
      t.db
        .update(doctorProfile)
        .set({ aslCode })
        .where(eq(doctorProfile.userId, s.users.titolare.id));
    try {
      await withActor(t.db, s.users.titolare.id, (tx) =>
        tx.update(patient).set({ lastName: 'Cambiato' }).where(eq(patient.id, s.richPatient)),
      );
      await asl(otherAsl);
      expect(await pdf(cert.id, 'copia')).toBe(before);
    } finally {
      await asl(SCENARIO_ASL);
    }
  });

  it('continuazione: dal giorno dopo la fine della prognosi, con gli stessi dati', async () => {
    const cert = await sent();
    const cont = await create({ continuaDa: cert.id });
    expect(cont).toMatchObject({
      tipo: 'C',
      dataInizio: studioDate(new Date(Date.parse(`${cert.dataFine}T12:00:00Z`) + DAY)),
    });
    const [row] = await t.db
      .select()
      .from(sickLeaveCertificate)
      .where(eq(sickLeaveCertificate.id, cont.id));
    expect(row!.diagnosisCode).toBe('487.1');
  });

  it('rettifica: solo per anticipare la fine; certificato nuovo con protocollo nuovo; il vecchio non vale più', async () => {
    const cert = await sent({ ...good(), dataFine: plus(5) });
    expect(
      (
        await req('POST', `/api/certificati/${cert.id}/rettifica`, 'titolare', {
          dataFine: plus(7),
        })
      ).statusCode,
    ).toBe(409);
    const res = await req('POST', `/api/certificati/${cert.id}/rettifica`, 'titolare', {
      dataFine: plus(1),
    });
    expect(res.statusCode, res.body).toBe(200);
    const { protocollo, certificato } = res.json<{ protocollo: string; certificato: string }>();
    expect(protocollo).not.toBe(cert.protocollo);
    const old = (await req('GET', `/api/certificati/${cert.id}`)).json<CertView>();
    const fresh = (await req('GET', `/api/certificati/${certificato}`)).json<CertView>();
    expect(old.stato).toBe('rectified');
    expect(fresh).toMatchObject({ stato: 'sent', dataFine: plus(1), rettificaDi: cert.protocollo });
    expect(await pdf(certificato, 'copia')).toContain(
      `Rettifica del certificato (Numero di protocollo univoco del certificato rettificato) ${cert.protocollo}`,
    );
    expect((await req('GET', `/api/certificati/${cert.id}/copia`)).statusCode).toBe(409);
  });

  it('consegne: email al lavoratore con copia e attestato, SMS con il solo protocollo (PUC), al datore solo il protocollo', async () => {
    const cert = await sent();
    const email = await req('POST', `/api/certificati/${cert.id}/consegna`, 'titolare', {
      canale: 'email',
    });
    expect(email.json(), email.body).toMatchObject({
      esito: 'consegnato',
      recapito: 'lavoratore@esempio.invalid',
    });
    const mail = sender.emails.at(-1)!;
    expect(mail.attachments.map((a) => a.filename)).toEqual([
      `certificato-${cert.protocollo}.pdf`,
      `attestato-${cert.protocollo}.pdf`,
    ]);
    expect(mail.text).not.toMatch(/487|influenzale/i);
    await req('POST', `/api/certificati/${cert.id}/consegna`, 'titolare', { canale: 'sms' });
    const sms = sender.sms.at(-1)!.text;
    // Il disciplinare del DM 18/4/2012 non ha più l'SMS con i dati dell'attestato: solo il PUC.
    expect(sms).toBe(
      `Certificato di malattia telematico: numero di protocollo (PUC) ${cert.protocollo}. Con il codice fiscale e questo numero si vede l’attestato sul sito dell’INPS.`,
    );
    // Al datore di lavoro: solo se lo chiede il lavoratore, e solo il protocollo (D88).
    expect(
      (
        await req('POST', `/api/certificati/${cert.id}/consegna`, 'titolare', {
          canale: 'email_datore',
        })
      ).statusCode,
    ).toBe(400);
    const emp = await req('POST', `/api/certificati/${cert.id}/consegna`, 'titolare', {
      canale: 'email_datore',
      richiestaDelLavoratore: true,
    });
    expect(emp.json()).toMatchObject({ recapito: 'datore@esempio.invalid' });
    const toEmployer = sender.emails.at(-1)!;
    expect(toEmployer.attachments).toEqual([]);
    expect(toEmployer.text).toContain(cert.protocollo!);
    // Protocollo e nome del lavoratore come all'invio, come nell'attestato (D108); mai la diagnosi.
    expect(toEmployer.text).not.toMatch(/487|influenzale|diagnosi|Marchi/i);
    const [row] = await t.db
      .select()
      .from(sickLeaveCertificate)
      .where(eq(sickLeaveCertificate.id, cert.id));
    const worker = (row!.snapshot as { worker: { firstName: string; lastName: string } }).worker;
    expect(toEmployer.text).toContain(`${worker.firstName} ${worker.lastName}`);
    expect(toEmployer.subject).not.toContain(worker.lastName);
    const list = (await req('GET', `/api/certificati/${cert.id}/consegne`)).json<{
      consegne: { canale: string }[];
    }>();
    expect(list.consegne.map((d) => d.canale)).toEqual([
      'email_lavoratore',
      'sms_lavoratore',
      'email_datore',
    ]);
  });

  it('annullamento: entro il giorno dopo il rilascio; dopo no; una bozza si annulla solo qui', async () => {
    const cert = await sent();
    const draft = await create(good());
    const local = await req('POST', `/api/certificati/${draft.id}/annulla`, 'titolare', {
      motivo: 'Preparato per errore',
    });
    expect(local.json()).toMatchObject({ esito: 'accepted', protocollo: null });
    s.clock.advance(2 * DAY);
    for (const who of ['titolare'] as const) c[who] = await login(s, who);
    const late = await req('POST', `/api/certificati/${cert.id}/annulla`, 'titolare', {
      motivo: 'Troppo tardi',
    });
    expect(late.statusCode).toBe(409);
    expect(late.json<{ errore: string }>().errore).toMatch(/giorno successivo/);
    const fresh = await sent();
    const ok = await req('POST', `/api/certificati/${fresh.id}/annulla`, 'titolare', {
      motivo: 'Inviato per errore',
    });
    expect(ok.json(), ok.body).toMatchObject({
      esito: 'accepted',
      protocollo: expect.stringMatching(/^SIM/),
    });
    expect((await req('GET', `/api/certificati/${fresh.id}`)).json<CertView>().stato).toBe(
      'cancelled',
    );
  });

  it('nel database un certificato su carta ha sempre quando, chi e perché (D325)', async () => {
    const draft = await create(good());
    let message = '';
    try {
      await t.db
        .update(sickLeaveCertificate)
        .set({ status: 'paper' })
        .where(eq(sickLeaveCertificate.id, draft.id));
    } catch (err) {
      const e = err as { message: string; cause?: { message: string } };
      message = e.cause?.message ?? e.message;
    }
    expect(message).toMatch(/sick_leave_certificate_paper/);
  });

  it('invii all’INPS e consegne non si modificano e non si cancellano', async () => {
    for (const table of ['certificate_submission', 'certificate_delivery']) {
      for (const statement of [`update ${table} set outcome = 'x'`, `delete from ${table}`]) {
        let message = '';
        try {
          await t.db.execute(sql.raw(statement));
        } catch (err) {
          const e = err as { message: string; cause?: { message: string } };
          message = e.cause?.message ?? e.message;
        }
        expect(message, statement).toMatch(/non si modificano/);
      }
    }
  });

  it('rettifica dopo la fine della prognosi: non ammessa', async () => {
    const cert = await sent({ ...good(), dataFine: plus(1) });
    s.clock.advance(3 * DAY);
    c.titolare = await login(s, 'titolare');
    const res = await req('POST', `/api/certificati/${cert.id}/rettifica`, 'titolare', {
      dataFine: studioDayFrom(s.clock.now(), -2),
    });
    expect(res.statusCode).toBe(409);
    expect(res.json<{ errore: string }>().errore).toMatch(/entro la fine della prognosi/);
  });

  // Su carta quando la trasmissione non è possibile (D325): guida dell'INPS, passo 3, e FAQ.
  const view = async (id: string) => (await req('GET', `/api/certificati/${id}`)).json<CertView>();
  const onPaper = (id: string, body: object) =>
    req('POST', `/api/certificati/${id}/cartaceo`, 'titolare', body);
  const failed = async (how: SimulatedSickLeaveOutcome, body: object = good()) => {
    const d = await create(body);
    outcome = how;
    try {
      await send(d.id);
    } finally {
      outcome = 'accepted';
    }
    return view(d.id);
  };
  const MOTIVO = 'Servizio del Sistema TS non raggiungibile dallo studio';
  const errorOf = (res: { json: <T>() => T }) => res.json<{ errore: string }>().errore;
  const ddmm = (iso: string) => iso.split('-').reverse().join('/');

  it('su carta solo se la trasmissione non è possibile: prima l’invio; dopo un rifiuto si corregge', async () => {
    const draft = await create(good());
    const early = await onPaper(draft.id, { motivo: MOTIVO });
    expect(early.statusCode).toBe(409);
    expect(errorOf(early)).toMatch(/Prima si prova l’invio all’INPS/);
    const rejected = await failed('rejected');
    expect(rejected).toMatchObject({ stato: 'error', suCarta: false });
    const refused = await onPaper(rejected.id, { motivo: MOTIVO });
    expect(refused.statusCode).toBe(409);
    expect(errorOf(refused)).toMatch(/rifiutato/);
    const down = await failed('unreachable');
    expect(down).toMatchObject({ suCarta: true, suCartaDopoRispostaMancata: false });
    for (const bad of [{}, { motivo: 'no' }, { motivo: MOTIVO, altro: 1 }])
      expect((await onPaper(down.id, bad)).statusCode, JSON.stringify(bad)).toBe(400);
    // Gli stessi controlli dell'invio: senza il codice dell'ASL del medico non si rilascia.
    const asl = (aslCode: string | null) =>
      t.db
        .update(doctorProfile)
        .set({ aslCode })
        .where(eq(doctorProfile.userId, s.users.titolare.id));
    try {
      await asl(null);
      const missing = await onPaper(down.id, { motivo: MOTIVO });
      expect(missing.statusCode).toBe(422);
      expect(
        missing
          .json<{ dettagli: { problemi: { code: string }[] } }>()
          .dettagli.problemi.map((p) => p.code),
      ).toContain('222');
    } finally {
      await asl(SCENARIO_ASL);
    }
    const before = inps.received.length;
    const res = await onPaper(down.id, { motivo: MOTIVO });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<CertView>()).toMatchObject({
      stato: 'paper',
      protocollo: null,
      cartaceo: { motivo: MOTIVO, il: expect.any(String) },
      suCarta: false,
      continuabile: true,
      rettificabile: false,
      rettificabileSuCarta: true,
    });
    // Su carta non si trasmette più e non si rettifica all'INPS: si corregge solo su carta.
    const again = await send(down.id);
    expect(again.statusCode).toBe(409);
    expect(errorOf(again)).toBe(PAPER_ONLY_ON_PAPER);
    const telematic = await req('POST', `/api/certificati/${down.id}/rettifica`, 'titolare', {
      dataFine: today(),
    });
    expect(telematic.statusCode).toBe(409);
    expect(errorOf(telematic)).toBe(PAPER_ONLY_ON_PAPER);
    const edit = await req('PUT', `/api/certificati/${down.id}`, 'titolare', { noteDiagnosi: 'X' });
    expect(edit.statusCode).toBe(409);
    expect(inps.received.length).toBe(before);
    const [logged] = await t.db
      .select()
      .from(accessLog)
      .where(
        and(eq(accessLog.patientId, s.richPatient), eq(accessLog.action, 'certificato_cartaceo')),
      );
    expect(logged!.outcome).toBe('consentito');
  });

  it('invio senza risposta: su carta solo se l’INPS dice che non è arrivato, e la risposta resta fra gli invii', async () => {
    const lost = await failed('timeout');
    expect(lost).toMatchObject({
      stato: 'error',
      suCarta: true,
      suCartaDopoRispostaMancata: true,
    });
    const unsure = await onPaper(lost.id, { motivo: MOTIVO });
    expect(unsure.statusCode).toBe(409);
    expect(errorOf(unsure)).toMatch(/potrebbe essere arrivato all’INPS/);
    const res = await onPaper(lost.id, { motivo: MOTIVO, nonArrivato: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<CertView>().stato).toBe('paper');
    const rows = await t.db
      .select()
      .from(certificateSubmission)
      .where(eq(certificateSubmission.certificateId, lost.id));
    expect(rows.map((r) => [r.operation, r.outcome])).toEqual([
      ['invio', 'timeout'],
      ['esito', 'unreachable'],
    ]);
    expect(rows[1]).toMatchObject({
      environment: 'manuale',
      request: { esito: 'non_arrivato' },
      userId: s.users.titolare.id,
    });
    // «Non arrivato» vale solo dopo un invio senza risposta.
    const down = await failed('unreachable');
    expect(
      (await onPaper(down.id, { motivo: MOTIVO, nonArrivato: true })).statusCode,
      'non arrivato con il servizio irraggiungibile',
    ).toBe(200);
    const extra = await t.db
      .select()
      .from(certificateSubmission)
      .where(eq(certificateSubmission.certificateId, down.id));
    expect(extra.map((r) => r.operation)).toEqual(['invio']);
  });

  it('certificato per l’INPS e attestato su carta: intestazione, firma e timbro; la diagnosi solo per l’INPS', async () => {
    await t.db
      .update(doctorProfile)
      .set({
        headerText: 'Dott.ssa Elena Marchi\nMedicina generale\nVia di Prova 1, Torino',
        stampText: 'Dott.ssa Elena Marchi\nTimbro di prova 0001',
        printPlace: 'Torino',
      })
      .where(eq(doctorProfile.userId, s.users.titolare.id));
    const down = await failed('unreachable', { ...good(), trauma: true, agevolazioni: 'T' });
    expect((await onPaper(down.id, { motivo: MOTIVO })).statusCode).toBe(200);
    const res = await req('GET', `/api/certificati/${down.id}/copia`);
    expect(res.headers['content-disposition']).toContain(
      `certificato-cartaceo-${down.dataRilascio}.pdf`,
    );
    const copy = await pdf(down.id, 'copia');
    const signed = `Luogo e data Torino, ${ddmm(today())}`;
    for (const part of [
      'Originale per l’INPS',
      'Dott.ssa Elena Marchi Medicina generale Via di Prova 1, Torino',
      'Certificato di malattia',
      PAPER_SUBTITLE,
      `Data della visita ${ddmm(down.dataRilascio)}`,
      'DATI DEL MEDICO',
      `Codice Regione ${regionCode}`,
      `Codice ASL/AO ${SCENARIO_ASL}`,
      'Trattasi di: [X] Inizio',
      'Visita: [X] Ambulatoriale',
      'DATI DIAGNOSI',
      'Cod. Nosologico (ICD-9-CM) 487.1',
      'Diagnosi Sindrome influenzale di prova',
      '[X] La malattia è dovuta ad evento traumatico',
      '[X] Patologia grave che richiede terapia salvavita',
      PAPER_BENEFIT_ATTESTATION,
      'Via dei Prova',
      'n. —',
      `Rilasciato su carta perché ${MOTIVO}`,
      'CHE COSA FA IL LAVORATORE',
      ...PAPER_CERTIFICATE_STEPS,
      PAPER_CERTIFICATE_PUBLIC_SECTOR,
      `Fonte: ${PAPER_CERTIFICATE_SOURCE}`,
      signed,
      'Firma e timbro del medico',
      'Timbro di prova 0001',
      PAPER_FOOTER,
    ])
      expect(copy, part).toContain(norm(part));
    for (const absent of ['PUC', 'protocollo', 'DataRicezione', 'telematico', 'SNC'])
      expect(copy, absent).not.toContain(absent);
    const attestation = await pdf(down.id, 'attestato');
    for (const part of [
      'Per il datore di lavoro',
      'Attestato di malattia',
      PAPER_SUBTITLE,
      '[X] Patologia grave che richiede terapia salvavita',
      PAPER_BENEFIT_ATTESTATION,
      signed,
      'Firma e timbro del medico',
      PAPER_FOOTER,
    ])
      expect(attestation, part).toContain(norm(part));
    for (const absent of [
      '487.1',
      'Sindrome influenzale',
      'DATI DIAGNOSI',
      'Rilasciato su carta perché',
      MOTIVO,
      'PUC',
    ])
      expect(attestation, absent).not.toContain(absent);
    // Si consegna su carta, firmato e timbrato: non per email né per SMS.
    const hand = await req('POST', `/api/certificati/${down.id}/consegna-carta`, 'titolare', {
      documento: 'copia',
    });
    expect(hand.statusCode, hand.body).toBe(200);
    const mail = await req('POST', `/api/certificati/${down.id}/consegna`, 'titolare', {
      canale: 'email',
    });
    expect(mail.statusCode).toBe(409);
    expect(errorOf(mail)).toMatch(/si consegna su carta/);
    const rows = await t.db
      .select()
      .from(certificateDelivery)
      .where(eq(certificateDelivery.certificateId, down.id));
    expect(rows.map((r) => r.channel)).toEqual(['stampa_copia']);
    // L'intestazione è quella del rilascio, anche se poi il medico la cambia.
    await t.db
      .update(doctorProfile)
      .set({ headerText: 'Intestazione nuova', stampText: null, printPlace: null })
      .where(eq(doctorProfile.userId, s.users.titolare.id));
    const later = await pdf(down.id, 'copia');
    expect(later).toContain('Medicina generale');
    expect(later).not.toContain('Intestazione nuova');
  });

  it('rettifica su carta, annullamento nel programma con il termine del telematico, continuazione', async () => {
    const down = await failed('unreachable', { ...good(), dataFine: plus(4) });
    expect((await onPaper(down.id, { motivo: MOTIVO })).statusCode).toBe(200);
    const rectify = (id: string, dataFine: string) =>
      req('POST', `/api/certificati/${id}/rettifica-cartacea`, 'titolare', { dataFine });
    expect((await rectify(down.id, plus(6))).statusCode).toBe(409);
    const before = inps.received.length;
    const res = await rectify(down.id, plus(2));
    expect(res.statusCode, res.body).toBe(200);
    const { certificato } = res.json<{ certificato: string }>();
    expect((await view(down.id)).stato).toBe('rectified');
    expect(await view(certificato)).toMatchObject({
      stato: 'paper',
      dataFine: plus(2),
      rettificaDi: null,
      rettificaDelCartaceoDel: down.dataRilascio,
      cartaceo: { motivo: PAPER_RECTIFICATION_REASON },
    });
    expect(await pdf(certificato, 'copia')).toContain(
      norm(`Rettifica del certificato su carta rilasciato il ${ddmm(down.dataRilascio)}`),
    );
    expect((await req('GET', `/api/certificati/${down.id}/copia`)).statusCode).toBe(409);
    expect((await rectify(down.id, plus(1))).statusCode).toBe(409);
    // Si continua anche un certificato su carta: la continuazione si trasmette.
    const cont = await create({ continuaDa: certificato });
    expect(cont).toMatchObject({ tipo: 'C', dataInizio: plus(3) });
    // Annullamento solo nel programma: all'INPS non è mai arrivato.
    const cancelled = await req('POST', `/api/certificati/${certificato}/annulla`, 'titolare', {
      motivo: 'Rilasciato per errore',
    });
    expect(cancelled.json(), cancelled.body).toMatchObject({ esito: 'accepted', protocollo: null });
    expect((await view(certificato)).stato).toBe('cancelled');
    expect(inps.received.length).toBe(before);
    for (const action of ['certificato_rettifica_cartacea', 'certificato_annullamento']) {
      const logged = await t.db
        .select()
        .from(accessLog)
        .where(and(eq(accessLog.patientId, s.richPatient), eq(accessLog.action, action)));
      expect(logged.length, action).toBeGreaterThan(0);
    }
    // Dopo il giorno successivo al rilascio non si annulla più, come il telematico.
    const late = await failed('unreachable');
    expect((await onPaper(late.id, { motivo: MOTIVO })).statusCode).toBe(200);
    s.clock.advance(2 * DAY);
    c.titolare = await login(s, 'titolare');
    const tooLate = await req('POST', `/api/certificati/${late.id}/annulla`, 'titolare', {
      motivo: 'Troppo tardi',
    });
    expect(tooLate.statusCode).toBe(409);
    expect(errorOf(tooLate)).toMatch(/giorno successivo/);
    expect((await view(late.id)).annullabile).toBe(false);
  });
});
