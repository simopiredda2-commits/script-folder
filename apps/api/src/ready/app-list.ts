import { asc, inArray } from 'drizzle-orm';
import type { Database } from '../db/client';
import { patient } from '../db/schema';
import { toCsv } from '../export/csv';
import { inCareAt } from '../governance/engine';

/**
 * Le colonne del file per l'app dello studio (Ready!, scambio 1, D449, D451): i nomi che la sua
 * importazione riconosce già, così Ready! non cambia. Separatore «;» e UTF-8 con BOM, che Ready!
 * legge.
 */
export const APP_LIST_COLUMNS = ['codice fiscale', 'cognome', 'nome', 'email', 'cellulare'];

/** La colonna del file dei soli codici fiscali (scambio 2): Ready! ne prende i codici validi. */
export const APP_FISCAL_CODES_COLUMNS = ['codice fiscale'];

/**
 * Il cellulare per l'app, solo se il numero è un cellulare italiano: un fisso non serve all'app
 * (minimizzazione, D450). Senza prefisso internazionale e senza spazi, così nel CSV non prende
 * l'apostrofo davanti che il CSV mette ai testi che cominciano con «+».
 */
export function mobileForApp(phone: string | null): string {
  if (!phone) return '';
  let digits = phone.replace(/[\s./()-]/g, '');
  if (digits.startsWith('+39')) digits = digits.slice(3);
  else if (digits.startsWith('0039')) digits = digits.slice(4);
  return /^3\d{8,9}$/.test(digits) ? digits : '';
}

/** Una posta elettronica che l'app può usare; altrimenti vuota. */
export function emailForApp(email: string | null): string {
  const e = email?.trim() ?? '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : '';
}

/**
 * Gli assistiti in carico dell'archivio quel giorno, per il file dell'app: gli stessi della ricerca
 * e del governo clinico (vivi, con la scelta del titolare in corso), solo con i recapiti che
 * servono.
 */
export async function appListRows(db: Database, archiveId: string, day: string) {
  const ids = (await inCareAt(db, [archiveId], day)).map((r) => r.patientId);
  if (!ids.length) return [];
  const rows = await db
    .select({
      fiscalCode: patient.fiscalCode,
      lastName: patient.lastName,
      firstName: patient.firstName,
      email: patient.email,
      phone: patient.phone,
    })
    .from(patient)
    .where(inArray(patient.id, ids))
    .orderBy(asc(patient.lastName), asc(patient.firstName));
  return rows.map((r) => ({
    'codice fiscale': r.fiscalCode.trim().toUpperCase(),
    cognome: r.lastName,
    nome: r.firstName,
    email: emailForApp(r.email),
    cellulare: mobileForApp(r.phone),
  }));
}

export const appListCsv = (rows: Record<string, string>[]) => toCsv(APP_LIST_COLUMNS, rows);
