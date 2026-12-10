import { generatePatients } from '@mmg/fixtures';
import { EMPTY_DEMOGRAPHICS, type RegistryChoice } from '@mmg/integrations';
import { AURA_NAMES, SimulatedAura } from '@mmg/regions/piemonte';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  accessLog,
  appUser,
  registryLink,
  registryNewPatient,
  doctorProfile,
  exemption,
  patient,
  patientChoice,
} from '../../../src/db/schema';
import { studioDate } from '../../../src/prescriptions/rules-check';
import { ReferenceData } from '../../../src/reference/lookup';
import { inOrderAtTheGate } from '../../helpers/cancello';
import { createScenario, login, type Scenario } from '../../helpers/scenario';
import { createTestDatabase, type TestDatabase } from '../../helpers/test-db';
import { studioDayFrom } from '../../helpers/dates';

interface NewOne {
  id: string;
  cognome: string;
  nome: string;
  nascita: string;
  codiceFiscale: string;
  medico: string;
  sceltaDal: string;
  scadenza: string | null;
}

/**
 * Risposta della fermata dopo l'unione della #12 (D199): chi sceglie un medico dello studio e non è
 * ancora nel suo archivio compare fra i nuovi assistiti nella pagina Oggi, e medico o segreteria lo
 * registrano con un clic dai dati di AURA, o scelgono di non registrarlo.
 */
