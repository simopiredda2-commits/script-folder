/** Voci cliniche, parametri, privacy e piani terapeutici della cartella (tappa 9). */
import type { GlucoseMoment, GlucoseSource, GlucoseUnit } from '@mmg/domain/glucose';
import { useApi } from './useApi';

export interface Named {
  chiave: string;
  nome: string;
}

/** I nomi vengono dal servizio, che li prende dal dominio: un'unica fonte. */
export interface Catalog {
  tipi: Named[];
  contatti: Named[];
  sezioniAnamnesi: Named[];
  parametri: (Named & { unita: string; massimo: number | null })[];
  fattori: string[];
  consensi: (Named & { fonte: string | null })[];
  /** Gli stati del problema, nell'ordine in cui si scelgono (D313). */
  statiProblema: Named[];
  /** Per il Profilo Sanitario Sintetico (tappa 11), dai dizionari ufficiali. */
  categorieProblema: Named[];
  organiMancanti: Coded[];
  nature: Named[];
  agenti: Named[];
  criticita: Named[];
  allergeni: Coded[];
  parenti: Named[];
  capacitaMotorie: Named[];
  vieSomministrazione: string[];
  /** Limiti tecnici delle voci della tappa 15: dose del vaccino, esami di un referto. */
  limiti: { doseVaccino: number; risultatiReferto: number };
  /** Le voci delle sezioni del Profilo che mancavano al caso 476 (D309). */
  tipiIncontro: Coded[];
  statiAtto: Named[];
  statiProcedura: Named[];
  attivitaPiano: Named[];
  scelteDonazione: Named[];
  /** I numeri della storia ostetrica, con i codici LOINC (D310). */
  conteggiGravidanze: Named[];
  /** Da quel giorno il problema si codifica per difetto in ICD-10-IM, se l'elenco è in uso (D311). */
  icd10imDal: string;
  /** Gli screening oncologici dei LEA con i loro test, e gli esiti (D420). */
  programmiScreening: (Named & { test: Named[] })[];
  esitiScreening: Named[];
  /** Il lavoro: tipo di assicurato e settore, come nei certificati dell'INAIL (D420). */
  assicurati: Named[];
  settoriLavoro: Named[];
  /** Il gruppo sanguigno: gruppo ABO e fattore Rh (D) (D420). */
  gruppiSanguigni: Named[];
  fattoriRh: Named[];
  /** Le DAT e il consenso informato (D421): legge 219/2017, art. 4 e art. 1. */
  attiDat: Named[];
  formeDat: Named[];
  esitiConsenso: Named[];
  modiConsenso: Named[];
  /** La TAO (D422): da dove viene l'INR, in che cosa sono scritte le dosi. */
  fontiInr: Named[];
  unitaDoseTao: Named[];
}

/** Voce di un dizionario ufficiale: codice e descrizione. */
export interface Coded {
  codice: string;
  nome: string;
}

export function useCatalog() {
  return useApi<Catalog>('/api/voci-cliniche/catalogo');
}

export const nameOf = (list: Named[] | undefined, key: string | null | undefined) =>
  list?.find((x) => x.chiave === key)?.nome ?? key ?? '';

export type EntryType =
  | 'problema'
  | 'diario'
  | 'misura'
  | 'anamnesi'
  | 'allergia'
  | 'stile_di_vita'
  | 'esame_obiettivo'
  | 'capacita_motoria'
  | 'vaccinazione'
  | 'esame_laboratorio'
  | 'dispositivo'
  | 'procedura'
  | 'ricovero'
  | 'piano_di_cura'
  | 'donazione_organi'
  | 'rete_di_patologia'
  | 'screening'
  | 'lavoro'
  | 'dat'
  | 'consenso_informato'
  | 'tao'
  | 'glicemie';

