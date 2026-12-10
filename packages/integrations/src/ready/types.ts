/**
 * Il contratto con l'app dello studio (Ready!, D449, D451): i dati degli scambi 3, 4 e 5, con i
 * nomi dei campi in italiano, come l'app. Gli scambi 1 e 2 sono file che l'app legge già.
 */

/** Un assistito dell'elenco (scambio 5): gli stessi campi del file dello scambio 1. */
export interface ReadyPatient {
  codiceFiscale: string;
  cognome: string;
  nome: string;
  email: string;
  cellulare: string;
}

export interface ReadyListResult {
  ricevuti: number;
  /** Le righe che l'app non ha preso, con il motivo: gli stessi controlli del file. */
  scartati: { riga: number; motivo: string }[];
}

/** Gli stati di una richiesta nell'app. */
export type ReadyRequestState =
  'da_trattare' | 'per_medico' | 'attesa_paziente' | 'trattato' | 'non_accolto';

export interface ReadyAttachmentInfo {
  id: string;
  nome: string;
  tipo: string;
  byte: number;
}

/**
 * Un messaggio della conversazione dopo il testo della richiesta (versione completa, D461): una
 * domanda dello studio o la risposta di chi ha scritto la richiesta.
 */
export interface ReadyRequestMessage {
  id: string;
  da: 'paziente' | 'studio';
  /** Chi ha scritto, come lo vede chi legge. */
  autore: string;
  testo: string;
  il: string;
}
/** Una richiesta di ricetta o di impegnativa del paziente (scambio 3). */
export interface ReadyRequest {
  id: string;
  codiceFiscale: string;
  cognome: string;
  nome: string;
  tipo: 'farmaci' | 'impegnativa';
  testo: string;
  stato: ReadyRequestState;
  arrivataIl: string;
  cambiataIl: string;
  presaInCaricoIl: string | null;
  allegati: ReadyAttachmentInfo[];
  /**
   * Versione completa (D461), facoltativi: chi ha scritto la richiesta se non è il paziente (un
   * familiare, chi lo assiste); entro quando lo studio la tratta, con le regole dell'app; la
   * conversazione dopo il testo, in ordine. Senza, la cartella fa come prima.
   */
  scrittoDa?: string | null;
  scadenza?: string | null;
  messaggi?: ReadyRequestMessage[];
}

/**
 * La risposta dello studio (scambio 3): solo testo, senza promemoria, numeri della ricetta o
 * documenti clinici (D450). L'esito è lo stato che la richiesta prende nell'app.
 */
export interface ReadyAnswer {
  esito: 'trattato' | 'non_accolto' | 'attesa_paziente';
  testo: string;
  /** Chi risponde, come lo vede il paziente: lo studio, non la persona. */
  autore: string;
}

export interface ReadyAttachment {
  nome: string;
  tipo: string;
  dati: Uint8Array;
}

/** Un appuntamento del calendario dell'app (scambio 4); le note non passano. */
export interface ReadyAppointment {
  id: string;
  codiceFiscale: string;
  cognome: string;
  nome: string;
  /** Inizio, ISO 8601 con il fuso. */
  inizio: string;
  /** Minuti. */
  durata: number;
  motivo: 'visita' | 'referti';
  stato: 'in_attesa' | 'confermato' | 'disdetto';
}

export type NewReadyAppointment = Omit<ReadyAppointment, 'id' | 'stato'>;

/**
 * Le impostazioni del calendario dell'app, che nella versione completa si cambiano dalla
 * cartella: le fasce in cui i pazienti prenotano e i tipi di appuntamento con la durata.
 */
export interface ReadySettings {
  /** Giorno della settimana (1 lunedì … 7 domenica), dalle e alle («HH:MM», ora di Roma). */
  orari: { giorno: number; dalle: string; alle: string }[];
  /** Un tipo per motivo, con la durata in minuti e se il paziente lo prenota da sé. */
  tipi: { motivo: 'visita' | 'referti'; durata: number; prenotabile: boolean }[];
}

/** Un messaggio dello studio ai pazienti di un gruppo; la notifica non dice il contenuto. */
export interface ReadyMessage {
  codiciFiscali: string[];
  testo: string;
}

/** Le chiamate che la cartella fa all'app. */
export interface ReadyClient {
  /** Prova del collegamento: l'app risponde con la sua versione. */
  status(): Promise<{ versione: string }>;
  /** Scambio 5: l'app sostituisce l'elenco, con gli stessi controlli del file. */
  replacePatientList(assistiti: ReadyPatient[]): Promise<ReadyListResult>;
  /** Scambio 3: le richieste nuove o cambiate dopo `since` (tutte, senza). */
  requestsSince(since: string | null): Promise<{ richieste: ReadyRequest[]; ora: string }>;
  attachment(requestId: string, attachmentId: string): Promise<ReadyAttachment>;
  /** La richiesta è presa in carico: non si tratta due volte. */
  takeRequest(requestId: string): Promise<void>;
  /** Versione completa (D461): la richiesta passa al medico, o torna da trattare. */
  moveRequest(requestId: string, stato: 'da_trattare' | 'per_medico'): Promise<void>;
  answerRequest(requestId: string, answer: ReadyAnswer): Promise<void>;
  /** Scambio 4: gli appuntamenti con l'inizio fra le due date (AAAA-MM-GG, comprese). */
  appointments(from: string, to: string): Promise<ReadyAppointment[]>;
  createAppointment(a: NewReadyAppointment): Promise<ReadyAppointment>;
  moveAppointment(id: string, inizio: string, durata: number): Promise<ReadyAppointment>;
  cancelAppointment(id: string): Promise<void>;
  /** Versione completa: le impostazioni del calendario dell'app. */
  settings(): Promise<ReadySettings>;
  saveSettings(s: ReadySettings): Promise<ReadySettings>;
  /** Versione completa: un messaggio ai pazienti di un gruppo; quanti lo riceveranno. */
  sendMessage(m: ReadyMessage): Promise<{ destinatari: number }>;
}

/** Una chiamata che l'app ha rifiutato o non ha ricevuto (stato 0: non raggiunta). */
export class ReadyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ReadyError';
  }
}
