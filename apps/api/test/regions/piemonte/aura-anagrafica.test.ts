import { AURA_NAMES, SimulatedAura } from '@mmg/regions/piemonte';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRegistryService } from '../../../src/regional-registry/service';
import {
  accessLog,
  registryChange,
  doctorProfile,
  exemption,
  patient,
} from '../../../src/db/schema';
import { studioDate } from '../../../src/prescriptions/rules-check';
import { registryChoice, registryRegions } from '../../../src/regions/integrations';
import { createScenario, login, type Scenario } from '../../helpers/scenario';
import { createTestDatabase, type TestDatabase } from '../../helpers/test-db';

/**
 * Risposte della fermata dopo l'unione della #11 (D198): il paziente passa a «revocato» da solo
 * quando AURA dice che la scelta del titolare dell'archivio è cessata, e torna in carico con una
 * scelta nuova; l'anagrafica di AURA si vede come differenze da confermare, e il decesso si
 * segnala in Oggi.
 */
describe('AURA: revoca e anagrafica da confermare (D198)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let cookie: string;
  let registryId: string;
  let ownerCf: string;
  let colleagueCf: string;
  const aura = new SimulatedAura();

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { registry: { gateway: aura, names: AURA_NAMES } });
    cookie = await login(s, 'titolare');
    const cf = async (userId: string) =>
      (
        await t.db
          .select({ cf: doctorProfile.fiscalCode })
          .from(doctorProfile)
          .where(eq(doctorProfile.userId, userId))
      )[0]!.cf!;
    ownerCf = await cf(s.users.titolare.id);
    colleagueCf = await cf(s.users.collega.id);
    // Lo stato del paziente di esempio cambia da uno scenario all'altro: qui parte in carico.
    await t.db
      .update(patient)
      .set({ status: 'active', deceasedOn: null, deathCauseIcd: null })
      .where(eq(patient.id, s.richPatient));
    const [rich] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    registryId = aura.register({
      fiscalCode: rich!.fiscalCode,
      lastName: rich!.lastName,
      firstName: rich!.firstName,
      birthDate: rich!.birthDate,
      exemptions: [],
      choices: [
        {
          doctorFiscalCode: ownerCf,
          chosenOn: '2024-03-01',
          expiresOn: null,
          endedOn: null,
          endReason: null,
        },
      ],
    });
    const res = await post(`/api/pazienti/${s.richPatient}/anagrafe`);
    expect(res.json()).toMatchObject({ esito: 'aggiornato' });
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const post = (url: string, payload?: object, who = cookie) =>
    s.app.inject({
      method: 'POST',
      url,
      headers: { cookie: who },
      ...(payload ? { payload } : {}),
    });
  const state = async () =>
    (
      await s.app.inject({
        method: 'GET',
        url: `/api/pazienti/${s.richPatient}/anagrafe`,
        headers: { cookie },
      })
    ).json<{ differenze: { campo: string; nellaCartella: string | null; inAnagrafe: string }[] }>();
  const rich = async () =>
    (await t.db.select().from(patient).where(eq(patient.id, s.richPatient)))[0]!;
  const daysAgo = (n: number) => studioDate(new Date(s.clock.now().getTime() - n * 86_400_000));
  /** Le notifiche arrivano senza aspettare la risposta: si aspetta che siano applicate. */
  async function until(check: () => Promise<boolean>) {
    for (let i = 0; i < 100; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('La variazione di AURA non è arrivata');
  }
  const statusChanges = async () =>
    (
      await t.db
        .select()
        .from(registryChange)
        .where(and(eq(registryChange.patientId, s.richPatient), eq(registryChange.kind, 'stato')))
    ).map((c) => c.description);

  it('la scelta di un altro medico cessata non cambia lo stato', async () => {
    aura.setChoice(registryId, {
      doctorFiscalCode: colleagueCf,
      chosenOn: '2020-01-01',
      expiresOn: null,
      endedOn: daysAgo(30),
      endReason: 'revoca',
    });
    // Si aspetta la scelta del collega: quella del titolare c'era già.
    await until(async () =>
      (
        await t.db.select().from(registryChange).where(eq(registryChange.patientId, s.richPatient))
      ).some((c) => c.kind === 'scelta' && c.description.includes('01/01/2020')),
    );
    expect((await rich()).status).toBe('active');

    // Un altro paziente dell'archivio, con in AURA solo la scelta cessata del collega: in carico.
    const otherId = s.patients.titolare[1]!;
    await t.db
      .update(patient)
      .set({ status: 'active', deceasedOn: null, deathCauseIcd: null })
      .where(eq(patient.id, otherId));
    const [other] = await t.db.select().from(patient).where(eq(patient.id, otherId));
    aura.register({
      fiscalCode: other!.fiscalCode,
      lastName: other!.lastName,
      firstName: other!.firstName,
      birthDate: other!.birthDate,
      exemptions: [],
      choices: [
        {
          doctorFiscalCode: colleagueCf,
          chosenOn: '2020-01-01',
          expiresOn: null,
          endedOn: daysAgo(30),
          endReason: 'revoca',
        },
      ],
    });
    expect((await post(`/api/pazienti/${otherId}/anagrafe`)).json()).toMatchObject({
      esito: 'aggiornato',
      variazioni: 1,
    });
    expect((await t.db.select().from(patient).where(eq(patient.id, otherId)))[0]!.status).toBe(
      'active',
    );
  });

  it('scelta del titolare cessata in AURA: il paziente è revocato da solo, e torna con una scelta nuova', async () => {
    aura.setChoice(registryId, {
      doctorFiscalCode: ownerCf,
      chosenOn: '2024-03-01',
      expiresOn: null,
      endedOn: daysAgo(4),
      endReason: 'revoca',
    });
    await until(async () => (await rich()).status === 'revoked');
    expect(await statusChanges()).toEqual([
      expect.stringMatching(/^Paziente revocato: Scelta di .+ cessata il .+ \(revoca\)$/),
    ]);
    // Torna dallo stesso medico: di nuovo in carico, da solo.
    aura.setChoice(registryId, {
      doctorFiscalCode: ownerCf,
      chosenOn: daysAgo(1),
      expiresOn: null,
      endedOn: null,
      endReason: null,
    });
    await until(async () => (await rich()).status === 'active');
    expect(await statusChanges()).toHaveLength(2);
    expect((await statusChanges())[1]).toMatch(/^Paziente di nuovo in carico: Scelta di /);
  });

  /** Cessa in AURA le scelte del titolare: quella di partenza e quella della prova di prima. */
  const endOwnerChoices = (expiresOn: string | null) => {
    for (const chosenOn of ['2024-03-01', daysAgo(1)])
      aura.setChoice(registryId, {
        doctorFiscalCode: ownerCf,
        chosenOn,
        expiresOn,
        endedOn: daysAgo(2),
        endReason: 'revoca',
      });
  };

  it('temporaneo con la scelta del titolare cessata: revocato da solo, come chi è in carico (D260); con una scelta in scadenza torna temporaneo', async () => {
    await t.db.update(patient).set({ status: 'temporary' }).where(eq(patient.id, s.richPatient));
    const before = (await statusChanges()).length;
    endOwnerChoices(daysAgo(-60));
    await until(async () => (await rich()).status === 'revoked');
    expect((await statusChanges()).slice(before)).toEqual([
      expect.stringMatching(/^Paziente revocato: Scelta di .+ cessata il .+ \(revoca\)$/),
    ]);
    // Una scelta nuova con la scadenza: torna temporaneo, come alla registrazione da AURA (D199).
    aura.setChoice(registryId, {
      doctorFiscalCode: ownerCf,
      chosenOn: daysAgo(0),
      expiresOn: daysAgo(-90),
      endedOn: null,
      endReason: null,
    });
    await until(async () => (await rich()).status === 'temporary');
    expect((await statusChanges()).slice(before)).toEqual([
      expect.stringMatching(/^Paziente revocato: /),
      expect.stringMatching(/^Paziente di nuovo temporaneo: Scelta di .+, in scadenza il /),
    ]);
    // Come prima, per le prove che seguono: in carico, con una scelta senza scadenza.
    aura.setChoice(registryId, {
      doctorFiscalCode: ownerCf,
      chosenOn: daysAgo(0),
      expiresOn: null,
      endedOn: null,
      endReason: null,
    });
    expect((await post(`/api/pazienti/${s.richPatient}/anagrafe`)).json()).toMatchObject({
      esito: 'aggiornato',
    });
    await t.db.update(patient).set({ status: 'active' }).where(eq(patient.id, s.richPatient));
  });

  it('temporaneo con la scelta solo scaduta, non cessata: resta temporaneo (alla ricetta avvisa la R20)', async () => {
    await t.db.update(patient).set({ status: 'temporary' }).where(eq(patient.id, s.richPatient));
    const before = (await statusChanges()).length;
    // La scelta della prova di prima cessa; resta una scelta temporanea scaduta tre giorni fa.
    aura.setChoice(registryId, {
      doctorFiscalCode: ownerCf,
      chosenOn: daysAgo(0),
      expiresOn: null,
      endedOn: daysAgo(0),
      endReason: 'revoca',
    });
    aura.setChoice(registryId, {
      doctorFiscalCode: ownerCf,
      chosenOn: daysAgo(100),
      expiresOn: daysAgo(3),
      endedOn: null,
      endReason: null,
    });
    expect((await post(`/api/pazienti/${s.richPatient}/anagrafe`)).json()).toMatchObject({
      esito: 'aggiornato',
    });
    expect((await rich()).status).toBe('temporary');
    expect((await statusChanges()).slice(before)).toEqual([]);
    // Come prima, per le prove che seguono.
    aura.setChoice(registryId, {
      doctorFiscalCode: ownerCf,
      chosenOn: daysAgo(0),
      expiresOn: null,
      endedOn: null,
      endReason: null,
    });
    expect((await post(`/api/pazienti/${s.richPatient}/anagrafe`)).json()).toMatchObject({
      esito: 'aggiornato',
    });
    await t.db.update(patient).set({ status: 'active' }).where(eq(patient.id, s.richPatient));
  });

  it('anagrafica diversa in AURA: si vede come differenza e non entra da sola', async () => {
    const before = await rich();
    expect(before.residenceProvince).toBeTruthy();
    aura.setDemographics(registryId, {
      asl: 'ASL TO5',
      residenceTown: 'MONCALIERI',
      // Lo stesso indirizzo, scritto in un altro modo: non è una differenza.
      residenceStreet: `  ${(before.residenceStreet ?? '').toUpperCase()}  `,
      // Un campo vuoto in AURA non propone di svuotare quello della cartella.
      residenceProvince: '   ',
    });
    await until(async () => (await state()).differenze.length > 0);
    const diffs = (await state()).differenze;
    expect(diffs.map((d) => [d.campo, d.inAnagrafe])).toEqual([
      ['residenzaComune', 'MONCALIERI'],
      ['asl', 'ASL TO5'],
    ]);
    expect(await rich()).toMatchObject({ asl: before.asl, residenceTown: before.residenceTown });
    const [arrived] = await t.db
      .select()
      .from(registryChange)
      .where(
        and(eq(registryChange.patientId, s.richPatient), eq(registryChange.kind, 'anagrafica')),
      );
    expect(arrived!.description).toMatch(/da confermare: .*«MONCALIERI».*«ASL TO5»/);
  });

  it('usare il dato di AURA: con i controlli del pannello e il registro; un valore vecchio no', async () => {
    const stale = await post(`/api/pazienti/${s.richPatient}/anagrafe/differenze`, {
      scelte: [{ campo: 'asl', inAnagrafe: 'ASL TO1', usa: true }],
    });
    expect(stale.statusCode).toBe(409);
    const res = await post(
      `/api/pazienti/${s.richPatient}/anagrafe/differenze`,
      { scelte: [{ campo: 'asl', inAnagrafe: 'ASL TO5', usa: true }] },
      await login(s, 'segreteria'),
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ campi: ['asl'], nonUsati: [] });
    expect((await rich()).asl).toBe('ASL TO5');
    expect((await state()).differenze.map((d) => d.campo)).toEqual(['residenzaComune']);
    const logged = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.patientId, s.richPatient),
          eq(accessLog.action, 'modifica_dati_amministrativi'),
          eq(accessLog.outcome, 'riuscito'),
        ),
      );
    expect(logged.at(-1)!.details).toMatchObject({ campi: ['asl'], fonte: 'AURA' });
  });

  it('non usare un dato: non si ripropone, finché AURA non ne manda un altro', async () => {
    const res = await post(`/api/pazienti/${s.richPatient}/anagrafe/differenze`, {
      scelte: [{ campo: 'residenzaComune', inAnagrafe: 'MONCALIERI', usa: false }],
    });
    expect(res.json()).toMatchObject({ campi: [], nonUsati: ['residenzaComune'] });
    expect((await state()).differenze).toEqual([]);
    expect((await rich()).residenceTown).not.toBe('MONCALIERI');
    aura.setDemographics(registryId, { residenceTown: 'TRUFFARELLO' });
    await until(async () => (await state()).differenze.length > 0);
    expect((await state()).differenze.map((d) => [d.campo, d.inAnagrafe])).toEqual([
      ['residenzaComune', 'TRUFFARELLO'],
    ]);
  });

  it('solo chi scrive nell’archivio conferma le differenze', async () => {
    for (const who of ['collega', 'amministratore'] as const) {
      const res = await post(
        `/api/pazienti/${s.richPatient}/anagrafe/differenze`,
        { scelte: [{ campo: 'residenzaComune', inAnagrafe: 'TRUFFARELLO', usa: true }] },
        await login(s, who),
      );
      expect(res.statusCode, who).toBe(403);
    }
    expect((await rich()).residenceTown).not.toBe('TRUFFARELLO');
  });

  it('decesso: segnalato in Oggi, confermato dal pannello con i suoi controlli', async () => {
    const tomorrow = studioDate(new Date(s.clock.now().getTime() + 86_400_000));
    aura.setDemographics(registryId, { deceasedOn: tomorrow });
    await until(async () => (await state()).differenze.some((d) => d.campo === 'decesso'));
    const future = await post(`/api/pazienti/${s.richPatient}/anagrafe/differenze`, {
      scelte: [{ campo: 'decesso', inAnagrafe: tomorrow, usa: true }],
    });
    expect(future.statusCode).toBe(400);
    expect((await rich()).status).toBe('active');

    const died = daysAgo(2);
    aura.setDemographics(registryId, { deceasedOn: died });
    await until(async () =>
      (await state()).differenze.some((d) => d.campo === 'decesso' && d.inAnagrafe === died),
    );
    const today = (
      await s.app.inject({ method: 'GET', url: '/api/anagrafe/variazioni', headers: { cookie } })
    ).json<{ daConfermare: { paziente: { id: string }; decesso: string | null }[] }>();
    expect(today.daConfermare[0]).toMatchObject({
      paziente: { id: s.richPatient },
      decesso: died,
    });
    // Chi non vede il paziente non lo vede nemmeno qui.
    const other = (
      await s.app.inject({
        method: 'GET',
        url: '/api/anagrafe/variazioni',
        headers: { cookie: await login(s, 'collega') },
      })
    ).json<{ daConfermare: unknown[] }>();
    expect(other.daConfermare).toEqual([]);

    const res = await post(`/api/pazienti/${s.richPatient}/anagrafe/differenze`, {
      scelte: [{ campo: 'decesso', inAnagrafe: died, usa: true }],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await rich()).toMatchObject({ status: 'deceased', deceasedOn: died });
    expect((await state()).differenze.some((d) => d.campo === 'decesso')).toBe(false);
  });

  it('un paziente deceduto non torna «in carico» né «revocato» per AURA', async () => {
    aura.setChoice(registryId, {
      doctorFiscalCode: ownerCf,
      chosenOn: daysAgo(1),
      expiresOn: null,
      endedOn: daysAgo(0),
      endReason: 'decesso',
    });
    await until(async () =>
      (
        await t.db.select().from(registryChange).where(eq(registryChange.patientId, s.richPatient))
      ).some((c) => c.description.includes('(decesso)')),
    );
    expect((await rich()).status).toBe('deceased');
  });
});

