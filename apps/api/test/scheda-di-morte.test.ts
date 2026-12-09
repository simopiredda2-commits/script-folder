import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ageAt, romeDay, type DeathCertificateInput } from '@mmg/domain';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEATH_CERTIFICATES_DISABLED } from '../src/death-certificate/service';
import { accessLog, deathCertificate, doctorProfile, patient, studio } from '../src/db/schema';
import { middayOf } from './helpers/dates';
import { pdfText } from './helpers/pdf-text';
import {
  createScenario,
  login,
  SCENARIO_ASL,
  SCENARIO_REGION,
  type Scenario,
} from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Scheda di morte dell'ISTAT nel servizio (D430): una per persona, proposta dalla cartella, con i
 * controlli delle istruzioni dei modelli D4 e D4bis 2026, il termine delle 24 ore
 * dall'accertamento (DPR 285/1990, art. 1), la consegna registrata, le comunicazioni all'ASL dopo
 * la consegna, lo scarto, i dati della parte A in PDF, i permessi, il registro degli accessi e
 * Oggi. Pazienti e studio inventati; cause di morte di prova.
 */
describe('scheda di morte dell’ISTAT (D430)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let titolare: string;
  let segreteria: string;
  let sostituto: string;
  let today = '';
  let yesterday = '';
  let adultId = '';
  let infantPatient = '';
  let infantId = '';
  let proposed: DeathCertificateInput;

  const HOUR = 3_600_000;
  const req = (cookie: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const base = (id: string) => `/api/schede-morte/${id}`;
  const create = async (patientId: string) => {
    const res = await req(titolare, 'POST', `/api/pazienti/${patientId}/schede-morte`);
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  };
  const at = (ms: number) => new Date(s.clock.now().getTime() + ms).toISOString();
  const daysBefore = (day: string, n: number) =>
    new Date(Date.parse(`${day}T12:00:00Z`) - n * 24 * HOUR).toISOString().slice(0, 10);
  const messages = (issues: { message: string }[]) => issues.map((i) => i.message);
  const blankRow = { text: null, duration: null, unit: null };

  /** La scheda che completa il medico, dai dati proposti: il corpo della richiesta. */
  const complete = (c: DeathCertificateInput, over: object = {}) => ({
    scheda: {
      deathDate: c.deathDate,
      ascertainedAt: at(-2 * HOUR),
      infantAge: c.infantAge,
      place: {
        code: '1',
        // L'«altro luogo» senza la casella 9 non si tiene.
        other: 'Da non tenere',
        municipality: 'Comune di prova',
        province: 'xx',
        aslCode: c.place.aslCode,
      },
      diagnosticCheck: false,
      pregnancy: null,
      infant: c.infant,
      sequence: [
        { text: 'Causa iniziale di prova', duration: 3, unit: 'anni' },
        { text: 'Causa intermedia di prova', duration: 2, unit: 'mesi' },
        { text: 'Causa terminale di prova', duration: 5, unit: 'giorni' },
        blankRow,
      ],
      // Una riga vuota in mezzo alla parte II: le righe si compattano.
      contributing: [
        blankRow,
        { text: 'Altra condizione di prova', duration: 10, unit: 'anni' },
        blankRow,
      ],
      // Senza traumatismo i quesiti da 5 a 9 non si tengono.
      injury: { ...c.injury, present: false, event: 'Da non tenere' },
      doctor: { role: c.doctor.role, phone: c.doctor.phone, date: c.doctor.date },
      ...over,
    },
  });

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: middayOf(new Date()) });
    today = romeDay(s.clock.now());
    yesterday = daysBefore(today, 1);
    // La persona deceduta ieri, segnata così nell'anagrafica.
    await t.db
      .update(patient)
      .set({ birthDate: '1940-03-15', status: 'deceased', deceasedOn: yesterday })
      .where(eq(patient.id, s.richPatient));
    // Un neonato di dieci giorni, non ancora segnato come deceduto.
    infantPatient = s.patients.titolare.find((id) => id !== s.richPatient)!;
    await t.db
      .update(patient)
      .set({ birthDate: daysBefore(yesterday, 10) })
      .where(eq(patient.id, infantPatient));
    titolare = await login(s, 'titolare');
    segreteria = await login(s, 'segreteria');
    sostituto = await login(s, 'sostituto');
  }, 60_000);
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('una scheda per persona: la bozza sbagliata si scarta con il motivo, poi la bozza proposta dalla cartella', async () => {
    const again = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/schede-morte`);
    expect(again.statusCode).toBe(409);
    expect(again.json().errore).toBe(
      'C’è già una scheda di morte per questo paziente: si usa quella',
    );
    const draft = s.draftDeathCertificate;
    expect(
      (await req(titolare, 'POST', `${base(draft)}/scarta`, { motivo: 'no' })).statusCode,
    ).toBe(400);
    const discarded = await req(titolare, 'POST', `${base(draft)}/scarta`, {
      motivo: 'Bozza vuota di prova',
    });
    expect(discarded.json()).toMatchObject({
      stato: 'discarded',
      scarto: { motivo: 'Bozza vuota di prova' },
      modificabile: false,
      consegnabile: false,
      scartabile: false,
    });

    const v = await create(s.richPatient);
    const [p] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    expect(v).toMatchObject({
      stato: 'draft',
      modello: 'D4',
      anniCompiuti: ageAt('1940-03-15', yesterday),
      anagrafica: { deceduto: true, decedutoIl: yesterday },
      termine: { entro: null, stato: 'unknown' },
      consegna: null,
      comunicazioniAsl: [],
      modificabile: true,
      consegnabile: true,
      comunicabile: false,
    });
    expect(v.scheda.deceased).toEqual({
      lastName: p!.lastName,
      firstName: p!.firstName,
      sex: p!.sex,
      birthDate: '1940-03-15',
    });
    expect(v.scheda.deathDate).toBe(yesterday);
    // Il codice dell'ASL del medico; luogo, cause e il resto li scrive il medico.
    expect(v.scheda.place).toEqual({
      code: null,
      other: null,
      municipality: null,
      province: null,
      aslCode: SCENARIO_ASL,
    });
    expect(v.scheda.doctor).toEqual({
      lastName: 'Marchi',
      firstName: 'Elena',
      role: '1',
      phone: '000 0000001',
      date: today,
    });
    const list = (await req(titolare, 'GET', `/api/pazienti/${s.richPatient}/schede-morte`)).json();
    expect(list.schede.map((c: { id: string }) => c.id)).toEqual([v.id, draft]);
    adultId = v.id;
    proposed = v.scheda;
  });

  it('i controlli dicono che cosa manca; salvata e completa, nessun problema', async () => {
    const check = (await req(titolare, 'POST', `${base(adultId)}/controlla`)).json();
    expect(messages(check.problemi)).toEqual([
      'Manca quando è stato accertato il decesso',
      'Quesito 1: manca il luogo del decesso',
      'Manca il comune del decesso',
      'Manca la provincia del decesso',
      'Quesito 2: dire se è stato richiesto il riscontro diagnostico',
      'Quesito 4, parte I: manca la causa iniziale (riga 1)',
      'Dire se nella parte I c’è un traumatismo o un avvelenamento (quesiti da 5 a 9)',
    ]);
    expect(check.avvisi).toEqual([]);

    const body = complete(proposed);
    const saved = await req(titolare, 'PUT', base(adultId), body);
    expect(saved.statusCode, saved.body).toBe(200);
    const v = saved.json();
    expect(v.scheda.place).toEqual({
      code: '1',
      other: null,
      municipality: 'Comune di prova',
      province: 'XX',
      aslCode: SCENARIO_ASL,
    });
    expect(v.scheda.contributing).toEqual([
      { text: 'Altra condizione di prova', duration: 10, unit: 'anni' },
      blankRow,
      blankRow,
    ]);
    expect(v.scheda.injury).toMatchObject({ present: false, event: null });
    // Il nome del medico resta quello del profilo.
    expect(v.scheda.doctor).toMatchObject({ lastName: 'Marchi', firstName: 'Elena' });
    expect(v.termine).toEqual({
      entro: new Date(Date.parse(body.scheda.ascertainedAt) + 24 * HOUR).toISOString(),
      stato: 'in_time',
    });
    const ok = (await req(titolare, 'POST', `${base(adultId)}/controlla`)).json();
    expect(ok).toEqual({ problemi: [], avvisi: [] });
  });

  it('la persona viene dalla cartella e il corpo è quello del modello; le durate in ordine sono un avviso', async () => {
    const body = complete(proposed);
    const withPerson = {
      scheda: { ...body.scheda, deceased: { lastName: 'Altro', firstName: 'Nome' } },
    };
    expect((await req(titolare, 'PUT', base(adultId), withPerson)).statusCode).toBe(400);
    expect(
      (await req(titolare, 'PUT', base(adultId), { scheda: { ...body.scheda, extra: 1 } }))
        .statusCode,
    ).toBe(400);
    const fiveRows = { scheda: { ...body.scheda, sequence: [...body.scheda.sequence, blankRow] } };
    expect((await req(titolare, 'PUT', base(adultId), fiveRows)).statusCode).toBe(400);

    const longer = complete(proposed, {
      sequence: [
        { text: 'Causa iniziale di prova', duration: 3, unit: 'anni' },
        { text: 'Causa intermedia di prova', duration: 5, unit: 'anni' },
        blankRow,
        blankRow,
      ],
    });
    expect((await req(titolare, 'PUT', base(adultId), longer)).statusCode).toBe(200);
    const check = (await req(titolare, 'POST', `${base(adultId)}/controlla`)).json();
    expect(check.problemi).toEqual([]);
    expect(messages(check.avvisi)).toEqual([
      'Parte I, riga 2: il tempo è più lungo di quello della riga 1; le durate vanno dalla più remota alla più recente',
    ]);
    // Nel D4 l'età in giorni e il quesito 3 del neonato non si tengono.
    const withInfant = complete(proposed, {
      infantAge: { value: 5, unit: 'giorni' },
      infant: { birthWeightGrams: 3000, gestationalWeeks: 39, parity: 1, motherAge: 30 },
    });
    const kept = (await req(titolare, 'PUT', base(adultId), withInfant)).json();
    expect(kept.scheda.infantAge).toEqual({ value: null, unit: null });
    expect(kept.scheda.infant).toEqual({
      birthWeightGrams: null,
      gestationalWeeks: null,
      parity: null,
      motherAge: null,
    });
    expect((await req(titolare, 'PUT', base(adultId), body)).statusCode).toBe(200);
  });

  it('oltre le 24 ore dall’accertamento: termine scaduto e avviso', async () => {
    const late = complete(proposed, { ascertainedAt: at(-25 * HOUR) });
    const v = (await req(titolare, 'PUT', base(adultId), late)).json();
    expect(v.termine.stato).toBe('late');
    const check = (await req(titolare, 'POST', `${base(adultId)}/controlla`)).json();
    expect(messages(check.avvisi)).toEqual([
      'Sono passate più di 24 ore dall’accertamento: la scheda va consegnata subito (DPR 285/1990, art. 1, c. 6)',
    ]);
    // Non dopo adesso.
    const future = complete(proposed, { ascertainedAt: at(2 * HOUR) });
    await req(titolare, 'PUT', base(adultId), future);
    expect(
      messages((await req(titolare, 'POST', `${base(adultId)}/controlla`)).json().problemi),
    ).toEqual(['Accertamento del decesso: non dopo adesso']);
    expect((await req(titolare, 'PUT', base(adultId), complete(proposed))).statusCode).toBe(200);
  });

  it('il D4bis nel primo anno di vita: età con l’unità, quesito 3 del neonato, niente gravidanza', async () => {
    // Senza il telefono nel profilo del medico si propone quello dello studio.
    await t.db
      .update(doctorProfile)
      .set({ phone: null })
      .where(eq(doctorProfile.userId, s.users.titolare.id));
    await t.db.update(studio).set({ phone: '000 0000099' }).where(eq(studio.id, s.studioId));
    const v = await create(infantPatient);
    infantId = v.id;
    expect(v.scheda.doctor.phone).toBe('000 0000099');
    // Il neonato non è segnato come deceduto: il giorno del decesso lo scrive il medico.
    expect(v).toMatchObject({ modello: null, anagrafica: { deceduto: false, decedutoIl: null } });
    const body = complete(v.scheda, {
      deathDate: yesterday,
      infantAge: { value: 10, unit: 'giorni' },
      pregnancy: '1',
      sequence: [{ text: 'Causa iniziale di prova', duration: 10, unit: 'giorni' }],
      contributing: [],
    });
    const saved = (await req(titolare, 'PUT', base(infantId), body)).json();
    expect(saved).toMatchObject({ modello: 'D4bis', anniCompiuti: null });
    expect(saved.scheda.pregnancy).toBeNull();
    const check = (await req(titolare, 'POST', `${base(infantId)}/controlla`)).json();
    expect(messages(check.problemi)).toEqual([
      'Quesito 3: manca il peso alla nascita in grammi',
      'Quesito 3: manca l’età gestazionale in settimane',
      'Quesito 3: manca la parità',
      'Quesito 3: manca l’età della madre in anni',
    ]);
    // Nel D4bis il tempo è in mesi, giorni o ore.
    const years = complete(v.scheda, {
      deathDate: yesterday,
      infantAge: { value: 20, unit: 'giorni' },
      infant: { birthWeightGrams: 3200, gestationalWeeks: 39, parity: 0, motherAge: 31 },
      sequence: [{ text: 'Causa iniziale di prova', duration: 1, unit: 'anni' }],
      contributing: [],
    });
    await req(titolare, 'PUT', base(infantId), years);
    const again = (await req(titolare, 'POST', `${base(infantId)}/controlla`)).json();
    expect(messages(again.problemi)).toEqual([
      'Parte I, riga 1: nel modello il tempo è in mesi, giorni, ore',
    ]);
    expect(messages(again.avvisi)).toEqual([
      'Età compiuta: le date dicono 10 giorni fra la nascita e il decesso',
    ]);
  });

  it('i dati della parte A in PDF, con i problemi in testa per una bozza', async () => {
    const pdf = await req(titolare, 'GET', `${base(infantId)}/stampa`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toMatch(
      /^inline; filename="scheda-di-morte-\d{4}-\d{2}-\d{2}\.pdf"$/,
    );
    const text = (await pdfText(pdf.rawPayload)).replace(/\s+/g, ' ');
    for (const part of [
      'Modello ISTAT D4bis, edizione 2026',
      'Da completare prima della consegna:',
      'nel modello il tempo è in mesi, giorni, ore',
      'Parte A, a cura del medico',
      'CAUSA INIZIALE DI PROVA',
      'Peso alla nascita',
      '3200 grammi',
      'Firma e timbro sul modello di carta',
    ])
      expect(text, part).toContain(part);
    // La scheda scartata non si stampa.
    expect((await req(titolare, 'GET', `${base(s.draftDeathCertificate)}/stampa`)).statusCode).toBe(
      409,
    );
  });

  it('la consegna: su una scheda senza problemi, non dopo adesso né prima dell’accertamento; poi non cambia', async () => {
    const consegna = (id: string, il: string, a = 'Ufficio di stato civile del comune di prova') =>
      req(titolare, 'POST', `${base(id)}/consegna`, { consegnataIl: il, consegnataA: a });
    const withProblems = await consegna(infantId, at(-HOUR));
    expect(withProblems.statusCode).toBe(409);
    expect(withProblems.json().dettagli.problemi.length).toBeGreaterThan(0);
    expect((await consegna(adultId, at(2 * HOUR))).json().errore).toBe(
      'La consegna non può essere dopo adesso',
    );
    expect((await consegna(adultId, at(-3 * HOUR))).json().errore).toBe(
      'La consegna non può essere prima dell’accertamento del decesso',
    );
    expect((await consegna(adultId, at(-HOUR), 'no')).statusCode).toBe(400);
    const delivered = await consegna(adultId, at(-HOUR));
    expect(delivered.statusCode, delivered.body).toBe(200);
    expect(delivered.json()).toMatchObject({
      stato: 'delivered',
      etichettaStato: 'Consegnata',
      consegna: { il: at(-HOUR), a: 'Ufficio di stato civile del comune di prova' },
      termine: { stato: 'in_time' },
      modificabile: false,
      consegnabile: false,
      scartabile: false,
      comunicabile: true,
    });
    const edit = await req(titolare, 'PUT', base(adultId), complete(proposed));
    expect(edit.statusCode).toBe(409);
    expect(edit.json().errore).toBe(
      'Scheda già consegnata: non si cambia; le informazioni nuove si comunicano all’ASL',
    );
    expect(
      (await req(titolare, 'POST', `${base(adultId)}/scarta`, { motivo: 'Per prova' })).statusCode,
    ).toBe(409);
    // La persona e il medico restano quelli della consegna, anche se la cartella cambia.
    const [p] = await t.db
      .select({ firstName: patient.firstName })
      .from(patient)
      .where(eq(patient.id, s.richPatient));
    await t.db.update(patient).set({ firstName: 'Cambiato' }).where(eq(patient.id, s.richPatient));
    expect((await req(titolare, 'GET', base(adultId))).json().scheda.deceased.firstName).toBe(
      p!.firstName,
    );
    await t.db
      .update(patient)
      .set({ firstName: p!.firstName })
      .where(eq(patient.id, s.richPatient));
    const pdf = await req(titolare, 'GET', `${base(adultId)}/stampa`);
    expect(pdf.headers['content-disposition']).toBe(
      `inline; filename="scheda-di-morte-${today}.pdf"`,
    );
    const text = (await pdfText(pdf.rawPayload)).replace(/\s+/g, ' ');
    for (const part of [
      'Modello ISTAT D4, edizione 2026',
      'Consegnata il',
      'Ufficio di stato civile',
    ])
      expect(text, part).toContain(part);
    expect(text).not.toContain('Da completare prima della consegna');
  });

  it('dopo la consegna le informazioni nuove si comunicano all’ASL: si registra quando e che cosa', async () => {
    const notify = (id: string, il: string, testo = 'Esito del riscontro diagnostico di prova') =>
      req(titolare, 'POST', `${base(id)}/comunicazione-asl`, { il, testo });
    const onDraft = await notify(infantId, today);
    expect(onDraft.statusCode).toBe(409);
    expect(onDraft.json().errore).toBe('La scheda non è ancora consegnata: si corregge la scheda');
    expect((await notify(adultId, daysBefore(today, -1))).json().errore).toBe(
      'La comunicazione non può essere dopo oggi',
    );
    expect((await notify(adultId, yesterday)).json().errore).toBe(
      'La comunicazione non può essere prima della consegna',
    );
    expect((await notify(adultId, today, 'no')).statusCode).toBe(400);
    const first = await notify(adultId, today);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().comunicazioniAsl).toEqual([
      expect.objectContaining({
        il: today,
        testo: 'Esito del riscontro diagnostico di prova',
        registrataDa: s.users.titolare.id,
      }),
    ]);
    const second = await notify(adultId, today, 'Seconda comunicazione di prova');
    expect(second.json().comunicazioniAsl.map((n: { testo: string }) => n.testo)).toEqual([
      'Esito del riscontro diagnostico di prova',
      'Seconda comunicazione di prova',
    ]);
    expect(second.json().stato).toBe('delivered');
  });

  it('solo il medico: la segreteria no; il sostituto legge, non cambia la scheda di un altro', async () => {
    expect(
      (await req(segreteria, 'GET', `/api/pazienti/${s.richPatient}/schede-morte`)).statusCode,
    ).toBe(403);
    expect((await req(segreteria, 'GET', base(infantId))).statusCode).toBe(403);
    expect((await req(sostituto, 'GET', base(infantId))).statusCode).toBe(200);
    const edit = await req(sostituto, 'PUT', base(infantId), complete(proposed));
    expect(edit.statusCode).toBe(403);
    expect(edit.json().errore).toBe('La scheda di morte è del medico che l’ha scritta');
    const denied = await t.db
      .select({ outcome: accessLog.outcome })
      .from(accessLog)
      .where(
        and(
          eq(accessLog.userId, s.users.sostituto.id),
          eq(accessLog.action, 'modifica_scheda_morte'),
        ),
      );
    expect(denied.map((d) => d.outcome)).toEqual(['negato']);
  });

  it('in Oggi le bozze del medico con il termine, senza le cause; alla segreteria niente', async () => {
    const oggi = (await req(titolare, 'GET', '/api/oggi')).json().code.schedeMorte;
    const ids = oggi.bozze.map((b: { id: string }) => b.id);
    expect(ids).toContain(infantId);
    expect(ids).not.toContain(adultId);
    expect(ids).not.toContain(s.draftDeathCertificate);
    expect(oggi.bozze.find((b: { id: string }) => b.id === infantId)).toMatchObject({
      pazienteId: infantPatient,
      termine: { stato: 'in_time' },
    });
    expect(JSON.stringify(oggi)).not.toMatch(/Causa iniziale di prova|Altra condizione/);
    const altro = (await req(sostituto, 'GET', '/api/oggi')).json().code.schedeMorte;
    expect(altro.bozze.map((b: { id: string }) => b.id)).not.toContain(infantId);
    expect((await req(segreteria, 'GET', '/api/oggi')).json().code.schedeMorte).toBeNull();
  });

  it('il registro degli accessi e niente cancellazioni; il database vuole consegna, scarto e una scheda per persona', async () => {
    const seen = (
      await t.db
        .select({ action: accessLog.action })
        .from(accessLog)
        .where(eq(accessLog.patientId, s.richPatient))
    ).map((a) => a.action);
    for (const a of [
      'lettura_schede_morte',
      'bozza_scheda_morte',
      'modifica_scheda_morte',
      'controllo_scheda_morte',
      'stampa_scheda_morte',
      'consegna_scheda_morte',
      'comunicazione_asl_scheda_morte',
      'scarto_scheda_morte',
    ])
      expect(seen, a).toContain(a);
    await expect(t.db.execute(sql`delete from death_certificate`)).rejects.toThrow();
    await expect(t.db.execute(sql`truncate death_certificate`)).rejects.toThrow();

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
    expect(
      await violated(
        t.db.execute(sql`update death_certificate set status = 'delivered' where id = ${infantId}`),
      ),
    ).toBe('death_certificate_delivered_check');
    expect(
      await violated(
        t.db.execute(sql`update death_certificate set status = 'discarded' where id = ${infantId}`),
      ),
    ).toBe('death_certificate_discard_check');
    expect(
      await violated(
        t.db.execute(
          sql`insert into death_certificate (patient_id, archive_id, doctor_user_id, content, prepared_by)
              select patient_id, archive_id, doctor_user_id, '{}'::jsonb, prepared_by
              from death_certificate where id = ${infantId}`,
        ),
      ),
    ).toBe('death_certificate_one_per_patient');
  });

  it('lo studio la accende e la spegne (D434): spenta, niente schede nuove né Oggi; non con schede da consegnare', async () => {
    const amministratore = await login(s, 'amministratore');
    const setting = (cookie: string, on: unknown) =>
      req(cookie, 'PUT', '/api/studio', { moduli: { schedaDiMorte: on } });
    const read = async () => (await req(amministratore, 'GET', '/api/studio')).json().moduli;
    const drafts = () =>
      t.db
        .select({ id: deathCertificate.id })
        .from(deathCertificate)
        .where(eq(deathCertificate.status, 'draft'));
    const open = (await drafts()).length;
    expect(open).toBeGreaterThan(0);
    expect(await read()).toMatchObject({
      schedaDiMorte: true,
      schede: { daConsegnare: open },
    });
    expect((await read()).schede.consegnate).toBeGreaterThan(0);

    // Solo l'amministratore, con un sì o un no.
    expect((await setting(segreteria, false)).statusCode).toBe(403);
    expect((await setting(amministratore, 'no')).statusCode).toBe(400);
    expect((await req(amministratore, 'PUT', '/api/studio', { moduli: {} })).statusCode).toBe(400);

    // Non si spegne con schede da consegnare al comune: sparirebbero da Oggi.
    const refused = await setting(amministratore, false);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().errore).toMatch(/da consegnare al comune.*poi si spegne/);
    expect((await read()).schedaDiMorte).toBe(true);

    for (const d of await drafts())
      expect(
        (await req(titolare, 'POST', `${base(d.id)}/scarta`, { motivo: 'Prova dello spegnimento' }))
          .statusCode,
      ).toBe(200);
    const off = await setting(amministratore, false);
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json().moduli).toMatchObject({ schedaDiMorte: false, schede: { daConsegnare: 0 } });
    expect((await req(titolare, 'GET', '/api/io')).json().schedaDiMorte).toBe(false);

    // Spenta: nessuna scheda nuova, e il tentativo non apre la cartella.
    const bozze = async () =>
      (
        await t.db
          .select({ action: accessLog.action })
          .from(accessLog)
          .where(
            and(eq(accessLog.patientId, infantPatient), eq(accessLog.action, 'bozza_scheda_morte')),
          )
      ).length;
    const before = await bozze();
    const no = await req(titolare, 'POST', `/api/pazienti/${infantPatient}/schede-morte`);
    expect(no.statusCode).toBe(409);
    expect(no.json().errore).toBe(DEATH_CERTIFICATES_DISABLED);
    expect(await bozze()).toBe(before);
    expect((await req(titolare, 'GET', '/api/oggi')).json().code.schedeMorte).toBeNull();
    // Le schede consegnate restano: nel database, nell'esportazione e nel registro.
    const delivered = await t.db
      .select({ id: deathCertificate.id })
      .from(deathCertificate)
      .where(eq(deathCertificate.status, 'delivered'));
    expect(delivered.length).toBeGreaterThan(0);

    // Riaccesa, si scrive di nuovo.
    expect((await setting(amministratore, true)).statusCode).toBe(200);
    expect((await req(titolare, 'GET', '/api/io')).json().schedaDiMorte).toBe(true);
    expect((await create(infantPatient)).stato).toBe('draft');
    expect((await req(titolare, 'GET', '/api/oggi')).json().code.schedeMorte.bozze.length).toBe(1);
  });

  it('la migrazione la accende solo agli studi che hanno già una scheda non scartata (D434)', async () => {
    const file = readFileSync(
      join(import.meta.dirname, '..', 'migrations', '0107_scheda_di_morte_dello_studio.sql'),
      'utf8',
    );
    const update = file.slice(file.indexOf('UPDATE "studio"'));
    const [other] = await t.db
      .insert(studio)
      .values({ name: 'Altro studio di prova', kind: 'single', regionName: SCENARIO_REGION })
      .returning({ id: studio.id });
    await t.db.update(studio).set({ deathCertificates: false });
    await t.db.execute(sql.raw(update));
    const on = async (id: string) =>
      (await t.db.select({ on: studio.deathCertificates }).from(studio).where(eq(studio.id, id)))[0]
        ?.on;
    expect(await on(s.studioId)).toBe(true);
    expect(await on(other!.id)).toBe(false);
  });
});
