import type { RegionalSupplyRules } from '@mmg/domain';

/**
 * Le regole della Regione Piemonte per i presidi (D2, D238, D303), dal vademecum per i malati
 * cronici sul sito della Regione (gennaio 2023, rivisto dalla Direzione Sanità), cap. 6: la
 * prescrizione contiene il fabbisogno mensile; medicazioni avanzate e bendaggio specialistico: la
 * prima volta lo specialista, poi il medico di famiglia per al massimo 6 mesi; per i diabetici il
 * piano di automonitoraggio glicemico (PAG).
 *
 * Se i 6 mesi valgano per ogni prescrizione del medico di famiglia, come fa il programma, o in tutto
 * dalla prima prescrizione dello specialista, lo verificano Simone e la Dr.ssa Rocca (D240).
 */
const VADEMECUM = 'Regione Piemonte, vademecum per i malati cronici (2023), cap. 6';

export const PIEMONTE_SUPPLY_RULES: RegionalSupplyRules = {
  sources: {
    diabetici: `${VADEMECUM}: piano di automonitoraggio glicemico`,
    medicazione_tradizionale: `${VADEMECUM}.5`,
    medicazione_avanzata: `${VADEMECUM}.5: la prima volta lo specialista, poi il medico di famiglia per al massimo 6 mesi`,
  },
  advancedDressing: { maxMonthsForGp: 6 },
};
