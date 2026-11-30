import {
  GENERIC_REGISTRY_NAMES,
  type RegistryDemographics,
  type RegistryExemption,
  type RegistryGateway,
  type RegistryNames,
  type RegistryProfile,
} from '@mmg/integrations';
import { regionalPackageKey } from '@mmg/regions';
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { logAccess } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import {
  appUser,
  archive,
  registryChange,
  registryDoctorChange,
  registryLink,
  registryNewPatient,
  registrySyncRun,
  registrySyncRunStudio,
  doctorProfile,
  exemption,
  patient,
  patientArchiveMove,
  patientChoice,
  prescription,
  sickLeaveCertificate,
  studio,
} from '../db/schema';
import { withActor, type Tx } from '../db/tx';
import { HttpError } from '../http/errors';
import { studioDate } from '../prescriptions/rules-check';
import type { RegionalChoice } from '../regions/integrations';
import { studioRegion } from '../regions/region';
import {
  registryDifferences,
  registryText,
  sameRegistry,
  type RegistryDifference,
} from './demographics';
import { unrefTimer } from '../timers';

/**
 * Esenzioni e scelte del medico dall'anagrafe regionale degli assistiti della regione dello studio
 * (D197, D302). L'anagrafe è la fonte: le righe che ne arrivano hanno la provenienza «anagrafe»,
 * nello studio non si modificano, e a ogni controllo si allineano a quello che l'anagrafe dice
 * adesso (nuove, cambiate, tolte). Una riga tolta nell'anagrafe non si cancella: resta annullata,
 * con il motivo. Le righe inserite a mano non si toccano. Ogni variazione resta in
 * `registry_change`, in parole, con il nome dell'anagrafe della regione.
 *
 * L'anagrafe la dà il pacchetto della regione dello studio di ogni paziente (D302): il servizio e il
 * nome con le sue parole. Uno studio di una regione senza anagrafe, nel programma, non ne ha.
 */

/** L'anagrafe di una regione per il servizio: il servizio e il nome con le sue parole. */
export interface RegistryRuntime {
  gateway: RegistryGateway;
  names: RegistryNames;
}

/** La prima lettera maiuscola, per le frasi che cominciano con il nome dell'anagrafe. */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Motivo dell'annullamento di una riga che non c'è più nell'anagrafe. */
export const notInRegistry = (n: RegistryNames) => `Non c’è più ${n.in}`;

export type RegistryTrigger = 'notte' | 'notifica' | 'manuale' | 'ricetta';
export type RegistryOutcome =
  'aggiornato' | 'non_trovato' | 'ambiguo' | 'non_raggiungibile' | 'rifiutato' | 'spento';

export interface RegistryDeps {
  db: Database;
  /** L'anagrafe della regione (la chiave del pacchetto), o null se la regione non ce l'ha. */
  registries: RegionalChoice<RegistryRuntime>;
  /** Le regioni che hanno un'anagrafe: se ne ascoltano le variazioni. */
  regions: readonly string[];
  /** «prova» o «produzione» (D170): in produzione il simulatore non vale come anagrafe. */
  environment: string;
  now: () => Date;
}

export interface SyncResult {
  outcome: RegistryOutcome;
  message: string | null;
  changes: number;
}

/** In produzione con il simulatore l'anagrafe è spenta: i dati del simulatore non sono veri. */
export const registryAvailable = (
  environment: string,
  gateway: Pick<RegistryGateway, 'environment'>,
) => !(environment === 'produzione' && gateway.environment === 'simulator');

export const registryUnavailable = (n: RegistryNames) =>
  `${cap(n.the)} non è ancora collegata al servizio vero: esenzioni e scelte si inseriscono a mano`;

/** Quando la regione dello studio non ha, nel programma, l'anagrafe regionale. */
export const NO_REGIONAL_REGISTRY =
  'La regione dello studio non ha ancora, nel programma, l’anagrafe regionale degli assistiti: esenzioni e scelte si inseriscono a mano';

const itDate = (iso: string) => iso.split('-').reverse().join('/');

/** Un'esenzione in parole, come la dice l'anagrafe. */
export function exemptionText(e: RegistryExemption): string {
  const code =
    e.prescriptionCode && e.prescriptionCode !== e.code
      ? ` (in ricetta ${e.prescriptionCode})`
      : '';
  return `Esenzione ${e.code}${code} dal ${itDate(e.validFrom)}${e.validTo ? ` al ${itDate(e.validTo)}` : ', senza scadenza'}`;
}

function choiceText(
  doctor: string,
  c: {
    chosenOn: string;
    expiresOn: string | null;
    endedOn: string | null;
    endReason: string | null;
  },
): string {
  const end = c.endedOn
    ? `, cessata il ${itDate(c.endedOn)}${c.endReason ? ` (${c.endReason})` : ''}`
    : c.expiresOn
      ? `, in scadenza il ${itDate(c.expiresOn)}`
      : '';
  return `Scelta di ${doctor} dal ${itDate(c.chosenOn)}${end}`;
}

interface Change {
  kind: 'esenzione' | 'scelta' | 'anagrafica' | 'stato' | 'archivio';
  change: 'nuova' | 'cambiata' | 'tolta';
  subject: string;
  description: string;
}

