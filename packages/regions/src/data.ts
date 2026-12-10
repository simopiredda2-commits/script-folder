import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REGIONAL_PACKAGES } from './registry';
import type { RegionalPackage } from './types';

/** La cartella del pacchetto delle regioni (`packages/regions`). */
export const REGIONS_DIR = join(import.meta.dirname, '..');

/**
 * I dati di un pacchetto regionale stanno in `packages/regions/<chiave>/data/`, divisi per tipo:
 * le trascrizioni degli atti della regione, le tabelle RAO della regione, le corrispondenze per il
 * SIAP (D292, D295), le aggiunte della regione alle regole di prescrizione (D296), il catalogo delle
 * reti di patologia per il Profilo Sanitario Sintetico (D309), le cure domiciliari della regione da
 * rendicontare (D353), gli indicatori del governo clinico della regione e dell'ASL (D361), le scale e i
 * punteggi della regione (D390), i moduli della regione in PDF su cui si stampano i suoi modelli
 * (D452). Le cartelle
 * nazionali restano in `packages/reference/data/` e `packages/rules/data/`.
 */
export type RegionalDataKind =
  | 'trascrizioni'
  | 'rao'
  | 'siap'
  | 'regole'
  | 'reti'
  | 'domiciliari'
  | 'antinfluenzale'
  | 'governo-clinico'
  | 'scale'
  | 'moduli';

/** La cartella di un tipo di dati di un pacchetto, se c'è. */
export function regionalDataDir(kind: RegionalDataKind, pkg: RegionalPackage): string | null {
  const dir = join(REGIONS_DIR, pkg.key, 'data', kind);
  return existsSync(dir) ? dir : null;
}

/** Le cartelle di un tipo di dati dei pacchetti, quelle che ci sono, nell'ordine dell'elenco. */
export function regionalDataDirs(
  kind: RegionalDataKind,
  packages: readonly RegionalPackage[] = REGIONAL_PACKAGES,
): string[] {
  return packages.map((p) => regionalDataDir(kind, p)).filter((d): d is string => d !== null);
}

/** Una rete di patologia del catalogo della regione: il codice nel sistema di codifica della regione. */
export interface DiseaseNetwork {
  codice: string;
  nome: string;
}

/**
 * Il catalogo delle reti di patologia di una regione, per il Profilo Sanitario Sintetico (D309):
 * il sistema di codifica (OID) e le reti, o «da completare» finché la regione non li dà.
 */
export interface DiseaseNetworkCatalog {
  stato: 'in vigore' | 'da completare';
  nota: string;
  sistema: string | null;
  reti: DiseaseNetwork[];
  /**
   * I nomi delle reti in uso nella regione, che il modulo suggerisce finché mancano i codici: con
   * uno di questi nomi il governo clinico riconosce la rete (D365).
   */
  nomi?: string[];
}

/** Il catalogo delle reti di patologia di un pacchetto, se c'è (`data/reti/reti-di-patologia.json`). */
export function regionalDiseaseNetworks(pkg: RegionalPackage): DiseaseNetworkCatalog | null {
  const dir = regionalDataDir('reti', pkg);
  if (!dir) return null;
  const file = join(dir, 'reti-di-patologia.json');
  if (!existsSync(file)) return null;
  const c = JSON.parse(readFileSync(file, 'utf8')) as DiseaseNetworkCatalog;
  if (c.stato !== 'in vigore' && c.stato !== 'da completare')
    throw new Error(`Reti di patologia di ${pkg.name}: stato «${String(c.stato)}» non valido`);
  if (c.reti.length && !c.sistema)
    throw new Error(`Reti di patologia di ${pkg.name}: le reti vanno con il sistema di codifica`);
  if (c.nomi && !c.nomi.every((n) => typeof n === 'string' && n.trim() === n && n.length > 0))
    throw new Error(`Reti di patologia di ${pkg.name}: i nomi in uso sono testi non vuoti`);
  return c;
}
