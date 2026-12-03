import {
  BENEFIT_LABELS,
  BENEFITS,
  DOCTOR_ROLE_LABELS,
  DOCTOR_ROLES,
  SICK_LEAVE_TYPE_LABELS,
  SICK_LEAVE_TYPES,
  VISIT_TYPES,
  type Benefit,
  type DoctorRole,
  type SickLeaveType,
  type VisitType,
} from '@mmg/domain';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';

/**
 * Copia cartacea del certificato per il lavoratore (allegato A) e attestato per il datore di
 * lavoro (allegato B), dai fac-simile del DM 18 aprile 2012 (GU n. 128 del 4/6/2012), che
 * sostituiscono quelli del DM 26 febbraio 2010. Il disciplinare, al punto 6, vuole sulla copia
 * «tutti i dati inviati» con i valori di «DataRicezione» e «IdCertificato»; l'attestato non ha i
 * dati della diagnosi, ma ha la visita, l'evento traumatico e le agevolazioni, come nel fac-simile.
 * Le voci e il loro ordine sono quelli dei fac-simile; due cose non vengono dal fac-simile del 2012:
 * il titolo della reperibilità, che nell'immagine della Gazzetta è tagliato dopo «riportati» ed è
 * finito con «sopra)» del fac-simile del 2010, e lo spazio di «26 marzo 2008» nella dicitura in
 * fondo, che nella Gazzetta manca. Il codice della struttura di ricovero è degli ospedali: per il
 * medico di famiglia resta vuoto.
 */

export interface CertificateAddress {
  street: string;
  number: string;
  postalCode: string;
  town: string;
  province: string;
}

export interface CertificatePrintData {
  protocol: string;
  /** Data della visita (DataVisita): è la data di rilascio del certificato. */
  releaseDate: string;
  receivedAt: string;
  /** Protocollo del certificato rettificato da questo. */
  rectifiedProtocol: string | null;
  /**
   * Il medico come partito con il certificato: codice della regione e dell'ASL dell'elenco del
   * Ministero (codiceRegione e codiceAsl). Sui certificati firmati prima che si fotografassero i
   * codici mancano, e la copia li lascia vuoti.
   */
  doctor: { name: string; regionCode?: string | null; aslCode?: string | null };
  role: DoctorRole;
  type: SickLeaveType;
  visit: VisitType;
  startDate: string;
  endDate: string;
  diagnosisCode: string | null;
  diagnosisNotes: string | null;
  workedDay: boolean;
  trauma: boolean;
  benefits: Benefit | null;
  worker: {
    lastName: string;
    firstName: string;
    fiscalCode: string;
    birthDate: string;
    birthPlace: string | null;
    birthProvince: string | null;
  };
  residence: CertificateAddress;
  availability: { name: string | null; address: CertificateAddress | null } | null;
}

/** Dicitura in fondo ai due fac-simile (nella Gazzetta manca uno spazio: «marzo2008»). */
export const RELEASE_FOOTER = 'Rilasciato ai sensi del DPCM 26 marzo 2008 e del Dlgs n.150/2009';

/** Le visite come le scrive il fac-simile del 2012 («Pronto Soccorso» con la maiuscola). */
const VISIT_PRINT: Record<VisitType, string> = {
  A: 'Ambulatoriale',
  D: 'Domiciliare',
  P: 'Pronto Soccorso',
};

const RESIDENCE_TITLE = 'RESIDENZA O DOMICILIO ABITUALE (dati dichiarati dal lavoratore)';
const AVAILABILITY_TITLE =
  'REPERIBILITÀ DURANTE LA MALATTIA (dati dichiarati dal lavoratore - da indicare solo se diversi da quelli di residenza o domicilio abituale riportati sopra)';

const A4: [number, number] = [595.28, 841.89];
const LEFT = 40;
const RIGHT = A4[0] - 40;

const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const romeDateTime = (iso: string) =>
  new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

function safe(font: PDFFont, text: string): string {
  const set = new Set(font.getCharacterSet());
  return [...text].map((c) => (set.has(c.codePointAt(0)!) ? c : '?')).join('');
}

function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of safe(font, text).split(/\s+/)) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width || !current) current = next;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

class Sheet {
  y = A4[1] - 50;
  constructor(
    readonly page: PDFPage,
    readonly regular: PDFFont,
    readonly bold: PDFFont,
  ) {}