export interface Entry {
  id: string;
  tipo: EntryType;
  data: string;
  autore: string;
  note: string | null;
  riservata: boolean;
  oscurata: boolean;
  promemoria: string | null;
  /** Il giorno in cui il promemoria è stato segnato come fatto (D314). */
  promemoriaFattoIl?: string | null;
  stato: 'attiva' | 'annullata';
  annullataIl: string | null;
  motivoAnnullamento: string | null;
  dettaglio: Record<string, string | number | boolean | null> | null;
  /** I problemi a cui la voce si riferisce (D315). */
  problemi?: LinkedProblem[];
}

/** Un controllo della TAO come lo dà il servizio (D422): le dosi le scrive il medico. */
export interface AnticoagulationDetail {
  terapia: string | null;
  farmaco: string;
  inr: string;
  fonteInr: string;
  esame: string | null;
  intervalloDa: string | null;
  intervalloA: string | null;
  unitaDose: string;
  dosi: { giorno: string; dose: string }[];
  prossimoControllo: string;
}

/** Il controllo della TAO di una voce, se lo è. */
export const anticoagulationOf = (e: Entry): AnticoagulationDetail | null =>
  e.tipo === 'tao' && e.dettaglio ? (e.dettaglio as unknown as AnticoagulationDetail) : null;

/** Un gruppo di glicemie come lo dà il servizio (D424): i valori del glucometro del paziente. */
export interface GlucoseDiaryDetail {
  fonte: GlucoseSource;
  glucometro: string | null;
  valori: {
    giorno: string;
    ora: string | null;
    momento: GlucoseMoment;
    valore: string;
    unita: GlucoseUnit;
  }[];
}

/** Il gruppo di glicemie di una voce, se lo è. */
export const glucoseOf = (e: Entry): GlucoseDiaryDetail | null =>
  e.tipo === 'glicemie' && e.dettaglio ? (e.dettaglio as unknown as GlucoseDiaryDetail) : null;

/** Un numero con la virgola, come si legge in studio. */
export const comma = (n: string | null | undefined) => (n ?? '').replace('.', ',');

/** Un documento allegato a una DAT o a un consenso informato (D421): si apre dalla voce. */
export interface EntryDocument {
  id: string;
  nome: string;
  tipo: string;
}

/** I documenti della voce: il servizio li dà nel dettaglio delle DAT e dei consensi (D421). */
export function entryDocuments(e: Entry): EntryDocument[] {
  const docs: unknown = (e.dettaglio as Record<string, unknown> | null)?.documenti;
  return Array.isArray(docs) ? (docs as EntryDocument[]) : [];
}

/** Un problema collegato a una voce o a una riga della cronologia (D315). */
/** Il catalogo delle cure domiciliari dello studio, per la nota del diario (D353). */
export interface HomeCareCatalog {
  versione: string;
  atti: string[];
  assistenze: { codice: string; nome: string; fonte: string; nota?: string }[];
  voci: {
    codice: string;
    assistenza: string;
    descrizione: string;
    compenso: string | null;
    fonte: string;
    atto: string;
  }[];
}

/** Il catalogo della vaccinazione antinfluenzale dello studio (D354): stagioni e categorie. */
export interface InfluenzaCatalog {
  versione: string;
  stagioni: {
    stagione: string;
    atti: string[];
    inizio: string | null;
    registrazione: string | null;
    gruppi: { codice: string; nome: string }[];
    categorie: {
      codice: string;
      gruppo: string;
      voce?: string;
      lettera?: string;
      descrizione: string;
      fonte: string;
    }[];
  }[];
  elenco: { categoria_fino_a_anni: number | null; fonte: string; atto: string } | null;
}

