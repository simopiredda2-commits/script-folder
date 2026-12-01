import {
  MEASURE_KEYS,
  MEASURES,
  checkMeasureLimits,
  measureByKey,
  measureUnits,
  type MeasureLimits,
} from '@mmg/domain';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../db/client';
import { studioMeasureSetting } from '../db/schema';
import type { Tx } from '../db/tx';

/**
 * Parametri dello studio (D312): per ogni parametro l'unità proposta nel modulo e i limiti contro
 * l'errore di battitura, nell'unità principale. Senza riga nella tabella valgono l'unità principale e
 * nessun limite: i limiti restano da completare, come le soglie degli avvisi (tappa 14). Non sono
 * valori normali e non giudicano il valore (regola 3).
 */
export interface MeasureSettingView {
  chiave: string;
  nome: string;
  /** L'unità principale: quella dei limiti. */
  unitaPrincipale: string;
  /** L'unità proposta nel modulo. */
  unita: string;
  /** Le unità ammesse, la principale per prima. */
  unitaPossibili: string[];
  minimo: number | null;
  massimo: number | null;
  /** Il limite fisico del parametro, che non si cambia (la saturazione arriva a 100). */
  massimoFisico: number | null;
}

type Reader = Database | Tx;

const toNumber = (v: string | null) => (v === null ? null : Number(v));

async function rowsOf(db: Reader, studioId: string) {
  const rows = await db
    .select()
    .from(studioMeasureSetting)
    .where(eq(studioMeasureSetting.studioId, studioId));
  return new Map(rows.map((r) => [r.measure, r]));
}

/** Le impostazioni di tutti i parametri dello studio, nell'ordine dei parametri. */
export async function measureSettings(db: Reader, studioId: string): Promise<MeasureSettingView[]> {
  const rows = await rowsOf(db, studioId);
  return MEASURES.map((m) => {
    const r = rows.get(m.key);
    const units = measureUnits(m).map((u) => u.unit);
    return {
      chiave: m.key,
      nome: m.label,
      unitaPrincipale: m.unit,
      // Un'unità che il parametro non ammette più (dati vecchi) non si propone.
      unita: r && units.includes(r.unit) ? r.unit : m.unit,
      unitaPossibili: units,
      minimo: toNumber(r?.minValue ?? null),
      massimo: toNumber(r?.maxValue ?? null),
      massimoFisico: 'max' in m ? m.max : null,
    };
  });
}

/** I limiti dello studio per parametro, per i controlli delle voci e dell'importazione. */
export async function measureLimitsOf(
  db: Reader,
  studioId: string,
): Promise<Partial<Record<string, MeasureLimits>>> {
  const rows = await rowsOf(db, studioId);
  const out: Partial<Record<string, MeasureLimits>> = {};
  for (const [key, r] of rows) out[key] = { min: toNumber(r.minValue), max: toNumber(r.maxValue) };
  return out;
}

const limit = z.number().finite().nullable();

/** Il corpo del salvataggio: tutti i parametri insieme, come li mostra la pagina. */
export const measureSettingsBody = z
  .object({
    parametri: z
      .array(
        z
          .object({
            chiave: z.enum(MEASURE_KEYS),
            unita: z.string().trim().min(1).max(20),
            minimo: limit,
            massimo: limit,
          })
          .strict(),
      )
      .min(1)
      .max(MEASURE_KEYS.length)
      .refine((p) => new Set(p.map((x) => x.chiave)).size === p.length, {
        message: 'Ogni parametro una volta sola',
      }),
  })
  .strict();
export type MeasureSettingsBody = z.infer<typeof measureSettingsBody>;

/** I messaggi sui valori scritti: unità fra quelle del parametro, limiti ammessi. */
export function measureSettingsIssues(body: MeasureSettingsBody): string[] {
  const out: string[] = [];
  for (const p of body.parametri) {
    const def = measureByKey(p.chiave)!;
    const units = measureUnits(def).map((u) => u.unit);
    if (!units.includes(p.unita))
      out.push(
        `${def.label}: l’unità ${p.unita} non è fra quelle del parametro (${units.join(', ')})`,
      );
    out.push(...checkMeasureLimits(def, { min: p.minimo, max: p.massimo }));
  }
  return out;
}

/**
 * Scrive le impostazioni dei parametri dati. Una riga con l'unità principale e senza limiti non
 * serve: si toglie, così la tabella tiene solo ciò che lo studio ha cambiato. Restituisce i
 * parametri cambiati, con prima e dopo, per il registro di amministrazione.
 */
export async function saveMeasureSettings(
  tx: Tx,
  studioId: string,
  body: MeasureSettingsBody,
): Promise<{ parametro: string; prima: string; dopo: string }[]> {
  const before = await measureSettings(tx, studioId);
  const changes: { parametro: string; prima: string; dopo: string }[] = [];
  const describe = (unit: string, min: number | null, max: number | null) =>
    `${unit}, minimo ${min ?? '—'}, massimo ${max ?? '—'}`;
  for (const p of body.parametri) {
    const def = measureByKey(p.chiave)!;
    const old = before.find((b) => b.chiave === p.chiave)!;
    const prima = describe(old.unita, old.minimo, old.massimo);
    const dopo = describe(p.unita, p.minimo, p.massimo);
    if (prima === dopo) continue;
    changes.push({ parametro: def.label, prima, dopo });
    if (p.unita === def.unit && p.minimo === null && p.massimo === null) {
      await tx
        .delete(studioMeasureSetting)
        .where(
          and(
            eq(studioMeasureSetting.studioId, studioId),
            eq(studioMeasureSetting.measure, p.chiave),
          ),
        );
      continue;
    }
    const values = {
      unit: p.unita,
      minValue: p.minimo === null ? null : String(p.minimo),
      maxValue: p.massimo === null ? null : String(p.massimo),
      updatedAt: new Date(),
    };
    await tx
      .insert(studioMeasureSetting)
      .values({ studioId, measure: p.chiave, ...values })
      .onConflictDoUpdate({
        target: [studioMeasureSetting.studioId, studioMeasureSetting.measure],
        set: values,
      });
  }
  return changes;
}
