/**
 * Dati dimostrativi: uno studio inventato, i suoi utenti e pazienti inventati (regola 1). Li
 * creano `pnpm db:seed` (seed.ts) e la dimostrazione nel browser (apps/demo, D221).
 *
 * Idempotente: se gli utenti dimostrativi esistono già, non fa nulla. Le password sono casuali,
 * salvo che chi chiama le scelga: la dimostrazione le mostra a chi prova. Il secondo fattore si
 * attiva al primo accesso.
 */
import { createHash, randomBytes } from 'node:crypto';
import {
  anticoagulationDays,
  ASL_LIST,
  BLOOD_GROUP_EXAM,
  BLOOD_GROUP_LOINC,
  bloodGroupValue,
  buildFiscalCode,
  parseStudioListData,
  parseStudioScaleText,
  STUDIO_SCALE_DECLARATION,
  studioListLabel,
  studioScaleKey,
  supplyEndOn,
  type Role,
  type StudioListKind,
} from '@mmg/domain';
import { ageAt, generatePatients, Random } from '@mmg/fixtures';
import { REGIONAL_PACKAGES, regionalPackageKey } from '@mmg/regions';
import { and, eq, inArray } from 'drizzle-orm';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { grantPeriod } from '../admin/archive-service';
import { insertEntry } from '../clinical/entries';
import { regionalCredentialsFor } from '../credentials/registry';
import { storeCredentials } from '../credentials/service';
import { insertHomeVisit } from '../home-care/record';
import { startOfStudioDay } from '../http/today-routes';
import { insertHistorical } from '../prescriptions/historical';
import { studioDate } from '../prescriptions/rules-check';
import { ReferenceData } from '../reference/lookup';
import { hashPassword } from '../security/password';
import type { Database } from './client';
import {
  allergyDetail,
  appointment,
  patientRequest,
  appUser,
  archive,
  archiveGrant,
  archiveSecretary,
  clinicalEntry,
  historicalPrescription,
  diaryDetail,
  doctorProfile,
  fseSetting,
  exemption,
  family,
  labReading,
  labReadingContent,
  labResultDetail,
  measurementDetail,
  patient,
  patientChoice,
  patientNote,
  patientRelative,
  prescription,
  prescriptionLine,
  problemDetail,
  studio,
  supplyPrescription,
  therapy,
  printSetting,
  studioListItem,
  studioNotice,
  studioScale,
  workstation,
} from './schema';
import {
  DEMO_PATIENTS,
  DEMO_REFERENCE_DATE,
  posologyText,
  profilesFor,
  systolicRange,
  type DemoTherapy,
} from './demo';
import { withActor } from './tx';

export const DEMO_USERS: { username: string; displayName: string; roles: Role[] }[] = [
  {
    username: 'medico',
    displayName: 'Dott.ssa Elena Marchi',
    roles: ['owner_doctor', 'administrator'],
  },
  { username: 'segreteria', displayName: 'Lucia Bassi', roles: ['secretary'] },
  { username: 'sostituto', displayName: 'Dott. Marco Fiore', roles: ['substitute_doctor'] },
  { username: 'amministratore', displayName: 'Andrea Conti', roles: ['administrator'] },
];

/** Primi pazienti con un appuntamento oggi, ogni quarto d'ora dalle 8:30. */
const APPOINTMENTS_TODAY = 8;

/** Le richieste aperte dei primi pazienti della dimostrazione (D440). */
const DEMO_REQUESTS = [
  { kind: 'appointment', text: 'Chiede una visita di controllo la settimana prossima' },
  { kind: 'therapy_repeat', text: 'Le solite terapie del mese, grazie' },
] as const;
const QUARTER_MS = 15 * 60_000;
const FIRST_APPOINTMENT_MS = 8.5 * 3_600_000;
/** Pazienti per cui la segreteria ha preparato una ricetta da firmare. */
const TO_SIGN = 3;

export interface DemoSeedOptions {
  /** Chiave dell'applicazione: cifra le credenziali dei servizi inventate. */
  encryptionKey: Buffer;
  /** Password di ogni utente dimostrativo; per difetto casuale. */
  passwordFor?: (username: string) => string;
}

export interface DemoSeed {
  /** Le password degli utenti dimostrativi, per mostrarle una volta. */
  passwords: Map<string, string>;
  appointmentsToday: number;
  toSign: number;
}

/**
 * La regione dello studio dimostrativo: quella del primo pacchetto regionale, scritta come
 * nell'elenco del Ministero (D303).
 */
export const DEMO_REGION = ASL_LIST.find(
  (a) => a.regionCode === REGIONAL_PACKAGES[0]!.regionCode,
)!.regionName;

/**
 * Gli esami del pacchetto di prova (D279): i codici del catalogo della regione dello studio, dal
 * suo pacchetto. Una comodità dello studio da provare, non un'indicazione clinica.
 */
const DEMO_BLOOD_TESTS =
  REGIONAL_PACKAGES.find((p) => p.key === regionalPackageKey(DEMO_REGION))?.demo?.bloodTests ?? [];

