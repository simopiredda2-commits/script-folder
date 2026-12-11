import cookie from '@fastify/cookie';
import { COMPANY_BRAND, PRODUCT_NAME } from '@mmg/brand';
import { eq, sql } from 'drizzle-orm';
import { prescription } from './db/schema';
import Fastify, { type FastifyInstance } from 'fastify';
import { z, ZodError } from 'zod';
import {
  type Actor,
  allowedBeforePasswordChange,
  createAuthService,
  MUST_CHANGE_PASSWORD_ERROR,
  SERVICE_BUSY_ERROR,
} from './auth/service';
import { createIdentityService } from './auth/identity-service';
import { LOGIN_SOURCE_LIMITS, type LoginSourceLimits } from './auth/login-sources';
import { createCertificateService } from './certificates/service';
import { createWorkInjuryService } from './work-injury/service';
import { createOccupationalDiseaseService } from './occupational-disease/service';
import { createInfectiousDiseaseService } from './infectious-disease/service';
import { createDisabilityCertificateService } from './disability-certificate/service';
import type { Config } from './config';
import { REGIONAL_PACKAGES } from '@mmg/regions';
import { regionalCredentialsOf } from './credentials/registry';
import { createCredentialService, type RegionalCredentialRuntime } from './credentials/service';
import { isPoolTimeout, type Database } from './db/client';
import { registerAuthRoutes, SESSION_COOKIE } from './http/auth-routes';
import { registerIdentityRoutes } from './http/identity-routes';
import { registerRegistryRoutes } from './http/regional-registry-routes';
import { registerReadyRoutes } from './http/ready-routes';
import { createReadyAppointments } from './ready/appointments';
import { createReadyRequests, type ReadyRequests } from './ready/requests';
import { createReadyService, type ReadyClientFactory, type ReadyService } from './ready/service';
import { unrefTimer } from './timers';
import { registerReportRoutes } from './http/report-routes';
import { registerHomeCareRoutes } from './http/home-care-routes';
import { registerGovernanceRoutes } from './http/governance-routes';
import { registerSearchRoutes } from './http/search-routes';
import { registerScaleRoutes } from './http/scale-routes';
import { registerReportWordsRoutes } from './http/report-words-routes';
import { registerStudioScaleRoutes } from './http/studio-scale-routes';
import { registerInfluenzaRoutes } from './http/influenza-routes';
import { registerIntegratedCareRoutes } from './http/integrated-care-routes';
import { registerPpipRoutes } from './http/ppip-routes';
import { registerSiapRoutes } from './http/siap-routes';
import { createRegistryService, type RegistryRuntime } from './regional-registry/service';
import { ReferenceUpdateScheduler } from './reference/scheduler';
import { registerIdentitySimulatorRoutes } from './http/identity-simulator-routes';
import { registerLockRoutes } from './http/lock-routes';
import { registerServiceRoutes } from './http/service-routes';
import { registerCertificateRoutes } from './http/certificate-routes';
import { registerWorkInjuryRoutes } from './http/work-injury-routes';
import { registerOccupationalDiseaseRoutes } from './http/occupational-disease-routes';
import { registerInfectiousDiseaseRoutes } from './http/infectious-disease-routes';
import { registerDisabilityCertificateRoutes } from './http/disability-certificate-routes';
import { registerSs3CertificateRoutes } from './http/ss3-certificate-routes';
import { registerDeathCertificateRoutes } from './http/death-certificate-routes';
import { createSs3CertificateService } from './ss3-certificate/service';
import { createDeathCertificateService } from './death-certificate/service';
import { registerClinicalRoutes } from './http/clinical-routes';
import { registerAttachmentRoutes } from './http/attachment-routes';
import { registerPhoneScanRoutes } from './http/phone-scan-routes';
import { registerDesktopScannerRoutes } from './http/desktop-scanner-routes';
import { registerFollowUpRoutes } from './http/followup-routes';
import { registerLabLimitRoutes } from './http/lab-limit-routes';
import { registerCodeProposalRoutes } from './http/code-proposal-routes';
import { registerSourceSearchRoutes } from './http/source-search-routes';
import { registerLabReadingRoutes } from './http/lab-reading-routes';
import { registerFseRoutes } from './http/fse-routes';
import { registerContextCallRoutes } from './http/context-call-routes';
import { createPssService } from './fse/service';
import { registerNoticeRoutes } from './http/notice-routes';
import { registerPrivacyRoutes } from './http/privacy-routes';
import { registerAftRoutes } from './http/aft-routes';
import { registerChatRoutes } from './http/chat-routes';
import { type ChatService, createChatEvents, createChatService } from './chat/service';
import { createAftService } from './aft/service';
import { registerCredentialRoutes } from './http/credentials-routes';
import { registerDoctorProfileRoutes } from './http/doctor-profile-routes';
import {
  registerRegionalSimulatorRoutes,
  type SimulatedAccessPage,
} from './http/regional-simulator-routes';
import { HttpError, isClientError } from './http/errors';
import { registerPatientRoutes } from './http/patient-routes';
import { registerPrescriptionRoutes } from './http/prescription-routes';
import { registerRaoRoutes } from './http/rao-routes';
import { registerReferenceRoutes } from './http/reference-routes';
import { registerReferenceUpdateRoutes } from './http/reference-update-routes';
import { registerReminderRoutes } from './http/reminder-routes';
import { registerAgendaRoutes, registerRequestAssistRoutes } from './http/agenda-routes';
import { createRequestAssist } from './agenda/request-assist';
import { createAgendaService } from './agenda/service';
import { registerTherapyRoutes } from './http/therapy-routes';
import { registerTodayRoutes } from './http/today-routes';
import { registerWebRoutes } from './http/web-routes';
import { registerTemplateRoutes } from './http/template-routes';
import { registerArchiveAdminRoutes } from './admin/archive-routes';
import { registerStudioListRoutes } from './admin/list-routes';
import { registerPrintRoutes } from './admin/print-routes';
import { registerStudioAdminRoutes } from './admin/studio-routes';
import { registerUserAdminRoutes } from './admin/user-routes';
import { registerPatientAdminRoutes } from './http/patient-admin-routes';
import { registerImportRoutes } from './import/routes';
import { createTemplateService } from './templates/service';
import { createRulesCheck } from './prescriptions/rules-check';
import { createDpcmService, type DpcmRegional } from './prescriptions/dpcm';
import { createNreLots } from './prescriptions/nre-lots';
import { createPrescriptionService, type PrescriptionDeps } from './prescriptions/service';
import { raoSources } from './rao/tables';
import { studioSendTimeoutMs } from './admin/studio-service';
import {
  type FseGatewayClient,
  SIMULATED_FSE_AUDIENCE,
  SimulatedDocumentSigner,
  SimulatedFseGateway,
  SimulatedGateway,
  SimulatedDigitalIdentity,
  SimulatedReminderSender,
  SimulatedSecondFactor,
  SIMULATED_SOFTWARE_CODE,
  isSimulatedAuthorizationPage,
  SimulatedSickLeaveGateway,
  type DigitalIdentityGateway,
  type DocumentSigner,
  type GatewaySystem,
  type PrescriptionGateway,
  type ReminderSender,
  type RegionalAuthorizationGateway,
  type RegionalCredentials,
  type RegionalPrescription,
  type SecondFactorGateway,
  type SimulatedValidity,
  type SickLeaveGateway,
  SimulatedAdditionalServicesPortal,
  type AdditionalServicesPortal,
  type FseCredentials,
  type RegionalContextCall,
  type RegionalFsePublication,
  SimulatedInailCmi,
  type InailCmiGateway,
  type IntegratedCarePortal,
} from '@mmg/integrations';
import { gatewayChoice } from './fse/gateways';
import { createRegionalQueue, type RegionalQueue } from './fse/regional-queue';
import {
  contextCallChoice,
  fsePublicationChoice,
  prescriptionChoice,
  registryChoice,
  registryRegions,
} from './regions/integrations';
import { studioRegion, studioRegionCode } from './regions/region';
import { loadMappings } from '@mmg/reference';
import { ReferenceData } from './reference/lookup';
import { ReferenceUpdates } from './reference/updates-service';
import { technicalLogOptions } from './logging';
import { createReminderService } from './reminders/service';

