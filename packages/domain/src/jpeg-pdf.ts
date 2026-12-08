/**
 * Un PDF fatto di foto JPEG, una per pagina (D418): quello che il telefono manda dopo la
 * scansione. Ogni foto entra com'è (filtro DCTDecode, senza ricomprimerla), su una pagina larga
 * come un A4 e alta quanto vuole la foto. Scritto qui, senza librerie, perché basta poco: il
 * servizio lo rilegge con pdf-lib prima di accettarlo.
 */

export interface JpegPage {
  /** I byte della foto JPEG, a colori (RGB). */
  jpeg: Uint8Array;
  width: number;
  height: number;
}

/** Larghezza di un A4 in punti tipografici. */
const A4_WIDTH = 595.28;

const ascii = (s: string) => new TextEncoder().encode(s);
const num = (n: number) => (Math.round(n * 100) / 100).toString();

export function jpegPdf(pages: readonly JpegPage[]): Uint8Array {
  if (pages.length === 0) throw new Error('Nessuna pagina');
  for (const p of pages)
    if (!(p.width > 0 && p.height > 0) || p.jpeg[0] !== 0xff || p.jpeg[1] !== 0xd8)
      throw new Error('Una pagina non è una foto JPEG');
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Uint8Array) => {
    parts.push(b);
    size += b.length;
  };
  const object = (n: number, ...body: Uint8Array[]) => {
    offsets[n] = size;
    push(ascii(`${n} 0 obj\n`));
    for (const b of body) push(b);
    push(ascii('\nendobj\n'));
  };
  // L'intestazione, con una riga di byte alti: chi legge sa che il file è binario.
  push(ascii('%PDF-1.4\n%'));
  push(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const pageObject = (i: number) => 3 + i * 3;
  object(1, ascii('<< /Type /Catalog /Pages 2 0 R >>'));
  object(
    2,
    ascii(
      `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObject(i)} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    ),
  );
  pages.forEach((p, i) => {
    const w = A4_WIDTH;
    const h = (A4_WIDTH * p.height) / p.width;
    const [page, image, contents] = [pageObject(i), pageObject(i) + 1, pageObject(i) + 2];
    object(
      page,
      ascii(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(w)} ${num(h)}] ` +
          `/Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${contents} 0 R >>`,
      ),
    );
    object(
      image,
      ascii(
        `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      ),
      p.jpeg,
      ascii('\nendstream'),
    );
    const draw = ascii(`q ${num(w)} 0 0 ${num(h)} 0 0 cm /Im0 Do Q`);
    object(contents, ascii(`<< /Length ${draw.length} >>\nstream\n`), draw, ascii('\nendstream'));
  });
  const count = 3 + pages.length * 3;
  const xref = size;
  // Ogni riga della tabella è lunga 20 byte, con lo spazio prima dell'a capo.
  push(
    ascii(
      `xref\n0 ${count}\n0000000000 65535 f \n` +
        offsets
          .slice(1)
          .map((o) => `${o.toString().padStart(10, '0')} 00000 n \n`)
          .join('') +
        `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
    ),
  );
  const out = new Uint8Array(size);
  let at = 0;
  for (const b of parts) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}