/** Crea i dati dimostrativi; null se ci sono già. */
export async function seedDemo(db: Database, options: DemoSeedOptions): Promise<DemoSeed | null> {
  const existing = await db
    .select({ username: appUser.username })
    .from(appUser)
    .where(
      inArray(
        appUser.username,
        DEMO_USERS.map((u) => u.username),
      ),
    );
  if (existing.length > 0) return null;

  // Dati dello studio inventati (D12): telefono con prefisso 000, email su example.org, CAP 00000.
  const [st] = await db
    .insert(studio)
    .values({
      name: 'Studio medico dimostrativo',
      kind: 'single',
      regionName: DEMO_REGION,
      address: 'Via dell’Esempio 1',
      postalCode: '00000',
      municipality: 'Comune di prova',
      province: 'TO',
      phone: '000 0000001',
      email: 'studio@example.org',
      pec: 'studio.pec@example.org',
      headerText:
        'Studio medico dimostrativo\nVia dell’Esempio 1 – 00000 Comune di prova (TO)\nTel. 000 0000001',
      // I giorni di preavviso delle scadenze in Oggi (D314): nel programma vuoti per difetto; lo
      // studio inventato ne ha scelti 30, per vedere presidi ed esenzioni in scadenza.
      supplyWarningDays: 30,
      exemptionWarningDays: 30,
      // La scheda di morte (D434): nel programma spenta per difetto; lo studio inventato la
      // compila, per vederla fra i «Certificati e moduli».
      deathCertificates: true,
      // La proposta dei codici ICD-9-CM dalle parole del medico (D446): nel programma spenta per
      // difetto; lo studio inventato la usa, per vederla nel diario e nei problemi.
      codeProposals: true,
      sourceSearch: true,
    })
    .returning();
  // Postazioni dello studio (tappa 14): servono alle preferenze di stampa.
  const [amb, seg] = await db
    .insert(workstation)
    .values([
      { studioId: st!.id, name: 'Ambulatorio', shared: true, notes: 'Scrivania del medico' },
      { studioId: st!.id, name: 'Segreteria', shared: true, notes: 'Banco dell’accoglienza' },
    ])
    .returning();
  // Preferenze di stampa dimostrative, con stampanti inventate (D180). Le copie 0 vogliono dire
  // «come lo studio»: la colonna non ammette il vuoto.
  await db.insert(printSetting).values([
    {
      studioId: st!.id,
      workstationId: null,
      documentKind: 'promemoria',
      printerName: 'Stampante dello studio',
      paper: null,
      copies: 1,
      reminderVariant: 'completo',
    },
    {
      studioId: st!.id,
      workstationId: amb!.id,
      documentKind: 'certificato_modello',
      printerName: 'Stampante dell’ambulatorio',
      paper: 'A5',
      copies: 0,
      reminderVariant: null,
    },
    {
      studioId: st!.id,
      workstationId: seg!.id,
      documentKind: 'promemoria',
      printerName: 'Stampante della segreteria',
      paper: null,
      copies: 0,
      reminderVariant: 'solo_nre',
    },
  ]);
  const passwords = new Map<string, string>();
  const users = new Map<string, string>();
  for (const u of DEMO_USERS) {
    const password = options.passwordFor?.(u.username) ?? randomBytes(12).toString('base64url');
    passwords.set(u.username, password);
    const [row] = await db
      .insert(appUser)
      .values({
        studioId: st!.id,
        ...u,
        passwordHash: await hashPassword(password),
        // Il sostituto ha letto solo le novità di prima delle «Novità»: nella dimostrazione le
        // vede al primo accesso (D406). Gli altri cominciano dalla versione di oggi.
        ...(u.username === 'sostituto' ? { releaseNotesSeen: '0.27.0' } : {}),
      })
      .returning();
    users.set(u.username, row!.id);
  }
  const doctorId = users.get('medico')!;
  // Impostazioni del Fascicolo dimostrative: OID dell'arco 2.999, riservato agli esempi; i
  // valori veri li danno la Regione e l'accreditamento (D133).
  await db
    .insert(fseSetting)
    .values({
      studioId: st!.id,
      documentIdRoot: '2.999.10.1',
      repositoryId: '2.999.10.2',
      submissionIdRoot: '2.999.10.3',
      custodianIdRoot: '2.999.10.4',
      custodianIdExtension: 'CUSTODE-DEMO',
      custodianName: 'Custode dimostrativo',
      custodianStreet: 'Via del Custode 1',
      custodianCity: 'Comune dimostrativo',
      custodianIstatCode: '999999',
      custodianProvince: 'XX',
      locality: 'STUDIO DIMOSTRATIVO^^^^^&2.999.10.5&ISO^^^^000001',
      clinicalActivity: 'ERP',
      administrativeRequest: 'SSN',
    })
    .onConflictDoNothing();
  await db.insert(doctorProfile).values({
    userId: doctorId,
    regionalCode: 'DEMO-0001',
    // Dati della ricetta bianca, inventati (D447).
    orderNumber: 'ALBO-DEMO-1',
    tsSpecialization: 'F',
    asl: 'ASL dimostrativa',
    aslCode: '301',
    // Recapiti inventati, su domini riservati agli esempi (.invalid).
    firstName: 'Elena',
    lastName: 'Marchi',
    phone: '000 0000001',
    email: 'studio.marchi@esempio.invalid',
    pec: 'elena.marchi@pec.esempio.invalid',
    // Inventato: luogo di nascita con la X, che nessun comune ha (D12).
    fiscalCode: buildFiscalCode({
      surname: 'Marchi',
      name: 'Elena',
      birthDate: '1970-01-01',
      sex: 'F',
      placeCode: 'X001',
    }),
  });
  // Anche il sostituto firma a nome suo: gli serve il profilo con il codice fiscale (inventato).
  await db.insert(doctorProfile).values({
    userId: users.get('sostituto')!,
    regionalCode: 'DEMO-0002',
    // Dati della ricetta bianca, inventati (D447).
    orderNumber: 'ALBO-DEMO-2',
    tsSpecialization: 'F',
    asl: 'ASL dimostrativa',
    aslCode: '301',
    firstName: 'Marco',
    lastName: 'Fiore',
    phone: '000 0000002',
    fiscalCode: buildFiscalCode({
      surname: 'Fiore',
      name: 'Marco',
      birthDate: '1970-01-01',
      sex: 'M',
      placeCode: 'X001',
    }),
  });
  // Credenziali dei servizi inventate (D100): i simulatori ne controllano solo la forma. Quelle
  // del servizio della regione dello studio (D301) risultano cambiate 80 giorni fa, per mostrare
  // l'avviso di scadenza dove la password scade.
  const daysAgo = (n: number) => studioDate(new Date(Date.now() - n * 86_400_000));
  const regionalService = regionalCredentialsFor(st!.regionName);
  for (const [username, regionalChangedOn] of [
    ['medico', daysAgo(80)],
    ['sostituto', daysAgo(0)],
  ] as const) {
    const services = [
      { key: 'sistema_ts', prefix: 'TS', changedOn: daysAgo(0) },
      ...(regionalService
        ? [
            {
              key: regionalService.key,
              prefix: regionalService.slug.toUpperCase(),
              changedOn: regionalChangedOn,
            },
          ]
        : []),
    ];
    for (const service of services) {
      await storeCredentials(db, options.encryptionKey, {
        userId: users.get(username)!,
        service: service.key,
        secret: {
          username: `${service.prefix}-DEMO-${username.toUpperCase()}`,
          password: randomBytes(12).toString('base64url'),
          pin: String(randomBytes(2).readUInt16BE() % 10_000).padStart(4, '0'),
        },
        passwordChangedOn: service.changedOn,
      });
    }
  }
  const [arc] = await db
    .insert(archive)
    .values({ studioId: st!.id, ownerUserId: doctorId, name: 'Archivio della Dott.ssa Marchi' })
    .returning();
  // La segreteria dimostrativa lavora sull'archivio: la titolare l'ha confermata per il suo (D181).
  await db.insert(archiveSecretary).values({
    archiveId: arc!.id,
    userId: users.get('segreteria')!,
    decision: 'confermata',
    decidedBy: doctorId,
    decidedAt: new Date(),
  });
  // Autorizzazioni dimostrative a giorni interi, come le dà il titolare (tappa 14): una in corso,
  // una scaduta e una revocata, per vedere i tre stati.
  const dayFrom = (n: number) => studioDate(new Date(Date.now() + n * 86_400_000));
  await db.insert(archiveGrant).values([
    {
      archiveId: arc!.id,
      granteeUserId: users.get('sostituto')!,
      kind: 'substitution',
      ...grantPeriod(dayFrom(0), dayFrom(13)),
      reason: 'Sostituzione dimostrativa di due settimane',
      grantedBy: doctorId,
    },
    {
      archiveId: arc!.id,
      granteeUserId: users.get('sostituto')!,
      kind: 'substitution',
      ...grantPeriod(dayFrom(-60), dayFrom(-46)),
      reason: 'Ferie estive dimostrative',
      grantedBy: doctorId,
    },
    {
      archiveId: arc!.id,
      granteeUserId: users.get('sostituto')!,
      kind: 'substitution',
      ...grantPeriod(dayFrom(20), dayFrom(27)),
      reason: 'Congresso dimostrativo, poi annullato',
      grantedBy: doctorId,
      revokedAt: new Date(),
    },
  ]);

  // Elenchi dello studio (tappa 14), inventati: controllati come quelli scritti a mano. Il
  // pacchetto di prestazioni no: si compone dal catalogo in vigore, che il seed non importa.
  const listItems: [StudioListKind, Record<string, unknown>][] = [
    [
      'suggeritore',
      {
        nome: 'Dott.ssa Carla Esempio',
        struttura: 'Ospedale di prova, Cardiologia',
        specialita: 'Cardiologia',
        telefono: '000 0000021',
      },
    ],
    [
      'suggeritore',
      { nome: 'Dott. Luca Prova', struttura: 'Ambulatorio di diabetologia di prova' },
    ],
    [
      'posologia',
      {
        testo: '1 compressa una volta al giorno, la sera, per bocca',
        dose: '1',
        unita: 'compressa',
        frequenza: '1 volta al giorno',
        momento: 'la sera',
        via: 'per bocca',
      },
    ],
    ['posologia', { testo: '2 inalazioni al bisogno, al massimo 4 volte al giorno' }],
    [
      'contatto',
      {
        nome: 'Laboratorio analisi di prova',
        tipo: 'laboratorio',
        telefono: '000 0000022',
        email: 'laboratorio@esempio.invalid',
        note: 'Prelievi dal lunedì al venerdì, 7.30–9.30',
      },
    ],
    ['contatto', { nome: 'CUP di prova', tipo: 'struttura', telefono: '000 0000023' }],
  ];
  await withActor(db, doctorId, async (tx) => {
    for (const [kind, raw] of listItems) {
      const parsed = parseStudioListData(kind, raw);
      if (!parsed.ok)
        throw new Error(`Voce dimostrativa non valida: ${parsed.problems.join('; ')}`);
      const data = parsed.data as unknown as Record<string, unknown>;
      await tx.insert(studioListItem).values({
        studioId: st!.id,
        kind,
        label: studioListLabel(kind, data),
        data,
        createdBy: doctorId,
      });
    }
  });

  // Un pacchetto di esami del sangue (D279), solo con il catalogo delle prestazioni in uso, come
  // nella dimostrazione nel browser: si compone dal catalogo, con la descrizione della voce, come i
  // pacchetti dello studio. Senza il catalogo, o senza una delle voci, niente pacchetto.
  const reference = new ReferenceData(db);
  const today = studioDate(new Date());
  const packageServices = [];
  for (const code of DEMO_BLOOD_TESTS) {
    const hit = (await reference.searchServices(code, today)).find((x) => x.regionalCode === code);
    if (hit) packageServices.push({ codice: code, descrizione: hit.description });
  }
  if (DEMO_BLOOD_TESTS.length > 0 && packageServices.length === DEMO_BLOOD_TESTS.length) {
    const parsed = parseStudioListData('pacchetto', {
      nome: 'Esami del sangue (pacchetto di prova)',
      prestazioni: packageServices,
    });
    if (!parsed.ok)
      throw new Error(`Pacchetto dimostrativo non valido: ${parsed.problems.join('; ')}`);
    const data = parsed.data as unknown as Record<string, unknown>;
    await withActor(db, doctorId, (tx) =>
      tx.insert(studioListItem).values({
        studioId: st!.id,
        kind: 'pacchetto',
        label: studioListLabel('pacchetto', data),
        data,
        createdBy: doctorId,
      }),
    );
  }

  const people = generatePatients(DEMO_PATIENTS);
  const rnd = new Random('demo-clinica');
  const midnight = startOfStudioDay(studioDate(new Date())).getTime();
  const secretaryId = users.get('segreteria')!;
  const toSign: { patientId: string; therapyId: string; drug: DemoTherapy }[] = [];
  // I pazienti con l'esenzione «DEMO» senza scadenza: quella che scade va a un altro (D314).
  const withDemoExemption = new Set<string>();
  const pids: string[] = [];
  await withActor(db, doctorId, async (tx) => {
    for (const [index, p] of people.entries()) {
      const [row] = await tx
        .insert(patient)
        .values({
          studioId: st!.id,
          archiveId: arc!.id,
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
          // Dati SSN e CAP inventati (tappa 15): nessuna ASL o comune veri.
          residencePostalCode: '00000',
          asl: 'ASL dimostrativa',
          district: 'Distretto dimostrativo',
          status: p.status,
          // Canale del promemoria scelto (R15): uno per email, uno su carta.
          ...(index === 0
            ? {
                reminderChannel: 'email' as const,
                reminderContact: p.email,
                reminderChannelChosenOn: '2026-01-15',
              }
            : index === 1
              ? { reminderChannel: 'paper' as const, reminderChannelChosenOn: '2026-01-15' }
              : {}),
        })
        .returning();
      const pid = row!.id;
      pids.push(pid);
      // Scelta del medico registrata a mano, in attesa dell'anagrafe regionale (tappa 15).
      await tx.insert(patientChoice).values({
        patientId: pid,
        doctorUserId: doctorId,
        chosenOn: '2024-01-01',
        source: 'manual',
      });
      if (index < APPOINTMENTS_TODAY) {
        const startsAt = new Date(midnight + FIRST_APPOINTMENT_MS + index * QUARTER_MS);
        await tx.insert(appointment).values({
          studioId: st!.id,
          patientId: pid,
          doctorUserId: doctorId,
          startsAt,
          endsAt: new Date(startsAt.getTime() + QUARTER_MS),
          kind: index % 4 === 3 ? 'home' : 'office',
          notes: 'Appuntamento dimostrativo',
          createdBy: secretaryId,
        });
      }
      // Due richieste aperte, registrate dalla segreteria, per la pagina delle richieste (D440).
      if (index < DEMO_REQUESTS.length)
        await tx.insert(patientRequest).values({
          patientId: pid,
          ...DEMO_REQUESTS[index]!,
          createdBy: secretaryId,
        });
      if (index >= APPOINTMENTS_TODAY && !rnd.chance(0.6)) continue;
      const entry = async (
        kind: typeof clinicalEntry.$inferInsert.kind,
        reserved = false,
        linkedProblemIds: string[] = [],
      ) => {
        const [e] = await tx
          .insert(clinicalEntry)
          .values({
            patientId: pid,
            kind,
            occurredOn: '2026-10-15',
            authorUserId: doctorId,
            reserved,
            linkedProblemIds,
          })
          .returning();
        return e!.id;
      };
      // Un quadro clinico credibile per età e sesso (D150). Una sola estrazione, come prima: le
      // estrazioni che seguono restano le stesse e i pazienti delle schermate non cambiano.
      const age = ageAt(p.birthDate, DEMO_REFERENCE_DATE);
      const profile = rnd.pick(profilesFor(age, p.sex));
      const problemIds: string[] = [];
      for (const problem of profile.problems) {
        const problemId = await entry('problem');
        await tx.insert(problemDetail).values({
          entryId: problemId,
          icdCode: problem.code,
          description: problem.description,
          // Tutti i quadri dimostrativi sono patologie croniche (Profilo, D134).
          chronic: true,
        });
        problemIds.push(problemId);
      }
      // La visita di controllo riguarda i problemi del quadro (D315): la cronologia si filtra
      // per problema e per diagnosi.
      await tx.insert(diaryDetail).values({
        entryId: await entry('diary', false, problemIds),
        contactType: 'office',
        text: 'Controllo periodico. Nota dimostrativa: paziente inventato.',
      });
      // Un paziente su dieci ha un accesso a domicilio programmato (D353), con l'assistenza e la
      // voce del catalogo delle cure domiciliari dello studio: il riepilogo del mese ha dei dati.
      if (index % 10 === 3) {
        const visitId = await entry('diary', false, problemIds);
        await tx.insert(diaryDetail).values({
          entryId: visitId,
          contactType: 'home',
          text: 'Accesso domiciliare programmato. Nota dimostrativa: paziente inventato.',
        });
        await insertHomeVisit(tx, pid, visitId, {
          inizio: '16:00',
          fine: '16:30',
          assistenza: 'ADP',
          voci: ['ADP-ACCESSO'],
        });
      }
      await tx.insert(measurementDetail).values({
        entryId: await entry('measurement'),
        measure: 'Pressione sistolica',
        value: String(rnd.int(...systolicRange(age))),
        unit: 'mmHg',
      });
      if (rnd.chance(0.3)) {
        await tx.insert(allergyDetail).values({
          entryId: await entry('allergy'),
          // Un principio attivo vero, che nessun farmaco dimostrativo contiene.
          substance: 'AMOXICILLINA',
          drugRelated: true,
        });
      }
      if (rnd.chance(0.4)) {
        await tx
          .insert(exemption)
          .values({ patientId: pid, code: 'DEMO', validFrom: '2026-01-01', source: 'manual' });
        withDemoExemption.add(pid);
      }
      if (rnd.chance(0.4)) {
        for (const [occurredOn, value] of [
          ['2026-05-12', String(rnd.int(80, 130))],
          ['2026-11-10', String(rnd.int(80, 130))],
        ]) {
          const [lab] = await tx
            .insert(clinicalEntry)
            .values({
              patientId: pid,
              kind: 'lab_result',
              occurredOn: occurredOn!,
              authorUserId: doctorId,
            })
            .returning();
          await tx.insert(labResultDetail).values({
            entryId: lab!.id,
            analyte: 'Esame dimostrativo',
            value: value!,
            unit: 'unità',
            referenceText: 'intervallo dimostrativo',
          });
        }
      }
      // Riservata o no: un'estrazione sola, per la prima terapia, come prima.
      const reserved = rnd.chance(0.1);
      const therapyIds: string[] = [];
      for (const [i, { therapy: t, problem }] of profile.therapies.entries()) {
        const [ther] = await tx
          .insert(therapy)
          .values({
            patientId: pid,
            ...t,
            byActiveIngredient: true,
            kind: 'chronic',
            startOn: '2026-01-01',
            indicationEntryId: problemIds[problem]!,
            reserved: i === 0 && reserved,
            createdBy: doctorId,
          })
          .returning();
        therapyIds.push(ther!.id);
      }
      if (toSign.length < TO_SIGN && !reserved) {
        toSign.push({
          patientId: pid,
          therapyId: therapyIds[0]!,
          drug: profile.therapies[0]!.therapy,
        });
      }
    }
    // Il governo clinico (D361): il fumo, il peso e la vaccinazione antinfluenzale della stagione
    // per una parte dei pazienti dimostrativi, scelti dalla posizione e non estratti: le
    // estrazioni restano le stesse e i pazienti delle schermate non cambiano. Quelli delle ricette
    // da firmare hanno già la loro vaccinazione, più sotto.
    const signing = new Set(toSign.map((r) => r.patientId));
    for (const [index, pid] of pids.entries()) {
      if (index % 4 !== 0)
        await insertEntry(tx, pid, doctorId, {
          tipo: 'stile_di_vita',
          data: '2026-02-10',
          fattore: 'Fumo',
          fumo: index % 5 === 0 ? 'yes' : 'no',
        });
      if (index % 3 !== 0)
        await insertEntry(tx, pid, doctorId, {
          tipo: 'misura',
          data: '2026-09-15',
          parametro: 'peso',
          valore: String(58 + (index % 30)),
        });
      const age = ageAt(people[index]!.birthDate, '2026-10-22');
      if (signing.has(pid) || !(age >= 65 ? index % 5 < 3 : index % 6 === 0)) continue;
      await insertEntry(tx, pid, doctorId, {
        tipo: 'vaccinazione',
        data: '2026-10-22',
        vaccino: 'Vaccino antinfluenzale dimostrativo',
        lotto: 'LOTTO-DEMO-3',
        dose: 1,
        campagna: 'Campagna antinfluenzale 2026/2027',
        stagione: '2026-2027',
        // Sotto i 65 anni una vaccinazione su due senza categoria: il cruscotto lo segnala.
        ...(age >= 60
          ? { categoria: 'ETA-60' }
          : index % 12 === 0
            ? { categoria: 'CONTATTI' }
            : {}),
      });
    }
    // Un nucleo familiare inventato con due pazienti dello stesso archivio (tappa 15).
    const [fam] = await tx
      .insert(family)
      .values({ studioId: st!.id, label: 'Nucleo dimostrativo' })
      .returning();
    await tx
      .update(patient)
      .set({ familyId: fam!.id })
      .where(inArray(patient.id, pids.slice(2, 4)));
    // Voci nuove della tappa 15 (D176) per i pazienti delle ricette da firmare, quelli delle
    // schermate: una vaccinazione, un referto di laboratorio, ricette fatte con un altro programma
    // (una annullata), una terapia conclusa. Valori inventati; nessuna estrazione casuale in più,
    // così gli altri pazienti dimostrativi restano gli stessi.
    for (const r of toSign) {
      // La stagione e la categoria per l'elenco dei vaccinati (D354): la categoria dall'età, come
      // la sceglierebbe il medico per un paziente inventato senza altre condizioni.
      const [born] = await tx
        .select({ birthDate: patient.birthDate })
        .from(patient)
        .where(eq(patient.id, r.patientId));
      await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'vaccinazione',
        data: '2026-10-20',
        vaccino: 'Vaccino antinfluenzale dimostrativo',
        lotto: 'LOTTO-DEMO-1',
        dose: 1,
        campagna: 'Campagna antinfluenzale 2026/2027',
        stagione: '2026-2027',
        categoria: ageAt(born!.birthDate, '2026-10-20') >= 60 ? 'ETA-60' : 'CONTATTI',
      });
      // Il vaccino dalla banca dati dei farmaci (D310): AIC e ATC di una confezione
      // dell'anagrafica AIFA pubblica, come li scrive il servizio quando il medico lo sceglie.
      await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'vaccinazione',
        data: '2025-10-15',
        vaccino: 'FLUARIX TETRA',
        aic: '043132036',
        atc: 'J07BB02',
        lotto: 'LOTTO-DEMO-2',
        dose: 1,
        campagna: 'Campagna antinfluenzale 2025/2026',
      });
      // Le voci delle sezioni del Profilo che mancavano al caso 476 (D309), con i codici dei
      // dizionari del Ministero; la rete di patologia con il solo nome (catalogo da completare).
      await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'dispositivo',
        data: '2026-03-02',
        codiceCnd: 'J010103',
        descrizione: 'Pacemaker bicamerale dimostrativo',
        dal: '2024-05-10',
      });
      const stay = await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'ricovero',
        data: '2024-05-08',
        tipoIncontro: 'IMP',
        struttura: 'Ospedale dimostrativo',
        al: '2024-05-13',
        motivo: 'Blocco atrioventricolare',
      });
      const implant = await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'procedura',
        data: '2024-05-10',
        descrizione: 'Impianto di pacemaker',
        codice: '37.80',
        stato: 'conclusa',
        codiceDiagnosi: '426.0',
        diagnosi: 'Blocco atrioventricolare completo',
        ricovero: stay,
      });
      await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'piano_di_cura',
        data: '2026-11-10',
        attivita: 'visita',
        descrizione: 'Controllo del pacemaker',
        codice: 'AMB',
        nomeCodice: 'Ambulatoriale',
        dal: '2027-05-10',
      });
      // L'esame da fare, con il codice LOINC del Ministero (D310).
      await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'piano_di_cura',
        data: '2026-11-10',
        attivita: 'esame',
        descrizione: 'Emoglobina glicata di controllo',
        codice: '4548-4',
        dal: '2027-02-10',
      });
      await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'donazione_organi',
        data: '2023-06-07',
        scelta: 'assenso',
        dove: 'In Comune, al rinnovo della carta d’identità',
      });
      await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'rete_di_patologia',
        data: '2026-11-10',
        rete: 'Rete dimostrativa per lo scompenso',
        dal: '2025-01-15',
        stato: 'in_corso',
      });
      // Dati nuovi fuori dal dispositivo medico (D420): uno screening, il lavoro, che le bozze
      // dei certificati dell'INAIL propongono, e il gruppo sanguigno, un esame con il codice
      // LOINC del Ministero che compare nell'intestazione della cartella.
      await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'screening',
        data: '2025-03-12',
        programma: 'colon_retto',
        test: 'sangue_occulto',
        esito: 'negativo',
      });
      await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'lavoro',
        data: '2026-11-10',
        datore: 'Officine Dimostrative S.r.l.',
        dal: '2008-09-01',
        assicurato: 'dipendente',
        via: 'Via dell’Esempio',
        civico: '12',
        settore: 'industria',
        sottosettore: 'Lavorazione dei metalli',
        mansione: 'Saldatore',
        esposizioni: 'Fumi di saldatura, rumore',
      });
      await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'esame_laboratorio',
        data: '2024-05-08',
        esame: BLOOD_GROUP_EXAM,
        valore: bloodGroupValue('A', 'positivo'),
        codiceLoinc: BLOOD_GROUP_LOINC,
      });
      // Il consenso informato all'impianto, annotato in cartella e legato alla procedura (D421).
      await insertEntry(tx, r.patientId, doctorId, {
        tipo: 'consenso_informato',
        data: '2024-05-08',
        trattamento: 'Impianto di pacemaker',
        esito: 'accettato',
        modo: 'scritto',
        procedura: implant,
      });
      for (const exam of [
        // Con il codice LOINC del Ministero e l'unità UCUM (D310).
        {
          esame: 'Glicemia',
          valore: '92',
          unita: 'mg/dL',
          minimo: '70',
          massimo: '99',
          codiceLoinc: '2345-7',
        },
        {
          esame: 'Emoglobina glicata',
          valore: '5,6',
          unita: '%',
          intervallo: '4,0–6,0',
          codiceLoinc: '4548-4',
        },
        { esame: 'Esame dimostrativo', valore: 'negativo', intervallo: 'negativo' },
        // Un valore fuori dall'intervallo del referto: la pagina lo segna (D369).
        {
          esame: 'Alanina aminotransferasi (ALT)',
          valore: '68',
          unita: 'U/L',
          minimo: '10',
          massimo: '49',
        },
      ])
        await insertEntry(tx, r.patientId, doctorId, {
          tipo: 'esame_laboratorio',
          data: '2026-11-10',
          ...exam,
        });
      // Gli esami nel tempo, con le schede delle linee guida (D445): LDL, glicemia ed emoglobina
      // glicata in mmol/mol in tre referti. L'intervallo dell'LDL è un testo, come lo stampano molti
      // laboratori: il limite, se vuole, lo sceglie il medico nella pagina.
      for (const [data, ldl, glucose, hba1c] of [
        ['2025-05-12', '142', '101', '42'],
        ['2025-11-18', '121', '96', '40'],
        ['2026-11-10', '104', null, '38'],
      ] as const) {
        const lab = { tipo: 'esame_laboratorio', data } as const;
        await insertEntry(tx, r.patientId, doctorId, {
          ...lab,
          esame: 'Colesterolo LDL',
          valore: ldl,
          unita: 'mg/dL',
          intervallo: '< 115',
          codiceLoinc: '13457-7',
        });
        if (glucose)
          await insertEntry(tx, r.patientId, doctorId, {
            ...lab,
            esame: 'Glicemia',
            valore: glucose,
            unita: 'mg/dL',
            minimo: '70',
            massimo: '99',
            codiceLoinc: '2345-7',
          });
        await insertEntry(tx, r.patientId, doctorId, {
          ...lab,
          esame: 'Emoglobina glicata',
          valore: hba1c,
          unita: 'mmol/mol',
          minimo: '20',
          massimo: '42',
          codiceLoinc: '59261-8',
        });
      }
      const owner = { patientId: r.patientId, archiveId: arc!.id, recordedBy: doctorId };
      const past = {
        prescrittore: 'Medico precedente (dimostrativo)',
        programma: 'Programma precedente',
      };
      for (const data of ['2025-09-18', '2025-11-20'])
        await insertHistorical(tx, owner, {
          tipo: 'farmaco',
          data,
          farmaco: r.drug.drugName,
          principioAttivo: r.drug.activeIngredient ?? undefined,
          quantita: 2,
          ...past,
        });
      await insertHistorical(tx, owner, {
        tipo: 'prestazione',
        data: '2025-10-02',
        descrizione: 'VISITA DIMOSTRATIVA',
        ...past,
      });
      const twice = await insertHistorical(tx, owner, {
        tipo: 'farmaco',
        data: '2025-11-20',
        farmaco: r.drug.drugName,
        quantita: 2,
        ...past,
      });
      await tx
        .update(historicalPrescription)
        .set({ annulledAt: new Date(), annulReason: 'Registrata due volte' })
        .where(eq(historicalPrescription.id, twice));
      await tx.insert(therapy).values({
        patientId: r.patientId,
        drugName: 'Paracetamolo dimostrativo 500 mg',
        activeIngredient: 'PARACETAMOLO',
        kind: 'as_needed',
        startOn: '2026-09-01',
        endOn: '2026-10-15',
        status: 'ended',
        createdBy: doctorId,
      });
    }
    // Lo scadenzario e le scadenze di Oggi (D314), per i pazienti delle schermate: date relative
    // al giorno in cui si apre la dimostrazione, nessuna estrazione casuale in più.
    const [first] = toSign;
    // L'esenzione che scade, a un paziente delle schermate senza un'altra «DEMO»: con quella,
    // risulterebbe già rinnovata e non sarebbe in Oggi.
    const second = toSign.find((r) => r !== first && !withDemoExemption.has(r.patientId));
    if (first) {
      // Le DAT con il fiduciario (D421): la figlia, che assiste il paziente ed è incaricata di
      // ricevere le informazioni (vedi i familiari qui sotto). Persone inventate.
      await insertEntry(tx, first.patientId, doctorId, {
        tipo: 'dat',
        data: '2025-06-20',
        atto: 'espresse',
        forma: 'atto_pubblico',
        reperibili: 'Dal notaio e nella Banca dati nazionale delle DAT',
        fiduciarioCognome: 'Esempio',
        fiduciarioNome: 'Anna',
        fiduciarioTelefono: '000 0000031',
        fiduciarioAccetta: true,
      });
      // La terapia anticoagulante (D422): tre controlli scritti dal medico, con l'INR da un referto,
      // misurato in studio e dall'autocontrollo, e le dosi giorno per giorno secondo lo stesso
      // schema della settimana. I giorni delle dosi dai giorni dei controlli, senza l'ora: il
      // cambio dell'ora non ne salta uno. Farmaco inventato.
      const inrExam = await insertEntry(tx, first.patientId, doctorId, {
        tipo: 'esame_laboratorio',
        data: dayFrom(-29),
        esame: 'INR',
        valore: '1,9',
        codiceLoinc: '6301-6',
      });
      const weekly = ['1', '1/2', '1', '1/2', '1', '1', '1/2'];
      const weekday = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
      for (const c of [
        { on: -29, next: -15, inr: '1,9', fonteInr: 'referto', esame: inrExam },
        { on: -15, next: -8, inr: '2,6', fonteInr: 'studio' },
        {
          on: -8,
          next: 6,
          inr: '2,4',
          fonteInr: 'paziente',
          note: 'Misurare l’INR a casa e portare il diario al controllo.',
        },
      ] as const) {
        await insertEntry(tx, first.patientId, doctorId, {
          tipo: 'tao',
          data: dayFrom(c.on),
          farmaco: 'Anticoagulante dimostrativo 5 mg',
          inr: c.inr,
          fonteInr: c.fonteInr,
          ...('esame' in c ? { esame: c.esame } : {}),
          intervalloDa: '2',
          intervalloA: '3',
          unitaDose: 'compresse',
          dosi: anticoagulationDays(dayFrom(c.on), dayFrom(c.next)).map((giorno) => ({
            giorno,
            dose: weekly[weekday(giorno)]!,
          })),
          prossimoControllo: dayFrom(c.next),
          ...('note' in c ? { note: c.note } : {}),
        });
      }
      // Le glicemie del paziente (D424): una settimana dal suo diario, tre momenti al giorno, e una
      // settimana dal file del glucometro, con l'ora. Valori inventati, come li porterebbe il
      // paziente: il programma non li giudica.
      const diaryDays = [-21, -20, -19, -18, -17, -16, -15];
      await insertEntry(tx, first.patientId, doctorId, {
        tipo: 'glicemie',
        data: dayFrom(-15),
        fonte: 'diario',
        valori: diaryDays.flatMap((d, i) =>
          (
            [
              ['prima_colazione', 104],
              ['dopo_pranzo', 146],
              ['prima_di_dormire', 121],
            ] as const
          ).map(([momento, base], k) => ({
            giorno: dayFrom(d),
            momento,
            valore: String(base + ((i * 7 + k * 5) % 13) - 6),
            unita: 'mg/dL' as const,
          })),
        ),
        note: 'Il paziente porta il diario della settimana.',
      });
      const fileDays = [-7, -6, -5, -4, -3, -2, -1];
      await insertEntry(tx, first.patientId, doctorId, {
        tipo: 'glicemie',
        data: dayFrom(-1),
        fonte: 'file',
        glucometro: 'Glucometro dimostrativo',
        valori: fileDays.flatMap((d, i) =>
          (
            [
              ['07:10', 99],
              ['12:45', 151],
              ['19:30', 128],
              ['22:50', 117],
            ] as const
          ).map(([ora, base], k) => ({
            giorno: dayFrom(d),
            ora,
            momento: 'non_indicato' as const,
            valore: String(base + ((i * 5 + k * 3) % 11) - 5),
            unita: 'mg/dL' as const,
          })),
        ),
      });
      // Il primo problema del paziente, per la telefonata che lo riguarda (D315).
      const [firstProblem] = await tx
        .select({ id: clinicalEntry.id })
        .from(clinicalEntry)
        .where(and(eq(clinicalEntry.patientId, first.patientId), eq(clinicalEntry.kind, 'problem')))
        .orderBy(clinicalEntry.createdAt)
        .limit(1);
      // Un promemoria di oggi, uno di tre giorni fa non ancora fatto, uno fra una settimana.
      await insertEntry(tx, first.patientId, doctorId, {
        tipo: 'misura',
        data: dayFrom(-30),
        parametro: 'peso',
        valore: '84',
        note: 'Ricontrollare il peso dopo la dieta',
        promemoria: dayFrom(0),
      });
      await insertEntry(tx, first.patientId, doctorId, {
        tipo: 'diario',
        data: dayFrom(-20),
        contatto: 'telefono',
        // Con l'evidenza nel testo (D315).
        testo: 'Telefonata dimostrativa: ==da richiamare== per l’esito degli **esami**.',
        promemoria: dayFrom(-3),
        problemi: firstProblem ? [firstProblem.id] : undefined,
      });
      // La nota del paziente, con l'evidenza (D315): una versione di un mese fa e quella di oggi,
      // nell'ordine in cui si scrivono.
      for (const [text, createdAt] of [
        ['Preferisce essere chiamato al pomeriggio.', new Date(`${dayFrom(-30)}T09:00:00Z`)],
        [
          '**Preferisce** essere chiamato ==dopo le 18==.\n- Vive da solo\n- Nota dimostrativa: paziente inventato',
          new Date(),
        ],
      ] as const)
        await tx
          .insert(patientNote)
          .values({ patientId: first.patientId, text, authorUserId: doctorId, createdAt });
      await insertEntry(tx, first.patientId, doctorId, {
        tipo: 'esame_obiettivo',
        data: dayFrom(-10),
        testo: 'Esame obiettivo dimostrativo',
        promemoria: dayFrom(7),
      });
      // Una nota con le parole di due diagnosi (D446): «Proponi i codici» ha che cosa proporre.
      await insertEntry(tx, first.patientId, doctorId, {
        tipo: 'diario',
        data: dayFrom(-5),
        contatto: 'studio',
        testo:
          'Controllo. Diabete mellito tipo 2 in buon compenso con dieta e metformina. Ipertensione arteriosa nota, valori a domicilio nella norma. Nota dimostrativa: paziente inventato.',
      });
      // Presidi per tre mesi: uno finito da rinnovare, uno che finisce fra una decina di giorni.
      for (const [product, startOn] of [
        ['Strisce reattive dimostrative per la glicemia', dayFrom(-95)],
        ['Lancette pungidito dimostrative', dayFrom(-80)],
      ] as const)
        await tx.insert(supplyPrescription).values({
          patientId: first.patientId,
          category: 'diabetici',
          product,
          monthlyQuantity: 50,
          unit: 'pezzi',
          months: 3,
          startOn,
          endOn: supplyEndOn(startOn, 3),
          createdBy: doctorId,
        });
    }
    if (second) {
      await tx.insert(exemption).values({
        patientId: second.patientId,
        code: 'DEMO',
        validFrom: dayFrom(-340),
        validTo: dayFrom(20),
        source: 'manual',
      });
    }
    // Genitori, tutori e familiari (D316), senza estrazioni casuali in più. Nella dimostrazione
    // solo maggiorenni (D149): la figlia come persona di riferimento del paziente delle schermate,
    // che lo assiste ed è incaricata di ricevere le informazioni e di esprimere il consenso (D421);
    // un amministratore di sostegno con la rappresentanza in ambito sanitario al paziente con
    // l'esenzione che scade, che Oggi porta alla cartella; la madre del più giovane, che non lo
    // rappresenta perché è maggiorenne. Persone inventate, con i recapiti del D12 (prefisso 000,
    // example.org).
    const youngest = people
      .map((x, i) => ({ patientId: pids[i]!, birthDate: x.birthDate }))
      .sort((a, b) => a.birthDate.localeCompare(b.birthDate))
      .at(-1);
    const demoRelatives = [
      first && {
        patientId: first.patientId,
        role: 'relative' as const,
        relationship: 'figlia',
        firstName: 'Anna',
        lastName: 'Esempio',
        phone: '000 0000031',
        email: 'anna.esempio@example.org',
        // Assiste il paziente ed è incaricata di ricevere le informazioni (D421).
        assists: true,
        informationDelegate: true,
      },
      second && {
        patientId: second.patientId,
        role: 'support_administrator' as const,
        healthRepresentation: true,
        firstName: 'Laura',
        lastName: 'Esempio',
        phone: '000 0000032',
        courtOrder: 'Decreto di nomina dimostrativo',
        validFrom: '2025-03-10',
      },
      youngest && {
        patientId: youngest.patientId,
        role: 'mother' as const,
        firstName: 'Maria',
        lastName: 'Esempio',
        phone: '000 0000033',
      },
    ];
    for (const r of demoRelatives)
      if (r) await tx.insert(patientRelative).values({ ...r, createdBy: doctorId });
    // Informative per i pazienti (D317): testi d'esempio dichiarati come tali, perché si possano
    // provare le stampe. Il programma non scrive testo legale: quello vero lo scrive lo studio.
    // Quella sull'AFT resta da scrivere, come in uno studio appena avviato.
    await tx.insert(studioNotice).values([
      {
        studioId: st!.id,
        kind: 'studio',
        title: 'Informativa dello studio (esempio)',
        text: 'Testo d’esempio della dimostrazione. Qui lo studio scrive la sua informativa sul trattamento dei dati personali dei pazienti, che consegna da firmare.\n\nIl programma non propone testi: quello vero si scrive in Strumenti › Informative per i pazienti.',
        authorUserId: doctorId,
      },
      {
        studioId: st!.id,
        kind: 'fascicolo',
        title: 'Informativa sul Fascicolo sanitario elettronico (esempio)',
        text: 'Testo d’esempio della dimostrazione. Qui lo studio mette l’informativa sul Fascicolo sanitario elettronico che consegna ai pazienti con i consensi alla consultazione.',
        authorUserId: doctorId,
      },
    ]);
    // Una scala dello studio inventata (D468): le scale vere di altri autori le aggiunge lo studio
    // che ha il diritto di usarle; la dimostrazione ne mostra una d'esempio.
    const demoScaleText = `Scala d’esempio dello studio
Fonte: esempio della dimostrazione, non è una scala clinica
Istruzioni: una risposta per voce; il totale lo scrive il medico.

Uscire di casa
Da solo = 2
Con aiuto = 1
Non esce = 0

Salire le scale
Senza fatica = 2
Con il corrimano = 1
Non sale = 0`;
    const parsed = parseStudioScaleText(demoScaleText);
    if (!parsed.ok) throw new Error(parsed.errori.join(' '));
    await tx.insert(studioScale).values({
      studioId: st!.id,
      scaleKey: studioScaleKey(parsed.scala.nome),
      version: 1,
      name: parsed.scala.nome,
      source: parsed.scala.fonte,
      instructions: parsed.scala.istruzioni,
      items: parsed.scala.voci,
      sourceText: demoScaleText,
      declaration: STUDIO_SCALE_DECLARATION,
      authorUserId: doctorId,
    });
  });

  // Ripetizioni preparate dalla segreteria, in attesa della firma del medico.
  await withActor(db, secretaryId, async (tx) => {
    for (const r of toSign) {
      const [rx] = await tx
        .insert(prescription)
        .values({
          patientId: r.patientId,
          archiveId: arc!.id,
          kind: 'pharma_ssn',
          status: 'to_sign',
          preparedBy: secretaryId,
        })
        .returning();
      await tx.insert(prescriptionLine).values({
        prescriptionId: rx!.id,
        position: 1,
        therapyId: r.therapyId,
        drugAic: r.drug.drugAic,
        drugName: r.drug.drugName,
        activeIngredient: r.drug.activeIngredient,
        byActiveIngredient: true,
        quantity: 1,
        posologyText: posologyText(r.drug),
      });
    }
    // Una lettura di un referto preparata dalla segreteria, in attesa del medico (D371): il file è
    // un PDF inventato, con il nome e il codice fiscale del paziente inventato.
    const at = people.findIndex((p) => p.status === 'active');
    const who = people[at]!;
    const reportDate = studioDate(new Date(midnight - 2 * 86_400_000));
    const rows = [
      { esame: 'Glucosio', valore: '104', unita: 'mg/dl', minimo: '70', massimo: '99' },
      { esame: 'Creatinina', valore: '0,9', unita: 'mg/dl', minimo: '0,5', massimo: '1,1' },
      { esame: 'Colesterolo totale', valore: '186', unita: 'mg/dl', intervallo: '< 200' },
    ];
    const pdf = await demoLabReport(who, reportDate, rows);
    const [reading] = await tx
      .insert(labReading)
      .values({
        patientId: pids[at]!,
        reportDate,
        laboratory: 'Laboratorio dimostrativo',
        fiscalCode: who.fiscalCode,
        method: 'testo',
        results: rows,
        note: 'Referto arrivato per posta elettronica (esempio)',
        fileName: 'referto-dimostrativo.pdf',
        mediaType: 'application/pdf',
        sizeBytes: pdf.length,
        sha256: createHash('sha256').update(pdf).digest('hex'),
        preparedBy: secretaryId,
      })
      .returning({ id: labReading.id });
    await tx.insert(labReadingContent).values({ readingId: reading!.id, content: pdf });
  });

  return { passwords, appointmentsToday: APPOINTMENTS_TODAY, toSign: toSign.length };
}

