/**
 * Presidi e assistenza integrativa (tappa 10), dalle fonti lette il 18/11/2026:
 *
 * - DPCM 12 gennaio 2017 sui LEA (GU n. 65 del 18/3/2017, S.O. n. 15), art. 10–14: dispositivi
 *   medici monouso (allegato 2), presidi per diabetici (allegato 3), prodotti dietetici. Le
 *   Regioni decidono modalità di fornitura e quantità massime (art. 13, c. 2; art. 14, c. 5).
 * - le regole della regione dello studio, dal suo pacchetto (D303): le fonti regionali delle
 *   categorie e, per le medicazioni avanzate, chi fa la prima prescrizione e per quanti mesi le
 *   prescrive poi il medico di famiglia (D2, D238).
 *
 * Solo controlli formali. I nomenclatori degli allegati 3 (D218) e 2 (D236) sono banche dati
 * trascritte, in uso dopo il controllo.
 */

export interface SupplyCategoryInfo {
  key: string;
  label: string;
  source: string | null;
  /** Allegato del DPCM con il nomenclatore della categoria, se c'è (D218). */
  annex?: string;
}

const LEA = 'DPCM 12/1/2017 (LEA)';

export const SUPPLY_CATEGORIES = [
  {
    key: 'monouso',
    label: 'Dispositivi medici monouso (stomie, cateteri, incontinenza, lesioni da decubito)',
    source: `${LEA}, art. 11 e allegato 2`,
    annex: '2',
  },
  {
    key: 'diabetici',
    label: 'Presidi per diabetici (autocontrollo della glicemia, somministrazione di insulina)',
    source: `${LEA}, art. 13 e allegato 3`,
    annex: '3',
  },
  {
    key: 'medicazione_tradizionale',
    label: 'Medicazioni tradizionali e bendaggio semplice',
    source: null,
  },
  {
    key: 'medicazione_avanzata',
    label: 'Medicazioni avanzate e bendaggio specialistico',
    source: null,
  },
  {
    key: 'dietetici',
    label: 'Prodotti dietetici (senza glutine, aproteici, a fini medici speciali, addensanti)',
    source: `${LEA}, art. 14`,
  },
  { key: 'altro', label: 'Altro', source: null },
] as const satisfies readonly SupplyCategoryInfo[];
export type SupplyCategory = (typeof SUPPLY_CATEGORIES)[number]['key'];
export const SUPPLY_CATEGORY_KEYS = SUPPLY_CATEGORIES.map((c) => c.key) as [
  SupplyCategory,
  ...SupplyCategory[],
];

/**
 * Le regole della regione per i presidi (D303), dal suo pacchetto: le sue fonti in più e le
 * medicazioni avanzate. Senza, valgono solo le categorie e le fonti nazionali.
 */
export interface RegionalSupplyRules {
  /** La fonte della regione per una categoria, dopo quella nazionale. */
  readonly sources: Readonly<Partial<Record<SupplyCategory, string>>>;
  /**
   * Medicazioni avanzate: la prima prescrizione è dello specialista; poi il medico di famiglia le
   * prescrive per al massimo `maxMonthsForGp` mesi.
   */
  readonly advancedDressing?: { readonly maxMonthsForGp: number };
}

/** Le categorie con le fonti: quella nazionale e, dopo, quella della regione dello studio. */
export function supplyCategoriesFor(rules?: RegionalSupplyRules | null): SupplyCategoryInfo[] {
  return SUPPLY_CATEGORIES.map((c) => {
    const regional = rules?.sources[c.key] ?? null;
    const source = [c.source, regional].filter(Boolean).join('; ') || null;
    return { ...c, source };
  });
}

export function supplyCategory(
  key: string,
  rules?: RegionalSupplyRules | null,
): SupplyCategoryInfo | undefined {
  return supplyCategoriesFor(rules).find((c) => c.key === key);
}

/**
 * Le voci fra cui il titolare sceglie le sue medicazioni avanzate: il gruppo 04.49 dell'allegato 2
 * del DPCM LEA, «prodotti per il trattamento delle lesioni cutanee» (D237).
 */
export const ADVANCED_DRESSING_CODE = /^04\.49\.\d{2}\.\d{3}$/;

/**
 * Il codice di una voce con le sole cifre: senza punti, spazi o caratteri invisibili (come lo
 * spazio a larghezza zero che arriva copiando da un PDF). Così lo stesso codice scritto in un'altra
 * forma resta lo stesso codice (D239).
 */
export const supplyCodeKey = (code: string): string => code.replace(/\D/g, '');

/** La voce scelta dal titolare che il codice indica, in qualunque forma sia scritto (D239). */
export function chosenAdvancedDressing(
  code: string | null | undefined,
  advancedCodes: readonly string[],
): string | null {
  const key = code ? supplyCodeKey(code) : '';
  return (key && advancedCodes.find((c) => supplyCodeKey(c) === key)) || null;
}

/**
 * Una voce che il titolare dell'archivio considera medicazione avanzata si prescrive in quella
 * categoria, dove vale la regola dello specialista (D237). Vuoto se va bene; senza codice non c'è
 * niente da controllare.
 */
