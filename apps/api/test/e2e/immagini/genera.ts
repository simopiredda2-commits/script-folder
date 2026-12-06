/**
 * Disegna la «scansione» del referto inventato per la prova nel browser della lettura (D370):
 *
 *   pnpm --filter @mmg/api exec tsx test/e2e/immagini/genera.ts
 *
 * La pagina è quella che un laboratorio inventato stamperebbe, con dati inventati; Chromium la
 * disegna e la fotografa una volta sola. La prova usa sempre questo file: una fotografia fatta a
 * ogni giro cambia di qualche punto da una macchina all'altra, e il riconoscimento del testo con lei
 * (CI, giro 901). Dopo averla rifatta si aggiorna l'impronta in SHA256SUMS.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { SCAN_HEADER, SCAN_ROWS, SCAN_TITLES } from './referto-scansione';

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1000, height: 700 },
  deviceScaleFactor: 2,
});
await page.setContent(
  `<!doctype html><html lang="it"><head><meta charset="utf-8"><style>
  body { font-family: sans-serif; font-size: 22px; margin: 60px; color: #000; background: #fff; }
  table { border-collapse: collapse; margin-top: 30px; }
  th, td { text-align: left; padding: 8px 40px 8px 0; }
</style></head><body>${SCAN_HEADER.map((l) => `<p>${l}</p>`).join('')}<table><tr>${SCAN_TITLES.map(
    (h) => `<th>${h}</th>`,
  ).join('')}</tr>${SCAN_ROWS.map(
    ([n, v, u, lo, hi]) => `<tr><td>${n}</td><td>${v}</td><td>${u}</td><td>${lo} - ${hi}</td></tr>`,
  ).join('')}</table></body></html>`,
);
const png = await page.screenshot({ type: 'png', fullPage: true });
await browser.close();
const file = join(import.meta.dirname, 'referto-scansione.png');
writeFileSync(file, png);
console.log(`${createHash('sha256').update(png).digest('hex')}  referto-scansione.png`);
