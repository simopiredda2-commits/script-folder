import {
  tsPhone,
  whiteDoctorProblems,
  type PrescriptionMessage,
  type WhiteDoctorAddress,
} from '@mmg/integrations';
import { selectRegionalPackage } from '@mmg/regions';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { appUser, doctorProfile, studio } from '../db/schema';

/** I dati del medico che la ricetta bianca elettronica vuole (D447), come li ha il programma. */
export interface WhiteDoctor {
  /** Medico di medicina generale o sostituto: gli altri ruoli non firmano ricette. */
  isDoctor: boolean;
  fiscalCode: string | null;
  orderNumber: string | null;
  tsSpecialization: string | null;
  clinicalSpecialization: string | null;
  /** L'indirizzo dello studio del medico. */
  address: WhiteDoctorAddress;
  /** Il telefono del medico o, se il suo non si può scrivere come vuole il Sistema TS, dello studio. */
  phone: string | null;
  /** codRegione: la regione dello studio nell'elenco del Ministero. */
  regionCode: string | null;
  aslCode: string | null;
}

const trimmed = (x: string | null | undefined) => x?.trim() || null;

/**
 * I dati del medico per la ricetta bianca: dal suo profilo e dallo studio in cui lavora (D447).
 * Indirizzo dello studio; telefono del medico o, se il suo manca o non è un numero italiano, quello
 * dello studio, come per le note degli stupefacenti (R23).
 */
export async function loadWhiteDoctor(db: Database, userId: string): Promise<WhiteDoctor> {
  const [r] = await db
    .select({
      roles: appUser.roles,
      fiscalCode: doctorProfile.fiscalCode,
      orderNumber: doctorProfile.orderNumber,
      tsSpecialization: doctorProfile.tsSpecialization,
      clinicalSpecialization: doctorProfile.clinicalSpecialization,
      doctorPhone: doctorProfile.phone,
      aslCode: doctorProfile.aslCode,
      street: studio.address,
      postalCode: studio.postalCode,
      municipality: studio.municipality,
      province: studio.province,
      studioPhone: studio.phone,
      regionName: studio.regionName,
    })
    .from(appUser)
    .innerJoin(studio, eq(studio.id, appUser.studioId))
    .leftJoin(doctorProfile, eq(doctorProfile.userId, appUser.id))
    .where(eq(appUser.id, userId));
  if (!r) throw new Error('Utente non trovato');
  const phones = [trimmed(r.doctorPhone), trimmed(r.studioPhone)].filter(
    (x): x is string => x !== null,
  );
  return {
    isDoctor: r.roles.includes('owner_doctor') || r.roles.includes('substitute_doctor'),
    fiscalCode: trimmed(r.fiscalCode),
    orderNumber: trimmed(r.orderNumber),
    tsSpecialization: trimmed(r.tsSpecialization),
    clinicalSpecialization: trimmed(r.clinicalSpecialization),
    address: {
      street: trimmed(r.street),
      postalCode: trimmed(r.postalCode),
      municipality: trimmed(r.municipality),
      province: trimmed(r.province),
    },
    phone: phones.find((p) => tsPhone(p) !== null) ?? phones[0] ?? null,
    regionCode: selectRegionalPackage({ regionName: r.regionName }).region?.code ?? null,
    aslCode: trimmed(r.aslCode),
  };
}

/** Che cosa manca dei dati obbligatori del medico, con le parole per lui (vuoto: ci sono). */
export const whiteDoctorMissing = (d: WhiteDoctor): string[] => whiteDoctorProblems(d);

/** I campi del medico che entrano nel messaggio della ricetta bianca. */
export function whiteDoctorFields(
  d: WhiteDoctor,
): Omit<PrescriptionMessage['doctor'], 'userId' | 'name'> {
  return {
    orderNumber: d.orderNumber,
    tsSpecialization: d.tsSpecialization,
    clinicalSpecialization: d.clinicalSpecialization,
    address: d.address,
    phone: d.phone,
    regionCode: d.regionCode,
    aslCode: d.aslCode,
  };
}
