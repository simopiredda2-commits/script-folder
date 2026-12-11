import {
  checkScaleAnswers,
  findScale,
  loadScaleCatalog,
  loadSourceTables,
  scaleAnswersText,
  type Scale,
  type SourceTableFile,
} from '@mmg/reference';
import type { RegionalPackage } from '@mmg/regions';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { patient } from '../db/schema';
import { HttpError } from '../http/errors';
import { studioPackage } from '../regions/region';
import { studioScaleAsScale, studioScalesOf } from './studio-scales';

/**
 * Le scale e i punteggi come moduli che compila il medico (D383, D390): il catalogo nazionale con
 * le aggiunte del pacchetto della regione dello studio, letto una volta per regione. Il servizio
 * controlla solo che le risposte siano della scala e che il totale scritto dal medico stia tra il
 * minimo e il massimo: la somma non la fa.
 */
const catalogs = new Map<string, Scale[]>();
let tables: SourceTableFile[] | null = null;

export function scaleCatalog(pkg: RegionalPackage | null): Scale[] {
  const key = pkg?.key ?? '';
  let catalog = catalogs.get(key);
  if (!catalog) {
    catalog = loadScaleCatalog(pkg);
    catalogs.set(key, catalog);
  }
  return catalog;
}

/**
 * Il catalogo di uno studio: quello della sua regione e le scale dello studio non ritirate (D468),
 * in ordine di nome.
 */
export async function studioScaleCatalog(
  db: Pick<Database, 'select'>,
  studioId: string,
): Promise<Scale[]> {
  const own = (await studioScalesOf(db, studioId)).map(studioScaleAsScale);
  return [...scaleCatalog(await studioPackage(db, studioId)), ...own].sort(
    (a, b) => a.nome.localeCompare(b.nome, 'it') || a.versione.localeCompare(b.versione),
  );
}

/** Le tabelle delle fonti senza modulo, come le classi del BMI (D383, punto 2). */
export function sourceTables(): SourceTableFile[] {
  return (tables ??= loadSourceTables());
}

/** Una scala compilata: chiave, versione e risposte, voce per voce. */
export interface ScaleForm {
  chiave: string;
  versione: string;
  risposte: Record<string, string>;
}

/**
 * Controlla la scala compilata per il paziente, sul catalogo della regione del suo studio, e
 * restituisce la scala e il testo della voce: le risposte con i punti della fonte e il totale.
 */
export async function checkedScaleForm(
  db: Pick<Database, 'select'>,
  patientId: string,
  form: ScaleForm,
  score: string | undefined,
): Promise<{ scale: Scale; total: number; text: string }> {
  const [p] = await db
    .select({ studioId: patient.studioId })
    .from(patient)
    .where(eq(patient.id, patientId));
  const catalog = p ? await studioScaleCatalog(db, p.studioId) : scaleCatalog(null);
  const scale = findScale(catalog, form.chiave, form.versione);
  if (!scale)
    throw new HttpError(400, `Scala ${form.chiave} (${form.versione}): non è nel catalogo`);
  const total = score !== undefined && /^\d{1,3}$/.test(score) ? Number(score) : NaN;
  const errors = checkScaleAnswers(scale, form.risposte, total);
  if (errors.length)
    throw new HttpError(400, `${scale.nome}: ${errors.join(' ')}`, { errori: errors });
  return { scale, total, text: scaleAnswersText(scale, form.risposte, total) };
}