/** Un referto di laboratorio inventato, in PDF con il testo come lo scrive un laboratorio (D371). */
export async function demoLabReport(
  p: { firstName: string; lastName: string; fiscalCode: string },
  day: string,
  rows: {
    esame: string;
    valore: string;
    unita: string;
    minimo?: string;
    massimo?: string;
    intervallo?: string;
  }[],
  /** Le righe inventate del refertante sotto la tabella, per le frasi del refertante (D473). */
  note: readonly string[] = [],
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle('Referto di laboratorio inventato per la dimostrazione');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const sheet = doc.addPage([595, 842]);
  const put = (text: string, x: number, y: number) =>
    sheet.drawText(text, { x, y, size: 11, font });
  [
    'Laboratorio dimostrativo - referto inventato',
    `Paziente: ${p.lastName} ${p.firstName}`,
    `Codice fiscale: ${p.fiscalCode}`,
    `Data referto: ${day.split('-').reverse().join('/')}`,
  ].forEach((l, i) => put(l, 50, 780 - i * 18));
  const cols = [50, 230, 320, 400];
  ['Esame', 'Risultato', 'Unità', 'Valori di riferimento'].forEach((h, i) => put(h, cols[i]!, 680));
  rows.forEach((r, i) =>
    [r.esame, r.valore, r.unita, r.intervallo ?? `${r.minimo} - ${r.massimo}`].forEach((x, k) =>
      put(x, cols[k]!, 655 - i * 20),
    ),
  );
  note.forEach((l, i) => put(l, 50, 655 - (rows.length + 2) * 20 - i * 18));
  return Buffer.from(await doc.save());
}
