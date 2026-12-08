import { SimulatedIntegratedCarePortal, type RegionalCredentials } from '@mmg/integrations';
import type { RegionalIntegratedCare } from '../../src/types';

/**
 * Le credenziali del medico per il progetto Diabete (D381, D410): utente e password della
 * gestione integrata del diabete, che il medico usa nel Portale Medici e Pediatri della Regione,
 * quello che per il progetto i medici chiamano ECWMED. Senza PIN e senza secondo fattore: le fonti
 * pubbliche lette non ne parlano. La validità della password non è scritta: nessun avviso.
 */
export const GESTIONE_INTEGRATA_CREDENTIALS: RegionalCredentials = {
  key: 'gestione_integrata_diabete_piemonte',
  slug: 'progetto-diabete',
  name: 'Progetto Diabete (gestione integrata)',
  use: 'Scheda dei pazienti in gestione integrata del diabete al Portale Medici e Pediatri della Regione Piemonte',
  passwordValidityMonths: null,
  pin: false,
  secondFactorUses: [],
};

/**
 * La scheda dei pazienti in gestione integrata al sistema informativo regionale della gestione
 * integrata del diabete (DGR 36-11958/2009), oggi nel Portale Medici e Pediatri (D381). Le
 * specifiche dell'invio dai programmi delle cartelle si chiedono al CSI Piemonte: fino ad allora il
 * simulatore (regola 7).
 */
export const GESTIONE_INTEGRATA: RegionalIntegratedCare = {
  area: 'gestione-integrata-diabete',
  credentials: GESTIONE_INTEGRATA_CREDENTIALS,
  portal: () => new SimulatedIntegratedCarePortal({ name: 'Portale Medici e Pediatri (simulato)' }),
};