  text(value: string, x: number, opts: { size?: number; bold?: boolean } = {}) {
    const font = opts.bold ? this.bold : this.regular;
    this.page.drawText(safe(font, value), {
      x,
      y: this.y,
      size: opts.size ?? 9,
      font,
      color: rgb(0, 0, 0),
    });
  }

  /** Coppie etichetta e valore sulla stessa riga, in colonne; un valore vuoto è «—». */
  row(cells: [label: string, value: string | null | undefined, x: number][]) {
    for (const [label, value, x] of cells) {
      this.text(`${label}`, x, { bold: true });
      const lw = this.bold.widthOfTextAtSize(safe(this.bold, label), 9);
      this.text(value && value.trim() ? value : '—', x + lw + 4);
    }
    this.y -= 15;
  }

  /** Etichetta e valore lungo, che va a capo. */
  long(label: string, value: string | null, x = LEFT, right = RIGHT) {
    this.text(label, x, { bold: true });
    const lw = this.bold.widthOfTextAtSize(safe(this.bold, label), 9) + 4;
    const lines = wrap(this.regular, value && value.trim() ? value : '—', 9, right - x - lw);
    lines.forEach((l, i) => {
      if (i > 0) this.y -= 12;
      this.text(l, x + lw);
    });
    this.y -= 15;
  }

  /** Titolo di un gruppo di dati, che va a capo se è lungo. */
  title(value: string) {
    const lines = wrap(this.bold, value, 8, RIGHT - LEFT);
    lines.forEach((l, i) => {
      if (i > 0) this.y -= 11;
      this.text(l, LEFT, { bold: true, size: 8 });
    });
    this.y -= 15;
  }

  section(title: string) {
    this.y -= 4;
    this.page.drawLine({
      start: { x: LEFT, y: this.y + 11 },
      end: { x: RIGHT, y: this.y + 11 },
      thickness: 0.5,
      color: rgb(0, 0, 0),
    });
    this.text(title, LEFT, { bold: true });
    this.y -= 15;
  }

  /** Scelte del modello con quella vera segnata: [X] Inizio  [ ] Continuazione … */
  choices(label: string, options: string[], chosen: string) {
    this.text(label, LEFT, { bold: true });
    let x = LEFT + Math.max(70, this.bold.widthOfTextAtSize(safe(this.bold, label), 9) + 12);
    for (const o of options) {
      const t = `[${o === chosen ? 'X' : ' '}] ${o}`;
      this.text(t, x);
      x += this.regular.widthOfTextAtSize(safe(this.regular, t), 9) + 18;
    }
    this.y -= 15;
  }

  /** Una casella del modello, segnata o no: [X] La malattia è dovuta ad evento traumatico. */
  check(label: string, checked: boolean) {
    this.text(`[${checked ? 'X' : ' '}] ${label}`, LEFT);
    this.y -= 15;
  }

  address(a: CertificateAddress | null) {
    this.row([
      ['In via/piazza', a?.street ?? null, LEFT],
      ['n.', a?.number ?? null, 420],
    ]);
    this.row([
      ['Comune', a?.town ?? null, LEFT],
      ['CAP', a?.postalCode ?? null, 300],
      ['Provincia', a?.province ?? null, 420],
    ]);
  }
}

