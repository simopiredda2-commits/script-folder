import { loadHomeCareCatalog, type HomeCareCatalog } from '@mmg/reference';
import type { RegionalPackage } from '@mmg/regions';
import type { Database } from '../db/client';
import { studioPackage } from '../regions/region';

const cache = new Map<string, HomeCareCatalog>();

/**
 * Il catalogo delle cure domiciliari da rendicontare (D353): quello dell'accordo nazionale più
 * quello della regione dello studio, se il suo pacchetto lo ha. Si legge una volta per regione.
 */
export function homeCareCatalog(pkg: RegionalPackage | null): HomeCareCatalog {
  const key = pkg?.key ?? '';
  let catalog = cache.get(key);
  if (!catalog) {
    catalog = loadHomeCareCatalog(pkg);
    cache.set(key, catalog);
  }
  return catalog;
}

/** Il catalogo delle cure domiciliari per la regione dello studio. */
export async function studioHomeCareCatalog(
  db: Pick<Database, 'select'>,
  studioId: string,
): Promise<HomeCareCatalog> {
  return homeCareCatalog(await studioPackage(db, studioId));
}
