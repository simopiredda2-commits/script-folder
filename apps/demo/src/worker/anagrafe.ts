/**
 * L'anagrafe regionale degli assistiti nella dimostrazione (D223, D302): il simulatore del pacchetto
 * della regione dello studio dimostrativo (regola 7), con i pazienti dimostrativi iscritti e
 * collegati, e alcune variazioni come le manderebbe l'anagrafe, da vedere in «Oggi»:
 *
 * - un'esenzione nuova per un paziente diabetico;
 * - un'anagrafica diversa (l'ASL), da confermare;
 * - un decesso segnalato, da confermare;
 * - una scelta cessata, che fa revocato il paziente;
 * - la scelta della collega dello studio (colleghi.ts) per due pazienti: il cambio di medico dentro
 *   lo studio (D200), uno da spostare e uno da lasciare con «Non spostare» (D229);
 * - un nuovo assistito che ha scelto il medico.
 *
 * Le variazioni dei pazienti si applicano prima che il servizio ascolti l'anagrafe, con due giri in fila
 * (il primo collega, il secondo porta le variazioni): PGlite ha una sola sessione, e più notifiche
 * insieme si sovrapporrebbero (`database.ts`). Il nuovo assistito arriva dopo, con una notifica
 * sola. Persone, date e codici fiscali sono inventati (regola 1). Nell'anagrafe ci sono solo i
 * pazienti dello studio dimostrativo, non quelli dell'altro studio dell'AFT.
 */
import { generatePatients } from '@mmg/fixtures';
import { SimulatedRegionalRegistry, type RegistryNames } from '@mmg/integrations';
import { REGIONAL_PACKAGES, regionalPackageKey } from '@mmg/regions';
import { and, count, eq, inArray, like } from 'drizzle-orm';
import type { Database } from '../../../api/src/db/client';
import { DEMO_REGION } from '../../../api/src/db/demo-seed';
import {
  appUser,
  registryNewPatient,
  clinicalEntry,
  doctorProfile,
  patient,
  prescription,
  problemDetail,
  sickLeaveCertificate,
} from '../../../api/src/db/schema';
import { studioDate } from '../../../api/src/prescriptions/rules-check';
import { createRegistryService } from '../../../api/src/regional-registry/service';
import { registryChoice, registryRegions } from '../../../api/src/regions/integrations';
import type { RegistryHints } from '../protocol';
import type { Colleagues } from './colleghi';

/** ASL diversa da quella dei pazienti dimostrativi: mostra l'anagrafica da confermare. */
export const REGISTRY_DEMO_ASL = 'ASL dimostrativa est';

/** Seme del nuovo assistito: sempre la stessa persona inventata. */
const NEW_PATIENT_SEED = 'nuovo-assistito-della-dimostrazione';

export interface RegistryDemo {
  gateway: SimulatedRegionalRegistry;
  /** Le parole dell'anagrafe della regione, per il riquadro della dimostrazione. */
  names: RegistryNames;
  /** L'anagrafe per il servizio: il simulatore e le parole del pacchetto (D302). */
  registry: { gateway: SimulatedRegionalRegistry; names: RegistryNames };
  /** Prima di buildApp: iscrive e collega i pazienti, poi applica le loro variazioni. */
  beforeStart(
    db: Database,
    colleagues: Pick<Colleagues, 'colleagueFiscalCode' | 'colleagueName'>,
  ): Promise<Omit<RegistryHints, 'newPatient' | 'name'>>;
  /** Dopo app.ready, con l'ascolto attivo: il nuovo assistito, con la sua notifica. */
  afterStart(db: Database, idle: () => Promise<void>): Promise<Pick<RegistryHints, 'newPatient'>>;
}

const day = (offset: number) => studioDate(new Date(Date.now() + offset * 86_400_000));

async function doctorFiscalCode(db: Database) {
  const [owner] = await db
    .select({ fiscalCode: doctorProfile.fiscalCode })
    .from(doctorProfile)
    .innerJoin(appUser, eq(appUser.id, doctorProfile.userId))
    .where(eq(appUser.username, 'medico'));
  return owner!.fiscalCode!;
}

/** Pazienti con ricette o certificati ancora aperti: lo spostamento li fermerebbe (D200). */
export async function withOpenItems(db: Database): Promise<Set<string>> {
  const rx = await db
    .select({ id: prescription.patientId })
    .from(prescription)
    .where(inArray(prescription.status, ['draft', 'to_sign', 'sending', 'error']));
  const certs = await db
    .select({ id: sickLeaveCertificate.patientId })
    .from(sickLeaveCertificate)
    .where(inArray(sickLeaveCertificate.status, ['draft', 'sending', 'error']));
  return new Set([...rx, ...certs].map((r) => r.id));
}

