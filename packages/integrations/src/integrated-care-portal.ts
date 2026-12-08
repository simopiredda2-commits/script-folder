import type { ServiceAuth } from './service-auth';

/**
 * Invio della scheda dei pazienti in gestione integrata al portale della regione (D381, D410): i
 * dati che il medico scrive oggi a mano nel portale, presi dalla cartella per il periodo. Il
 * portale li riceve anche dai programmi delle cartelle, con le credenziali del medico per il
 * progetto; le specifiche del servizio non sono pubbliche e si chiedono all'ente. Qui il contratto
 * e il simulatore (regola 7); il pacchetto della regione dice quale portale e quali credenziali.
 */

/** Un campo della scheda come parte: il valore scritto in cartella, l'unità e il giorno. */
export interface IntegratedCareField {
  id: string;
  /** Vuoto se nel periodo la cartella non lo ha. */
  value: string | null;
  unit: string | null;
  /** Il giorno del valore, AAAA-MM-GG. */
  date: string | null;
}

export interface IntegratedCarePatient {
  fiscalCode: string;
  lastName: string;
  firstName: string;
  birthDate: string;
  sex: 'M' | 'F';
  fields: IntegratedCareField[];
}

export interface IntegratedCareSheet {
  /** L'area della scheda nel catalogo del governo clinico. */
  area: string;
  /** La versione delle definizioni con cui la scheda è fatta. */
  catalog: string;
  period: { from: string; to: string };
  doctor: { fiscalCode: string | null; name: string };
  /** I campi della testata, una volta per invio. */
  header: { id: string; value: string | null }[];
  patients: IntegratedCarePatient[];
}

export type IntegratedCareResult =
  | { outcome: 'accepted'; protocol: string }
  | { outcome: 'rejected'; message: string }
  | { outcome: 'unreachable'; message: string };

export interface IntegratedCarePortal {
  readonly environment: 'simulator' | 'test' | 'production';
  /** Il nome del portale nelle pagine e nei messaggi. */
  readonly name: string;
  submit(sheet: IntegratedCareSheet, auth: ServiceAuth): Promise<IntegratedCareResult>;
}

export interface IntegratedCarePortalOptions {
  name?: string;
  /** Esito di ogni invio. Per difetto: accolto, se ci sono utente e password. */
  decide?: (sheet: IntegratedCareSheet) => IntegratedCareResult['outcome'];
}

/** Simulatore: tiene le schede in memoria, per le prove; niente esce davvero. */
export class SimulatedIntegratedCarePortal implements IntegratedCarePortal {
  readonly environment = 'simulator' as const;
  readonly name: string;
  readonly sheets: { sheet: IntegratedCareSheet; username: string }[] = [];
  private counter = 0;

  constructor(private readonly options: IntegratedCarePortalOptions = {}) {
    this.name = options.name ?? 'Portale della regione (simulato)';
  }

  submit(sheet: IntegratedCareSheet, auth: ServiceAuth): Promise<IntegratedCareResult> {
    if (!auth.username || !auth.password)
      return Promise.resolve({
        outcome: 'rejected',
        message: 'Simulatore: mancano utente e password del progetto',
      });
    const outcome = this.options.decide?.(sheet) ?? 'accepted';
    if (outcome === 'rejected')
      return Promise.resolve({ outcome, message: 'Simulatore: scheda rifiutata per prova' });
    if (outcome === 'unreachable')
      return Promise.resolve({ outcome, message: `${this.name}: non raggiungibile` });
    this.sheets.push({ sheet, username: auth.username });
    this.counter += 1;
    return Promise.resolve({
      outcome: 'accepted',
      protocol: `SIM-GI-${sheet.period.to.slice(0, 4)}-${String(this.counter).padStart(4, '0')}`,
    });
  }
}
