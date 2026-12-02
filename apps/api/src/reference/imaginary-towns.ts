import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { referenceDataset, refInailMunicipality } from '../db/schema';

/**
 * I comuni immaginari dei pazienti inventati nelle tabelle dell'INAIL (D318), solo per le banche
 * dati d'esempio (prove, dimostrazione, `banche-dati:importa -- --esempio`). I pazienti di prova
 * nascono in un comune immaginario, con il codice catastale che comincia per X: nessun comune vero
 * lo ha, e il loro codice fiscale non può essere quello di una persona vera (regola 1). Il controllo
 * dell'INAIL confronta il codice fiscale con il comune di nascita: senza quei comuni nelle tabelle,
 * il certificato di un paziente di prova non arriverebbe mai al file. Sono una serie a sé, con il
 * codice ISTAT 999 e il numero del comune (nessuna provincia ha il codice 999); le tabelle vere
 * dell'INAIL non si toccano, e in uno studio vero questa serie non c'è.
 */
export const IMAGINARY_TOWNS_SERIES = 'inail-comuni-immaginari';

/** Lettera dei luoghi di nascita inventati (fixtures, `FICTITIOUS_PLACE_LETTER`). */
const LETTER = 'X';

/** Le righe: X001…X999, «COMUNE IMMAGINARIO 1»…, ISTAT 999001…, valide dal 1900. */
export function imaginaryTownRows() {
  return Array.from({ length: 999 }, (_, i) => {
    const n = String(i + 1).padStart(3, '0');
    return {
      cadastralCode: `${LETTER}${n}`,
      istatCode: `999${n}`,
      name: `COMUNE IMMAGINARIO ${i + 1}`,
      provinceAbbr: null,
      validFrom: '1900-01-01',
      validTo: null,
      status: 'A',
    };
  });
}

/** Aggiunge la serie dei comuni immaginari, se non c'è già. Restituisce le righe aggiunte. */
export async function addImaginaryInailTowns(db: Database, importedBy: string): Promise<number> {
  const [present] = await db
    .select({ id: referenceDataset.id })
    .from(referenceDataset)
    .where(eq(referenceDataset.series, IMAGINARY_TOWNS_SERIES))
    .limit(1);
  if (present) return 0;
  const rows = imaginaryTownRows();
  const text = JSON.stringify(rows);
  const [dataset] = await db
    .insert(referenceDataset)
    .values({
      kind: 'inail_comuni',
      series: IMAGINARY_TOWNS_SERIES,
      title: 'Comuni immaginari dei pazienti di prova (solo dati d’esempio)',
      mappingVersion: '1',
      origin: 'trascrizione',
      act: 'Dati d’esempio del programma: i luoghi di nascita inventati dei pazienti di prova',
      sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
      bytes: Buffer.byteLength(text, 'utf8'),
      validFrom: '1900-01-01',
      validFromBasis: 'atto',
      rows: rows.length,
      importedBy,
    })
    .returning({ id: referenceDataset.id });
  await db.insert(refInailMunicipality).values(rows.map((r) => ({ ...r, datasetId: dataset!.id })));
  return rows.length;
}
