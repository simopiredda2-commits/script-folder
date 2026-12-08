/**
 * Contenitori di una confezione da iniettare o da infondere (flaconcini, flaconi, fiale, siringhe,
 * sacche, cartucce, penne), letti dalla descrizione dell'anagrafica AIFA delle confezioni (D401):
 * «1000 MG POLVERE PER CONCENTRATO PER SOLUZIONE PER INFUSIONE- 1 FLACONCINO IN VETRO» dà 1,
 * «10 MG/ML SOLUZIONE PER INFUSIONE- 10 FLACONI IN LDPE DA 100 ML» dà 10, «- FLACONE + FIALA
 * SOLVENTE» dà 1. Serve a R3: l'antibiotico «in confezione monodose» (DL 347/2001, art. 9, c. 3).
 *
 * Si legge il primo contenitore con il numero davanti, anche dopo il nome del contenitore: «SIRINGA
 * DI VETRO IN PENNA PRERIEMPITA - 4 PENNE» dà 4. Senza numeri, un contenitore al singolare dà uno.
 * Un plurale senza numero prima di un numero («FLACONCINI») non dice quanti sono: resta non noto, e
 * la R3 non alza il limite.
 */

const SINGULAR = ['FLACONCINO', 'FLACONE', 'FIALA', 'SIRINGA', 'SACCA', 'CARTUCCIA', 'PENNA'];
const PLURAL = ['FLACONCINI', 'FLACONI', 'FIALE', 'SIRINGHE', 'SACCHE', 'CARTUCCE', 'PENNE'];
const CONTAINER = new RegExp(`(?:(\\d+)\\s*)?\\b(${[...SINGULAR, ...PLURAL].join('|')})\\b`, 'gi');

export function packContainers(description: string | null | undefined): number | null {
  if (!description) return null;
  let single = false;
  for (const match of description.matchAll(CONTAINER)) {
    if (match[1] !== undefined) {
      const count = Number(match[1]);
      return count > 0 ? count : null;
    }
    if (!SINGULAR.includes(match[2]!.toUpperCase())) return null;
    single = true;
  }
  return single ? 1 : null;
}