export function advancedDressingIssues(
  p: { category: string; code?: string | null },
  advancedCodes: readonly string[],
): string[] {
  if (p.category === 'medicazione_avanzata') return [];
  const chosen = chosenAdvancedDressing(p.code, advancedCodes);
  if (!chosen) return [];
  return [
    `La voce ${chosen} è fra le medicazioni avanzate scelte dal titolare dell’archivio: si prescrive nella categoria «Medicazioni avanzate»`,
  ];
}

/** Ultimo giorno coperto da una prescrizione di `months` mesi dal giorno `start` (compreso). */
export function supplyEndOn(start: string, months: number): string {
  const [y, m, d] = start.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  // Stesso giorno del mese, o l'ultimo se il mese è più corto; poi il giorno prima.
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  target.setUTCDate(target.getUTCDate() - 1);
  return target.toISOString().slice(0, 10);
}

export interface SupplyInput {
  category: SupplyCategory;
  months: number;
  prescriber: 'mmg' | 'specialista';
  firstSpecialist?: string | null;
  firstSpecialistOn?: string | null;
  startOn: string;
}

/**
 * Controlli formali di una prescrizione di presidi; vuoto se va bene. Le medicazioni avanzate si
 * controllano con le regole della regione dello studio, se le dà (D303).
 */
export function supplyIssues(p: SupplyInput, rules?: RegionalSupplyRules | null): string[] {
  const out: string[] = [];
  if (p.firstSpecialistOn && p.firstSpecialistOn > p.startOn)
    out.push('La prima prescrizione dello specialista non può venire dopo l’inizio');
  const advanced = rules?.advancedDressing;
  if (advanced && p.category === 'medicazione_avanzata' && p.prescriber === 'mmg') {
    if (!p.firstSpecialist || !p.firstSpecialistOn)
      out.push(
        'Medicazioni avanzate: la prima prescrizione è dello specialista; indica chi e quando',
      );
    if (p.months > advanced.maxMonthsForGp)
      out.push(
        `Medicazioni avanzate: il medico di famiglia le prescrive per al massimo ${advanced.maxMonthsForGp} mesi`,
      );
  }
  return out;
}

/** Stato alla data: in corso, da rinnovare (finita), annullata. */
export function supplyState(
  s: { status: 'active' | 'ended' | 'annulled'; endOn: string },
  today: string,
): 'in_corso' | 'scaduta' | 'conclusa' | 'annullata' {
  if (s.status === 'annulled') return 'annullata';
  if (s.status === 'ended') return 'conclusa';
  return s.endOn < today ? 'scaduta' : 'in_corso';
}

/** Referti e documenti allegati: tipi ammessi e dimensione massima. */
export const ATTACHMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
/**
 * 20 MB per file, per tutti gli allegati (D376): un documento scansionato passa facilmente i 5 MB
 * di prima (D121). I file restano nel database.
 */
export const ATTACHMENT_MAX_MB = 20;
export const ATTACHMENT_MAX_BYTES = ATTACHMENT_MAX_MB * 1024 * 1024;
/**
 * Scansione dal telefono (D377, D418): il codice del QR vale pochi minuti, per un invio solo; il
 * PDF che il telefono manda ha al più tante pagine, entro la dimensione massima degli allegati.
 */
export const PHONE_SCAN_MINUTES = 10;
export const PHONE_SCAN_MAX_PAGES = 30;
/**
 * Lo scanner del PC (D378, D419, D432, D433): il programma sul PC si abbina allo studio con un
 * codice, che vale pochi minuti per un abbinamento solo; poi aspetta le richieste dal nostro
 * servizio. Una richiesta si prende entro pochi secondi o scade; presa, il PDF arriva entro un
 * tempo che basta anche a un alimentatore pieno. Il PC è collegato se si è fatto sentire da poco.
 */
export const SCANNER_PAIRING_MINUTES = 10;
export const SCANNER_TAKE_SECONDS = 120;
export const SCANNER_SCAN_MINUTES = 10;
export const SCANNER_MAX_PAGES = 100;
export const SCANNER_ONLINE_SECONDS = 70;
/** L'attesa più lunga di una domanda del programma, sotto i tempi dei proxy davanti al servizio. */
export const SCANNER_WAIT_SECONDS = 25;
export const SCANNER_NAME_MAX = 60;
/**
 * Le scelte della scansione, con i nomi del programma sul PC (`scanner/App/LocalServer.cs`; una
 * prova li confronta): il lato, i colori e la risoluzione in punti per pollice.
 */
export const SCANNER_SIDES = ['vetro', 'alimentatore', 'fronte-retro'] as const;
export const SCANNER_COLORS = ['colori', 'grigi', 'bianco-e-nero'] as const;
export const SCANNER_DPI = [150, 200, 300, 600] as const;
export const SCANNER_DEFAULT_DPI = 300;
export type ScannerSide = (typeof SCANNER_SIDES)[number];
export type ScannerColors = (typeof SCANNER_COLORS)[number];
/** Nome di un allegato e motivo per toglierlo: lunghezze massime (D376). */
export const ATTACHMENT_NAME_MAX = 200;
export const ATTACHMENT_REASON_MAX = 500;

/** Il tipo dichiarato è quello vero? Si guarda la firma dei primi byte del file. */
export function sniffAttachmentType(bytes: Uint8Array): (typeof ATTACHMENT_TYPES)[number] | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf'; // %PDF-
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  return null;
}
