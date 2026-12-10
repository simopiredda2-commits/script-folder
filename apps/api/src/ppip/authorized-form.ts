import { asc, eq, inArray } from 'drizzle-orm';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Database } from '../db/client';
import { appUser, archive, doctorProfile, patient, studio } from '../db/schema';
import { monthRows, type DistintaRow } from './service';

/**
 * Il modulo da far controfirmare all'assistito per le prestazioni aggiuntive soggette ad
 * autorizzazione (D443). L'ACN 2022-2024, allegato 6, comma 5, vuole con la distinta
 * l'autorizzazione e «il modulo riepilogativo regionale di prestazioni multiple autorizzate»;
 * quello della regione dello studio non è pubblico. Finché la Regione non lo dà si stampa lo schema
 * dell'allegato S dell'accordo nazionale reso esecutivo con il DPR 28/7/2000, n. 270 (GU n. 230
 * del 2/10/2000, S.O. n. 165, pagina 149): stessi campi, stesse 20 righe (D438, D443).
 */

export const ROWS_PER_PAGE = 20;

export const AUTHORIZED_FORM_SOURCE =
  'Schema dell’allegato S dell’accordo nazionale reso esecutivo con il DPR 28/7/2000, n. 270, ' +
  'finché la Regione non dà il suo modulo riepilogativo delle prestazioni multiple autorizzate ' +
  '(ACN della medicina generale 2022-2024, allegato 6, comma 5).';

export interface AuthorizedExecution {
  date: string;
  quantity: number;
}

/** Un modulo: un assistito, una voce, un'autorizzazione, con le esecuzioni del mese. */
export interface AuthorizedGroup {
  patientId: string;
  name: string;
  street: string | null;
  town: string | null;
  code: string;
  description: string;
  authorization: string;
  executions: AuthorizedExecution[];
}

export interface AuthorizedForms {
  month: string;
  region: string | null;
  asl: string | null;
  doctor: string;
  groups: AuthorizedGroup[];
}

type PatientRow = typeof patient.$inferSelect;

const street = (p: PatientRow) =>
  [p.residenceStreet, p.residenceNumber].filter(Boolean).join(' ') || null;
const town = (p: PatientRow) =>
  [p.residenceTown, p.residenceProvince && `(${p.residenceProvince})`].filter(Boolean).join(' ') ||
  null;

/**
 * Le prestazioni della distinta con gli estremi dell'autorizzazione, un gruppo per assistito, voce
 * e autorizzazione, nell'ordine dei nomi; dentro, le esecuzioni nell'ordine dei giorni.
 */
export function authorizedGroups(
  rows: readonly DistintaRow[],
  patients: ReadonlyMap<string, PatientRow>,
): AuthorizedGroup[] {
  const groups = new Map<string, { sortKey: string; group: AuthorizedGroup }>();
  for (const r of rows) {
    if (!r.autorizzazione) continue;
    const key = JSON.stringify([r.patientId, r.codice, r.autorizzazione]);
    let g = groups.get(key)?.group;
    if (!g) {
      const p = patients.get(r.patientId);
      g = {
        patientId: r.patientId,
        name: `${r.cognome} ${r.nome}`,
        street: p ? street(p) : null,
        town: p ? town(p) : null,
        code: r.codice,
        description: r.descrizione,
        authorization: r.autorizzazione,
        executions: [],
      };
      groups.set(key, {
        sortKey: [r.cognome, r.nome, r.patientId, r.codice, r.data].join('\u0000'),
        group: g,
      });
    }
    g.executions.push({ date: r.data, quantity: r.quantita });
  }
  return [...groups.values()]
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey, 'it'))
    .map(({ group: g }) => ({
      ...g,
      executions: [...g.executions].sort((a, b) => a.date.localeCompare(b.date)),
    }));
}

/** I moduli del mese di un archivio: intestazione dal titolare, gruppi dalla distinta. */
export async function authorizedForms(
  db: Database,
  archiveId: string,
  month: string,
): Promise<AuthorizedForms> {
  const rows = (await monthRows(db, archiveId, month)).filter((r) => r.autorizzazione);
  const ids = [...new Set(rows.map((r) => r.patientId))];
  const pts = ids.length
    ? await db.select().from(patient).where(inArray(patient.id, ids)).orderBy(asc(patient.id))
    : [];
  const [head] = await db
    .select({ region: studio.regionName, asl: doctorProfile.asl, doctor: appUser.displayName })
    .from(archive)
    .innerJoin(studio, eq(studio.id, archive.studioId))
    .innerJoin(appUser, eq(appUser.id, archive.ownerUserId))
    .leftJoin(doctorProfile, eq(doctorProfile.userId, archive.ownerUserId))
    .where(eq(archive.id, archiveId));
  return {
    month,
    region: head?.region ?? null,
    asl: head?.asl ?? null,
    doctor: head?.doctor ?? '',
    groups: authorizedGroups(rows, new Map(pts.map((p) => [p.id, p]))),
  };
}

const MONTHS = [
  'gennaio',
  'febbraio',
  'marzo',
  'aprile',
  'maggio',
  'giugno',
  'luglio',
  'agosto',
  'settembre',
  'ottobre',
  'novembre',
  'dicembre',
];

