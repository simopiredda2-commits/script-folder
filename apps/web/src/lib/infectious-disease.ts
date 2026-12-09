import {
  instantOfRomeInput,
  romeInput,
  type InfectiousDiseaseInput,
  type InfectiousDiseaseStatus,
  type InfectiousSendingMeans,
} from '@mmg/domain/infectious-disease';
import type { WorkInjuryIssue } from './work-injury';

/**
 * Segnalazione di malattia infettiva all'ASL (D426): i tipi della risposta del servizio e le
 * conversioni fra la segnalazione e il modulo della pagina.
 */

/** La segnalazione senza l'istante del rilevamento e senza il medico, come la dà il servizio. */
export type InfectiousDiseaseContent = Omit<InfectiousDiseaseInput, 'detectedAt' | 'doctor'>;

export type InfectiousDeadlineState = 'in_time' | 'late' | 'unknown';

export interface InfectiousDisease {
  id: string;
  pazienteId: string;
  medicoId: string;
  stato: InfectiousDiseaseStatus;
  etichettaStato: string;
  rilevatoIl: string;
  /** 12 o 48 ore dal rilevamento (art. 5, c. 1); null le ore finché l'allerta non si sa. */
  termine: { ore: number | null; entro: string | null; stato: InfectiousDeadlineState | null };
  segnalazione: InfectiousDiseaseContent;
  medico: InfectiousDiseaseInput['doctor'];
  destinatarioProposto: string;
  invio: {
    il: string;
    mezzo: InfectiousSendingMeans;
    etichettaMezzo: string;
    destinatario: string | null;
    nota: string | null;
  } | null;
  scarto: { il: string; motivo: string | null } | null;
  modificabile: boolean;
  scartabile: boolean;
  inviabile: boolean;
}

/** Una riga dell'elenco dell'allegato A, come la dà la ricerca del servizio. */
export interface ListedInfectiousDisease {
  codice: string;
  malattia: string;
  testoStampato: string;
  codicePremal: string;
  malattiaPremal: string;
  allerta: boolean;
  notaTrascrizione: string | null;
  notaDecreto: string | null;
}

export interface InfectiousListSearch {
  malattie: ListedInfectiousDisease[];
  totale: number;
  disponibile: boolean;
  atto: string | null;
  controllatoDa: string | null;
}

/** Il modulo della pagina: la segnalazione, con il rilevamento come campo data e ora di Roma. */
export interface InfectiousDiseaseForm {
  rilevatoIl: string;
  segnalazione: InfectiousDiseaseContent;
}

export function formOf(r: InfectiousDisease): InfectiousDiseaseForm {
  return { rilevatoIl: romeInput(r.rilevatoIl), segnalazione: r.segnalazione };
}

/** La malattia scelta da una riga dell'elenco: nome, codici e allerta del decreto. */
export function diseaseFromList(
  r: ListedInfectiousDisease,
): NonNullable<InfectiousDiseaseContent['disease']> {
  return {
    listed: true,
    premalCode: r.codicePremal,
    icd9: r.codice,
    name: r.malattia,
    alert: r.allerta,
  };
}

/** Un testo vuoto come null. */
const orNull = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

/** Tutti i testi di un oggetto puliti: senza spazi ai lati, vuoti come null. */
function cleaned<T extends object>(o: T): T {
  return Object.fromEntries(
    Object.entries(o as Record<string, unknown>).map(([k, v]) => [
      k,
      typeof v === 'string' ? orNull(v) : v,
    ]),
  ) as T;
}

/**
 * Il corpo per il servizio. Un rilevamento che non è una data e un'ora vere resta fuori: la pagina
 * lo dice prima (`detectedAtProblem`). Ciò che non vale per la scelta fatta non si manda: i dati
 * del ricovero senza il ricovero, il motivo con l'informativa data, data e destinatario senza.
 */
export function bodyOf(f: InfectiousDiseaseForm) {
  const c = f.segnalazione;
  const d = c.disease;
  const disease =
    !d || (!d.listed && !orNull(d.name) && d.alert === null)
      ? null
      : d.listed
        ? {
            listed: true,
            premalCode: orNull(d.premalCode),
            icd9: orNull(d.icd9),
            name: d.name.trim(),
            alert: d.alert,
          }
        : { listed: false, premalCode: null, icd9: null, name: d.name.trim(), alert: d.alert };
  const h = c.hospital;
  const admitted = h.admitted === true;
  const n = cleaned(c.notice);
  const rilevatoIl = instantOfRomeInput(f.rilevatoIl);
  return {
    ...(rilevatoIl ? { rilevatoIl } : {}),
    segnalazione: {
      disease,
      caseClass: c.caseClass,
      outbreak: c.outbreak,
      patient: cleaned(c.patient),
      symptomsOnset: orNull(c.symptomsOnset),
      symptomsPlace: orNull(c.symptomsPlace),
      diagnosisDate: orNull(c.diagnosisDate),
      hospital: {
        admitted: h.admitted,
        facility: admitted ? orNull(h.facility) : null,
        ward: admitted ? orNull(h.ward) : null,
        reason: admitted ? orNull(h.reason) : null,
        admittedOn: admitted ? orNull(h.admittedOn) : null,
        dischargedOn: admitted ? orNull(h.dischargedOn) : null,
      },
      clinicalInfo: orNull(c.clinicalInfo),
      epidemiologicalInfo: orNull(c.epidemiologicalInfo),
      laboratory: cleaned(c.laboratory),
      notes: orNull(c.notes),
      notice: {
        ...n,
        on: n.given === false ? null : n.on,
        to: n.given === false ? null : n.to,
        reasonNot: n.given === true ? null : n.reasonNot,
      },
    },
  };
}

/** Il rilevamento scritto male, prima di salvare: il servizio terrebbe quello di prima. */
export function detectedAtProblem(f: Pick<InfectiousDiseaseForm, 'rilevatoIl'>): string | null {
  if (!f.rilevatoIl.trim()) return 'Manca quando è stato rilevato il caso';
  return instantOfRomeInput(f.rilevatoIl) ? null : 'Rilevato il: data e ora non valide';
}

/** I problemi che il servizio manda con il rifiuto dell'invio (409), per elencarli. */
export function problemsOf(details: unknown): WorkInjuryIssue[] {
  const p = (details as { problemi?: unknown } | undefined)?.problemi;
  return Array.isArray(p) ? (p as WorkInjuryIssue[]) : [];
}

/** Il caso nel titolo: la malattia, o che è ancora da scegliere. */
export function diseaseTitle(c: Pick<InfectiousDiseaseContent, 'disease'>): string {
  return orNull(c.disease?.name) ?? 'Malattia da scegliere';
}
