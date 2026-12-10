import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PRODUCT_NAME, PRODUCT_SIGNATURE } from '../brand';

/**
 * Pagina del collaudo (D262) fatta da `docs/collaudo.md`: le parti, le voci con chi, dove, che
 * cosa guardare e quando, e gli esiti salvati nella pagina pubblicata. Il documento resta la
 * fonte; la pagina si rifà da qui a ogni blocco, senza riscriverla a mano.
 */

export interface CollaudoParte {
  n: number;
  titolo: string;
  intro: string;
}

export interface CollaudoVoce {
  id: string;
  parte: number;
  titolo: string;
  chi: string;
  dove: string;
  cosa: string;
  quando?: string;
  /** «dopo»: tutta dopo l'integrazione con i servizi veri; «parte»: adesso, e in parte dopo. */
  quandoTipo?: 'parte' | 'dopo';
  /** Per il filtro «Chi». */
  perChi: Array<'dottoressa' | 'simone' | 'claude'>;
}

const REPO_BLOB = 'https://github.com/simopiredda2-commits/script-folder/blob/main/';
const DEMO = 'https://claude.ai/artifact/Md4KFYrVagjLdnNewSMzCQ';

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const link = (href: string, inner: string) =>
  `<a href="${href}" target="_blank" rel="noreferrer">${inner}</a>`;