// I messaggi di validazione arrivano all'interfaccia: in italiano, come il resto (D85).
z.config(z.locales.it());

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Rotta raggiungibile senza sessione. */
    public?: boolean;
    /**
     * Rotta che la pagina chiama da sola (versione e avvisi, D406): vuole la sessione ma non conta
     * come attività, così non tiene aperta una sessione lasciata senza nessuno.
     */
    passive?: boolean;
    /** Rotta sui dati di un paziente: deve passare dalla guardia e scrivere il registro. */
    patientScoped?: boolean;
  }
  interface FastifyRequest {
    actor?: Actor;
  }
  interface FastifyInstance {
    patientScopedRoutes: { method: string; url: string }[];
    allRoutes: { method: string; url: string }[];
    /** La coda verso il Fascicolo regionale (D280): le prove la fanno girare a mano. */
    fseRegionalQueue: RegionalQueue;
    /** L'app dello studio (D451): le prove chiamano i giri da sé. */
    readyService: ReadyService;
    readyRequests: ReadyRequests;
    /** La chat interna (D479): le prove chiamano la pulizia da sé. */
    chatService: ChatService;
  }
}

export interface AppDeps {
  db: Database;
  config: Pick<Config, 'encryptionKey' | 'sessionMaxHours' | 'cookieSecure'> &
    Partial<
      Pick<
        Config,
        'environment' | 'trustedProxies' | 'regionalSoftwareCodes' | 'webDir' | 'appListTime'
      >
    >;
  now?: () => Date;
  /**
   * Registro tecnico del servizio sull'uscita standard, senza dati dei pazienti (`logging.ts`).
   * Le prove gli passano un flusso da leggere.
   */
  logger?: boolean | { stream: NodeJS.WritableStream };
  /**
   * I servizi delle ricette. Per difetto i simulatori, legati ai simulatori del secondo fattore:
   * nessuna chiamata a servizi reali (regola 7). `sistema_ts` riceve la ricetta bianca; `regional`,
   * se c'è, prende il posto del simulatore del pacchetto della regione dello studio, con le parole
   * e le scelte della regione (D300): lotti di NRE e ricetta rossa in DPCM se li sa dare.
   */
  gateways?: Partial<Record<GatewaySystem, PrescriptionGateway>>;
  /**
   * La ricetta SSN della regione, uguale per ogni regione: le prove, per esempio una regione con le
   * sue parole o con il prescrittore esterno (D300). Per difetto quella del pacchetto della regione
   * dello studio.
   */
  prescription?: RegionalPrescription;
  /**
   * Ricetta rossa in DPCM (D270): ogni quanto la coda prova invii, esiti e annullamenti (per
   * difetto un minuto; null la ferma, le prove la fanno girare a mano) e l'attesa fra due file dello
   * stesso medico (per difetto 2 secondi, 6.1.1).
   */
  dpcm?: { intervalMs?: number | null; minIntervalMs?: number };
  /**
   * Secondo fattore (Id-Sessione, D102) del Sistema TS e del servizio della regione. Per difetto i
   * simulatori: quello nazionale e quello del pacchetto di ogni regione (D301). `regional`, se c'è,
   * vale per ogni regione (le prove).
   */
  secondFactor?: { sistema_ts?: SecondFactorGateway; regional?: SecondFactorGateway };
  /** Certificati di malattia all'INPS tramite il Sistema TS. Per difetto il simulatore. */
  sickLeaveGateway?: SickLeaveGateway;
  /**
   * Accesso con SPID o CIE della regione (D109). Per difetto il simulatore del pacchetto di ogni
   * regione che lo ha (D301), con il ritorno interno al programma: quello vero lo registra la
   * Regione (D103). Dato qui, vale per ogni regione (le prove). Il `client_id` è come il programma
   * si presenta alla regione per ogni medico (D266).
   */
  regional?: { gateway: RegionalAuthorizationGateway; redirectUri?: string };
  /**
   * Le credenziali dei servizi delle regioni, per chiave del pacchetto: le prove, per esempio una
   * regione con le sue parole, il suo secondo fattore e il suo accesso (D301); null, una regione
   * senza credenziali. Per difetto quelle dei pacchetti.
   */
  regionalCredentials?: Readonly<Record<string, RegionalCredentials | null>>;
  /** Controlli prima dell'invio delle ricette (regole di prescrizione). */
  preSendChecks?: PrescriptionDeps['preSendChecks'];
  /** Email e SMS del promemoria. Per difetto il simulatore (regola 7). */
  reminderSender?: ReminderSender;
  /** Tempo massimo di attesa dell'invio delle ricette, in millisecondi (D94). */
  sendTimeoutMs?: number;
  /** Solo per le prove: come si fissano i dati del promemoria all'invio (D232). */
  buildPromemoria?: PrescriptionDeps['buildPromemoria'];
  /**
   * Gateway del Fascicolo e firma PAdES del medico (tappa 11). Per difetto i simulatori: il
   * simulatore rilascia i certificati del programma all'avvio, solo in memoria (regola 7).
   */
  fse?: {
    /**
     * Il cliente del Gateway: dato qui, vale per ogni regione (le prove). Per difetto uno per
     * regione, con i certificati della regione dello studio (D298).
     */
    gateway?: FseGatewayClient;
    /**
     * I certificati del Gateway di una regione, dal suo codice («010»): li danno i referenti della
     * Regione. Per difetto, con il simulatore, una coppia di prova per regione.
     */
    credentialsFor?: (regionCode: string) => FseCredentials | null;
    audience: string;
    signer: DocumentSigner;
    /**
     * Il Gateway simulato su cui il programma valida: i simulatori del Fascicolo delle regioni vi
     * pubblicano (D280). Senza, uno loro.
     */
    simulator?: SimulatedFseGateway;
    /**
     * La pubblicazione nel Fascicolo della regione. Per difetto quella del pacchetto della regione
     * dello studio del medico, oggi il simulatore (D297); data qui, vale per ogni regione (le prove).
     */
    regional?: RegionalFsePublication;
  };
  /**
   * Coda verso il Fascicolo regionale (D280): ogni quanto lavora (per difetto un minuto; null la
   * ferma, le prove la fanno girare a mano), l'attesa fra due messaggi e il fermo dalle 00 alle 07
   * (per difetto solo con il servizio vero).
   */
  fseQueue?: { intervalMs?: number | null; minIntervalMs?: number; quietHours?: boolean };
  /**
   * Aggiornamento delle banche dati (D156). Per difetto nessuno: in sviluppo e nelle prove il
   * servizio non scarica nulla (regola 7); in produzione lo prepara server.ts dalla configurazione.
   */
  referenceUpdates?: ReferenceUpdates;
  /**
   * Attese dopo le password sbagliate, per indirizzo e postazione (D188). Per difetto i valori
   * del servizio (LOGIN_SOURCE_LIMITS); `null` le spegne, solo nelle prove che guardano il conto.
   */
  loginSources?: LoginSourceLimits | null;
  /**
   * Accesso con SPID o CIE al programma, per il ripristino delle credenziali (D189). Per difetto il
   * simulatore, con un codice del programma di prova e i ritorni interni: quelli veri li assegna
   * l'accreditamento come fornitore di servizi (da completare). Con il simulatore, in produzione, il
   * ripristino è spento.
   */
  identity?: { gateway: DigitalIdentityGateway; clientId: string };
  /**
   * L'anagrafe regionale degli assistiti (D197, D302): esenzioni e scelte del medico. Per difetto
   * quella del pacchetto della regione dello studio, oggi il simulatore, senza assistiti; data qui
   * (le prove, o un adattatore dalla configurazione) vale per ogni regione, con il suo nome. Con il
   * simulatore, in produzione, l'anagrafe è spenta.
   */
  registry?: RegistryRuntime;
  /**
   * L'app dello studio (Ready!, D451): per difetto le chiamate firmate verso l'indirizzo che dà
   * lo studio; nelle prove il simulatore. `intervalMs`: ogni quanto si guarda se l'elenco è
   * cambiato (per difetto 5 minuti; null = mai, come nelle prove che chiamano il giro da sé).
   */
  ready?: { client?: ReadyClientFactory; intervalMs?: number | null };
  /**
   * L'ora del controllo di ogni notte sull'anagrafe, per regione (chiave del pacchetto, «02:30»):
   * per difetto nessuna.
   */
  registryTimes?: Readonly<Record<string, string>>;
  /**
   * Portale regionale per la distinta delle prestazioni aggiuntive (D212). Per difetto il
   * simulatore: il collegamento vero si scrive quando Regione e ASL diranno come; con il
   * simulatore, in produzione, l'invio è spento.
   */
  ppipPortal?: AdditionalServicesPortal;
  /**
   * Le chiamate di contesto, come l'apertura del Fascicolo regionale dalla cartella (D220). Per
   * difetto quelle del pacchetto della regione dello studio, oggi i simulatori (D297); date qui,
   * valgono per ogni regione (le prove, o adattatori veri dalla configurazione). Con i simulatori,
   * in produzione, restano spente.
   */
  contextCalls?: readonly RegionalContextCall[];
  /**
   * Il servizio dei gestionali dell'INAIL per il certificato di infortunio (D319): per difetto il
   * simulatore. `software` è il programma nel tracciamento, `timeoutMs` il tempo massimo di un invio.
   */
  inail?: { gateway: InailCmiGateway; software?: string; timeoutMs?: number };
  /**
   * Il portale della scheda per paziente del governo clinico (D410): dato qui, vale per ogni
   * regione (le prove); altrimenti quello del pacchetto della regione, oggi il simulatore. Con il
   * simulatore, in produzione, l'invio è spento.
   */
  integratedCarePortal?: IntegratedCarePortal;
  /**
   * La chat interna (D479): `stream` accende gli avvisi in tempo reale (per difetto sì; spenti
   * nella dimostrazione, dove la pagina chiede lo stato a intervalli); `purgeIntervalMs` è ogni
   * quanto si cancellano i messaggi oltre i 10 giorni (per difetto ogni ora; null = mai, come nelle
   * prove che la chiamano da sé); `heartbeatMs` il battito del flusso degli avvisi.
   */
  chat?: { stream?: boolean; purgeIntervalMs?: number | null; heartbeatMs?: number };
}

