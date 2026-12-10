import { isIP } from 'node:net';
import { SIMULATED_SOFTWARE_CODE } from '@mmg/integrations';
import { REGIONAL_PACKAGES, type RegionalPackage } from '@mmg/regions';
import { parseTime } from './reference/scheduler';
import { parseKey } from './security/secrets';

/** Aggiornamento delle banche dati dal servizio (D156). */
export interface ReferenceUpdateConfig {
  /** Cartella dei dati di sync (il suo --dest). */
  dataDir: string;
  /** Cartella delle trascrizioni dei PDF. */
  transcriptionsDir?: string;
  /** «pubbliche» (sync/fonti.json), «esempio» (sito d'esempio in locale) o un file di fonti. */
  sources: string;
  /** Ora dell'aggiornamento di ogni notte, «HH:MM»; assente = solo a comando. */
  time?: string;
}

/**
 * Ambiente dell'installazione (D170). In «prova» (il valore per difetto) il programma accetta solo
 * pazienti inventati dove può controllarlo (regola 1, D12) e i dati dimostrativi; in «produzione»
 * il seed dimostrativo non parte.
 */
export type AppEnvironment = 'produzione' | 'prova';
export const APP_ENVIRONMENTS: readonly AppEnvironment[] = ['produzione', 'prova'];

/** Configurazione del servizio, letta dall'ambiente. Nessun valore segreto ha un default. */
export interface Config {
  databaseUrl: string;
  port: number;
  host: string;
  /** Chiave per cifrare i segreti a riposo (32 byte). */
  encryptionKey: Buffer;
  /** Durata massima di una sessione, anche se attiva (decisione D19). */
  sessionMaxHours: number;
  /** Cookie solo su HTTPS: sempre, tranne in sviluppo locale. */
  cookieSecure: boolean;
  /** Aggiornamento delle banche dati; null = il servizio non le aggiorna (sviluppo, prove). */
  referenceUpdate: ReferenceUpdateConfig | null;
  /**
   * L'ora del controllo di ogni notte sull'anagrafe regionale di ogni regione che ce l'ha («02:30»),
   * per chiave del pacchetto, dalla variabile che il pacchetto dice (D197, D302). Senza una regione,
   * nessun controllo notturno per quella regione.
   */
  registryTimes?: Readonly<Record<string, string>>;
  /** Ambiente dell'installazione, da APP_AMBIENTE (D170). */
  environment: AppEnvironment;
  /**
   * Proxy inversi fidati, da APP_PROXY_FIDATI: indirizzi IP o reti CIDR. Vuoto (per difetto):
   * nessun proxy fidato, l'intestazione X-Forwarded-For si ignora e l'indirizzo della richiesta è
   * quello della connessione. Con un proxy fidato vale l'indirizzo del cliente che il proxy scrive.
   */
  trustedProxies: string[];
  /**
   * Il codice che ogni regione assegna al programma (D266, D267, D301), per chiave del pacchetto:
   * dalla variabile che il pacchetto dice. Il programma ci aggiunge ciò che la regione chiede, per
   * esempio il codice ASL del medico. Per difetto «SIMULATORE»: vale solo con i simulatori.
   */
  regionalSoftwareCodes?: Readonly<Record<string, string>>;
  /**
   * L'ora del giro di ogni notte che manda l'elenco degli assistiti all'app dello studio
   * (APP_ELENCO_APP, «03:15», ora di Roma; D451). Vuota: nessun giro di notte; l'elenco parte
   * comunque dopo un cambio, se lo studio ha acceso il collegamento.
   */
  appListTime?: string;
  /**
   * La cartella dell'interfaccia costruita (`apps/web/dist`), da APP_INTERFACCIA: in produzione il
   * servizio serve anche le pagine (D407). Vuota in sviluppo e nelle prove: le pagine le serve Vite.
   */
  webDir?: string;
}

/**
 * Il codice del programma di ogni regione che lo chiede, dalla variabile del suo pacchetto: con la
 * forma che la regione ammette; vuoto vale «SIMULATORE» (D267). Un codice sbagliato ferma l'avvio.
 */
export function regionalSoftwareCodesOf(
  env: NodeJS.ProcessEnv,
  packages: readonly RegionalPackage[] = REGIONAL_PACKAGES,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pkg of packages) {
    const software = pkg.integrations?.credentials?.software;
    if (!software) continue;
    const raw = env[software.variable];
    const code = raw?.trim() || SIMULATED_SOFTWARE_CODE;
    const problem = software.codeProblem(code);
    if (problem) throw new Error(`${software.variable}=${raw}: ${problem}`);
    out[pkg.key] = code;
  }
  return out;
}

function environmentOf(raw: string | undefined): AppEnvironment {
  const v = (raw ?? 'prova').trim().toLowerCase();
  if (!(APP_ENVIRONMENTS as readonly string[]).includes(v))
    throw new Error(`APP_AMBIENTE=${raw}: valori ammessi «produzione» o «prova»`);
  return v as AppEnvironment;
}

/**
 * APP_PROXY_FIDATI: indirizzi IPv4 o IPv6, o reti CIDR (indirizzo/prefisso), separati da virgole.
 * L'indirizzo della richiesta va nel registro dei tentativi d'accesso falliti (tappa 14): dietro un
 * proxy, senza questa variabile, sarebbe sempre quello del proxy; fidarsi di qualunque mittente lo
 * farebbe scegliere a chi accede. Un valore non valido ferma l'avvio invece di essere indovinato.
 */
