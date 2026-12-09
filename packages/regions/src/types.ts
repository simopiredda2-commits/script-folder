import type { RegionalSupplyRules } from '@mmg/domain';
import type {
  IntegratedCarePortal,
  PrescriptionGateway,
  RegionalContextCall,
  RegionalCredentials,
  RegionalFsePublication,
  RegionalPrescription,
  RegionalRegistry,
  SimulatedFseGateway,
  SimulatedValidity,
  SimulatorOptions,
} from '@mmg/integrations';

/**
 * Pacchetti regionali (D288, D292): ciò che è legato a una regione sta nel pacchetto di quella
 * regione, scelto dalla regione dello studio e dall'ASL del medico. Qui il contratto di un
 * pacchetto; il nucleo non nomina nessuna regione.
 */

/** Le parti che un pacchetto regionale può dare (D288). Le altre restano quelle nazionali. */
export const REGIONAL_PARTS = [
  'prescription',
  'registry',
  'health_record',
  'siap',
  'additional_services',
  'reporting',
  'catalog',
  'waiting_groups',
  'distribution',
  'exemptions',
  'deadlines',
  'rules',
  'supplies',
  'infectious_diseases',
] as const;
export type RegionalPart = (typeof REGIONAL_PARTS)[number];

/** Il nome di ogni parte nelle pagine: parole nazionali, che non nominano una regione. */
export const REGIONAL_PART_LABELS: Record<RegionalPart, string> = {
  prescription: 'Ricetta elettronica con il servizio della Regione',
  registry: 'Anagrafe regionale degli assistiti',
  health_record: 'Fascicolo sanitario elettronico della Regione',
  siap: 'Invio dei flussi del SIAP alla Regione',
  additional_services: 'Prestazioni aggiuntive dell’accordo integrativo regionale',
  reporting: 'Rendicontazione dell’accordo integrativo regionale',
  catalog: 'Catalogo regionale delle prestazioni specialistiche',
  waiting_groups: 'Tabelle RAO della Regione',
  distribution: 'Farmaci in distribuzione per conto',
  exemptions: 'Esenzioni regionali',
  deadlines: 'Scadenze regionali delle ricette',
  rules: 'Valori regionali delle regole di prescrizione',
  supplies: 'Regole regionali dei presidi e dell’assistenza integrativa',
  infectious_diseases: 'Destinatario delle segnalazioni delle malattie infettive',
};

/**
 * Dove sta oggi una parte del pacchetto: nelle cartelle del pacchetto, o ancora nel nucleo, da
 * spostare un pezzo alla volta (D288).
 */
export type PartLocation = 'package' | 'core';

export interface RegionalPartEntry {
  part: RegionalPart;
  where: PartLocation;
  /**
   * Che cosa dà la regione per questa parte, con gli atti e i servizi, come lo legge lo studio nel
   * riquadro «Pacchetto regionale» dei dati dello studio: senza i codici delle decisioni e senza i
   * percorsi del programma, che stanno nei commenti del manifesto (D239, D323). Lo controlla una
   * prova del nucleo.
   */
  what: string;
}

/** Una variante dell'ASL dentro il pacchetto della regione: gli accordi aziendali (D288). */
export interface AslVariant {
  /** Codice dell'azienda nell'elenco del Ministero, tre cifre, dentro la regione. */
  code: string;
  parts: readonly RegionalPartEntry[];
}

/**
 * Le integrazioni di un pacchetto con i servizi della regione, che non usano il database (D297):
 * attuano i contratti nazionali di `@mmg/integrations`. Il servizio le sceglie dalla regione dello
 * studio. Oggi ci sono i simulatori (regola 7); gli adattatori veri si aggiungono con l'ente.
 */
