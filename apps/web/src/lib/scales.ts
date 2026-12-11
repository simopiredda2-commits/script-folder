/**
 * Le scale e i punteggi del catalogo (D383, D390) e le tabelle delle fonti, come le dà il servizio:
 * i campi sono quelli dei file di `packages/reference/data/scale/` e `tabelle-fonti/`.
 */
export interface SourceDocument {
  titolo: string;
  ente: string;
  atto?: string;
  url: string;
  pagine?: string;
  data?: string;
  letto_il: string;
  sha256?: string;
}

export interface SourceTable {
  titolo: string;
  colonne: string[];
  righe: string[][];
  note: string[];
}

export interface Provenance {
  fonti: SourceDocument[];
  licenza: string;
  note_trascrizione: string[];
  scritto_da: string;
  scritto_il: string;
  controllato_da: string | null;
}

export interface ScaleOption {
  chiave: string;
  testo: string;
  punti: number;
}

export interface ScaleItem {
  chiave: string;
  sigla?: string;
  testo: string;
  dettaglio?: string;
  opzioni: ScaleOption[];
}

export interface ScaleSummary {
  chiave: string;
  versione: string;
  nome: string;
  titolo: string;
  minimo: number;
  massimo: number;
}

export interface Scale extends ScaleSummary, Provenance {
  istruzioni?: string;
  voci: ScaleItem[];
  tabella_fonte?: SourceTable;
  note_fonte: string[];
  /** Solo per le scale dello studio (D468): la fonte scritta dallo studio e la dichiarazione. */
  dello_studio?: { fonte: string; dichiarazione: string };
}

export interface SourceTableFile extends Provenance {
  chiave: string;
  versione: string;
  nome: string;
  titolo: string;
  tabella_fonte: SourceTable;
}

/** Il dettaglio di un esame obiettivo con una scala del catalogo compilata. */
export interface ScaleEntryDetail {
  testo: string;
  scala: string | null;
  punteggio: string | null;
  modulo: {
    chiave: string;
    versione: string | null;
    risposte: Record<string, string> | null;
  } | null;
}

export const points = (n: number) => `${n} ${n === 1 ? 'punto' : 'punti'}`;
