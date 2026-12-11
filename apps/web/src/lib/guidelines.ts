import type { CardExams, CardLimit } from '@mmg/domain/lab-cards';
import type { Provenance } from './scales';

/**
 * Le schede delle linee guida come le manda il servizio (D445): gli intervalli scritti nella fonte,
 * uguali per ogni paziente. Il limite di una fascia lo sceglie il medico, se vuole (D369, D374).
 */
export interface GuidelineBand {
  chiave: string;
  valori: string;
  nome: string;
  dettaglio?: string;
  tinta: number;
  limite?: CardLimit;
}

export interface PressureBand {
  chiave: string;
  nome: string;
  sistolica: string;
  legame: 'e' | 'e/o';
  diastolica: string;
  tinta: number;
}

/** «Leggi il passo»: il testo della fonte dove si può riprodurre, altrimenti il motivo. */
export type GuidelinePassage = { dove: string; testo: string[] } | { motivo: string };

interface CardCommon extends Provenance {
  chiave: string;
  versione: string;
  titolo: string;
  fonte_breve: string;
  note: string[];
  passo: GuidelinePassage;
}

export interface ExamGuidelineCard extends CardCommon {
  forma: 'obiettivi' | 'banda';
  esami: CardExams;
  fasce: GuidelineBand[];
}

export interface PressureGuidelineCard extends CardCommon {
  forma: 'pressione';
  fasce: PressureBand[];
}

export type GuidelineCard = ExamGuidelineCard | PressureGuidelineCard;

/** Il limite scelto dal medico per un paziente, com'era la fascia quando l'ha scelto. */
export interface LabLimit extends CardLimit {
  id: string;
  scheda: string;
  versione: string;
  fascia: string;
  unita: string;
  fonte: string;
  sceltoDa: string;
  sceltoIl: string;
}

export const GUIDELINE_CARDS_URL = '/api/schede-linee-guida';

/** Accanto alle schede di un esame (D478): l'intervallo di normalità resta quello del laboratorio. */
export const LAB_METHOD_NOTE =
  'L’intervallo di riferimento dipende dal metodo e dal laboratorio: vale quello del referto. Le schede riportano le soglie delle linee guida, che non lo sostituiscono.';
