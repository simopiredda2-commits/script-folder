import type { RegionalSendTimeout } from '@mmg/integrations';
import type { AppEnvironment } from '../config';
import type { Database } from '../db/client';
import type { ReferenceUpdates } from '../reference/updates-service';
import type { RegistryService } from '../regional-registry/service';

/** Dipendenze comuni delle rotte di amministrazione (tappa 14). */
export interface AdminDeps {
  db: Database;
  now: () => Date;
  /** Durata massima della sessione, dalla configurazione del servizio (D19): in sola lettura. */
  sessionMaxHours: number;
  /** Aggiornamento delle banche dati (D156): configurato o no, ora del giro notturno. */
  referenceUpdates: ReferenceUpdates;
  /** Ambiente dell'installazione (D170): in «prova» solo pazienti inventati. */
  environment: AppEnvironment;
  /**
   * L'anagrafe regionale degli assistiti della regione dello studio (D197, D302): stato del
   * collegamento e ultimo giro, nello stato del servizio.
   */
  registry?: RegistryService;
  /** Prossimo controllo di ogni notte sull'anagrafe della regione dello studio, se c'è l'ora. */
  registryNextRun?: (studioId: string) => Promise<Date | null>;
  /** Il nome del servizio delle ricette SSN della regione dello studio (D300), se c'è. */
  prescriptionServiceName?: (studioId: string) => Promise<string | null>;
  /**
   * Il tempo di attesa della risposta che indica la regione dello studio, con chi lo indica e la
   * fonte (D94, D303); null se non lo indica.
   */
  regionalSendTimeout?: (studioId: string) => Promise<RegionalSendTimeout | null>;
}
