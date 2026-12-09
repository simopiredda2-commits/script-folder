// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * I testi che vedono medico e segreteria non citano le decisioni del progetto («(D212)»): sono
 * per chi sviluppa, non per chi lavora (D239). Si guardano le stringhe dell'interfaccia e del
 * servizio, che arrivano nella pagina come messaggi, e quelle dei pacchetti, che arrivano nella
 * pagina attraverso il servizio: testi di stampa e dell'importazione, manifesti delle regioni,
 * messaggi delle integrazioni (D323). I commenti no, e nemmeno prove, script e dati: le fonti delle
 * regole, che sono dati, le controlla la prova delle regole.
 */
const ROOT = join(import.meta.dirname, '..', '..', '..');

/** Le cartelle dei pacchetti delle regioni, una per regione (D288), senza il nucleo. */
const regionDirs = readdirSync(join(ROOT, 'packages/regions'), { withFileTypes: true })
  .filter((e) => e.isDirectory() && !['node_modules', 'src', 'test', 'scripts'].includes(e.name))
  .map((e) => `packages/regions/${e.name}`);

const DIRS = [
  'apps/web/src',
  'apps/api/src',
  'packages/domain/src',
  'packages/rules/src',
  'packages/reference/src',
  'packages/integrations/src',
  'packages/regions/src',
  ...regionDirs,
];

/** Cartelle che non arrivano nella pagina: prove, dati (letti da altre prove), dipendenze. */
const SKIP = new Set(['node_modules', 'test', 'data']);

const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? SKIP.has(e.name)
        ? []
        : listFiles(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );

/** Il codice senza commenti: blocchi, JSX e righe. Una «//» dentro un indirizzo taglia e basta. */
const withoutComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/**
 * Un codice di decisione: «D» e da una a tre cifre, come parola a sé. Lo trova fra parentesi
 * («(D212)», «(D197–D200)», «(DM 23/10/2025, D285)») e nel testo («la regola di D152»); non trova
 * gli atti («D.D. n. 710 del 2026», «D.Lgs. 502/1992»).
 */
const DECISION_CODE = /\bD\d{1,3}\b/;

/**
 * I modelli della scheda di morte dell'ISTAT, «D4» e «D4bis», non sono decisioni: «D4» si toglie
 * prima della ricerca, ma solo dove è il modello: il valore fra apici ('D4'), la chiave di una
 * tabella per modello (D4: …) e il nome dopo «modello» o «ISTAT». «D4bis» non è una parola «D4».
 * Una decisione D4 citata altrove, «(D4)» o «la regola di D4», si trova lo stesso.
 */
const ISTAT_FORM = /(['"`])D4\1|^\s*D4:|\b(?:[Mm]odello|ISTAT) D4\b/gm;

export const decisionCodes = (text: string) =>
  withoutComments(text)
    .replace(ISTAT_FORM, '')
    .split('\n')
    .filter((line) => DECISION_CODE.test(line));

describe('testi senza i codici delle decisioni', () => {
  it('nessun codice di decisione nelle stringhe dell’interfaccia, del servizio e dei pacchetti', () => {
    expect(regionDirs.length).toBeGreaterThan(0);
    const found = DIRS.flatMap((d) => listFiles(join(ROOT, d))).flatMap((f) =>
      decisionCodes(readFileSync(f, 'utf8')).map((l) => `${relative(ROOT, f)}: ${l.trim()}`),
    );
    expect(found, found.join('\n')).toEqual([]);
  });

  it('la ricerca li trova davvero, e lascia stare i commenti e gli atti', () => {
    expect(decisionCodes("const a = 'come si manda (D212).';")).toHaveLength(1);
    expect(decisionCodes('<p>Testo (D88)</p>')).toHaveLength(1);
    expect(decisionCodes("what: 'Anagrafe: nuovi assistiti (D197–D200)',")).toHaveLength(1);
    expect(
      decisionCodes("what: 'Tabelle RAO (DM 23/10/2025 e D.Lgs. 502/1992, D285)',"),
    ).toHaveLength(1);
    expect(decisionCodes('`visite secondo la regola di D152: ${n}`,')).toHaveLength(1);
    expect(decisionCodes('// nota (D212)\n/* blocco (D88) */\n{/* jsx (D1) */}')).toEqual([]);
    expect(
      decisionCodes("what: 'Validità della ricetta (D.D. n. 710 del 2026, punto 4)',"),
    ).toEqual([]);
    expect(decisionCodes("what: 'Fonte (D.Lgs. 502/1992)',")).toEqual([]);
  });

  it('i modelli dell’ISTAT D4 e D4bis non sono decisioni; una decisione D4 sì', () => {
    for (const line of [
      "export const DEATH_FORMS = ['D4', 'D4bis'] as const;",
      '{f === "D4" && (',
      "  D4: ['anni', 'mesi', 'giorni'],",
      "  D4: 'ISTAT modello D4: scheda di morte oltre il 1° anno di vita',",
      "'Il modello D4 o D4bis si sceglie con la data di nascita e quella del decesso.'",
      "'Modelli dell’ISTAT D4 e D4bis, edizione 2026'",
      '`modello ${f === `D4` ? `D4` : `D4bis`}`',
    ])
      expect(decisionCodes(line), line).toEqual([]);
    for (const line of [
      "what: 'Scheda di morte (D4)',",
      "'Il modello D4 (D4) o D4bis'",
      "'la regola di D4'",
      "  label: 'D4: la regola',",
      "'D4 o D4bis'",
    ])
      expect(decisionCodes(line), line).toHaveLength(1);
  });
});