export function trustedProxiesOf(raw: string | undefined): string[] {
  const items = (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const item of items) {
    const [address = '', prefix, ...rest] = item.split('/');
    const family = isIP(address);
    const maxPrefix = family === 6 ? 128 : 32;
    const prefixOk =
      prefix === undefined || (/^\d{1,3}$/.test(prefix) && Number(prefix) <= maxPrefix);
    // Una rete /0 è tutti: fidarsi di tutti farebbe scegliere l'indirizzo a chi accede (terza
    // revisione). Si rifiuta qui, in italiano, prima che lo rifiuti Fastify all'avvio.
    if (family !== 0 && prefix !== undefined && prefixOk && Number(prefix) === 0)
      throw new Error(
        `APP_PROXY_FIDATI=${raw}: «${item}» vorrebbe dire fidarsi di qualunque mittente. Indica l'indirizzo del proxy, o la sua rete, per esempio 10.0.0.0/24.`,
      );
    if (family === 0 || rest.length > 0 || !prefixOk)
      throw new Error(
        `APP_PROXY_FIDATI=${raw}: «${item}» non è un indirizzo IP né una rete CIDR. Valori ammessi: indirizzi o reti separati da virgole, per esempio 127.0.0.1 oppure 10.0.0.0/24; vuoto, nessun proxy fidato.`,
      );
  }
  return items;
}

/**
 * BANCHE_DATI_DIR (cartella di sync) accende l'aggiornamento; BANCHE_DATI_AGGIORNAMENTO («03:30»)
 * l'avvio di ogni notte; BANCHE_DATI_FONTI sceglie le fonti; BANCHE_DATI_TRASCRIZIONI la cartella
 * delle trascrizioni. Senza BANCHE_DATI_DIR nessun aggiornamento parte dal servizio.
 */
function referenceUpdateConfig(env: NodeJS.ProcessEnv): ReferenceUpdateConfig | null {
  const dataDir = env.BANCHE_DATI_DIR?.trim();
  const time = env.BANCHE_DATI_AGGIORNAMENTO?.trim();
  if (!dataDir) {
    if (time) throw new Error('BANCHE_DATI_AGGIORNAMENTO senza BANCHE_DATI_DIR: manca la cartella');
    return null;
  }
  if (time) parseTime(time);
  return {
    dataDir,
    sources: env.BANCHE_DATI_FONTI?.trim() || 'pubbliche',
    ...(env.BANCHE_DATI_TRASCRIZIONI?.trim()
      ? { transcriptionsDir: env.BANCHE_DATI_TRASCRIZIONI.trim() }
      : {}),
    ...(time ? { time } : {}),
  };
}

/**
 * L'ora del controllo di ogni notte sull'anagrafe di ogni regione che ce l'ha («02:30», ora di
 * Roma), dalla variabile del suo pacchetto (D197, D302). Vuota: niente giro di notte per quella
 * regione. Un'ora sbagliata ferma l'avvio.
 */
export function registryTimesOf(
  env: NodeJS.ProcessEnv,
  packages: readonly RegionalPackage[] = REGIONAL_PACKAGES,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pkg of packages) {
    const variable = pkg.integrations?.registry?.nightRunVariable;
    const time = variable ? env[variable]?.trim() : undefined;
    if (!variable || !time) continue;
    try {
      parseTime(time);
    } catch (err) {
      throw new Error(`${variable}=${time}: ${(err as Error).message}`, { cause: err });
    }
    out[pkg.key] = time;
  }
  return out;
}

/** L'ora del giro di notte dell'elenco per l'app: un'ora sbagliata ferma l'avvio. */
export function appListTimeOf(env: NodeJS.ProcessEnv): { appListTime?: string } {
  const time = env.APP_ELENCO_APP?.trim();
  if (!time) return {};
  try {
    parseTime(time);
  } catch (err) {
    throw new Error(`APP_ELENCO_APP=${time}: ${(err as Error).message}`, { cause: err });
  }
  return { appListTime: time };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL mancante: in cloud la imposta scripts/avvio-sessione.sh, in locale copia .env.example in .env',
    );
  }
  const key = env.APP_ENCRYPTION_KEY;
  if (!key) {
    throw new Error(
      'APP_ENCRYPTION_KEY mancante: in cloud la crea scripts/avvio-sessione.sh; in locale: openssl rand -base64 32',
    );
  }
  return {
    databaseUrl,
    port: Number(env.API_PORT ?? 3001),
    host: env.API_HOST ?? '127.0.0.1',
    encryptionKey: parseKey(key),
    sessionMaxHours: Number(env.SESSION_MAX_HOURS ?? 12),
    cookieSecure: env.COOKIE_SECURE !== 'false',
    referenceUpdate: referenceUpdateConfig(env),
    registryTimes: registryTimesOf(env),
    environment: environmentOf(env.APP_AMBIENTE),
    trustedProxies: trustedProxiesOf(env.APP_PROXY_FIDATI),
    regionalSoftwareCodes: regionalSoftwareCodesOf(env),
    ...appListTimeOf(env),
    ...(env.APP_INTERFACCIA?.trim() ? { webDir: env.APP_INTERFACCIA.trim() } : {}),
  };
}
