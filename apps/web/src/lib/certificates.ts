/** Certificati di malattia INPS: tipi della risposta del servizio (tappa 8). */

export interface CertAddress {
  via: string;
  civico: string;
  cap: string;
  comune: string;
  provincia: string;
}

export interface Certificate {
  id: string;
  /** «paper»: rilasciato su carta perché la trasmissione non è stata possibile (D325). */
  stato: 'draft' | 'sending' | 'sent' | 'error' | 'paper' | 'cancelled' | 'rectified';
  etichettaStato: string;
  tipo: 'I' | 'C' | 'R';
  etichettaTipo: string;
  visita: 'A' | 'D' | 'P';
  etichettaVisita: string;
  /** «Opera nel ruolo di»: S medico SSN, P libero professionista. */
  ruolo: 'S' | 'P';
  dataRilascio: string;
  dataInizio: string;
  dataFine: string;
  giorni: number;
  codiceDiagnosi: string | null;
  noteDiagnosi: string | null;
  giornataLavorata: boolean;
  trauma: boolean;
  agevolazioni: 'T' | 'C' | 'I' | null;
  residenza: CertAddress | null;
  reperibilita: { nominativo: string | null; indirizzo: CertAddress | null } | null;
  protocollo: string | null;
  ricevutoIl: string | null;
  rettificaDi: string | null;
  /** Rettifica su carta: la data di rilascio del certificato su carta rettificato. */
  rettificaDelCartaceoDel: string | null;
  /** Rilasciato su carta: quando e perché. */
  cartaceo: { il: string; motivo: string | null } | null;
  /** Si può rilasciare su carta: l'ultimo invio non è riuscito per la trasmissione. */
  suCarta: boolean;
  /** Dopo un invio senza risposta: su carta solo se l'INPS dice che non è arrivato. */
  suCartaDopoRispostaMancata: boolean;
  annullamento: { protocollo: string | null; il: string; motivo: string | null } | null;
  errore: { tipo: string | null; codice: string | null; messaggio: string | null } | null;
  annullabile: boolean;
  rettificabile: boolean;
  rettificabileSuCarta: boolean;
  continuabile: boolean;
  /** «In invio» da più di 15 minuti: l'esito lo segna il medico (D233). */
  invioInterrotto: boolean;
  /** Quando era partito l'ultimo invio. */
  inviatoIl: string | null;
}

export interface CertificateList {
  certificati: Certificate[];
  residenza: CertAddress | null;
  recapiti: { email: boolean; telefono: boolean; emailDatore: boolean };
}

export const TYPES = [
  ['I', 'Inizio'],
  ['C', 'Continuazione'],
  ['R', 'Ricaduta'],
] as const;

export const VISITS = [
  ['A', 'Ambulatoriale'],
  ['D', 'Domiciliare'],
  ['P', 'Pronto soccorso'],
] as const;

/** Agevolazioni del modello (schema delle specifiche INPS 3.2). */
export const BENEFITS = [
  ['T', 'Patologia grave che richiede terapia salvavita'],
  ['C', 'Malattia per la quale è stata riconosciuta la causa di servizio'],
  ['I', 'Stato patologico sotteso o connesso alla situazione di invalidità riconosciuta'],
] as const;
