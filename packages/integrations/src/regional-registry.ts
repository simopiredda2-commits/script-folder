/**
 * L'anagrafe regionale degli assistiti (D197, D302): contratto nazionale. Ogni regione ha la sua
 * anagrafe, con l'anagrafica, la scelta e la revoca del medico e le esenzioni; il pacchetto della
 * regione la attua e il nucleo la sceglie dalla regione dello studio. Il programma la usa per:
 *
 * - trovare l'assistito dal codice fiscale: l'identificativo dell'anagrafe;
 * - leggere il suo profilo: anagrafica, esenzioni e scelte del medico;
 * - ricevere le variazioni che l'anagrafe notifica, quando le notifica.
 *
 * Nomi dei campi, formati e codici degli eventi vengono dalle specifiche della regione: qui i dati
 * che il programma usa, e un simulatore nazionale (regola 7) che il pacchetto può estendere con le
 * parole della sua anagrafe.
 */

/**
 * Il nome dell'anagrafe della regione, con l'articolo e le preposizioni che vuole: i messaggi li
 * compongono così, senza scegliere l'articolo per la regione.
 */
export interface RegistryNames {
  /** Il nome, come lo conoscono i medici della regione. */
  name: string;
  /** Con l'articolo, se lo vuole: «l'anagrafe …» o il nome da solo. */
  the: string;
  /** «nell'…», «in …». */
  in: string;
  /** «dall'…», «da …». */
  from: string;
  /** «con l'…», «con …». */
  with: string;
  /** «dell'…», «di …». */
  of: string;
  /** «sull'…», «su …». */
  on: string;
}

/**
 * Le parole quando la regione dello studio non ha, nel programma, l'anagrafe: generiche, perché il
 * nucleo non nomina nessuna regione.
 */
export const GENERIC_REGISTRY_NAMES: RegistryNames = {
  name: 'anagrafe regionale',
  the: 'l’anagrafe regionale',
  in: 'nell’anagrafe regionale',
  from: 'dall’anagrafe regionale',
  with: 'con l’anagrafe regionale',
  of: 'dell’anagrafe regionale',
  on: 'sull’anagrafe regionale',
};

/** Un'esenzione come la registra l'anagrafe. */
export interface RegistryExemption {
  code: string;
  /** Codice da riportare in ricetta, se diverso dal codice dell'esenzione. */
  prescriptionCode: string | null;
  validFrom: string;
  validTo: string | null;
}

/** Una scelta del medico come la registra l'anagrafe: il medico per codice fiscale. */
export interface RegistryChoice {
  doctorFiscalCode: string;
  chosenOn: string;
  expiresOn: string | null;
  endedOn: string | null;
  endReason: string | null;
}

/**
 * Anagrafica come la registra l'anagrafe: residenza, domicilio, ASL e distretto, decesso. Nel
 * servizio vero i nomi dei campi vengono dalle specifiche della regione; null quando l'anagrafe non
 * lo dice.
 */
export interface RegistryDemographics {
  residenceStreet: string | null;
  residenceNumber: string | null;
  residencePostalCode: string | null;
  residenceTown: string | null;
  residenceProvince: string | null;
  domicile: string | null;
  asl: string | null;
  district: string | null;
  deceasedOn: string | null;
}

export const EMPTY_DEMOGRAPHICS: RegistryDemographics = {
  residenceStreet: null,
  residenceNumber: null,
  residencePostalCode: null,
  residenceTown: null,
  residenceProvince: null,
  domicile: null,
  asl: null,
  district: null,
  deceasedOn: null,
};

/** Il profilo dell'assistito: quello che il programma ne usa. */
export interface RegistryProfile {
  /** L'identificativo dell'assistito nell'anagrafe della regione. */
  registryId: string;
  fiscalCode: string;
  lastName: string;
  firstName: string;
  birthDate: string;
  exemptions: RegistryExemption[];
  choices: RegistryChoice[];
  /** Anagrafica; assente se l'anagrafe non la manda. */
  demographics?: RegistryDemographics;
}

export type RegistrySearch =
  | { outcome: 'found'; registryIds: string[] }
  | { outcome: 'unreachable'; message: string }
  | { outcome: 'rejected'; message: string };

export type RegistryFetch =
  | { outcome: 'found'; profile: RegistryProfile }
  | { outcome: 'not_found' }
  | { outcome: 'unreachable'; message: string }
  | { outcome: 'rejected'; message: string };

/** Una variazione notificata dall'anagrafe: di chi e che cosa è cambiato. */
export interface RegistryNotification {
  registryId: string;
  event: 'esenzione' | 'scelta' | 'anagrafica';
  at: string;
}

export interface RegistryGateway {
  readonly environment: 'simulator' | 'test' | 'production';
  findByFiscalCode(fiscalCode: string): Promise<RegistrySearch>;
  getProfile(registryId: string): Promise<RegistryFetch>;
  /**
   * Riceve le variazioni. Nel servizio vero le manda l'anagrafe, se le manda; qui il simulatore le
   * consegna nello stesso processo. Restituisce la funzione che smette di ascoltare.
   */
  onNotification(listener: (n: RegistryNotification) => void): () => void;
}

/**
 * L'anagrafe che il pacchetto della regione dà (D302): il nome con le sue parole, la variabile
 * della configurazione con l'ora del controllo di ogni notte e il servizio. Nome e variabile si
 * leggono all'avvio; il servizio si crea con il programma.
 */