describe('AURA: nuovi assistiti (D199)', () => {
  let t: TestDatabase;
  let s: Scenario;
  const cookies: Record<'titolare' | 'collega' | 'segreteria', string> = {
    titolare: '',
    collega: '',
    segreteria: '',
  };
  let ownerCf: string;
  let colleagueCf: string;
  const aura = new SimulatedAura();

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { registry: { gateway: aura, names: AURA_NAMES } });
    for (const who of ['titolare', 'collega', 'segreteria'] as const)
      cookies[who] = await login(s, who);
    const cf = async (userId: string) =>
      (
        await t.db
          .select({ cf: doctorProfile.fiscalCode })
          .from(doctorProfile)
          .where(eq(doctorProfile.userId, userId))
      )[0]!.cf!;
    ownerCf = await cf(s.users.titolare.id);
    colleagueCf = await cf(s.users.collega.id);
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  type Who = keyof typeof cookies;
  const post = (url: string, who: Who = 'titolare', payload?: object) =>
    s.app.inject({
      method: 'POST',
      url,
      headers: { cookie: cookies[who] },
      ...(payload ? { payload } : {}),
    });
  const list = async (who: Who = 'titolare') => {
    const res = await s.app.inject({
      method: 'GET',
      url: '/api/anagrafe/nuovi',
      headers: { cookie: cookies[who] },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ nuovi: NewOne[] }>().nuovi;
  };
  const today = () => studioDate(s.clock.now());
  const day = (n: number) => studioDayFrom(s.clock.now(), n);
  /** Le notifiche arrivano senza aspettare la risposta: si aspetta che siano applicate. */
  async function until(check: () => Promise<boolean>) {
    for (let i = 0; i < 150; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('La notifica di AURA non è arrivata');
  }
  const rowsOf = (registryId: string) =>
    t.db.select().from(registryNewPatient).where(eq(registryNewPatient.registryId, registryId));
  const choice = (
    doctorFiscalCode: string,
    over: Partial<RegistryChoice> = {},
  ): RegistryChoice => ({
    doctorFiscalCode,
    chosenOn: today(),
    expiresOn: null,
    endedOn: null,
    endReason: null,
    ...over,
  });

  /** Un assistito inventato in AURA, senza scelte: la scelta la manda poi l'ASL (notifica). */
  function person(seed: string) {
    const [p] = generatePatients({ seed: `nuovi-assistiti-${seed}`, count: 1, minAge: 18 });
    const registryId = aura.register({
      fiscalCode: p!.fiscalCode,
      lastName: p!.lastName.toUpperCase(),
      firstName: p!.firstName.toUpperCase(),
      birthDate: p!.birthDate,
      exemptions: [{ code: '013', prescriptionCode: null, validFrom: '2025-01-01', validTo: null }],
      choices: [],
      demographics: {
        ...EMPTY_DEMOGRAPHICS,
        residenceStreet: 'VIA IMMAGINARIA',
        residenceNumber: '3',
        residencePostalCode: '00000',
        residenceTown: 'COMUNE IMMAGINARIO',
        residenceProvince: 'XX',
        domicile: null,
        asl: 'ASL DI PROVA',
        district: null,
      },
    });
    return { p: p!, registryId };
  }
  /** Sceglie il medico in AURA e aspetta il nuovo assistito nell'elenco. */
  async function chooses(seed: string, c: (cf: string) => RegistryChoice = (cf) => choice(cf)) {
    const who = person(seed);
    aura.setChoice(who.registryId, c(ownerCf));
    await until(async () => (await rowsOf(who.registryId)).length === 1);
    const [row] = await rowsOf(who.registryId);
    return { ...who, candidateId: row!.id };
  }

  it('una scelta nuova del titolare: fra i nuovi assistiti di chi scrive nel suo archivio, e la lettura resta nel registro', async () => {
    const { p, candidateId } = await chooses('a');
    const mine = (await list('titolare')).find((x) => x.id === candidateId);
    const [owner] = await t.db.select().from(appUser).where(eq(appUser.id, s.users.titolare.id));
    expect(mine).toMatchObject({
      cognome: p.lastName.toUpperCase(),
      nome: p.firstName.toUpperCase(),
      nascita: p.birthDate,
      codiceFiscale: p.fiscalCode,
      medico: owner!.displayName,
      sceltaDal: today(),
      scadenza: null,
    });
    // La segreteria scrive negli archivi di entrambi; il collega solo nel suo.
    expect((await list('segreteria')).map((x) => x.id)).toContain(candidateId);
    expect((await list('collega')).map((x) => x.id)).not.toContain(candidateId);
    const [log] = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.action, 'lettura_nuovi_assistiti_anagrafe_regionale'),
          eq(accessLog.userId, s.users.titolare.id),
        ),
      )
      .orderBy(desc(accessLog.seq))
      .limit(1);
    expect((log!.details as { nuoviAssistiti: string[] }).nuoviAssistiti).toContain(candidateId);
  });

  it('«Registra»: nell’archivio del medico con i dati di AURA, collegato, con esenzione e scelta di AURA', async () => {
    const { p, registryId, candidateId } = await chooses('b');
    const res = await post(`/api/anagrafe/nuovi/${candidateId}/registra`, 'segreteria');
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ anagrafe: { esito: 'aggiornato' } });
    const id = res.json<{ id: string }>().id;
    const [row] = await t.db.select().from(patient).where(eq(patient.id, id));
    expect(row).toMatchObject({
      archiveId: s.archives.titolare,
      lastName: p.lastName.toUpperCase(),
      firstName: p.firstName.toUpperCase(),
      birthDate: p.birthDate,
      fiscalCode: p.fiscalCode,
      // Dal codice fiscale.
      sex: p.sex,
      birthPlaceCode: p.birthPlace.code,
      residenceStreet: 'VIA IMMAGINARIA',
      residencePostalCode: '00000',
      residenceTown: 'COMUNE IMMAGINARIO',
      residenceProvince: 'XX',
      asl: 'ASL DI PROVA',
      status: 'active',
    });
    const [link] = await t.db.select().from(registryLink).where(eq(registryLink.patientId, id));
    expect(link).toMatchObject({ registryId, outcome: 'aggiornato' });
    const ex = await t.db.select().from(exemption).where(eq(exemption.patientId, id));
    expect(ex.map((e) => [e.code, e.source])).toEqual([['013', 'registry']]);
    const ch = await t.db.select().from(patientChoice).where(eq(patientChoice.patientId, id));
    expect(ch.map((c) => [c.doctorUserId, c.source, c.expiresOn])).toEqual([
      [s.users.titolare.id, 'registry', null],
    ]);
    const [c] = await t.db
      .select()
      .from(registryNewPatient)
      .where(eq(registryNewPatient.id, candidateId));
    expect(c).toMatchObject({
      status: 'registrato',
      patientId: id,
      decidedBy: s.users.segreteria.id,
    });
    const [log] = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.patientId, id), eq(accessLog.action, 'nuovo_paziente')));
    expect(log).toMatchObject({ outcome: 'consentito', userId: s.users.segreteria.id });
    expect(log!.details).toMatchObject({ fonte: 'AURA', nuovoAssistito: candidateId });
    // Lo storico ha ogni cambio dell'assistito, e la riga non si cancella.
    const history = await t.db.execute<{ operation: string; status: string }>(sql`
      select operation, new_row ->> 'status' as status from change_history
      where table_name = 'registry_new_patient' and row_id = ${candidateId} order by id`);
    expect(history.rows.map((h) => [h.operation, h.status])).toEqual([
      ['INSERT', 'da_registrare'],
      ['UPDATE', 'registrato'],
    ]);
    await expect(
      t.db.delete(registryNewPatient).where(eq(registryNewPatient.id, candidateId)),
    ).rejects.toThrow();
    await expect(t.db.execute(sql`truncate registry_new_patient`)).rejects.toThrow();
    // «Registrato» vuol dire con il paziente: il database non accetta l'uno senza l'altro.
    await expect(
      t.db
        .update(registryNewPatient)
        .set({ patientId: null })
        .where(eq(registryNewPatient.id, candidateId)),
    ).rejects.toThrow();
    // Esce dall'elenco; un secondo clic lo dice.
    expect((await list('segreteria')).map((x) => x.id)).not.toContain(candidateId);
    const again = await post(`/api/anagrafe/nuovi/${candidateId}/registra`, 'segreteria');
    expect(again.statusCode).toBe(409);
    expect(again.json().errore).toBe('Già registrato');
  });

  it('scelta temporanea in AURA: il paziente entra temporaneo, con la scelta e la scadenza di AURA', async () => {
    const until90 = day(90);
    const { candidateId } = await chooses('c', (cf) => choice(cf, { expiresOn: until90 }));
    expect((await list()).find((x) => x.id === candidateId)!.scadenza).toBe(until90);
    const res = await post(`/api/anagrafe/nuovi/${candidateId}/registra`);
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json<{ id: string }>().id;
    const [row] = await t.db.select().from(patient).where(eq(patient.id, id));
    expect(row!.status).toBe('temporary');
    const ch = await t.db.select().from(patientChoice).where(eq(patientChoice.patientId, id));
    // Una scelta sola, quella di AURA: nessuna copia a mano.
    expect(ch.map((c) => [c.source, c.chosenOn, c.expiresOn])).toEqual([
      ['registry', today(), until90],
    ]);
  });

  it('un dato di AURA che non passa i controlli del pannello resta fuori, e si vede come differenza', async () => {
    const who = person('l');
    aura.setDemographics(who.registryId, { residenceProvince: 'TORINO' });
    aura.setChoice(who.registryId, choice(ownerCf));
    await until(async () => (await rowsOf(who.registryId)).length === 1);
    const [row] = await rowsOf(who.registryId);
    const res = await post(`/api/anagrafe/nuovi/${row!.id}/registra`);
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json<{ id: string }>().id;
    const [p] = await t.db.select().from(patient).where(eq(patient.id, id));
    expect(p).toMatchObject({ residenceTown: 'COMUNE IMMAGINARIO', residenceProvince: null });
    const state = await s.app.inject({
      method: 'GET',
      url: `/api/pazienti/${id}/anagrafe`,
      headers: { cookie: cookies.titolare },
    });
    expect(
      state.json<{ differenze: { campo: string; inAnagrafe: string }[] }>().differenze,
    ).toEqual([expect.objectContaining({ campo: 'residenzaProvincia', inAnagrafe: 'TORINO' })]);
  });

  it('«Non registrare»: esce dall’elenco e non torna con la stessa scelta; torna con una scelta nuova', async () => {
    const { registryId, candidateId } = await chooses('d');
    const res = await post(`/api/anagrafe/nuovi/${candidateId}/non-registrare`);
    expect(res.statusCode, res.body).toBe(200);
    expect((await list()).map((x) => x.id)).not.toContain(candidateId);
    const [log] = await t.db
      .select()
      .from(accessLog)
      .where(eq(accessLog.action, 'nuovo_assistito_non_registrato'))
      .orderBy(desc(accessLog.seq))
      .limit(1);
    expect(log).toMatchObject({ outcome: 'riuscito', userId: s.users.titolare.id });
    // AURA rimanda la stessa scelta (per esempio con l'anagrafica cambiata): resta fuori.
    aura.setDemographics(registryId, { residenceNumber: '5' });
    await until(async () => (await rowsOf(registryId))[0]!.demographics?.residenceNumber === '5');
    expect((await rowsOf(registryId))[0]!.status).toBe('non_registrato');
    // Una scelta nuova, con un'altra data: si ripropone.
    aura.setChoice(registryId, choice(ownerCf, { chosenOn: day(1) }));
    await until(async () => (await rowsOf(registryId))[0]!.status === 'da_registrare');
    expect((await list()).map((x) => x.id)).toContain(candidateId);
    expect((await post(`/api/anagrafe/nuovi/${candidateId}/non-registrare`)).statusCode).toBe(200);
    expect((await post(`/api/anagrafe/nuovi/${candidateId}/non-registrare`)).statusCode).toBe(409);
  });

  it('la scelta cessata prima della registrazione, o il decesso, toglie l’assistito dall’elenco', async () => {
    const ended = await chooses('e');
    aura.setChoice(ended.registryId, choice(ownerCf, { endedOn: today(), endReason: 'revoca' }));
    await until(async () => (await rowsOf(ended.registryId))[0]!.status === 'superato');
    expect((await list()).map((x) => x.id)).not.toContain(ended.candidateId);
    const registerLate = await post(`/api/anagrafe/nuovi/${ended.candidateId}/registra`);
    expect(registerLate.statusCode).toBe(409);
    expect(registerLate.json().errore).toMatch(/ricarica/);

    const died = await chooses('f');
    aura.setDemographics(died.registryId, { deceasedOn: day(-1) });
    await until(async () => (await rowsOf(died.registryId))[0]!.status === 'superato');
  });

  it('una scelta di un medico che non è dello studio non entra; quella del collega va nel suo archivio', async () => {
    const other = person('g');
    aura.setChoice(other.registryId, choice('MDCLTR70A01X000Z'));
    const colleague = person('h');
    aura.setChoice(colleague.registryId, choice(colleagueCf));
    await until(async () => (await rowsOf(colleague.registryId)).length === 1);
    expect(await rowsOf(other.registryId)).toEqual([]);
    const [row] = await rowsOf(colleague.registryId);
    expect(row).toMatchObject({ archiveId: s.archives.collega, doctorUserId: s.users.collega.id });
    expect((await list('collega')).map((x) => x.id)).toContain(row!.id);
    expect((await list('titolare')).map((x) => x.id)).not.toContain(row!.id);
  });

  it('se il paziente c’è già nello studio non entra fra i nuovi: si collega e si allinea', async () => {
    const existing = s.patients.titolare[1]!;
    const [p] = await t.db.select().from(patient).where(eq(patient.id, existing));
    const registryId = aura.register({
      fiscalCode: p!.fiscalCode,
      lastName: p!.lastName,
      firstName: p!.firstName,
      birthDate: p!.birthDate,
      exemptions: [],
      choices: [],
    });
    aura.setChoice(registryId, choice(ownerCf));
    await until(
      async () =>
        (await t.db.select().from(registryLink).where(eq(registryLink.patientId, existing)))[0]
          ?.registryId === registryId,
    );
    expect(await rowsOf(registryId)).toEqual([]);
  });

  it('permessi: il collega non registra né scarta nell’archivio del titolare (403, nel registro); un assistito che non c’è: 404', async () => {
    const { candidateId } = await chooses('i');
    const reg = await post(`/api/anagrafe/nuovi/${candidateId}/registra`, 'collega');
    expect(reg.statusCode, reg.body).toBe(403);
    const skip = await post(`/api/anagrafe/nuovi/${candidateId}/non-registrare`, 'collega');
    expect(skip.statusCode, skip.body).toBe(403);
    const denied = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.userId, s.users.collega.id), eq(accessLog.outcome, 'negato')));
    expect(
      denied
        .filter((d) => (d.details as { nuovoAssistito?: string }).nuovoAssistito === candidateId)
        .map((d) => d.action),
    ).toEqual(expect.arrayContaining(['nuovo_paziente', 'nuovo_assistito_non_registrato']));
    expect(
      (
        await rowsOf(
          (
            await t.db
              .select()
              .from(registryNewPatient)
              .where(eq(registryNewPatient.id, candidateId))
          )[0]!.registryId,
        )
      )[0]!.status,
    ).toBe('da_registrare');
    const missing = await post(`/api/anagrafe/nuovi/00000000-0000-4000-8000-000000000000/registra`);
    expect(missing.statusCode).toBe(404);
  });

  it('due «Registra» insieme: un paziente solo', async () => {
    const { p, candidateId } = await chooses('j');
    const both = await Promise.all([
      post(`/api/anagrafe/nuovi/${candidateId}/registra`, 'titolare'),
      post(`/api/anagrafe/nuovi/${candidateId}/registra`, 'segreteria'),
    ]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const rows = await t.db.select().from(patient).where(eq(patient.fiscalCode, p.fiscalCode));
    expect(rows).toHaveLength(1);
    // Chi arriva secondo non passa dalla registrazione: il blocco lo ferma prima.
    const loser = both.find((r) => r.statusCode === 409)!;
    expect(['Già registrato', 'Registrazione già in corso: ricarica la pagina tra poco']).toContain(
      loser.json().errore,
    );
  });

  it('«Registra» e «Non registrare» insieme: «Non registrare» aspetta e trova l’assistito registrato (D232)', async () => {
    const { p, candidateId } = await chooses('r');
    const monitor = new pg.Client({ connectionString: t.url });
    await monitor.connect();
    // Un cancello all'ingresso del paziente: «Registra» ha già letto l'assistito e si ferma lì.
    const GATE = 4620232;
    const code = p.fiscalCode.replace(/[^A-Z0-9]/g, '');
    const waiting = async (kind: 'advisory' | 'any') =>
      (
        await monitor.query<{ n: number }>(
          kind === 'advisory'
            ? `select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted and objid = ${GATE} and database = (select oid from pg_database where datname = current_database())`
            : `select count(*)::int as n from pg_locks where not granted and locktype <> 'advisory' and (database is null or database = (select oid from pg_database where datname = current_database()))`,
        )
      ).rows[0]!.n;
    try {
      await monitor.query('select pg_advisory_lock($1)', [GATE]);
      await monitor.query(
        `create function cancello_registra() returns trigger language plpgsql as $$ begin
           perform pg_advisory_xact_lock_shared(${GATE});
           return new;
         end $$`,
      );
      await monitor.query(
        `create trigger cancello_registra before insert on patient for each row
           when (new.fiscal_code = '${code}') execute function cancello_registra()`,
      );
      const registering = post(`/api/anagrafe/nuovi/${candidateId}/registra`, 'titolare');
      await until(async () => (await waiting('advisory')) === 1);
      let refusedAt = 0;
      const refusing = post(`/api/anagrafe/nuovi/${candidateId}/non-registrare`, 'segreteria').then(
        (r) => {
          refusedAt = Date.now();
          return r;
        },
      );
      // «Non registrare» resta fermo sulla riga dell'assistito, finché «Registra» non finisce.
      await until(async () => (await waiting('any')) >= 1);
      await new Promise((r) => setTimeout(r, 200));
      expect(refusedAt).toBe(0);
      await monitor.query('select pg_advisory_unlock($1)', [GATE]);
      const [registered, refused] = await Promise.all([registering, refusing]);
      expect(registered.statusCode, registered.body).toBe(201);
      expect(refused.statusCode, refused.body).toBe(409);
      expect(refused.json().errore).toMatch(/^Non è più fra i nuovi assistiti/);
    } finally {
      await monitor.query('select pg_advisory_unlock_all()');
      await monitor.query('drop trigger if exists cancello_registra on patient');
      await monitor.query('drop function if exists cancello_registra()');
      await monitor.end();
    }
    const [c] = await t.db
      .select()
      .from(registryNewPatient)
      .where(eq(registryNewPatient.id, candidateId));
    expect(c!.status).toBe('registrato');
    // Nel registro nessun «non registrato» riuscito per questo assistito.
    const logged = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.action, 'nuovo_assistito_non_registrato'),
          eq(accessLog.outcome, 'riuscito'),
        ),
      );
    expect(
      logged.filter(
        (l) => (l.details as { nuovoAssistito?: string }).nuovoAssistito === candidateId,
      ),
    ).toEqual([]);
  });

  it('registrato a mano nel frattempo: «Registra» lo dice con il paziente, e l’assistito esce dall’elenco', async () => {
    const { p, candidateId } = await chooses('k');
    const manual = await post('/api/pazienti', 'titolare', {
      identita: {
        cognome: p.lastName,
        nome: p.firstName,
        sesso: p.sex,
        nascita: p.birthDate,
        luogoNascitaCodice: p.birthPlace.code,
        codiceFiscale: p.fiscalCode,
      },
    });
    expect(manual.statusCode, manual.body).toBe(201);
    const res = await post(`/api/anagrafe/nuovi/${candidateId}/registra`);
    expect(res.statusCode).toBe(409);
    expect(res.json().dettagli.paziente.id).toBe(manual.json().id);
    const [c] = await t.db
      .select()
      .from(registryNewPatient)
      .where(eq(registryNewPatient.id, candidateId));
    expect(c!.status).toBe('superato');
    // Il tentativo resta nel registro di quel paziente, anche se la transazione è tornata indietro.
    const tried = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.patientId, manual.json().id as string),
          eq(accessLog.action, 'nuovo_paziente'),
          eq(accessLog.outcome, 'negato'),
        ),
      );
    expect(tried.map((r) => (r.details as { motivo?: string }).motivo)).toEqual([
      'codice fiscale già registrato per questo paziente',
    ]);
  });

  it('AURA cambia il codice fiscale mentre si registra (D226): 409, si ricarica, e nessun paziente', async () => {
    const { p, candidateId } = await chooses('n');
    const changed = `${p.fiscalCode.slice(0, -1)}${p.fiscalCode.endsWith('A') ? 'B' : 'A'}`;
    // Il comune di nascita si cerca prima della transazione: in quel momento AURA corregge il codice.
    const lookup = vi
      .spyOn(ReferenceData.prototype, 'municipality')
      .mockImplementationOnce(async () => {
        await t.db
          .update(registryNewPatient)
          .set({ fiscalCode: changed })
          .where(eq(registryNewPatient.id, candidateId));
        return null;
      });
    try {
      const res = await post(`/api/anagrafe/nuovi/${candidateId}/registra`);
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json().errore).toBe('AURA ha cambiato il codice fiscale: ricarica la pagina');
      expect(lookup).toHaveBeenCalledTimes(1);
    } finally {
      lookup.mockRestore();
    }
    expect(
      await t.db
        .select()
        .from(patient)
        .where(inArray(patient.fiscalCode, [p.fiscalCode, changed])),
    ).toEqual([]);
    const [c] = await t.db
      .select()
      .from(registryNewPatient)
      .where(eq(registryNewPatient.id, candidateId));
    expect(c!.status).toBe('da_registrare');
  });

  it('una transazione sola (D226): se l’ultimo passo non riesce, il paziente non resta e l’assistito si registra dopo', async () => {
    const { p, candidateId } = await chooses('m');
    // Un guasto apposta all'ultimo passo: l'assistito che diventa «registrato».
    await t.pool.query(
      `create function guasto_di_prova() returns trigger language plpgsql as $$ begin raise exception 'guasto di prova'; end $$`,
    );
    await t.pool.query(
      `create trigger guasto_di_prova before update on registry_new_patient for each row when (new.status = 'registrato') execute function guasto_di_prova()`,
    );
    try {
      const failed = await post(`/api/anagrafe/nuovi/${candidateId}/registra`);
      expect(failed.statusCode, failed.body).toBe(500);
    } finally {
      await t.pool.query('drop trigger guasto_di_prova on registry_new_patient');
      await t.pool.query('drop function guasto_di_prova()');
    }
    expect(await t.db.select().from(patient).where(eq(patient.fiscalCode, p.fiscalCode))).toEqual(
      [],
    );
    const [c] = await t.db
      .select()
      .from(registryNewPatient)
      .where(eq(registryNewPatient.id, candidateId));
    expect(c!.status).toBe('da_registrare');
    const again = await post(`/api/anagrafe/nuovi/${candidateId}/registra`);
    expect(again.statusCode, again.body).toBe(201);
    expect(
      await t.db.select().from(patient).where(eq(patient.fiscalCode, p.fiscalCode)),
    ).toHaveLength(1);
  });

  it('«Nuovo paziente» e «Registra» nello stesso istante (D229): «Registra», arrivato dopo, dice il paziente, l’assistito esce dall’elenco e il rifiuto è nel registro', async () => {
    const { p, candidateId } = await chooses('o');
    const monitor = new pg.Client({ connectionString: t.url });
    await monitor.connect();
    let manual: Awaited<ReturnType<typeof post>>;
    let res: Awaited<ReturnType<typeof post>>;
    try {
      // Tutte e due passano il controllo del doppione; la segreteria scrive per prima.
      [manual, res] = (await inOrderAtTheGate(monitor, p.fiscalCode, [
        {
          userId: s.users.segreteria.id,
          send: () =>
            post('/api/pazienti', 'segreteria', {
              archivioId: s.archives.titolare,
              identita: {
                cognome: p.lastName,
                nome: p.firstName,
                sesso: p.sex,
                nascita: p.birthDate,
                luogoNascitaCodice: p.birthPlace.code,
                codiceFiscale: p.fiscalCode,
              },
            }),
        },
        {
          userId: s.users.titolare.id,
          send: () => post(`/api/anagrafe/nuovi/${candidateId}/registra`),
        },
      ])) as [typeof manual, typeof res];
    } finally {
      await monitor.end();
    }
    expect(manual.statusCode, manual.body).toBe(201);
    const id = manual.json<{ id: string }>().id;
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().dettagli.paziente.id).toBe(id);
    const [c] = await t.db
      .select()
      .from(registryNewPatient)
      .where(eq(registryNewPatient.id, candidateId));
    expect(c!.status).toBe('superato');
    expect(
      (await t.db.select().from(patient).where(eq(patient.fiscalCode, p.fiscalCode))).map(
        (r) => r.id,
      ),
    ).toEqual([id]);
    const tried = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.patientId, id),
          eq(accessLog.action, 'nuovo_paziente'),
          eq(accessLog.outcome, 'negato'),
        ),
      );
    expect(tried.map((r) => [r.userId, (r.details as { motivo?: string }).motivo])).toEqual([
      [s.users.titolare.id, 'codice fiscale già registrato per questo paziente'],
    ]);
  });

  it('«Non registrare» mentre AURA porta la scelta a un altro medico dello studio: non passa (D239)', async () => {
    const { candidateId } = await chooses('sposta');
    const holder = new pg.Client({ connectionString: t.url });
    await holder.connect();
    try {
      // Una notifica di AURA in corso tiene la riga dell'assistito: «Non registrare» ha già
      // controllato il permesso sull'archivio del titolare, e aspetta lì.
      await holder.query('begin');
      await holder.query('select 1 from registry_new_patient where id = $1 for update', [
        candidateId,
      ]);
      let done = false;
      const refusing = post(
        `/api/anagrafe/nuovi/${candidateId}/non-registrare`,
        'segreteria',
      ).finally(() => {
        done = true;
      });
      for (let i = 0; !done && i < 500; i++) {
        const { rows } = await holder.query<{ n: number }>(
          "select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
        );
        if (rows[0]!.n > 0) break;
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(done).toBe(false);
      // La scelta passa al collega: l'assistito è suo, nel suo archivio.
      await holder.query(
        'update registry_new_patient set archive_id = $1, doctor_user_id = $2 where id = $3',
        [s.archives.collega, s.users.collega.id, candidateId],
      );
      await holder.query('commit');
      const res = await refusing;
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json().errore).toMatch(/di questo medico/);
    } finally {
      await holder.query('rollback');
      await holder.end();
    }
    const [row] = await t.db
      .select()
      .from(registryNewPatient)
      .where(eq(registryNewPatient.id, candidateId));
    expect(row).toMatchObject({ status: 'da_registrare', archiveId: s.archives.collega });
  });
});
