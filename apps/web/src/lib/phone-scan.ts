import type { JpegPage } from '@mmg/domain/jpeg-pdf';

/**
 * Le foto del telefono come pagine del PDF, nel browser (D377, D418). Ogni foto si riduce con il
 * lato lungo a 2000 pixel (su un A4 sono circa 240 punti per pollice: si legge e pesa poco), su fondo
 * bianco, in JPEG. La foto resta intera: niente correzione della prospettiva né ritaglio. Il browser
 * la gira da sé secondo l'orientamento scritto dalla fotocamera.
 */

/** Il lato lungo della pagina, in pixel. */
export const PAGE_LONG_SIDE = 2000;
/** La qualità del JPEG della pagina. */
export const PAGE_QUALITY = 0.85;

const UNREADABLE = 'La foto non si legge: scattala di nuovo';
const NOT_READY = 'Il telefono non riesce a preparare la pagina';

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(UNREADABLE));
    };
    img.src = url;
  });
}

/** Una foto (JPEG o PNG) come pagina: ridotta, su fondo bianco, in JPEG. */
export async function photoPage(file: Blob): Promise<JpegPage> {
  const img = await loadImage(file);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) throw new Error(UNREADABLE);
  const scale = Math.min(1, PAGE_LONG_SIDE / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale));
  const height = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(NOT_READY);
  // Il fondo bianco: le parti trasparenti di un PNG nel JPEG diventerebbero nere.
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', PAGE_QUALITY),
  );
  if (!blob) throw new Error(NOT_READY);
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width, height };
}

/** I byte in base64, a pezzi: un documento di molte pagine non sta in una chiamata sola. */
export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
