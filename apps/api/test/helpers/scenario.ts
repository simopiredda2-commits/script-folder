import { randomBytes, randomUUID } from 'node:crypto';
import {
  AGE_OF_MAJORITY,
  ASL_LIST,
  ageAt,
  buildFiscalCode,
  healthUnitsOfRegion,
  type Role,
} from '@mmg/domain';
import { generatePatients } from '@mmg/fixtures';
import { REGIONAL_PACKAGES } from '@mmg/regions';
import { SimulatedSecondFactor } from '@mmg/integrations';
import {
  regionalCredentialRuntime,
  regionalCredentials,
  regionalSecondFactor,
} from './regional-gateway';
import type { FastifyInstance } from 'fastify';
import { buildApp, type AppDeps } from '../../src/app';
import {
  createCredentialService,
  storeCredentials,
  storeSession,
} from '../../src/credentials/service';
import { studioDate } from '../../src/prescriptions/rules-check';
import type { Database } from '../../src/db/client';
import {
  allergyDetail,
  appUser,
  archive,
  archiveGrant,
  archiveSecretary,
  clinicalEntry,
  diaryDetail,
  doctorProfile,
  exemption,
  fseSetting,
  patient,
  prescription,
  sickLeaveCertificate,
  workInjuryCertificate,
  occupationalDiseaseCertificate,
  infectiousDiseaseReport,
  disabilityCertificate,
  ss3Certificate,
  deathCertificate,
  prescriptionLine,
  problemDetail,
  studio,
  therapy,
} from '../../src/db/schema';
import { withActor } from '../../src/db/tx';
import { base32Decode } from '../../src/security/base32';
import { hashPassword } from '../../src/security/password';
import { totp } from '../../src/security/totp';

/** Orologio delle prove: parte da adesso, o dall'istante dato, e si sposta a mano. */
export class Clock {
  private t: number;
  constructor(start: Date = new Date()) {
    this.t = start.getTime();
  }
  now = () => new Date(this.t);
  advance(ms: number) {
    this.t += ms;
  }
}

export const PASSWORD = 'password-di-prova-lunga';

/**
 * La regione degli studi delle prove: quella del primo pacchetto regionale, scritta come la scrive
 * l'amministratore. Le prove del ciclo della ricetta prendono da qui il simulatore della regione,
 * senza nominarla (D300).
 */
export const SCENARIO_REGION = ASL_LIST.find(
  (a) => a.regionCode === REGIONAL_PACKAGES[0]!.regionCode,
)!.regionName;

/**
 * Il codice ASL dei medici degli studi delle prove (D267): un'azienda dell'elenco del Ministero per
 * la regione dello scenario, l'ultima dell'elenco.
 */
export const SCENARIO_ASL = healthUnitsOfRegion(SCENARIO_REGION)!.at(-1)!.code;

export interface ScenarioUser {
  id: string;
  username: string;
  roles: Role[];
}

export interface Scenario {
  db: Database;
  app: FastifyInstance;
  clock: Clock;
  studioId: string;
  users: Record<
    'titolare' | 'collega' | 'segreteria' | 'sostituto' | 'amministratore',
    ScenarioUser
  >;
  archives: { titolare: string; collega: string };
  patients: { titolare: string[]; collega: string[] };
  /** Paziente del titolare con diario, allergia, problema, terapia normale e riservata. */
  richPatient: string;
  /** Bozza di ricetta del paziente ricco. */
  draftPrescription: string;
  /** Bozza di certificato di malattia del paziente ricco. */
  draftCertificate: string;
  /** Bozza di certificato di infortunio all'INAIL del paziente ricco, del titolare (D318). */
  draftWorkInjury: string;
  /** Bozza di certificato di malattia professionale del paziente ricco, del titolare (D320). */
  draftOccupationalDisease: string;
  /** Una bozza di segnalazione di malattia infettiva del titolare sul paziente ricco (D426). */
  draftInfectiousDisease: string;
  /** Una bozza vuota di certificato medico introduttivo del titolare sul paziente ricco (D427). */
  draftDisabilityCertificate: string;
  /** Una bozza vuota di certificato medico mod. SS3 del titolare sul paziente ricco (D428). */
  draftSs3Certificate: string;
  /** Una bozza vuota di scheda di morte dell'ISTAT del titolare sul paziente ricco (D430). */
  draftDeathCertificate: string;
  /** Codici TOTP: il segreto di ogni utente dopo l'attivazione. */
  secrets: Map<string, Buffer>;
  /** Chiave dell'applicazione delle prove (credenziali cifrate). */
  encryptionKey: Buffer;
  /** Simulatori del secondo fattore (D102). */
  secondFactor: NonNullable<AppDeps['secondFactor']>;
}