/** Allinea le righe dell'anagrafe del paziente al profilo; restituisce le variazioni. */
async function reconcile(
  tx: Tx,
  p: { id: string; studioId: string },
  profile: RegistryProfile,
  by: { at: Date; userId: string | null },
  names: RegistryNames,
): Promise<Change[]> {
  const changes: Change[] = [];
  const annul = { annulledAt: by.at, annulledBy: by.userId, annulReason: notInRegistry(names) };

  // Esenzioni: una riga per codice e data d'inizio.
  const key = (code: string, from: string) => `${code}|${from}`;
  const have = new Map(
    (
      await tx
        .select()
        .from(exemption)
        .where(
          and(
            eq(exemption.patientId, p.id),
            eq(exemption.source, 'registry'),
            isNull(exemption.annulledAt),
          ),
        )
    ).map((e) => [key(e.code, e.validFrom), e]),
  );
  const seen = new Set<string>();
  for (const e of profile.exemptions) {
    const k = key(e.code, e.validFrom);
    seen.add(k);
    const row = have.get(k);
    if (!row) {
      await tx.insert(exemption).values({
        patientId: p.id,
        code: e.code,
        validFrom: e.validFrom,
        validTo: e.validTo,
        prescriptionCode: e.prescriptionCode,
        source: 'registry',
      });
      changes.push({
        kind: 'esenzione',
        change: 'nuova',
        subject: e.code,
        description: exemptionText(e),
      });
    } else if (row.validTo !== e.validTo || row.prescriptionCode !== e.prescriptionCode) {
      await tx
        .update(exemption)
        .set({ validTo: e.validTo, prescriptionCode: e.prescriptionCode })
        .where(eq(exemption.id, row.id));
      changes.push({
        kind: 'esenzione',
        change: 'cambiata',
        subject: e.code,
        description: exemptionText(e),
      });
    }
  }
  for (const [k, row] of have) {
    if (seen.has(k)) continue;
    await tx.update(exemption).set(annul).where(eq(exemption.id, row.id));
    changes.push({
      kind: 'esenzione',
      change: 'tolta',
      subject: row.code,
      description: `${exemptionText({ code: row.code, prescriptionCode: row.prescriptionCode, validFrom: row.validFrom, validTo: row.validTo })}: non c’è più ${names.in}`,
    });
  }

  // Scelte: solo quelle con un medico dello studio, riconosciuto dal codice fiscale.
  const doctors = await tx
    .select({
      userId: doctorProfile.userId,
      fiscalCode: doctorProfile.fiscalCode,
      name: appUser.displayName,
    })
    .from(doctorProfile)
    .innerJoin(appUser, eq(appUser.id, doctorProfile.userId))
    .where(and(eq(appUser.studioId, p.studioId), isNotNull(doctorProfile.fiscalCode)));
  const byCf = new Map(doctors.map((d) => [d.fiscalCode!.toUpperCase(), d]));
  const nameOf = new Map(doctors.map((d) => [d.userId, d.name]));
  const ckey = (doctor: string, on: string) => `${doctor}|${on}`;
  const haveChoices = new Map(
    (
      await tx
        .select()
        .from(patientChoice)
        .where(
          and(
            eq(patientChoice.patientId, p.id),
            eq(patientChoice.source, 'registry'),
            isNull(patientChoice.annulledAt),
          ),
        )
    ).map((c) => [ckey(c.doctorUserId, c.chosenOn), c]),
  );
  const seenChoices = new Set<string>();
  for (const c of profile.choices) {
    const d = byCf.get(c.doctorFiscalCode.toUpperCase());
    if (!d) continue;
    const k = ckey(d.userId, c.chosenOn);
    seenChoices.add(k);
    const row = haveChoices.get(k);
    if (!row) {
      await tx.insert(patientChoice).values({
        patientId: p.id,
        doctorUserId: d.userId,
        chosenOn: c.chosenOn,
        expiresOn: c.expiresOn,
        endedOn: c.endedOn,
        endReason: c.endReason,
        source: 'registry',
      });
      changes.push({
        kind: 'scelta',
        change: 'nuova',
        subject: d.name,
        description: choiceText(d.name, c),
      });
    } else if (
      row.expiresOn !== c.expiresOn ||
      row.endedOn !== c.endedOn ||
      row.endReason !== c.endReason
    ) {
      await tx
        .update(patientChoice)
        .set({ expiresOn: c.expiresOn, endedOn: c.endedOn, endReason: c.endReason })
        .where(eq(patientChoice.id, row.id));
      changes.push({
        kind: 'scelta',
        change: 'cambiata',
        subject: d.name,
        description: choiceText(d.name, c),
      });
    }
  }
  for (const [k, row] of haveChoices) {
    if (seenChoices.has(k)) continue;
    await tx.update(patientChoice).set(annul).where(eq(patientChoice.id, row.id));
    const name = nameOf.get(row.doctorUserId) ?? 'un medico dello studio';
    changes.push({
      kind: 'scelta',
      change: 'tolta',
      subject: name,
      description: `${choiceText(name, row)}: non c’è più ${names.in}`,
    });
  }
  return changes;
}

/**
 * Stato del paziente secondo la scelta del titolare dell'archivio nell'anagrafe (D198). Scelta
 * cessata e nessuna in corso: «revocato», da solo, anche se era temporaneo (D260); di nuovo una
 * scelta in corso: «in carico», o «temporaneo» se la scelta ha una scadenza, come alla
 * registrazione dall'anagrafe (D199). Una scelta temporanea solo scaduta, non cessata, non cambia
 * lo stato: alla ricetta avvisa la R20. I deceduti non si toccano: nessuno dei due passaggi vale
 * per loro. Senza scelte dell'anagrafe per il titolare nulla cambia.
 */
async function alignStatus(
  tx: Tx,
  patientId: string,
  by: { at: Date; today: string },
): Promise<Change | null> {
  const [row] = await tx
    .select({ status: patient.status, owner: archive.ownerUserId, ownerName: appUser.displayName })
    .from(patient)
    .innerJoin(archive, eq(archive.id, patient.archiveId))
    .innerJoin(appUser, eq(appUser.id, archive.ownerUserId))
    .where(eq(patient.id, patientId));
  if (!row) return null;
  const choices = await tx
    .select()
    .from(patientChoice)
    .where(
      and(
        eq(patientChoice.patientId, patientId),
        eq(patientChoice.doctorUserId, row.owner),
        eq(patientChoice.source, 'registry'),
        isNull(patientChoice.annulledAt),
      ),
    );
  const inForce = choices.find(
    (c) => c.chosenOn <= by.today && (!c.endedOn || c.endedOn > by.today),
  );
  const ended = choices
    .filter((c) => c.endedOn && c.endedOn <= by.today)
    .sort((a, b) => (a.endedOn! < b.endedOn! ? 1 : -1))[0];
  const set = async (status: 'active' | 'revoked' | 'temporary') =>
    tx.update(patient).set({ status, updatedAt: by.at }).where(eq(patient.id, patientId));
  if ((row.status === 'active' || row.status === 'temporary') && !inForce && ended) {
    await set('revoked');
    return {
      kind: 'stato',
      change: 'cambiata',
      subject: 'Stato del paziente',
      description: `Paziente revocato: ${choiceText(row.ownerName, ended)}`,
    };
  }
  if (row.status === 'revoked' && inForce) {
    const back = inForce.expiresOn ? 'temporary' : 'active';
    await set(back);
    return {
      kind: 'stato',
      change: 'cambiata',
      subject: 'Stato del paziente',
      description: `${back === 'temporary' ? 'Paziente di nuovo temporaneo' : 'Paziente di nuovo in carico'}: ${choiceText(row.ownerName, inForce)}`,
    };
  }
  return null;
}

/** Le scelte dell'anagrafe che valgono oggi: iniziate, non cessate, non scadute. */
const inForceOn = (
  c: { chosenOn: string; endedOn: string | null; expiresOn: string | null },
  today: string,
) =>
  c.chosenOn <= today &&
  (!c.endedOn || c.endedOn > today) &&
  (!c.expiresOn || c.expiresOn >= today);

