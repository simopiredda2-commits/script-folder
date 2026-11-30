import {
  SimulatedRegionalRegistry,
  type RegionalRegistry,
  type RegistryNames,
} from '@mmg/integrations';

/**
 * AURA, l'anagrafe regionale degli assistiti del Piemonte (CSI Piemonte): anagrafica, scelta e
 * revoca del medico, esenzioni (requisiti; D197, D302). Dal manuale pubblico dei servizi di
 * cooperazione (AURA--ORG-01-V08, servizi.regione.piemonte.it/media/786):
 *
 * - ricerca «massiva» dei profili (FIND) per codice fiscale e altri dati: dà gli identificativi AURA;
 * - ricerca puntuale del profilo sanitario completo (GET) per identificativo AURA: anagrafica e dati
 *   sanitari;
 * - notifiche delle variazioni, ogni 3 minuti, per gli eventi sottoscritti presso il CSI: sono un
 *   servizio per gli enti, che le ricevono su un web service esposto sulla rete RUPAR (ORG-01-V08,
 *   §1 e §5.4). Per i medici ci sono Lista Assistiti e Lista Assistiti esenti, su una copia della
 *   base dati aggiornata ogni sera: il programma le legge con il giro di notte (D197).
 *
 * Le specifiche di dettaglio (documenti AURA--SER-01) il CSI le dà alle software house accreditate:
 * nomi dei campi, formati e codici degli eventi sono da completare. Qui il nome, la variabile del
 * giro di notte e il simulatore (regola 7); l'adattatore vero si aggiunge con le risposte del CSI.
 */

/** AURA nei messaggi: senza articolo. */
export const AURA_NAMES: RegistryNames = {
  name: 'AURA',
  the: 'AURA',
  in: 'in AURA',
  from: 'da AURA',
  with: 'con AURA',
  of: 'di AURA',
  on: 'su AURA',
};

/** Simulatore di AURA: il simulatore nazionale con il nome di AURA e i suoi identificativi. */
export class SimulatedAura extends SimulatedRegionalRegistry {
  constructor(options: { now?: () => Date } = {}) {
    super({ ...options, names: AURA_NAMES, idPrefix: 'SIM' });
  }
}

/**
 * AURA nel pacchetto (D302): l'ora del controllo di ogni notte resta in `AURA_AGGIORNAMENTO`
 * (D197), come prima dello spostamento.
 */
export const AURA_REGISTRY: RegionalRegistry = {
  names: AURA_NAMES,
  nightRunVariable: 'AURA_AGGIORNAMENTO',
  gateway: (options) => new SimulatedAura(options),
};
