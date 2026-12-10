import { deflateSync } from 'fflate';

/**
 * Archivio ZIP scritto una voce per volta (D441): chi lo manda non tiene mai in memoria l'archivio
 * intero, ma solo la voce che sta scrivendo. Ogni voce ha il contenuto già pronto, quindi
 * dimensione e CRC-32 stanno nell'intestazione locale, senza il «data descriptor» che alcuni
 * programmi leggono male. Le voci sono così come sono («stored»: i file degli allegati, già
 * compressi, e i dati in JSON che la pagina dell'importazione legge senza decomprimere) o
 * compresse («deflate»: i CSV e i testi).
 *
 * Oltre 4 GiB di archivio o 65.535 voci servono le estensioni ZIP64 (APPNOTE 6.3.10, 4.3.14 e
 * 4.5.3): la posizione della voce nella directory centrale e la fine dell'archivio a 64 bit. Una
 * voce sola resta sotto i 4 GiB: un file degli allegati è al massimo di 20 MB, e un testo più
 * grande di 4 GiB non entrerebbe comunque in memoria.
 *
 * Il codice è nostro e senza dipendenze di Node, come fflate per la compressione: gira anche
 * nella dimostrazione nel browser (D221).
 */

const MAX16 = 0xffff;
const MAX32 = 0xffffffff;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 dello ZIP (polinomio 0xEDB88320, come in zlib); `crc` continua quello di prima. */
export function crc32(data: Uint8Array, crc = 0): number {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Data e ora nel formato MS-DOS dello ZIP, nell'ora locale del servizio (TZ=Europe/Rome). */
function dosDateTime(when: Date): { time: number; date: number } {
  const year = Math.min(Math.max(when.getFullYear(), 1980), 2107);
  return {
    time: (when.getHours() << 11) | (when.getMinutes() << 5) | Math.floor(when.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(),
  };
}

export interface ZipEntry {
  /** Percorso nell'archivio, in UTF-8 (bit 11 dei flag). */
  name: string;
  /** Il contenuto, anche in più pezzi (solo per una voce non compressa). */
  data: Uint8Array | Uint8Array[];
  /** Compressa con deflate; altrimenti così com'è. */
  compress: boolean;
}

const encoder = new TextEncoder();

/**
 * Lo ZIP una voce per volta: `entry` dà i byte della voce, `end` quelli della directory centrale
 * e della fine. `zip64` sempre, solo per le prove: un archivio vero lo usa quando serve.
 */
export class ZipWriter {
  private offset = 0;
  private count = 0;
  private readonly central: Uint8Array[] = [];
  private readonly stamp: { time: number; date: number };

  constructor(
    when: Date,
    private readonly forceZip64 = false,
  ) {
    this.stamp = dosDateTime(when);
  }

  entry({ name, data, compress }: ZipEntry): Uint8Array[] {
    const nameBytes = encoder.encode(name);
    if (nameBytes.length > MAX16) throw new Error(`Nome troppo lungo per lo ZIP: ${name}`);
    const pieces = Array.isArray(data) ? data : [data];
    if (compress && pieces.length !== 1) throw new Error(`Voce compressa in più pezzi: ${name}`);
    const body = compress ? [deflateSync(pieces[0]!, { level: 6 })] : pieces;
    const size = pieces.reduce((n, d) => n + d.length, 0);
    const stored = body.reduce((n, d) => n + d.length, 0);
    if (size >= MAX32 || stored >= MAX32) throw new Error(`Voce troppo grande per lo ZIP: ${name}`);
    const crc = pieces.reduce((c, d) => crc32(d, c), 0);
    const method = compress ? 8 : 0;
    const { time, date } = this.stamp;

    const local = new Uint8Array(30 + nameBytes.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, 0x0800, true);
    l.setUint16(8, method, true);
    l.setUint16(10, time, true);
    l.setUint16(12, date, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, stored, true);
    l.setUint32(22, size, true);
    l.setUint16(26, nameBytes.length, true);
    l.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    // Nella directory centrale, una posizione oltre i 4 GiB va nel campo esteso ZIP64 (0x0001).
    const far = this.forceZip64 || this.offset >= MAX32;
    const extra = far ? 12 : 0;
    const record = new Uint8Array(46 + nameBytes.length + extra);
    const c = new DataView(record.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 45, true);
    c.setUint16(6, far ? 45 : 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, method, true);
    c.setUint16(12, time, true);
    c.setUint16(14, date, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, stored, true);
    c.setUint32(24, size, true);
    c.setUint16(28, nameBytes.length, true);
    c.setUint16(30, extra, true);
    c.setUint32(42, far ? MAX32 : this.offset, true);
    record.set(nameBytes, 46);
    if (far) {
      const at = 46 + nameBytes.length;
      c.setUint16(at, 0x0001, true);
      c.setUint16(at + 2, 8, true);
      c.setBigUint64(at + 4, BigInt(this.offset), true);
    }
    this.central.push(record);
    this.count++;
    this.offset += local.length + stored;
    return [local, ...body];
  }

  end(): Uint8Array[] {
    const start = this.offset;
    const size = this.central.reduce((n, r) => n + r.length, 0);
    const out = [...this.central];
    const zip64 = this.forceZip64 || this.count >= MAX16 || start >= MAX32 || size >= MAX32;
    if (zip64) {
      // Fine della directory centrale ZIP64 e il suo localizzatore.
      const record = new Uint8Array(56);
      const r = new DataView(record.buffer);
      r.setUint32(0, 0x06064b50, true);
      r.setBigUint64(4, 44n, true);
      r.setUint16(12, 45, true);
      r.setUint16(14, 45, true);
      r.setBigUint64(24, BigInt(this.count), true);
      r.setBigUint64(32, BigInt(this.count), true);
      r.setBigUint64(40, BigInt(size), true);
      r.setBigUint64(48, BigInt(start), true);
      const locator = new Uint8Array(20);
      const p = new DataView(locator.buffer);
      p.setUint32(0, 0x07064b50, true);
      p.setBigUint64(8, BigInt(start + size), true);
      p.setUint32(16, 1, true);
      out.push(record, locator);
    }
    const tail = new Uint8Array(22);
    const e = new DataView(tail.buffer);
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, zip64 ? MAX16 : this.count, true);
    e.setUint16(10, zip64 ? MAX16 : this.count, true);
    e.setUint32(12, zip64 ? MAX32 : size, true);
    e.setUint32(16, zip64 ? MAX32 : start, true);
    out.push(tail);
    return out;
  }
}
