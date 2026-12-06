import { PDFDocument, StandardFonts } from 'pdf-lib';
import { strToU8, zipSync } from 'fflate';

/**
 * Una cartella clinica stampata da un altro programma, inventata (D379, D386), scritta nello stesso
 * contenuto in ogni formato che l'importazione legge: HTML, testo, Word (DOCX), OpenDocument (ODT) e
 * PDF. Un titolo, l'intestazione con il paziente, le sezioni con le voci, i sottotitoli con la data
 * e le note. Struttura e testi sono nostri: non riprendono la stampa di nessun programma.
 */

export interface PrintedItem {
  text: string;
  note?: string;
}

export interface PrintedGroup {
  subtitle?: string;
  items: PrintedItem[];
}

export interface PrintedSection {
  title: string;
  groups: PrintedGroup[];
}

export interface PrintedRecord {
  title: string;
  header: string[];
  sections: PrintedSection[];
}

/** La cartella di una paziente inventata; il codice fiscale ha la X in dodicesima posizione. */
export function printedRecord(p: {
  nominativo: string;
  nascita: string;
  luogo: string;
  codiceFiscale: string;
  sesso?: 'M' | 'F';
}): PrintedRecord {
  return {
    title: `CARTELLA CLINICA DI ${p.nominativo}`,
    header: [
      `Paziente: ${p.nominativo}`,
      `${p.sesso === 'M' ? 'Nato' : 'Nata'} a ${p.luogo} il ${p.nascita}`,
      `Codice fiscale: ${p.codiceFiscale}`,
      'Stampata il 05/12/2026 dal programma di prova',
    ],
    sections: [
      {
        title: 'ESENZIONI',
        groups: [
          {
            items: [
              { text: '031 - Ipertensione arteriosa - Dal: 01/03/2015' },
              { text: 'E01 - Esenzione per reddito di prova - Dal: 01/04/2026 - Al: 31/03/2027' },
            ],
          },
        ],
      },
      {
        title: 'PIANI TERAPEUTICI',
        groups: [
          {
            items: [
              {
                text: 'Farmaco di prova Alfa 10 mg compresse - AIC: 012345678 - Valido dal: 10/01/2026 fino al: 10/07/2026',
              },
            ],
          },
        ],
      },
      {
        title: 'TERAPIA CONTINUATIVA',
        groups: [
          {
            items: [
              { text: 'Farmaco di prova Beta 5 mg compresse - Pos: 1 cp al mattino' },
              {
                text: 'Farmaco di prova Gamma 20 mg capsule - Pos: 1 cp alla sera',
                note: 'Note: da assumere dopo cena',
              },
            ],
          },
        ],
      },
      {
        title: 'ESAMI DI LABORATORIO',
        groups: [
          {
            subtitle: 'Eseguiti il 10/10/2026',
            items: [
              { text: 'Glucosio - Esito: 92 mg/dl (70-99)', note: 'Note: prelievo a digiuno' },
              { text: 'Emoglobina - Esito: 13,5 g/dl (12-16)' },
            ],
          },
          {
            subtitle: 'Eseguiti il 15/11/2026',
            items: [{ text: 'Glucosio - Esito: 104 mg/dl (70-99)' }],
          },
        ],
      },
      {
        title: 'DIARIO',
        groups: [
          {
            items: [
              {
                text: '12/11/2026 - Visita di controllo: pressione arteriosa nei limiti, si conferma la terapia in corso e si programma il prossimo controllo fra tre mesi con gli esami del sangue',
              },
              { text: '20/11/2026 - Rinnovo del piano terapeutico richiesto allo specialista' },
            ],
          },
        ],
      },
    ],
  };
}

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** In HTML, con la codifica dichiarata e un piede ripetuto come lo stampano i programmi. */
export function recordHtml(r: PrintedRecord): string {
  const body: string[] = [`<h1>${escapeXml(r.title)}</h1>`];
  for (const h of r.header) body.push(`<p>${escapeXml(h)}</p>`);
  for (const s of r.sections) {
    body.push(`<h2>${escapeXml(s.title)}</h2>`);
    for (const g of s.groups) {
      if (g.subtitle) body.push(`<h3>${escapeXml(g.subtitle)}</h3>`);
      for (const it of g.items) {
        body.push(`<ul><li>${escapeXml(it.text)}</li></ul>`);
        if (it.note) body.push(`<p>${escapeXml(it.note)}</p>`);
      }
    }
  }
  return `<!DOCTYPE html>\n<html lang="it"><head><meta charset="utf-8"><title>${escapeXml(r.title)}</title><style>h1{font-size:16pt}</style><script>var x = '<h2>NON UN TITOLO</h2>';</script></head><body>\n${body.join('\n')}\n</body></html>\n`;
}

/** In testo, con «#» per i titoli e «- » per le voci. */
export function recordMarkdown(r: PrintedRecord): string {
  const out: string[] = [`# ${r.title}`, ...r.header, ''];
  for (const s of r.sections) {
    out.push(`## ${s.title}`);
    for (const g of s.groups) {
      if (g.subtitle) out.push(`### ${g.subtitle}`);
      for (const it of g.items) {
        out.push(`- ${it.text}`);
        if (it.note) out.push(it.note);
      }
    }
    out.push('');
  }
  return out.join('\r\n');
}