/** La stagione antinfluenzale di una data: da agosto quella che comincia quell'anno (D354). */
export function influenzaSeasonOf(date: string): string {
  const y = Number(date.slice(0, 4));
  return Number(date.slice(5, 7)) >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

/** L'accesso a domicilio di una nota del diario (D353): ore, assistenza e voci fotografate. */
export interface HomeVisit {
  inizio: string;
  fine: string;
  assistenza: { codice: string; nome: string } | null;
  voci: { codice: string; descrizione: string; compenso: string | null; fonte: string }[];
  catalogo: string;
}

/** L'accesso a domicilio di una voce, se è una nota del diario che lo ha. */
export function homeVisitOf(e: Entry): HomeVisit | null {
  if (e.tipo !== 'diario') return null;
  const visit = (e.dettaglio as unknown as { accesso?: HomeVisit } | null)?.accesso;
  return visit ?? null;
}

export interface LinkedProblem {
  id: string;
  descrizione: string;
  codice: string | null;
  classificazione: string | null;
}

export interface EntryList {
  voci: Entry[];
  puoScrivere: boolean;
}

export interface Series {
  parametro: string;
  unita: string;
  valori: { id: string; data: string; valore: string }[];
}

/**
 * Un parametro dello studio (D312): l'unità proposta nel modulo, le unità ammesse e i limiti
 * contro l'errore di battitura, nell'unità principale (vuoti: nessun limite).
 */
export interface MeasureSetting {
  chiave: string;
  nome: string;
  unitaPrincipale: string;
  unita: string;
  unitaPossibili: string[];
  minimo: number | null;
  massimo: number | null;
  massimoFisico: number | null;
}

/** I limiti in parole, come nel servizio: «da 0,3 a 400 kg», «fino a 400 kg», «da 1 kg in su». */
export function limitsText(s: MeasureSetting): string | null {
  const n = (v: number) => String(v).replace('.', ',');
  if (s.minimo !== null && s.massimo !== null)
    return `da ${n(s.minimo)} a ${n(s.massimo)} ${s.unitaPrincipale}`;
  if (s.massimo !== null) return `fino a ${n(s.massimo)} ${s.unitaPrincipale}`;
  if (s.minimo !== null) return `da ${n(s.minimo)} ${s.unitaPrincipale} in su`;
  return null;
}

export interface Consent {
  id: string;
  tipo: string;
  nome: string;
  fonte: string | null;
  stato: 'dato' | 'negato' | 'revocato';
  data: string | null;
  revocatoIl: string | null;
  espressoDa: string | null;
  note: string | null;
  registratoDa: string | null;
  inVigore: boolean;
}

export interface Delegation {
  id: string;
  nome: string;
  codiceFiscale: string | null;
  telefono: string | null;
  email: string | null;
  ambito: string;
  dal: string;
  al: string | null;
  revocataIl: string | null;
  validaOggi: boolean;
}

export interface Privacy {
  consensi: Consent[];
  deleghe: Delegation[];
  puoScrivere: boolean;
  /** Chi rappresenta il paziente oggi: le proposte per «Espresso da» (D316). */
  rappresentanti?: { id: string; etichetta: string }[];
  /** Le informative dello studio, con il titolo e la data se si stampano (D317). */
  informative?: { tipo: string; nome: string; titolo: string | null; del: string | null }[];
}

export interface Plan {
  id: string;
  farmaco: string;
  aic: string | null;
  principioAttivo: string | null;
  rilasciatoIl: string;
  scadeIl: string;
  centro: string | null;
  specialista: string | null;
  confezioniAutorizzate: number | null;
  posologia: string | null;
  cartaceo: boolean;
  riservato: boolean;
  note: string | null;
  stato: 'attivo' | 'annullato';
  motivoAnnullamento: string | null;
  validita: 'valido' | 'scaduto' | 'non_ancora_valido';
  giorniAllaScadenza: number;
  registratoDa: string | null;
}

export const CONSENT_STATUS_LABEL: Record<Consent['stato'], string> = {
  dato: 'Dato',
  negato: 'Negato',
  revocato: 'Revocato',
};

export const PLAN_VALIDITY_LABEL: Record<Plan['validita'], string> = {
  valido: 'Valido',
  scaduto: 'Scaduto',
  non_ancora_valido: 'Non ancora valido',
};
