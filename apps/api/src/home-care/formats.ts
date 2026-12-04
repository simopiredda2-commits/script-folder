import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HomeCareCatalog } from '@mmg/reference';
import { z } from 'zod';
import { toCsv } from '../export/csv';
import { byCare, type HomeVisitRow } from './report';

/**
 * Formati del riepilogo degli accessi a domicilio (D353), come dati in
 * `apps/api/distinte/domiciliari-formati.json`: il formato del portale della Regione o dell'ASL si
 * aggiunge lì, quando lo diranno, senza cambiare il codice. Un formato «paziente» ha una riga per
 * assistenza e paziente, con il numero degli accessi; uno «accesso» una riga per accesso.
 */
export const HOME_CARE_FORMATS_FILE = join(
  import.meta.dirname,
  '..',
  '..',
  'distinte',
  'domiciliari-formati.json',
);

const VISIT_FIELDS = [
  'data',
  'inizio',
  'fine',
  'cognome',
  'nome',
  'codiceFiscale',
  'assistenza',
  'voci',
  'importo',
] as const;
const PATIENT_FIELDS = ['assistenza', 'cognome', 'nome', 'codiceFiscale', 'accessi'] as const;

const formatSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    titolo: z.string().min(1),
    fonte: z.string().min(1),
    livello: z.enum(['paziente', 'accesso']),
    formatoData: z.enum(['gg/mm/aaaa', 'aaaa-mm-gg']),
    decimali: z.enum(['virgola', 'punto']),
    colonne: z
      .array(
        z
          .object({
            intestazione: z.string().min(1),
            campo: z.enum([...new Set([...VISIT_FIELDS, ...PATIENT_FIELDS])] as [
              string,
              ...string[],
            ]),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
  .refine(
    (f) =>
      f.colonne.every((c) =>
        (f.livello === 'paziente'
          ? (PATIENT_FIELDS as readonly string[])
          : (VISIT_FIELDS as readonly string[])
        ).includes(c.campo),
      ),
    { message: 'Un formato usa solo i campi del suo livello' },
  );

const formatsSchema = z
  .object({
    versione: z.string().regex(/^\d{4}-\d{2}-\d{2}\.\d+$/),
    formati: z.array(formatSchema).min(1),
  })
  .strict()
  .refine((f) => new Set(f.formati.map((x) => x.id)).size === f.formati.length, {
    message: 'Ogni formato ha un id diverso',
  });

export type HomeCareFormat = z.infer<typeof formatSchema>;

export function loadHomeCareFormats(file: string = HOME_CARE_FORMATS_FILE) {
  return formatsSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

const DEFAULT_FORMAT = 'acn-riepilogo';

export function homeCareFormatById(id: string | undefined, file?: string) {
  return loadHomeCareFormats(file).formati.find((f) => f.id === (id ?? DEFAULT_FORMAT));
}

/** Il riepilogo in CSV, nel formato dato. */
export function homeCareCsv(
  rows: readonly HomeVisitRow[],
  catalog: HomeCareCatalog,
  month: string,
  format: HomeCareFormat,
): string {
  const date = (iso: string) =>
    format.formatoData === 'gg/mm/aaaa'
      ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
      : iso;
  const amount = (n: number | null) =>
    n === null
      ? null
      : format.decimali === 'virgola'
        ? n.toFixed(2).replace('.', ',')
        : n.toFixed(2);
  const records: Record<string, string | number | null>[] =
    format.livello === 'accesso'
      ? rows.map((r) => ({ ...r, data: date(r.data), importo: amount(r.importo) }))
      : byCare(rows, catalog, month).flatMap((g) =>
          g.pazienti.map((p) => ({
            assistenza: g.codice,
            cognome: p.cognome,
            nome: p.nome,
            codiceFiscale: p.codiceFiscale,
            accessi: p.accessi,
          })),
        );
  const headers = format.colonne.map((c) => c.intestazione);
  return toCsv(
    headers,
    records.map((r) =>
      Object.fromEntries(format.colonne.map((c) => [c.intestazione, r[c.campo] ?? null])),
    ),
  );
}