export interface RegionalRegistry {
  readonly names: RegistryNames;
  /**
   * La variabile della configurazione con l'ora del controllo di ogni notte («02:30»), ora di
   * Roma. Vuota: niente giro di notte; restano le variazioni notificate, il pulsante e il controllo
   * prima della ricetta.
   */
  readonly nightRunVariable: string;
  /** Il servizio dell'anagrafe: oggi il simulatore. */
  gateway(options: { now?: () => Date }): RegistryGateway;
}

const clone = <T>(v: T): T => structuredClone(v);

/**
 * Simulatore nazionale dell'anagrafe: un'anagrafe in memoria con soli assistiti inventati. Le
 * modifiche fatte con i suoi metodi (come le farebbe un'ASL) mandano una notifica a chi ascolta. Si
 * può renderlo irraggiungibile, per provare il programma senza rete. Il pacchetto della regione lo
 * estende con il nome della sua anagrafe e la forma dei suoi identificativi.
 */
export class SimulatedRegionalRegistry implements RegistryGateway {
  readonly environment = 'simulator' as const;
  private readonly profiles = new Map<string, RegistryProfile>();
  private readonly listeners = new Set<(n: RegistryNotification) => void>();
  private unreachable = false;
  private nextId = 1;

  constructor(
    private readonly options: {
      now?: () => Date;
      /** Il nome dell'anagrafe nei messaggi del simulatore. */
      names?: RegistryNames;
      /** Le lettere davanti agli identificativi che il simulatore assegna. */
      idPrefix?: string;
    } = {},
  ) {}

  private now() {
    return (this.options.now ?? (() => new Date()))();
  }

  private get names(): RegistryNames {
    return this.options.names ?? GENERIC_REGISTRY_NAMES;
  }

  /** Iscrive un assistito, o lo sostituisce; restituisce il suo identificativo. */
  register(profile: Omit<RegistryProfile, 'registryId'> & { registryId?: string }): string {
    const existing = [...this.profiles.values()].find(
      (p) => p.fiscalCode === profile.fiscalCode.toUpperCase(),
    );
    const registryId =
      profile.registryId ??
      existing?.registryId ??
      `${this.options.idPrefix ?? 'SIM'}${String(this.nextId++).padStart(9, '0')}`;
    this.profiles.set(registryId, {
      ...clone(profile),
      registryId,
      fiscalCode: profile.fiscalCode.toUpperCase(),
    });
    if (existing) this.notify(registryId, 'anagrafica');
    return registryId;
  }

  /** Aggiunge o sostituisce l'esenzione con lo stesso codice e la stessa data d'inizio. */
  setExemption(registryId: string, e: RegistryExemption): void {
    const p = this.mustGet(registryId);
    p.exemptions = [
      ...p.exemptions.filter((x) => !(x.code === e.code && x.validFrom === e.validFrom)),
      clone(e),
    ];
    this.notify(registryId, 'esenzione');
  }

  /** Toglie un'esenzione (per esempio annullata dall'ASL). */
  removeExemption(registryId: string, code: string, validFrom: string): void {
    const p = this.mustGet(registryId);
    p.exemptions = p.exemptions.filter((x) => !(x.code === code && x.validFrom === validFrom));
    this.notify(registryId, 'esenzione');
  }

  /** Aggiunge o sostituisce la scelta con lo stesso medico e la stessa data. */
  setChoice(registryId: string, c: RegistryChoice): void {
    const p = this.mustGet(registryId);
    p.choices = [
      ...p.choices.filter(
        (x) => !(x.doctorFiscalCode === c.doctorFiscalCode && x.chosenOn === c.chosenOn),
      ),
      clone(c),
    ];
    this.notify(registryId, 'scelta');
  }

  /** Cambia l'anagrafica (per esempio una residenza nuova, o il decesso). */
  setDemographics(registryId: string, d: Partial<RegistryDemographics>): void {
    const p = this.mustGet(registryId);
    p.demographics = { ...(p.demographics ?? EMPTY_DEMOGRAPHICS), ...clone(d) };
    this.notify(registryId, 'anagrafica');
  }

  /** Senza rete: ogni richiesta risponde «non raggiungibile». */
  setUnreachable(value: boolean): void {
    this.unreachable = value;
  }

  private unreachableMessage(): string {
    const name = this.names.the;
    return `${name.charAt(0).toUpperCase()}${name.slice(1)} non raggiungibile (simulatore)`;
  }

  findByFiscalCode(fiscalCode: string): Promise<RegistrySearch> {
    if (this.unreachable)
      return Promise.resolve({ outcome: 'unreachable', message: this.unreachableMessage() });
    const cf = fiscalCode.trim().toUpperCase();
    return Promise.resolve({
      outcome: 'found',
      registryIds: [...this.profiles.values()]
        .filter((p) => p.fiscalCode === cf)
        .map((p) => p.registryId),
    });
  }

  getProfile(registryId: string): Promise<RegistryFetch> {
    if (this.unreachable)
      return Promise.resolve({ outcome: 'unreachable', message: this.unreachableMessage() });
    const p = this.profiles.get(registryId);
    return Promise.resolve(p ? { outcome: 'found', profile: clone(p) } : { outcome: 'not_found' });
  }

  onNotification(listener: (n: RegistryNotification) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private mustGet(registryId: string): RegistryProfile {
    const p = this.profiles.get(registryId);
    if (!p) throw new Error(`Assistito ${registryId} non iscritto nel simulatore ${this.names.of}`);
    return p;
  }

  private notify(registryId: string, event: RegistryNotification['event']) {
    const n: RegistryNotification = { registryId, event, at: this.now().toISOString() };
    for (const l of this.listeners) l(n);
  }
}