/**
 * Studio di gruppo inventato: due titolari con archivi separati, segreteria condivisa,
 * un sostituto (autorizzato sull'archivio del titolare da ieri a domani), un amministratore.
 */
export async function createScenario(
  db: Database,
  settings: Partial<typeof studio.$inferInsert> = {},
  appOptions: Pick<
    AppDeps,
    | 'gateways'
    | 'logger'
    | 'preSendChecks'
    | 'reminderSender'
    | 'sendTimeoutMs'
    | 'buildPromemoria'
    | 'secondFactor'
    | 'sickLeaveGateway'
    | 'regional'
    | 'regionalCredentials'
    | 'fse'
    | 'loginSources'
    | 'registry'
    | 'registryTimes'
    | 'ppipPortal'
    | 'integratedCarePortal'
    | 'contextCalls'
    | 'dpcm'
    | 'fseQueue'
    | 'ready'
    | 'chat'
  > & {
    /** Aggiornamento delle banche dati (D156), costruito con l'orologio della prova. */
    referenceUpdates?: (now: () => Date) => NonNullable<AppDeps['referenceUpdates']>;
    /** Il servizio dei gestionali dell'INAIL (D319), costruito con l'orologio della prova. */
    inail?: (now: () => Date) => NonNullable<AppDeps['inail']>;
    /**
     * Da dove parte l'orologio del servizio. Le prove che preparano dati «di oggi» e li guardano
     * più tardi passano `middayOf(new Date())` e usano lo stesso istante: a mezzogiorno, i minuti
     * che l'orologio avanza (accessi con il codice, sessioni) non cambiano la data, nemmeno se il
     * giro passa dalla mezzanotte.
     */
    clockAt?: Date;
    /** «prova» per difetto; «produzione» per le prove di ciò che lì cambia (D232). */
    environment?: 'prova' | 'produzione';
    /** L'interfaccia costruita, servita dal servizio come in produzione (D407). */
    webDir?: string;
  } = {},
): Promise<Scenario> {
  const clock = new Clock(appOptions.clockAt);
  const encryptionKey = randomBytes(32);
  // Il secondo fattore del Sistema TS e quello della regione degli studi, dal suo pacchetto (D301).
  const secondFactor = appOptions.secondFactor ?? {
    sistema_ts: new SimulatedSecondFactor('sistema_ts', { now: clock.now }),
    regional: regionalSecondFactor(clock.now),
  };
  const [st] = await db
    .insert(studio)
    .values({
      name: 'Studio associato di prova',
      kind: 'group',
      regionName: SCENARIO_REGION,
      // Indirizzo e telefono inventati (D12): la ricetta bianca li vuole (D447).
      address: 'Via di Prova 1',
      postalCode: '00000',
      municipality: 'Comune di prova',
      province: 'TO',
      phone: '000 0000000',
      // Lo studio di prova compila la scheda di morte (D434): ne ha già una bozza qui sotto.
      deathCertificates: true,
      ...settings,
    })
    .returning();
  const studioId = st!.id;
  // Impostazioni del Fascicolo di prova: OID dell'arco 2.999, riservato agli esempi (tappa 11).
  await db.insert(fseSetting).values({
    studioId,
    documentIdRoot: '2.999.10.1',
    repositoryId: '2.999.10.2',
    submissionIdRoot: '2.999.10.3',
    custodianIdRoot: '2.999.10.4',
    custodianIdExtension: 'CUSTODE-PROVA',
    custodianName: 'Custode di prova',
    custodianStreet: 'Via del Custode 1',
    custodianCity: 'Comune di prova',
    custodianIstatCode: '999999',
    custodianProvince: 'XX',
    locality: 'STUDIO DI PROVA^^^^^&2.999.10.5&ISO^^^^000001',
    clinicalActivity: 'ERP',
    administrativeRequest: 'SSN',
  });
  const passwordHash = await hashPassword(PASSWORD);
  const suffix = randomBytes(3).toString('hex');

  const mk = async (key: string, displayName: string, roles: Role[]) => {
    const username = `${key}-${suffix}`;
    const [u] = await db
      .insert(appUser)
      .values({ studioId, username, displayName, passwordHash, roles })
      .returning();
    return { id: u!.id, username, roles };
  };
  const users = {
    titolare: await mk('titolare', 'Dott.ssa Elena Marchi', ['owner_doctor']),
    collega: await mk('collega', 'Dott. Paolo Serra', ['owner_doctor']),
    segreteria: await mk('segreteria', 'Lucia Bassi', ['secretary']),
    sostituto: await mk('sostituto', 'Dott. Marco Fiore', ['substitute_doctor']),
    amministratore: await mk('amministratore', 'Andrea Conti', ['administrator']),
  };
  // Codici fiscali inventati: luogo di nascita con la X, che nessun comune ha (D12).
  const doctorCf = (surname: string, name: string, sex: 'M' | 'F') =>
    buildFiscalCode({ surname, name, birthDate: '1970-01-01', sex, placeCode: 'X001' });
  await db.insert(doctorProfile).values([
    {
      userId: users.titolare.id,
      regionalCode: 'MMG-PROVA-1',
      // Dati della ricetta bianca, inventati (D447).
      orderNumber: 'ALBO-PROVA-1',
      tsSpecialization: 'F',
      asl: 'ASL di prova',
      // Codice ASL dell'elenco del Ministero (D267): entra nel client_id e in X-Gestionale (D266).
      aslCode: SCENARIO_ASL,
      fiscalCode: doctorCf('Marchi', 'Elena', 'F'),
      // Nome, cognome e recapiti per il Profilo Sanitario Sintetico (tappa 11); domini .invalid.
      firstName: 'Elena',
      lastName: 'Marchi',
      phone: '000 0000001',
      email: 'studio.marchi@esempio.invalid',
    },
    {
      userId: users.collega.id,
      regionalCode: 'MMG-PROVA-2',
      // Dati della ricetta bianca, inventati (D447).
      orderNumber: 'ALBO-PROVA-2',
      tsSpecialization: 'F',
      asl: 'ASL di prova',
      // Codice ASL dell'elenco del Ministero (D267): entra nel client_id e in X-Gestionale (D266).
      aslCode: SCENARIO_ASL,
      fiscalCode: doctorCf('Serra', 'Paolo', 'M'),
    },
    {
      userId: users.sostituto.id,
      regionalCode: 'MMG-PROVA-3',
      // Dati della ricetta bianca, inventati (D447).
      orderNumber: 'ALBO-PROVA-3',
      tsSpecialization: 'F',
      asl: 'ASL di prova',
      // Codice ASL dell'elenco del Ministero (D267): entra nel client_id e in X-Gestionale (D266).
      aslCode: SCENARIO_ASL,
      fiscalCode: doctorCf('Fiore', 'Marco', 'M'),
      firstName: 'Marco',
      lastName: 'Fiore',
      pec: 'marco.fiore@pec.esempio.invalid',
    },
  ]);
  // Credenziali inventate e un codice di sessione lungo, per le prove che non riguardano le
  // credenziali (D100–D102). Le prove delle credenziali partono da medici senza.
  const sessionUntil = new Date(clock.now().getTime() + 365 * 86_400_000);
  for (const [who, cf] of [
    [users.titolare, doctorCf('Marchi', 'Elena', 'F')],
    [users.collega, doctorCf('Serra', 'Paolo', 'M')],
    [users.sostituto, doctorCf('Fiore', 'Marco', 'M')],
  ] as const) {
    for (const [service, gw] of [
      ['sistema_ts', secondFactor.sistema_ts],
      [regionalCredentials().key, secondFactor.regional],
    ] as const) {
      await storeCredentials(db, encryptionKey, {
        userId: who.id,
        service,
        secret: {
          username: `${service}-${who.username}`,
          password: 'parola-di-prova',
          pin: '0000',
        },
        passwordChangedOn: studioDate(clock.now()),
      });
      const token = randomUUID();
      await storeSession(db, encryptionKey, {
        userId: who.id,
        service,
        token,
        validUntil: sessionUntil,
      });
      if (gw instanceof SimulatedSecondFactor) gw.register(token, cf, sessionUntil);
    }
  }

  const [a1] = await db
    .insert(archive)
    .values({ studioId, ownerUserId: users.titolare.id, name: 'Archivio Marchi' })
    .returning();
  const [a2] = await db
    .insert(archive)
    .values({ studioId, ownerUserId: users.collega.id, name: 'Archivio Serra' })
    .returning();
  // La segreteria lavora sui due archivi: ognuno dei titolari l'ha confermata per il suo (D181).
  await db.insert(archiveSecretary).values([
    {
      archiveId: a1!.id,
      userId: users.segreteria.id,
      decision: 'confermata',
      decidedBy: users.titolare.id,
      decidedAt: new Date(),
    },
    {
      archiveId: a2!.id,
      userId: users.segreteria.id,
      decision: 'confermata',
      decidedBy: users.collega.id,
      decidedAt: new Date(),
    },
  ]);
  const day = 86_400_000;
  // Attiva con l'orologio vero e con quello della prova: alcune guardie leggono l'uno, altre
  // l'altro. Con l'orologio fermo a un altro giorno, il sostituto non riceverebbe un «no» per
  // il ruolo ma per l'autorizzazione scaduta, e una prova del ruolo resterebbe verde per sbaglio.
  const anchors = [Date.now(), clock.now().getTime()];
  await db.insert(archiveGrant).values({
    archiveId: a1!.id,
    granteeUserId: users.sostituto.id,
    kind: 'substitution',
    validFrom: new Date(Math.min(...anchors) - day),
    validTo: new Date(Math.max(...anchors) + day),
    reason: 'Ferie del titolare',
    grantedBy: users.titolare.id,
  });

  // I pazienti dello scenario sono tutti in carico: lo stato non dipende dal caso. Da R19 e R20
  // (D199) lo stato conta alla ricetta, e un deceduto ha la data del decesso, che i controlli delle
  // date usano (giri 933 e 938 di «CI»). La prova che vuole un paziente revocato, deceduto o
  // temporaneo lo mette da sé, con la data del decesso come fa il programma.
  // Il primo paziente, quello con la cartella piena, è sempre maggiorenne: le DAT, il fiduciario e
  // chi assiste il paziente (D421) lo vogliono adulto. L'anno di nascita viene dal caso, e circa una
  // volta su cinque il primo paziente era minorenne: la prova delle DAT cadeva a caso (D422). Se
  // capita, si rigenera con un seme vicino, finché il primo è maggiorenne. Maggiorenne già
  // dall'1/1/2025, non solo nel giorno dello scenario: le prove datano le sue DAT anche nel passato
  // (la più vecchia il 20/06/2025, nella cartella stampata), e da D423 la DAT di chi nel giorno
  // della voce era minorenne si rifiuta. Il paziente diventato maggiorenne dopo il 20/06/2025
  // faceva cadere a caso la prova della cartella stampata (giro 1070 di «CI»).
  const today = studioDate(clock.now());
  const adultFrom = today < '2025-01-01' ? today : '2025-01-01';
  // Nessun omonimo per caso: i nomi cambiano a ogni giro, e due pazienti con lo stesso nome
  // facevano cadere le prove che cercano il paziente per nome (prove complete del 10/12/2026: la
  // richiesta allo sportello, i referti da confermare, il paziente deceduto). Gli omonimi che
  // servono li mette la prova che li vuole (D68).
  const homonyms = (list: typeof generated) =>
    new Set(list.map((p) => `${p.lastName} ${p.firstName}`)).size < list.length;
  let generated = generatePatients({ seed: `scenario-${suffix}`, count: 8 });
  for (
    let n = 1;
    ageAt(generated[0]!.birthDate, adultFrom) < AGE_OF_MAJORITY || homonyms(generated);
    n++
  ) {
    generated = generatePatients({ seed: `scenario-${suffix}-${n}`, count: 8 });
  }
  const people = generated.map((p) => ({
    ...p,
    status: 'active' as const,
  }));
  const insertPatients = async (list: typeof people, archiveId: string) => {
    const rows = await withActor(db, users.titolare.id, (tx) =>
      tx
        .insert(patient)
        .values(
          list.map((p) => ({
            studioId,
            archiveId,
            firstName: p.firstName,
            lastName: p.lastName,
            sex: p.sex,
            birthDate: p.birthDate,
            birthPlaceCode: p.birthPlace.code,
            birthPlaceName: p.birthPlace.name,
            fiscalCode: p.fiscalCode,
            phone: p.phone,
            email: p.email,
            residenceStreet: p.residence.street,
            residenceNumber: p.residence.number,
            residenceTown: p.residence.town,
            residenceProvince: p.residence.province,
            status: p.status,
          })),
        )
        .returning({ id: patient.id }),
    );
    return rows.map((r) => r.id);
  };
  const p1 = await insertPatients(people.slice(0, 5), a1!.id);
  const p2 = await insertPatients(people.slice(5), a2!.id);
  const rich = p1[0]!;

  await withActor(db, users.titolare.id, async (tx) => {
    const entry = async (
      kind: typeof clinicalEntry.$inferInsert.kind,
      extra: Partial<typeof clinicalEntry.$inferInsert> = {},
    ) => {
      const [e] = await tx
        .insert(clinicalEntry)
        .values({
          patientId: rich,
          kind,
          occurredOn: '2026-11-10',
          authorUserId: users.titolare.id,
          ...extra,
        })
        .returning();
      return e!.id;
    };
    await tx.insert(diaryDetail).values({
      entryId: await entry('diary'),
      contactType: 'office',
      text: 'Visita di controllo, paziente inventato.',
    });
    await tx.insert(diaryDetail).values({
      entryId: await entry('diary', { reserved: true }),
      contactType: 'phone',
      text: 'Nota riservata di prova.',
    });
    await tx.insert(allergyDetail).values({
      entryId: await entry('allergy'),
      substance: 'Sostanza di prova',
      drugRelated: true,
    });
    const problemId = await entry('problem');
    await tx
      .insert(problemDetail)
      .values({ entryId: problemId, icdCode: '000.0', description: 'Problema di prova' });
    await tx
      .insert(exemption)
      .values({ patientId: rich, code: 'P00', validFrom: '2026-01-01', source: 'manual' });
    await tx.insert(therapy).values([
      {
        patientId: rich,
        drugName: 'Farmaco di prova 5 mg',
        activeIngredient: 'principio di prova',
        kind: 'chronic',
        startOn: '2026-01-01',
        indicationEntryId: problemId,
        createdBy: users.titolare.id,
      },
      {
        patientId: rich,
        drugName: 'Farmaco riservato di prova',
        kind: 'chronic',
        startOn: '2026-01-01',
        reserved: true,
        createdBy: users.titolare.id,
      },
    ]);
  });

  // Una bozza di ricetta del titolare, per le rotte /api/ricette/:id.
  const [draft] = await withActor(db, users.titolare.id, async (tx) => {
    const rows = await tx
      .insert(prescription)
      .values({
        patientId: rich,
        archiveId: a1!.id,
        kind: 'pharma_ssn',
        preparedBy: users.titolare.id,
      })
      .returning({ id: prescription.id });
    await tx.insert(prescriptionLine).values({
      prescriptionId: rows[0]!.id,
      position: 1,
      drugName: 'Farmaco di prova 5 mg',
      activeIngredient: 'principio di prova',
      quantity: 1,
    });
    return rows;
  });
  const [certificate] = await withActor(db, users.titolare.id, (tx) =>
    tx
      .insert(sickLeaveCertificate)
      .values({
        patientId: rich,
        archiveId: a1!.id,
        preparedBy: users.titolare.id,
        type: 'I',
        visit: 'A',
        releaseDate: studioDate(clock.now()),
        startDate: studioDate(clock.now()),
        endDate: studioDate(clock.now()),
        residence: {
          street: 'Via di Prova',
          number: '1',
          postalCode: '10100',
          town: 'Torino',
          province: 'TO',
        },
      })
      .returning({ id: sickLeaveCertificate.id }),
  );
  // Una bozza vuota di certificato di infortunio: i dati li scrivono le prove che servono.
  const [workInjury] = await withActor(db, users.titolare.id, (tx) =>
    tx
      .insert(workInjuryCertificate)
      .values({
        patientId: rich,
        archiveId: a1!.id,
        doctorUserId: users.titolare.id,
        identifier: '1',
        type: 'P',
        visitDate: studioDate(clock.now()),
        content: {},
        preparedBy: users.titolare.id,
      })
      .returning({ id: workInjuryCertificate.id }),
  );

  // Una bozza di certificato di malattia professionale, come quella di infortunio (D320).
  const [occupational] = await withActor(db, users.titolare.id, (tx) =>
    tx
      .insert(occupationalDiseaseCertificate)
      .values({
        patientId: rich,
        archiveId: a1!.id,
        doctorUserId: users.titolare.id,
        type: 'primo',
        issueDate: studioDate(clock.now()),
        content: {},
        preparedBy: users.titolare.id,
      })
      .returning({ id: occupationalDiseaseCertificate.id }),
  );

  // Una bozza di segnalazione di malattia infettiva (D426).
  const [infectious] = await withActor(db, users.titolare.id, (tx) =>
    tx
      .insert(infectiousDiseaseReport)
      .values({
        patientId: rich,
        archiveId: a1!.id,
        doctorUserId: users.titolare.id,
        detectedAt: clock.now(),
        content: {},
        preparedBy: users.titolare.id,
      })
      .returning({ id: infectiousDiseaseReport.id }),
  );

  // Una bozza di certificato medico introduttivo (D427).
  const [introductory] = await withActor(db, users.titolare.id, (tx) =>
    tx
      .insert(disabilityCertificate)
      .values({
        patientId: rich,
        archiveId: a1!.id,
        doctorUserId: users.titolare.id,
        content: {},
        preparedBy: users.titolare.id,
      })
      .returning({ id: disabilityCertificate.id }),
  );

  // Una bozza di certificato medico mod. SS3 (D428).
  const [ss3] = await withActor(db, users.titolare.id, (tx) =>
    tx
      .insert(ss3Certificate)
      .values({
        patientId: rich,
        archiveId: a1!.id,
        doctorUserId: users.titolare.id,
        content: {},
        preparedBy: users.titolare.id,
      })
      .returning({ id: ss3Certificate.id }),
  );

  // Una bozza di scheda di morte dell'ISTAT (D430).
  const [death] = await withActor(db, users.titolare.id, (tx) =>
    tx
      .insert(deathCertificate)
      .values({
        patientId: rich,
        archiveId: a1!.id,
        doctorUserId: users.titolare.id,
        content: {},
        preparedBy: users.titolare.id,
      })
      .returning({ id: deathCertificate.id }),
  );

  // L'ora di partenza è già nell'orologio: al servizio vanno le altre opzioni.
  const { referenceUpdates, inail, clockAt, environment, dpcm, fseQueue, webDir, ready, ...deps } =
    appOptions;
  void clockAt;
  const app = buildApp({
    db,
    config: {
      encryptionKey,
      sessionMaxHours: 12,
      cookieSecure: false,
      ...(environment ? { environment } : {}),
      ...(webDir ? { webDir } : {}),
    },
    now: clock.now,
    ...deps,
    // La coda della ricetta rossa (D270) gira solo quando la prova la chiama, senza i 2 secondi.
    dpcm: dpcm ?? { intervalMs: null, minIntervalMs: 0 },
    // Anche la coda del Fascicolo regionale (D280): gira con le azioni del medico o a mano.
    fseQueue: fseQueue ?? { intervalMs: null, minIntervalMs: 0 },
    // E l'elenco per l'app dello studio (D451): i giri li chiama la prova.
    ready: { intervalMs: null, ...ready },
    ...(referenceUpdates ? { referenceUpdates: referenceUpdates(clock.now) } : {}),
    ...(inail ? { inail: inail(clock.now) } : {}),
    secondFactor,
  });
  return {
    db,
    app,
    clock,
    studioId,
    users,
    archives: { titolare: a1!.id, collega: a2!.id },
    patients: { titolare: p1, collega: p2 },
    richPatient: rich,
    draftPrescription: draft!.id,
    draftCertificate: certificate!.id,
    draftWorkInjury: workInjury!.id,
    draftOccupationalDisease: occupational!.id,
    draftInfectiousDisease: infectious!.id,
    draftDisabilityCertificate: introductory!.id,
    draftSs3Certificate: ss3!.id,
    draftDeathCertificate: death!.id,
    secrets: new Map(),
    encryptionKey,
    secondFactor,
  };
}

