import { MEASURE_KEYS } from '@mmg/domain';
import { loadGovernanceCatalog, type GovernanceCatalog } from '@mmg/reference';
import type { RegionalPackage } from '@mmg/regions';
import type { Database } from '../db/client';
import { studioPackage } from '../regions/region';

const cache = new Map<string, GovernanceCatalog>();

/**
 * Le misure che un indicatore chiede devono essere quelle che il programma registra: una chiave
 * sbagliata darebbe sempre zero, senza dirlo. Il controllo è al caricamento (D361).
 */
export function checkMeasureKeys(catalog: GovernanceCatalog): GovernanceCatalog {
  const known = new Set<string>(MEASURE_KEYS);
  for (const i of catalog.indicatori) {
    const c = i.calcolo;
    if (c?.tipo !== 'quota') continue;
    const k = c.criterio;
    const keys =
      k.tipo === 'misura'
        ? k.misure
        : k.tipo === 'ultime_misure'
          ? k.fino_a.map((r) => r.misura)
          : [];
    const unknown = keys.filter((m) => !known.has(m));
    if (unknown.length)
      throw new Error(`${i.id}: misure che il programma non registra: ${unknown.join(', ')}`);
  }
  // Anche i campi delle schede per paziente (D410).
  for (const a of catalog.aree)
    for (const f of a.scheda?.campi ?? []) {
      if (f.tipo !== 'misure') continue;
      const unknown = f.misure.filter((m) => !known.has(m));
      if (unknown.length)
        throw new Error(
          `${a.id}, scheda, ${f.id}: misure che il programma non registra: ${unknown.join(', ')}`,
        );
    }
  return catalog;
}

/**
 * Gli indicatori del governo clinico (D361): quelli nazionali con le aggiunte del pacchetto della
 * regione dello studio, se le ha. Si leggono una volta per regione.
 */
export function governanceCatalog(pkg: RegionalPackage | null): GovernanceCatalog {
  const key = pkg?.key ?? '';
  let catalog = cache.get(key);
  if (!catalog) {
    catalog = checkMeasureKeys(loadGovernanceCatalog(pkg));
    cache.set(key, catalog);
  }
  return catalog;
}

/** Il catalogo per la regione dello studio. */
export async function studioGovernanceCatalog(
  db: Pick<Database, 'select'>,
  studioId: string,
): Promise<GovernanceCatalog> {
  return governanceCatalog(await studioPackage(db, studioId));
}