export function buildApp({
  db,
  config,
  now,
  logger = false,
  secondFactor = {},
  regional: regionalAccess,
  regionalCredentials: credentialsOverride,
  gateways = {},
  prescription: prescriptionOverride,
  dpcm: dpcmOptions = {},
  sickLeaveGateway = new SimulatedSickLeaveGateway({ now }),
  preSendChecks,
  reminderSender = new SimulatedReminderSender(),
  sendTimeoutMs,
  buildPromemoria,
  fse = defaultFse(now),
  fseQueue: fseQueueOptions = {},
  referenceUpdates = new ReferenceUpdates(db, null, now ? { now } : {}),
  loginSources,
  identity = { gateway: new SimulatedDigitalIdentity({ now }), clientId: 'SIMULATORE_IDENTITA' },
  registry: registryOverride,
  registryTimes = {},
  ready: readyOptions = {},
  ppipPortal = new SimulatedAdditionalServicesPortal(),
  contextCalls,
  inail = { gateway: new SimulatedInailCmi(now ? { now } : {}) },
  integratedCarePortal,
  chat: chatOptions = {},
}: AppDeps): FastifyInstance {
  // Indirizzo della richiesta (`req.ip`, nel registro dei tentativi falliti): senza proxy fidati
  // è quello della connessione e X-Forwarded-For non conta; con APP_PROXY_FIDATI è quello del
  // cliente, scritto dal proxy fidato (tappa 14, revisione dei poteri dell'amministratore).
  const trusted = config.trustedProxies ?? [];
  const app = Fastify({
    logger:
      logger === false ? false : technicalLogOptions(logger === true ? undefined : logger.stream),
    trustProxy: trusted.length > 0 ? [...trusted] : false,
  });
  const auth = createAuthService({
    db,
    encryptionKey: config.encryptionKey,
    sessionMaxHours: config.sessionMaxHours,
    issuer: PRODUCT_NAME,
    now,
    loginSources,
  });

  app.decorate('patientScopedRoutes', [] as { method: string; url: string }[]);
  app.decorate('allRoutes', [] as { method: string; url: string }[]);
  app.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    for (const m of methods) {
      if (m === 'HEAD') continue;
      app.allRoutes.push({ method: m, url: route.url });
      if (route.config?.patientScoped) app.patientScopedRoutes.push({ method: m, url: route.url });
    }
  });

  void app.register(cookie);

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply
        .status(err.statusCode)
        .send(
          err.details === undefined
            ? { errore: err.message }
            : { errore: err.message, dettagli: err.details },
        );
    }
    if (err instanceof ZodError) {
      return reply.status(400).send({ errore: 'Dati non validi', dettagli: err.issues });
    }
    // Tutte le connessioni del database occupate oltre l'attesa massima (db/client.ts): il servizio
    // è occupato, non rotto. Chi chiede riprova; nei log solo il fatto.
    if (isPoolTimeout(err)) {
      req.log.warn('nessuna connessione libera al database entro l’attesa massima');
      return reply.status(503).send({ errore: SERVICE_BUSY_ERROR });
    }
    // Una richiesta che Fastify rifiuta prima della rotta (corpo che non è JSON, troppo grande, di
    // un tipo non ammesso): l'errore è di chi chiede, con il suo codice. Nel registro tecnico basta
    // la riga della richiesta: il messaggio di JSON.parse cita il testo ricevuto.
    if (isClientError(err)) {
      return reply.status(err.statusCode).send({
        errore: err.statusCode === 413 ? 'Dati inviati troppo grandi' : 'Richiesta non valida',
      });
    }
    // Con l'errore come oggetto: passa dal serializzatore, che non scrive i valori (logging.ts);
    // con la rotta, che dice dove (il modello del percorso, senza identificativi).
    // Con `req.log.error(err)` pino scriverebbe il messaggio intero.
    req.log.error({ err, route: req.routeOptions.url }, 'Errore interno');
    return reply.status(500).send({ errore: 'Errore interno' });
  });

  // Una richiesta senza rotta: la risposta di Fastify scriverebbe nel registro tecnico l'indirizzo
  // intero, con il testo di una ricerca nei parametri (logging.ts).
  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ errore: 'Indirizzo non trovato' }),
  );

  // Le risposte del servizio non restano nella memoria del browser: sono dati dei pazienti, anche
  // su un computer dello studio usato da più persone (D407). Chi manda un file con altre regole di
  // memoria lo dice da sé (l'interfaccia costruita, web-routes.ts).
  app.addHook('onSend', async (_req, reply, payload) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    reply.header('x-content-type-options', 'nosniff');
    return payload;
  });

  // Ogni rotta non pubblica richiede una sessione valida e non bloccata.
  app.addHook('preHandler', async (req) => {
    if (req.routeOptions.config?.public) return;
    const token = req.cookies[SESSION_COOKIE];
    if (!token) throw new HttpError(401, 'Accesso necessario');
    const r = await auth.authenticate(token, { passive: !!req.routeOptions.config?.passive });
    if (r.status === 'invalid') throw new HttpError(401, 'Sessione non valida o scaduta');
    if (r.status === 'locked') {
      throw new HttpError(423, 'Sessione bloccata per inattività: inserisci il codice a 6 cifre');
    }
    // Password temporanea (tappa 14): prima di ogni altra cosa, la password nuova.
    if (
      r.actor.mustChangePassword &&
      !allowedBeforePasswordChange(req.method, req.routeOptions.url)
    ) {
      throw new HttpError(403, MUST_CHANGE_PASSWORD_ERROR, { devoCambiarePassword: true });
    }
    req.actor = r.actor;
  });

  app.get('/api/salute', { config: { public: true } }, async () => {
    await db.execute(sql`select 1`);
    return { stato: 'ok' };
  });

  registerAuthRoutes(app, auth, {
    cookieSecure: config.cookieSecure,
    now: now ?? (() => new Date()),
  });
  registerLockRoutes(app, db, now ?? (() => new Date()));
  registerServiceRoutes(app, db, now ?? (() => new Date()));
  // Le credenziali dei servizi (D100, D301): il secondo fattore del Sistema TS e, per ogni regione
  // con un pacchetto che le ha, i servizi del pacchetto (oggi i simulatori), con il codice che la
  // regione assegna al programma dalla configurazione.
  const nationalSecondFactor =
    secondFactor.sistema_ts ??
    new SimulatedSecondFactor('sistema_ts', { now, label: 'Sistema TS' });
  const regionalInfos = REGIONAL_PACKAGES.flatMap((pkg) => {
    const all = regionalCredentialsOf([pkg]);
    const info =
      credentialsOverride && Object.hasOwn(credentialsOverride, pkg.key)
        ? credentialsOverride[pkg.key]
        : all.find((r) => r.main)?.credentials;
    // Le credenziali dei progetti della regione, come la gestione integrata (D410), restano.
    return [
      ...(info ? [{ region: pkg.key, credentials: info, main: true }] : []),
      ...all
        .filter((r) => !r.main)
        .map((r) => ({ region: pkg.key, credentials: r.credentials, main: false })),
    ];
  });
  const regionalCredentials: RegionalCredentialRuntime[] = regionalInfos.map(
    ({ region, credentials: info, main }) => ({
      region,
      info,
      // Il secondo fattore dato qui è quello delle ricette della regione: un progetto ha il suo.
      secondFactor:
        (main ? secondFactor.regional : undefined) ?? info.secondFactor?.({ now }) ?? null,
      strongAccess: info.strongAccess
        ? {
            gateway: regionalAccess?.gateway ?? info.strongAccess.gateway({ now }),
            redirectUri:
              regionalAccess?.redirectUri ??
              `/api/profilo/credenziali/${info.slug}/accesso-regionale/ritorno`,
          }
        : null,
      softwareCode: info.software
        ? (config.regionalSoftwareCodes?.[region] ?? SIMULATED_SOFTWARE_CODE)
        : null,
    }),
  );
  const credentials = createCredentialService({
    db,
    encryptionKey: config.encryptionKey,
    now: now ?? (() => new Date()),
    nationalSecondFactor,
    regional: regionalCredentials,
  });
  registerCredentialRoutes(app, credentials, {
    sessionCookie: SESSION_COOKIE,
    actorOf: async (token) => {
      if (!token) return null;
      const r = await auth.authenticate(token);
      return r.status === 'ok' ? r.actor : null;
    },
  });
  // Le pagine simulate dell'accesso con SPID o CIE, una per simulatore, con i suoi ritorni.
  const simulatedPages = new Map<RegionalAuthorizationGateway, SimulatedAccessPage>();
  for (const r of regionalCredentials) {
    const g = r.strongAccess?.gateway;
    if (!g || !isSimulatedAuthorizationPage(g)) continue;
    const page = simulatedPages.get(g);
    simulatedPages.set(g, {
      simulator: g,
      returns: [...(page?.returns ?? []), r.strongAccess!.redirectUri],
    });
  }
  if (simulatedPages.size > 0) registerRegionalSimulatorRoutes(app, [...simulatedPages.values()]);
  // Ripristino delle credenziali con SPID o CIE (D189).
  const identityReturns = ['/api/ripristino/ritorno', '/api/profilo/identita/ritorno'] as const;
  const identityService = createIdentityService({
    db,
    encryptionKey: config.encryptionKey,
    gateway: identity.gateway,
    clientId: identity.clientId,
    recoveryRedirectUri: identityReturns[0],
    linkRedirectUri: identityReturns[1],
    environment: config.environment ?? 'prova',
    now: now ?? (() => new Date()),
    loginSources: loginSources === undefined ? LOGIN_SOURCE_LIMITS : loginSources,
    confirmCode: (actor, code, address) => auth.confirmCode(actor, code, address),
  });
  registerIdentityRoutes(app, identityService, {
    cookieSecure: config.cookieSecure,
    sessionCookie: SESSION_COOKIE,
    actorOf: async (token) => {
      if (!token) return null;
      const r = await auth.authenticate(token);
      return r.status === 'ok' ? r.actor : null;
    },
  });
  if (identity.gateway instanceof SimulatedDigitalIdentity)
    registerIdentitySimulatorRoutes(app, identity.gateway, identityReturns);
  // Banche dati pubbliche importate da sync/ (tappa 5), consultate alla data (A5): anche le
  // terapie e la pagina Oggi le guardano, per i farmaci carenti (D202).
  const reference = new ReferenceData(db, loadMappings(), {
    now: now ?? (() => new Date()),
    expectedSince: (at) => referenceUpdates.expectedSince(at),
  });
  // Le ricette SSN della regione dello studio (D300): per difetto il simulatore del pacchetto, con
  // i simulatori del secondo fattore e dell'accesso regionale; la ricetta bianca al Sistema TS.
  // Un simulatore che sa dire se un Id-Sessione o un token vale: lo ricevono i simulatori delle
  // ricette, perché controllino il secondo fattore o il token di quella regione.
  const simulatedValidity = (g: { environment: string } | null | undefined) =>
    g &&
    g.environment === 'simulator' &&
    typeof (g as Partial<SimulatedValidity>).isValid === 'function'
      ? (g as unknown as SimulatedValidity)
      : undefined;
  const nationalGateway =
    gateways.sistema_ts ??
    new SimulatedGateway('sistema_ts', { sessions: simulatedValidity(nationalSecondFactor) });
  const prescriptions = prescriptionChoice(prescriptionOverride, (pkg) => {
    const rc = regionalCredentials.find((r) => r.region === pkg.key);
    return {
      ...(gateways.regional ? { gateway: gateways.regional } : {}),
      sessions: simulatedValidity(rc?.secondFactor),
      oauth: simulatedValidity(rc?.strongAccess?.gateway),
    };
  });
  // L'anagrafe regionale degli assistiti (D197, D302): quella della regione dello studio di ogni
  // paziente. Variazioni ascoltate subito; controllo di ogni notte per le regioni con l'ora.
  const regionsWithRegistry = registryRegions();
  const registryService = createRegistryService({
    db,
    registries: registryChoice(registryOverride, now ? { now } : {}),
    regions: regionsWithRegistry,
    environment: config.environment ?? 'prova',
    now: now ?? (() => new Date()),
  });
  const stopRegistryListener = registryService.listen((err) =>
    app.log.error({ err }, 'Variazione dell’anagrafe regionale non applicata'),
  );
  const registrySchedulers = new Map(
    Object.entries(registryTimes)
      .filter(([region]) => regionsWithRegistry.includes(region))
      .map(([region, time]) => [
        region,
        new ReferenceUpdateScheduler({
          time,
          now: now ?? (() => new Date()),
          run: () => registryService.syncAll('notte', region),
          lastStartedAt: async () => (await registryService.lastRun(region))?.startedAt ?? null,
          log: (message, err) => app.log.error({ err }, message),
        }),
      ]),
  );
  if (registrySchedulers.size)
    app.addHook('onReady', async () => {
      for (const scheduler of registrySchedulers.values()) await scheduler.start();
    });
  app.addHook('onClose', async () => {
    stopRegistryListener();
    for (const scheduler of registrySchedulers.values()) await scheduler.stop();
  });
  const prescriptionOfStudio = async (studioId: string) =>
    prescriptions.for(await studioRegion(db, studioId));
  registerPatientRoutes(app, db, {
    reference,
    now: now ?? (() => new Date()),
    prescriptionOf: prescriptionOfStudio,
    registryNamesOf: async (studioId: string) => (await registryService.forStudio(studioId)).names,
  });
  registerDoctorProfileRoutes(app, db, now ?? (() => new Date()));
  const readyService = createReadyService({
    db,
    encryptionKey: config.encryptionKey,
    now: now ?? (() => new Date()),
    ...(readyOptions.client ? { client: readyOptions.client } : {}),
    allowLocal: (config.environment ?? 'prova') === 'prova',
  });
  const readyRequests = createReadyRequests({
    db,
    now: now ?? (() => new Date()),
    ready: readyService,
  });
  const readyAppointments = createReadyAppointments({
    db,
    now: now ?? (() => new Date()),
    ready: readyService,
  });
  const agendaService = createAgendaService({
    db,
    now: now ?? (() => new Date()),
    onAppRequestStatus: (id, previous) => readyRequests.reply(id, previous),
    onAppRequestTaken: (id) => readyRequests.take(id),
    appCalendar: readyAppointments,
  });
  registerAgendaRoutes(app, agendaService);
  registerTodayRoutes(app, db, now ?? (() => new Date()), reference, readyAppointments);
  registerTherapyRoutes(app, db, now ?? (() => new Date()), reference);
  registerClinicalRoutes(app, db, now ?? (() => new Date()), reference);
  registerPrivacyRoutes(app, db, now ?? (() => new Date()));
  registerNoticeRoutes(app, db, now ?? (() => new Date()));
  registerAftRoutes(app, createAftService({ db, now: now ?? (() => new Date()) }));
  // La chat interna (D479): nello studio e nell'AFT, con gli avvisi in tempo reale.
  const chatEvents = createChatEvents();
  const chatService = createChatService({ db, now: now ?? (() => new Date()), events: chatEvents });
  app.decorate('chatService', chatService);
  registerChatRoutes(app, {
    service: chatService,
    events: chatEvents,
    stream: chatOptions.stream ?? true,
    heartbeatMs: chatOptions.heartbeatMs ?? 25_000,
    sessionCookie: SESSION_COOKIE,
    sessionOk: async (token) =>
      !!token && (await auth.authenticate(token, { passive: true })).status === 'ok',
  });
  let chatTimer: ReturnType<typeof setInterval> | null = null;
  let chatRun: Promise<unknown> | null = null;
  if (chatOptions.purgeIntervalMs !== null) {
    const every = chatOptions.purgeIntervalMs ?? 3_600_000;
    app.addHook('onReady', (done) => {
      chatTimer = unrefTimer(
        setInterval(() => {
          chatRun ??= chatService
            .purge()
            .catch((err: unknown) => app.log.error({ err }, 'pulizia della chat non riuscita'))
            .finally(() => {
              chatRun = null;
            });
        }, every),
      );
      done();
    });
  }
  app.addHook('onClose', async () => {
    if (chatTimer) clearInterval(chatTimer);
    await chatRun;
  });
  // Ricetta con esenzione: prima dei controlli, esenzioni rilette dall'anagrafe se non sono di adesso.
  const withRegistryRefresh =
    (check: NonNullable<PrescriptionDeps['preSendChecks']>): PrescriptionDeps['preSendChecks'] =>
    async (id, actor, input) => {
      const [row] = await db
        .select({ patientId: prescription.patientId, exemptionCode: prescription.exemptionCode })
        .from(prescription)
        .where(eq(prescription.id, id));
      if (row?.exemptionCode)
        await registryService
          .refreshIfStale(row.patientId, actor.userId)
          .catch((err: unknown) =>
            app.log.error(
              { err },
              'Controllo sull’anagrafe regionale prima della ricetta non riuscito',
            ),
          );
      return check(id, actor, input);
    };
  // Strumenti e amministrazione dello studio (tappa 14).
  const adminDeps = {
    db,
    now: now ?? (() => new Date()),
    sessionMaxHours: config.sessionMaxHours,
    referenceUpdates,
    environment: config.environment ?? 'prova',
    registry: registryService,
    registryNextRun: async (studioId: string) => {
      const region = await studioRegion(db, studioId);
      return (region ? registrySchedulers.get(region)?.next : null) ?? null;
    },
    prescriptionServiceName: async (studioId: string) =>
      (await prescriptionOfStudio(studioId))?.texts.service.name ?? null,
    regionalSendTimeout: async (studioId: string) => {
      const r = await prescriptionOfStudio(studioId);
      return r?.route === 'gateway' ? (r.sendTimeout ?? null) : null;
    },
  };
  registerStudioAdminRoutes(app, adminDeps);
  registerUserAdminRoutes(app, adminDeps);
  registerPrintRoutes(app, adminDeps);
  registerArchiveAdminRoutes(app, adminDeps);
  registerReportRoutes(app, { db, now: now ?? (() => new Date()) });
  registerReadyRoutes(app, {
    db,
    now: now ?? (() => new Date()),
    ready: readyService,
    requests: readyRequests,
  });
  app.decorate('readyService', readyService);
  app.decorate('readyRequests', readyRequests);
  // L'elenco per l'app: dopo un cambio, al controllo di ogni pochi minuti; e ogni notte all'ora
  // di APP_ELENCO_APP, se c'è. Un giro alla volta; alla chiusura quello in corso finisce.
  const readyError = (err: unknown) => app.log.error({ err }, 'Elenco per l’app non mandato');
  let readyTimer: ReturnType<typeof setInterval> | null = null;
  let readyRun: Promise<void> | null = null;
  const readyTick = () => {
    // L'elenco se è cambiato, le richieste nuove, le risposte che non erano arrivate.
    readyRun ??= readyService
      .sendLists('cambio', readyError)
      .then(() => readyRequests.syncAll(readyError))
      .then(() => readyRequests.retryReplies())
      .then(() => readyAppointments.refreshAll(readyError))
      .catch(readyError)
      .finally(() => {
        readyRun = null;
      });
  };
  if (readyOptions.intervalMs !== null) {
    const every = readyOptions.intervalMs ?? 300_000;
    app.addHook('onReady', (done) => {
      readyTimer = unrefTimer(setInterval(readyTick, every));
      done();
    });
  }
  const readyNight = config.appListTime
    ? new ReferenceUpdateScheduler({
        time: config.appListTime,
        now: now ?? (() => new Date()),
        run: () => readyService.sendLists('notte', readyError),
        lastStartedAt: () => readyService.lastListAt(),
        log: (message, err) => app.log.error({ err }, message),
      })
    : null;
  if (readyNight) app.addHook('onReady', async () => readyNight.start());
  app.addHook('onClose', async () => {
    if (readyTimer) clearInterval(readyTimer);
    await readyRun;
    await readyNight?.stop();
  });
  registerSiapRoutes(app, { db, now: now ?? (() => new Date()) });
  // Prestazioni aggiuntive (D212): catalogo, cartella, distinta del mese e invio predisposto.
  registerPpipRoutes(app, {
    db,
    now: now ?? (() => new Date()),
    reference,
    portal: ppipPortal,
    environment: config.environment ?? 'prova',
    sendTimeoutMs,
  });
  // Accessi a domicilio (D353): catalogo delle cure domiciliari e riepilogo del mese con il CSV.
  registerHomeCareRoutes(app, { db, now: now ?? (() => new Date()) });
  registerInfluenzaRoutes(app, { db, now: now ?? (() => new Date()) });
  registerGovernanceRoutes(app, { db, now: now ?? (() => new Date()) });
  registerIntegratedCareRoutes(app, {
    db,
    now: now ?? (() => new Date()),
    credentials,
    environment: config.environment ?? 'prova',
    ...(integratedCarePortal ? { portal: integratedCarePortal } : {}),
    ...(sendTimeoutMs !== undefined ? { sendTimeoutMs } : {}),
  });
  registerSearchRoutes(app, { db, now: now ?? (() => new Date()), ready: readyService });
  registerStudioListRoutes(app, adminDeps);
  // Pannello amministrativo del paziente e importazione da altri programmi (tappa 15).
  registerPatientAdminRoutes(app, adminDeps);
  registerImportRoutes(app, adminDeps);
  registerFollowUpRoutes(app, db, now ?? (() => new Date()));
  registerAttachmentRoutes(app, db, now ?? (() => new Date()));
  registerPhoneScanRoutes(app, db, now ?? (() => new Date()));
  registerDesktopScannerRoutes(app, db, now ?? (() => new Date()));
  registerLabReadingRoutes(app, db, now ?? (() => new Date()));
  registerLabLimitRoutes(app, db, now ?? (() => new Date()));
  registerCodeProposalRoutes(app, db, reference, now ?? (() => new Date()));
  registerSourceSearchRoutes(app, db, reference, now ?? (() => new Date()));
  registerReferenceRoutes(app, reference, now ?? (() => new Date()));
  registerScaleRoutes(app, { db });
  registerStudioScaleRoutes(app, db, now ?? (() => new Date()));
  registerReportWordsRoutes(app, db, now ?? (() => new Date()));
  // Tabelle RAO (D285): le trascrizioni non controllate solo nell'ambiente di prova.
  const rao = {
    sources: () => raoSources(),
    includeUnchecked: (config.environment ?? 'prova') === 'prova',
  };
  registerRaoRoutes(app, { db, reference, now: now ?? (() => new Date()), rao });
  // L'anagrafe regionale (D197–D199, D302): con le banche dati, per il nome del luogo di nascita dei
  // nuovi assistiti.
  registerRegistryRoutes(app, {
    db,
    registry: registryService,
    now: now ?? (() => new Date()),
    reference,
  });
  registerReferenceUpdateRoutes(app, db, referenceUpdates);
  // Alla chiusura si ferma l'orologio e il download in corso (il giro resta «interrotto»).
  app.addHook('onClose', async () => referenceUpdates.stop());
  // Lotti di NRE (D269) e ricetta rossa in DPCM (D270), dove la regione dello studio li dà.
  const nreLots = createNreLots({
    db,
    credentials,
    timeoutMs: async (studioId) => sendTimeoutMs ?? studioSendTimeoutMs(db, studioId),
  });
  const dpcm = createDpcmService({
    db,
    regionalOf: async (studioId) => {
      const r = await prescriptionOfStudio(studioId);
      return r?.route === 'gateway' && r.nreLots && r.dpcm ? (r as DpcmRegional) : null;
    },
    credentials,
    nreLots,
    now: now ?? (() => new Date()),
    producer: COMPANY_BRAND,
    ...(dpcmOptions.minIntervalMs !== undefined
      ? { minIntervalMs: dpcmOptions.minIntervalMs }
      : {}),
    equivalenceGroups: async (aics, date) =>
      new Map(
        [...(await reference.drugs(aics, date))].map(([aic, d]) => [aic, d.equivalenceGroup]),
      ),
    log: (message, err) => app.log.error({ err }, message),
    auto: dpcmOptions.intervalMs !== null,
  });
  if (dpcmOptions.intervalMs !== null) {
    const every = dpcmOptions.intervalMs ?? 60_000;
    app.addHook('onReady', (done) => {
      dpcm.start(every);
      done();
    });
  }
  // Alla chiusura la coda si ferma; un giro in corso finisce prima.
  app.addHook('onClose', async () => dpcm.stop());
  const prescriptionService = createPrescriptionService({
    db,
    national: nationalGateway,
    regional: prescriptions,
    credentials,
    now,
    // Per difetto le regole di prescrizione vere (tappa 4), con le banche dati (tappa 5).
    preSendChecks: withRegistryRefresh(preSendChecks ?? createRulesCheck({ db, now, reference })),
    sendTimeoutMs,
    ...(buildPromemoria ? { buildPromemoria } : {}),
    serviceCatalog: (date) => reference.serviceLookup(date),
    serviceNotes: (date) => reference.serviceNotes(date),
    // La terapia creata dalla riga alla firma prende i dati del farmaco dalla banca dati (D283).
    drugCards: async (aics, date) =>
      new Map(
        [...(await reference.drugs(aics, date))].map(([aic, d]) => [
          aic,
          {
            atc: d.atc,
            drugClass: d.drugClass,
            equivalenceGroup: d.equivalenceGroup,
            dpc: d.dpc,
          },
        ]),
      ),
    nreLots,
    dpcm,
    rao,
  });
  registerPrescriptionRoutes(app, prescriptionService, db, now ?? (() => new Date()));
  // Il pulsante dell'IA sulle richieste dei pazienti (D462): prepara le ricette come la
  // ripetizione delle terapie.
  registerRequestAssistRoutes(
    app,
    createRequestAssist({
      db,
      now: now ?? (() => new Date()),
      agenda: agendaService,
      prepareRepeat: prescriptionService.prepareRepeat,
    }),
  );
  registerReminderRoutes(
    app,
    createReminderService({
      db,
      sender: reminderSender,
      now,
      doctorCodeFor: async (studioId) => {
        const r = await prescriptionOfStudio(studioId);
        return r?.route === 'gateway' && r.reminderDoctorCode;
      },
    }),
  );
  // Modelli dei certificati (tappa 13): modelli ufficiali dagli atti, modelli dello studio.
  registerTemplateRoutes(app, createTemplateService({ db, now, reference }));
  registerCertificateRoutes(
    app,
    createCertificateService({
      db,
      gateway: sickLeaveGateway,
      sender: reminderSender,
      credentials,
      reference,
      now,
    }),
  );
  // Certificati di infortunio all'INAIL (D318): file XML per l'invio dal sito dell'INAIL.
  // Invio dal programma con il servizio dei gestionali dell'INAIL (D319), oggi con il simulatore.
  registerWorkInjuryRoutes(
    app,
    createWorkInjuryService({
      db,
      reference,
      now,
      credentials,
      inail: {
        gateway: inail.gateway,
        software: inail.software ?? 'SIMULATORE',
        ...(inail.timeoutMs !== undefined ? { timeoutMs: inail.timeoutMs } : {}),
      },
    }),
  );
  // Certificati di malattia professionale all'INAIL (D320): scheda per il servizio online
  // dell'INAIL, numero registrato dal medico, denuncia dell'art. 139.
  const occupationalDiseases = createOccupationalDiseaseService({ db, reference, now });
  registerOccupationalDiseaseRoutes(app, occupationalDiseases);
  // Segnalazioni delle malattie infettive all'ASL (D426).
  const infectiousDiseases = createInfectiousDiseaseService({ db, reference, now });
  registerInfectiousDiseaseRoutes(app, infectiousDiseases);
  const disabilityCertificates = createDisabilityCertificateService({ db, reference, now });
  registerDisabilityCertificateRoutes(app, disabilityCertificates);
  registerSs3CertificateRoutes(app, createSs3CertificateService({ db, now }));
  registerDeathCertificateRoutes(app, createDeathCertificateService({ db, now }));
  // Chiamate di contesto, come il Fascicolo regionale aperto dalla cartella (D220): le pagine dei
  // servizi della regione dello studio, oggi i simulatori del pacchetto (D297).
  registerContextCallRoutes(app, {
    db,
    credentials,
    calls: contextCallChoice(contextCalls, now ? { now } : {}),
    environment: config.environment ?? 'prova',
  });
  // Il Gateway del Fascicolo con i certificati della regione dello studio (D298).
  const fseGateways = gatewayChoice({
    ...(fse.gateway ? { override: fse.gateway } : {}),
    ...(fse.simulator ? { transport: fse.simulator } : {}),
    ...(fse.credentialsFor ? { credentialsFor: fse.credentialsFor } : {}),
    ...(now ? { now } : {}),
  });
  // Profilo Sanitario Sintetico al Fascicolo della regione dello studio (D280, D297): la coda con
  // le politiche di invio della regione.
  const regionalQueue = createRegionalQueue({
    db,
    publication: fsePublicationChoice(fse.regional, {
      ...(now ? { now } : {}),
      gateway: fse.simulator ?? new SimulatedFseGateway({ now }),
      application: FSE_APPLICATION,
    }),
    credentials,
    now: now ?? (() => new Date()),
    ...(fseQueueOptions.minIntervalMs !== undefined
      ? { minIntervalMs: fseQueueOptions.minIntervalMs }
      : {}),
    ...(fseQueueOptions.quietHours !== undefined ? { quietHours: fseQueueOptions.quietHours } : {}),
    log: (message, err) => app.log.error({ err }, message),
  });
  if (fseQueueOptions.intervalMs !== null) {
    const every = fseQueueOptions.intervalMs ?? 60_000;
    app.addHook('onReady', (done) => {
      regionalQueue.start(every);
      done();
    });
  }
  app.addHook('onClose', async () => regionalQueue.stop());
  app.decorate('fseRegionalQueue', regionalQueue);
  registerFseRoutes(
    app,
    db,
    (studioId) => regionalQueue.publicationOfStudio(studioId),
    createPssService({
      db,
      gatewayFor: async (studioId) => fseGateways.for(await studioRegionCode(db, studioId)),
      gatewayAudience: fse.audience,
      signer: fse.signer,
      regional: regionalQueue,
      reference,
      now,
    }),
  );
  // L'interfaccia costruita, servita dal servizio in produzione (APP_INTERFACCIA, D406, D407).
  if (config.webDir) registerWebRoutes(app, config.webDir);
  return app;
}

/** Il programma che chiede ai servizi del Fascicolo delle regioni: nome, fornitore, versione. */
const FSE_APPLICATION = {
  id: PRODUCT_NAME.toUpperCase(),
  vendor: COMPANY_BRAND,
  version: '0.0.0',
};

/**
 * Simulatori del Gateway del Fascicolo e della firma, con i certificati di prova in memoria. Il
 * Fascicolo della regione simulato pubblica sullo stesso Gateway simulato su cui il programma
 * valida (D280).
 */
function defaultFse(now?: () => Date): NonNullable<AppDeps['fse']> {
  return {
    audience: SIMULATED_FSE_AUDIENCE,
    signer: new SimulatedDocumentSigner({ now }),
    simulator: new SimulatedFseGateway({ now }),
  };
}
