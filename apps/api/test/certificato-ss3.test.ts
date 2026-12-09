import {
  buildFiscalCode,
  italianDate,
  romeDay,
  ss3Deadline,
  type Ss3CertificateInput,
} from '@mmg/domain';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, disabilityCertificate, doctorProfile, patient } from '../src/db/schema';
import { middayOf } from './helpers/dates';
import { pdfText } from './helpers/pdf-text';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Certificato medico mod. SS3 per l'INPS nel servizio (D428): bozza proposta dalla cartella, numero
 * di iscrizione all'ordine dall'ultimo certificato del medico, controlli, invio registrato con il
 * numero dell'INPS e il termine di 90 giorni della domanda, scarto, scheda in PDF, permessi,
 * registro degli accessi e Oggi. Pazienti e studio inventati, nati in un comune immaginario.
 */
describe('certificato medico mod. SS3 per l’INPS (D428)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let titolare: string;
  let segreteria: string;
  let sostituto: string;
  let today = '';
  let draftId = '';
  let sentId = '';
  let proposed: Ss3CertificateInput;

  const req = (cookie: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const base = (id: string) => `/api/certificati-ss3/${id}`;
  const create = async (patientId: string) => {
    const res = await req(titolare, 'POST', `/api/pazienti/${patientId}/certificati-ss3`);
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  };
  const at = (ms: number) => new Date(s.clock.now().getTime() + ms).toISOString();
  const messages = (issues: { message: string }[]) => issues.map((i) => i.message);

  /** Il certificato che completa il medico, dai dati proposti: il corpo della richiesta. */
  const complete = (c: Ss3CertificateInput, over: object = {}) => ({
    certificato: {
      ...c,
      patient: {
        ...c.patient,
        document: {
          kind: 'Carta d’identità',
          number: 'CA00000XX',
          issuedBy: 'Comune di prova',
          issuedOn: '2022-03-01',
        },
      },
      workHistory: 'Impiegata dal 1995.',
      medicalHistory: 'Anamnesi di prova, con un ricovero.',
      examination: 'Obiettività di prova.',
      therapy: 'Terapia di prova.',
      diagnosis: 'Diagnosi di prova.',
      doctor: { orderNumber: ' 12345 ', place: c.doctor.place, date: c.doctor.date },
      ...over,
    },
  });

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: middayOf(new Date()) });
    today = romeDay(s.clock.now());
    const birthDate = '1968-05-12';
    const [p] = await t.db
      .select({ lastName: patient.lastName, firstName: patient.firstName, sex: patient.sex })
      .from(patient)
      .where(eq(patient.id, s.richPatient));
    await t.db
      .update(patient)
      .set({
        birthDate,
        fiscalCode: buildFiscalCode({
          surname: p!.lastName,
          name: p!.firstName,
          birthDate,
          sex: p!.sex,
          placeCode: 'X001',
        }),
        birthPlaceName: 'Comune Uno (XX)',
      })
      .where(eq(patient.id, s.richPatient));
    await t.db
      .update(doctorProfile)
      .set({ printPlace: 'Comune di prova' })
      .where(eq(doctorProfile.userId, s.users.titolare.id));
    // Il numero di iscrizione all'ordine scritto dal medico in un certificato introduttivo.
    await t.db
      .update(disabilityCertificate)
      .set({ content: { doctor: { orderNumber: '54321' } } })
      .where(eq(disabilityCertificate.id, s.draftDisabilityCertificate));
    titolare = await login(s, 'titolare');
    segreteria = await login(s, 'segreteria');
    sostituto = await login(s, 'sostituto');
  }, 60_000);
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('la bozza proposta dalla cartella: paziente, medico con il numero dell’ultimo certificato, luogo e data', async () => {
    const v = await create(s.richPatient);
    expect(v).toMatchObject({ stato: 'draft', modificabile: true, invio: null });
    expect(v.certificato.patient).toMatchObject({
      birthDate: '1968-05-12',
      birthPlace: 'Comune Uno (XX)',
      document: { kind: null, number: null, issuedBy: null, issuedOn: null },
    });
    expect(['M', 'F']).toContain(v.certificato.patient.sex);
    expect(v.certificato.patient.fiscalCode).toMatch(/^[A-Z]{6}\d{2}[A-Z]\d{2}X001[A-Z]$/);
    expect(v.certificato.doctor).toEqual({
      lastName: 'Marchi',
      firstName: 'Elena',
      orderNumber: '54321',
      place: 'Comune di prova',
      date: today,
    });
    const list = (
      await req(titolare, 'GET', `/api/pazienti/${s.richPatient}/certificati-ss3`)
    ).json();
    // Il più nuovo per primo; dopo, la bozza vuota dello scenario.
    expect(list.certificati.map((c: { id: string }) => c.id)).toEqual([
      v.id,
      s.draftSs3Certificate,
    ]);
    draftId = v.id;
    proposed = v.certificato;
  });

  it('i controlli dicono che cosa manca; salvato e completo, nessun problema', async () => {
    let check = (await req(titolare, 'POST', `${base(draftId)}/controlla`)).json();
    expect(messages(check.problemi)).toEqual([
      'Documento di riconoscimento: manca il tipo',
      'Documento di riconoscimento: manca il numero',
      'Documento di riconoscimento: manca chi l’ha rilasciato',
      'Manca la data di rilascio del documento',
      'Manca il campo «Anamnesi lavorativa pregressa e occupazione attuale»',
      'Manca il campo «Anamnesi remota e prossima (in particolare evidenza ricoveri ospedalieri)»',
      'Manca il campo «Obiettività»',
      'Manca il campo «Terapia»',
      'Manca il campo «Diagnosi»',
    ]);
    const put = await req(titolare, 'PUT', base(draftId), complete(proposed));
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json().certificato.doctor.orderNumber).toBe('12345');
    check = (await req(titolare, 'POST', `${base(draftId)}/controlla`)).json();
    expect(check).toEqual({ problemi: [], avvisi: [] });
    // Un campo in più nel corpo si rifiuta.
    const extra = await req(titolare, 'PUT', base(draftId), complete(proposed, { telefono: '1' }));
    expect(extra.statusCode).toBe(400);
    // Il certificato dopo ripropone il numero del mod. SS3, non più quello del certificato introduttivo.
    const next = await create(s.patients.titolare[1]!);
    expect(next.certificato.doctor.orderNumber).toBe('12345');
    await req(titolare, 'POST', `${base(next.id)}/scarta`, { motivo: 'Solo per la prova' });
  });

  it('l’invio registrato: il numero dell’INPS, la domanda entro 90 giorni, poi non si modifica', async () => {
    const v = await create(s.richPatient);
    const sending = (numero: string, inviatoIl: string) =>
      req(titolare, 'POST', `${base(v.id)}/invio`, { numero, inviatoIl });
    const incomplete = await sending('20260000080', at(0));
    expect(incomplete.statusCode).toBe(409);
    expect(incomplete.json().errore).toBe(
      'Il certificato ha dati da correggere: «Salva e controlla» dice quali',
    );
    expect(incomplete.json().dettagli.problemi.length).toBeGreaterThan(0);
    await req(titolare, 'PUT', base(v.id), complete(v.certificato));
    expect((await sending('20260000080', at(5 * 60_000))).json().errore).toBe(
      'L’invio non può essere dopo adesso',
    );
    expect((await sending('20260000080', at(-2 * 86_400_000))).json().errore).toBe(
      'L’invio non può essere prima della data del certificato',
    );
    const sent = await sending(' 20260000080 ', at(0));
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.json()).toMatchObject({
      stato: 'sent',
      invio: { numero: '20260000080', domandaEntro: ss3Deadline(today) },
      modificabile: false,
      scartabile: false,
    });
    sentId = v.id;
    const edit = await req(titolare, 'PUT', base(v.id), complete(v.certificato));
    expect(edit.statusCode).toBe(409);
    expect(edit.json().errore).toBe(
      'Certificato già inviato all’INPS: nel servizio non si modifica più, e qui nemmeno',
    );
    expect(
      (await req(titolare, 'POST', `${base(v.id)}/scarta`, { motivo: 'Per prova' })).statusCode,
    ).toBe(409);
    // La scheda del certificato inviato: il numero dell'INPS, il termine e i dati del servizio.
    const pdf = await req(titolare, 'GET', `${base(v.id)}/scheda`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toBe(
      `inline; filename="certificato-ss3-${today}.pdf"`,
    );
    const text = (await pdfText(pdf.rawPayload)).replace(/\s+/g, ' ');
    for (const part of [
      '20260000080',
      'Documento di riconoscimento',
      'Anamnesi lavorativa pregressa e occupazione attuale',
      'Diagnosi di prova',
      '12345',
      // Il giorno entro cui il paziente presenta la domanda all'INPS.
      italianDate(ss3Deadline(today)),
    ])
      expect(text, part).toContain(part);
    expect(text).not.toContain('Da completare prima dell’invio');
  });

  it('solo il medico: la segreteria no; il sostituto legge, non cambia il certificato di un altro', async () => {
    const list = `/api/pazienti/${s.richPatient}/certificati-ss3`;
    expect((await req(segreteria, 'GET', list)).statusCode).toBe(403);
    expect((await req(segreteria, 'POST', list)).statusCode).toBe(403);
    expect((await req(segreteria, 'GET', base(draftId))).statusCode).toBe(403);
    expect((await req(sostituto, 'GET', base(draftId))).statusCode).toBe(200);
    const edit = await req(sostituto, 'PUT', base(draftId), complete(proposed));
    expect(edit.statusCode).toBe(403);
    expect(edit.json().errore).toBe('Il certificato è del medico che l’ha scritto');
    const denied = await t.db
      .select({ outcome: accessLog.outcome })
      .from(accessLog)
      .where(
        and(
          eq(accessLog.userId, s.users.sostituto.id),
          eq(accessLog.action, 'modifica_certificato_ss3'),
        ),
      );
    expect(denied.map((d) => d.outcome)).toEqual(['negato']);
  });

  it('in Oggi le bozze del medico, senza la diagnosi; alla segreteria niente', async () => {
    const oggi = (await req(titolare, 'GET', '/api/oggi')).json().code.certificatiSs3;
    const ids = oggi.bozze.map((b: { id: string }) => b.id);
    expect(ids).toContain(draftId);
    expect(ids).not.toContain(sentId);
    expect(oggi.bozze.find((b: { id: string }) => b.id === draftId)).toMatchObject({
      pazienteId: s.richPatient,
    });
    expect(JSON.stringify(oggi)).not.toMatch(/Diagnosi di prova|Terapia di prova/);
    // Le bozze di un altro medico dello studio no.
    const altro = (await req(sostituto, 'GET', '/api/oggi')).json().code.certificatiSs3;
    expect(altro.bozze.map((b: { id: string }) => b.id)).not.toContain(draftId);
    expect((await req(segreteria, 'GET', '/api/oggi')).json().code.certificatiSs3).toBeNull();
  });

  it('lo scarto con il motivo; il registro degli accessi e niente cancellazioni', async () => {
    const short = await req(titolare, 'POST', `${base(draftId)}/scarta`, { motivo: 'no' });
    expect(short.statusCode).toBe(400);
    const discarded = await req(titolare, 'POST', `${base(draftId)}/scarta`, {
      motivo: 'Scritto per errore',
    });
    expect(discarded.json()).toMatchObject({
      stato: 'discarded',
      scarto: { motivo: 'Scritto per errore' },
      modificabile: false,
    });
    expect((await req(titolare, 'GET', `${base(draftId)}/scheda`)).statusCode).toBe(409);
    const seen = (
      await t.db
        .select({ action: accessLog.action })
        .from(accessLog)
        .where(eq(accessLog.patientId, s.richPatient))
    ).map((a) => a.action);
    for (const a of [
      'lettura_certificati_ss3',
      'bozza_certificato_ss3',
      'modifica_certificato_ss3',
      'controllo_certificato_ss3',
      'scheda_certificato_ss3',
      'invio_certificato_ss3',
      'scarto_certificato_ss3',
    ])
      expect(seen, a).toContain(a);
    await expect(t.db.execute(sql`delete from ss3_certificate`)).rejects.toThrow();
    await expect(t.db.execute(sql`truncate ss3_certificate`)).rejects.toThrow();
  });

  it('il database vuole il numero e il giorno dell’invio, e il motivo dello scarto', async () => {
    /** Il vincolo che ha fermato la scrittura: con `pg` sta nella causa dell'errore di Drizzle. */
    const violated = async (write: PromiseLike<unknown>) => {
      try {
        await write;
        return null;
      } catch (e) {
        const err = e as { constraint?: string; cause?: { constraint?: string } };
        return err.cause?.constraint ?? err.constraint ?? null;
      }
    };
    const id = s.draftSs3Certificate;
    expect(
      await violated(
        t.db.execute(sql`update ss3_certificate set status = 'sent' where id = ${id}`),
      ),
    ).toBe('ss3_certificate_sent_check');
    expect(
      await violated(
        t.db.execute(sql`update ss3_certificate set status = 'discarded' where id = ${id}`),
      ),
    ).toBe('ss3_certificate_discard_check');
  });
});
