/**
 * Versione del programma (D306): X.Y.Z, con Y per le funzioni nuove e Z per le correzioni; 0.Y.Z
 * fino al primo accreditamento al Gateway del Fascicolo, 1.0.0 al primo. Va nel token del Gateway
 * (subject_application_version) e nei risultati dell'accreditamento. Ogni rilascio è nel registro
 * `docs/rilasci.md`, con le aree toccate e l'impronta dei moduli del Gateway, che dice se il
 * rilascio è equivalente a quello accreditato (D305).
 */
export const PROGRAM_VERSION = '0.57.0';

/** Tre numeri senza zeri davanti, separati da punti. */
export const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Confronto di due versioni X.Y.Z: negativo se `a` viene prima di `b`, zero se sono uguali. */
export function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}
