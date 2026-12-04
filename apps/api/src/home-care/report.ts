import type { HomeCareCatalog } from '@mmg/reference';
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import type { Database } from '../db/client';
import { clinicalEntry, homeVisitDetail, patient } from '../db/schema';
import { monthBounds } from '../ppip/service';

/**
 * Riepilogo del mese degli accessi a domicilio (D353): gli accessi delle note del diario con il
 * contatto «A domicilio» di un archivio, raggruppati per assistenza, con le voci e i compensi
 * fotografati quando l'accesso è stato scritto. Le note annullate non contano. Nel riepilogo non
 * c'è il testo clinico della nota: per rendicontare bastano chi, quando e che cosa (minimizzazione).
 */
export interface HomeVisitRow {
  voce: string;
  patientId: string;
  data: string;
  inizio: string;
  fine: string;
  cognome: string;
  nome: string;
  codiceFiscale: string | null;
  assistenza: string | null;
  nomeAssistenza: string | null;
  voci: string;
  importo: number | null;
  catalogo: string;
}

const cents = (amount: string) => Math.round(Number(amount) * 100);

/** Gli accessi del mese di un archivio, per data, ora e paziente. */
export async function monthVisits(
  db: Pick<Database, 'select'>,
  archiveId: string,
  month: string,
): Promise<HomeVisitRow[]> {
  const { from, to } = monthBounds(month);
  const rows = await db
    .select({ d: homeVisitDetail, e: clinicalEntry, pt: patient })
    .from(homeVisitDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, homeVisitDetail.entryId))
    .innerJoin(patient, eq(patient.id, clinicalEntry.patientId))
    .where(
      and(
        eq(homeVisitDetail.archiveId, archiveId),
        eq(clinicalEntry.status, 'active'),
        gte(clinicalEntry.occurredOn, from),
        lte(clinicalEntry.occurredOn, to),
      ),
    )
    .orderBy(
      asc(clinicalEntry.occurredOn),
      asc(homeVisitDetail.startTime),
      asc(patient.lastName),
      asc(patient.firstName),
    );
  return rows.map(({ d, e, pt }) => {
    // Un compenso non ancora scritto nel catalogo lascia l'importo da completare.
    const known = d.items.every((i) => i.compenso !== null);
    return {
      voce: e.id,
      patientId: pt.id,
      data: e.occurredOn,
      inizio: d.startTime,
      fine: d.endTime,
      cognome: pt.lastName,
      nome: pt.firstName,
      codiceFiscale: pt.fiscalCode,
      assistenza: d.careType,
      nomeAssistenza: d.careName,
      voci: d.items.map((i) => i.codice).join(' '),
      importo: known ? d.items.reduce((s, i) => s + cents(i.compenso!), 0) / 100 : null,
      catalogo: d.catalogVersion,
    };
  });
}

/** Il giorno del mese dopo entro cui si manda il riepilogo, se l'accordo lo dice. */
export function summaryDeadline(month: string, day: number | null): string | null {
  if (day === null) return null;
  const [y, m] = month.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return `${next}-${String(day).padStart(2, '0')}`;
}

export interface CareGroup {
  /** Il codice dell'assistenza; null per gli accessi fuori dai programmi. */
  codice: string | null;
  nome: string;
  accessi: number;
  importo: number | null;
  /** Entro quando e che cosa si manda, dal catalogo; null se il catalogo non lo dice. */
  riepilogo: { entroIl: string | null; contenuto: string; fonte: string } | null;
  pazienti: {
    paziente: string;
    cognome: string;
    nome: string;
    codiceFiscale: string | null;
    accessi: number;
  }[];
}

/** Gli accessi del mese per assistenza, con i pazienti e il numero di accessi di ciascuno. */
export function byCare(
  rows: readonly HomeVisitRow[],
  catalog: HomeCareCatalog,
  month: string,
): CareGroup[] {
  const groups = new Map<string, CareGroup & { cents: number | null }>();
  for (const r of rows) {
    const key = r.assistenza ?? '';
    let g = groups.get(key);
    if (!g) {
      const summary = r.assistenza
        ? catalog.riepiloghi.find((s) => s.assistenza === r.assistenza)
        : undefined;
      g = {
        codice: r.assistenza,
        nome: r.nomeAssistenza ?? 'Accessi fuori dai programmi di assistenza',
        accessi: 0,
        importo: null,
        cents: 0,
        riepilogo: summary
          ? {
              entroIl: summaryDeadline(month, summary.entro_il_giorno),
              contenuto: summary.contenuto,
              fonte: summary.fonte,
            }
          : null,
        pazienti: [],
      };
      groups.set(key, g);
    }
    g.accessi += 1;
    g.cents = g.cents === null || r.importo === null ? null : g.cents + Math.round(r.importo * 100);
    const p = g.pazienti.find((x) => x.paziente === r.patientId);
    if (p) p.accessi += 1;
    else
      g.pazienti.push({
        paziente: r.patientId,
        cognome: r.cognome,
        nome: r.nome,
        codiceFiscale: r.codiceFiscale,
        accessi: 1,
      });
  }
  // Prima le assistenze del catalogo, nel suo ordine; in fondo gli accessi fuori dai programmi.
  const order = (c: string | null) => {
    const i = catalog.assistenze.findIndex((a) => a.codice === c);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return [...groups.values()]
    .sort((a, b) => order(a.codice) - order(b.codice))
    .map(({ cents: c, ...g }) => ({
      ...g,
      importo: c === null ? null : c / 100,
      pazienti: g.pazienti.sort(
        (a, b) => a.cognome.localeCompare(b.cognome, 'it') || a.nome.localeCompare(b.nome, 'it'),
      ),
    }));
}