export function createRegistryDemo(): RegistryDemo {
  const r = REGIONAL_PACKAGES.find((p) => p.key === regionalPackageKey(DEMO_REGION))?.integrations
    ?.registry;
  if (!r) throw new Error('La regione dello studio dimostrativo non ha l’anagrafe regionale');
  const gateway = r.gateway({});
  if (!(gateway instanceof SimulatedRegionalRegistry))
    throw new Error('La regione dello studio dimostrativo non ha l’anagrafe simulata');
  const names = r.names;
  return {
    registry: { gateway, names },
    gateway,
    names,

    async beforeStart(db, colleagues) {
      const [owner] = await db
        .select({ studioId: appUser.studioId })
        .from(appUser)
        .where(eq(appUser.username, 'medico'));
      const rows = await db
        .select({
          id: patient.id,
          fiscalCode: patient.fiscalCode,
          lastName: patient.lastName,
          firstName: patient.firstName,
          birthDate: patient.birthDate,
          status: patient.status,
        })
        .from(patient)
        .where(
          and(
            inArray(patient.status, ['active', 'temporary']),
            eq(patient.studioId, owner!.studioId),
          ),
        )
        .orderBy(patient.birthDate, patient.lastName);
      // Nell'anagrafe come nel programma: nessuna esenzione o scelta dell'anagrafe, così il primo
      // giro collega tutti senza variazioni.
      const registryIds = new Map<string, string>();
      for (const p of rows)
        registryIds.set(
          p.id,
          gateway.register({
            fiscalCode: p.fiscalCode,
            lastName: p.lastName,
            firstName: p.firstName,
            birthDate: p.birthDate,
            exemptions: [],
            choices: [],
          }),
        );
      const setup = createRegistryService({
        db,
        registries: registryChoice({ gateway, names }),
        regions: registryRegions(),
        environment: 'prova',
        now: () => new Date(),
      });
      await setup.syncAll('comando');

      const name = (id: string | undefined) => {
        const p = rows.find((r) => r.id === id);
        return p ? `${p.firstName} ${p.lastName}` : null;
      };
      const used = new Set<string>();
      const pick = (candidates: string[]) => {
        const id = candidates.find((c) => !used.has(c) && registryIds.has(c));
        if (id) used.add(id);
        return id;
      };

      // Un diabetico (ICD-9-CM 250.x) riceve dall'anagrafe l'esenzione 013 (diabete mellito).
      const diabetics = new Set(
        (
          await db
            .select({ id: clinicalEntry.patientId })
            .from(problemDetail)
            .innerJoin(clinicalEntry, eq(clinicalEntry.id, problemDetail.entryId))
            .where(like(problemDetail.icdCode, '250%'))
        ).map((d) => d.id),
      );
      // Il primo diabetico in ordine di età, come gli altri: sempre lo stesso a ogni avvio.
      const withExemption = pick(rows.map((r) => r.id).filter((id) => diabetics.has(id)));
      if (withExemption)
        gateway.setExemption(registryIds.get(withExemption)!, {
          code: '013',
          prescriptionCode: null,
          validFrom: day(-20),
          validTo: null,
        });

      // Gli altri dal più anziano: il decesso al più anziano, poi revoca e anagrafica.
      const byAge = rows.map((r) => r.id);
      const deceased = pick(byAge);
      if (deceased) gateway.setDemographics(registryIds.get(deceased)!, { deceasedOn: day(-1) });
      // La revoca automatica vale per i pazienti in carico (D198): un temporaneo con la scelta
      // cessata resta temporaneo, e il riquadro annuncerebbe una revoca che non c'è (audit 28).
      const revoked = pick(rows.filter((r) => r.status === 'active').map((r) => r.id));
      if (revoked)
        gateway.setChoice(registryIds.get(revoked)!, {
          doctorFiscalCode: await doctorFiscalCode(db),
          chosenOn: '2019-03-01',
          expiresOn: null,
          endedOn: day(-2),
          endReason: 'Scelta di un altro medico',
        });
      const demographics = pick(byAge);
      if (demographics)
        gateway.setDemographics(registryIds.get(demographics)!, { asl: REGISTRY_DEMO_ASL });

      // I due più giovani senza ricette né certificati aperti scelgono la collega dello studio: uno
      // da spostare e uno da lasciare nell'archivio (D229).
      const open = await withOpenItems(db);
      const young = [...byAge].reverse().filter((id) => !open.has(id));
      const changing = [pick(young), pick(young)].filter((id) => id !== undefined);
      for (const id of changing)
        gateway.setChoice(registryIds.get(id)!, {
          doctorFiscalCode: colleagues.colleagueFiscalCode,
          chosenOn: day(-3),
          expiresOn: null,
          endedOn: null,
          endReason: null,
        });

      // Il secondo giro porta le variazioni, una alla volta.
      await setup.syncAll('comando');
      return {
        exemption: name(withExemption),
        demographics: name(demographics),
        deceased: name(deceased),
        revoked: name(revoked),
        doctorChanges: changing.map((id) => name(id)!),
        colleague: colleagues.colleagueName,
      };
    },

    async afterStart(db, idle) {
      // Un nuovo assistito (inventato) sceglie il medico: arriva fra i nuovi assistiti in «Oggi».
      const [nuovo] = generatePatients({ seed: NEW_PATIENT_SEED, count: 1, minAge: 30 });
      const newId = gateway.register({
        fiscalCode: nuovo!.fiscalCode,
        lastName: nuovo!.lastName,
        firstName: nuovo!.firstName,
        birthDate: nuovo!.birthDate,
        exemptions: [],
        choices: [],
      });
      gateway.setChoice(newId, {
        doctorFiscalCode: await doctorFiscalCode(db),
        chosenOn: day(0),
        expiresOn: null,
        endedOn: null,
        endReason: null,
      });
      // La notifica si applica da sola, un momento dopo: «Oggi» si apre quando è dentro.
      for (let i = 0; i < 400; i++) {
        await idle();
        const [news] = await db.select({ n: count() }).from(registryNewPatient);
        if (news!.n >= 1) break;
        await new Promise((r) => setTimeout(r, 10));
      }
      await idle();
      return { newPatient: `${nuovo!.firstName} ${nuovo!.lastName}` };
    },
  };
}