export const monthWords = (month: string) => {
  const [y, m] = month.split('-');
  return `${MONTHS[Number(m) - 1]} ${y}`;
};

const dayText = (date: string) => date.split('-').reverse().join('/');

/** Solo i caratteri che Helvetica sa scrivere; gli altri diventano «?». */
function safe(font: PDFFont, text: string): string {
  const set = new Set(font.getCharacterSet());
  return [...text].map((c) => (set.has(c.codePointAt(0)!) ? c : '?')).join('');
}

function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of safe(font, text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out;
}

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 20 * (72 / 25.4);
const BLANK = '____________________';

/**
 * Il PDF dei moduli: una pagina per gruppo, o più pagine se le esecuzioni sono più di 20, con il
 * numero progressivo che continua. Le righe senza esecuzione restano vuote; codice regionale
 * dell'assistito, data e firma del medico si scrivono a mano.
 */
export async function renderAuthorizedForms(
  forms: AuthorizedForms,
  createdAt: Date,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Prestazioni aggiuntive soggette ad autorizzazione, ${monthWords(forms.month)}`);
  doc.setCreationDate(createdAt);
  doc.setModificationDate(createdAt);
  doc.setProducer('');
  doc.setCreator('');
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const width = A4[0] - 2 * MARGIN;
  const black = rgb(0, 0, 0);

  for (const g of forms.groups) {
    const pages = Math.max(1, Math.ceil(g.executions.length / ROWS_PER_PAGE));
    for (let n = 0; n < pages; n++) {
      const page: PDFPage = doc.addPage(A4);
      let y = A4[1] - MARGIN;
      const line = (
        text: string,
        opts: { font?: PDFFont; size?: number; center?: boolean } = {},
      ) => {
        const f = opts.font ?? regular;
        const s = opts.size ?? 10;
        for (const part of wrap(f, text, s, width)) {
          const w = f.widthOfTextAtSize(part, s);
          page.drawText(part, {
            x: opts.center ? MARGIN + (width - w) / 2 : MARGIN,
            y,
            size: s,
            font: f,
            color: black,
          });
          y -= s * 1.5;
        }
      };

      line(
        `Prestazioni aggiuntive, distinta di ${monthWords(forms.month)}` +
          (pages > 1 ? `, pagina ${n + 1} di ${pages}` : ''),
        { size: 8 },
      );
      y -= 8;
      line('MODULO RIEPILOGATIVO DELLE PRESTAZIONI AGGIUNTIVE', {
        font: bold,
        size: 11,
        center: true,
      });
      line('SINGOLE O MULTIPLE SOGGETTE AD AUTORIZZAZIONE', { font: bold, size: 11, center: true });
      y -= 10;
      line(
        `REGIONE ${forms.region ?? BLANK}    Azienda n. ${forms.asl ?? BLANK}    Dott. ${forms.doctor || BLANK}`,
      );
      y -= 4;
      line('Prestazioni autorizzate dalla Azienda ed eseguite in favore dell’assistito:');
      y -= 4;
      line(
        `Sig. ${g.name}    via ${g.street ?? BLANK}    città ${g.town ?? BLANK}    Cod. Reg. ${BLANK}`,
      );
      y -= 4;
      line(`Tipo di prestazione effettuata: ${g.code} – ${g.description}`);
      line(`Autorizzazione: ${g.authorization}`);
      y -= 6;

      // La tabella: n. progr., data di esecuzione, firma dell'assistito.
      const cols = [MARGIN, MARGIN + 48, MARGIN + 200, MARGIN + width];
      const headerH = 18;
      const rowH = 21;
      const top = y;
      const bottom = top - headerH - ROWS_PER_PAGE * rowH;
      for (let i = 0; i <= ROWS_PER_PAGE + 1; i++) {
        const yy = i === 0 ? top : top - headerH - (i - 1) * rowH;
        page.drawLine({
          start: { x: cols[0]!, y: yy },
          end: { x: cols[3]!, y: yy },
          thickness: 0.6,
          color: black,
        });
      }
      for (const x of cols)
        page.drawLine({
          start: { x, y: top },
          end: { x, y: bottom },
          thickness: 0.6,
          color: black,
        });
      const cell = (text: string, col: number, yy: number, font = regular) =>
        page.drawText(safe(font, text), { x: cols[col]! + 4, y: yy, size: 9, font, color: black });
      cell('n. progr.', 0, top - 12, bold);
      cell('Data di esecuzione', 1, top - 12, bold);
      cell('Firma dell’assistito', 2, top - 12, bold);
      for (let i = 0; i < ROWS_PER_PAGE; i++) {
        const yy = top - headerH - i * rowH - 14;
        const k = n * ROWS_PER_PAGE + i;
        cell(String(k + 1), 0, yy);
        const e = g.executions[k];
        if (e)
          cell(
            e.quantity > 1 ? `${dayText(e.date)} (quantità ${e.quantity})` : dayText(e.date),
            1,
            yy,
          );
      }
      y = bottom - 30;
      line(`Data ${BLANK}        Firma ${BLANK}${BLANK}`);
      y -= 14;
      line(AUTHORIZED_FORM_SOURCE, { size: 7.5 });
    }
  }
  return doc.save();
}