/** Il markdown di una riga: codice, grassetto, collegamenti; i documenti del repository portano su GitHub. */
export function inlineHtml(md: string): string {
  return md
    .split(/(`[^`]+`)/)
    .map((part) => {
      if (part.startsWith('`') && part.endsWith('`') && part.length > 1) {
        const code = escapeHtml(part.slice(1, -1));
        return /^docs\/[\w./-]+$/.test(part.slice(1, -1))
          ? link(REPO_BLOB + part.slice(1, -1), `<code>${code}</code>`)
          : `<code>${code}</code>`;
      }
      return escapeHtml(part)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, (_m, t: string, u: string) => link(u, t))
        .replace(
          /(^|[\s(])(https:\/\/[^\s)<]+?)([.,;:]?)(?=$|[\s)<])/g,
          (_m, pre: string, u: string, post: string) => `${pre}${link(u, u)}${post}`,
        );
    })
    .join('');
}

const FIELDS = {
  Chi: 'chi',
  Dove: 'dove',
  'Che cosa guardare': 'cosa',
  Quando: 'quando',
} as const;

type Campo = 'chi' | 'dove' | 'cosa' | 'quando';
/** Un campo: le sue righe, in ordine; quelle rientrate sono i punti di un elenco. */
type Righe = Array<{ punto: boolean; md: string }>;

function campoHtml(righe: Righe): string {
  let html = '';
  let inElenco = false;
  for (const [i, r] of righe.entries()) {
    if (r.punto && !inElenco) html += '<ul>';
    if (!r.punto && inElenco) html += '</ul>';
    inElenco = r.punto;
    if (r.punto) html += `<li>${inlineHtml(r.md)}</li>`;
    else if (r.md) html += (i > 0 && !righe[i - 1]!.punto && html ? '<br>' : '') + inlineHtml(r.md);
  }
  return inElenco ? html + '</ul>' : html;
}

const testo = (righe: Righe | undefined) => (righe ?? []).map((r) => r.md).join(' ');

/** Le parti e le voci del documento; si ferma con il motivo se una voce non ha la forma attesa. */
export function parseCollaudo(md: string): { parti: CollaudoParte[]; voci: CollaudoVoce[] } {
  const parti: CollaudoParte[] = [];
  const voci: CollaudoVoce[] = [];
  let parte: CollaudoParte | null = null;
  let voce: {
    id: string;
    titolo: string;
    campi: Partial<Record<Campo, Righe>>;
    ultimo?: Campo;
  } | null = null;
  const intro: string[] = [];

  const chiudiVoce = () => {
    if (!voce || !parte) return;
    const { id, campi } = voce;
    for (const k of ['chi', 'dove', 'cosa'] as const)
      if (!testo(campi[k]).trim()) throw new Error(`Collaudo: alla voce ${id} manca «${k}»`);
    const chiFiltro = testo(campi.chi).split(':')[0]!.toLowerCase();
    const perChi = (['dottoressa', 'simone', 'claude'] as const).filter((k) =>
      chiFiltro.includes(k),
    );
    if (perChi.length === 0)
      throw new Error(`Collaudo: alla voce ${id} «Chi» non nomina nessuno del filtro`);
    const quando = testo(campi.quando).trim();
    const quandoTipo: CollaudoVoce['quandoTipo'] = /^dopo\b/.test(quando) ? 'dopo' : 'parte';
    voci.push({
      id,
      parte: parte.n,
      titolo: voce.titolo,
      chi: campoHtml(campi.chi!),
      dove: campoHtml(campi.dove!),
      cosa: campoHtml(campi.cosa!),
      ...(quando ? { quando: campoHtml(campi.quando!), quandoTipo } : {}),
      perChi: [...perChi],
    });
    voce = null;
  };
  const chiudiIntro = () => {
    if (parte && intro.length) parte.intro = intro.map(inlineHtml).join('<br>');
    intro.length = 0;
  };

  for (const line of md.split('\n')) {
    const p = /^## Parte (\d+) · (.+)$/.exec(line);
    const v = /^### ([A-Z]+\d+) · (.+)$/.exec(line);
    if (p) {
      chiudiVoce();
      chiudiIntro();
      parte = { n: Number(p[1]), titolo: p[2]!.trim(), intro: '' };
      parti.push(parte);
    } else if (line.startsWith('## ')) {
      chiudiVoce();
      chiudiIntro();
      parte = null;
    } else if (v) {
      if (!parte) throw new Error(`Collaudo: la voce ${v[1]} è fuori da una parte`);
      chiudiVoce();
      chiudiIntro();
      voce = { id: v[1]!, titolo: v[2]!.trim(), campi: {} };
    } else if (voce) {
      const campo = /^- \*\*(.+?)\*\*:(?: (.*))?$/.exec(line);
      const key = campo && FIELDS[campo[1] as keyof typeof FIELDS];
      const punto = /^ {2,}- (.+)$/.exec(line);
      const altro = /^- (.+)$/.exec(line);
      if (campo && key) {
        if (voce.campi[key])
          throw new Error(`Collaudo: alla voce ${voce.id} il campo «${campo[1]}» è due volte`);
        voce.campi[key] = [{ punto: false, md: (campo[2] ?? '').trim() }];
        voce.ultimo = key;
      } else if ((punto || altro) && voce.ultimo) {
        // I punti rientrati e le righe in più (per esempio la condizione clinica della G6) vanno
        // nel campo sopra.
        voce.campi[voce.ultimo]!.push({ punto: Boolean(punto), md: (punto ?? altro)![1]!.trim() });
      } else if (line.trim()) {
        throw new Error(
          `Collaudo: alla voce ${voce.id} una riga non è un campo: ${line.slice(0, 60)}`,
        );
      }
    } else if (parte && line.trim()) {
      intro.push(line.trim());
    }
  }
  chiudiVoce();
  chiudiIntro();
  const ids = new Set<string>();
  for (const x of voci) {
    if (ids.has(x.id)) throw new Error(`Collaudo: la voce ${x.id} è due volte`);
    ids.add(x.id);
  }
  return { parti, voci };
}

const require = createRequire(import.meta.url);
const font = (pkg: string, file: string) =>
  readFileSync(require.resolve(`@fontsource/${pkg}/files/${file}`)).toString('base64');

function fontFaces(): string {
  const faces: Array<[string, number, string, string]> = [
    [
      'Special Gothic Expanded One',
      400,
      'special-gothic-expanded-one',
      'special-gothic-expanded-one-latin-400-normal.woff2',
    ],
    ['IBM Plex Sans', 400, 'ibm-plex-sans', 'ibm-plex-sans-latin-400-normal.woff2'],
    ['IBM Plex Sans', 600, 'ibm-plex-sans', 'ibm-plex-sans-latin-600-normal.woff2'],
    ['IBM Plex Mono', 400, 'ibm-plex-mono', 'ibm-plex-mono-latin-400-normal.woff2'],
  ];
  return faces
    .map(
      ([family, weight, pkg, file]) =>
        `@font-face { font-family: '${family}'; font-weight: ${weight}; font-display: swap;\n` +
        `  src: url(data:font/woff2;base64,${font(pkg, file)}) format('woff2'); }`,
    )
    .join('\n');
}

function segno(repoRoot: string, file: string): string {
  return readFileSync(join(repoRoot, 'packages', 'brand', 'assets', 'logo', file), 'utf8')
    .trim()
    .replace('<svg ', `<svg role="img" aria-label="Segno di ${PRODUCT_NAME}" `);
}

/** La pagina intera, con i caratteri dentro: nessuna risorsa da fuori (regola 8). */
export function renderCollaudoPage(repoRoot: string): string {
  const doc = readFileSync(join(repoRoot, 'docs', 'collaudo.md'), 'utf8');
  const { parti, voci } = parseCollaudo(doc);
  // Che cosa vuol dire «Quando» lo dice il documento: qui il nucleo non nomina i servizi della
  // regione (D292).
  const quando = /^\*\*Quando\.\*\* (.+)$/m.exec(doc);
  if (!quando) throw new Error('Collaudo: nel documento manca il paragrafo «Quando.»');
  const quandoIntro = inlineHtml(quando[1]!.trim());
  const dati = JSON.stringify({ parti, voci }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="claude:viewport-fit-sides" content="cover">
<title>Collaudo di ${PRODUCT_NAME}</title>
<meta name="claude:search" content="Pagina del collaudo finale di una cartella clinica in cloud per il medico di medicina generale: le voci da provare, in cinque parti, ognuna con chi la prova, dove e che cosa guardare. Per ogni voce si segna «Va bene», «Da correggere» o «Non ancora», con una nota; gli esiti si salvano e li vede chi apre la pagina. È una lista di controllo, una checklist di collaudo.">
<style>:root{box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}html{scroll-padding-top:env(safe-area-inset-top,0px)}body{margin:0}img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}</style>
<style>
${fontFaces()}
${CSS}
</style>
</head>
<body>
<div class="colonna">
  <header class="testata">
    <div class="marchio"><span class="segno-chiaro">${segno(repoRoot, 'segno.svg')}</span><span class="segno-scuro">${segno(repoRoot, 'segno-su-scuro.svg')}</span>${PRODUCT_NAME} · collaudo finale</div>
    <h1>Collaudo di ${PRODUCT_NAME}</h1>
    <p class="sottotitolo">Le ${voci.length} verifiche che restano prima di usare il programma con pazienti veri: nella dimostrazione, sui contenuti, con i consulenti e con gli enti.</p>
  </header>

  <section class="istruzioni" aria-labelledby="come">
    <h2 id="come">Come si usa</h2>
    <ul>
      <li>Per ogni voce si sceglie l'esito: <strong>Va bene</strong>, <strong>Da correggere</strong> (scrivendo nella nota che cosa non va) o <strong>Non ancora</strong> (scrivendo che cosa manca).</li>
      <li>Gli esiti si salvano subito e li vede chiunque apra questa pagina. Claude li rilegge: ogni «Da correggere» diventa una correzione, con la sua prova.</li>
      <li>Si prova nella dimostrazione, con pazienti inventati: utenti e password sono nel suo riquadro «Dimostrazione». Non scrivere dati di persone vere, nemmeno nelle note.</li>
      <li>${quandoIntro} Il filtro «Quando» le separa.</li>
    </ul>
    <div class="azioni">
      <a class="pulsante primario" href="${DEMO}" target="_blank" rel="noreferrer">Apri la dimostrazione</a>
      <a class="pulsante" href="${REPO_BLOB}docs/collaudo.md" target="_blank" rel="noreferrer">Il documento del collaudo</a>
    </div>
  </section>

  <section class="riepilogo" aria-label="Riepilogo e filtri">
    <div class="conteggi" id="conteggi" aria-live="polite"></div>
    <div class="filtri">
      <label for="filtro-chi">Chi
        <select id="filtro-chi">
          <option value="tutti">Tutti</option>
          <option value="dottoressa">La dottoressa</option>
          <option value="simone">Simone</option>
          <option value="claude">Claude</option>
        </select>
      </label>
      <label for="filtro-quando">Quando
        <select id="filtro-quando">
          <option value="tutti">Tutte</option>
          <option value="adesso">Adesso</option>
          <option value="dopo">Dopo l'integrazione</option>
        </select>
      </label>
      <label for="filtro-stato">Esito
        <select id="filtro-stato">
          <option value="tutti">Tutti</option>
          <option value="da-fare">Da fare</option>
          <option value="da-correggere">Da correggere</option>
          <option value="non-ancora">Non ancora</option>
          <option value="va-bene">Va bene</option>
        </select>
      </label>
      <span class="stato-dati" id="stato-dati" role="status">Carico gli esiti…</span>
    </div>
  </section>

  <main id="parti" class="colonna" style="gap: 36px"></main>
  <p class="vuoto" id="vuoto" hidden>Nessuna voce con questi filtri.</p>

  <footer class="piede">
    <span class="firma">${PRODUCT_NAME} <small>${PRODUCT_SIGNATURE}</small></span>
    <span>Le voci vengono da <a href="${REPO_BLOB}docs/collaudo.md" target="_blank" rel="noreferrer"><code>docs/collaudo.md</code></a>; gli esiti restano qui anche quando la pagina si aggiorna.</span>
  </footer>
</div>

<script type="application/json" id="dati">${dati}</script>
<script>
${SCRIPT}
</script>
</body>
</html>
`;
}

/* Una colonna da leggere e spuntare: testata, istruzioni, riepilogo con i filtri che resta in
   vista, poi le parti con le voci. Colori dell'interfaccia del programma (blu di SCRIPT, giallo
   solo come fondo dei contatori, stati con simbolo e parola). */
const CSS = String.raw`:root {
  --bg: #F5F6FA;
  --surface: #FFFFFF;
  --surface-2: #ECEEF5;
  --fg: #0E1435;
  --muted: #4A5070;
  --border: #7A809C;
  --divider: #D5D8E5;
  --primary: #1B237A;
  --on-primary: #FFFFFF;
  --accent: #4D6BFE;
  --mark: #FFE45C;
  --on-mark: #0E1435;
  --ok: #17663A;
  --ok-bg: #E5F4EA;
  --bad: #A4161A;
  --bad-bg: #FCE9EA;
  --warn: #8A3B00;
  --warn-bg: #FFE9D6;
  --font-title: 'Special Gothic Expanded One', 'Arial Black', 'Helvetica Neue', Arial, sans-serif;
  --font-text: 'IBM Plex Sans', 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
  --font-code: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --radius: 10px;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #0B1030; --surface: #141A42; --surface-2: #1C2352; --fg: #FFFFFF; --muted: #BCC2E0;
    --border: #8A91B8; --divider: #2C3468; --primary: #8FA0FF; --on-primary: #0B1030;
    --accent: #8FA0FF; --mark: #FFE45C; --on-mark: #0E1435; --ok: #8FE0AE; --ok-bg: #0F3A24;
    --bad: #FFA3A5; --bad-bg: #4A1416; --warn: #FFBC8A; --warn-bg: #4A2607; color-scheme: dark;
  }
}
:root[data-theme="dark"] {
  --bg: #0B1030; --surface: #141A42; --surface-2: #1C2352; --fg: #FFFFFF; --muted: #BCC2E0;
  --border: #8A91B8; --divider: #2C3468; --primary: #8FA0FF; --on-primary: #0B1030;
  --accent: #8FA0FF; --mark: #FFE45C; --on-mark: #0E1435; --ok: #8FE0AE; --ok-bg: #0F3A24;
  --bad: #FFA3A5; --bad-bg: #4A1416; --warn: #FFBC8A; --warn-bg: #4A2607; color-scheme: dark;
}
body {
  background: var(--bg);
  color: var(--fg);
  font: 400 16px/1.55 var(--font-text);
  padding-left: max(16px, env(safe-area-inset-left, 0px));
  padding-right: max(16px, env(safe-area-inset-right, 0px));
  padding-block: 0 48px;
}
body::before {
  content: ""; position: fixed; inset: 0 0 auto; height: env(safe-area-inset-top, 0px);
  z-index: 10; background: var(--bg);
}
.colonna { max-width: 780px; margin: 0 auto; display: grid; gap: 28px; }
a { color: var(--primary); text-underline-offset: 2px; }
a:focus-visible, button:focus-visible, input:focus-visible + span, textarea:focus-visible,
select:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
code { font-family: var(--font-code); font-size: 0.88em; background: var(--surface-2);
  padding: 0.05em 0.35em; border-radius: 4px; overflow-wrap: anywhere; }
h1, h2 { font-family: var(--font-title); font-weight: 400; text-wrap: balance; margin: 0; }
h1 { font-size: clamp(1.7rem, 5vw, 2.4rem); line-height: 1.1; letter-spacing: 0.01em; }
h2 { font-size: 1.15rem; line-height: 1.25; letter-spacing: 0.02em; }
h3 { font-size: 1.05rem; line-height: 1.3; margin: 0; font-weight: 600; text-wrap: balance; }
p { margin: 0; max-width: 68ch; }

.testata { padding-top: 32px; display: grid; gap: 14px; }
.marchio { display: flex; align-items: center; gap: 10px; color: var(--muted);
  font: 600 0.8rem/1 var(--font-text); letter-spacing: 0.08em; text-transform: uppercase; }
.marchio svg { width: 28px; height: 28px; flex: none; }
.segno-scuro { display: none; }
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) .segno-chiaro { display: none; }
  :root:not([data-theme="light"]) .segno-scuro { display: block; }
}
:root[data-theme="dark"] .segno-chiaro { display: none; }
:root[data-theme="dark"] .segno-scuro { display: block; }
.sottotitolo { font-size: 1.05rem; color: var(--muted); }

.istruzioni { display: grid; gap: 12px; padding: 18px 20px; background: var(--surface);
  border: 1px solid var(--divider); border-radius: var(--radius); }
.istruzioni ul { margin: 0; padding-left: 1.2em; display: grid; gap: 6px; }
.azioni { display: flex; flex-wrap: wrap; gap: 10px; }
.pulsante { display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 44px; padding: 0 16px; border-radius: 8px; border: 1px solid var(--border);
  background: var(--surface); color: var(--fg); font: 600 0.95rem/1 var(--font-text);
  text-decoration: none; cursor: pointer; }
.pulsante.primario { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
.pulsante:disabled { opacity: 0.55; cursor: not-allowed; }

.riepilogo { background: var(--bg); padding-block: 10px; border-bottom: 1px solid var(--divider);
  display: grid; gap: 10px; }
/* Fisso in alto solo dove c'è spazio: sul telefono coprirebbe mezza schermata. */
@media (min-width: 700px) {
  .riepilogo { position: sticky; top: env(safe-area-inset-top, 0px); z-index: 5; }
}
.conteggi { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center;
  font-variant-numeric: tabular-nums; }
.conteggio { display: inline-flex; align-items: center; gap: 6px; font-size: 0.95rem; }
.conteggio b { display: inline-block; min-width: 1.9em; text-align: center; padding: 2px 6px;
  border-radius: 6px; background: var(--mark); color: var(--on-mark); font-weight: 600; }
.filtri { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; }
.filtri label { display: inline-flex; align-items: center; gap: 8px; font-size: 0.9rem; color: var(--muted); }
.filtri select { min-height: 40px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--border);
  background: var(--surface); color: var(--fg); font: 400 0.95rem var(--font-text); }
.stato-dati { font-size: 0.85rem; color: var(--muted); }
.stato-dati.errore { color: var(--bad); }

.parte { display: grid; gap: 14px; }
.parte > header { display: grid; gap: 6px; }
.parte .intro { color: var(--muted); }
.voci { display: grid; gap: 14px; }
.voce { background: var(--surface); border: 1px solid var(--divider); border-radius: var(--radius);
  padding: 16px 18px; display: grid; gap: 12px; min-width: 0; }
.voce-testa { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: baseline; }
.codice { font: 400 0.85rem/1 var(--font-code); padding: 4px 7px; border-radius: 6px;
  border: 1px solid var(--border); color: var(--fg); flex: none; }
.voce-testa h3 { flex: 1 1 240px; min-width: 0; }
.esito-attuale { font-size: 0.85rem; font-weight: 600; display: inline-flex; align-items: center;
  gap: 6px; padding: 3px 9px; border-radius: 999px; background: var(--surface-2); color: var(--muted); }
.esito-attuale[data-stato="va-bene"] { background: var(--ok-bg); color: var(--ok); }
.esito-attuale[data-stato="da-correggere"] { background: var(--bad-bg); color: var(--bad); }
.esito-attuale[data-stato="non-ancora"] { background: var(--warn-bg); color: var(--warn); }
dl { margin: 0; display: grid; grid-template-columns: max-content 1fr; gap: 4px 14px; }
dt { color: var(--muted); font-size: 0.85rem; letter-spacing: 0.04em; text-transform: uppercase;
  padding-top: 0.2em; }
dd { margin: 0; min-width: 0; overflow-wrap: break-word; }
dd ul { margin: 4px 0 0; padding-left: 1.2em; display: grid; gap: 2px; }
@media (max-width: 520px) { dl { grid-template-columns: 1fr; } dd { margin-bottom: 6px; } }

fieldset { border: 0; margin: 0; padding: 0; min-width: 0; display: grid; gap: 8px; }
legend { font-size: 0.85rem; color: var(--muted); letter-spacing: 0.04em; text-transform: uppercase;
  padding: 0; margin-bottom: 4px; }
.scelte { display: flex; flex-wrap: wrap; gap: 8px; }
.scelta { position: relative; }
.scelta input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.scelta > span { display: inline-flex; align-items: center; gap: 7px; min-height: 44px; padding: 0 14px;
  border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--fg);
  font-weight: 600; font-size: 0.92rem; }
.scelta .simbolo { font-family: var(--font-code); font-weight: 400; display: inline; min-height: 0; padding: 0; border: 0; background: none; }
.scelta input:checked + span { border-width: 2px; padding: 0 13px; }
.scelta input:checked + span[data-stato="da-fare"] { background: var(--surface-2); }
.scelta input:checked + span[data-stato="va-bene"] { background: var(--ok-bg); color: var(--ok); border-color: var(--ok); }
.scelta input:checked + span[data-stato="da-correggere"] { background: var(--bad-bg); color: var(--bad); border-color: var(--bad); }
.scelta input:checked + span[data-stato="non-ancora"] { background: var(--warn-bg); color: var(--warn); border-color: var(--warn); }
.scelta input:disabled + span { opacity: 0.55; }
.nota { display: grid; gap: 6px; }
.nota label { font-size: 0.85rem; color: var(--muted); letter-spacing: 0.04em; text-transform: uppercase; }
textarea { width: 100%; box-sizing: border-box; min-height: 72px; resize: vertical; padding: 10px 12px;
  border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--fg);
  font: 400 0.95rem/1.5 var(--font-text); }
.nota-azioni { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
.meta { font-size: 0.85rem; color: var(--muted); }
.meta.errore { color: var(--bad); }
.vuoto { padding: 18px; text-align: center; color: var(--muted); border: 1px dashed var(--border);
  border-radius: var(--radius); }
.piede { color: var(--muted); font-size: 0.85rem; display: grid; gap: 4px; padding-top: 8px;
  border-top: 1px solid var(--divider); }
.piede .firma { font-family: var(--font-title); letter-spacing: 0.02em; }
.piede .firma small { font-family: var(--font-text); font-size: 0.75rem; letter-spacing: 0.06em; }
@media (prefers-reduced-motion: no-preference) { .scelta > span { transition: background 120ms, border-color 120ms; } }`;

/* Gli esiti stanno nel database della pagina pubblicata, una riga per voce («esiti/<codice>»):
   restano quando la pagina si rifà, anche se una voce cambia testo. */
const SCRIPT = String.raw`(() => {
  const { parti, voci } = JSON.parse(document.getElementById('dati').textContent);
  const STATI = [
    { key: 'da-fare', label: 'Da fare', simbolo: '○' },
    { key: 'va-bene', label: 'Va bene', simbolo: '✓' },
    { key: 'da-correggere', label: 'Da correggere', simbolo: '✕' },
    { key: 'non-ancora', label: 'Non ancora', simbolo: '…' },
  ];
  const statoDi = (k) => STATI.find((s) => s.key === k) || STATI[0];
  const esiti = {};
  const viste = {};
  const catene = {};
  let db = null;
  let utente = null;
  let mioId = null;
  let scrivibile = true;
  let caricato = false;
  const statoDati = document.getElementById('stato-dati');

  const quando = (iso) => {
    try {
      return new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit',
        year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(', ', ' alle ');
    } catch { return ''; }
  };
  const chiFa = (voce) => Object.fromEntries((voce.perChi || []).map((k) => [k, true]));

  function costruisci() {
    const radice = document.getElementById('parti');
    for (const parte of parti) {
      const sezione = document.createElement('section');
      sezione.className = 'parte';
      sezione.setAttribute('aria-labelledby', 'parte-' + parte.n);
      sezione.innerHTML = '<header><h2 id="parte-' + parte.n + '"></h2><p class="intro"></p></header><div class="voci"></div>';
      sezione.querySelector('h2').textContent = 'Parte ' + parte.n + ' · ' + parte.titolo;
      sezione.querySelector('.intro').innerHTML = parte.intro;
      const elenco = sezione.querySelector('.voci');
      for (const voce of voci.filter((v) => v.parte === parte.n)) elenco.append(scheda(voce));
      radice.append(sezione);
      viste['parte-' + parte.n] = sezione;
    }
  }

  function scheda(voce) {
    const art = document.createElement('article');
    art.className = 'voce';
    art.id = voce.id;
    art.setAttribute('aria-labelledby', 'titolo-' + voce.id);
    art.innerHTML =
      '<div class="voce-testa"><span class="codice"></span><h3></h3><span class="esito-attuale"></span></div>' +
      '<dl><dt>Chi</dt><dd class="chi"></dd><dt>Dove</dt><dd class="dove"></dd><dt>Che cosa guardare</dt><dd class="cosa"></dd>' +
      (voce.quando ? '<dt>Quando</dt><dd class="quando"></dd>' : '') + '</dl>' +
      '<fieldset><legend></legend><div class="scelte"></div></fieldset>' +
      '<div class="nota"><label></label><textarea maxlength="2000"></textarea>' +
      '<div class="nota-azioni"><button type="button" class="pulsante">Salva la nota</button><span class="meta" aria-live="polite"></span></div></div>';
    art.querySelector('.codice').textContent = voce.id;
    const h3 = art.querySelector('h3');
    h3.id = 'titolo-' + voce.id;
    h3.textContent = voce.titolo;
    art.querySelector('.chi').innerHTML = voce.chi;
    art.querySelector('.dove').innerHTML = voce.dove;
    art.querySelector('.cosa').innerHTML = voce.cosa;
    if (voce.quando) art.querySelector('.quando').innerHTML = voce.quando;
    art.querySelector('legend').textContent = 'Esito di ' + voce.id;
    const scelte = art.querySelector('.scelte');
    for (const s of STATI) {
      const l = document.createElement('label');
      l.className = 'scelta';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'esito-' + voce.id;
      input.id = 'esito-' + voce.id + '-' + s.key;
      input.value = s.key;
      const span = document.createElement('span');
      span.dataset.stato = s.key;
      const simbolo = document.createElement('span');
      simbolo.className = 'simbolo';
      simbolo.setAttribute('aria-hidden', 'true');
      simbolo.textContent = s.simbolo;
      span.append(simbolo, document.createTextNode(s.label));
      l.append(input, span);
      scelte.append(l);
      input.addEventListener('change', () => { if (input.checked) salva(voce.id, { stato: s.key }); });
    }
    const area = art.querySelector('textarea');
    area.id = 'nota-' + voce.id;
    const etichetta = art.querySelector('.nota label');
    etichetta.htmlFor = area.id;
    etichetta.textContent = 'Nota su ' + voce.id;
    const bottone = art.querySelector('.nota-azioni button');
    bottone.id = 'salva-' + voce.id;
    area.addEventListener('input', () => { area.dataset.cambiata = '1'; aggiornaBottone(voce.id); });
    bottone.addEventListener('click', () => salva(voce.id, { nota: area.value.trim() }));
    viste[voce.id] = { art, area, bottone, meta: art.querySelector('.meta'), pill: art.querySelector('.esito-attuale'),
      radio: [...scelte.querySelectorAll('input')], chi: chiFa(voce) };
    return art;
  }

  function aggiornaBottone(id) {
    const v = viste[id];
    const salvata = (esiti[id] && esiti[id].nota) || '';
    v.bottone.disabled = !scrivibile || !db || !caricato || v.area.value.trim() === salvata;
  }

  async function mostra() {
    const ids = [...new Set(Object.values(esiti).map((e) => e.chi).filter(Boolean))];
    let nomi = {};
    if (utente && ids.length) { try { nomi = await utente.profiles(ids); } catch { nomi = {}; } }
    const conti = { 'da-fare': 0, 'va-bene': 0, 'da-correggere': 0, 'non-ancora': 0 };
    for (const voce of voci) {
      const v = viste[voce.id];
      const e = esiti[voce.id];
      const stato = statoDi(e && e.stato).key;
      conti[stato]++;
      for (const r of v.radio) {
        r.checked = r.value === stato;
        r.disabled = !scrivibile || !db || !caricato;
      }
      v.pill.dataset.stato = stato;
      v.pill.textContent = '';
      const simbolo = document.createElement('span');
      simbolo.setAttribute('aria-hidden', 'true');
      simbolo.textContent = statoDi(stato).simbolo;
      v.pill.append(simbolo, document.createTextNode(statoDi(stato).label));
      if (!v.area.dataset.cambiata) v.area.value = (e && e.nota) || '';
      v.area.readOnly = !scrivibile || !db || !caricato;
      if (!v.meta.classList.contains('errore')) {
        if (e && e.quando) {
          const nome = (e.chi && nomi[e.chi] && nomi[e.chi].name) || 'qualcuno';
          v.meta.textContent = 'Aggiornata il ' + quando(e.quando) + ' da ' + nome + '.';
        } else v.meta.textContent = '';
      }
      aggiornaBottone(voce.id);
    }
    const c = document.getElementById('conteggi');
    c.textContent = '';
    for (const s of STATI) {
      const span = document.createElement('span');
      span.className = 'conteggio';
      const b = document.createElement('b');
      b.textContent = String(conti[s.key]);
      span.append(b, document.createTextNode(s.label));
      c.append(span);
    }
    filtra();
  }

  function filtra() {
    const chi = document.getElementById('filtro-chi').value;
    const stato = document.getElementById('filtro-stato').value;
    const tempo = document.getElementById('filtro-quando').value;
    // «Adesso»: le voci senza «Quando» e quelle in parte dopo; «Dopo»: quelle con una parte dopo.
    const quandoOk = (voce) => {
      const tipo = voce.quandoTipo || 'adesso';
      return tempo === 'tutti' || (tempo === 'adesso' ? tipo !== 'dopo' : tipo !== 'adesso');
    };
    let visibili = 0;
    for (const parte of parti) {
      let inParte = 0;
      for (const voce of voci.filter((x) => x.parte === parte.n)) {
        const v = viste[voce.id];
        const e = esiti[voce.id];
        const ok =
          (chi === 'tutti' || v.chi[chi]) &&
          (stato === 'tutti' || statoDi(e && e.stato).key === stato) &&
          quandoOk(voce);
        v.art.hidden = !ok;
        if (ok) inParte++;
      }
      viste['parte-' + parte.n].hidden = inParte === 0;
      visibili += inParte;
    }
    document.getElementById('vuoto').hidden = visibili > 0;
  }

  async function salva(id, cambio) {
    const v = viste[id];
    if (!db || !scrivibile || !caricato) return;
    const prima = esiti[id] || { stato: 'da-fare', nota: '' };
    const corpo = {
      stato: cambio.stato !== undefined ? cambio.stato : statoDi(prima.stato).key,
      nota: cambio.nota !== undefined ? cambio.nota : prima.nota || '',
      quando: new Date().toISOString(),
      chi: mioId,
    };
    v.meta.classList.remove('errore');
    v.meta.textContent = 'Salvo…';
    const scrivi = async (tentativo) => {
      try {
        await db.doc('esiti/' + id).set(corpo);
        if (cambio.nota !== undefined) delete v.area.dataset.cambiata;
        esiti[id] = corpo;
        await mostra();
      } catch (err) {
        const code = err && err.code;
        if (code === 'unavailable' && tentativo === 0) {
          await new Promise((r) => setTimeout(r, 600 + Math.random() * 900));
          return scrivi(1);
        }
        if (code === 'invalid_argument') {
          scrivibile = false;
          statoDati.textContent = 'Puoi leggere il collaudo ma non segnare gli esiti: chiedi a Simone l\'accesso da collaboratore.';
          await mostra();
        }
        v.meta.classList.add('errore');
        v.meta.textContent = code === 'quota_exceeded'
          ? 'Non salvato: lo spazio per gli esiti è pieno. Avvisa Simone.'
          : 'Non salvato. Riprova tra poco.';
      }
    };
    catene[id] = (catene[id] || Promise.resolve()).then(() => scrivi(0));
    return catene[id];
  }

  for (const id of ['filtro-chi', 'filtro-quando', 'filtro-stato']) {
    const el = document.getElementById(id);
    try {
      const saved = localStorage.getItem('collaudo-' + id);
      // Solo un valore che il filtro ha ancora: uno tolto lascerebbe la pagina vuota.
      if (saved && [...el.options].some((o) => o.value === saved)) el.value = saved;
    } catch {}
    el.addEventListener('change', () => {
      try { localStorage.setItem('collaudo-' + id, el.value); } catch {}
      filtra();
    });
  }

  costruisci();
  mostra();

  async function avvia() {
    const usa = window.claude && window.claude.use;
    if (!usa) {
      statoDati.textContent = 'Gli esiti si segnano dalla pagina pubblicata su claude.ai.';
      return;
    }
    [db, utente] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    if (!db) {
      statoDati.textContent = 'Per vedere e segnare gli esiti bisogna entrare con il proprio account claude.ai.';
      await mostra();
      return;
    }
    if (utente) {
      mioId = await utente.id();
      const puo = await utente.can('data.write');
      if (puo === false) {
        scrivibile = false;
        statoDati.textContent = 'Puoi leggere il collaudo ma non segnare gli esiti: chiedi a Simone l\'accesso da collaboratore.';
      }
    }
    const attesa = setTimeout(() => {
      statoDati.classList.add('errore');
      statoDati.textContent = 'Gli esiti non arrivano ancora: quelli in vista potrebbero non essere aggiornati.';
    }, 10000);
    db.collection('esiti').onSnapshot((snap) => {
      for (const d of snap.docs) {
        const body = d.data() || {};
        esiti[d.id] = {
          stato: typeof body.stato === 'string' ? body.stato : 'da-fare',
          nota: typeof body.nota === 'string' ? body.nota : '',
          quando: typeof body.quando === 'string' ? body.quando : null,
          chi: typeof body.chi === 'string' ? body.chi : null,
        };
      }
      for (const ch of snap.docChanges()) if (ch.type === 'removed') delete esiti[ch.doc.id];
      caricato = true;
      if (!snap.metadata.fromCache) {
        clearTimeout(attesa);
        statoDati.classList.remove('errore');
        if (scrivibile) statoDati.textContent = 'Esiti aggiornati: si salvano subito.';
      }
      mostra();
    }, (err) => {
      clearTimeout(attesa);
      statoDati.classList.add('errore');
      statoDati.textContent = err && err.code === 'revoked'
        ? 'Questa pagina non può più leggere gli esiti.'
        : 'Non riesco a leggere gli esiti. Ricarica la pagina più tardi.';
    });
  }
  avvia();
})();`;