/**
 * Cambio di medico dentro lo studio (D200). Se la scelta dell'anagrafe che vale oggi, la più recente, è di
 * un altro medico dello studio, titolare di un altro archivio, lo spostamento si propone al
 * titolare dell'archivio dove il paziente sta. La stessa scelta, già proposta o già rifiutata, non
 * si ripropone; una scelta nuova sì. Senza una scelta così, con il paziente deceduto o già
 * nell'archivio del medico scelto, la proposta decade.
 */
async function proposeDoctorChange(
  tx: Tx,
  patientId: string,
  by: { at: Date; today: string },
  names: RegistryNames,
): Promise<Change | null> {
  const [row] = await tx
    .select({
      studioId: patient.studioId,
      archiveId: patient.archiveId,
      status: patient.status,
      owner: archive.ownerUserId,
      ownerName: appUser.displayName,
    })
    .from(patient)
    .innerJoin(archive, eq(archive.id, patient.archiveId))
    .innerJoin(appUser, eq(appUser.id, archive.ownerUserId))
    .where(eq(patient.id, patientId));
  if (!row) return null;
  const [current] = await tx
    .select()
    .from(registryDoctorChange)
    .where(eq(registryDoctorChange.patientId, patientId));
  const withdraw = async () => {
    if (current?.status === 'da_decidere')
      await tx
        .update(registryDoctorChange)
        .set({ status: 'superato', detectedAt: by.at })
        .where(eq(registryDoctorChange.id, current.id));
    return null;
  };
  if (row.status === 'deceased') return withdraw();
  const choices = await tx
    .select({ c: patientChoice, archiveId: archive.id, name: appUser.displayName })
    .from(patientChoice)
    .innerJoin(
      archive,
      and(eq(archive.ownerUserId, patientChoice.doctorUserId), eq(archive.studioId, row.studioId)),
    )
    .innerJoin(appUser, eq(appUser.id, patientChoice.doctorUserId))
    .where(
      and(
        eq(patientChoice.patientId, patientId),
        eq(patientChoice.source, 'registry'),
        isNull(patientChoice.annulledAt),
      ),
    );
  const valid = choices.filter(({ c }) => inForceOn(c, by.today));
  const latest = valid.reduce<(typeof valid)[number] | null>(
    (a, b) => (!a || a.c.chosenOn < b.c.chosenOn ? b : a),
    null,
  );
  // Un medico con più archivi nello studio: non si sa in quale; nessuna proposta.
  const targets = latest ? valid.filter((v) => v.c.id === latest.c.id) : [];
  if (
    !latest ||
    targets.length !== 1 ||
    latest.c.doctorUserId === row.owner ||
    latest.archiveId === row.archiveId
  )
    return withdraw();
  const values = {
    studioId: row.studioId,
    fromArchiveId: row.archiveId,
    toArchiveId: latest.archiveId,
    toDoctorUserId: latest.c.doctorUserId,
    chosenOn: latest.c.chosenOn,
  };
  const same =
    !!current &&
    current.fromArchiveId === values.fromArchiveId &&
    current.toArchiveId === values.toArchiveId &&
    current.toDoctorUserId === values.toDoctorUserId &&
    current.chosenOn === values.chosenOn;
  if (same && (current.status === 'da_decidere' || current.status === 'non_spostato')) return null;
  if (current)
    await tx
      .update(registryDoctorChange)
      .set({
        ...values,
        status: 'da_decidere',
        detectedAt: by.at,
        decidedBy: null,
        decidedAt: null,
      })
      .where(eq(registryDoctorChange.id, current.id));
  else
    await tx
      .insert(registryDoctorChange)
      .values({ ...values, patientId, status: 'da_decidere', detectedAt: by.at });
  return {
    kind: 'archivio',
    change: 'nuova',
    subject: latest.name,
    description: `Scelta ${names.in} di ${latest.name} dal ${itDate(latest.c.chosenOn)}: lo spostamento nel suo archivio lo decide ${row.ownerName}`,
  };
}

/** Pratiche aperte che fermano lo spostamento (D200), in parole: «1 ricetta da firmare». */
const OPEN_PRESCRIPTIONS = ['draft', 'to_sign', 'sending', 'error'] as const;
const OPEN_CERTIFICATES = ['draft', 'sending', 'error'] as const;
const OPEN_LABEL: Record<string, string> = {
  draft: 'in bozza',
  to_sign: 'da firmare',
  sending: 'in invio',
  error: 'con un errore d’invio',
};

async function openItems(tx: Tx, patientId: string): Promise<string[]> {
  const rx = await tx
    .select({ status: prescription.status, n: count() })
    .from(prescription)
    .where(
      and(
        eq(prescription.patientId, patientId),
        inArray(prescription.status, [...OPEN_PRESCRIPTIONS]),
      ),
    )
    .groupBy(prescription.status);
  const certs = await tx
    .select({ status: sickLeaveCertificate.status, n: count() })
    .from(sickLeaveCertificate)
    .where(
      and(
        eq(sickLeaveCertificate.patientId, patientId),
        inArray(sickLeaveCertificate.status, [...OPEN_CERTIFICATES]),
      ),
    )
    .groupBy(sickLeaveCertificate.status);
  const words = (n: number, one: string, many: string, status: string) =>
    `${n} ${n === 1 ? one : many} ${OPEN_LABEL[status]}`;
  return [
    ...OPEN_PRESCRIPTIONS.flatMap((st) => {
      const r = rx.find((x) => x.status === st);
      return r ? [words(r.n, 'ricetta', 'ricette', st)] : [];
    }),
    ...OPEN_CERTIFICATES.flatMap((st) => {
      const r = certs.find((x) => x.status === st);
      return r ? [words(r.n, 'certificato', 'certificati', st)] : [];
    }),
  ];
}

/** Il cambio di medico come l'ha visto chi decide: medico scelto e data della scelta. */
export interface SeenDoctorChange {
  doctorUserId: string;
  chosenOn: string;
}