async function render(d: CertificatePrintData, kind: 'A' | 'B'): Promise<Uint8Array> {
  const worker = kind === 'A';
  const doc = await PDFDocument.create();
  const when = new Date(d.receivedAt);
  doc.setTitle(
    worker
      ? `Certificato di malattia telematico ${d.protocol}`
      : `Attestato di malattia telematico ${d.protocol}`,
  );
  doc.setCreationDate(when);
  doc.setModificationDate(when);
  doc.setProducer('Cartella clinica');
  const page = doc.addPage(A4);
  const s = new Sheet(
    page,
    await doc.embedFont(StandardFonts.Helvetica),
    await doc.embedFont(StandardFonts.HelveticaBold),
  );

  const corner = worker
    ? 'Copia cartacea per il lavoratore'
    : 'Copia cartacea per il datore di lavoro';
  s.text(corner, RIGHT - s.regular.widthOfTextAtSize(corner, 9), { size: 9 });
  s.y -= 22;
  s.text(worker ? 'Certificato di malattia telematico' : 'Attestato di malattia telematico', LEFT, {
    size: 14,
    bold: true,
  });
  s.y -= 22;
  s.row([
    ['Numero di protocollo univoco del certificato (PUC)', d.protocol, LEFT],
    ['Data visita', ddmmyyyy(d.releaseDate), 400],
  ]);
  s.long(
    'Rettifica del certificato (Numero di protocollo univoco del certificato rettificato)',
    d.rectifiedProtocol,
  );

  s.section('DATI DEL MEDICO');
  s.long('Cognome e nome', d.doctor.name);
  s.row([
    ['Codice Regione', d.doctor.regionCode, LEFT],
    ['Codice ASL/AO', d.doctor.aslCode, 180],
    ['Codice struttura ricovero', null, 330],
  ]);
  s.choices(
    'Opera nel ruolo di:',
    DOCTOR_ROLES.map((r) => DOCTOR_ROLE_LABELS[r]),
    DOCTOR_ROLE_LABELS[d.role],
  );

  s.section('DATI PROGNOSI');
  s.row([['Il lavoratore dichiara di essere ammalato dal', ddmmyyyy(d.startDate), LEFT]]);
  s.row([['Viene assegnata prognosi clinica a tutto il', ddmmyyyy(d.endDate), LEFT]]);
  s.check(
    'Il lavoratore dichiara di aver completato la propria attività lavorativa alla data di visita',
    d.workedDay,
  );
  s.choices(
    'Trattasi di:',
    SICK_LEAVE_TYPES.map((t) => SICK_LEAVE_TYPE_LABELS[t]),
    SICK_LEAVE_TYPE_LABELS[d.type],
  );
  s.choices(
    'Visita:',
    VISIT_TYPES.map((v) => VISIT_PRINT[v]),
    VISIT_PRINT[d.visit],
  );
  if (worker) {
    s.section('DATI DIAGNOSI');
    s.row([['Cod. Nosologico', d.diagnosisCode, LEFT]]);
    s.check('La malattia è dovuta ad evento traumatico', d.trauma);
    s.long('Note di diagnosi', d.diagnosisNotes);
  } else s.check('La malattia è dovuta ad evento traumatico', d.trauma);
  // Le tre agevolazioni: nella copia con la diagnosi, nell'attestato con la prognosi.
  for (const b of BENEFITS) s.check(BENEFIT_LABELS[b], d.benefits === b);

  s.section('DATI DEL LAVORATORE');
  s.title('ANAGRAFICI');
  s.row([
    ['Cognome', d.worker.lastName, LEFT],
    ['Nome', d.worker.firstName, 230],
    ['C.F.', d.worker.fiscalCode, 380],
  ]);
  s.row([
    ['Nato/a il', ddmmyyyy(d.worker.birthDate), LEFT],
    ['a (Comune o Stato estero)', d.worker.birthPlace, 160],
    ['Provincia', d.worker.birthProvince, 420],
  ]);
  s.title(RESIDENCE_TITLE);
  s.address(d.residence);
  s.title(AVAILABILITY_TITLE);
  s.long(
    'Nominativo indicato presso l’abitazione (se diverso dal proprio)',
    d.availability?.name ?? null,
  );
  s.address(d.availability?.address ?? null);

  if (worker) {
    // Punto 6 del disciplinare: la copia riporta i valori della ricevuta dell'INPS.
    s.section('RICEVUTA DELL’INPS');
    s.row([
      ['DataRicezione', romeDateTime(d.receivedAt), LEFT],
      ['IdCertificato', d.protocol, 330],
    ]);
  }

  s.y = 60;
  s.text(RELEASE_FOOTER, (A4[0] - s.regular.widthOfTextAtSize(RELEASE_FOOTER, 8)) / 2, { size: 8 });
  return doc.save();
}

/** Allegato A: copia per il lavoratore, con tutti i dati inviati e la ricevuta dell'INPS. */
export function renderWorkerCopy(d: CertificatePrintData): Promise<Uint8Array> {
  return render(d, 'A');
}

/** Allegato B: attestato per il datore di lavoro, senza i dati della diagnosi. */
export function renderEmployerCertificate(d: CertificatePrintData): Promise<Uint8Array> {
  return render(d, 'B');
}
