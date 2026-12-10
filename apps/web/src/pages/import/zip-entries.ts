/**
 * Le voci di un archivio ZIP lette dal file scelto, senza caricarlo tutto (D441): si leggono la
 * fine dell'archivio e la directory centrale, poi di ogni voce solo i byte che servono. Così la
 * pagina apre anche uno ZIP di molti GB, come l'esportazione in ZIP di un archivio grande.
 * Riconosce le estensioni ZIP64 (APPNOTE 6.3.10, 4.3.14 e 4.5.3), che il programma usa oltre
 * 4 GiB o 65.535 voci.
 */
export interface ZipItem {
  name: string;
  /** 0: così com'è; 8: compressa (deflate). */
  method: number;
  compressedSize: number;
  size: number;
  /** Posizione dell'intestazione locale. */
  offset: number;
}

export class ZipUnreadable extends Error {}

const SIG_END = 0x06054b50;
const SIG_END64 = 0x06064b50;
const SIG_LOCATOR64 = 0x07064b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const MAX32 = 0xffffffff;

async function view(file: Blob, start: number, end: number): Promise<DataView> {
  if (start < 0 || end > file.size || end < start)
    throw new ZipUnreadable('Lo ZIP non è completo.');
  return new DataView(await file.slice(start, end).arrayBuffer());
}

const u64 = (v: DataView, at: number) => {
  const n = v.getBigUint64(at, true);
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw new ZipUnreadable('Lo ZIP non è valido.');
  return Number(n);
};

/** Le voci dello ZIP per nome; null se il file non è uno ZIP. */
export async function zipEntries(file: Blob): Promise<Map<string, ZipItem> | null> {
  if (file.size < 22) return null;
  // La fine dell'archivio è negli ultimi 22 byte, più un commento di al massimo 65.535.
  const tailStart = Math.max(0, file.size - 22 - 0xffff);
  const tail = await view(file, tailStart, file.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== SIG_END) e--;
  if (e < 0) return null;
  let count = tail.getUint16(e + 10, true);
  let size = tail.getUint32(e + 12, true);
  let start = tail.getUint32(e + 16, true);
  if (e >= 20 && tail.getUint32(e - 20, true) === SIG_LOCATOR64) {
    const at = u64(tail, e - 12);
    const end64 = await view(file, at, at + 56);
    if (end64.getUint32(0, true) !== SIG_END64) throw new ZipUnreadable('Lo ZIP non è valido.');
    count = u64(end64, 32);
    size = u64(end64, 40);
    start = u64(end64, 48);
  }
  const central = await view(file, start, start + size);
  const decoder = new TextDecoder();
  const items = new Map<string, ZipItem>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > central.byteLength || central.getUint32(p, true) !== SIG_CENTRAL)
      throw new ZipUnreadable('Lo ZIP non è valido.');
    const method = central.getUint16(p + 10, true);
    let compressedSize = central.getUint32(p + 20, true);
    let uncompressed = central.getUint32(p + 24, true);
    const nameLength = central.getUint16(p + 28, true);
    const extraLength = central.getUint16(p + 30, true);
    const commentLength = central.getUint16(p + 32, true);
    let offset = central.getUint32(p + 42, true);
    const nameStart = p + 46;
    if (nameStart + nameLength + extraLength > central.byteLength)
      throw new ZipUnreadable('Lo ZIP non è valido.');
    const name = decoder.decode(
      new Uint8Array(central.buffer, central.byteOffset + nameStart, nameLength),
    );
    // Nel campo esteso ZIP64 ci sono, in quest'ordine, solo i valori che valgono 0xFFFFFFFF.
    let x = nameStart + nameLength;
    const extraEnd = x + extraLength;
    while (x + 4 <= extraEnd) {
      const id = central.getUint16(x, true);
      const length = central.getUint16(x + 2, true);
      if (id === 0x0001) {
        let q = x + 4;
        const next = () => {
          if (q + 8 > x + 4 + length) throw new ZipUnreadable('Lo ZIP non è valido.');
          const v = u64(central, q);
          q += 8;
          return v;
        };
        if (uncompressed === MAX32) uncompressed = next();
        if (compressedSize === MAX32) compressedSize = next();
        if (offset === MAX32) offset = next();
      }
      x += 4 + length;
    }
    items.set(name, { name, method, compressedSize, size: uncompressed, offset });
    p = extraEnd + commentLength;
  }
  return items;
}

/** Il contenuto di una voce non compressa, come pezzo del file scelto. */
export async function storedEntry(file: Blob, item: ZipItem): Promise<Blob> {
  if (item.method !== 0 || item.compressedSize !== item.size)
    throw new ZipUnreadable(`Nello ZIP «${item.name.slice(0, 80)}» è compresso: non si legge.`);
  const local = await view(file, item.offset, item.offset + 30);
  if (local.getUint32(0, true) !== SIG_LOCAL) throw new ZipUnreadable('Lo ZIP non è valido.');
  const start = item.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  if (start + item.size > file.size) throw new ZipUnreadable('Lo ZIP non è completo.');
  return file.slice(start, start + item.size);
}
