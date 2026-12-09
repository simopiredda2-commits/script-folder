import {
  ANTICOAGULANT_DOSE_UNIT_LABELS,
  INR_SOURCE_LABELS,
  isInrResult,
  italianDate,
  type AnticoagulantDoseUnit,
  type InrSource,
} from '@mmg/domain';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { anticoagulationDetail, clinicalEntry, therapy, type patient } from '../db/schema';
import { HttpError } from '../http/errors';
import { patientLine, placeDate, type PrintSetup } from '../patients/notices';
import { renderTemplatePdf } from '../templates/pdf';
import { listEntries, type EntryView } from './entries';

/*
 * Diario della terapia anticoagulante orale (D385, D422). Il programma non propone la dose: mostra
 * e stampa quello che il medico ha scritto, senza somme, intervalli dentro o fuori, colori o avvisi.
 */

type PatientRow = typeof patient.$inferSelect;

/** Un controllo della TAO come lo legge il servizio delle voci. */
interface Control {
  data: string;
  note: string | null;
  farmaco: string;
  inr: string;
  fonteInr: InrSource | undefined;
  intervalloDa: string | null;
  intervalloA: string | null;
  unitaDose: AnticoagulantDoseUnit | undefined;
  dosi: { giorno: string; dose: string }[];
  prossimoControllo: string;
}

const controlOf = (e: EntryView): Control | null => {
  const d = e.dettaglio as Partial<Omit<Control, 'data' | 'note'>> | null;
  if (e.tipo !== 'tao' || !d?.prossimoControllo) return null;
  return { ...(d as Omit<Control, 'data' | 'note'>), data: e.data, note: e.note };
};

/** Il numero con la virgola, come lo legge il paziente. */
const comma = (n: string) => n.replace('.', ',');

/**
 * L'ultimo controllo non annullato (D422), per la fascia della cartella. Se è riservato e chi legge
 * non vede le voci riservate, niente: un controllo più vecchio darebbe un prossimo controllo
 * sbagliato.
 */
export async function latestAnticoagulation(
  db: Database,
  patientId: string,
  reservedAllowed: boolean,
) {
  const [r] = await db
    .select({
      data: clinicalEntry.occurredOn,
      riservata: clinicalEntry.reserved,
      farmaco: anticoagulationDetail.drugName,
      inr: anticoagulationDetail.inr,
      prossimoControllo: anticoagulationDetail.nextControlOn,
    })
    .from(anticoagulationDetail)
    .innerJoin(clinicalEntry, eq(clinicalEntry.id, anticoagulationDetail.entryId))
    .where(and(eq(clinicalEntry.patientId, patientId), eq(clinicalEntry.status, 'active')))
    .orderBy(desc(clinicalEntry.occurredOn), desc(clinicalEntry.createdAt))
    .limit(1);
  if (!r || (r.riservata && !reservedAllowed)) return null;
  return { data: r.data, farmaco: r.farmaco, inr: r.inr, prossimoControllo: r.prossimoControllo };
}

/**
 * Da dove prendere i dati di un controllo nuovo: gli esami dell'INR del paziente, riconosciuti
 * dal codice LOINC o dal nome (D422), e le sue terapie, quelle in corso per prime. Le voci e le
 * terapie riservate solo per chi le legge.
 */
export async function anticoagulationSources(
  db: Database,
  patientId: string,
  reservedAllowed: boolean,
) {
  const labs = await listEntries(db, patientId, {
    tipo: 'esame_laboratorio',
    reservedAllowed,
    includeAnnulled: false,
  });
  const esami = labs.flatMap((e) => {
    const d = e.dettaglio as {
      esame?: string;
      valore?: string;
      unita?: string | null;
      codiceLoinc?: string | null;
    } | null;
    if (!d?.esame || !isInrResult({ analyte: d.esame, loincCode: d.codiceLoinc })) return [];
    return [
      { id: e.id, data: e.data, esame: d.esame, valore: d.valore ?? '', unita: d.unita ?? null },
    ];
  });
  const therapies = await db
    .select({
      id: therapy.id,
      farmaco: therapy.drugName,
      atc: therapy.atc,
      stato: therapy.status,
      dal: therapy.startOn,
    })
    .from(therapy)
    .where(
      and(
        eq(therapy.patientId, patientId),
        reservedAllowed ? undefined : eq(therapy.reserved, false),
      ),
    )
    .orderBy(asc(therapy.drugName), desc(therapy.startOn));
  const terapie = [
    ...therapies.filter((t) => t.stato === 'active'),
    ...therapies.filter((t) => t.stato !== 'active'),
  ].map((t) => ({ ...t, inCorso: t.stato === 'active' }));
  return { esami, terapie };
}

const WEEKDAYS = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'] as const;
const weekday = (iso: string) => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];

/** Quanti controlli precedenti stampare sulla scheda, perché resti su una pagina. */
const PREVIOUS_CONTROLS = 5;

/**
 * La scheda della terapia per il paziente (D422), con l'impaginazione del medico: il farmaco,
 * l'INR del controllo e da dove viene, l'intervallo scritto dal medico, le dosi giorno per giorno,
 * il prossimo controllo, le indicazioni e gli ultimi controlli. Solo quello che il medico ha scritto.
 */
export async function anticoagulationSheetPdf(
  db: Database,
  args: { patient: PatientRow; entryId: string; reservedAllowed: boolean } & PrintSetup,
): Promise<Uint8Array> {
  const entries = await listEntries(db, args.patient.id, {
    tipo: 'tao',
    reservedAllowed: args.reservedAllowed,
    includeAnnulled: false,
  });
  const index = entries.findIndex((e) => e.id === args.entryId);
  const c = index >= 0 ? controlOf(entries[index]!) : null;
  if (!c) throw new HttpError(404, 'Controllo della TAO non trovato');
  const unit = c.unitaDose ? ANTICOAGULANT_DOSE_UNIT_LABELS[c.unitaDose] : '';
  const source = c.fonteInr ? INR_SOURCE_LABELS[c.fonteInr].toLowerCase() : '';
  const previous = entries
    .slice(index + 1)
    .flatMap((e) => {
      const p = controlOf(e);
      return p ? [`${italianDate(p.data)}: INR ${comma(p.inr)}`] : [];
    })
    .slice(0, PREVIOUS_CONTROLS);
  const paragraphs = [
    patientLine(args.patient),
    `Farmaco: ${c.farmaco}`,
    `Controllo del ${italianDate(c.data)}: INR ${comma(c.inr)}${source ? ` (${source})` : ''}`,
    ...(c.intervalloDa && c.intervalloA
      ? [`Intervallo terapeutico: da ${comma(c.intervalloDa)} a ${comma(c.intervalloA)}`]
      : []),
    [
      `Dosi${unit ? ` in ${unit}` : ''}, giorno per giorno:`,
      ...c.dosi.map((d) => `${weekday(d.giorno)} ${italianDate(d.giorno)}: ${d.dose}`),
    ].join('\n'),
    `Prossimo controllo: ${weekday(c.prossimoControllo)} ${italianDate(c.prossimoControllo)}`,
    ...(c.note ? [`Indicazioni: ${c.note}`] : []),
    ...(previous.length ? [['Controlli precedenti:', ...previous].join('\n')] : []),
  ];
  return renderTemplatePdf({
    title: 'Terapia anticoagulante orale',
    paragraphs,
    signature: 'Timbro e firma del medico',
    layout: args.layout,
    createdAt: args.at,
    paper: args.paper,
    parts: {
      reference: null,
      notes: [],
      placeDate: placeDate(args.layout, c.data),
      otherSignatures: [],
    },
  });
}