export function createRegistryService(deps: RegistryDeps) {
  const { db } = deps;

  /** L'anagrafe dello studio, o null se la sua regione non ce l'ha. */
  async function registryOf(studioId: string): Promise<RegistryRuntime | null> {
    return deps.registries.for(await studioRegion(db, studioId));
  }

  /**
   * Gli studi che usano quell'anagrafe: della sua regione, o tutti se l'anagrafe è data dalla
   * configurazione per ogni regione (le prove, o un adattatore vero).
   */
  async function studiosUsing(r: RegistryRuntime): Promise<Set<string>> {
    const rows = await db.select({ id: studio.id, regionName: studio.regionName }).from(studio);
    return new Set(
      rows
        .filter((s) => deps.registries.for(regionalPackageKey(s.regionName)) === r)
        .map((s) => s.id),
    );
  }

  /** Le anagrafi delle regioni che ne hanno una, ognuna una volta. */
  function runtimes(regions: readonly string[] = deps.regions): RegistryRuntime[] {
    const out: RegistryRuntime[] = [];
    for (const region of regions) {
      const r = deps.registries.for(region);
      if (r && !out.includes(r)) out.push(r);
    }
    return out;
  }

  /** Perché l'anagrafe dello studio non si usa, o null se si usa. */
  function offReason(r: RegistryRuntime | null): string | null {
    if (!r) return NO_REGIONAL_REGISTRY;
    if (!registryAvailable(deps.environment, r.gateway)) return registryUnavailable(r.names);
    return null;
  }

  async function record(
    tx: Tx,
    p: { id: string; studioId: string },
    outcome: RegistryOutcome,
    fields: {
      registryId?: string | null;
      message?: string | null;
      updated?: boolean;
      demographics?: RegistryDemographics | null;
    },
  ) {
    const at = deps.now();
    const values = {
      patientId: p.id,
      checkedAt: at,
      outcome,
      message: fields.message ?? null,
      ...(fields.registryId !== undefined ? { registryId: fields.registryId } : {}),
      ...(fields.updated ? { updatedAt: at } : {}),
      ...(fields.demographics !== undefined ? { demographics: fields.demographics } : {}),
    };
    await tx
      .insert(registryLink)
      .values(values)
      .onConflictDoUpdate({ target: registryLink.patientId, set: values });
  }

  /** Trova l'identificativo dell'anagrafe dal codice fiscale: uno solo, o nessuno. */
  async function resolve(
    r: RegistryRuntime,
    p: { id: string; studioId: string; fiscalCode: string },
  ): Promise<{ registryId: string } | { outcome: RegistryOutcome; message: string }> {
    const found = await r.gateway.findByFiscalCode(p.fiscalCode);
    if (found.outcome === 'unreachable')
      return { outcome: 'non_raggiungibile', message: found.message };
    if (found.outcome === 'rejected') return { outcome: 'rifiutato', message: found.message };
    if (found.registryIds.length === 0)
      return {
        outcome: 'non_trovato',
        message: `Nessun assistito ${r.names.in} con questo codice fiscale`,
      };
    if (found.registryIds.length > 1)
      return {
        outcome: 'ambiguo',
        message: `Più assistiti ${r.names.in} con questo codice fiscale: va chiarito con l’ASL`,
      };
    return { registryId: found.registryIds[0]! };
  }

  /**
   * Controlla un paziente sull'anagrafe della regione del suo studio e allinea esenzioni e scelte.
   * Senza rete, o se l'anagrafe non trova la persona, i dati restano quelli di prima e il motivo
   * resta nel collegamento.
   *
   * Un controllo alla volta per paziente, anche con più processi (D198): chi arriva dopo aspetta il
   * blocco e legge l'anagrafe dopo, così due notifiche vicine non registrano due volte la stessa
   * variazione e un profilo letto prima non annulla uno letto dopo.
   */
  async function syncPatient(
    patientId: string,
    trigger: RegistryTrigger,
    userId: string | null = null,
  ): Promise<SyncResult> {
    const [where] = await db
      .select({ studioId: patient.studioId })
      .from(patient)
      .where(eq(patient.id, patientId));
    if (!where) throw new Error('Paziente non trovato');
    const r = await registryOf(where.studioId);
    const off = offReason(r);
    if (off || !r) return { outcome: 'spento', message: off, changes: 0 };
    const { gateway, names } = r;
    return withActor(db, userId, async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`anagrafe:${patientId}`}, 0))`,
      );
      const [p] = await tx
        .select({ id: patient.id, studioId: patient.studioId, fiscalCode: patient.fiscalCode })
        .from(patient)
        .where(eq(patient.id, patientId));
      if (!p) throw new Error('Paziente non trovato');
      const [link] = await tx.select().from(registryLink).where(eq(registryLink.patientId, p.id));

      let registryId = link?.registryId ?? null;
      let fetched = registryId ? await gateway.getProfile(registryId) : null;
      // Senza identificativo, o se l'anagrafe non lo riconosce più (profili unificati), si cerca
      // per codice fiscale.
      if (!fetched || fetched.outcome === 'not_found') {
        const found = await resolve(r, p);
        if ('outcome' in found) {
          await record(tx, p, found.outcome, {
            message: found.message,
            ...(found.outcome === 'non_trovato' ? { registryId: null } : {}),
          });
          return { outcome: found.outcome, message: found.message, changes: 0 };
        }
        registryId = found.registryId;
        fetched = await gateway.getProfile(registryId);
      }
      if (fetched.outcome === 'unreachable' || fetched.outcome === 'rejected') {
        const outcome = fetched.outcome === 'unreachable' ? 'non_raggiungibile' : 'rifiutato';
        await record(tx, p, outcome, { message: fetched.message });
        return { outcome, message: fetched.message, changes: 0 };
      }
      if (fetched.outcome === 'not_found') {
        const message = `L’assistito non c’è più ${names.in} con questo identificativo`;
        await record(tx, p, 'non_trovato', { registryId: null, message });
        return { outcome: 'non_trovato', message, changes: 0 };
      }
      const profile = fetched.profile;
      if (profile.fiscalCode.toUpperCase() !== p.fiscalCode.toUpperCase()) {
        const message = `${cap(names.the)} ha risposto con un altro codice fiscale: nulla è stato cambiato`;
        await record(tx, p, 'rifiutato', { registryId: null, message });
        return { outcome: 'rifiutato', message, changes: 0 };
      }
      const at = deps.now();
      const demographics = profile.demographics ?? null;
      const list = await reconcile(tx, p, profile, { at, userId }, names);
      // Anagrafica: le differenze con la cartella si registrano quando l'anagrafe manda dati nuovi;
      // nella cartella entrano solo se qualcuno le conferma dal pannello.
      if (demographics && !sameRegistry(link?.demographics, demographics)) {
        const [full] = await tx.select().from(patient).where(eq(patient.id, p.id));
        const diffs = registryDifferences(demographics, full!, link?.demographicsDismissed ?? {});
        if (diffs.length)
          list.push({
            kind: 'anagrafica',
            change: link?.demographics ? 'cambiata' : 'nuova',
            subject: 'Anagrafica',
            description: registryText(diffs, names),
          });
      }
      const status = await alignStatus(tx, p.id, { at, today: studioDate(at) });
      if (status) list.push(status);
      const move = await proposeDoctorChange(tx, p.id, { at, today: studioDate(at) }, names);
      if (move) list.push(move);
      if (list.length)
        await tx
          .insert(registryChange)
          .values(list.map((c) => ({ ...c, studioId: p.studioId, patientId: p.id, at, trigger })));
      // Nel registro: ogni controllo chiesto da una persona, e ogni volta che l'anagrafe cambia la
      // cartella. Il controllo di ogni notte e le notifiche senza variazioni non leggono né cambiano
      // nulla.
      if (userId || list.length)
        await logAccess(tx, {
          studioId: p.studioId,
          userId,
          patientId: p.id,
          action: 'aggiornamento_anagrafe_regionale',
          outcome: 'riuscito',
          details: { avvio: trigger, variazioni: list.length },
        });
      await record(tx, p, 'aggiornato', { registryId, updated: true, demographics });
      return { outcome: 'aggiornato', message: null, changes: list.length };
    });
  }

  /**
   * Prima dei controlli di una ricetta con esenzione: se l'ultimo aggiornamento dall'anagrafe ha
   * più di `maxAgeMinutes`, si rilegge il paziente. Se l'anagrafe non risponde entro `timeoutMs`,
   * valgono i dati che ci sono: il controllo non si ferma per questo.
   */
  async function refreshIfStale(
    patientId: string,
    userId: string | null,
    { maxAgeMinutes = 10, timeoutMs = 3000 } = {},
  ): Promise<void> {
    const [where] = await db
      .select({ studioId: patient.studioId })
      .from(patient)
      .where(eq(patient.id, patientId));
    if (!where || offReason(await registryOf(where.studioId))) return;
    const [link] = await db
      .select()
      .from(registryLink)
      .where(eq(registryLink.patientId, patientId));
    if (link?.updatedAt && deps.now().getTime() - link.updatedAt.getTime() < maxAgeMinutes * 60_000)
      return;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      syncPatient(patientId, 'ricetta', userId),
      new Promise<void>((resolve) => {
        timer = unrefTimer(setTimeout(resolve, timeoutMs));
      }),
    ]).finally(() => clearTimeout(timer));
  }

  /**
   * Nuovi assistiti (D199). Per un assistito notificato dall'anagrafe di una regione si guardano le
   * sue scelte che valgono oggi o più avanti, con un medico titolare di uno studio che usa quella
   * anagrafe (riconosciuto dal codice fiscale, con il suo archivio). Nello studio dove il paziente
   * c'è già (stesso codice fiscale) lo si allinea; altrimenti entra fra i nuovi assistiti
   * dell'archivio del medico, da registrare. Una scelta che non vale più, o il decesso, lo toglie
   * dall'elenco. Un assistito che medico o segreteria hanno scelto di non registrare non si
   * ripropone, finché l'anagrafe non manda una scelta nuova. Un controllo alla volta per assistito,
   * anche con più processi.
   */
  async function discover(
    r: RegistryRuntime,
    registryId: string,
    synced: ReadonlySet<string> = new Set(),
  ) {
    if (offReason(r)) return;
    const studios = await studiosUsing(r);
    if (studios.size === 0) return;
    const toSync: string[] = [];
    await withActor(db, null, async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`anagrafe-nuovo:${registryId}`}, 0))`,
      );
      const fetched = await r.gateway.getProfile(registryId);
      if (fetched.outcome !== 'found') return;
      const profile = fetched.profile;
      const at = deps.now();
      const today = studioDate(at);
      const fiscalCode = profile.fiscalCode.toUpperCase();
      const doctors = (
        await tx
          .select({
            userId: doctorProfile.userId,
            fiscalCode: doctorProfile.fiscalCode,
            studioId: appUser.studioId,
            archiveId: archive.id,
          })
          .from(doctorProfile)
          .innerJoin(appUser, eq(appUser.id, doctorProfile.userId))
          .innerJoin(archive, eq(archive.ownerUserId, doctorProfile.userId))
          .where(isNotNull(doctorProfile.fiscalCode))
      ).filter((d) => studios.has(d.studioId));
      const byCf = new Map(doctors.map((d) => [d.fiscalCode!.toUpperCase(), d]));
      // Per ogni studio la scelta più recente che vale; nessuna se l'anagrafe dice il decesso.
      const current = new Map<
        string,
        { doctor: (typeof doctors)[number]; choice: RegistryProfile['choices'][number] }
      >();
      if (!profile.demographics?.deceasedOn)
        for (const c of profile.choices) {
          const d = byCf.get(c.doctorFiscalCode.toUpperCase());
          const valid = (!c.endedOn || c.endedOn > today) && (!c.expiresOn || c.expiresOn >= today);
          if (!d || !valid) continue;
          const seen = current.get(d.studioId);
          if (!seen || seen.choice.chosenOn < c.chosenOn)
            current.set(d.studioId, { doctor: d, choice: c });
        }
      const rows = (
        await tx
          .select()
          .from(registryNewPatient)
          .where(eq(registryNewPatient.registryId, registryId))
      ).filter((row) => studios.has(row.studioId));
      const withdraw = (id: string) =>
        tx
          .update(registryNewPatient)
          .set({ status: 'superato', notifiedAt: at })
          .where(
            and(eq(registryNewPatient.id, id), eq(registryNewPatient.status, 'da_registrare')),
          );
      for (const [studioId, { doctor, choice }] of current) {
        const row = rows.find((x) => x.studioId === studioId);
        const [already] = await tx
          .select({ id: patient.id })
          .from(patient)
          .where(and(eq(patient.studioId, studioId), eq(patient.fiscalCode, fiscalCode)));
        if (already) {
          // Il paziente c'è già: si collega e si allinea (dopo, fuori da questo blocco).
          if (!synced.has(already.id)) toSync.push(already.id);
          if (row) await withdraw(row.id);
          continue;
        }
        const values = {
          archiveId: doctor.archiveId,
          doctorUserId: doctor.userId,
          fiscalCode,
          lastName: profile.lastName,
          firstName: profile.firstName,
          birthDate: profile.birthDate,
          chosenOn: choice.chosenOn,
          expiresOn: choice.expiresOn,
          demographics: profile.demographics ?? null,
        };
        if (!row) {
          await tx
            .insert(registryNewPatient)
            .values({ ...values, studioId, registryId, status: 'da_registrare', notifiedAt: at });
          continue;
        }
        if (row.status === 'registrato') continue;
        // Una scelta nuova (altro medico o altra data) si ripropone, anche se la prima no.
        const sameChoice = row.doctorUserId === doctor.userId && row.chosenOn === choice.chosenOn;
        const status =
          row.status === 'non_registrato' && sameChoice ? 'non_registrato' : 'da_registrare';
        const changed =
          status !== row.status ||
          row.archiveId !== values.archiveId ||
          !sameChoice ||
          row.expiresOn !== values.expiresOn ||
          row.lastName !== values.lastName ||
          row.firstName !== values.firstName ||
          row.birthDate !== values.birthDate ||
          !sameRegistry(row.demographics, values.demographics);
        if (changed)
          await tx
            .update(registryNewPatient)
            .set({
              ...values,
              status,
              notifiedAt: at,
              ...(status === 'da_registrare' ? { decidedBy: null, decidedAt: null } : {}),
            })
            .where(eq(registryNewPatient.id, row.id));
      }
      // Dove la scelta non vale più, l'assistito esce dall'elenco.
      for (const row of rows) if (!current.has(row.studioId)) await withdraw(row.id);
    });
    for (const id of toSync) await syncPatient(id, 'notifica');
  }

  /** Differenze di oggi fra l'anagrafica dell'anagrafe e la cartella del paziente. */
  async function differences(patientId: string): Promise<RegistryDifference[]> {
    const [row] = await db
      .select({ p: patient, link: registryLink })
      .from(patient)
      .leftJoin(registryLink, eq(registryLink.patientId, patient.id))
      .where(eq(patient.id, patientId));
    if (!row) return [];
    return registryDifferences(
      row.link?.demographics,
      row.p,
      row.link?.demographicsDismissed ?? {},
    );
  }

  /** Il nome dell'anagrafe dello studio, con le sue parole: quelle generiche se non ce l'ha. */
  async function namesOf(studioId: string): Promise<RegistryNames> {
    return (await registryOf(studioId))?.names ?? GENERIC_REGISTRY_NAMES;
  }

  return {
    /** Se lo studio ha l'anagrafe e si può usare. */
    async available(studioId: string) {
      return offReason(await registryOf(studioId)) === null;
    },
    /** L'anagrafe dello studio: nome e parole, ambiente, e perché non si usa. */
    async forStudio(studioId: string) {
      const r = await registryOf(studioId);
      return {
        names: r?.names ?? null,
        environment: r?.gateway.environment ?? null,
        off: offReason(r),
      };
    },
    namesOf,
    syncPatient,
    refreshIfStale,
    differences,
    discover,

    /** Nuovi assistiti da registrare negli archivi indicati (D199), con il nome del medico. */
    async newPatientsFor(studioId: string, archiveIds: readonly string[]) {
      if (archiveIds.length === 0) return [];
      return db
        .select({ c: registryNewPatient, doctor: appUser.displayName })
        .from(registryNewPatient)
        .innerJoin(appUser, eq(appUser.id, registryNewPatient.doctorUserId))
        .where(
          and(
            eq(registryNewPatient.studioId, studioId),
            inArray(registryNewPatient.archiveId, [...archiveIds]),
            eq(registryNewPatient.status, 'da_registrare'),
          ),
        )
        .orderBy(registryNewPatient.lastName, registryNewPatient.firstName);
    },

    /**
     * Cambi di medico da decidere nello studio (D200), con il medico scelto e il titolare
     * dell'archivio dove il paziente sta. Solo quelli con il paziente ancora in quell'archivio.
     */
    async pendingDoctorChanges(studioId: string) {
      const owner = alias(appUser, 'titolare_di_prima');
      return db
        .select({
          c: registryDoctorChange,
          lastName: patient.lastName,
          firstName: patient.firstName,
          toName: appUser.displayName,
          fromName: owner.displayName,
        })
        .from(registryDoctorChange)
        .innerJoin(
          patient,
          and(
            eq(patient.id, registryDoctorChange.patientId),
            eq(patient.archiveId, registryDoctorChange.fromArchiveId),
          ),
        )
        .innerJoin(appUser, eq(appUser.id, registryDoctorChange.toDoctorUserId))
        .innerJoin(archive, eq(archive.id, registryDoctorChange.fromArchiveId))
        .innerJoin(owner, eq(owner.id, archive.ownerUserId))
        .where(
          and(
            eq(registryDoctorChange.studioId, studioId),
            eq(registryDoctorChange.status, 'da_decidere'),
          ),
        )
        .orderBy(patient.lastName, patient.firstName);
    },

    /**
     * «Sposta» (D200): il paziente passa nell'archivio del medico scelto, con la cartella intera, e
     * lo stato si riallinea con la scelta del nuovo titolare. Il permesso lo controlla chi chiama.
     * Si sposta solo il cambio che chi decide ha visto, senza pratiche aperte, e non mentre un
     * controllo con l'anagrafe lavora sullo stesso paziente: chi clicca non aspetta il blocco.
     */
    async moveToChosenDoctor(
      changeId: string,
      actor: Pick<Actor, 'userId' | 'studioId' | 'workstation'>,
      seen: SeenDoctorChange,
    ) {
      const names = await namesOf(actor.studioId);
      return withActor(db, actor.userId, async (tx) => {
        const [first] = await tx
          .select({ patientId: registryDoctorChange.patientId })
          .from(registryDoctorChange)
          .where(eq(registryDoctorChange.id, changeId));
        if (!first) throw new HttpError(404, 'Cambio di medico non trovato');
        const lock = await tx.execute<{ preso: boolean }>(
          sql`select pg_try_advisory_xact_lock(hashtextextended(${`anagrafe:${first.patientId}`}, 0)) as preso`,
        );
        if (!lock.rows[0]?.preso)
          throw new HttpError(
            409,
            `Controllo ${names.with} in corso per questo paziente: riprova tra poco`,
          );
        const [c] = await tx
          .select()
          .from(registryDoctorChange)
          .where(eq(registryDoctorChange.id, changeId))
          .for('update');
        if (c!.status !== 'da_decidere')
          throw new HttpError(
            409,
            c!.status === 'spostato' ? 'Già spostato' : 'Non è più da decidere: ricarica la pagina',
          );
        if (c!.toDoctorUserId !== seen.doctorUserId || c!.chosenOn !== seen.chosenOn)
          throw new HttpError(
            409,
            `${cap(names.the)} ha cambiato la scelta del paziente: ricarica la pagina`,
          );
        const [p] = await tx
          .select()
          .from(patient)
          .where(eq(patient.id, c!.patientId))
          .for('update');
        if (p!.archiveId !== c!.fromArchiveId)
          throw new HttpError(409, 'Il paziente non è più in questo archivio: ricarica la pagina');
        const open = await openItems(tx, p!.id);
        if (open.length)
          throw new HttpError(409, `Prima dello spostamento vanno chiuse: ${open.join(', ')}`, {
            aperte: open,
          });
        const at = deps.now();
        await tx
          .update(patient)
          .set({ archiveId: c!.toArchiveId, updatedAt: at })
          .where(eq(patient.id, p!.id));
        // Lo spostamento resta nello storico: dice chi aveva il paziente in un giorno (D240).
        await tx.insert(patientArchiveMove).values({
          studioId: p!.studioId,
          patientId: p!.id,
          fromArchiveId: c!.fromArchiveId,
          toArchiveId: c!.toArchiveId,
          movedAt: at,
          movedBy: actor.userId,
          doctorChangeId: c!.id,
        });
        await tx
          .update(registryDoctorChange)
          .set({ status: 'spostato', decidedBy: actor.userId, decidedAt: at })
          .where(eq(registryDoctorChange.id, c!.id));
        const [to] = await tx
          .select({ name: appUser.displayName })
          .from(appUser)
          .where(eq(appUser.id, c!.toDoctorUserId));
        const list: Change[] = [
          {
            kind: 'archivio',
            change: 'cambiata',
            subject: to!.name,
            description: `Spostato nell’archivio di ${to!.name}, scelto ${names.in} dal ${itDate(c!.chosenOn)}`,
          },
        ];
        const status = await alignStatus(tx, p!.id, { at, today: studioDate(at) });
        if (status) list.push(status);
        await tx.insert(registryChange).values(
          list.map((x) => ({
            ...x,
            studioId: p!.studioId,
            patientId: p!.id,
            at,
            trigger: 'manuale',
          })),
        );
        await logAccess(tx, {
          studioId: actor.studioId,
          userId: actor.userId,
          patientId: p!.id,
          action: 'spostamento_archivio',
          outcome: 'riuscito',
          workstation: actor.workstation,
          details: { da: c!.fromArchiveId, a: c!.toArchiveId, cambio: c!.id },
        });
        const [after] = await tx
          .select({ status: patient.status })
          .from(patient)
          .where(eq(patient.id, p!.id));
        return { patientId: p!.id, archiveId: c!.toArchiveId, status: after!.status };
      });
    },

    /**
     * «Non spostare» (D200): il paziente resta dov'è, e il cambio non si ripropone finché
     * l'anagrafe non manda una scelta nuova. Vale per il cambio che chi decide ha visto.
     */
    async keepInArchive(
      changeId: string,
      actor: Pick<Actor, 'userId' | 'studioId' | 'workstation'>,
      seen: SeenDoctorChange,
    ) {
      const names = await namesOf(actor.studioId);
      return withActor(db, actor.userId, async (tx) => {
        const [c] = await tx
          .select()
          .from(registryDoctorChange)
          .where(eq(registryDoctorChange.id, changeId))
          .for('update');
        if (!c) throw new HttpError(404, 'Cambio di medico non trovato');
        if (c.status !== 'da_decidere')
          throw new HttpError(409, 'Non è più da decidere: ricarica la pagina');
        if (c.toDoctorUserId !== seen.doctorUserId || c.chosenOn !== seen.chosenOn)
          throw new HttpError(
            409,
            `${cap(names.the)} ha cambiato la scelta del paziente: ricarica la pagina`,
          );
        await tx
          .update(registryDoctorChange)
          .set({ status: 'non_spostato', decidedBy: actor.userId, decidedAt: deps.now() })
          .where(eq(registryDoctorChange.id, c.id));
        await logAccess(tx, {
          studioId: actor.studioId,
          userId: actor.userId,
          patientId: c.patientId,
          action: 'cambio_medico_non_spostato',
          outcome: 'riuscito',
          workstation: actor.workstation,
          details: { da: c.fromArchiveId, a: c.toArchiveId, cambio: c.id },
        });
        return { patientId: c.patientId };
      });
    },

    /** Valori dell'anagrafe da non usare: non si ripropongono finché l'anagrafe non ne manda altri. */
    async dismiss(patientId: string, entries: readonly { campo: string; inAnagrafe: string }[]) {
      const [link] = await db
        .select()
        .from(registryLink)
        .where(eq(registryLink.patientId, patientId));
      if (!link) return;
      const dismissed = { ...link.demographicsDismissed };
      for (const e of entries) dismissed[e.campo] = e.inAnagrafe;
      await db
        .update(registryLink)
        .set({ demographicsDismissed: dismissed })
        .where(eq(registryLink.patientId, patientId));
    },

    /**
     * Pazienti degli archivi indicati con differenze da confermare (il decesso per primo), per la
     * pagina Oggi.
     */
    async pendingForArchives(studioId: string, archiveIds: readonly string[]) {
      if (archiveIds.length === 0) return [];
      const rows = await db
        .select({ p: patient, link: registryLink })
        .from(registryLink)
        .innerJoin(patient, eq(patient.id, registryLink.patientId))
        .where(
          and(
            eq(patient.studioId, studioId),
            inArray(patient.archiveId, [...archiveIds]),
            isNotNull(registryLink.demographics),
          ),
        );
      return rows
        .map(({ p, link }) => ({
          pazienteId: p.id,
          cognome: p.lastName,
          nome: p.firstName,
          differenze: registryDifferences(link.demographics, p, link.demographicsDismissed),
        }))
        .filter((r) => r.differenze.length > 0)
        .map(({ differenze, ...r }) => ({
          ...r,
          campi: differenze.filter((d) => d.campo !== 'decesso').map((d) => d.etichetta),
          decesso: differenze.find((d) => d.campo === 'decesso')?.inAnagrafe ?? null,
        }))
        .sort(
          (a, b) =>
            Number(b.decesso !== null) - Number(a.decesso !== null) ||
            a.cognome.localeCompare(b.cognome, 'it') ||
            a.nome.localeCompare(b.nome, 'it'),
        );
    },

    /** Stato del collegamento e ultime variazioni di un paziente, per il pannello amministrativo. */
    async patientState(patientId: string) {
      const [where] = await db
        .select({ studioId: patient.studioId })
        .from(patient)
        .where(eq(patient.id, patientId));
      const r = where ? await registryOf(where.studioId) : null;
      const [link] = await db
        .select()
        .from(registryLink)
        .where(eq(registryLink.patientId, patientId));
      const changes = await db
        .select()
        .from(registryChange)
        .where(eq(registryChange.patientId, patientId))
        .orderBy(desc(registryChange.at))
        .limit(20);
      return {
        disponibile: offReason(r) === null,
        // Perché non si usa: la regione senza anagrafe, o il simulatore in produzione.
        motivo: offReason(r),
        ambiente: r?.gateway.environment ?? null,
        idAnagrafe: link?.registryId ?? null,
        controllatoIl: link?.checkedAt.toISOString() ?? null,
        esito: link?.outcome ?? null,
        messaggio: link?.message ?? null,
        aggiornatoIl: link?.updatedAt?.toISOString() ?? null,
        differenze: await differences(patientId),
        variazioni: changes.map((c) => ({
          quando: c.at.toISOString(),
          tipo: c.kind,
          variazione: c.change,
          descrizione: c.description,
          avvio: c.trigger,
        })),
      };
    },

    /** Variazioni recenti dello studio, solo dei pazienti degli archivi indicati. */
    async recentChanges(studioId: string, archiveIds: readonly string[], days: number) {
      if (archiveIds.length === 0) return [];
      const since = new Date(deps.now().getTime() - days * 24 * 60 * 60 * 1000);
      return db
        .select({
          quando: registryChange.at,
          tipo: registryChange.kind,
          variazione: registryChange.change,
          descrizione: registryChange.description,
          pazienteId: patient.id,
          cognome: patient.lastName,
          nome: patient.firstName,
        })
        .from(registryChange)
        .innerJoin(patient, eq(patient.id, registryChange.patientId))
        .where(
          and(
            eq(registryChange.studioId, studioId),
            inArray(patient.archiveId, [...archiveIds]),
            gte(registryChange.at, since),
          ),
        )
        .orderBy(desc(registryChange.at))
        .limit(100);
    },

    /**
     * Il giro di ogni notte, o dal server, per le regioni indicate (per difetto tutte quelle che
     * hanno un'anagrafe): i pazienti in carico e i temporanei (D199), e i revocati già collegati
     * all'anagrafe (tornano in carico con una scelta nuova, D198), degli studi di quelle regioni. I
     * numeri restano in tutto e studio per studio: lo stato del servizio di uno studio mostra solo i
     * suoi. Con una regione sola il giro la scrive: lo stato dello studio mostra l'ultimo giro della
     * sua regione.
     */
    async syncAll(trigger: 'notte' | 'comando', region: string | null = null) {
      const startedAt = deps.now();
      const [run] = await db
        .insert(registrySyncRun)
        .values({ trigger, startedAt, region })
        .returning();
      const byStudio = new Map<string, { patients: number; changed: number; failed: number }>();
      const chosen = runtimes(region ? [region] : deps.regions);
      const usable = chosen.filter((r) => offReason(r) === null);
      let message: string | null = null;
      if (chosen.length === 0) message = NO_REGIONAL_REGISTRY;
      else if (usable.length === 0) message = offReason(chosen[0]!);
      const studios = new Set<string>();
      for (const r of usable) for (const id of await studiosUsing(r)) studios.add(id);
      if (studios.size) {
        const all = await db
          .select({ id: patient.id, studioId: patient.studioId })
          .from(patient)
          .leftJoin(registryLink, eq(registryLink.patientId, patient.id))
          .where(
            and(
              inArray(patient.studioId, [...studios]),
              or(
                eq(patient.status, 'active'),
                // I temporanei hanno scelte a tempo, anche dall'anagrafe (D199): si allineano anche loro.
                eq(patient.status, 'temporary'),
                and(eq(patient.status, 'revoked'), isNotNull(registryLink.registryId)),
              ),
            ),
          );
        for (const { id, studioId } of all) {
          const n = byStudio.get(studioId) ?? { patients: 0, changed: 0, failed: 0 };
          byStudio.set(studioId, n);
          n.patients += 1;
          try {
            const r = await syncPatient(id, 'notte');
            if (r.changes) n.changed += 1;
            if (r.outcome === 'non_raggiungibile' || r.outcome === 'rifiutato') n.failed += 1;
          } catch {
            n.failed += 1;
          }
        }
      }
      const totals = [...byStudio.values()].reduce(
        (t, n) => ({
          patients: t.patients + n.patients,
          changed: t.changed + n.changed,
          failed: t.failed + n.failed,
        }),
        { patients: 0, changed: 0, failed: 0 },
      );
      if (byStudio.size)
        await db
          .insert(registrySyncRunStudio)
          .values([...byStudio].map(([studioId, n]) => ({ runId: run!.id, studioId, ...n })));
      const [done] = await db
        .update(registrySyncRun)
        .set({ finishedAt: deps.now(), ...totals, message })
        .where(eq(registrySyncRun.id, run!.id))
        .returning();
      return done!;
    },

    /**
     * L'ultimo giro visto da uno studio: date e messaggio del giro, numeri solo dei suoi pazienti.
     * Il giro della sua regione, o uno di tutte le regioni.
     */
    async lastRunForStudio(studioId: string) {
      const region = await studioRegion(db, studioId);
      const [run] = await db
        .select()
        .from(registrySyncRun)
        .where(
          region
            ? or(isNull(registrySyncRun.region), eq(registrySyncRun.region, region))
            : isNull(registrySyncRun.region),
        )
        .orderBy(desc(registrySyncRun.startedAt))
        .limit(1);
      if (!run) return null;
      const [mine] = await db
        .select()
        .from(registrySyncRunStudio)
        .where(
          and(
            eq(registrySyncRunStudio.runId, run.id),
            eq(registrySyncRunStudio.studioId, studioId),
          ),
        );
      return {
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        message: run.message,
        patients: mine?.patients ?? 0,
        changed: mine?.changed ?? 0,
        failed: mine?.failed ?? 0,
      };
    },

    /**
     * L'ultimo giro che vale per una regione, per l'orologio del controllo di ogni notte: della
     * regione o di tutte le regioni, come quelli di prima del D302, senza regione. Così il primo
     * avvio dopo l'aggiornamento non rifà il giro della notte. Senza regione, l'ultimo di tutti.
     */
    async lastRun(region: string | null = null) {
      const [row] = await db
        .select()
        .from(registrySyncRun)
        .where(
          region
            ? or(isNull(registrySyncRun.region), eq(registrySyncRun.region, region))
            : undefined,
        )
        .orderBy(desc(registrySyncRun.startedAt))
        .limit(1);
      return row ?? null;
    },

    /**
     * Ascolta le variazioni delle anagrafi: per ogni assistito notificato si controllano i pazienti
     * collegati degli studi che usano quell'anagrafe. Una scelta notificata, o un assistito già fra
     * i nuovi, passa anche dalla ricerca dei nuovi assistiti (D199). Restituisce la funzione che
     * smette di ascoltare.
     */
    listen(onError: (err: unknown) => void = () => undefined): () => void {
      const stops = runtimes().map((r) =>
        r.gateway.onNotification((n) => {
          void (async () => {
            const studios = await studiosUsing(r);
            const rows = (
              await db
                .select({ patientId: registryLink.patientId, studioId: patient.studioId })
                .from(registryLink)
                .innerJoin(patient, eq(patient.id, registryLink.patientId))
                .where(eq(registryLink.registryId, n.registryId))
            ).filter((x) => studios.has(x.studioId));
            for (const x of rows) await syncPatient(x.patientId, 'notifica');
            const known =
              n.event === 'scelta' ||
              (
                await db
                  .select({ studioId: registryNewPatient.studioId })
                  .from(registryNewPatient)
                  .where(eq(registryNewPatient.registryId, n.registryId))
              ).some((x) => studios.has(x.studioId));
            if (known) await discover(r, n.registryId, new Set(rows.map((x) => x.patientId)));
          })().catch(onError);
        }),
      );
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}

export type RegistryService = ReturnType<typeof createRegistryService>;
