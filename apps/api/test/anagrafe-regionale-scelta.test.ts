import { ASL_LIST } from '@mmg/domain';
import {
  SimulatedRegionalRegistry,
  type RegistryNames,
  type RegionalRegistry,
} from '@mmg/integrations';
import type { RegionalPackage } from '@mmg/regions';
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registryTimesOf } from '../src/config';
import {
  appUser,
  archive,
  doctorProfile,
  exemption,
  patient,
  registryChange,
  registryLink,
  registryNewPatient,
  registrySyncRun,
  studio,
} from '../src/db/schema';
import { regionalChoice, registryRegions } from '../src/regions/integrations';
import { studioRegion, studioRegionCode } from '../src/regions/region';
import {
  createRegistryService,
  NO_REGIONAL_REGISTRY,
  notInRegistry,
  type RegistryRuntime,
} from '../src/regional-registry/service';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * L'anagrafe regionale degli assistiti scelta dalla regione dello studio (D302), con un'anagrafe
 * inventata: la prova non scrive il nome di nessuna regione e non usa l'anagrafe di una regione vera.
 *
 * - le parole dell'anagrafe, con l'articolo e le preposizioni che vuole, nei messaggi, nei motivi
 *   e nelle pagine;
 * - una regione senza anagrafe: niente controlli, e la pagina dice perché;
 * - due studi in regioni diverse: le variazioni di un'anagrafe toccano solo gli studi che la usano;
 * - il controllo di ogni notte per regione, con l'ora dalla variabile del pacchetto.
 */

/** Un'anagrafe inventata, con l'articolo: «l'ARI», «nell'ARI», «dall'ARI». */
const ARI: RegistryNames = {
  name: 'ARI',
  the: 'l’ARI',
  in: 'nell’ARI',
  from: 'dall’ARI',
  with: 'con l’ARI',
  of: 'dell’ARI',
  on: 'sull’ARI',
};

/** Una regione dell'elenco nazionale senza pacchetto nel programma, diversa da quella dello studio. */
async function regionWithoutPackage(t: TestDatabase, studioId: string) {
  const own = await studioRegionCode(t.db, studioId);
  return ASL_LIST.find((a) => a.regionCode !== own)!.regionName;
}

async function profileOf(t: TestDatabase, patientId: string) {
  const [p] = await t.db.select().from(patient).where(eq(patient.id, patientId));
  return p!;
}