/** Un'anagrafe che non manda notifiche: le variazioni si vedono solo con il giro di notte. */
class SilentAura extends SimulatedAura {
  override onNotification(): () => void {
    return () => undefined;
  }
}

describe('AURA di notte: anche i revocati collegati, per tornare in carico (D198)', () => {
  it('revocato da un giro, di nuovo in carico dal giro dopo', async () => {
    const t = await createTestDatabase();
    const aura = new SilentAura();
    const s = await createScenario(t.db, {}, { registry: { gateway: aura, names: AURA_NAMES } });
    try {
      await t.db
        .update(patient)
        .set({ status: 'active', deceasedOn: null, deathCauseIcd: null })
        .where(eq(patient.id, s.richPatient));
      const [p] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
      const [doc] = await t.db
        .select({ cf: doctorProfile.fiscalCode })
        .from(doctorProfile)
        .where(eq(doctorProfile.userId, s.users.titolare.id));
      const day = (n: number) => studioDate(new Date(s.clock.now().getTime() - n * 86_400_000));
      const registryId = aura.register({
        fiscalCode: p!.fiscalCode,
        lastName: p!.lastName,
        firstName: p!.firstName,
        birthDate: p!.birthDate,
        exemptions: [],
        choices: [
          {
            doctorFiscalCode: doc!.cf!,
            chosenOn: '2024-03-01',
            expiresOn: null,
            endedOn: day(3),
            endReason: 'revoca',
          },
        ],
      });
      const service = createRegistryService({
        db: t.db,
        registries: registryChoice({ gateway: aura, names: AURA_NAMES }),
        regions: registryRegions(),
        environment: 'prova',
        now: s.clock.now,
      });
      await service.syncAll('notte');
      const status = async () =>
        (await t.db.select().from(patient).where(eq(patient.id, s.richPatient)))[0]!.status;
      expect(await status()).toBe('revoked');
      aura.setChoice(registryId, {
        doctorFiscalCode: doc!.cf!,
        chosenOn: day(1),
        expiresOn: null,
        endedOn: null,
        endReason: null,
      });
      await service.syncAll('notte');
      expect(await status()).toBe('active');
    } finally {
      await s.app.close();
      await t.drop();
    }
  });
});

