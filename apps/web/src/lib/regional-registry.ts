import { useOptionalSession, type RegistryWords } from './session';

/**
 * Le parole quando la regione dello studio non ha, nel programma, l'anagrafe regionale degli
 * assistiti: generiche, perché l'interfaccia non nomina nessuna regione (D302).
 */
export const GENERIC_REGISTRY: RegistryWords = {
  nome: 'anagrafe regionale',
  il: 'l’anagrafe regionale',
  in: 'nell’anagrafe regionale',
  da: 'dall’anagrafe regionale',
  con: 'con l’anagrafe regionale',
  di: 'dell’anagrafe regionale',
  su: 'sull’anagrafe regionale',
};

/** L'anagrafe regionale della regione dello studio, con le sue parole (D302). */
export function useRegionalRegistry(): RegistryWords {
  const state = useOptionalSession()?.state;
  return (state?.status === 'ready' ? state.me.anagrafeRegionale : null) ?? GENERIC_REGISTRY;
}
