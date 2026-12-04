import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { toCsv } from '../export/csv';
import type { FluVaccinationRow } from './report';

/**
 * Formati dell'elenco dei vaccinati contro l'influenza (D354), come dati in
 * `apps/api/distinte/antinfluenzale-formati.json`: il formato del portale si aggiunge lì, quando la
 * Regione lo dirà, senza cambiare il codice. Una riga per vaccinazione.
 */
export const FLU_FORMATS_FILE = join(
  import.meta.dirname,
  '..',
  '..',
  'distinte',
  'antinfluenzale-formati.json',
);

const FIELDS = [
  'data',
  'cognome',
  'nome',
  'codiceFiscale',
  'dataNascita',
  'eta',
  'vaccino',
  'aic',
  'lotto',
  'categoria',
  'descrizioneCategoria',
] as const satisfies readonly (keyof FluVaccinationRow)[];

const formatSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    titolo: z.string().min(1),
    fonte: z.string().min(1),
    formatoData: z.enum(['gg/mm/aaaa', 'aaaa-mm-gg']),
    colonne: z
      .array(z.object({ intestazione: z.string().min(1), campo: z.enum(FIELDS) }).strict())
      .min(1),
  })
  .strict();

const formatsSchema = z
  .object({
    versione: z.string().regex(/^\d{4}-\d{2}-\d{2}\.\d+$/),
    formati: z.array(formatSchema).min(1),
  })
  .strict()
  .refine((f) => new Set(f.formati.map((x) => x.id)).size === f.formati.length, {
    message: 'Ogni formato ha un id diverso',
  });

export type FluFormat = z.infer<typeof formatSchema>;

export function loadFluFormats(file: string = FLU_FORMATS_FILE) {
  return formatsSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

const DEFAULT_FORMAT = 'elenco-vaccinati';

export function fluFormatById(id: string | undefined, file?: string) {
  return loadFluFormats(file).formati.find((f) => f.id === (id ?? DEFAULT_FORMAT));
}

/** L'elenco in CSV, nel formato dato. */
export function fluCsv(rows: readonly FluVaccinationRow[], format: FluFormat): string {
  const date = (iso: string) =>
    format.formatoData === 'gg/mm/aaaa'
      ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
      : iso;
  const headers = format.colonne.map((c) => c.intestazione);
  return toCsv(
    headers,
    rows.map((r) => {
      const record = { ...r, data: date(r.data), dataNascita: date(r.dataNascita) };
      return Object.fromEntries(format.colonne.map((c) => [c.intestazione, record[c.campo]]));
    }),
  );
}
