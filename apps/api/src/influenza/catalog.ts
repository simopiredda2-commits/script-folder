import { loadInfluenzaCatalog, type InfluenzaCatalog } from '@mmg/reference';
import type { RegionalPackage } from '@mmg/regions';
import type { Database } from '../db/client';
import { studioPackage } from '../regions/region';

const cache = new Map<string, InfluenzaCatalog>();

/**
 * Il catalogo della vaccinazione antinfluenzale (D354): le stagioni della circolare del Ministero
 * con le aggiunte del pacchetto della regione dello studio, se le ha. Si legge una volta per regione.
 */
export function influenzaCatalog(pkg: RegionalPackage | null): InfluenzaCatalog {
  const key = pkg?.key ?? '';
  let catalog = cache.get(key);
  if (!catalog) {
    catalog = loadInfluenzaCatalog(pkg);
    cache.set(key, catalog);
  }
  return catalog;
}

/** Il catalogo per la regione dello studio. */
export async function studioInfluenzaCatalog(
  db: Pick<Database, 'select'>,
  studioId: string,
): Promise<InfluenzaCatalog> {
  return influenzaCatalog(await studioPackage(db, studioId));
}