describe('anagrafe regionale con parole sue (D302)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let cookie: string;
  const registry = new SimulatedRegionalRegistry({ names: ARI, idPrefix: 'ARI' });

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { registry: { gateway: registry, names: ARI } });
    cookie = await login(s, 'titolare');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const call = (method: 'GET' | 'POST', url: string) =>
    s.app.inject({ method, url, headers: { cookie } });

  it('le pagine hanno il nome dell’anagrafe con le sue parole', async () => {
    const me = await call('GET', '/api/io');
    expect(me.statusCode, me.body).toBe(200);
    expect(me.json().anagrafeRegionale).toEqual({
      nome: 'ARI',
      il: 'l’ARI',
      in: 'nell’ARI',
      da: 'dall’ARI',
      con: 'con l’ARI',
      di: 'dell’ARI',
      su: 'sull’ARI',
    });
  });

  it('messaggi, motivi e variazioni con le parole dell’anagrafe; la provenienza è nazionale', async () => {
    const p = await profileOf(t, s.richPatient);
    // Nessun assistito con quel codice fiscale: il messaggio dice dove.
    const missing = await call('POST', `/api/pazienti/${s.richPatient}/anagrafe`);
    expect(missing.statusCode, missing.body).toBe(200);
    expect(missing.json()).toMatchObject({
      esito: 'non_trovato',
      messaggio: 'Nessun assistito nell’ARI con questo codice fiscale',
    });
    const id = registry.register({
      fiscalCode: p.fiscalCode,
      lastName: p.lastName,
      firstName: p.firstName,
      birthDate: p.birthDate,
      exemptions: [{ code: '048', prescriptionCode: null, validFrom: '2026-01-01', validTo: null }],
      choices: [],
    });
    expect(id).toMatch(/^ARI\d{9}$/);
    const synced = await call('POST', `/api/pazienti/${s.richPatient}/anagrafe`);
    expect(synced.json()).toMatchObject({ esito: 'aggiornato', variazioni: 1 });
    // Nei dati amministrativi la provenienza è nazionale: il nome lo mettono le pagine.
    const admin = await call('GET', `/api/pazienti/${s.richPatient}/amministrazione`);
    const row = admin
      .json<{ esenzioni: { codice: string; fonte: string; daAnagrafe: boolean }[] }>()
      .esenzioni.find((e) => e.codice === '048');
    expect(row).toMatchObject({ fonte: 'Anagrafe regionale', daAnagrafe: true });
    // Tolta nell'anagrafe: annullata nella cartella, con il motivo nelle parole dell'anagrafe.
    registry.removeExemption(id, '048', '2026-01-01');
    await call('POST', `/api/pazienti/${s.richPatient}/anagrafe`);
    const [gone] = await t.db
      .select()
      .from(exemption)
      .where(and(eq(exemption.patientId, s.richPatient), eq(exemption.code, '048')));
    expect(gone).toMatchObject({ source: 'registry', annulReason: notInRegistry(ARI) });
    expect(gone!.annulReason).toBe('Non c’è più nell’ARI');
    const described = await t.db
      .select({ description: registryChange.description })
      .from(registryChange)
      .where(eq(registryChange.patientId, s.richPatient));
    expect(described.map((d) => d.description)).toContain(
      'Esenzione 048 dal 01/01/2026, senza scadenza: non c’è più nell’ARI',
    );
  });

  it('stato del servizio: il nome dell’anagrafe, con «anagrafe regionale»', async () => {
    const res = await s.app.inject({
      method: 'GET',
      url: '/api/studio/servizio',
      headers: { cookie: await login(s, 'amministratore') },
    });
    expect(res.statusCode, res.body).toBe(200);
    const v = res.json<{
      collegamenti: { codice: string; nome: string }[];
      anagrafe: { nome: string | null; disponibile: boolean; motivo: string | null };
    }>();
    expect(v.collegamenti.find((c) => c.codice === 'anagrafe')?.nome).toBe(
      'ARI (anagrafe regionale)',
    );
    expect(v.anagrafe).toMatchObject({ nome: 'ARI', disponibile: true, motivo: null });
  });
});

describe('anagrafe regionale in una regione che non ce l’ha (D302)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    // Senza anagrafe data qui: quella del pacchetto della regione dello studio, se ce l'ha.
    s = await createScenario(t.db);
    cookie = await login(s, 'titolare');
    await t.db
      .update(studio)
      .set({ regionName: await regionWithoutPackage(t, s.studioId) })
      .where(eq(studio.id, s.studioId));
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('niente controllo: la pagina dice perché, e le parole sono quelle generiche', async () => {
    const me = await s.app.inject({ method: 'GET', url: '/api/io', headers: { cookie } });
    expect(me.json().anagrafeRegionale).toBeNull();
    const state = await s.app.inject({
      method: 'GET',
      url: `/api/pazienti/${s.richPatient}/anagrafe`,
      headers: { cookie },
    });
    expect(state.json()).toMatchObject({
      disponibile: false,
      motivo: NO_REGIONAL_REGISTRY,
      ambiente: null,
    });
    const sync = await s.app.inject({
      method: 'POST',
      url: `/api/pazienti/${s.richPatient}/anagrafe`,
      headers: { cookie },
    });
    expect(sync.statusCode).toBe(409);
    expect(sync.json().errore).toBe(NO_REGIONAL_REGISTRY);
    // Nessun collegamento scritto: il paziente non è stato cercato in nessuna anagrafe.
    expect(
      await t.db.select().from(registryLink).where(eq(registryLink.patientId, s.richPatient)),
    ).toEqual([]);
  });
});

