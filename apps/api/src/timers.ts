/**
 * Un timer che non tiene acceso il processo. Nel browser, dove gira la dimostrazione (D221),
 * `setTimeout` dà un numero e non c'è `unref`: chiamarlo lancerebbe un errore, e per esempio il
 * controllo sull'anagrafe regionale prima della ricetta non aspetterebbe più l'anagrafe (D232).
 */
export function unrefTimer<T>(timer: T): T {
  (timer as { unref?: () => unknown }).unref?.();
  return timer;
}
