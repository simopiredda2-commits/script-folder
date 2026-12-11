/** Messaggi fra la pagina e il Worker del servizio (D221). */
export interface WireRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: ArrayBuffer | null;
}

export interface WireResponse {
  status: number;
  headers: [string, string][];
  body: ArrayBuffer;
}

export interface DemoUser {
  username: string;
  name: string;
  roles: string[];
  /** Dove lavora, per chi non è dello studio dimostrativo o è un collega (D227). */
  note?: string;
}

/**
 * Che cosa ha mandato all'avvio l'anagrafe regionale simulata (D223, D302): il suo nome e i nomi dei
 * pazienti inventati.
 */
export interface RegistryHints {
  /** Il nome dell'anagrafe della regione dello studio dimostrativo. */
  name: string;
  exemption: string | null;
  /** Il paziente con un'ASL diversa nell'anagrafe, da confermare. */
  demographics: string | null;
  deceased: string | null;
  revoked: string | null;
  newPatient: string;
  /**
   * I pazienti che hanno scelto la collega dello studio: i cambi di medico in «Oggi» (D227). Due, per
   * provare «Sposta» e «Non spostare» (D229).
   */
  doctorChanges: string[];
  colleague: string;
}

/** L'AFT della dimostrazione (D227): il medico dell'altro studio e il suo paziente con il consenso. */
export interface AftHints {
  name: string;
  colleague: string;
  studio: string;
  patient: string;
  fiscalCode: string;
}

/** La chat interna (D479): la collega dello studio e il medico dell'AFT, che rispondono. */
export interface ChatHints {
  colleague: string;
  aftColleague: string;
}

/**
 * Gli invii rimasti senza risposta (D233): il paziente della ricetta e del certificato «in invio»,
 * e il medico che li aveva firmati.
 */
export interface InterruptedHints {
  patient: string;
  doctor: string;
  /** La seconda ricetta «in invio», per la ricetta rossa (D270). */
  redPatient: string;
  /** Il servizio delle ricette della regione dello studio, con l'articolo (D300). */
  service: string;
}

/**
 * Le richieste dei pazienti arrivate dall'app dello studio simulata (ready.ts, D461, D462): il
 * paziente di ognuna.
 */
export interface RequestHints {
  /** Una ricetta con due farmaci nominati, uno con una lettera in meno. */
  ricetta: string;
  /** «Le solite medicine», scritta dalla figlia, con la conversazione. */
  solite: string;
  /** Un'impegnativa con il referto del laboratorio in PDF. */
  referto: string;
}

/**
 * La fase dell'avvio in cui parte il database: da qui il lavoro è tutto nel browser, senza rete, e
 * il ponte controlla che vada avanti (D358).
 */
export const DATABASE_START = 'Avvio il database nel browser…';

export type ToWorker =
  | { type: 'start'; base: string }
  | { type: 'request'; id: number; request: WireRequest }
  | { type: 'code' };

export type FromWorker =
  | { type: 'progress'; message: string }
  | {
      type: 'ready';
      users: DemoUser[];
      registry: RegistryHints;
      aft: AftHints;
      chat: ChatHints;
      interrupted: InterruptedHints;
      requests: RequestHints;
      password: string;
      ms: number;
    }
  | { type: 'failed'; message: string }
  | { type: 'response'; id: number; response: WireResponse }
  | { type: 'request-failed'; id: number; message: string }
  | {
      type: 'code';
      code: { username: string; code: string; secondsLeft: number } | null;
      loggedIn: boolean;
      /** Da quando c'è la sessione aperta, in millisecondi; nessuna sessione, null (D241). */
      sessionSince: number | null;
    };
