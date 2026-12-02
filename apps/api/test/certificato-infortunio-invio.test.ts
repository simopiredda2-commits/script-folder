import { buildFiscalCode, INAIL_ITALY } from '@mmg/domain';
import { SimulatedInailCmi, type SimulatedInailOutcome } from '@mmg/integrations';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessLog,
  doctorProfile,
  patient,
  workInjuryCertificate,
  workInjurySubmission,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { studioDate } from '../src/prescriptions/rules-check';
import { middayOf } from './helpers/dates';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Invio del certificato di infortunio dal programma con il servizio dei gestionali dell'INAIL
 * (D319), con il simulatore: la sessione del medico (codice del Sistema TS, Token TS, voucher,
 * profilo), l'invio accettato con protocollo e sede, il rifiuto con i codici dell'INAIL in chiaro,
 * rete e tempo, la sessione chiusa dall'INAIL, l'invio rimasto senza risposta, permessi e registro.
 * Il lavoratore e il medico sono inventati; le tabelle dell'INAIL non ci sono (i codici non si
 * controllano, la forma sì).
 */
const WORKER_CF = buildFiscalCode({
  surname: 'Inventato',
  name: 'Lavoratore',
  birthDate: '1985-07-09',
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
const OTHER_CF = buildFiscalCode({
  surname: 'Marchi',
  name: 'Elena',
  birthDate: '1971-03-04',
  sex: 'F',
  placeCode: 'X002',
});

describe('invio del certificato di infortunio dal programma all’INAIL (D319)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let sim: SimulatedInailCmi;
  let next: SimulatedInailOutcome = null;
  let titolare: string;
  let segreteria: string;
  let collega: string;
  let today: string;

  const req = (
    cookie: string,
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    payload?: object,
  ) => s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

  /** Un certificato completo, come lo scrive il medico. */
  const content = (diagnosis = 'Distorsione della caviglia destra') => ({
    visitIstat: '000001',
    infectiousDisease: false,
    diagnosis,
    objectiveExam: 'Tumefazione e dolore alla mobilizzazione',
    prognosis: { kind: 'normal', start: today, end: today },
    event: {
      date: today,
      time: '10:30',
      place: 'Magazzino',
      location: { nation: INAIL_ITALY, istatCode: '000001' },
      causes: 'Caduta da una scala durante lo scarico della merce',
    },
    employer: { task: 'Magazziniere' },
    worker: {
      fiscalCode: WORKER_CF,
      lastName: 'Inventato',
      firstName: 'Lavoratore',
      sex: 'M',
      birthDate: '1985-07-09',
      citizenship: INAIL_ITALY,
      birthPlace: { nation: INAIL_ITALY, istatCode: '000001' },
      email: 'lavoratore@example.invalid',
      residence: {
        street: 'Via delle Prove',
        number: '1',
        postalCode: '00000',
        place: { nation: INAIL_ITALY, istatCode: '000001' },
        asl: 'XX001',
      },
    },
  });

  /** Una bozza nuova e completa del paziente ricco; il suo identificativo. */
  async function draft(diagnosis?: string): Promise<string> {
    const res = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/infortuni`);
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json<{ id: string }>().id;
    const put = await req(titolare, 'PUT', `/api/infortuni/${id}`, {
      certificato: content(diagnosis),
    });
    expect(put.statusCode, put.body).toBe(200);
    return id;
  }

  async function openSession() {
    const code = await req(titolare, 'POST', '/api/sessione-inail/codice');
    expect(code.statusCode, code.body).toBe(200);
    const { codiceDiProva } = code.json<{ codiceDiProva: string }>();
    const open = await req(titolare, 'POST', '/api/sessione-inail', { codice: codiceDiProva });
    expect(open.statusCode, open.body).toBe(200);
    const view = open.json<{ profili: { valore: string }[] }>();
    const chosen = await req(titolare, 'PUT', '/api/sessione-inail/profilo', {
      profilo: view.profili[0]!.valore,
    });
    expect(chosen.statusCode, chosen.body).toBe(200);
  }

  beforeAll(async () => {
    t = await createTestDatabase();
    // Senza il blocco per inattività: la prova fa passare l'orologio di più di 15 minuti.
    s = await createScenario(
      t.db,
      { idleLockMinutes: null },
      {
        clockAt: middayOf(new Date()),
        inail: (now) => {
          sim = new SimulatedInailCmi({ now, decide: () => next });
          return { gateway: sim, timeoutMs: 500 };
        },
      },
    );
    today = studioDate(s.clock.now());
    await t.db
      .update(patient)
      .set({
        fiscalCode: WORKER_CF,
        lastName: 'Inventato',
        firstName: 'Lavoratore',
        sex: 'M',
        birthDate: '1985-07-09',
      })
      .where(eq(patient.id, s.richPatient));
    await t.db
      .update(doctorProfile)
      .set({ fiscalCode: DOCTOR_CF, lastName: 'Marchi', firstName: 'Elena' })
      .where(eq(doctorProfile.userId, s.users.titolare.id));
    titolare = await login(s, 'titolare');
    segreteria = await login(s, 'segreteria');
    collega = await login(s, 'collega');
  }, 60_000);
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  let first: string;

  it('senza la sessione dell’INAIL l’invio si ferma prima, e il certificato resta in bozza', async () => {
    first = await draft();
    const view = await req(titolare, 'GET', `/api/infortuni/${first}`);
    expect(view.json()).toMatchObject({ stato: 'draft', inviabile: true });
    const res = await req(titolare, 'POST', `/api/infortuni/${first}/invia`);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ dettagli: { codice: 'SESSIONE_INAIL' } });
    expect((await req(titolare, 'GET', `/api/infortuni/${first}`)).json().stato).toBe('draft');
  });

  it('la sessione: codice del Sistema TS, apertura, scelta del profilo; mai il voucher', async () => {
    expect((await req(titolare, 'GET', '/api/sessione-inail')).json()).toMatchObject({
      configurato: true,
      ambiente: 'simulator',
      attiva: false,
    });
    const code = await req(titolare, 'POST', '/api/sessione-inail/codice');
    expect(code.statusCode, code.body).toBe(200);
    const { codiceDiProva } = code.json<{ codiceDiProva: string }>();
    // Il Sistema TS lo manda per email al medico; il simulatore lo dà anche qui.
    expect(sim.outbox.at(-1)).toEqual({ fiscalCode: DOCTOR_CF, code: codiceDiProva });
    const wrong = await req(titolare, 'POST', '/api/sessione-inail', { codice: 'sbagliato' });
    expect(wrong.statusCode).toBe(422);
    expect(wrong.json()).toMatchObject({ dettagli: { codice: 'CODICE_INAIL' } });
    const open = await req(titolare, 'POST', '/api/sessione-inail', { codice: codiceDiProva });
    expect(open.statusCode, open.body).toBe(200);
    const view = open.json<{
      attiva: boolean;
      profili: { valore: string; etichetta: string }[];
      profilo: string | null;
    }>();
    expect(view).toMatchObject({ attiva: true, profilo: null });
    expect(view.profili.map((p) => p.etichetta)).toEqual([
      'regione REGIONE SIMULATA · ASL SIMULATA · convenzionato con il Servizio sanitario',
      'regione REGIONE SIMULATA · non convenzionato',
    ]);
    expect(open.body).not.toMatch(/SIM-VOUCHER|SIM-TOKEN/);
    // Con due profili si sceglie prima di mandare.
    const noRole = await req(titolare, 'POST', `/api/infortuni/${first}/invia`);
    expect(noRole.json()).toMatchObject({ dettagli: { codice: 'PROFILO_INAIL' } });
    expect(
      (await req(titolare, 'PUT', '/api/sessione-inail/profilo', { profilo: 'altro' })).statusCode,
    ).toBe(400);
    const chosen = await req(titolare, 'PUT', '/api/sessione-inail/profilo', {
      profilo: view.profili[0]!.valore,
    });
    expect(chosen.json()).toMatchObject({ profilo: view.profili[0]!.valore });
  });

  it('invio accettato: protocollo, sede e identificativo dell’INAIL; registro e invii', async () => {
    const res = await req(titolare, 'POST', `/api/infortuni/${first}/invia`);
    expect(res.statusCode, res.body).toBe(200);
    const c = res.json();
    expect(c).toMatchObject({
      stato: 'sent',
      protocollo: expect.stringMatching(/^E\.INAIL\.99999\.\d{2}\/\d{2}\/\d{4}\.\d{7}$/),
      inviatoIl: today,
      inviabile: false,
      invio: { canale: 'servizio', sede: '99999-SEDE SIMULATA', errori: [], avvisi: [] },
    });
    expect(c.invio.idInail).toMatch(/^\d+$/);
    // Il messaggio porta il certificato e il tracciamento, mai voucher o credenziali.
    const sent = sim.received.at(-1)!;
    expect(sent.request).toMatchObject({
      idEsterno: c.identificativo,
      medico: { codiceFiscaleMedCert: DOCTOR_CF },
      anagrafica: { codiceFiscale: WORKER_CF },
    });
    expect(sent.tracking).toMatchObject({ sub: DOCTOR_CF, iss: 'SIMULATORE' });
    const [sub] = await t.db
      .select()
      .from(workInjurySubmission)
      .where(eq(workInjurySubmission.certificateId, first));
    expect(sub).toMatchObject({ outcome: 'accepted', environment: 'simulator' });
    expect(JSON.stringify(sub)).not.toMatch(/SIM-VOUCHER|SIM-TOKEN|password|"pin"/);
    const log = await t.db
      .select({ outcome: accessLog.outcome, details: accessLog.details })
      .from(accessLog)
      .where(
        and(
          eq(accessLog.userId, s.users.titolare.id),
          eq(accessLog.action, 'invio_certificato_infortunio'),
        ),
      );
    expect(log.at(-1)).toMatchObject({
      outcome: 'riuscito',
      details: { certificato: first, esito: 'accepted', protocollo: c.protocollo },
    });
    // Un certificato inviato non si rimanda.
    expect((await req(titolare, 'POST', `/api/infortuni/${first}/invia`)).statusCode).toBe(409);
  });

  it('rifiutato: i codici dell’INAIL in chiaro; si corregge e si rimanda', async () => {
    const id = await draft();
    // Il medico del certificato non è chi ha aperto la sessione: l'INAIL lo rifiuta.
    await t.db
      .update(doctorProfile)
      .set({ fiscalCode: OTHER_CF })
      .where(eq(doctorProfile.userId, s.users.titolare.id));
    const res = await req(titolare, 'POST', `/api/infortuni/${id}/invia`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      stato: 'error',
      modificabile: true,
      inviabile: false,
      // Un rifiuto vero: il protocollo non c'è e non si segna.
      protocolloDaSegnare: false,
      invio: {
        tipoErrore: 'rejected',
        giaRicevuto: false,
        errori: [
          {
            code: 'E1201220003',
            text: 'MEDICO CERTIFICATORE, CODICE FISCALE MEDICO: inesistente o non congruente o non presente in archivio',
          },
        ],
      },
    });
    await t.db
      .update(doctorProfile)
      .set({ fiscalCode: DOCTOR_CF })
      .where(eq(doctorProfile.userId, s.users.titolare.id));
    // Corretto (qui: il profilo), il certificato torna in bozza e riparte.
    const put = await req(titolare, 'PUT', `/api/infortuni/${id}`, { certificato: content() });
    expect(put.json()).toMatchObject({ stato: 'draft' });
    const again = await req(titolare, 'POST', `/api/infortuni/${id}/invia`);
    expect(again.json()).toMatchObject({ stato: 'sent', invio: { errori: [] } });
  });

  it('rete assente e nessuna risposta in tempo: si riprova senza cambiare niente', async () => {
    const id = await draft();
    next = 'unreachable';
    let res = await req(titolare, 'POST', `/api/infortuni/${id}/invia`);
    expect(res.json()).toMatchObject({
      stato: 'error',
      inviabile: true,
      invio: { tipoErrore: 'unreachable' },
    });
    next = 'timeout';
    res = await req(titolare, 'POST', `/api/infortuni/${id}/invia`);
    expect(res.json()).toMatchObject({ stato: 'error', invio: { tipoErrore: 'timeout' } });
    // Il tempo massimo del programma: il servizio non risponde affatto.
    next = null;
    const original = sim.send.bind(sim);
    sim.send = () => new Promise<never>(() => undefined);
    try {
      res = await req(titolare, 'POST', `/api/infortuni/${id}/invia`);
      expect(res.json()).toMatchObject({
        stato: 'error',
        invio: { tipoErrore: 'timeout', messaggio: 'Nessuna risposta dell’INAIL in 1 secondo' },
      });
    } finally {
      sim.send = original;
    }
    res = await req(titolare, 'POST', `/api/infortuni/${id}/invia`);
    expect(res.json()).toMatchObject({ stato: 'sent' });
  });

  it('risposta persa: il nuovo invio è un duplicato, e il medico segna il protocollo', async () => {
    const id = await draft();
    next = 'lost';
    let res = await req(titolare, 'POST', `/api/infortuni/${id}/invia`);
    next = null;
    // Per il programma nessuna risposta in tempo: il certificato può essere arrivato.
    expect(res.json()).toMatchObject({
      stato: 'error',
      inviabile: true,
      protocolloDaSegnare: true,
      invio: { tipoErrore: 'timeout', giaRicevuto: false },
    });
    res = await req(titolare, 'POST', `/api/infortuni/${id}/invia`);
    expect(res.json()).toMatchObject({
      stato: 'error',
      inviabile: false,
      protocolloDaSegnare: true,
      invio: {
        tipoErrore: 'rejected',
        giaRicevuto: true,
        errori: [{ code: 'E0001300039' }],
      },
    });
    const recorded = await req(titolare, 'POST', `/api/infortuni/${id}/protocollo`, {
      protocollo: 'E.INAIL.99999.01/01/2026.0000007',
      inviatoIl: today,
    });
    expect(recorded.statusCode, recorded.body).toBe(200);
    expect(recorded.json()).toMatchObject({
      stato: 'sent',
      protocollo: 'E.INAIL.99999.01/01/2026.0000007',
      invio: { canale: 'servizio' },
    });
  });

  it('l’INAIL chiude la sessione: il certificato aspetta una sessione nuova', async () => {
    const id = await draft();
    next = 'revoked';
    const res = await req(titolare, 'POST', `/api/infortuni/${id}/invia`);
    next = null;
    expect(res.json()).toMatchObject({
      stato: 'error',
      inviabile: true,
      invio: { tipoErrore: 'auth' },
    });
    expect((await req(titolare, 'GET', '/api/sessione-inail')).json()).toMatchObject({
      attiva: false,
    });
    expect((await req(titolare, 'POST', `/api/infortuni/${id}/invia`)).json()).toMatchObject({
      dettagli: { codice: 'SESSIONE_INAIL' },
    });
    await openSession();
    expect((await req(titolare, 'POST', `/api/infortuni/${id}/invia`)).json()).toMatchObject({
      stato: 'sent',
    });
  });

  it('invio rimasto senza risposta: dopo 15 minuti il medico segna l’esito', async () => {
    const id = await draft();
    // Il servizio si è fermato durante l'invio: il certificato è rimasto «in invio».
    const started = s.clock.now();
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(workInjuryCertificate)
        .set({ status: 'sending', sendStartedAt: started })
        .where(eq(workInjuryCertificate.id, id)),
    );
    const protocol = { protocollo: 'E.INAIL.99999.01/01/2026.0000009', inviatoIl: today };
    expect(
      (await req(titolare, 'POST', `/api/infortuni/${id}/protocollo`, protocol)).statusCode,
    ).toBe(409);
    expect((await req(titolare, 'POST', `/api/infortuni/${id}/non-arrivato`)).statusCode).toBe(409);
    s.clock.advance(16 * 60_000);
    const view = await req(titolare, 'GET', `/api/infortuni/${id}`);
    expect(view.json()).toMatchObject({
      stato: 'sending',
      invioInterrotto: true,
      protocolloDaSegnare: true,
    });
    const settled = await req(titolare, 'POST', `/api/infortuni/${id}/non-arrivato`);
    expect(settled.json()).toMatchObject({
      stato: 'error',
      inviabile: true,
      invio: { tipoErrore: 'timeout' },
    });
    // Un altro rimasto in sospeso è arrivato: il medico segna il protocollo che ha.
    const other = await draft();
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(workInjuryCertificate)
        .set({ status: 'sending', sendStartedAt: s.clock.now() })
        .where(eq(workInjuryCertificate.id, other)),
    );
    s.clock.advance(16 * 60_000);
    const recorded = await req(titolare, 'POST', `/api/infortuni/${other}/protocollo`, protocol);
    expect(recorded.json()).toMatchObject({ stato: 'sent', invio: { canale: 'servizio' } });
  });

  it('la sessione è del medico: la segreteria no, un collega non manda i certificati di un altro', async () => {
    expect((await req(segreteria, 'GET', '/api/sessione-inail')).statusCode).toBe(403);
    expect((await req(segreteria, 'POST', '/api/sessione-inail/codice')).statusCode).toBe(403);
    const id = await draft();
    const res = await req(collega, 'POST', `/api/infortuni/${id}/invia`);
    expect(res.statusCode).toBe(403);
  });

  it('in Oggi anche i certificati «in invio»; la sessione si chiude con la revoca', async () => {
    const id = await draft();
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(workInjuryCertificate)
        .set({ status: 'sending', sendStartedAt: s.clock.now() })
        .where(eq(workInjuryCertificate.id, id)),
    );
    const pending = await req(titolare, 'GET', '/api/infortuni-da-inviare');
    expect(pending.statusCode, pending.body).toBe(200);
    expect(pending.json().certificati).toEqual(
      expect.arrayContaining([expect.objectContaining({ id, stato: 'sending' })]),
    );
    const closed = await req(titolare, 'DELETE', '/api/sessione-inail');
    expect(closed.json()).toMatchObject({ attiva: false });
    const log = await t.db
      .select({ details: accessLog.details })
      .from(accessLog)
      .where(
        and(eq(accessLog.userId, s.users.titolare.id), eq(accessLog.action, 'sessione_inail')),
      );
    expect(log.at(-1)).toMatchObject({ details: { passo: 'chiusura', revoca: 'revoked' } });
  });
});