/** Un'anagrafe lenta a rispondere: i controlli insieme si sovrappongono davvero. */
class SlowAura extends SilentAura {
  override async getProfile(registryId: string) {
    await new Promise((r) => setTimeout(r, 50));
    return super.getProfile(registryId);
  }
}

describe('AURA: un controllo alla volta per paziente (D198)', () => {
  it('tre controlli insieme: la stessa esenzione entra una volta sola', async () => {
    const t = await createTestDatabase();
    const aura = new SlowAura();
    const s = await createScenario(t.db, {}, { registry: { gateway: aura, names: AURA_NAMES } });
    try {
      await t.db
        .update(patient)
        .set({ status: 'active', deceasedOn: null, deathCauseIcd: null })
        .where(eq(patient.id, s.richPatient));
      const [p] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
      aura.register({
        fiscalCode: p!.fiscalCode,
        lastName: p!.lastName,
        firstName: p!.firstName,
        birthDate: p!.birthDate,
        exemptions: [
          { code: '013', prescriptionCode: null, validFrom: '2025-01-01', validTo: null },
        ],
        choices: [],
      });
      const service = createRegistryService({
        db: t.db,
        registries: registryChoice({ gateway: aura, names: AURA_NAMES }),
        regions: registryRegions(),
        environment: 'prova',
        now: s.clock.now,
      });
      const results = await Promise.all(
        [1, 2, 3].map(() => service.syncPatient(s.richPatient, 'notifica')),
      );
      expect(results.map((r) => r.outcome)).toEqual(['aggiornato', 'aggiornato', 'aggiornato']);
      expect(results.map((r) => r.changes).sort()).toEqual([0, 0, 1]);
      const rows = await t.db
        .select()
        .from(exemption)
        .where(and(eq(exemption.patientId, s.richPatient), eq(exemption.source, 'registry')));
      expect(rows).toHaveLength(1);
      expect(
        await t.db.select().from(registryChange).where(eq(registryChange.patientId, s.richPatient)),
      ).toHaveLength(1);
    } finally {
      await s.app.close();
      await t.drop();
    }
  });
});
