import { describe, expect, it } from 'vitest';
import { jpegPdf } from '../src/jpeg-pdf';

/** Una «foto» basta che cominci come un JPEG: il PDF la porta com'è, senza leggerla. */
const photo = (n: number) =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array(n).fill(7), 0xff, 0xd9]);
const text = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

describe('PDF fatto di foto JPEG (D418)', () => {
  const pdf = jpegPdf([
    { jpeg: photo(40), width: 1500, height: 2000 },
    { jpeg: photo(10), width: 2000, height: 1000 },
  ]);
  const s = text(pdf);

  it('ha intestazione, fine e una pagina per foto, larga come un A4', () => {
    expect(s.startsWith('%PDF-1.4\n%')).toBe(true);
    expect(s.endsWith('%%EOF\n')).toBe(true);
    expect(s).toContain('/Type /Pages /Kids [3 0 R 6 0 R] /Count 2');
    expect(s).toContain('/MediaBox [0 0 595.28 793.71]');
    expect(s).toContain('/MediaBox [0 0 595.28 297.64]');
    expect(s).toContain('/Width 1500 /Height 2000 /ColorSpace /DeviceRGB');
    expect(s).toContain('/Filter /DCTDecode /Length 46');
  });

  it('la tabella dei riferimenti porta a ogni oggetto, e startxref alla tabella', () => {
    const start = Number(/startxref\n(\d+)\n/.exec(s)![1]);
    expect(s.slice(start, start + 5)).toBe('xref\n');
    const rows = s
      .slice(start)
      .split('\n')
      .slice(3, 3 + 8);
    expect(rows).toHaveLength(8);
    rows.forEach((row, i) => {
      expect(row).toMatch(/^\d{10} 00000 n $/);
      const at = Number(row.slice(0, 10));
      expect(s.slice(at, at + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
    expect(s).toContain('trailer\n<< /Size 9 /Root 1 0 R >>');
  });

  it('le foto entrano com’erano, byte per byte', () => {
    const at = s.indexOf('stream\n', s.indexOf('/Width 2000')) + 'stream\n'.length;
    expect(Array.from(pdf.subarray(at, at + 16))).toEqual(Array.from(photo(10)));
  });

  it('senza pagine o con una pagina che non è un JPEG non si fa', () => {
    expect(() => jpegPdf([])).toThrow('Nessuna pagina');
    expect(() => jpegPdf([{ jpeg: new Uint8Array([0x89, 0x50]), width: 1, height: 1 }])).toThrow(
      'non è una foto JPEG',
    );
  });
});