describe('anagrafi di regioni diverse (D302)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let other: { studioId: string; patientId: string };
  let region: string;
  const registry = new SimulatedRegionalRegistry({ names: ARI });
  const runtime: RegistryRuntime = { gateway: registry, names: ARI };

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    region = (await studioRegion(t.db, s.studioId))!;
    // Un altro studio, in una regione senza anagrafe, con un paziente dallo stesso codice fiscale.
    const p = await profileOf(t, s.richPatient);
    const [st] = await t.db
      .insert(studio)
      .values({
        name: 'Studio di un’altra regione',
        regionName: await regionWithoutPackage(t, s.studioId),
      })
      .returning();
    // L'archivio dell'altro studio: basta per avere un paziente lì.
    const [archiveRow] = await t.db
      .insert(archive)
      .values({ studioId: st!.id, ownerUserId: s.users.titolare.id, name: 'Archivio altrove' })
      .returning();
    const [q] = await t.db
      .insert(patient)
      .values({
        studioId: st!.id,
        archiveId: archiveRow!.id,
        fiscalCode: p.fiscalCode,
        lastName: p.lastName,
        firstName: p.firstName,
        sex: p.sex,
        birthDate: p.birthDate,
        status: 'active',
      })
      .returning();
    other = { studioId: st!.id, patientId: q!.id };
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  /** Il servizio con l'anagrafe inventata solo per la regione dello studio dello scenario. */
  const service = () =>
    createRegistryService({
      db: t.db,
      registries: regionalChoice<RegistryRuntime>((pkg) => (pkg.key === region ? runtime : null)),
      regions: [region],
      environment: 'prova',
      now: s.clock.now,
    });

  it('una variazione notificata tocca solo gli studi che usano quell’anagrafe', async () => {
    const svc = service();
    const p = await profileOf(t, s.richPatient);
    const id = registry.register({
      fiscalCode: p.fiscalCode,
      lastName: p.lastName,
      firstName: p.firstName,
      birthDate: p.birthDate,
      exemptions: [],
      choices: [],
    });
    // Il paziente dello studio della regione si collega; quello dell'altra regione no.
    expect((await svc.syncPatient(s.richPatient, 'manuale')).outcome).toBe('aggiornato');
    expect(await svc.syncPatient(other.patientId, 'manuale')).toMatchObject({
      outcome: 'spento',
      message: NO_REGIONAL_REGISTRY,
    });
    const stop = svc.listen();
    try {
      registry.setExemption(id, {
        code: '013',
        prescriptionCode: null,
        validFrom: '2026-01-01',
        validTo: null,
      });
      for (let i = 0; i < 100; i++) {
        const rows = await t.db
          .select()
          .from(exemption)
          .where(and(eq(exemption.patientId, s.richPatient), isNull(exemption.annulledAt)));
        if (rows.some((e) => e.code === '013')) break;
        await new Promise((r) => setTimeout(r, 20));
      }
    } finally {
      stop();
    }
    const here = await t.db
      .select({ code: exemption.code })
      .from(exemption)
      .where(eq(exemption.patientId, s.richPatient));
    const there = await t.db
      .select({ code: exemption.code })
      .from(exemption)
      .where(eq(exemption.patientId, other.patientId));
    expect(here.map((e) => e.code)).toContain('013');
    expect(there).toEqual([]);
  });

  it('un nuovo assistito si propone solo negli studi che usano quell’anagrafe', async () => {
    const svc = service();
    // Un medico titolare nello studio dell'altra regione, con il suo archivio.
    const [elsewhere] = await t.db
      .insert(appUser)
      .values({
        studioId: other.studioId,
        username: 'medico-altra-regione',
        displayName: 'Medico di un’altra regione',
        passwordHash: 'x',
        roles: ['owner_doctor'],
      })
      .returning();
    await t.db
      .insert(doctorProfile)
      .values({ userId: elsewhere!.id, fiscalCode: 'LTRMDC70A01X000Z' });
    await t.db
      .insert(archive)
      .values({ studioId: other.studioId, ownerUserId: elsewhere!.id, name: 'Archivio altro' });
    // L'assistito ha una scelta valida per un medico di ognuno dei due studi: si propone solo nello
    // studio che usa quell'anagrafe.
    const [doc] = await t.db
      .select({ cf: doctorProfile.fiscalCode })
      .from(doctorProfile)
      .where(eq(doctorProfile.userId, s.users.collega.id));
    const choice = (doctorFiscalCode: string) => ({
      doctorFiscalCode,
      chosenOn: '2026-01-01',
      expiresOn: null,
      endedOn: null,
      endReason: null,
    });
    const id = registry.register({
      fiscalCode: 'RSSNTN80A01X000Y',
      lastName: 'NUOVO',
      firstName: 'ASSISTITO',
      birthDate: '1980-01-01',
      exemptions: [],
      choices: [choice(doc!.cf!), choice('LTRMDC70A01X000Z')],
    });
    await svc.discover(runtime, id);
    const rows = await t.db
      .select({ studioId: registryNewPatient.studioId })
      .from(registryNewPatient)
      .where(eq(registryNewPatient.registryId, id));
    expect(rows).toEqual([{ studioId: s.studioId }]);
  });

  it('il controllo di ogni notte è della sua regione, e lo studio vede l’ultimo della sua', async () => {
    const svc = service();
    const run = await svc.syncAll('notte', region);
    expect(run.region).toBe(region);
    expect(run.patients).toBeGreaterThan(0);
    const [stored] = await t.db
      .select()
      .from(registrySyncRun)
      .where(eq(registrySyncRun.id, run.id));
    expect(stored!.region).toBe(region);
    // Lo studio della regione lo vede; quello dell'altra regione no: per lui non c'è un giro.
    expect((await svc.lastRunForStudio(s.studioId))?.startedAt).toEqual(run.startedAt);
    expect(await svc.lastRunForStudio(other.studioId)).toBeNull();
    // Per l'orologio della notte vale l'ultimo giro della regione.
    expect((await svc.lastRun(region))?.id).toBe(run.id);
    // Senza regione, il giro è di tutte quelle con un'anagrafe; per una regione senza, lo dice.
    s.clock.advance(60_000);
    const none = await createRegistryService({
      db: t.db,
      registries: regionalChoice<RegistryRuntime>(() => null),
      regions: [],
      environment: 'prova',
      now: s.clock.now,
    }).syncAll('notte');
    expect(none).toMatchObject({ patients: 0, message: NO_REGIONAL_REGISTRY, region: null });
    // Un giro di tutte le regioni, come quelli di prima del D302, vale anche per la regione:
    // l'orologio non lo rifà al primo avvio. Il giro di un'altra regione no.
    expect((await svc.lastRun(region))?.id).toBe(none.id);
    s.clock.advance(60_000);
    const elsewhere = await svc.syncAll('notte', 'regione-senza-anagrafe');
    expect((await svc.lastRun(region))?.id).toBe(none.id);
    expect((await svc.lastRun('regione-senza-anagrafe'))?.id).toBe(elsewhere.id);
  });

  it('le regioni con l’anagrafe sono quelle dei pacchetti che la danno', () => {
    expect(registryRegions()).toContain(region);
  });
});

describe('ora del controllo di ogni notte dalla variabile del pacchetto (D302)', () => {
  const pkg = (variable: string): RegionalPackage => ({
    key: 'inventata',
    regionCode: '999',
    name: 'Regione inventata',
    parts: [],
    asl: [],
    terms: [],
    integrations: {
      registry: {
        names: ARI,
        nightRunVariable: variable,
        gateway: () => new SimulatedRegionalRegistry({ names: ARI }),
      } satisfies RegionalRegistry,
    },
  });

  it('l’ora per regione; vuota, niente giro; sbagliata, l’avvio si ferma con il nome della variabile', () => {
    expect(registryTimesOf({ ANAGRAFE_INVENTATA: '02:30' }, [pkg('ANAGRAFE_INVENTATA')])).toEqual({
      inventata: '02:30',
    });
    expect(registryTimesOf({ ANAGRAFE_INVENTATA: ' ' }, [pkg('ANAGRAFE_INVENTATA')])).toEqual({});
    expect(() =>
      registryTimesOf({ ANAGRAFE_INVENTATA: '25:00' }, [pkg('ANAGRAFE_INVENTATA')]),
    ).toThrow(/^ANAGRAFE_INVENTATA=25:00: Ora non valida/);
  });
});