/** In testo semplice, come lo dà il riconoscimento: titoli in maiuscolo, senza «#». */
export function recordPlainText(r: PrintedRecord): string {
  const out: string[] = [r.title, ...r.header];
  for (const s of r.sections) {
    out.push(s.title);
    for (const g of s.groups) {
      if (g.subtitle) out.push(g.subtitle);
      for (const it of g.items) {
        out.push(`- ${it.text}`);
        if (it.note) out.push(it.note);
      }
    }
  }
  return out.join('\n');
}

const WORD_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
const WORD_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const WORD_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}><w:style w:type="paragraph" w:styleId="Titolo"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="Titolo1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Titolo2"><w:name w:val="heading 2"/></w:style><w:style w:type="paragraph" w:styleId="Elenco"><w:name w:val="List Paragraph"/></w:style></w:styles>`;

/** In Word (DOCX): stili dei titoli in italiano, voci numerate, una parola spezzata in due pezzi. */
export function recordDocx(r: PrintedRecord): Uint8Array {
  const para = (text: string, style?: string, list = false) => {
    const props = `${style ? `<w:pStyle w:val="${style}"/>` : ''}${list ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}`;
    // Il primo carattere in un pezzo a parte, come li spezza Word quando cambia la formattazione.
    const runs = `<w:r><w:t>${escapeXml(text.slice(0, 1))}</w:t></w:r><w:r><w:t xml:space="preserve">${escapeXml(text.slice(1))}</w:t></w:r>`;
    return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${runs}</w:p>`;
  };
  const ps: string[] = [para(r.title, 'Titolo'), ...r.header.map((h) => para(h))];
  for (const s of r.sections) {
    ps.push(para(s.title, 'Titolo1'));
    for (const g of s.groups) {
      if (g.subtitle) ps.push(para(g.subtitle, 'Titolo2'));
      for (const it of g.items) {
        ps.push(para(it.text, 'Elenco', true));
        if (it.note) ps.push(para(it.note));
      }
    }
  }
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>${ps.join('')}<w:sectPr/></w:body></w:document>`;
  return zipSync({
    '[Content_Types].xml': strToU8(WORD_TYPES),
    '_rels/.rels': strToU8(WORD_RELS),
    'word/document.xml': strToU8(doc),
    'word/styles.xml': strToU8(WORD_STYLES),
  });
}

/** In OpenDocument (ODT): titoli con il livello, voci in elenchi. */
export function recordOdt(r: PrintedRecord): Uint8Array {
  const NS =
    'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const out: string[] = [
    `<text:h text:outline-level="1">${escapeXml(r.title)}</text:h>`,
    ...r.header.map((h) => `<text:p>${escapeXml(h)}</text:p>`),
  ];
  for (const s of r.sections) {
    out.push(`<text:h text:outline-level="2">${escapeXml(s.title)}</text:h>`);
    for (const g of s.groups) {
      if (g.subtitle) out.push(`<text:h text:outline-level="3">${escapeXml(g.subtitle)}</text:h>`);
      for (const it of g.items) {
        out.push(
          `<text:list><text:list-item><text:p>${escapeXml(it.text)}</text:p></text:list-item></text:list>`,
        );
        if (it.note) out.push(`<text:p>${escapeXml(it.note)}</text:p>`);
      }
    }
  }
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${NS}><office:body><office:text>${out.join('')}</office:text></office:body></office:document-content>`;
  return zipSync({
    mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
    'content.xml': strToU8(content),
  });
}

/**
 * In PDF, su pagine piccole perché la cartella ne occupi più d'una: titoli con il carattere più
 * grande, voci con «- », righe lunghe spezzate, l'intestazione e il piede ripetuti su ogni pagina.
 */
export async function recordPdf(r: PrintedRecord): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [W_, H_, M] = [420, 400, 36];
  const lines: { text: string; size: number; bold: boolean; x: number; before: number }[] = [];
  const add = (text: string, size: number, isBold: boolean, x: number, before: number) => {
    const f = isBold ? bold : font;
    const words = text.split(' ');
    let line = '';
    let first = true;
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (line && f.widthOfTextAtSize(next, size) > W_ - M - x) {
        lines.push({ text: line, size, bold: isBold, x, before: first ? before : 1.2 * size });
        first = false;
        line = w;
      } else line = next;
    }
    lines.push({ text: line, size, bold: isBold, x, before: first ? before : 1.2 * size });
  };
  add(r.title, 16, true, M, 20);
  for (const h of r.header) add(h, 10, false, M, 16);
  for (const s of r.sections) {
    add(s.title, 13, true, M, 24);
    for (const g of s.groups) {
      if (g.subtitle) add(g.subtitle, 11, true, M, 18);
      for (const it of g.items) {
        add(`- ${it.text}`, 10, false, M, 16);
        if (it.note) add(it.note, 10, false, M, 16);
      }
    }
  }
  let page = pdf.addPage([W_, H_]);
  let y = H_ - 50;
  const pages = [page];
  for (const l of lines) {
    if (y - l.before < 50) {
      page = pdf.addPage([W_, H_]);
      pages.push(page);
      y = H_ - 50;
    } else y -= l.before;
    page.drawText(l.text, { x: l.x, y, size: l.size, font: l.bold ? bold : font });
  }
  pages.forEach((p, i) => {
    p.drawText('Studio medico di prova - stampa della cartella', {
      x: M,
      y: H_ - 24,
      size: 8,
      font,
    });
    p.drawText(`Pagina ${i + 1} di ${pages.length}`, { x: M, y: 20, size: 8, font });
  });
  return pdf.save({ useObjectStreams: false });
}
