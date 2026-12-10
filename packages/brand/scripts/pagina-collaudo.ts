import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderCollaudoPage } from './collaudo';

/**
 * Rifà la pagina del collaudo da `docs/collaudo.md` (D262), in `--uscita DIR/index.html`, da
 * pubblicare sulla pagina che c'è già: gli esiti restano nel suo database.
 */
const args = process.argv.slice(2);
const i = args.indexOf('--uscita');
const out = i >= 0 ? args[i + 1] : undefined;
if (!out) {
  console.error('Uso: pnpm --filter @mmg/brand collaudo:pagina -- --uscita DIR');
  process.exit(2);
}
const repoRoot = join(import.meta.dirname, '..', '..', '..');
const dir = resolve(process.env.INIT_CWD ?? process.cwd(), out);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'index.html'), renderCollaudoPage(repoRoot));
console.log(`Scritto ${join(dir, 'index.html')}`);