export interface RegionalIntegrations {
  /**
   * Le destinazioni delle chiamate di contesto (D220, D297): le pagine dei servizi della regione
   * che il programma apre con il contesto del paziente, al più una per tipo. Oggi i simulatori.
   */
  contextCalls?: (options: { now?: () => Date }) => readonly RegionalContextCall[];
  /**
   * Pubblicazione del Profilo Sanitario Sintetico nel Fascicolo della regione (D280): il
   * simulatore, che pubblica sul Gateway nazionale simulato su cui il programma valida.
   */
  fsePublication?: (options: {
    now?: () => Date;
    gateway: SimulatedFseGateway;
    /** Il programma che chiede: nome, fornitore e versione, come li vuole la regione. */
    application: { id: string; vendor: string; version: string };
  }) => RegionalFsePublication;
  /**
   * Le ricette SSN della regione (D300): il servizio a cui vanno, con lotti di NRE e ricetta rossa
   * in DPCM se la regione li ha, o il prescrittore esterno. Oggi il simulatore, con le scelte del
   * simulatore nazionale (`decide` e le altre, per le prove) e il secondo fattore simulato del
   * servizio delle credenziali della regione (`sessions`). Con `gateway` (le prove, o un
   * adattatore dalla configurazione) si usa quello, con le parole e le scelte della regione.
   */
  prescription?: (
    options: SimulatorOptions & {
      now?: () => Date;
      gateway?: PrescriptionGateway;
      /** L'accesso con SPID o CIE simulato della regione, per i token. */
      oauth?: SimulatedValidity;
    },
  ) => RegionalPrescription;
  /**
   * Le credenziali del medico per i servizi della regione (D301): che servizio è, il secondo
   * fattore, come il programma si presenta alla regione e l'accesso con SPID o CIE. Si leggono
   * all'avvio (la configurazione cerca la variabile del codice del programma); i servizi del
   * secondo fattore e dell'accesso si creano con il servizio.
   */
  credentials?: RegionalCredentials;
  /**
   * L'anagrafe regionale degli assistiti (D302): il nome con le sue parole, la variabile del giro di
   * notte e il servizio. Il servizio dell'anagrafe, che usa il database, resta nel nucleo e la
   * sceglie dalla regione dello studio di ogni paziente.
   */
  registry?: RegionalRegistry;
  /**
   * La scheda per paziente di un'area del governo clinico al portale della regione (D410): l'area,
   * le credenziali del medico per il progetto e il portale, oggi il simulatore.
   */
  integratedCare?: RegionalIntegratedCare;
}

/** La scheda per paziente di un'area del governo clinico, mandata al portale della regione (D410). */
export interface RegionalIntegratedCare {
  /** L'area del catalogo del governo clinico con la scheda. */
  area: string;
  /** Le credenziali del medico per il progetto, con le altre dei servizi della regione (D100). */
  credentials: RegionalCredentials;
  portal: (options: { now?: () => Date }) => IntegratedCarePortal;
}

export interface RegionalPackage {
  /** La chiave: il nome delle cartelle del pacchetto (`regions/<chiave>/`). */
  key: string;
  /** Codice della regione nell'elenco del Ministero delle aziende sanitarie, tre cifre. */
  regionCode: string;
  /** Il nome della regione nelle pagine. */
  name: string;
  parts: readonly RegionalPartEntry[];
  asl: readonly AslVariant[];
  /**
   * Le parole che nominano la regione, i suoi enti, servizi e atti: fuori dalle cartelle del
   * pacchetto non si scrivono (prova dei nomi regionali, D292). Si confrontano riga per riga.
   */
  terms: readonly RegExp[];
  /** Le integrazioni con i servizi della regione (D297), se il pacchetto ne ha. */
  integrations?: RegionalIntegrations;
  /**
   * Le regole della regione per i presidi (D303): fonti delle categorie e medicazioni avanzate. Il
   * controllo resta nazionale; senza, valgono solo le categorie e le fonti nazionali.
   */
  supplies?: RegionalSupplyRules;
  /** Gli esempi della regione per i dati dimostrativi e la dimostrazione (D279, D303). */
  demo?: RegionalDemoData;
  /**
   * Il servizio dell'ASL a cui il medico manda le segnalazioni delle malattie infettive (D426): «la
   * struttura preposta dell'Azienda sanitaria competente per territorio» del DM 7 marzo 2022, art.
   * 4, c. 3, con il nome che le dà la regione. Il programma lo propone con l'ASL del medico; senza,
   * propone le parole del decreto. Il medico lo cambia se la sua ASL dice altro.
   */
  infectiousDiseaseRecipient?: string;
}

/** Esempi della regione per i dati dimostrativi: una comodità da provare, mai un'indicazione clinica. */
export interface RegionalDemoData {
  /**
   * I codici del catalogo regionale del pacchetto di esami di prova dello studio dimostrativo
   * (D279): un elenco dello studio, come quelli che scrivono i medici.
   */
  readonly bloodTests: readonly string[];
}