/** Accesso completo via HTTP: password, attivazione o verifica del secondo fattore. */
export async function login(s: Scenario, who: keyof Scenario['users']): Promise<string> {
  const user = s.users[who];
  const res = await s.app.inject({
    method: 'POST',
    url: '/api/accesso',
    payload: { username: user.username, password: PASSWORD, postazione: `postazione-${who}` },
  });
  if (res.statusCode !== 200) throw new Error(`Accesso di ${who} fallito: ${res.body}`);
  const body = res.json<{ passo: string; passaggio: string; segreto?: string }>();
  if (body.segreto) s.secrets.set(user.id, base32Decode(body.segreto));
  const secret = s.secrets.get(user.id)!;
  // Un codice vale una volta sola: ogni accesso usa l'intervallo successivo.
  s.clock.advance(30_000);
  const code = totp(secret, s.clock.now().getTime());
  const done = await s.app.inject({
    method: 'POST',
    url: '/api/accesso/codice',
    payload: { passaggio: body.passaggio, codice: code },
  });
  if (done.statusCode !== 200) throw new Error(`Secondo fattore di ${who} fallito: ${done.body}`);
  const cookie = done.cookies.find((c) => c.name === 'sessione');
  if (!cookie) throw new Error('Cookie di sessione mancante');
  return `sessione=${cookie.value}`;
}

/**
 * Il servizio delle credenziali con le scelte dello scenario, fuori dalle rotte: il secondo
 * fattore del Sistema TS e quello della regione degli studi delle prove (D301).
 */
export function credentialServiceOf(s: Scenario) {
  const regional = s.secondFactor.regional;
  return createCredentialService({
    db: s.db,
    encryptionKey: s.encryptionKey,
    now: s.clock.now,
    nationalSecondFactor: s.secondFactor.sistema_ts!,
    regional: [
      regionalCredentialRuntime({
        secondFactor: regional instanceof SimulatedSecondFactor ? regional : null,
      }),
    ],
  });
}
