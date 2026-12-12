/**
 * Prova dell'interfaccia vera nel browser: build di apps/web, servizio con un database di prova,
 * accesso con password e secondo fattore, le schermate della tappa 6, accessibilità (axe-core,
 * WCAG 2.2 AA), bersagli di almeno 44 px, impaginazione su tablet. Nessun sito esterno.
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildFiscalCode, italianDate, romeDay, ss3Deadline } from '@mmg/domain';
import { romeInput } from '@mmg/domain/infectious-disease';
import { generatePatients } from '@mmg/fixtures';
import { buildPssCda, EMPTY_DEMOGRAPHICS } from '@mmg/integrations';
import { loadMappings } from '@mmg/reference';
import { and, eq } from 'drizzle-orm';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type Response as PlaywrightResponse,
} from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SCAN_DAY, SCAN_ROWS, SCAN_TITLES } from './immagini/referto-scansione';
import {
  accountLock,
  appointment,
  attachment,
  registryLink,
  clinicalEntry,
  disabilityCertificate,
  ss3Certificate,
  deathCertificate,
  doctorProfile,
  infectiousDiseaseReport,
  labReading,
  labResultDetail,
  measurementDetail,
  occupationalDiseaseCertificate,
  patient,
  patientChoice,
  prescription,
  prescriptionLine,
  problemDetail,
  refDrug,
  referenceDataset,
  reportDetail,
  sickLeaveCertificate,
  therapy,
} from '../../src/db/schema';
import { withActor } from '../../src/db/tx';
import { insertEntry } from '../../src/clinical/entries';
import { startOfStudioDay } from '../../src/http/today-routes';
import { studioDate } from '../../src/prescriptions/rules-check';
import {
  EXAMPLE_TRANSCRIPTIONS,
  EXAMPLES_DIR,
  exampleSourcesSync,
  runSyncOnExample,
  serveExampleSite,
} from '../../src/reference/example-site';
import { addImaginaryInailTowns } from '../../src/reference/imaginary-towns';
import { importReferenceData } from '../../src/reference/importer';
import { ReferenceUpdates, sourceNamesOf } from '../../src/reference/updates-service';
import { base32Decode } from '../../src/security/base32';
import { totp } from '../../src/security/totp';
import { importCheckedTranscriptions } from '../helpers/checked-transcriptions';
import { importInfectiousDiseaseList } from '../helpers/infectious-list';
import { importOccupationalDiseaseList } from '../helpers/occupational-list';
import { sampleInput } from '../../../../packages/integrations/test/helpers/pss-esempio';
import { regionalCredentials, regionalRegistry } from '../helpers/regional-gateway';
import { createScenario, PASSWORD, SCENARIO_REGION, type Scenario } from '../helpers/scenario';
import { createTestDatabase, type TestDatabase } from '../helpers/test-db';
import { buildWeb } from './serve-web';
import { settle, settling } from './settle';
import { pageTrace, readTrace } from './traccia';
import { middayOf, studioDayFrom } from '../helpers/dates';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf-8');
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TARGET = 44;

/**
 * Lo spazio disegnato fra la sigla di un collegamento della fascia («DAT», «TAO») e la parola
 * che la segue: in un collegamento `inline-flex` lo spazio del testo dopo la sigla, a inizio
 * riga del suo elemento, sparisce («DATdel», D484), e la distanza si misura sul disegno.
 */
async function gapAfterAbbr(link: Locator): Promise<number> {
  return link.evaluate((a) => {
    const abbr = a.querySelector('abbr')!;
    const walker = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (abbr.contains(n) || !n.textContent!.trim()) continue;
      const start = n.textContent!.search(/\S/);
      const range = document.createRange();
      range.setStart(n, start);
      range.setEnd(n, start + 1);
      return range.getBoundingClientRect().left - abbr.getBoundingClientRect().right;
    }
    throw new Error('nessun testo dopo la sigla');
  });
}
const TABLETS = [
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
];

/**
 * Motore del browser (D155): Chromium (Chrome, Edge) di solito; in CI anche WebKit, il motore di
 * Safari su Mac e iPad, e Firefox. Si sceglie con E2E_BROWSER.
 */
const ENGINES = { chromium, webkit, firefox };
const ENGINE = process.env.E2E_BROWSER ?? 'chromium';
function engineOf(name: string) {
  if (!Object.hasOwn(ENGINES, name)) {
    throw new Error(`E2E_BROWSER=${name}: motore sconosciuto (${Object.keys(ENGINES).join(', ')})`);
  }
  return ENGINES[name as keyof typeof ENGINES];
}
// Un nome sbagliato ferma subito la prova, invece di farla girare con un altro motore.
const engine = engineOf(ENGINE);

/** Una violazione delle regole di sicurezza della pagina (D407), vista dal browser. */
interface PolicyViolation {
  directive: string;
  blocked: string;
  source: string;
  page: string;
}

/**
 * Le regole di sicurezza della pagina (D407) nelle prove: ogni contesto del browser riferisce le
 * violazioni che vede, e l'ultima prova del file cade se ce n'è una. Così le regole valgono per
 * tutto ciò che le prove fanno, con i tre motori.
 */
function watchingPolicy(browser: Browser, out: PolicyViolation[]): Browser {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options?: Parameters<Browser['newContext']>[0]) => {
    const ctx = await newContext(options);
    await ctx.exposeBinding('__violazione', (_source, v: PolicyViolation) => {
      out.push(v);
    });
    await ctx.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => {
        const report = (window as unknown as { __violazione: (v: unknown) => Promise<void> })
          .__violazione;
        void report({
          directive: e.violatedDirective,
          blocked: e.blockedURI,
          source: `${e.sourceFile}:${e.lineNumber}`,
          page: location.pathname,
        });
      });
    });
    return ctx;
  };
  return browser;
}
describe('interfaccia nel browser', { timeout: 60_000 }, () => {
  let t: TestDatabase;
  let s: Scenario;
  let base: string;
  let browser: Browser;
  const violations: PolicyViolation[] = [];
  let doctor: BrowserContext;
  let page: Page;
  let work: string;
  let therapyId: string;
  let lastName: string;
  let firstName: string;
  let newTherapyUrl: string;
  /**
   * L'anagrafe regionale simulata della regione dello studio (D197, D302): la prova ci allinea il
   * paziente di esempio. Le scritte delle pagine si costruiscono con le sue parole.
   */
  const { gateway: registrySim, names: registryNames } = regionalRegistry();
  const registrySection = `${registryNames.name}, anagrafe regionale`;
  const updatedFrom = new RegExp(
    `^Aggiornato ${registryNames.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
  );

  /** Codice a 6 cifre: ogni accesso usa l'intervallo di 30 secondi successivo. */
  const nextCode = (secret: string) => {
    s.clock.advance(30_000);
    return totp(base32Decode(secret.replace(/\s/g, '')), s.clock.now().getTime());
  };

  async function loginInBrowser(
    p: Page,
    who: 'titolare' | 'collega' | 'segreteria' | 'amministratore',
  ) {
    await p.goto(base);
    await p.getByLabel('Nome utente').fill(s.users[who].username);
    await p.getByLabel('Password').fill(PASSWORD);
    await p.getByLabel('Postazione').fill(`browser-${who}`);
    await p.getByRole('button', { name: 'Continua' }).click();
    // Al primo accesso si attiva il secondo fattore; ai successivi basta il codice.
    const known = s.secrets.get(s.users[who].id);
    if (known) {
      s.clock.advance(30_000);
      await p.getByLabel('Codice a 6 cifre').fill(totp(known, s.clock.now().getTime()));
    } else {
      const secret = await p.locator('.segreto').innerText();
      s.secrets.set(s.users[who].id, base32Decode(secret.replace(/\s/g, '')));
      await p.getByLabel('Codice a 6 cifre').fill(nextCode(secret));
    }
    await p.getByRole('button', { name: 'Entra' }).click();
    await p.getByRole('heading', { level: 1, name: 'Oggi' }).waitFor();
  }

  /**
   * Nessuna violazione WCAG 2.2 A e AA trovata da axe-core, con il motivo di ogni elemento (D359).
   *
   * Gli elementi che restano in vista mentre si scorre (il campo di ricerca della ricetta, D274, e
   * le azioni in fondo) durante il controllo stanno al loro posto nella pagina: ciò che gli passa
   * sotto si raggiunge scorrendo, e axe lo contava come un bersaglio coperto secondo dove i clic
   * avevano lasciato la colonna. Il 5/12/2026, con il Chromium della CI, a fine colonna il campo di
   * ricerca copriva 32 px di «Ordina» dei farmaci prescritti, e la prova cadeva.
   */
  async function expectAccessible(p: Page, where: string) {
    // Con evaluate e non con un elemento script: le regole di sicurezza della pagina (D407) non
    // ammettono script scritti dentro la pagina, e le prove le tengono come in produzione.
    await p.evaluate(AXE);
    const violations = await p.evaluate(async (tags) => {
      const axe = (
        window as unknown as {
          axe: {
            run: (
              c: unknown,
              o: unknown,
            ) => Promise<{
              violations: {
                id: string;
                help: string;
                nodes: { target: string[]; failureSummary?: string }[];
              }[];
            }>;
          };
        }
      ).axe;
      const sticky = [...document.querySelectorAll<HTMLElement>('body *')].filter(
        (e) => getComputedStyle(e).position === 'sticky',
      );
      const before = sticky.map((e) => ({
        value: e.style.getPropertyValue('position'),
        priority: e.style.getPropertyPriority('position'),
      }));
      for (const e of sticky) e.style.setProperty('position', 'static', 'important');
      try {
        const r = await axe.run(document, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map(
          (v) =>
            `${v.id}: ${v.help} → ${v.nodes
              .map(
                (n) =>
                  `${n.target.join(' ')} (${(n.failureSummary ?? '').replace(/\s+/g, ' ').trim()})`,
              )
              .join(', ')}`,
        );
      } finally {
        sticky.forEach((e, i) => {
          const { value, priority } = before[i]!;
          if (value) e.style.setProperty('position', value, priority);
          else e.style.removeProperty('position');
        });
      }
    }, WCAG_TAGS);
    expect(violations, where).toEqual([]);
  }

  /** Ogni elemento con cui si interagisce misura almeno 44×44 px (le caselle con la loro etichetta). */
  async function expectTargets(p: Page, where: string) {
    const small = await p.evaluate((min) => {
      const out: string[] = [];
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      };
      for (const el of document.querySelectorAll('a, button, input, select, textarea, summary')) {
        if (!visible(el) || el.closest('.salta')) continue;
        // Eccezione WCAG: collegamenti dentro una frase. Un collegamento da solo nel suo
        // paragrafo non è in una frase: è un bersaglio come gli altri (audit D259).
        const words = (e: Element) => (e.textContent ?? '').replace(/\s+/g, ' ').trim();
        const sentence = el.parentElement?.closest('p');
        if (
          el.tagName === 'A' &&
          sentence &&
          words(sentence) !== words(el) &&
          getComputedStyle(el).display === 'inline'
        )
          continue;
        let target: Element = el;
        if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
          target = el.closest('label') ?? el.closest('.casella') ?? el;
        }
        const r = target.getBoundingClientRect();
        if (r.width < min - 0.5 || r.height < min - 0.5) {
          out.push(
            `${el.tagName.toLowerCase()} «${(el.textContent || el.getAttribute('aria-label') || el.id).trim().slice(0, 40)}» ${Math.round(r.width)}×${Math.round(r.height)}`,
          );
        }
      }
      return out;
    }, MIN_TARGET);
    expect(small, where).toEqual([]);
  }

  /**
   * Nessun pulsante è più stretto del suo contenuto (D242). Accanto a un testo lungo, «Aggiungi» si
   * stringeva sotto la sua misura e il «+» usciva dal bordo: il bersaglio restava di 44 px, quindi la
   * prova dei bersagli non lo vedeva.
   */
  async function expectNoClippedButtons(p: Page, where: string) {
    const clipped = await p.evaluate(() =>
      [...document.querySelectorAll('button, a.pulsante, summary')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return false;
          if (getComputedStyle(el).display === 'inline') return false;
          return el.scrollWidth > el.clientWidth + 1;
        })
        .slice(0, 5)
        .map(
          (el) =>
            `${el.tagName.toLowerCase()} «${(el.textContent ?? '').trim().slice(0, 40)}»: contenuto di ${el.scrollWidth} px in ${el.clientWidth} px`,
        ),
    );
    expect(clipped, where).toEqual([]);
  }

  /**
   * Il segno del prodotto poggia sulla base del nome (D242): il bordo in basso del tratto sta sulla
   * base delle lettere. Centrato come riquadro, il corpo della cartella scendeva 3-4 px sotto.
   */
  async function expectLogoOnBase(p: Page, where: string) {
    const gap = await p.evaluate(() => {
      const logo = document.querySelector('.brand-logo')!;
      const path = logo.querySelector('svg path') as SVGPathElement;
      const ctm = path.getScreenCTM()!;
      const box = path.getBBox();
      const half = Number(path.getAttribute('stroke-width')) / 2;
      const inkBottom = ctm.f + ctm.d * (box.y + box.height + half);
      // La base delle lettere: un elemento vuoto in riga con il nome ci poggia sopra.
      const probe = document.createElement('span');
      probe.style.cssText = 'display:inline-block;width:0;height:0';
      logo.querySelector('span')!.appendChild(probe);
      const baseline = probe.getBoundingClientRect().bottom;
      probe.remove();
      return inkBottom - baseline;
    });
    expect(
      Math.abs(gap),
      `${where}: il segno sta ${gap.toFixed(2)} px sotto la base del nome`,
    ).toBeLessThanOrEqual(0.5);
  }

  /**
   * La ricetta in una schermata (D242): sul computer e sul tablet in orizzontale la pagina non
   * scorre e il pulsante principale («Firma e invia» per il medico, D255) è in vista; scorrono, se
   * serve, la ricerca e la ricetta.
   */
  async function expectOneScreen(p: Page, where: string) {
    for (const v of [
      { width: 1280, height: 800 },
      { width: 1024, height: 768 },
    ]) {
      await p.setViewportSize(v);
      const m = await p.evaluate(() => {
        const b = document
          .querySelector('.azioni-ricetta .pulsante-primario')
          ?.getBoundingClientRect();
        // I pulsanti in fondo alla ricetta, in una riga sola (D255).
        const rows = new Set(
          [...document.querySelectorAll('.azioni-ricetta > button')].map((x) =>
            Math.round(x.getBoundingClientRect().top),
          ),
        );
        return {
          height: document.scrollingElement!.scrollHeight,
          view: innerHeight,
          button: b ? b.top >= 0 && b.bottom <= innerHeight : false,
          rows: rows.size,
        };
      });
      expect(m.height, `${where} a ${v.width}×${v.height}: la pagina scorre`).toBeLessThanOrEqual(
        m.view,
      );
      expect(m.button, `${where} a ${v.width}×${v.height}: «Firma e invia» fuori vista`).toBe(true);
      if (v.width >= 1280)
        expect(m.rows, `${where} a ${v.width}×${v.height}: i pulsanti vanno a capo`).toBe(1);
    }
    await p.setViewportSize({ width: 1280, height: 900 });
  }

  /**
   * Misura finché la misura è come deve essere, al più per 5 secondi, e restituisce l'ultima: se
   * non ci arriva, le attese dopo cadono con il loro messaggio. Dopo un cambio di misura la testata
   * passa a due righe con un giro dell'interfaccia dopo il ResizeObserver; con WebKit, sotto
   * carico, una volta è arrivato dopo i due fotogrammi che la prova aspettava (D304).
   */
  async function measureUntil<T>(measure: () => Promise<T>, ok: (m: T) => boolean): Promise<T> {
    const until = Date.now() + 5_000;
    for (;;) {
      const m = await measure();
      if (ok(m) || Date.now() > until) return m;
    }
  }

  /**
   * La cartella in una schermata (D244): sul computer e sul tablet in orizzontale la pagina non
   * scorre; restano in vista il nome del paziente nella fascia, il menu della cartella con la voce
   * aperta evidenziata e il titolo della pagina; scorre, se serve, solo il contenuto.
   */
  async function expectRecordFrame(p: Page, where: string, open: string) {
    for (const v of [
      { width: 1280, height: 800 },
      { width: 1024, height: 768 },
    ]) {
      await p.setViewportSize(v);
      const measure = () =>
        p.evaluate(async () => {
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const inView = (selector: string) => {
            const r = document.querySelector(selector)?.getBoundingClientRect();
            return !!r && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
          };
          const menu = 'nav[aria-label="Sezioni della cartella"]';
          return {
            height: document.scrollingElement!.scrollHeight,
            view: innerHeight,
            name: inView('.cartella-fascia .testata-nome'),
            menu: inView(menu),
            title: inView('.cartella-contenuto h1'),
            open: [...document.querySelectorAll(`${menu} [aria-current="page"]`)].map((e) =>
              e.textContent?.trim(),
            ),
          };
        });
      const m = await measureUntil(
        measure,
        (x) =>
          x.height <= x.view &&
          x.name &&
          x.menu &&
          x.title &&
          x.open.length === 1 &&
          x.open[0] === open,
      );
      const at = `${where} a ${v.width}×${v.height}`;
      expect(m.height, `${at}: la pagina scorre`).toBeLessThanOrEqual(m.view);
      expect(m.name, `${at}: il nome del paziente fuori vista`).toBe(true);
      expect(m.menu, `${at}: il menu della cartella fuori vista`).toBe(true);
      expect(m.title, `${at}: il titolo fuori vista`).toBe(true);
      expect(m.open, `${at}: la voce aperta nel menu`).toEqual([open]);
    }
    await p.setViewportSize({ width: 1280, height: 900 });
  }

  /**
   * La testata (D244): a 1280 px marchio, menu e nome di chi è entrato in una riga, il nome in alto
   * a destra; a 1024 px il nome resta in alto a destra e il menu va sulla riga sotto.
   */
  async function expectHeaderRows(p: Page) {
    const rows = async () =>
      p.evaluate(async () => {
        // La cornice misura dopo il cambio di misura (ResizeObserver): due fotogrammi, poi si
        // rimisura finché serve (measureUntil).
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const box = (selector: string) =>
          document.querySelector(`.app-header ${selector}`)!.getBoundingClientRect();
        const logo = box('.marchio-link');
        const menu = box('.menu');
        const user = box('.utente');
        return {
          userBeside: Math.abs(user.top + user.height / 2 - (logo.top + logo.height / 2)) < 12,
          menuBeside: Math.abs(menu.top + menu.height / 2 - (logo.top + logo.height / 2)) < 12,
          menuBelow: menu.top >= user.bottom - 1,
          rightEdge: innerWidth - user.right,
        };
      });
    await p.setViewportSize({ width: 1280, height: 800 });
    const wide = await measureUntil(rows, (r) => r.userBeside && r.menuBeside && r.rightEdge < 40);
    expect(wide.userBeside, 'a 1280 px il nome sta sulla riga del marchio').toBe(true);
    expect(wide.menuBeside, 'a 1280 px il menu sta sulla riga del marchio').toBe(true);
    expect(wide.rightEdge, 'a 1280 px il nome sta a destra').toBeLessThan(40);
    await p.setViewportSize({ width: 1024, height: 768 });
    const narrow = await measureUntil(rows, (r) => r.userBeside && r.menuBelow && r.rightEdge < 40);
    expect(narrow.userBeside, 'a 1024 px il nome sta sulla riga del marchio').toBe(true);
    expect(narrow.menuBelow, 'a 1024 px il menu va sotto').toBe(true);
    expect(narrow.rightEdge, 'a 1024 px il nome sta a destra').toBeLessThan(40);
    await p.setViewportSize({ width: 1280, height: 900 });
  }

  /**
   * Apre una sezione dei dati amministrativi (D244): si vede una sezione alla volta, e il suo
   * pulsante resta premuto, come nelle sezioni di Strumenti.
   */
  /**
   * La legenda dei colori piccola (D246): due colonne, a destra; sulla riga del titolo se c'è
   * posto, altrimenti subito sotto.
   */
  async function expectLegend(p: Page, where: string, title: string, box: string) {
    const m = await p.evaluate(
      ([title, box]) => {
        const legend = document.querySelector(`${box} .legenda-colori`)!;
        const r = legend.getBoundingClientRect();
        const t = document.querySelector(title)!.getBoundingClientRect();
        const b = document.querySelector(box)!.getBoundingClientRect();
        const lefts = new Set(
          [...legend.querySelectorAll('li')].map((li) =>
            Math.round(li.getBoundingClientRect().left),
          ),
        );
        return {
          columns: lefts.size,
          right: b.right - r.right,
          place:
            r.top < t.bottom && r.left >= t.right
              ? 'accanto'
              : r.top >= t.bottom - 1
                ? 'sotto'
                : 'altrove',
          size: parseFloat(getComputedStyle(legend).fontSize),
        };
      },
      [title, box] as const,
    );
    expect(m.columns, `${where}: colonne della legenda`).toBe(2);
    expect(m.right, `${where}: la legenda non è a destra`).toBeLessThanOrEqual(1);
    expect(m.place, `${where}: dove sta la legenda`).not.toBe('altrove');
    expect(m.size, `${where}: la legenda non è piccola`).toBeLessThan(14);
  }

  /**
   * Registra il paziente del modulo «Nuovo paziente» e aspetta la sua cartella. Il controllo del
   * codice fiscale arriva dopo una pausa e aggiunge una riga sopra il pulsante: un clic in quel
   * momento va perso senza errore (D242). Con Firefox la prova ha aspettato la cartella 30 secondi
   * (giro 868 del 5/12/2026): ora aspetta l'esito del controllo e la pagina ferma, e un
   * rifiuto del servizio la fa cadere subito con il suo messaggio.
   */
  async function registerPatient(p: Page) {
    await p
      .getByText('Codice fiscale formalmente corretto e coerente con i dati scritti.')
      .waitFor();
    await settle(p);
    await p.getByRole('button', { name: 'Registra il paziente' }).click();
    const opened = p.getByRole('heading', { name: 'Terapia in corso' });
    const refused = p.locator('main .messaggio-errore');
    await opened.or(refused).first().waitFor();
    if ((await refused.count()) > 0)
      throw new Error(`Paziente non registrato: ${await refused.first().innerText()}`);
  }

  async function adminSection(p: Page, name: string) {
    const group = p.getByRole('group', { name: 'Sezioni dei dati amministrativi' });
    await group.getByRole('button', { name, exact: true }).click();
    await group.locator('[aria-pressed="true"]', { hasText: name }).waitFor();
  }

  /**
   * Apre un certificato o un modulo dalla pagina «Certificati e moduli» (D434): nel menu della
   * cartella hanno una voce sola, che resta evidenziata nelle loro pagine.
   */
  async function openModule(p: Page, name: string) {
    const menu = p.getByRole('navigation', { name: 'Sezioni della cartella' });
    await menu.getByRole('link', { name: 'Certificati e moduli', exact: true }).click();
    await p.getByRole('heading', { level: 1, name: 'Certificati e moduli' }).waitFor();
    await p
      .getByRole('region', { name: 'Contenuto della cartella' })
      .getByRole('link', { name, exact: true })
      .click();
  }

  /** Apre una sezione dell'Archivio (D244): una alla volta, come in Strumenti. */
  async function archiveSection(p: Page, name: string) {
    const group = p.getByRole('group', { name: 'Sezioni dell’archivio' });
    await group.getByRole('button', { name, exact: true }).click();
    await group.locator('[aria-pressed="true"]', { hasText: name }).waitFor();
  }

  /** Su tablet, in verticale e in orizzontale, la pagina non scorre di lato. */
  async function expectTabletLayout(p: Page, where: string) {
    for (const v of TABLETS) {
      await p.setViewportSize(v);
      const wide = await p.evaluate(() =>
        [...document.querySelectorAll('body *')]
          .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5)
          // Le tabelle larghe, la barra delle cartelle aperte e la striscia del menu della
          // cartella (D244) scorrono nel loro riquadro; il riquadro stesso resta dentro il bordo.
          .filter((el) => !el.closest('.tabella-scorrevole, .schede-aperte, .menu-cartella li'))
          .slice(0, 5)
          .map(
            (el) =>
              `${el.tagName.toLowerCase()}.${el.className} → ${Math.round(el.getBoundingClientRect().right)}`,
          ),
      );
      expect(wide, `${where} a ${v.width}×${v.height}: elementi oltre il bordo`).toEqual([]);
      await expectTargets(p, `${where} a ${v.width}×${v.height}`);
      await expectNoClippedButtons(p, `${where} a ${v.width}×${v.height}`);
    }
    await p.setViewportSize({ width: 1280, height: 900 });
  }

  const check = async (p: Page, where: string, tablet = false) => {
    await expectAccessible(p, where);
    await expectTargets(p, where);
    await expectNoClippedButtons(p, where);
    if (tablet) await expectTabletLayout(p, where);
  };

  /**
   * page.goto che aspetta la pagina nuova al suo posto: la pagina di prima porta un segno, e si va
   * avanti quando il segno non c'è più (con WebKit, tornando all'indirizzo dove la prova precedente
   * era finita, «la stessa prestazione già prescritta» era caduta una volta: CI su main, giro 170).
   * Poi la pagina ferma, come dopo ogni caricamento.
   */
  async function gotoNewPage(p: Page, url: string) {
    await p.evaluate(() => {
      (window as Window & { paginaDiPrima?: boolean }).paginaDiPrima = true;
    });
    await p.goto(url);
    await p.waitForFunction(() => !(window as Window & { paginaDiPrima?: boolean }).paginaDiPrima);
    await settle(p);
  }

  /**
   * Un cambio di pagina dentro l'interfaccia, come con un collegamento: la pagina non si
   * ricarica. Con WebKit, venti caricamenti di pagina di fila (le venti cartelle, D68) sono stati
   * il momento in cui il browser ha perso il suo processo di rete: con lui la sessione e le
   * cartelle aperte, e le prove dopo sono cadute tutte (prove su GitHub del 21/11/2026, giro 363;
   * D234).
   */
  const openInApp = (p: Page, path: string) =>
    p.evaluate((to) => {
      history.pushState({}, '', to);
      dispatchEvent(new PopStateEvent('popstate'));
    }, path);

  /**
   * «Firma e invia», poi «Ricetta inviata». Se la ricetta non parte, l'errore dice le risposte
   * d'errore del servizio e che cosa mostra la pagina: con WebKit la ricetta specialistica non è
   * partita una volta, e la prova diceva solo che l'attesa era scaduta (prove su GitHub del
   * 20/11/2026, giro 325).
   */
  async function signAndSend(p: Page) {
    const failed: Promise<string>[] = [];
    const listen = (r: PlaywrightResponse) => {
      if (r.status() >= 400 && new URL(r.url()).pathname.startsWith('/api/'))
        failed.push(
          r
            .text()
            .catch(() => '')
            .then((t) => `${r.status()} ${new URL(r.url()).pathname} ${t.slice(0, 300)}`),
        );
    };
    p.on('response', listen);
    try {
      await p.getByRole('button', { name: 'Firma e invia' }).click();
      await p.getByText('Ricetta inviata').waitFor();
    } catch (err) {
      const answers = (await Promise.all(failed)).join(' | ') || 'nessuna';
      // Il pannello dell'invio, se c'è: lì sono gli errori e i controlli; altrimenti la pagina.
      const panel = p.locator('.pannello-invio');
      const shown = await ((await panel.count()) ? panel : p.locator('main'))
        .innerText()
        .catch(() => '(pagina non leggibile)');
      throw new Error(
        `La ricetta non è partita. Risposte d'errore del servizio: ${answers}. Nella pagina: ${shown.slice(0, 2000)}`,
        { cause: err },
      );
    } finally {
      p.off('response', listen);
    }
  }

  /**
   * L'editor della ricetta da capo. La ricetta inviata in una prova precedente è ricordata (D68):
   * si apre la pagina nuova, si ricomincia se serve e si aspetta che il campo di ricerca sia libero.
   */
  async function freshPrescription(p: Page, url: string, title: string, search: string) {
    await gotoNewPage(p, url);
    await p.getByRole('heading', { level: 1, name: title }).waitFor();
    const restart = p.getByRole('button', { name: /Nuova ricetta da capo|Ricomincia/ });
    if (await restart.count()) {
      await restart.click();
      // La ricetta tolta si ridisegna dopo il clic: la ricerca si scrive a pagina ferma (giro 976).
      await settle(p);
    }
    await expect
      .poll(() => p.getByLabel(search).isEnabled(), {
        timeout: 5000,
        message: `${title}: il campo di ricerca resta bloccato dalla ricetta ricordata`,
      })
      .toBe(true);
  }

  beforeAll(async () => {
    t = await createTestDatabase();
    work = mkdtempSync(join(tmpdir(), 'mmg-e2e-'));
    // Banche dati d'esempio, dall'output vero di sync/.
    const site = await serveExampleSite();
    try {
      const syncDir = join(work, 'dati-pubblici');
      expect((await runSyncOnExample(site, syncDir)).code).toBe(0);
      await importReferenceData({
        db: t.db,
        syncDir,
        transcriptionsDir: EXAMPLE_TRANSCRIPTIONS,
        mappings: loadMappings(),
        importedBy: 'prova',
      });
    } finally {
      await site.close();
    }
    // Aggiornamento delle banche dati (D156) sul sito d'esempio, ogni notte alle 03:30.
    let updates!: ReferenceUpdates;
    s = await createScenario(
      t.db,
      {},
      {
        // L'orologio del servizio fermo a mezzogiorno di oggi: i dati «di oggi» preparati qui e le
        // pagine guardate dopo restano sullo stesso giorno anche se il giro passa dalla mezzanotte
        // (prove su GitHub del 19/11/2026). Le date qui sotto vengono da questo orologio.
        clockAt: middayOf(new Date()),
        registry: { gateway: registrySim, names: registryNames },
        // Il servizio serve anche le pagine, come in produzione, con le loro regole di sicurezza
        // (D407): le prove cadono a ogni violazione (l'ultima prova del file).
        webDir: buildWeb(join(work, 'dist')),
        referenceUpdates: (now) => {
          updates = new ReferenceUpdates(
            t.db,
            {
              dataDir: join(work, 'aggiornamenti'),
              transcriptionsDir: EXAMPLE_TRANSCRIPTIONS,
              mappings: loadMappings(),
              sync: exampleSourcesSync(),
            },
            {
              time: '03:30',
              now,
              sourceNames: sourceNamesOf(join(EXAMPLES_DIR, 'fonti-prova.json')),
            },
          );
          return updates;
        },
      },
    );
    // Il giro di stanotte c'è stato: le versioni in uso hanno la loro fonte controllata.
    expect((await (await updates.start('automatico', 'orologio del servizio')).done).outcome).toBe(
      'ok',
    );
    const [rich] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    lastName = rich!.lastName;
    firstName = rich!.firstName;
    therapyId = (
      await t.db.select().from(therapy).where(eq(therapy.patientId, s.richPatient))
    ).find((x) => !x.reserved)!.id;
    const midnight = startOfStudioDay(studioDate(s.clock.now())).getTime();
    await withActor(t.db, s.users.titolare.id, async (tx) => {
      await tx.insert(appointment).values({
        studioId: s.studioId,
        patientId: s.richPatient,
        doctorUserId: s.users.titolare.id,
        startsAt: new Date(midnight + 9 * 3_600_000),
        endsAt: new Date(midnight + 9.25 * 3_600_000),
        kind: 'office',
        notes: 'Controllo di prova',
        createdBy: s.users.segreteria.id,
      });
      for (const [occurredOn, value] of [
        ['2026-05-10', '6,4'],
        ['2026-11-12', '7,1'],
      ] as const) {
        const [e] = await tx
          .insert(clinicalEntry)
          .values({
            patientId: s.richPatient,
            kind: 'lab_result',
            occurredOn,
            authorUserId: s.users.titolare.id,
          })
          .returning();
        await tx.insert(labResultDetail).values({
          entryId: e!.id,
          analyte: 'Esame di prova',
          value,
          unit: '%',
          referenceText: '4,0–6,0 %',
        });
      }
      // Un valore fuori da minimo e massimo del suo referto (D369).
      const [outside] = await tx
        .insert(clinicalEntry)
        .values({
          patientId: s.richPatient,
          kind: 'lab_result',
          occurredOn: '2026-11-12',
          authorUserId: s.users.titolare.id,
        })
        .returning();
      await tx.insert(labResultDetail).values({
        entryId: outside!.id,
        analyte: 'Transaminasi di prova',
        value: '68',
        unit: 'U/L',
        referenceLow: '10',
        referenceHigh: '49',
      });
      // L'LDL con il codice LOINC, in due referti: va con la scheda della Nota 13 (D445).
      for (const [occurredOn, value] of [
        ['2026-05-10', '132'],
        ['2026-11-12', '118'],
      ] as const) {
        const [e] = await tx
          .insert(clinicalEntry)
          .values({
            patientId: s.richPatient,
            kind: 'lab_result',
            occurredOn,
            authorUserId: s.users.titolare.id,
          })
          .returning();
        await tx.insert(labResultDetail).values({
          entryId: e!.id,
          analyte: 'Colesterolo LDL di prova',
          value,
          unit: 'mg/dL',
          loincCode: '13457-7',
          referenceText: '< 115',
        });
      }
      const [m] = await tx
        .insert(clinicalEntry)
        .values({
          patientId: s.richPatient,
          kind: 'measurement',
          occurredOn: studioDate(s.clock.now()),
          authorUserId: s.users.titolare.id,
        })
        .returning();
      await tx
        .insert(measurementDetail)
        .values({ entryId: m!.id, measure: 'Peso', value: '74', unit: 'kg' });
    });
    await s.app.listen({ port: 0, host: '127.0.0.1' });
    base = `http://127.0.0.1:${(s.app.server.address() as AddressInfo).port}`;
    browser = watchingPolicy(await engine.launch(), violations);
    // Il motore avviato è quello chiesto: una prova su WebKit non deve girare su Chromium.
    expect(browser.browserType().name()).toBe(ENGINE);
    doctor = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT' });
    await doctor.clock.setFixedTime(s.clock.now());
    page = settling(await doctor.newPage());
    await page.addInitScript(pageTrace);
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await s?.app.close();
    await t?.drop();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  // Quando una prova cade, la traccia della pagina (traccia.ts).
  beforeEach((ctx) => {
    ctx.onTestFailed(async () => {
      if (page && !page.isClosed())
        console.log(`Traccia della pagina, «${ctx.task.name}»:\n${await readTrace(page)}`);
    });
  });

  it('accesso: password, attivazione del secondo fattore, poi «Oggi»', async () => {
    await page.goto(base);
    await check(page, 'pagina di accesso');
    await expectLogoOnBase(page, 'pagina di accesso');
    await loginInBrowser(page, 'titolare');
    await page.getByText('Controllo di prova').waitFor();
    await check(page, 'Oggi', true);
    await expectLogoOnBase(page, 'testata');
  });

  it('il menu ha simbolo e nome insieme (D67)', async () => {
    const items = page.locator('nav[aria-label="Sezioni"] a');
    for (const label of [
      'Oggi',
      'Agenda',
      'Pazienti',
      'Ricette',
      'Farmaci e prestazioni',
      'Archivio',
    ]) {
      const item = items.filter({ hasText: label });
      await expect(item.locator('svg[aria-hidden="true"]').count()).resolves.toBe(1);
    }
  });

  it('elenco pazienti con la ricerca', async () => {
    await page.getByRole('link', { name: 'Pazienti' }).first().click();
    await page.getByLabel('Cerca un paziente').fill(lastName);
    await page.locator('.paziente-riga').first().waitFor();
    await check(page, 'Pazienti', true);
  });

  it('cartella: riepilogo, terapia, parametri e cronologia filtrabile', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
    await page.getByText('Farmaco di prova 5 mg').first().waitFor();
    await page.locator('.parametri').getByText('74 kg').waitFor();
    await check(page, 'cartella', true);
    await expectRecordFrame(page, 'riepilogo', 'Riepilogo');
    await page.getByRole('button', { name: 'Ricette', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Ricette', exact: true }).getAttribute('aria-pressed'),
    ).resolves.toBe('true');
    // La cronologia per problema e per periodo, e a gruppi per problema (D315).
    await page.getByRole('button', { name: 'Tutto', exact: true }).click();
    const chronology = page.getByRole('region', { name: 'Cronologia' });
    const visit = chronology.locator('.cronologia li').filter({ hasText: 'Visita di controllo' });
    // Prima la cronologia intera, con la visita che non riguarda il problema.
    await visit.waitFor();
    await chronology.getByLabel('Problema').selectOption({ label: 'Problema di prova (000.0)' });
    // Finché non arriva la risposta filtrata resta in vista l'elenco di prima, che ha anche il
    // problema: si aspetta che la visita sparisca (caduta con Firefox nel giro 703).
    await expect.poll(() => visit.count(), { timeout: 10_000 }).toBe(0);
    await chronology
      .locator('.cronologia li')
      .filter({ hasText: 'Problema di prova' })
      .first()
      .waitFor();
    await chronology.getByLabel('Ordina').selectOption('problema');
    await chronology
      .getByRole('heading', { level: 3, name: /^Problema di prova \(000\.0\)/ })
      .waitFor();
    await check(page, 'cronologia per problema');
    await chronology.getByLabel('Dal', { exact: true }).fill('2026-11-20');
    await chronology.getByLabel('Al', { exact: true }).fill('2026-11-01');
    await chronology.getByText('Periodo: «dal» viene dopo «al».').waitFor();
    await chronology.getByRole('button', { name: 'Togli i filtri' }).click();
    await chronology.getByLabel('Ordina').selectOption('recenti');
    await visit.waitFor();
    // La nota del paziente con l'evidenza (D315): si scrive, si salva, resta la versione.
    const note = page.getByRole('region', { name: 'Nota sul paziente' });
    await note.getByRole('button', { name: 'Scrivi la nota' }).click();
    const noteText = note.getByLabel('Nota', { exact: true });
    await noteText.fill('Preferisce essere chiamato dopo le 18.');
    await noteText.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(27, 37));
    await note.getByRole('button', { name: /^Evidenzia in «Nota»/ }).click();
    await expect(noteText.inputValue()).resolves.toBe('Preferisce essere chiamato ==dopo le 18==.');
    await note.locator('.anteprima-evidenza mark', { hasText: 'dopo le 18' }).waitFor();
    await check(page, 'nota del paziente in scrittura');
    await note.getByRole('button', { name: 'Salva la nota' }).click();
    await note.getByText('Nota salvata.').waitFor();
    await note.locator('mark.evidenza', { hasText: 'dopo le 18' }).waitFor();
    await note.getByText(/^Scritta da /).waitFor();
  });

  it('ogni voce della cartella in una schermata, con il menu sempre in vista (D244)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page.locator('.cartella-fascia .testata-nome').waitFor();
    await expectHeaderRows(page);
    const menu = page.getByRole('navigation', { name: 'Sezioni della cartella' });
    const labels = (await menu.getByRole('link').allInnerTexts()).map((t) => t.trim());
    // Le scorciatoie per prescrivere in testa, poi il riepilogo e le voci.
    expect(labels.slice(0, 4)).toEqual([
      'Nuova ricetta',
      'Visite ed esami da prescrivere',
      'Certificati',
      'Riepilogo',
    ]);
    // I nomi dicono che cosa si fa: i risultati da una parte, la prescrizione dall'altra (D282).
    expect(labels).toContain('Risultati degli esami');
    expect(labels).not.toContain('Esami');
    expect(labels).not.toContain('Specialistica');
    // I farmaci prescritti stanno dentro «Nuova ricetta» (D246): nel menu non hanno una voce.
    expect(labels).not.toContain('Farmaci prescritti');
    expect(labels.length).toBeGreaterThanOrEqual(17);
    for (const label of labels) {
      await menu.getByRole('link', { name: label, exact: true }).click();
      await menu.locator('[aria-current="page"]', { hasText: label }).waitFor();
      await page.locator('.cartella-contenuto h1').waitFor();
      await settle(page);
      // Ogni pagina nuova parte dall'alto del suo riquadro.
      await expect(
        page.locator('.cartella-contenuto').evaluate((e) => e.scrollTop),
        `${label}: il contenuto non parte dall'alto`,
      ).resolves.toBe(0);
      await expectRecordFrame(page, label, label);
      await expectAccessible(page, `cartella, ${label}`);
      await expectTargets(page, `cartella, ${label}`);
      // Si scorre il contenuto fino in fondo, per la voce dopo.
      await page.locator('.cartella-contenuto').evaluate((e) => (e.scrollTop = e.scrollHeight));
    }
    // Fra le sezioni dei dati amministrativi i dati sono già caricati: senza il ritorno in cima
    // la sezione nuova si aprirebbe a metà (D244). Su uno schermo basso, dove l'identità (e poi
    // la residenza, più alta) non sta nel riquadro.
    await page.setViewportSize({ width: 1280, height: 660 });
    await menu.getByRole('link', { name: 'Dati amministrativi', exact: true }).click();
    await page.getByRole('heading', { level: 2, name: 'Identità' }).waitFor();
    const content = page.locator('.cartella-contenuto');
    await content.evaluate((e) => (e.scrollTop = e.scrollHeight));
    expect(
      await content.evaluate((e) => e.scrollTop),
      'l’identità è più alta del riquadro',
    ).toBeGreaterThan(0);
    // Il clic sulla pagina, senza lo scorrimento che Playwright fa prima di ogni clic per
    // mostrare il pulsante: quello riporterebbe in cima da sé, e la prova non vedrebbe niente.
    const sections = page.getByRole('group', { name: 'Sezioni dei dati amministrativi' });
    await sections
      .getByRole('button', { name: 'Residenza e recapiti', exact: true })
      .evaluate((b) => (b as HTMLButtonElement).click());
    await sections.locator('[aria-pressed="true"]', { hasText: 'Residenza e recapiti' }).waitFor();
    await page.getByRole('heading', { level: 2, name: 'Residenza e recapiti' }).waitFor();
    await expect(
      content.evaluate((e) => e.scrollTop),
      'la sezione nuova non parte dall’alto',
    ).resolves.toBe(0);
    await page.setViewportSize({ width: 1280, height: 900 });
    // Aperte da sole, anche le pagine che non mostrano la testata danno il paziente alla fascia.
    const [rich] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    for (const path of ['certificati', 'schema-orario']) {
      await page.goto(`${base}/pazienti/${s.richPatient}/${path}`);
      await page
        .getByRole('region', { name: `Paziente: ${rich!.firstName} ${rich!.lastName}` })
        .locator('.testata-nome')
        .waitFor();
    }
  });

  it('nuova ricetta dalla banca dati: controlli, firma e invio con NRE', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}/ricetta`);
    await page.getByLabel('Farmaco, principio attivo, codice AIC o ATC').fill('amlodipina');
    await page.locator('.risultato').filter({ hasText: 'TEVA ITALIA' }).waitFor();
    await page.getByText('Banche dati dei farmaci in uso').waitFor();
    await check(page, 'nuova ricetta con risultati', true);
    // Il campo di ricerca fermo in alto copre i risultati che gli scorrono sotto, anche con WebKit
    // (D274): in cima al riquadro che scorre c'è il campo, non una riga dei risultati.
    await page.setViewportSize({ width: 1280, height: 640 });
    await expect(
      page.locator('.griglia-ricetta [role="search"]').evaluate((search) => {
        const box = search.closest('.riquadro')!;
        box.scrollTop = box.scrollHeight;
        const top = box.getBoundingClientRect().top + box.clientTop;
        const hit = document.elementFromPoint(
          box.getBoundingClientRect().left + box.clientWidth / 2,
          top + 2,
        );
        return {
          scrolls: box.scrollTop > 0,
          gap: Math.round(search.getBoundingClientRect().top - top),
          covered: hit !== null && search.contains(hit),
        };
      }),
    ).resolves.toEqual({ scrolls: true, gap: 0, covered: true });
    // Su tablet in verticale la ricerca scorre nel suo riquadro, alto al massimo metà schermo:
    // «In ricetta» viene subito dopo, non dopo tutti i risultati (audit D259).
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(
      page.evaluate(() => {
        const box = document.querySelector('section[aria-labelledby="titolo-cerca"]')!;
        const css = getComputedStyle(box);
        const r = box.getBoundingClientRect();
        const heading = document.getElementById('titolo-ricetta')!.getBoundingClientRect();
        return {
          box: [css.maxHeight, css.overflowY],
          // Alta al massimo metà schermo, e subito dopo il riquadro di «In ricetta»: fra i due
          // solo margine, spazio della griglia, bordo e spaziatura interna (53 px).
          short: r.height <= innerHeight / 2 + 1,
          next:
            box.nextElementSibling ===
            document.querySelector('section[aria-labelledby="titolo-ricetta"]'),
          close: heading.top - r.bottom < 64,
        };
      }),
    ).resolves.toEqual({ box: ['512px', 'auto'], short: true, next: true, close: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page
      .locator('.risultato')
      .filter({ hasText: 'TEVA ITALIA' })
      .getByRole('button', { name: 'Aggiungi' })
      .click();
    // La riga aggiunta è chiusa: nome e sintesi; i campi si aprono solo col clic (D242).
    const line = page.locator('.riga-ricetta').filter({ hasText: 'TEVA ITALIA' });
    const opener = line.getByRole('button', { name: /TEVA ITALIA/ });
    await line.getByText('1 confezione · posologia non indicata').waitFor();
    await expect(opener.getAttribute('aria-expanded')).resolves.toBe('false');
    await expect(line.getByLabel('Confezioni').isVisible()).resolves.toBe(false);
    await opener.click();
    await expect(opener.getAttribute('aria-expanded')).resolves.toBe('true');
    await line.getByLabel('Confezioni').fill('1');
    await line.getByLabel('Posologia').fill('1 compressa al giorno');
    await line.getByText('1 confezione · 1 compressa al giorno').waitFor();
    await opener.click();
    await expect(line.getByLabel('Confezioni').isVisible()).resolves.toBe(false);
    // Anche la terapia in corso, dai farmaci prescritti accanto alla ricerca (D246): la ricetta
    // inviata finisce nel suo storico (D65).
    await page
      .getByRole('list', { name: 'Farmaci prescritti' })
      .getByRole('listitem')
      .filter({ hasText: 'Farmaco di prova 5 mg' })
      .getByRole('button', { name: 'Aggiungi Farmaco di prova 5 mg' })
      .click();
    await page.locator('.riga-ricetta').filter({ hasText: 'Farmaco di prova 5 mg' }).waitFor();
    // Il farmaco in ricetta ha «− N +» al posto di «Aggiungi»: le confezioni cambiano nella riga
    // in ricetta e nel totale (D250). Si torna a una, per i limiti della ricetta che viene dopo.
    const inPrescription = page
      .getByRole('list', { name: 'Farmaci prescritti' })
      .getByRole('listitem')
      .filter({ hasText: 'Farmaco di prova 5 mg' })
      .first();
    const total = page.locator('.totale-confezioni');
    await total.getByText('2 confezioni').waitFor();
    await inPrescription
      .getByRole('button', { name: 'Una confezione in più di Farmaco di prova 5 mg' })
      .click();
    await total.getByText('3 confezioni').waitFor();
    await page
      .locator('.riga-ricetta')
      .filter({ hasText: 'Farmaco di prova 5 mg' })
      .getByText(/^2 confezioni · /)
      .waitFor();
    await inPrescription
      .getByRole('button', { name: 'Una confezione in meno di Farmaco di prova 5 mg' })
      .click();
    await total.getByText('2 confezioni').waitFor();
    // Con due farmaci la pagina sta in una schermata: non scorre, e i pulsanti sono in vista.
    await expectOneScreen(page, 'nuova ricetta con due farmaci');
    // A misura di MacBook (1440×780, D249): il tipo di ricetta in una riga; «Aggiungi» su ogni
    // farmaco prescritto, sulla riga del nome; un'ombra in fondo al riquadro dice che sotto c'è
    // altro e sparisce in fondo; anche il menu della cartella, più lungo dello schermo, la ha.
    await page.setViewportSize({ width: 1440, height: 780 });
    // Il nome del gruppo non prende una riga: c'è solo per i lettori di schermo.
    await expect(
      page.locator('.scelta-in-riga').evaluate((e) => e.getBoundingClientRect().height),
    ).resolves.toBeLessThan(56);
    await expect(
      page
        .locator('.scelta-in-riga .casella')
        .evaluateAll(
          (els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size,
        ),
    ).resolves.toBe(1);
    const rowsAt1440 = await page.getByRole('list', { name: 'Farmaci prescritti' }).evaluate((ul) =>
      [...ul.children].map((li) => {
        const name = li.querySelector('.farmaco-apri')!.getBoundingClientRect();
        const add = li.querySelector('.farmaco-azione button')?.getBoundingClientRect();
        return !!add && add.top < name.bottom && add.bottom > name.top;
      }),
    );
    expect(rowsAt1440.length).toBeGreaterThan(1);
    expect(rowsAt1440, '«Aggiungi» sulla riga del nome, su ogni farmaco').not.toContain(false);
    const searchBox = page.locator('section[aria-labelledby="titolo-cerca"]');
    // Dall'alto: i clic su «−» e «+» possono averlo fatto scorrere fino in fondo (WebKit), dove
    // giustamente il segno non c'è.
    await searchBox.evaluate((e) => e.scrollTo(0, 0));
    await expect.poll(() => searchBox.evaluate((e) => e.hasAttribute('data-sotto'))).toBe(true);
    await expect(searchBox.evaluate((e) => getComputedStyle(e, '::after').opacity)).resolves.toBe(
      '1',
    );
    await searchBox.evaluate((e) => e.scrollTo(0, e.scrollHeight));
    await expect.poll(() => searchBox.evaluate((e) => e.hasAttribute('data-sotto'))).toBe(false);
    await searchBox.evaluate((e) => e.scrollTo(0, 0));
    await expect
      .poll(() =>
        page
          .getByRole('navigation', { name: 'Sezioni della cartella' })
          .evaluate((e) => e.hasAttribute('data-sotto')),
      )
      .toBe(true);
    await page.setViewportSize({ width: 1280, height: 900 });
    // «Salva in bozza»: i controlli e l'anteprima prima della firma (D253, D255).
    await page.getByRole('button', { name: 'Salva in bozza' }).click();
    await page.getByRole('heading', { name: 'Controlli prima dell’invio' }).waitFor();
    await page.getByText(/Regole di prescrizione, versione/).waitFor();
    await check(page, 'ricetta con i controlli');
    // Prima della firma l'anteprima del promemoria, con «BOZZA – NON VALIDA» al posto dell'NRE (D253).
    const previewHref = await page
      .getByRole('link', { name: 'Anteprima del promemoria (PDF)' })
      .getAttribute('href');
    const previewPdf = await page.request.get(`${base}${previewHref}`);
    expect(previewPdf.status()).toBe(200);
    expect(previewPdf.headers()['content-type']).toBe('application/pdf');
    await signAndSend(page);
  });

  it('promemoria dopo l’invio: PDF del modello, solo NRE, email al paziente (tappa 7)', async () => {
    // Lo stesso indirizzo dove la prova di prima ha appena inviato la ricetta.
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/ricetta`);
    const panel = page.getByRole('region', { name: 'Promemoria della ricetta' });
    await panel.waitFor();
    const href = await panel.getByRole('link', { name: 'Promemoria (PDF)' }).getAttribute('href');
    const pdf = await page.request.get(`${base}${href}`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await page.request.get(`${base}${href}?formato=nre`)).status()).toBe(200);
    await panel.getByRole('button', { name: 'Invia' }).click();
    await panel.getByText(/Promemoria inviato per email a /).waitFor();
    await panel.getByText(/Consegne \(\d+\)/).click();
    await panel.getByText(/Email a .* · consegnato/).waitFor();
    await check(page, 'promemoria dopo l’invio', true);
  });

  it('nell’editor: oscuramento per le SSN, ripetibilità per la ricetta bianca (tappa 7)', async () => {
    // Di nuovo lo stesso indirizzo: la ricetta inviata è ancora ricordata, e si ricomincia.
    await freshPrescription(
      page,
      `${base}/pazienti/${s.richPatient}/ricetta`,
      'Nuova ricetta',
      'Farmaco, principio attivo, codice AIC o ATC',
    );
    // Promemoria e oscuramento sono chiusi in «Altre opzioni», che dice la scelta in corso (D242).
    const options = page.locator('details.altre-opzioni');
    await options.getByText('nome e indirizzo in chiaro').waitFor();
    await options.locator('summary').click();
    await page.getByLabel(/Oscura nome e indirizzo/).check();
    await options.getByText('nome e indirizzo oscurati').waitFor();
    await page.getByLabel(/Oscura nome e indirizzo/).uncheck();
    await page.getByLabel('Farmaco, principio attivo, codice AIC o ATC').fill('amlodipina');
    const item = page.locator('.risultato').filter({ hasText: 'TEVA ITALIA' });
    await item.waitFor();
    // Scheda tecnica e foglio illustrativo sul sito dell'AIFA, nel risultato e nella riga (D391).
    const bdf = 'https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/813/farmaci/38548';
    const rcpLink = item.getByRole('link', {
      name: /^scheda tecnica \(RCP\) di AMLODIPINA TEVA ITALIA .*, si apre in una finestra nuova$/,
    });
    expect(await rcpLink.getAttribute('href')).toBe(`${bdf}/stampati?ts=RCP`);
    expect(await rcpLink.getAttribute('target')).toBe('_blank');
    expect(await rcpLink.getAttribute('rel')).toBe('noopener noreferrer');
    await item.getByRole('button', { name: 'Aggiungi' }).click();
    const fiLink = page
      .locator('.riga-ricetta')
      .getByRole('link', { name: /^foglio illustrativo di AMLODIPINA TEVA ITALIA/ });
    expect(await fiLink.getAttribute('href')).toBe(`${bdf}/stampati?ts=FI`);
    await page.getByLabel('Bianca (a carico del paziente)').check();
    await expect(page.getByLabel(/Oscura nome e indirizzo/).count()).resolves.toBe(0);
    await page
      .locator('.riga-ricetta')
      .getByRole('button', { name: /TEVA ITALIA/ })
      .click();
    await page.getByLabel('Ripetibile (volte)').fill('2');
    await page.getByLabel('Validità (mesi)').fill('6');
    // Il campo «tdl» delle specifiche del Sistema TS del 12/11/2026 (D447).
    await page.getByLabel(/^Terapia del dolore/).check();
    await page.getByText(/ripetibile 2 volte · validità 6 mesi · terapia del dolore/).waitFor();
    await check(page, 'ricetta bianca ripetibile', true);
    await page.getByRole('button', { name: 'Ricomincia' }).click();
  });

  it('scheda della terapia con lo storico delle prescrizioni (D65)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}/terapie/${therapyId}`);
    await page.getByRole('heading', { name: 'Storico delle prescrizioni' }).waitFor();
    // La ricetta appena inviata ha lo stesso principio attivo: è nello storico, con l'NRE.
    await page.locator('table').getByText(/NRE/).first().waitFor();
    await check(page, 'scheda della terapia', true);
    // D70: si verifica lo stato presso l'ente e, se non è ancora lavorata, si annulla.
    await page.getByRole('button', { name: 'Verifica lo stato presso l’ente' }).first().click();
    await page.getByText('Presso l’ente: Non ancora presa in carico.').waitFor();
    // La verifica ricarica la scheda: con WebKit il motivo scritto durante il ricaricamento si era
    // perso e «Annulla la ricetta» era rimasto spento (giro 964 dell'8/12/2026). Si aspetta la
    // pagina ferma, come dopo ogni caricamento.
    await settle(page);
    await page.getByLabel('Motivo dell’annullamento').first().fill('Prescritta per errore');
    expect(await page.getByLabel('Motivo dell’annullamento').first().inputValue()).toBe(
      'Prescritta per errore',
    );
    await page.getByRole('button', { name: 'Annulla la ricetta' }).first().click();
    // La ricetta resta nello storico, marcata come annullata, con chi e perché.
    await page
      .locator('tr.riga-annullata')
      .getByText(/Annullata il .* da /)
      .first()
      .waitFor();
    await page.locator('tr.riga-annullata').getByText('Prescritta per errore').first().waitFor();
    await check(page, 'storico con una ricetta annullata');
  });

  it('ricetta specialistica dal catalogo, poi lo storico della prestazione (D66)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}/specialistica`);
    // D153: parole in qualunque ordine; nel risultato i due codici della ricetta.
    await page.getByLabel('Prestazione, branca o codice').fill('prova esame');
    await page.locator('.risultato').filter({ hasText: 'Esame di prova' }).waitFor();
    await page.getByLabel('Prestazione, branca o codice').fill('visita');
    await page.locator('.risultato').filter({ hasText: 'Visita di prova' }).waitFor();
    await page
      .locator('.risultato')
      .filter({ hasText: 'Visita di prova' })
      .getByText('Catalogo 89.7 · nomenclatore (DM) 89.7')
      .waitFor();
    await check(page, 'ricetta specialistica', true);
    await page
      .locator('.risultato')
      .filter({ hasText: 'Visita di prova' })
      .getByRole('button', { name: 'Aggiungi' })
      .click();
    // Sulla riga la tariffa indicativa del catalogo, a titolo informativo (D276).
    const toggle = page
      .locator('.righe-ricetta .riga-ricetta')
      .filter({ hasText: 'Visita di prova' })
      .locator('.riga-ricetta-apri');
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    await page
      .getByText(/Tariffa indicativa del catalogo: 20,66\s€, a titolo informativo/)
      .waitFor();
    await check(page, 'riga della specialistica con la tariffa');
    await page.getByLabel('Quesito diagnostico').fill('Quesito di prova');
    // La classe non ha un valore per difetto: la sceglie il medico (D285).
    expect(await page.getByLabel('P – programmata').isChecked()).toBe(false);
    await page.getByLabel('P – programmata').check();
    // Ricetta del medico in un passo (D255): «Firma e invia» salva, controlla e invia.
    await signAndSend(page);
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page.getByRole('link', { name: 'Visita di prova' }).click();
    await page.getByRole('heading', { name: 'Storico delle prescrizioni' }).waitFor();
    await page.getByText('Primo accesso').waitFor();
    await check(page, 'storico della prestazione');
    // «Rinnova» dalla cronologia della cartella (D278): la ricetta nuova già compilata, da firmare.
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page
      .getByRole('button', { name: /^Rinnova la ricetta del .*: Ricetta specialistica SSN$/ })
      .first()
      .click();
    await page.waitForURL(/\/specialistica$/);
    await page
      .locator('.righe-ricetta .riga-ricetta')
      .filter({ hasText: 'Visita di prova' })
      .waitFor();
    expect(await page.getByLabel('Quesito diagnostico').inputValue()).toBe('Quesito di prova');
    await check(page, 'ricetta rinnovata');
    // Le prove dopo trovano la ricetta in corso vuota.
    await page.getByRole('button', { name: 'Ricomincia' }).click();
    await page.getByText('Aggiungi una prestazione dalla ricerca.').waitFor();
  });

  it('codici della tutela della maternità nella ricetta specialistica, con la settimana (D425)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}/specialistica`);
    const exemption = page.getByLabel('Esenzione');
    await exemption
      .locator('option', { hasText: 'M · gravidanza fisiologica, con la settimana di gravidanza' })
      .waitFor({ state: 'attached' });
    await exemption.selectOption('M');
    const week = page.getByLabel('Settimana di gravidanza in cui si esegue la prestazione');
    await week.fill('8');
    await week.blur();
    expect(await week.inputValue()).toBe('08');
    expect(await exemption.inputValue()).toBe('M');
    await check(page, 'esenzione della gravidanza con la settimana');
    // Un altro codice toglie il campo; «Nessuna» lascia la ricetta in corso come prima.
    await exemption.selectOption('M50');
    await week.waitFor({ state: 'detached' });
    await exemption.selectOption('');
  });

  it('un esame cercato fra i farmaci: il rimando a visite ed esami con la stessa ricerca (D279)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}/ricetta`);
    await page.getByLabel('Farmaco, principio attivo, codice AIC o ATC').fill('esame di prova');
    await page.getByText('Nessun risultato per «esame di prova».').waitFor();
    await page.getByRole('link', { name: 'cerca «esame di prova» fra visite ed esami' }).click();
    await page.waitForURL(/\/specialistica\?cerca=/);
    expect(await page.getByLabel('Prestazione, branca o codice').inputValue()).toBe(
      'esame di prova',
    );
    await page.locator('.risultato').filter({ hasText: 'Esame di prova' }).waitFor();
    // Nella pagina dei risultati, dove si prescrivono (D282).
    await page.goto(`${base}/pazienti/${s.richPatient}/esami`);
    await page.getByRole('heading', { level: 1, name: 'Risultati degli esami' }).waitFor();
    await page.getByText(/si prescrivono in Visite ed esami da prescrivere/).waitFor();
    await check(page, 'risultati degli esami con il rimando alla prescrizione');
  });

  it('farmaci prescritti con i colori e la legenda, dentro «Nuova ricetta»; visite ed esami nei loro menu (D152, D246)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
    // La legenda piccola, a due colonne, a destra di «Terapia in corso» (D246).
    await expectLegend(page, 'riepilogo', '#titolo-terapia', '.riquadro-testa');
    const chronic = page.locator('li.farmaco-cronica').filter({ hasText: 'Farmaco di prova 5 mg' });
    await chronic.first().waitFor();
    // Il colore viene davvero dai token: sfondo azzurro e barra blu, con la parola «Cronica».
    await expect(
      chronic.first().evaluate((el) => {
        const css = getComputedStyle(el);
        return [css.backgroundColor, css.borderLeftColor];
      }),
    ).resolves.toEqual(['rgb(211, 232, 250)', 'rgb(31, 111, 178)']);
    // Il tipo lo dicono colore e tratto della barra, spiegati dalla legenda: la parola «Cronica»
    // non occupa posto nella riga, resta per chi usa un lettore di schermo (D248).
    await expect(
      chronic.first().evaluate((el) => getComputedStyle(el).borderLeftStyle),
    ).resolves.toBe('solid');
    await expect(
      chronic.first().locator('.etichetta', { hasText: 'Cronica' }).count(),
    ).resolves.toBe(0);
    await expect(
      chronic.first().locator('.visivamente-nascosto', { hasText: 'Cronica' }).count(),
    ).resolves.toBe(1);
    // Nella legenda gli stessi tratti: continuo, doppio, a puntini; grigio continuo non in corso.
    await expect(
      page
        .locator('.riquadro-testa .legenda-colori .campione')
        .evaluateAll((els) => els.map((e) => getComputedStyle(e).borderLeftStyle)),
    ).resolves.toEqual(['solid', 'double', 'dotted', 'solid']);

    // I farmaci prescritti stanno dentro «Nuova ricetta» (D246); tutti, con le ricette fatte con
    // altri programmi, dal collegamento sotto l'elenco. Il menu resta su «Nuova ricetta».
    const menu = page.getByRole('navigation', { name: 'Sezioni della cartella' });
    await menu.getByRole('link', { name: 'Nuova ricetta', exact: true }).click();
    const prescribedList = page.getByRole('list', { name: 'Farmaci prescritti' });
    await prescribedList.getByRole('listitem').first().waitFor();
    // Un farmaco senza terapia con la sola ricetta annullata non è fra i prescritti (audit D259); con
    // una ricetta inviata, sì. Le due ricette, del giorno prima, le inserisce la prova.
    const yesterday = new Date(s.clock.now().getTime() - 86_400_000);
    const amlodipinePrescription = async (status: 'cancelled' | 'sent', nre: string) =>
      withActor(t.db, s.users.titolare.id, async (tx) => {
        const [rx] = await tx
          .insert(prescription)
          .values({
            patientId: s.richPatient,
            archiveId: s.archives.titolare,
            kind: 'pharma_ssn',
            status,
            nre,
            preparedBy: s.users.titolare.id,
            preparedAt: yesterday,
            signedBy: s.users.titolare.id,
            signedAt: yesterday,
            sentAt: yesterday,
            ...(status === 'cancelled'
              ? {
                  cancelledAt: yesterday,
                  cancelledBy: s.users.titolare.id,
                  cancelReason: 'Prescritta per errore',
                }
              : {}),
          })
          .returning({ id: prescription.id });
        await tx.insert(prescriptionLine).values({
          prescriptionId: rx!.id,
          position: 1,
          drugAic: '038548032',
          drugName: 'AMLODIPINA TEVA ITALIA 5 MG COMPRESSE',
          activeIngredient: 'AMLODIPINA BESILATO',
          quantity: 1,
          posologyText: '1 compressa al giorno',
        });
      });
    await amlodipinePrescription('cancelled', '123A01900000002');
    await page.reload();
    await prescribedList.getByRole('listitem').first().waitFor();
    await expect(
      prescribedList
        .getByRole('listitem')
        .filter({ hasText: /AMLODIPINA/ })
        .count(),
    ).resolves.toBe(0);
    await amlodipinePrescription('sent', '123A01900000001');
    await page.reload();
    await prescribedList
      .getByRole('listitem')
      .filter({ hasText: /AMLODIPINA/ })
      .first()
      .waitFor();
    // La riga aperta sta nel suo riquadro anche dove la colonna è più stretta: le ultime ricette,
    // con l'NRE, vanno a capo invece di uscire a destra e far scorrere il riquadro di lato (D249).
    const openInEditor = page
      .getByRole('list', { name: 'Farmaci prescritti' })
      .getByRole('listitem')
      .filter({ hasText: /AMLODIPINA/ })
      .first();
    await openInEditor.locator('.farmaco-apri').click();
    await openInEditor
      .getByRole('list', { name: /^Ultime ricette di / })
      .getByText(/^NRE /)
      .first()
      .waitFor();
    for (const width of [1100, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(
        openInEditor.evaluate((li) => {
          const right = li.getBoundingClientRect().right + 0.5;
          const parts = [...li.querySelectorAll('.ricette-in-riga li > span')];
          const nre = [...li.querySelectorAll('.ricette-in-riga .codice')];
          const box = li.closest('section')!;
          return {
            inside:
              parts.length > 0 && parts.every((e) => e.getBoundingClientRect().right <= right),
            // Una riga sola: Chrome dà un rettangolo per ogni pezzo di testo, si contano le righe.
            whole:
              nre.length > 0 &&
              nre.every(
                (e) => new Set([...e.getClientRects()].map((r) => Math.round(r.top))).size === 1,
              ),
            sideways: box.scrollWidth > box.clientWidth,
          };
        }),
        `la riga aperta sta nel riquadro a ${width} px`,
      ).resolves.toEqual({ inside: true, whole: true, sideways: false });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await openInEditor.locator('.farmaco-apri').click();
    // La ricetta di prima è stata inviata: si riparte da una nuova, così «Aggiungi» è attivo.
    const restart = page.getByRole('button', { name: 'Nuova ricetta da capo' });
    if (await restart.count()) await restart.click();
    await page
      .getByRole('link', {
        name: 'Tutti i farmaci prescritti, con le ricette fatte con altri programmi',
      })
      .click();
    await page.getByRole('heading', { name: 'Farmaci prescritti', level: 1 }).waitFor();
    await menu.locator('[aria-current="page"]', { hasText: 'Nuova ricetta' }).waitFor();
    await expectLegend(page, 'farmaci prescritti', '.intestazione-riga h1', '.intestazione-riga');
    const occasional = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Prescritti senza terapia in cartella' }) });
    const amlodipine = occasional
      .locator('li.farmaco-non-in-corso')
      .filter({ hasText: /AMLODIPINA/ });
    await amlodipine.first().waitFor();
    // Con WebKit i pulsanti «Aggiungi» erano ancora spenti mentre la pagina finiva di caricarsi
    // (giro 972 dell'8/12/2026): si contano a pagina ferma.
    await settle(page);
    // In vista solo il nome, come si prende e l'ultima ricetta, con giorno e confezioni; il resto
    // è chiuso e si apre col «+» (D246). L'ultima ricetta in una colonna allineata, le voci dalla
    // più recente (D245).
    const rows = await page.locator('.elenco-farmaci > li').evaluateAll((els) =>
      els.map((e) => ({
        last: (e.querySelector('.farmaco-ultima') as HTMLElement).innerText,
        closed:
          (e.querySelector('.farmaco-dettagli') as HTMLElement).hidden &&
          e.querySelector('.farmaco-apri')!.getAttribute('aria-expanded') === 'false',
      })),
    );
    expect(rows.length).toBeGreaterThan(1);
    // «Aggiungi» su ogni farmaco anche nella pagina intera (D249).
    await expect(
      page.locator('.elenco-farmaci > li .farmaco-azione button:not([disabled])').count(),
    ).resolves.toBe(rows.length);
    for (const r of rows) {
      expect(r.closed, `${r.last}: la riga è già aperta`).toBe(true);
      expect(r.last).toMatch(
        /^Ultima ricetta\n(nessuna|\d{2}\/\d{2}\/\d{4} · (\d+ confezion[ei]|confezioni non indicate))(\ncon un altro programma)?$/,
      );
    }
    // «Nessuna» solo se nessuna ricetta è stata inviata o stampata: lo dicono i conti della riga.
    const none = page
      .locator('.elenco-farmaci > li')
      .filter({ has: page.locator('.farmaco-ultima', { hasText: 'nessuna' }) });
    for (const row of await none.all()) {
      await row.locator('.farmaco-apri').click();
      await expect(
        row.locator('.farmaco-conti').innerText(),
        'nessuna ultima ricetta, ma ricette inviate',
      ).resolves.toMatch(/(^|\n)(0 ricette inviate o su carta|nessuna ricetta)/);
      await row.locator('.farmaco-apri').click();
    }
    const column = await page.evaluate(() =>
      [...document.querySelectorAll('.elenco-farmaci .farmaco-ultima')].map(
        (e) => e.getBoundingClientRect().left,
      ),
    );
    // Allineata a meno di un pixel (le righe colorate hanno la barra più spessa).
    expect(
      Math.max(...column) - Math.min(...column),
      'la colonna dell’ultima ricetta è allineata',
    ).toBeLessThanOrEqual(1);
    for (const section of await page.locator('section:has(.elenco-farmaci)').all()) {
      const days = (await section.locator('.farmaco-ultima-data').allInnerTexts()).map((d) =>
        d.split('/').reverse().join('-'),
      );
      expect(days, 'dall’ultima ricetta più recente').toEqual([...days].sort().reverse());
    }
    await check(page, 'farmaci prescritti', true);
    // Col «+» si aprono i dati del farmaco e le sue ultime ricette con l'NRE; poi lo storico.
    const opener = amlodipine.first().locator('.farmaco-apri');
    await opener.click();
    await expect(opener.getAttribute('aria-expanded')).resolves.toBe('true');
    await amlodipine
      .first()
      .getByText(/(inviata|inviate) o su carta/)
      .waitFor();
    await amlodipine
      .first()
      .getByRole('list', { name: /^Ultime ricette di / })
      .getByText(/^NRE /)
      .first()
      .waitFor();
    await check(page, 'farmaci prescritti, una voce aperta');
    await amlodipine.first().getByRole('link', { name: 'Storico completo' }).click();
    await page.getByRole('heading', { name: 'Storico delle prescrizioni' }).waitFor();
    await page.locator('table').getByText(/NRE/).first().waitFor();
    // Dalla pagina intera «Aggiungi» mette il farmaco nella ricetta in corso e apre la ricetta
    // (D249); poi lo si toglie, per le prove che vengono dopo.
    await page.goBack();
    await page.getByRole('heading', { name: 'Farmaci prescritti', level: 1 }).waitFor();
    await amlodipine
      .first()
      .getByRole('button', { name: /^Aggiungi/ })
      .click();
    const added = page.locator('.riga-ricetta').filter({ hasText: /AMLODIPINA/ });
    await added.waitFor();
    await menu.locator('[aria-current="page"]', { hasText: 'Nuova ricetta' }).waitFor();
    await added.locator('.riga-ricetta-apri').click();
    await added.getByRole('button', { name: 'Togli dalla ricetta' }).click();
    await expect(page.locator('.riga-ricetta').count()).resolves.toBe(0);
    await check(page, 'storico di un farmaco senza terapia');

    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page
      .getByRole('navigation', { name: 'Sezioni della cartella' })
      .getByRole('link', { name: 'Visite ed esami prescritti' })
      .click();
    await page.getByRole('heading', { name: 'Visite ed esami prescritti', level: 1 }).waitFor();
    const visits = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Visite', exact: true }) });
    await visits.getByRole('link', { name: 'Visita di prova' }).waitFor();
    await check(page, 'visite ed esami prescritti', true);
  });

  it('prestazione non ancora nel catalogo, scritta a mano: avviso R18 con il motivo, poi inviata (D154)', async () => {
    // L'editor ricorda la ricetta appena inviata: se ne comincia una nuova.
    await freshPrescription(
      page,
      `${base}/pazienti/${s.richPatient}/specialistica`,
      'Ricetta specialistica',
      'Prestazione, branca o codice',
    );
    await page
      .getByRole('button', { name: 'Prestazione non ancora nel catalogo: scrivila a mano' })
      .click();
    await page.getByLabel('Codice del catalogo regionale').fill('NUOVO.1');
    await page.getByLabel('Codice del nomenclatore (DM)').fill('99.99.1');
    await page
      .getByLabel('Descrizione, come nel catalogo della Regione')
      .fill('PRESTAZIONE NUOVA DI PROVA');
    await check(page, 'prestazione scritta a mano');
    await page.getByRole('button', { name: 'Aggiungi in ricetta' }).click();
    // I due codici si leggono già nella riga chiusa (D242).
    await page
      .locator('.riga-ricetta')
      .filter({ hasText: 'PRESTAZIONE NUOVA DI PROVA' })
      .getByText('quantità 1 · catalogo NUOVO.1 · nomenclatore (DM) 99.99.1')
      .waitFor();
    await page.getByLabel('Quesito diagnostico').fill('Quesito di prova');
    await page.getByLabel('P – programmata').check();
    await page.getByRole('button', { name: 'Salva in bozza' }).click();
    await page
      .getByLabel('Motivo per procedere nonostante l’avviso R18')
      .fill('Codice nuovo, il catalogo del programma non è ancora aggiornato');
    await signAndSend(page);
  });

  it('la stessa prestazione già prescritta: l’editor lo dice subito, con data e NRE', async () => {
    // Lo stesso indirizzo dove la prova di prima ha appena inviato la ricetta.
    await freshPrescription(
      page,
      `${base}/pazienti/${s.richPatient}/specialistica`,
      'Ricetta specialistica',
      'Prestazione, branca o codice',
    );
    await page.getByLabel('Prestazione, branca o codice').fill('visita');
    const item = page.locator('.risultato').filter({ hasText: 'Visita di prova' });
    await item.waitFor();
    await item.getByRole('button', { name: 'Aggiungi' }).click();
    await page.getByText(/Già prescritta.*il \d{2}\/\d{2}\/\d{4}/).waitFor();
    await page.getByRole('link', { name: 'storico della prestazione' }).waitFor();
    await check(page, 'avviso di prestazione già prescritta');
  });

  it('visite ed esami già prescritti di nuovo in ricetta, con le ricette che seguono (D375)', async () => {
    // Nella ricetta in corso l'esame di prova: la visita, di un'altra branca, non la raggiunge.
    await freshPrescription(
      page,
      `${base}/pazienti/${s.richPatient}/specialistica`,
      'Ricetta specialistica',
      'Prestazione, branca o codice',
    );
    await page.getByLabel('Prestazione, branca o codice').fill('prova esame');
    await page
      .locator('.risultato')
      .filter({ hasText: 'Esame di prova' })
      .getByRole('button', { name: 'Aggiungi' })
      .click();
    const lines = page.locator('.righe-ricetta .riga-ricetta');
    await lines.filter({ hasText: 'Esame di prova' }).waitFor();
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/visite-ed-esami`);
    await page.getByRole('heading', { name: 'Visite ed esami prescritti', level: 1 }).waitFor();
    await page.getByRole('checkbox', { name: 'Scegli Visita di prova' }).check();
    // Quella scritta a mano non è nel catalogo di oggi: non va in ricetta, e si dice.
    await page.getByRole('checkbox', { name: 'Scegli PRESTAZIONE NUOVA DI PROVA' }).check();
    await check(page, 'visite ed esami scelti da prescrivere di nuovo');
    await page.getByRole('button', { name: 'Prescrivi di nuovo 2 voci' }).click();
    await page.waitForURL(/\/specialistica$/);
    await page
      .getByText('Non messa in ricetta, perché non è nel catalogo in vigore oggi:')
      .waitFor();
    const following = page.getByRole('region', { name: 'Ricette che seguono' });
    await following.getByText('1 prestazione: Visita di prova').waitFor();
    const next = following.getByRole('button', { name: 'Prepara la ricetta che segue' });
    expect(await next.isDisabled()).toBe(true);
    await check(page, 'ricette che seguono');
    // Tolta la ricetta in corso, la visita passa nella ricetta che segue.
    await page.getByRole('button', { name: 'Ricomincia' }).click();
    await next.click();
    await lines.filter({ hasText: 'Visita di prova' }).waitFor();
    expect(await page.getByRole('region', { name: 'Ricette che seguono' }).count()).toBe(0);
    // Le prove dopo trovano la ricetta in corso vuota.
    await page.getByRole('button', { name: 'Ricomincia' }).click();
    await page.getByText('Aggiungi una prestazione dalla ricerca.').waitFor();
  });

  it('esami: valori e intervallo del referto; il valore fuori intervallo con simbolo e parola (D369)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}/esami`);
    // L'intervallo scritto come testo si legge sul referto: nessun segno.
    const text = page.getByRole('cell', { name: '7,1 %' });
    await text.waitFor();
    expect(await text.locator('.esame-segno').count()).toBe(0);
    // Fuori da minimo e massimo: il valore in grassetto, simbolo e parola nel colore degli avvisi.
    const outside = page.getByRole('cell', { name: /^68 U\/L\s*Sopra l’intervallo del referto$/ });
    await outside.waitFor();
    expect(await outside.locator('[data-icona="avviso"]').count()).toBe(1);
    await expect(
      outside.evaluate((el) => [
        getComputedStyle(el).fontWeight,
        getComputedStyle(el.querySelector('.esame-segno')!).color,
      ]),
    ).resolves.toEqual(['700', 'rgb(138, 59, 0)']);
    await check(page, 'esami', true);
    // Gli esami nel tempo (D445): la scheda dell'LDL apre il grafico, i valori e la scheda della
    // Nota 13; il medico sceglie un limite, la fascia diventa gialla e il valore sopra è segnato.
    const ldl = page.getByRole('button', { name: /^Colesterolo LDL di prova 118 mg\/dL/ });
    await ldl.click();
    await page.getByRole('heading', { level: 3, name: /^Colesterolo LDL di prova/ }).waitFor();
    await page
      .getByRole('heading', { level: 4, name: 'Obiettivi dell’LDL per classe di rischio' })
      .waitFor();
    const limit = page.getByRole('group', { name: /^Limite per quest/ });
    await limit.getByLabel('< 100 mg/dL · rischio alto').check();
    await limit.getByRole('button', { name: 'Salva il limite' }).click();
    const chosen = page.locator('.fascia-scelta');
    await chosen.waitFor();
    await expect(chosen.evaluate((el) => getComputedStyle(el).backgroundColor)).resolves.toBe(
      'rgb(255, 228, 92)',
    );
    await expect(ldl.textContent()).resolves.toContain('Sopra il limite scelto: < 100 mg/dL');
    await check(page, 'esami nel tempo con il limite scelto', true);
    // Sotto i campi del referto nuovo l'intervallo previsto (D470): quello del referto e la scheda
    // della Nota 13, con in giallo il limite scelto dal medico; il valore scritto non ci va.
    const row = page.getByRole('group', { name: 'Esame 1' });
    const expected = row.locator('.intervallo-previsto');
    await row.getByLabel('Esame', { exact: true }).fill('Colesterolo LDL');
    await row.getByLabel('Unità di misura', { exact: true }).fill('mg/dL');
    await row.getByLabel('Valore', { exact: true }).fill('123');
    await expected.getByText(/non ancora scritto/).waitFor();
    await row.getByLabel('Max.', { exact: true }).fill('115');
    await expected.getByText('max. 115 mg/dL').waitFor();
    await expected
      .getByRole('heading', { level: 4, name: 'Obiettivi dell’LDL per classe di rischio' })
      .waitFor();
    await expected.locator('.fascia-scelta').getByText('< 100').waitFor();
    expect(await expected.getByText('123').count()).toBe(0);
    await expect(
      row.getByLabel('Valore', { exact: true }).getAttribute('aria-describedby'),
    ).resolves.toBe(await expected.getAttribute('id'));
    await check(page, 'referto nuovo, intervallo previsto', true);
    // Con un'altra unità i numeri della scheda non valgono: resta l'intervallo del referto.
    await row.getByLabel('Unità di misura', { exact: true }).fill('mmol/L');
    await expected.getByText(/non c’è una scheda di una linea guida/).waitFor();
    // La bozza torna vuota per le prove che seguono.
    for (const label of ['Esame', 'Unità di misura', 'Valore', 'Max.']) {
      await row.getByLabel(label, { exact: true }).fill('');
    }
    await expected.waitFor({ state: 'detached' });
    await limit.getByLabel('Nessun limite: solo l’intervallo del referto').check();
    await limit.getByRole('button', { name: 'Salva il limite' }).click();
    await chosen.waitFor({ state: 'detached' });
    // Nelle voci cliniche lo stesso segno, e nel riassunto di una riga le parole (D369).
    await page.goto(`${base}/pazienti/${s.richPatient}/voci?tipo=esame_laboratorio`);
    await page
      .locator('.voce-testo')
      .filter({ hasText: 'Transaminasi di prova' })
      .locator('.esame-segno')
      .waitFor();
  });

  it('ricerca farmaci con filtri, equivalenti e data della banca dati (A6)', async () => {
    await page.goto(`${base}/banche-dati`);
    await page
      .getByLabel('Nome commerciale, principio attivo, codice AIC o ATC')
      .fill('amlodipina');
    await page.locator('.risultato').first().waitFor();
    await page
      .locator('.risultato')
      .filter({ hasText: 'DOC GENERICI' })
      .getByRole('button', { name: 'Mostra gli equivalenti' })
      .click();
    await page.getByRole('table').waitFor();
    // La ditta di ogni generico, nella tabella degli equivalenti (D151).
    await page.getByRole('columnheader', { name: 'Ditta' }).waitFor();
    await page.getByRole('cell', { name: 'EG S.P.A.' }).waitFor();
    await page
      .getByText(/scaricata il/)
      .first()
      .waitFor();
    await check(page, 'ricerca farmaci', true);
  });

  it('la segreteria prepara la ripetizione; il medico la trova da firmare e la firma', async () => {
    const ctx = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      locale: 'it-IT',
    });
    await ctx.clock.setFixedTime(s.clock.now());
    const sec = settling(await ctx.newPage());
    try {
      await loginInBrowser(sec, 'segreteria');
      await sec.goto(`${base}/pazienti/${s.richPatient}`);
      await sec.getByText('Riepilogo clinico').waitFor();
      await sec.getByLabel('Seleziona Farmaco di prova 5 mg da ripetere').check();
      await sec.getByRole('button', { name: /Ripeti 1 terapia/ }).click();
      // Una ricetta: «è nella coda», al singolare (audit D259).
      await sec.getByText('Preparata 1 ricetta: è nella coda «da firmare» del medico.').waitFor();
      await check(sec, 'cartella vista dalla segreteria');
      // La segreteria non scrive le terapie e non ha un archivio suo.
      await expect(sec.getByRole('link', { name: 'Nuova terapia' }).count()).resolves.toBe(0);
      // Degli strumenti dello studio solo gli elenchi, in sola lettura (D175), e le informative per
      // i pazienti, da leggere (D317): niente modelli, impaginazione né Fascicolo.
      await sec
        .getByRole('navigation', { name: 'Sezioni' })
        .getByRole('link', { name: 'Strumenti' })
        .click();
      await sec.getByRole('heading', { level: 2, name: 'Elenchi dello studio' }).waitFor();
      await expect(
        sec
          .getByRole('group', { name: 'Sezione degli strumenti' })
          .getByRole('button')
          .allInnerTexts(),
      ).resolves.toEqual(['Elenchi dello studio', 'Informative per i pazienti']);
      await sec.getByText('qui si consultano', { exact: false }).waitFor();
      await expect(sec.getByRole('button', { name: 'Aggiungi all’elenco' }).count()).resolves.toBe(
        0,
      );
      await check(sec, 'elenchi dello studio, segreteria');
      await expect(
        sec
          .getByRole('navigation', { name: 'Sezioni' })
          .getByRole('link', { name: 'Archivio' })
          .count(),
      ).resolves.toBe(0);
      // I riepiloghi degli archivi che l'hanno confermata, dal menu (D204): due archivi nello
      // scenario, quindi la scelta dell'archivio; il CSV dello stesso archivio e periodo.
      await sec
        .getByRole('navigation', { name: 'Sezioni' })
        .getByRole('link', { name: 'Riepiloghi' })
        .click();
      await sec.getByRole('heading', { level: 1, name: 'Riepiloghi' }).waitFor();
      await sec.getByRole('table', { name: 'Ricette fatte nell’archivio, per tipo' }).waitFor();
      await sec.getByLabel('Archivio').waitFor();
      await check(sec, 'riepiloghi della segreteria', true);
      const href = await sec.getByRole('link', { name: 'Scarica in CSV' }).getAttribute('href');
      const csv = await sec.request.get(`${base}${href}`);
      expect(csv.status()).toBe(200);
    } finally {
      await ctx.close();
    }
    await page.goto(`${base}/ricette`);
    await page.getByRole('heading', { name: 'Da firmare' }).waitFor();
    await page.getByRole('button', { name: 'Firma e invia' }).first().waitFor();
    await check(page, 'ricette da firmare', true);
    await page.getByRole('button', { name: 'Firma e invia' }).first().click();
    await page.getByText(/Ricetta inviata per/).waitFor();
  });

  it('agenda e richieste (D440): la segreteria registra e prenota; il medico sposta e annulla', async () => {
    const tomorrow = studioDayFrom(s.clock.now(), 1);
    const ctx = await browser.newContext({
      viewport: { width: 1024, height: 768 },
      locale: 'it-IT',
    });
    await ctx.clock.setFixedTime(s.clock.now());
    const sec = settling(await ctx.newPage());
    try {
      await loginInBrowser(sec, 'segreteria');
      await sec.getByRole('link', { name: /Richieste dei pazienti da trattare/ }).click();
      await sec.getByRole('heading', { level: 1, name: 'Richieste dei pazienti' }).waitFor();
      await sec.getByText('Nessuna richiesta da trattare.').waitFor();
      // Le richieste come in Ready! (D461): registrata allo sportello, si apre a destra.
      await sec.getByRole('button', { name: 'Registra una richiesta' }).click();
      const add = sec.getByRole('region', { name: 'Registra una richiesta' });
      await add.getByLabel('Cerca il paziente: cognome, nome o codice fiscale').fill(lastName);
      await add.getByRole('button', { name: 'Cerca', exact: true }).click();
      await add
        .getByRole('button', { name: new RegExp(`^${lastName} ${firstName}, nato/a il`) })
        .click();
      await add.getByLabel('Che cosa chiede').selectOption({ label: 'Appuntamento' });
      await add
        .getByLabel('Richiesta, con le parole del paziente')
        .fill('Chiede una visita di controllo');
      await add.getByRole('button', { name: 'Registra la richiesta' }).click();
      await sec.getByText(`Richiesta di ${lastName} ${firstName} registrata.`).waitFor();
      const opened = sec.getByRole('region', { name: new RegExp(`${lastName} ${firstName}`) });
      await opened.getByText('Chiede una visita di controllo').waitFor();
      await opened.getByRole('button', { name: 'Prepara con l’IA' }).click();
      await opened
        .getByText('Per questa richiesta l’IA non ha niente da preparare: si tratta a mano.')
        .waitFor();
      await check(sec, 'richieste dei pazienti', true);
      await sec.getByRole('button', { name: 'Prenota nell’agenda' }).click();
      await sec.getByRole('heading', { level: 1, name: 'Agenda' }).waitFor();
      // La segreteria sceglie il medico; la richiesta resta con il paziente scelto.
      await sec
        .getByLabel('Medico', { exact: true })
        .selectOption({ label: 'Dott.ssa Elena Marchi' });
      await sec
        .getByRole('heading', { level: 2, name: 'Prenota per Dott.ssa Elena Marchi' })
        .waitFor();
      await sec
        .getByText(new RegExp(`^${lastName} ${firstName}`))
        .first()
        .waitFor();
      await sec.getByLabel('Giorno', { exact: true }).fill(tomorrow);
      await sec.getByLabel('Ora', { exact: true }).fill('09:00');
      await sec.getByRole('button', { name: 'Prenota', exact: true }).click();
      await sec.getByText(/: prenotato .* alle 09:00\.$/).waitFor();
      // Un impegno alla stessa ora: l'orario è occupato, si prenota solo confermando.
      await gotoNewPage(sec, `${base}/agenda?giorno=${tomorrow}&medico=${s.users.titolare.id}`);
      await sec.getByLabel('Senza paziente: un impegno del medico').check();
      await sec.getByLabel('Ora', { exact: true }).fill('09:00');
      await sec.getByLabel('Durata').selectOption({ label: '30 minuti' });
      await sec.getByLabel('Nota: l’impegno (obbligatoria)').fill('Riunione dell’AFT');
      await sec.getByRole('button', { name: 'Prenota', exact: true }).click();
      await sec.getByRole('group', { name: 'Orario già occupato' }).waitFor();
      await check(sec, 'agenda, orario già occupato', true);
      await sec.getByRole('button', { name: 'Sì, prenota lo stesso' }).click();
      await sec.getByText('Impegno: prenotato', { exact: false }).waitFor();
      await sec.locator('.agenda-voce').filter({ hasText: 'Riunione dell’AFT' }).waitFor();
      await check(sec, 'agenda della segreteria', true);
      await sec.goto(`${base}/richieste`);
      await sec.getByText('Nessuna richiesta da trattare.').waitFor();
      await sec
        .getByRole('group', { name: 'Schede delle richieste' })
        .getByRole('button', { name: 'Trattate' })
        .click();
      await sec.getByText(/Prenotato il .* alle 09:00$/).waitFor();
    } finally {
      await ctx.close();
    }
    // Il medico vede la sua giornata, sposta l'appuntamento e annulla l'impegno.
    await gotoNewPage(page, `${base}/agenda?giorno=${tomorrow}`);
    const row = page.locator('.agenda-voce').filter({ hasText: `${lastName} ${firstName}` });
    await row.getByText('Prenotato da Lucia Bassi, su richiesta del paziente').waitFor();
    await row.getByRole('button', { name: 'Sposta' }).click();
    const move = page.getByRole('form', { name: 'Sposta l’appuntamento' });
    await move.getByLabel('Ora').fill('10:00');
    await check(page, 'agenda del medico, sposta', true);
    await move.getByRole('button', { name: 'Sposta', exact: true }).click();
    await page.getByText(/^Appuntamento spostato: .* alle 10:00\.$/).waitFor();
    const meeting = page.locator('.agenda-voce').filter({ hasText: 'Riunione dell’AFT' });
    await meeting.getByRole('button', { name: 'Annulla l’appuntamento' }).click();
    await page.getByLabel('Motivo (facoltativo)').fill('Riunione rinviata');
    await page.getByRole('button', { name: 'Sì, annulla l’appuntamento' }).click();
    await meeting.getByText('Annullato', { exact: true }).waitFor();
    await meeting.getByText(': Riunione rinviata').waitFor();
    await check(page, 'agenda del medico', true);
    // Dall'appuntamento si apre la cartella.
    await row.getByRole('link', { name: `${lastName} ${firstName}` }).click();
    await page.waitForURL(`${base}/pazienti/${s.richPatient}`);
    await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
  });

  it('tipo di terapia sulla riga (D283): la segreteria propone, il medico conferma; un farmaco nuovo diventa terapia', async () => {
    const [before] = await t.db
      .select()
      .from(therapy)
      .where(
        and(eq(therapy.patientId, s.richPatient), eq(therapy.drugName, 'Farmaco di prova 5 mg')),
      );
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'it-IT',
    });
    await ctx.clock.setFixedTime(s.clock.now());
    const sec = settling(await ctx.newPage());
    try {
      await loginInBrowser(sec, 'segreteria');
      await freshPrescription(
        sec,
        `${base}/pazienti/${s.richPatient}/ricetta`,
        'Nuova ricetta',
        'Farmaco, principio attivo, codice AIC o ATC',
      );
      await sec
        .getByRole('list', { name: 'Farmaci prescritti' })
        .getByRole('button', { name: 'Aggiungi Farmaco di prova 5 mg' })
        .click();
      const row = sec.locator('.riga-ricetta').filter({ hasText: 'Farmaco di prova 5 mg' });
      // Il tipo di terapia della riga lo dicono i colori della legenda, come nei farmaci
      // prescritti: la terapia collegata è cronica (D429).
      await expect.poll(() => row.getAttribute('class')).toMatch(/\bfarmaco-cronica\b/);
      await row
        .getByText('Tipo di terapia: Cronica', { exact: true })
        .waitFor({ state: 'attached' });
      await row.getByRole('button', { name: /Farmaco di prova 5 mg/ }).click();
      // La terapia collegata: il tipo parte dalla scheda, senza «prescrizione occasionale».
      await expect(row.getByLabel('Tipo di terapia').inputValue()).resolves.toBe('chronic');
      await row.getByText('Come nella scheda della terapia.').waitFor();
      await row.getByLabel('Tipologia').selectOption('S');
      await row.getByLabel('Medico suggeritore').fill('Dr. Specialista di prova');
      await row.getByText(/È una proposta per il medico/).waitFor();
      // La S della legenda accanto al nome del farmaco.
      await row.locator('.riga-ricetta-testa').getByTitle('Suggerita dallo specialista').waitFor();
      await check(sec, 'tipo di terapia proposto dalla segreteria');
      await sec.getByRole('button', { name: 'Prepara la ricetta' }).click();
      await sec.getByRole('button', { name: 'Manda alla firma del medico' }).click();
      await sec.getByText('La ricetta è nella coda «da firmare» del medico.').waitFor();
    } finally {
      await ctx.close();
    }
    // Il medico la trova da firmare: decide sulla proposta, poi firma.
    await gotoNewPage(page, `${base}/ricette`);
    const panel = page
      .locator('.pannello-invio')
      .filter({ hasText: 'Proposte della segreteria sul tipo di terapia' });
    await panel.getByText(/Proposta della segreteria · Chiede la decisione del medico/).waitFor();
    const sign = panel.getByRole('button', { name: 'Firma e invia' });
    await expect(sign.isDisabled()).resolves.toBe(true);
    await check(page, 'proposta della segreteria da decidere', true);
    await panel.getByLabel(/Conferma la proposta/).check();
    await sign.click();
    await page.getByText(/Ricetta inviata per/).waitFor();
    const [after] = await t.db.select().from(therapy).where(eq(therapy.id, before!.id));
    expect(after).toMatchObject({ suggestedS: true, suggestedByName: 'Dr. Specialista di prova' });
    // Le prove dopo trovano la terapia com'era.
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(therapy)
        .set({ suggestedS: false, suggestedByName: before!.suggestedByName })
        .where(eq(therapy.id, before!.id)),
    );

    // Il medico segna «Cronica» su un farmaco della ricerca: alla firma la terapia c'è.
    await freshPrescription(
      page,
      `${base}/pazienti/${s.richPatient}/ricetta`,
      'Nuova ricetta',
      'Farmaco, principio attivo, codice AIC o ATC',
    );
    await page.getByLabel('Farmaco, principio attivo, codice AIC o ATC').fill('amlodipina');
    await page
      .locator('.risultato')
      .filter({ hasText: 'TEVA ITALIA' })
      .getByRole('button', { name: 'Aggiungi' })
      .click();
    const line = page.locator('.riga-ricetta').filter({ hasText: 'TEVA ITALIA' });
    await line.getByRole('button', { name: /TEVA ITALIA/ }).click();
    await line.getByText(/la terapia in cartella non si crea/).waitFor();
    // Prescrizione occasionale: nessun colore; con il tipo, il colore della legenda (D429).
    await expect(line.getAttribute('class')).resolves.not.toMatch(/\bfarmaco\b/);
    await line.getByLabel('Tipo di terapia').selectOption('as_needed');
    await line.getByText(/Alla firma si crea la terapia in cartella/).waitFor();
    await expect.poll(() => line.getAttribute('class')).toMatch(/\bfarmaco-al-bisogno\b/);
    await line.getByLabel('Tipo di terapia').selectOption('chronic');
    await expect.poll(() => line.getAttribute('class')).toMatch(/\bfarmaco-cronica\b/);
    await line
      .getByText('Tipo di terapia: Cronica', { exact: true })
      .waitFor({ state: 'attached' });
    await line.getByLabel('Posologia').fill('1 compressa al mattino');
    // In ricetta SSN «Non rimborsabile SSN» non si segna: va in ricetta bianca.
    await expect(line.getByLabel(/Non rimborsabile SSN/).isDisabled()).resolves.toBe(true);
    await check(page, 'tipo di terapia sulla riga di un farmaco nuovo');
    await line.getByRole('button', { name: /TEVA ITALIA/ }).click();
    await line.getByText(/terapia cronica/).waitFor();
    await page.getByRole('button', { name: 'Salva in bozza' }).click();
    await page.getByRole('heading', { name: 'Controlli prima dell’invio' }).waitFor();
    await signAndSend(page);
    const made = await t.db
      .select()
      .from(therapy)
      .where(and(eq(therapy.patientId, s.richPatient), eq(therapy.drugAic, '038548032')));
    const created = made.find(
      (x) => x.status === 'active' && x.frequency === '1 compressa al mattino',
    );
    // I dati del farmaco dalla banca dati in uso (anagrafica AIFA ed elenco di classe A d'esempio).
    expect(created, JSON.stringify(made)).toMatchObject({
      kind: 'chronic',
      atc: 'C08CA01',
      drugClass: 'A',
      createdBy: s.users.titolare.id,
    });
    // Le prove dopo non la trovano in corso (la prova dei farmaci carenti ne fa una sua).
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(therapy)
        .set({ status: 'ended', endOn: studioDate(s.clock.now()) })
        .where(eq(therapy.id, created!.id)),
    );
  });

  it('più cartelle aperte insieme (D68): schede, ritorno alla pagina lasciata, ricetta ricordata', async () => {
    const otherId = s.patients.titolare.find((x) => x !== s.richPatient)!;
    const [other] = await t.db.select().from(patient).where(eq(patient.id, otherId));
    // Ricetta in corso per il primo paziente, non ancora preparata.
    await freshPrescription(
      page,
      `${base}/pazienti/${s.richPatient}/ricetta`,
      'Nuova ricetta',
      'Farmaco, principio attivo, codice AIC o ATC',
    );
    await page.getByLabel('Farmaco, principio attivo, codice AIC o ATC').fill('amlodipina');
    const item = page.locator('.risultato').filter({ hasText: 'NORVASC' });
    await item.waitFor();
    await item.getByRole('button', { name: 'Aggiungi' }).click();
    // Il secondo paziente: la sua cartella diventa quella attiva.
    await page.goto(`${base}/pazienti/${otherId}`);
    await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
    const bar = page.getByRole('navigation', { name: 'Cartelle aperte' });
    await expect(bar.locator('a[aria-current="page"]').innerText()).resolves.toContain(
      other!.lastName,
    );
    await check(page, 'cartelle aperte', true);
    // Dalla scheda si torna alla ricetta lasciata a metà, con la riga ancora lì.
    // Etichetta esatta: cognome e nome all'inizio. I nomi inventati cambiano a ogni giro e un
    // altro paziente può avere lo stesso nome come cognome (o viceversa).
    const escape = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await bar
      .getByRole('link', {
        name: new RegExp(`^${escape(lastName)} ${escape(firstName)}(?![\\p{L}'])`, 'u'),
      })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Nuova ricetta' }).waitFor();
    await page.locator('.riga-ricetta').filter({ hasText: 'NORVASC' }).waitFor();
    // Chiudere una scheda non tocca le altre.
    await bar
      .getByRole('button', { name: `Chiudi la cartella di ${other!.lastName} ${other!.firstName}` })
      .click();
    await expect(bar.getByRole('link').count()).resolves.toBe(1);
  });

  it('nuova terapia dalla banca dati: controlli della scheda, lettura per il paziente, unità al giorno (D80)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page.getByRole('link', { name: 'Nuova terapia' }).click();
    await page.getByRole('heading', { level: 1, name: 'Nuova terapia' }).waitFor();
    // Senza farmaco la scheda non si salva, e lo dice.
    await page.getByRole('button', { name: 'Salva la scheda' }).click();
    await page.getByText('La scheda non si può salvare:').waitFor();
    await page
      .getByText('Scegli un farmaco dalla banca dati o scrivine il nome.')
      .first()
      .waitFor();
    await page.getByLabel('Farmaco, principio attivo, codice AIC o ATC').fill('amlodipina');
    const item = page.locator('.risultato').filter({ hasText: 'AMLODIPINA EG' });
    await item.waitFor();
    await item.getByRole('button', { name: 'Scegli' }).click();
    await page.getByRole('button', { name: 'Cambia farmaco' }).waitFor();
    await page.getByLabel('Dose', { exact: true }).fill('1');
    await page.getByLabel('Unità', { exact: true }).selectOption('compressa');
    await page.getByLabel('Frequenza').selectOption('2 volte al giorno');
    await page.getByLabel('Momento').selectOption('la sera');
    await page.getByLabel('Via', { exact: true }).selectOption('per bocca');
    await page.getByText('1 compressa due volte al giorno, la sera, per bocca').waitFor();
    await expect(
      page.getByLabel('Unità al giorno, per il contatore (R11)').inputValue(),
    ).resolves.toBe('2');
    await page.getByLabel('Istruzioni per il paziente').fill('Dopo cena.');
    // Non sostituibile senza il codice della motivazione: R13, vicino al campo. I codici sono
    // quelli delle linee guida del Sistema TS, dai dati della regola in vigore (D273).
    await page.getByLabel(/Non sostituibile/).check();
    await expect(
      page
        .getByLabel('Motivazione (linee guida del Sistema TS)')
        .locator('option')
        .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value)),
    ).resolves.toEqual(['', '1', '2', '3', '4']);
    await page.getByRole('button', { name: 'Salva la scheda' }).click();
    await page
      .getByText('Non sostituibile: scegli il codice della motivazione (R13).')
      .first()
      .waitFor();
    await check(page, 'nuova terapia con gli errori', true);
    await page.getByLabel(/Non sostituibile/).uncheck();
    await page.getByRole('button', { name: 'Salva la scheda' }).click();
    await page.getByText('Terapia aggiunta.').waitFor();
    await page.getByRole('heading', { level: 1, name: /AMLODIPINA EG 5 MG/ }).waitFor();
    newTherapyUrl = page.url();
    await check(page, 'scheda della terapia nuova', true);
  });

  it('modifica della scheda: unità al giorno corrette a mano, poi salvate', async () => {
    await page.goto(newTherapyUrl);
    await page.getByRole('link', { name: 'Modifica', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: /Modifica: AMLODIPINA EG/ }).waitFor();
    await page.getByLabel('Dose', { exact: true }).fill('1/2');
    await expect(
      page.getByLabel('Unità al giorno, per il contatore (R11)').inputValue(),
    ).resolves.toBe('1');
    await page.getByLabel('Unità al giorno, per il contatore (R11)').fill('0,75');
    await page.getByText(/Corretta a mano; dal calcolo verrebbe 1/).waitFor();
    await check(page, 'modifica della terapia', true);
    await page.getByRole('button', { name: 'Salva la scheda' }).click();
    await page.getByText('Scheda della terapia salvata.').waitFor();
    await page.locator('.dati').getByText('0,75').waitFor();
  });

  it('sospensione per reazione avversa: la reazione va in testata; poi si riprende (D81)', async () => {
    await page.goto(newTherapyUrl);
    await page.getByRole('button', { name: 'Sospendi…' }).click();
    await page.getByRole('heading', { name: 'Sospendi la terapia' }).waitFor();
    await page.getByRole('button', { name: 'Sospendi la terapia' }).click();
    await page.getByText('Scrivi il motivo della sospensione.').waitFor();
    await page.getByLabel('Motivo della sospensione').fill('Reazione cutanea di prova');
    await page.getByLabel(/È una reazione avversa/).check();
    await page.getByLabel('Reazione osservata (facoltativa)').fill('Eritema di prova');
    // La segnalazione di farmacovigilanza (D82, D202): le pagine AIFA, in una scheda nuova.
    const report = page.getByRole('link', {
      name: 'come segnalare una sospetta reazione avversa (AIFA)',
    });
    await expect(report.getAttribute('href')).resolves.toBe(
      'https://www.aifa.gov.it/content/segnalazioni-reazioni-avverse',
    );
    await expect(report.getAttribute('rel')).resolves.toBe('noreferrer');
    await expect(
      page.getByRole('link', { name: 'segnala online (AIFA)' }).getAttribute('href'),
    ).resolves.toBe('https://servizionline.aifa.gov.it/schedasegnalazioni/#/');
    await check(page, 'sospensione della terapia');
    await page.getByRole('button', { name: 'Sospendi la terapia' }).click();
    await page
      .getByText(/Terapia sospesa\. La reazione a AMLODIPINA BESILATO è ora tra le allergie/)
      .waitFor();
    await page.locator('.testata-avvisi').getByText('Allergia: AMLODIPINA BESILATO').waitFor();
    await page.getByText(/Motivo: Reazione cutanea di prova/).waitFor();
    // Dopo la sospensione la segnalazione resta offerta.
    await page.getByRole('link', { name: 'segnala online (AIFA)' }).waitFor();
    await check(page, 'terapia sospesa', true);
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page.getByRole('heading', { name: 'Terapie sospese' }).waitFor();
    await page.getByRole('link', { name: /AMLODIPINA EG 5 MG/ }).click();
    await page.getByRole('button', { name: 'Riprendi' }).click();
    await page.getByText('Terapia ripresa: è di nuovo tra quelle in corso.').waitFor();
  });

  it('schema orario stampabile: momenti della giornata, fino a quando, istruzioni', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}/schema-orario`);
    await page.getByRole('heading', { name: 'Schema orario della terapia' }).waitFor();
    const evening = page.getByRole('region', { name: 'Sera' });
    await evening.getByText(/AMLODIPINA EG/).waitFor();
    await evening.getByText('Dopo cena.').waitFor();
    // La terapia riservata resta fuori finché il medico non la include.
    await expect(page.getByText('Farmaco riservato di prova').count()).resolves.toBe(0);
    await page.getByLabel(/Includi le terapie riservate/).check();
    await page.getByText('Farmaco riservato di prova').waitFor();
    await check(page, 'schema orario', true);
    // Su carta restano solo il foglio e le sue tabelle.
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.app-header').isVisible()).resolves.toBe(false);
    await expect(page.locator('.no-stampa').isVisible()).resolves.toBe(false);
    await expect(page.locator('.foglio-schema').isVisible()).resolves.toBe(true);
    await page.emulateMedia({ media: 'screen' });
  });

  it('anagrafica: si correggono i recapiti dalla cartella, con l’errore spiegato', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page.getByRole('button', { name: 'Modifica i recapiti' }).click();
    await page.getByLabel('Telefono').fill('011 000 0000');
    await page.getByLabel('Email', { exact: true }).fill('non-una-email');
    await check(page, 'modifica dei recapiti', true);
    await page.getByRole('button', { name: 'Salva i recapiti' }).click();
    await page.getByText(/^Email:/).waitFor();
    await page.getByLabel('Email', { exact: true }).fill('');
    await page.getByRole('button', { name: 'Salva i recapiti' }).click();
    await page.getByText('Recapiti salvati.').waitFor();
    await page.locator('.dati').getByText('011 000 0000').waitFor();
  });

  it('archivio del titolare: che cosa vede la segreteria ed esportazione completa (D84)', async () => {
    await page.goto(base);
    await page
      .getByRole('navigation', { name: 'Sezioni' })
      .getByRole('link', { name: 'Archivio' })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Archivio' }).waitFor();
    // Pagina corta: la barra delle cartelle aperte resta alta quanto le sue schede.
    const bar = await page
      .locator('.schede-aperte-contenitore')
      .evaluate((el) => el.getBoundingClientRect().height);
    expect(bar).toBeLessThan(120);
    const summary = page.getByLabel(/La segreteria legge il riepilogo clinico/);
    await expect(summary.isChecked()).resolves.toBe(false);
    await summary.check();
    await page.getByText('La segreteria legge il riepilogo clinico: acceso.').waitFor();
    await summary.uncheck();
    await page.getByText('La segreteria legge il riepilogo clinico: spento.').waitFor();
    await check(page, 'archivio', true);
    // Una sezione alla volta, come in Strumenti (D244): l'esportazione dal suo pulsante.
    await archiveSection(page, 'Esportazione completa');
    const link = page.getByRole('link', { name: /Scarica in JSON/ });
    await expect(link.getAttribute('href')).resolves.toBe('/api/esportazione?formato=json');
    const res = await page.request.get(`${base}/api/esportazione?formato=json`);
    expect(res.status()).toBe(200);
    expect((await res.json()).formato).toBe('mmg-esportazione');
  });

  it('credenziali dei servizi: mai rilette; codice di sessione revocato, chiesto e attivato (D100–D102)', async () => {
    await page.goto(base);
    // Credenziali, password e uscita stanno nel menu del nome, in alto a destra (D244).
    await page.locator('.utente-apri').click();
    await page.locator('.utente').getByRole('link', { name: 'Credenziali' }).click();
    await page.getByRole('heading', { level: 1, name: 'Credenziali dei servizi' }).waitFor();
    const regionalCreds = page.getByRole('region', { name: regionalCredentials().name });
    await regionalCreds.getByText(/Impostate: utente/).waitFor();
    // Le credenziali salvate non tornano nei campi.
    await expect(regionalCreds.getByLabel('Password', { exact: true }).inputValue()).resolves.toBe(
      '',
    );
    await expect(regionalCreds.getByLabel('PIN', { exact: true }).inputValue()).resolves.toBe('');
    await check(page, 'credenziali dei servizi', true);
    const byEmail = regionalCreds.getByRole('group', {
      name: 'In alternativa: codice di sessione via email',
    });
    const regional = regionalCreds.getByRole('group', { name: 'Accesso regionale con SPID o CIE' });
    await byEmail.getByRole('button', { name: 'Revoca il codice' }).click();
    await byEmail.getByText(/^Non attivo/).waitFor();
    // La pagina Oggi avvisa e porta alla pagina giusta.
    await page
      .getByRole('navigation', { name: 'Sezioni' })
      .getByRole('link', { name: 'Oggi' })
      .click();
    await page
      .getByText('Accesso regionale per le ricette SSN non attivo: entra con SPID o CIE.')
      .waitFor();
    await check(page, 'oggi con gli avvisi dei servizi');
    await page.getByRole('link', { name: 'Apri «Credenziali dei servizi»' }).click();
    // Codice via email: chiesto e attivato.
    await byEmail.getByRole('button', { name: 'Chiedi il codice' }).click();
    await byEmail.getByText(/Ambiente di prova/).waitFor();
    await byEmail.getByRole('button', { name: 'Attiva' }).click();
    await byEmail.getByText(/^Attivo fino al \d{2}\/\d{2}\/\d{4} alle \d{2}:\d{2}\.$/).waitFor();
    // Accesso regionale con SPID o CIE (D109): la pagina regionale simulata, poi il ritorno.
    await regional.getByRole('button', { name: 'Entra con SPID o CIE' }).click();
    await page.getByRole('heading', { level: 1, name: 'Accesso regionale simulato' }).waitFor();
    await check(page, 'pagina regionale simulata');
    await page.getByRole('button', { name: 'Entra con SPID (simulato)' }).click();
    await page.getByText('Accesso regionale attivo: puoi mandare le ricette SSN.').waitFor();
    await regional.getByText(/^Attivo fino al \d{2}\/\d{2}\/\d{4} alle \d{2}:\d{2}\.$/).waitFor();
    expect(new URL(page.url()).search).toBe('');
  });

  it('certificato di malattia: compilato, controllato, inviato; copia in PDF e continuazione (tappa 8)', async () => {
    // Lavoratore adulto con la residenza in anagrafica (dati inventati).
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(patient)
        .set({
          birthDate: '1980-05-05',
          residenceStreet: 'Via di Prova',
          residenceNumber: '',
          residencePostalCode: '10121',
          residenceTown: 'Torino',
          residenceProvince: 'TO',
        })
        .where(eq(patient.id, s.richPatient)),
    );
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page.getByRole('link', { name: 'Certificati', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: 'Certificati di malattia' }).waitFor();
    await page.getByRole('button', { name: 'Nuovo certificato' }).click();
    const end = studioDayFrom(s.clock.now(), 2);
    await page.getByLabel('Prognosi a tutto il').fill(end);
    await page.getByLabel('Codice ICD-9-CM').fill('487.1');
    await page.getByLabel('Diagnosi', { exact: true }).fill('Sindrome influenzale di prova');
    await expect(
      page
        .getByRole('group', { name: 'Residenza o domicilio abituale' })
        .getByLabel('Via o piazza')
        .inputValue(),
    ).resolves.toBe('Via di Prova');
    await page.getByRole('button', { name: 'Salva e controlla' }).click();
    await page.getByText('Nessun problema nei controlli: si può inviare.').waitFor();
    await check(page, 'modulo del certificato', true);
    await page.getByRole('button', { name: 'Firma e invia all’INPS' }).click();
    const card = page.locator('.scheda-certificato').filter({ hasText: 'Inviato' }).first();
    await card.getByText(/protocollo SIM\d+/).waitFor();
    const href = await card
      .getByRole('link', { name: 'Copia per il lavoratore (PDF)' })
      .getAttribute('href');
    const res = await page.request.get(`${base}${href}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('application/pdf');
    await card.getByRole('button', { name: 'Continuazione' }).click();
    await page.getByText('Continuazione preparata: è tra le bozze.').waitFor();
    await page.locator('.scheda-certificato').filter({ hasText: 'Bozza' }).first().waitFor();
    await check(page, 'elenco dei certificati', true);
  });

  it('certificati di malattia non arrivati all’INPS (D324): in Oggi il contatore porta all’elenco, il nome alla cartella', async () => {
    // Un certificato firmato che l'INPS non ha ricevuto, come dopo un invio non riuscito.
    const created = await page.request.post(`${base}/api/pazienti/${s.richPatient}/certificati`, {
      data: {
        tipo: 'I',
        visita: 'A',
        dataInizio: studioDate(s.clock.now()),
        dataFine: studioDayFrom(s.clock.now(), 2),
        codiceDiagnosi: '487.1',
        noteDiagnosi: 'Sindrome influenzale di prova',
      },
    });
    expect(created.status()).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const set = (values: Partial<typeof sickLeaveCertificate.$inferInsert>) =>
      t.db.update(sickLeaveCertificate).set(values).where(eq(sickLeaveCertificate.id, id));
    await set({
      status: 'error',
      lastErrorKind: 'unreachable',
      signedBy: s.users.titolare.id,
      signedAt: s.clock.now(),
    });
    try {
      const [rich] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
      const name = `${rich!.firstName} ${rich!.lastName}`;
      await gotoNewPage(page, base);
      await page
        .getByRole('link', { name: /^Certificati di malattia da inviare all’INPS \d+$/ })
        .click();
      // Il contatore porta all'elenco più sotto, con il fuoco sul titolo.
      const heading = page.getByRole('heading', {
        level: 3,
        name: 'Certificati di malattia da inviare all’INPS',
      });
      await expect.poll(() => heading.evaluate((el) => el === document.activeElement)).toBe(true);
      const item = page
        .getByRole('listitem')
        .filter({ hasText: 'invio non riuscito' })
        .filter({ has: page.getByRole('link', { name }) });
      await item.waitFor();
      await check(page, 'Oggi con i certificati di malattia da inviare', true);
      await item.getByRole('link', { name }).click();
      await page.getByRole('heading', { level: 1, name: 'Certificati di malattia' }).waitFor();
    } finally {
      // Di nuovo una bozza, come prima della firma: fuori dalla coda per le prove che seguono.
      await set({ status: 'draft', lastErrorKind: null, signedBy: null, signedAt: null });
    }
  });

  it('certificato di malattia su carta (D325): dopo un invio non riuscito, con le stampe e le istruzioni per il lavoratore', async () => {
    // Un certificato firmato che non è partito: il servizio dell'INPS non si raggiungeva.
    const created = await page.request.post(`${base}/api/pazienti/${s.richPatient}/certificati`, {
      data: {
        tipo: 'I',
        visita: 'A',
        dataInizio: studioDate(s.clock.now()),
        dataFine: studioDayFrom(s.clock.now(), 2),
        codiceDiagnosi: '487.1',
        noteDiagnosi: 'Sindrome influenzale di prova',
      },
    });
    expect(created.status()).toBe(201);
    const { id } = (await created.json()) as { id: string };
    await t.db
      .update(sickLeaveCertificate)
      .set({
        status: 'error',
        lastErrorKind: 'unreachable',
        lastErrorMessage: 'Servizio INPS non raggiungibile (prova)',
        signedBy: s.users.titolare.id,
        signedAt: s.clock.now(),
      })
      .where(eq(sickLeaveCertificate.id, id));
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/certificati`);
    await page.getByRole('heading', { level: 1, name: 'Certificati di malattia' }).waitFor();
    const card = page
      .locator('.scheda-certificato')
      .filter({ hasText: 'Servizio INPS non raggiungibile (prova)' });
    const paper = card.getByRole('group', { name: 'Su carta, se la trasmissione non è possibile' });
    // Il motivo parte dall'errore dell'ultimo invio.
    await expect(paper.getByLabel('Perché su carta').inputValue()).resolves.toBe(
      'Servizio INPS non raggiungibile (prova)',
    );
    await check(page, 'certificato da rilasciare su carta', true);
    await paper.getByRole('button', { name: 'Rilascia su carta' }).click();
    await card.getByText(/^Rilasciato su carta: stampa il certificato per l’INPS/).waitFor();
    await card.getByText('Cartaceo', { exact: true }).waitFor();
    const worker = card.getByRole('group', { name: 'Che cosa fa il lavoratore' });
    await worker
      .getByText(/entro due giorni dal rilascio/)
      .first()
      .waitFor();
    // Niente email né SMS: il certificato su carta si consegna su carta.
    await expect(card.getByRole('button', { name: 'Email al lavoratore' }).count()).resolves.toBe(
      0,
    );
    for (const [name, file] of [
      ['Certificato per l’INPS (PDF)', 'certificato-cartaceo'],
      ['Attestato per il datore di lavoro (PDF)', 'attestato-cartaceo'],
    ] as const) {
      const href = await card.getByRole('link', { name }).getAttribute('href');
      const res = await page.request.get(`${base}${href}`);
      expect(res.status(), name).toBe(200);
      expect(res.headers()['content-type']).toBe('application/pdf');
      expect(res.headers()['content-disposition']).toContain(file);
    }
    await check(page, 'certificato rilasciato su carta', true);
  });

  it('scale e punteggi: il modulo della fonte, il totale del medico, i totali nel tempo (D390)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page
      .getByRole('navigation', { name: 'Sezioni della cartella' })
      .getByRole('link', { name: 'Scale e punteggi' })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Scale e punteggi' }).waitFor();
    await settle(page);
    await page.getByLabel('Scala da compilare').selectOption('cha2ds2-vasc/aifa-nota-97-2026');
    const form = page.getByRole('form', { name: 'CHA₂DS₂-VASc' });
    await form.waitFor();
    // Accanto al modulo la tabella della fonte: una riga per ogni totale, da 0 a 9, e l'avviso
    // sotto la riga con il valore fuori dal suo intervallo (D394).
    const source = page.getByRole('table', { name: /^Tab\. 2 Rischio cardioembolico/ });
    await expect(source.locator('tbody tr:not(.riga-avviso)').count()).resolves.toBe(10);
    await expect(source.locator('tbody tr.riga-avviso').count()).resolves.toBe(1);
    // Il modulo aperto, con la fonte: accessibilità, bersagli di 44 px e tablet.
    await check(page, 'scala CHA₂DS₂-VASc', true);
    // Una risposta per voce, la prima; il totale lo scrive il medico: il programma non lo riempie.
    const items = form.locator('fieldset.voce-scala');
    await expect(items.count()).resolves.toBe(7);
    for (let i = 0; i < 7; i++) await items.nth(i).getByRole('radio').first().check();
    await expect(form.getByLabel(/^Totale/).inputValue()).resolves.toBe('');
    await form.getByLabel(/^Totale/).fill('0');
    await form.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Scala registrata tra le voci cliniche.').waitFor();
    const history = page.getByRole('table', { name: 'Totali scritti dal medico' });
    await history.getByRole('cell', { name: 'aifa-nota-97-2026', exact: true }).first().waitFor();
    await check(page, 'totali della scala', true);
  });

  it('voci cliniche, parametri con l’andamento, privacy e piani dalla cartella (tappa 9)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page
      .getByRole('navigation', { name: 'Sezioni della cartella' })
      .getByRole('link', { name: 'Voci cliniche' })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();
    // Anche qui un cambio di pagina dentro l'interfaccia, con parti che arrivano dopo (giro 707).
    await settle(page);
    // Un problema nuovo, poi annullato con il motivo: resta in elenco, segnato.
    await page.getByLabel('Descrizione').fill('Problema della prova nel browser');
    // Con l'elenco ICD-10-IM d'esempio in uso la classificazione si sceglie (D311): qui ICD-9-CM,
    // detta esplicitamente perché dal 2027 il programma propone ICD-10-IM.
    await page
      .getByRole('group', { name: 'Classificazione del codice' })
      .getByLabel('ICD-9-CM', { exact: true })
      .check();
    // Il codice si cerca nel catalogo ICD-9-CM per descrizione (D186); la descrizione già scritta resta.
    await page.getByRole('button', { name: 'Cerca il codice per descrizione' }).click();
    await page.getByRole('searchbox').fill('ipertensione non specificata');
    await page.getByRole('button', { name: 'Usa 401.9' }).waitFor();
    // Accessibilità, bersagli di 44 px e tablet anche con la ricerca aperta e i risultati.
    await check(page, 'ricerca delle diagnosi', true);
    await page.getByRole('button', { name: 'Usa 401.9' }).click();
    await expect(page.getByLabel('Codice ICD-9-CM').inputValue()).resolves.toBe('401.9');
    await page.getByText('Ipertensione essenziale non specificata').waitFor();
    await expect(page.getByLabel('Descrizione').inputValue()).resolves.toBe(
      'Problema della prova nel browser',
    );
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Voce registrata.').waitFor();
    // Durante il salvataggio il modulo è spento: il fuoco va all'esito, non alla pagina (D259).
    // L'esito prende il fuoco con un effetto, dopo che il testo è già comparso: si aspetta (WebKit, D336).
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''))
      .toBe('Voce registrata.');
    const item = page.locator('.voce').filter({ hasText: 'Problema della prova nel browser' });
    await item.waitFor();
    await check(page, 'voci cliniche', true);
    await item.getByRole('button', { name: /Annulla la voce/ }).click();
    await item.getByLabel('Motivo dell’annullamento').fill('Inserita per prova');
    await check(page, 'annullamento di una voce');
    await item.getByRole('button', { name: 'Conferma l’annullamento' }).click();
    await page
      .locator('.voce-annullata')
      .filter({ hasText: 'Motivo dell’annullamento: Inserita per prova' })
      .waitFor();
    // Un problema in ICD-10-IM (D311): il codice dall'elenco alla data della voce, poi quello
    // ICD-9-CM per il Profilo e i certificati, scelto fra quelli della tabella di transcodifica.
    const classification = page.getByRole('group', { name: 'Classificazione del codice' });
    await classification.getByLabel('ICD-10-IM', { exact: true }).check();
    await page.getByLabel('Descrizione').fill('Ipertensione codificata in ICD-10-IM');
    await expect(page.getByLabel('Codice ICD-10-IM').inputValue()).resolves.toBe('');
    await page.getByRole('button', { name: 'Cerca il codice per descrizione' }).click();
    await page.getByLabel('Elenco ICD-10-IM: parole della diagnosi o codice').fill('ipertensione');
    await page.getByRole('button', { name: 'Usa I10' }).click();
    await expect(page.getByLabel('Codice ICD-10-IM').inputValue()).resolves.toBe('I10');
    await page.getByText('I10 · Ipertensione arteriosa essenziale').waitFor();
    // Due codici ICD-9-CM nella tabella: nessuno scelto finché non lo sceglie il medico.
    await page.getByText(/collega I10 a 2 codici ICD-9-CM: scegli quello/).waitFor();
    const output = page.getByLabel('Codice ICD-9-CM per il Profilo e i certificati');
    await expect(output.inputValue()).resolves.toBe('');
    await check(page, 'problema in ICD-10-IM con i codici della transcodifica', true);
    await page.getByRole('button', { name: 'Usa 401.9' }).click();
    await expect(output.inputValue()).resolves.toBe('401.9');
    await page.getByText('401.9 · Ipertensione essenziale non specificata').waitFor();
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page
      .locator('.voce')
      .filter({ hasText: 'Ipertensione codificata in ICD-10-IM (ICD-10-IM I10, ICD-9-CM 401.9)' })
      .waitFor();
    // Gli stati del problema (D313): un problema ricorrente va nella fascia con il suo stato;
    // cambiato in «non attivo», ne esce.
    await page.getByLabel('Descrizione').fill('Asma della prova nel browser');
    await page
      .getByRole('group', { name: 'Stato' })
      .getByLabel('Ricorrente', { exact: true })
      .check();
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    const asthma = page.locator('.voce').filter({ hasText: 'Asma della prova nel browser' });
    await asthma.locator('.etichetta', { hasText: 'Ricorrente' }).waitFor();
    await page.reload();
    const facts = page.getByRole('list', { name: 'In evidenza' });
    await facts.getByText('Asma della prova nel browser (ricorrente)').waitFor();
    await asthma.getByRole('button', { name: /Cambia lo stato/ }).click();
    await asthma.getByLabel('Stato').selectOption('non_attivo');
    await check(page, 'cambio dello stato del problema');
    await asthma.getByRole('button', { name: 'Conferma' }).click();
    await asthma.locator('.etichetta', { hasText: 'Non attivo' }).waitFor();
    await page.reload();
    await facts.waitFor();
    await expect(facts.getByText('Asma della prova nel browser').count()).resolves.toBe(0);
    // Lo scadenzario del medico (D314): la data «Promemoria il» di una voce compare in Oggi dal
    // suo giorno; «Fatto» la toglie da Oggi e la voce dice quando.
    await asthma.getByRole('button', { name: /^Aggiungi un promemoria/ }).click();
    await asthma.getByLabel('Promemoria il').fill(studioDate(s.clock.now()));
    await asthma.getByRole('button', { name: 'Conferma' }).click();
    await asthma.getByText(/^Promemoria il \d{2}\/\d{2}\/\d{4}$/).waitFor();
    const records = page.url();
    await page.goto(`${base}/`);
    const deadlines = page.getByRole('region', { name: 'Scadenzario' });
    const reminder = deadlines
      .locator('.agenda-voce')
      .filter({ hasText: 'Asma della prova nel browser' });
    await reminder.locator('.agenda-ora', { hasText: 'Oggi' }).waitFor();
    await check(page, 'scadenzario in Oggi');
    await reminder.getByRole('button', { name: /^Fatto il promemoria di / }).click();
    await reminder.waitFor({ state: 'detached' });
    await page.goto(records);
    await asthma.getByText(/^Promemoria il \d{2}\/\d{2}\/\d{4}, fatto il /).waitFor();
    // Una nota del diario per telefono, con l'evidenza e il problema collegato (D315).
    await page.getByRole('button', { name: 'Diario clinico' }).click();
    await page.getByLabel('Tipo di contatto').selectOption('telefono');
    const diaryText = page.getByLabel('Testo', { exact: true });
    await diaryText.fill('Telefonata di prova: da richiamare.');
    await diaryText.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(21, 34));
    await page.getByRole('button', { name: /^Evidenzia in «Testo»/ }).click();
    await expect(diaryText.inputValue()).resolves.toBe('Telefonata di prova: ==da richiamare==.');
    await page
      .getByRole('group', { name: 'Riguarda i problemi' })
      .getByLabel(/^Asma della prova nel browser/)
      .check();
    await check(page, 'diario con l’evidenza e i problemi collegati');
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    const call = page.locator('.voce').filter({ hasText: 'Al telefono: Telefonata di prova:' });
    await call.locator('mark.evidenza', { hasText: 'da richiamare' }).waitFor();
    await call
      .locator('.problemi-collegati', { hasText: 'Asma della prova nel browser' })
      .waitFor();
    // Il fumo codificato per il SIAP (D284): «Fuma adesso» è obbligatorio, il testo facoltativo.
    await page.getByRole('button', { name: 'Stili di vita' }).click();
    await page.getByLabel('Fattore', { exact: true }).selectOption('Fumo');
    await expect(page.getByLabel('Fuma adesso').getAttribute('required')).resolves.not.toBeNull();
    await expect(
      page.getByLabel('Com’è (facoltativo)').getAttribute('required'),
    ).resolves.toBeNull();
    await page.getByLabel('Fuma adesso').selectOption('no');
    await check(page, 'stili di vita con il fumo codificato');
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.locator('.voce').filter({ hasText: 'Fumo: Non fuma' }).waitFor();

    // Parametri della stessa visita, poi l'andamento in grafico e in tabella.
    await page.getByRole('link', { name: 'Parametri' }).first().click();
    await page.getByRole('heading', { level: 1, name: 'Parametri' }).waitFor();
    // Un cambio di pagina dentro l'interfaccia: i problemi da collegare e le altre parti arrivano
    // dopo e spostano il modulo. Con WebKit il clic su «Registra» si era perso (giro 707), come i
    // clic dopo un caricamento del D242: si aspetta la pagina ferma.
    await settle(page);
    await page.getByLabel(/Pressione sistolica/).fill('135');
    await page.getByLabel(/Pressione diastolica/).fill('85');
    // I parametri della visita riguardano un problema (D315).
    await page
      .getByRole('group', { name: 'Riguarda i problemi' })
      .getByLabel(/^Problema di prova/)
      .check();
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    // Il messaggio del salvataggio o l'errore del servizio, che la prova riporta: senza né l'uno né
    // l'altro, il clic non è arrivato (giro 707).
    const measuresForm = page.locator('form', {
      has: page.getByRole('heading', { name: 'Nuovi parametri' }),
    });
    const measuresSaved = measuresForm.getByText('Registrati 2 parametri.');
    await measuresSaved.or(measuresForm.getByRole('alert')).first().waitFor();
    await expect(
      measuresSaved.count(),
      (await measuresForm.getByRole('alert').allInnerTexts()).join(' | '),
    ).resolves.toBe(1);
    await page.getByRole('table', { name: /Pressione arteriosa: valori/ }).waitFor();
    await page.getByRole('group', { name: /Pressione arteriosa: grafico/ }).focus();
    await page.locator('.grafico-suggerimento').getByText('135 mmHg').waitFor();
    // Sotto i campi, aperte, le tabelle delle fonti (D470): la pressione dell'ESH 2023 e il BMI
    // dell'OMS, uguali per ogni paziente; chi scrive non le ha anche chiuse più sotto.
    const ranges = measuresForm.getByRole('region', { name: 'Intervalli previsti, dalle fonti' });
    await ranges
      .getByRole('heading', { level: 4, name: 'Classi della pressione misurata in ambulatorio' })
      .waitFor();
    await ranges
      .getByRole('table', { name: /Classificazione degli adulti secondo il BMI/ })
      .waitFor();
    await expect(
      measuresForm.getByLabel(/^Pressione sistolica/).getAttribute('aria-describedby'),
    ).resolves.toContain('intervallo-previsto-pressione');
    expect(await page.locator('details.riquadro-fonte').count()).toBe(0);
    await check(page, 'parametri', true);

    // Unità e limiti dei parametri dello studio (D312): li sceglie il medico negli elenchi.
    await page.goto(`${base}/strumenti?sezione=elenchi&elenco=parametri`);
    await page.getByRole('heading', { level: 3, name: 'Parametri: unità e limiti' }).waitFor();
    await page.getByLabel('Peso: massimo (kg)').fill('400');
    await page.getByLabel('Peso: minimo (kg)').fill('0,3');
    await check(page, 'parametri dello studio');
    await page.getByRole('button', { name: 'Salva i parametri' }).click();
    await page.getByText('Parametri salvati.').waitFor();
    await page.goto(`${base}/pazienti/${s.richPatient}/parametri`);
    await page.getByRole('heading', { level: 1, name: 'Parametri' }).waitFor();
    // Il limite si legge accanto al campo; un peso di 720 kg non si registra.
    await page.getByText('Limiti dello studio: da 0,3 a 400 kg').waitFor();
    await page.getByRole('textbox', { name: /^Peso \(/ }).fill('720');
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText(/Peso: il valore è fuori dai limiti dello studio/).waitFor();
    // In grammi, con l'unità accanto al valore, e con il polso; un anno fa, la frequenza respiratoria.
    await page.getByRole('textbox', { name: /^Peso \(/ }).fill('3450');
    await page.getByLabel('Peso: unità').selectOption('g');
    await page.getByRole('textbox', { name: /^Frequenza cardiaca/ }).fill('72');
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Registrati 2 parametri.').waitFor();
    await page.getByLabel('Data', { exact: true }).fill(studioDayFrom(s.clock.now(), -400));
    await page.getByRole('textbox', { name: /^Frequenza respiratoria/ }).fill('16');
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Registrato 1 parametro.').waitFor();
    await page.getByRole('table', { name: /Frequenza respiratoria: valori/ }).waitFor();
    await page.getByRole('table', { name: /Peso.*valori \(g\)/ }).waitFor();
    // Scelta del periodo e dei parametri sopra i grafici.
    await page.getByLabel('Periodo').selectOption('1a');
    await expect(
      page.getByRole('table', { name: /Frequenza respiratoria: valori/ }).count(),
    ).resolves.toBe(0);
    await page.getByRole('table', { name: /Frequenza cardiaca: valori/ }).waitFor();
    await page.getByRole('checkbox', { name: 'Pressione arteriosa' }).uncheck();
    await expect(
      page.getByRole('table', { name: /Pressione arteriosa: valori/ }).count(),
    ).resolves.toBe(0);
    await check(page, 'parametri con periodo e scelta', true);
    // La scelta resta per gli altri pazienti della sessione: si rimette com'era.
    await page.getByRole('checkbox', { name: 'Pressione arteriosa' }).check();
    await page.getByLabel('Periodo').selectOption('tutto');

    // Privacy: un consenso del Fascicolo, con la fonte.
    await page.goto(`${base}/pazienti/${s.richPatient}/privacy`);
    await page.getByRole('heading', { level: 1, name: 'Privacy' }).waitFor();
    await page.getByLabel('Consenso', { exact: true }).selectOption('fse_cura');
    await page.getByRole('button', { name: 'Registra il consenso' }).click();
    await page.getByText('Consenso registrato.').waitFor();
    await page.getByRole('row', { name: /finalità di cura Dato/ }).waitFor();
    await check(page, 'privacy', true);

    // Piani terapeutici: un piano valido, con i giorni alla scadenza.
    await page.goto(`${base}/pazienti/${s.richPatient}/piani`);
    await page.getByRole('heading', { level: 1, name: 'Piani terapeutici' }).waitFor();
    await page.getByLabel('Farmaco', { exact: true }).fill('Piano di prova nel browser');
    await page.getByLabel('Scade il').fill(studioDayFrom(s.clock.now(), 90));
    await page.getByRole('button', { name: 'Registra il piano' }).click();
    await page.getByText('Piano registrato.').waitFor();
    await page
      .locator('.voce')
      .filter({ hasText: 'Piano di prova nel browser' })
      .getByText('Valido', { exact: true })
      .waitFor();
    await check(page, 'piani terapeutici', true);
  });

  it('seguito delle prestazioni con il referto in PDF, e presidi (tappa 10)', async () => {
    // La ricetta specialistica inviata da una prova precedente (D66) è nel seguito.
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page
      .getByRole('navigation', { name: 'Sezioni della cartella' })
      .getByRole('link', { name: 'Seguito delle prestazioni' })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Seguito delle prestazioni' }).waitFor();
    await page
      .getByRole('button', { name: /Registra (l’esecuzione|una seduta)/ })
      .first()
      .click();
    await page.getByLabel('Struttura').fill('Struttura di prova');
    await page.getByLabel('Esito').fill('Esito di prova, paziente inventato.');
    await page.getByLabel(/Referto \(PDF o immagine/).setInputFiles({
      name: 'referto-di-prova.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n% referto di prova\n%%EOF\n', 'latin1'),
    });
    await check(page, 'esecuzione da registrare');
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Esecuzione registrata.').waitFor();
    const link = page.getByRole('link', { name: /Referto/ }).first();
    const res = await page.request.get(`${base}${await link.getAttribute('href')}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('application/pdf');
    await check(page, 'seguito delle prestazioni', true);

    await page.goto(`${base}/pazienti/${s.richPatient}/presidi`);
    await page
      .getByRole('heading', { level: 1, name: 'Presidi e assistenza integrativa' })
      .waitFor();
    await page.getByLabel('Categoria').selectOption('diabetici');
    await page.getByText(/Fonte: DPCM 12\/1\/2017 \(LEA\), art\. 13/).waitFor();
    await page.getByLabel('Prodotto').fill('Strisce reattive di prova');
    await page.getByLabel('Fabbisogno al mese').fill('50');
    await page.getByLabel('Unità').fill('strisce');
    await page.getByRole('button', { name: 'Registra la prescrizione' }).click();
    await page.getByText('Prescrizione registrata.').waitFor();
    await page
      .locator('.voce')
      .filter({ hasText: 'Strisce reattive di prova' })
      .getByText('In corso')
      .waitFor();
    await check(page, 'presidi', true);
  });

  it('voci delle sezioni del Profilo del caso 476 (D309): protesi, visite e ricoveri, interventi, piano di cura, donazione, reti; accessibili', async () => {
    const today = studioDate(s.clock.now());
    const shift = (days: number) =>
      new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const register = async (summary: string) => {
      // La sezione appena aperta carica le sue voci e la risposta sposta «Registra»: un clic in quel
      // momento è finito sul riquadro con Firefox (giro 1194, D242). Si preme a pagina ferma.
      await settle(page);
      await page.getByRole('button', { name: 'Registra', exact: true }).click();
      await page.getByText('Voce registrata.').waitFor();
      await page.locator('.voce').filter({ hasText: summary }).first().waitFor();
    };
    await page.goto(`${base}/pazienti/${s.richPatient}/voci`);
    await page.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();

    // Protesi: il codice dalla classificazione CND, la descrizione dal dizionario del Ministero.
    await page.getByRole('button', { name: 'Protesi e impianti' }).click();
    await page
      .getByRole('button', { name: 'Cerca il dispositivo nella classificazione CND' })
      .click();
    await page
      .getByLabel('Classificazione CND: parole del dispositivo o codice')
      .fill('pace maker bicamerali');
    await page.getByRole('button', { name: 'Usa J010103', exact: true }).waitFor();
    await check(page, 'ricerca nella classificazione CND', true);
    await page.getByRole('button', { name: 'Usa J010103', exact: true }).click();
    await expect(page.getByLabel('Codice CND').inputValue()).resolves.toBe('J010103');
    await expect(page.getByLabel('Descrizione (facoltativa)').inputValue()).resolves.toBe(
      'PACE MAKER IMPIANTABILI BICAMERALI',
    );
    await register('data di impianto non nota');

    // Un ricovero già avvenuto, dall'elenco del Ministero.
    await page.getByRole('button', { name: 'Visite e ricoveri' }).click();
    await page.getByLabel('Dal', { exact: true }).fill(shift(-5));
    await page.getByLabel('Visita o ricovero', { exact: true }).selectOption('IMP');
    await page.getByLabel('Struttura').fill('Ospedale della prova nel browser');
    await page.getByLabel('Al', { exact: true }).fill(shift(-2));
    await register('Ricovero, Ospedale della prova nel browser');

    // L'intervento, con il codice cercato fra le procedure e il ricovero in cui è avvenuto.
    await page.getByRole('button', { name: 'Interventi e procedure' }).click();
    await page
      .getByRole('button', { name: 'Cerca la procedura nella classificazione ICD-9-CM' })
      .click();
    await page
      .getByLabel('Procedure ICD-9-CM: parole della procedura o codice')
      .fill('pace-maker permanente iniziale');
    await page.getByRole('button', { name: 'Usa 37.80', exact: true }).click();
    await expect(page.getByLabel('Codice ICD-9-CM della procedura').inputValue()).resolves.toBe(
      '37.80',
    );
    await page.getByLabel('Dal', { exact: true }).fill(shift(-4));
    await page.getByLabel('Stato', { exact: true }).selectOption('conclusa');
    await page.getByLabel('Durante la visita o il ricovero').selectOption({ index: 1 });
    await check(page, 'intervento con la procedura e il ricovero', true);
    await register('ICD-9-CM 37.80');

    // Il piano di cura: una visita da fare, e un esame strumentale segnato come fatto.
    await page.getByRole('button', { name: 'Piano di cura' }).click();
    await page.getByLabel('Che cosa').selectOption('visita');
    await page.getByLabel('Attività', { exact: true }).fill('Controllo cardiologico della prova');
    await page.getByLabel('Visita o ricovero', { exact: true }).selectOption('CARD');
    await page.getByLabel('Prevista il (o dal)').fill(shift(30));
    await register('Controllo cardiologico della prova');
    await page.getByLabel('Che cosa').selectOption('procedura');
    await page.getByLabel('Attività', { exact: true }).fill('Ecocardiogramma della prova');
    await page.getByLabel('Codice ICD-9-CM della procedura (facoltativo)').fill('88.72');
    await page.getByLabel('Prevista il (o dal)').fill(shift(10));
    await register('Ecocardiogramma della prova');
    const echo = page.locator('.voce').filter({ hasText: 'Ecocardiogramma della prova' });
    await echo.getByRole('button', { name: /Segna come fatta/ }).click();
    await echo.getByLabel('Fatta il').fill(today);
    await echo.getByRole('button', { name: 'Conferma' }).click();
    await echo.getByText(`fatta il ${today.split('-').reverse().join('/')}`).waitFor();
    await echo.getByRole('button', { name: /Di nuovo da fare/ }).waitFor();

    // La dichiarazione sulla donazione degli organi.
    await page.getByRole('button', { name: 'Donazione degli organi' }).click();
    await page.getByLabel('Assenso', { exact: true }).check();
    await page.getByLabel('Dove l’ha espressa').fill('Comune della prova');
    await check(page, 'dichiarazione sulla donazione degli organi');
    await register('Assenso alla donazione degli organi');

    // La rete di patologia: senza il catalogo della regione si scrive il nome, con un testo per il
    // medico, senza i codici delle decisioni.
    await page.getByRole('button', { name: 'Reti di patologia' }).click();
    await page
      .getByText(
        'La regione dello studio non ha ancora un catalogo delle reti di patologia con i codici: scrivi il nome della rete.',
      )
      .waitFor();
    await page.getByLabel('Rete di patologia', { exact: true }).fill('Rete oncologica della prova');
    await page.getByLabel('Dal', { exact: true }).fill(shift(-60));
    await page.getByLabel('Stato', { exact: true }).selectOption('in_corso');
    await register('Rete oncologica della prova');
    await check(page, 'voci delle sezioni del Profilo', true);
  });

  it('dati nuovi (D420): screening oncologico, lavoro ed esposizioni, gruppo sanguigno nell’intestazione; accessibili', async () => {
    const today = studioDate(s.clock.now());
    const shift = (days: number) =>
      new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const register = async (summary: string) => {
      // La sezione appena aperta carica le sue voci e la risposta sposta «Registra»: un clic in quel
      // momento è finito sul riquadro con Firefox (giro 1194, D242). Si preme a pagina ferma.
      await settle(page);
      await page.getByRole('button', { name: 'Registra', exact: true }).click();
      await page.getByText('Voce registrata.').waitFor();
      await page.locator('.voce').filter({ hasText: summary }).first().waitFor();
    };
    await page.goto(`${base}/pazienti/${s.richPatient}/voci`);
    await page.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();

    // Lo screening: i test sono quelli dello screening scelto; l'approfondimento vuole l'esame.
    await page.getByRole('button', { name: 'Screening oncologici' }).click();
    await page.getByLabel('Data del test').fill(shift(-20));
    await page.getByLabel('Screening', { exact: true }).selectOption('colon_retto');
    await expect(
      page.getByLabel('Test', { exact: true }).locator('option').allTextContents(),
    ).resolves.toEqual([
      'Scegli il test',
      'Ricerca del sangue occulto nelle feci',
      'Rettosigmoidoscopia',
      'Approfondimento (secondo livello)',
    ]);
    await page.getByLabel('Test', { exact: true }).selectOption('approfondimento');
    await page.getByLabel('Esame di approfondimento').fill('Colonscopia della prova');
    await page.getByLabel('Esito', { exact: true }).selectOption('negativo');
    await check(page, 'screening oncologico');
    await register('Colonscopia della prova');
    await page
      .locator('.voce')
      .filter({ hasText: 'Colonscopia della prova' })
      .getByText('screening del cancro del colon-retto · esito negativo')
      .waitFor();

    // Il lavoro, con i campi dei certificati dell'INAIL.
    await page.getByRole('button', { name: 'Lavoro ed esposizioni' }).click();
    await page.getByLabel('Datore di lavoro').fill('Officina della prova S.r.l.');
    await page.getByLabel('Dal', { exact: true }).fill(shift(-3650));
    await page.getByLabel('Tipo di assicurato').selectOption('altro');
    await page.getByLabel('Quale', { exact: true }).fill('Socio di cooperativa della prova');
    await page.getByLabel('Mansione').fill('Tornitore');
    await page.getByLabel('Settore', { exact: true }).selectOption('industria');
    await page.getByLabel('Via o piazza').fill('Via della Prova');
    await page.getByLabel('Numero civico').fill('3/B');
    await page.getByLabel(/^Esposizioni/).fill('Oli minerali della prova');
    await check(page, 'lavoro ed esposizioni');
    await register('Officina della prova S.r.l.');

    // Il gruppo sanguigno: due elenchi, un esame con il codice LOINC; l'ultimo nell'intestazione.
    await page.getByRole('button', { name: 'Esami di laboratorio' }).click();
    await page.getByLabel('È il gruppo sanguigno').check();
    await page.getByLabel('Gruppo ABO').selectOption('A');
    await page.getByLabel('Fattore Rh (D)').selectOption('positivo');
    await check(page, 'gruppo sanguigno');
    await register('A Rh (D) positivo');
    await page.reload();
    await page.locator('.testata-dati').getByText('Gruppo A Rh (D) positivo').waitFor();
    await check(page, 'voci nuove fuori dal dispositivo medico', true);
  });

  it('DAT con il fiduciario e la copia, consenso informato firmato, documenti della voce (D421); accessibili', async () => {
    const today = studioDate(s.clock.now());
    const shift = (days: number) =>
      new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const register = async (summary: string) => {
      // La sezione appena aperta carica le sue voci e la risposta sposta «Registra»: un clic in quel
      // momento è finito sul riquadro con Firefox (giro 1194, D242). Si preme a pagina ferma.
      await settle(page);
      await page.getByRole('button', { name: 'Registra', exact: true }).click();
      await page.getByText('Voce registrata.').waitFor();
      await page.locator('.voce').filter({ hasText: summary }).first().waitFor();
    };
    const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);
    await page.goto(`${base}/pazienti/${s.richPatient}/voci`);
    await page.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();

    // Le DAT: la forma verbale c'è solo per la revoca; il fiduciario con il telefono; la copia.
    await page.getByRole('button', { name: 'Disposizioni anticipate (DAT)' }).click();
    await page.getByLabel('Data delle DAT o della revoca').fill(shift(-30));
    await page.getByLabel('Espresse, rinnovate o modificate').check();
    const forms = page.getByLabel('Forma', { exact: true }).locator('option');
    await expect(forms.allTextContents()).resolves.not.toContain(
      'Revoca verbale in emergenza, raccolta da un medico con due testimoni',
    );
    await page.getByLabel('Forma', { exact: true }).selectOption('atto_pubblico');
    await page.getByLabel('Dove si trovano').fill('Dal notaio della prova');
    await page.getByLabel('Cognome', { exact: true }).fill('Fidata');
    await page.getByLabel('Nome', { exact: true }).fill('Anna');
    await page.getByLabel('Telefono', { exact: true }).fill('000 0000041');
    await page.getByLabel('Il fiduciario ha accettato la nomina').check();
    await page.getByLabel('Copia delle DAT (facoltativa)').setInputFiles({
      name: 'DAT della prova.pdf',
      mimeType: 'application/pdf',
      buffer: pdf('dat'),
    });
    await check(page, 'DAT');
    await register('fiduciario Anna Fidata');
    const dat = page.locator('.voce').filter({ hasText: 'fiduciario Anna Fidata' }).first();
    await dat.getByRole('link', { name: 'DAT della prova.pdf' }).waitFor();

    // Un documento in più, poi si toglie la prima copia con il motivo.
    await dat.getByRole('button', { name: 'Aggiungi un documento' }).click();
    await dat.getByLabel('Documento da allegare (PDF, JPEG o PNG)').setInputFiles({
      name: 'DAT, pagina 2.pdf',
      mimeType: 'application/pdf',
      buffer: pdf('pagina 2'),
    });
    await dat.getByRole('button', { name: 'Allega', exact: true }).click();
    await dat.getByRole('link', { name: 'DAT, pagina 2.pdf' }).waitFor();
    await dat.getByRole('button', { name: 'Togli un documento' }).click();
    await dat.getByLabel('DAT della prova.pdf').check();
    await dat.getByLabel('Motivo', { exact: true }).fill('Copia illeggibile');
    await check(page, 'documenti della voce');
    await dat.getByRole('button', { name: 'Togli i documenti scelti' }).click();
    await dat.getByRole('link', { name: 'DAT della prova.pdf' }).waitFor({ state: 'detached' });
    await dat.getByRole('link', { name: 'DAT, pagina 2.pdf' }).waitFor();

    // Il consenso informato, accettato per iscritto, con il documento firmato.
    await page.getByRole('button', { name: 'Consensi informati' }).click();
    await page.getByLabel('Data del consenso').fill(shift(-2));
    await page.getByLabel('Accertamento o trattamento').fill('Infiltrazione della prova');
    await page.getByLabel('Accettato', { exact: true }).check();
    await page.getByLabel('Come è documentato').selectOption('scritto');
    await page.getByLabel('Consenso firmato (facoltativo)').setInputFiles({
      name: 'Consenso della prova.pdf',
      mimeType: 'application/pdf',
      buffer: pdf('consenso'),
    });
    await check(page, 'consenso informato');
    await register('Infiltrazione della prova');
    await page
      .locator('.voce')
      .filter({ hasText: 'Infiltrazione della prova' })
      .getByRole('link', { name: 'Consenso della prova.pdf' })
      .waitFor();

    // Nella fascia della cartella: l'ultima dichiarazione, con il fiduciario e il telefono.
    await page.reload();
    await page
      .locator('.pillola-dat')
      .filter({ hasText: 'fiduciario Anna Fidata · 000 0000041' })
      .waitFor();
    // Il collegamento ha il bersaglio da 44 px, ma la pillola non si alza: la fascia resta com'era
    // (le pillole di una riga hanno la stessa altezza, e si alzerebbero tutte).
    const pill = await page.locator('.pillola-dat').boundingBox();
    expect(pill!.height).toBeLessThan(MIN_TARGET);
    const link = await page.locator('.pillola-dat a').boundingBox();
    expect(link!.height).toBeGreaterThanOrEqual(MIN_TARGET - 0.5);
    // Fra «DAT» e «del» uno spazio vero, non le due parole attaccate (D484).
    expect(await gapAfterAbbr(page.locator('.pillola-dat a'))).toBeGreaterThan(2);
    await check(page, 'DAT nella fascia', true);
  });

  it('terapia anticoagulante (D422): controlli scritti dal medico, schema della settimana, scheda in PDF, fascia; accessibili', async () => {
    const today = studioDate(s.clock.now());
    const shift = (days: number) =>
      new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    await page.goto(`${base}/pazienti/${s.richPatient}/tao`);
    await page.getByRole('heading', { level: 1, name: 'Terapia anticoagulante (TAO)' }).waitFor();
    const form = page.getByRole('form', { name: 'Controllo nuovo' });
    const doses = form
      .getByRole('table', { name: 'Dose di ogni giorno fino al prossimo controllo' })
      .getByRole('textbox');
    const register = async () => {
      await form.getByRole('button', { name: 'Registra il controllo' }).click();
      await form.getByText('Controllo registrato.').waitFor();
    };

    // Il primo controllo: tutto scritto dal medico; le dosi dallo schema della settimana, con il
    // pulsante, poi una cambiata a mano. Il programma non propone niente.
    await form.getByLabel('Data del controllo').fill(shift(-7));
    await form.getByLabel('Nome del farmaco').fill('Anticoagulante della prova 5 mg');
    await form.getByLabel('Misurato in studio').check();
    await form.getByLabel('INR', { exact: true }).fill('2,3');
    await form.getByLabel('Da', { exact: true }).fill('2');
    await form.getByLabel('A', { exact: true }).fill('3');
    await form.getByLabel('compresse', { exact: true }).check();
    await form.getByLabel('Prossimo controllo', { exact: true }).fill(today);
    await expect(doses.count()).resolves.toBe(7);
    await expect(
      doses.evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value)),
    ).resolves.toEqual(['', '', '', '', '', '', '']);
    const week = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
    const scheme = week.map((_, i) => (i % 2 ? '1/2' : '1'));
    const weekday = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
    const values = () =>
      doses.evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
    for (const [i, day] of week.entries())
      await form.getByLabel(day, { exact: true }).fill(scheme[i]!);
    await form.getByRole('button', { name: 'Ripeti lo schema della settimana' }).click();
    await expect(values()).resolves.toEqual(
      [0, 1, 2, 3, 4, 5, 6].map((i) => scheme[weekday(shift(i - 7))]),
    );
    await doses.first().fill('3/4');
    await check(page, 'controllo della TAO');
    await register();
    const sheet = await form
      .getByRole('link', { name: 'Scheda per il paziente (PDF)' })
      .getAttribute('href');
    const pdf = await page.request.get(`${base}${sheet}`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toContain('application/pdf');
    expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
    await page
      .getByRole('heading', {
        name: `Ultimo controllo, del ${shift(-7).split('-').reverse().join('/')}`,
      })
      .waitFor();

    // Il secondo: la copia dall'ultimo controllo porta farmaco, intervallo, unità e schema; l'INR
    // e il prossimo controllo li scrive il medico. Con due controlli, l'andamento dell'INR.
    await form.getByRole('button', { name: 'Copia dall’ultimo controllo' }).click();
    await expect(form.getByLabel('Nome del farmaco').inputValue()).resolves.toBe(
      'Anticoagulante della prova 5 mg',
    );
    await expect(form.getByLabel('INR', { exact: true }).inputValue()).resolves.toBe('');
    await form.getByLabel('Misurato in studio').check();
    await form.getByLabel('INR', { exact: true }).fill('2,6');
    await form.getByLabel('Prossimo controllo', { exact: true }).fill(shift(7));
    await form.getByRole('button', { name: 'Ripeti lo schema della settimana' }).click();
    // Lo schema è quello scritto nell'ultimo controllo, anche la dose cambiata a mano, che cade
    // nello stesso giorno della settimana di oggi.
    await expect(values()).resolves.toEqual(
      [0, 1, 2, 3, 4, 5, 6].map((i) => (i ? scheme[weekday(shift(i))] : '3/4')),
    );
    await form.getByLabel('Promemoria il giorno del prossimo controllo').check();
    await register();
    await page.getByRole('heading', { name: 'Andamento dell’INR' }).waitFor();
    await check(page, 'andamento dell’INR', true);

    // Nella fascia della cartella: l'ultimo INR e il prossimo controllo, con il collegamento.
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    const pill = page.locator('.pillola-tao');
    await pill
      .filter({ hasText: `prossimo controllo il ${shift(7).split('-').reverse().join('/')}` })
      .waitFor();
    await expect(pill.getByRole('link').textContent()).resolves.toContain('INR 2,6');
    expect((await pill.boundingBox())!.height).toBeLessThan(MIN_TARGET);
    expect((await pill.getByRole('link').boundingBox())!.height).toBeGreaterThanOrEqual(
      MIN_TARGET - 0.5,
    );
    // Fra «TAO» e «INR» uno spazio vero (D484).
    expect(await gapAfterAbbr(pill.getByRole('link'))).toBeGreaterThan(2);
    await pill.getByRole('link').click();
    await page.getByRole('heading', { level: 1, name: 'Terapia anticoagulante (TAO)' }).waitFor();
  });

  it('glicemie del paziente (D424): griglia del diario, file del glucometro, valori registrati; accessibili', async () => {
    const today = studioDate(s.clock.now());
    const shift = (days: number) =>
      new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const slash = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
    await page.goto(`${base}/pazienti/${s.richPatient}/glicemie`);
    await page.getByRole('heading', { level: 1, name: 'Glicemie del paziente' }).waitFor();
    const form = page.getByRole('form', { name: 'Nuove glicemie del paziente' });
    // La griglia del diario: si registrano solo le caselle scritte.
    await form.getByLabel('Diario del paziente').check();
    await form.getByLabel(`${slash(shift(-6))}, prima di colazione`).fill('112');
    await form.getByLabel(`${slash(today)}, dopo cena`).fill('148');
    await check(page, 'griglia delle glicemie');
    await form.getByRole('button', { name: 'Registra i 2 valori' }).click();
    await form.getByText('2 glicemie registrate.').waitFor();
    // I valori registrati compaiono sopra il modulo e lo spostano: si aspettano prima di scegliere il
    // file, perché il clic non cada dove il modulo era prima (caduta con WebKit del 10/12/2026).
    await page.getByRole('figure', { name: 'Glicemie (mg/dL)' }).waitFor();
    // Il file del glucometro: le colonne proposte, i valori letti con l'ora.
    await form.getByLabel('File del glucometro').check();
    await form.getByLabel('File da leggere').setInputFiles({
      name: 'glucometro.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        `Data;Ora;Glicemia\n${slash(shift(-2))};07:30;109\n${slash(shift(-1))};21:15;137\n`,
      ),
    });
    await form.getByRole('status').filter({ hasText: 'Valori letti: 2' }).waitFor();
    await check(page, 'file del glucometro');
    await form.getByRole('button', { name: 'Registra i 2 valori' }).click();
    await form.getByText('2 glicemie registrate.').waitFor();
    // I valori registrati: la tabella per giorno e momento e il grafico, senza giudizi.
    await page.getByRole('cell', { name: '21:15 137' }).waitFor();
    await page.getByRole('figure', { name: 'Glicemie (mg/dL)' }).waitFor();
    await check(page, 'valori delle glicemie', true);
  });

  it('dati in codice del Profilo (D310): vaccino dalla banca dati, numeri della storia ostetrica, esame con LOINC e UCUM, esame da fare; accessibili', async () => {
    const today = studioDate(s.clock.now());
    const shift = (days: number) =>
      new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const register = async (summary: string) => {
      // La sezione appena aperta carica le sue voci e la risposta sposta «Registra»: un clic in quel
      // momento è finito sul riquadro con Firefox (giro 1194, D242). Si preme a pagina ferma.
      await settle(page);
      await page.getByRole('button', { name: 'Registra', exact: true }).click();
      await page.getByText('Voce registrata.').waitFor();
      await page.locator('.voce').filter({ hasText: summary }).first().waitFor();
    };
    // La banca dati d'esempio non ha vaccini: la riga dell'anagrafica AIFA pubblica del vaccino
    // (FLUARIX TETRA, AIC 043132036, ATC J07BB02) va nelle banche dati dei farmaci in uso.
    const drugSets = await t.db
      .select({ id: referenceDataset.id })
      .from(referenceDataset)
      .where(eq(referenceDataset.kind, 'farmaci'));
    expect(drugSets.length).toBeGreaterThan(0);
    await t.db.insert(refDrug).values(
      drugSets.map(({ id }) => ({
        datasetId: id,
        aic: '043132036',
        name: 'FLUARIX TETRA',
        pack: '1 siringa preriempita con sistema luer lock senza ago',
        activeIngredient: 'Vaccino influenzale split inattivati',
        atc: 'J07BB02',
      })),
    );
    await page.goto(`${base}/pazienti/${s.richPatient}/voci`);
    await page.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();

    // Il vaccino scelto dalla banca dati dei farmaci: AIC e ATC li scrive il servizio.
    await page.getByRole('button', { name: 'Vaccinazioni' }).click();
    await page
      .getByRole('button', { name: 'Cerca il vaccino nella banca dati dei farmaci' })
      .click();
    await page.getByLabel('Vaccino, principio attivo, codice AIC o ATC (J07)').fill('FLUARIX');
    await page.getByRole('button', { name: 'Usa 043132036', exact: true }).waitFor();
    await check(page, 'ricerca del vaccino nella banca dati dei farmaci', true);
    await page.getByRole('button', { name: 'Usa 043132036', exact: true }).click();
    await expect(page.getByLabel('AIC del vaccino (dalla banca dati)').inputValue()).resolves.toBe(
      '043132036',
    );
    await page.getByLabel('Lotto').fill('LOTTO-PROVA-BROWSER');
    await register('AIC 043132036, ATC J07BB02');

    // I numeri della storia ostetrica, facoltativi, con i nomi della guida.
    await page.getByRole('button', { name: 'Anamnesi' }).click();
    await page.getByLabel('Sezione').selectOption('gravidanze');
    await page.getByLabel('Testo').fill('Storia ostetrica della prova nel browser');
    const counts = page.getByRole('group', { name: 'Numeri della storia ostetrica (facoltativi)' });
    await counts.getByLabel('Gravidanze', { exact: true }).fill('2');
    await counts.getByLabel('Nati vivi', { exact: true }).fill('1');
    await counts.getByLabel('Aborti spontanei', { exact: true }).fill('1');
    await check(page, 'numeri della storia ostetrica', true);
    await register('Gravidanze 2, Nati vivi 1, Aborti spontanei 1');

    // L'esame con il codice LOINC e l'unità UCUM cercati nei dizionari del Ministero.
    await page.getByRole('button', { name: 'Esami di laboratorio' }).click();
    await page.getByLabel('Esame', { exact: true }).fill('Glicemia della prova nel browser');
    await page.getByLabel('Valore', { exact: true }).fill('98');
    await page.getByRole('button', { name: 'Cerca l’esame nel dizionario LOINC' }).click();
    await page
      .getByLabel('Dizionario LOINC del Ministero: parole in inglese o codice')
      .fill('glucose bld');
    await page.getByRole('button', { name: 'Usa 2339-0', exact: true }).waitFor();
    await check(page, 'ricerca nel dizionario LOINC', true);
    await page.getByRole('button', { name: 'Usa 2339-0', exact: true }).click();
    await expect(page.getByLabel('Codice LOINC (facoltativo)').inputValue()).resolves.toBe(
      '2339-0',
    );
    await page.getByRole('button', { name: 'Cerca l’unità UCUM' }).click();
    await page
      .getByLabel('Unità di misura UCUM: parole in inglese o codice')
      .fill('milligram deciliter');
    await page.getByRole('button', { name: 'Usa mg/dL', exact: true }).click();
    await expect(page.getByLabel('Unità di misura', { exact: true }).inputValue()).resolves.toBe(
      'mg/dL',
    );
    await page.getByLabel('Min.', { exact: true }).fill('70');
    await page.getByLabel('Max.', { exact: true }).fill('100');
    await register('LOINC 2339-0 Glucose (Bld) [Mass/Vol]');
    // Un codice che non è nel dizionario non si registra: il servizio dice perché.
    await page.getByLabel('Esame', { exact: true }).fill('Esame con un codice sbagliato');
    await page.getByLabel('Valore', { exact: true }).fill('1');
    await page.getByLabel('Codice LOINC (facoltativo)').fill('2345-0');
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText(/il codice LOINC non è nel dizionario LOINC del Ministero/).waitFor();
    await page.getByLabel('Codice LOINC (facoltativo)').fill('');
    await page.getByLabel('Esame', { exact: true }).fill('');
    await page.getByLabel('Valore', { exact: true }).fill('');

    // L'esame da fare nel piano di cura: il codice LOINC è obbligatorio.
    await page.getByRole('button', { name: 'Piano di cura' }).click();
    await page.getByLabel('Che cosa').selectOption('esame');
    await page.getByRole('button', { name: 'Cerca l’esame nel dizionario LOINC' }).click();
    await page
      .getByLabel('Dizionario LOINC del Ministero: parole in inglese o codice')
      .fill('hba1c');
    await page.getByRole('button', { name: 'Usa 4548-4', exact: true }).click();
    await expect(page.getByLabel('Codice LOINC dell’esame').inputValue()).resolves.toBe('4548-4');
    // Senza descrizione, la prende dal dizionario.
    await expect(page.getByLabel('Attività', { exact: true }).inputValue()).resolves.toBe(
      'HbA1c (Bld) [Mass fraction]',
    );
    await page.getByLabel('Attività', { exact: true }).fill('Emoglobina glicata della prova');
    await page.getByLabel('Prevista il (o dal)').fill(shift(40));
    await check(page, 'esame da fare nel piano di cura', true);
    await register('Emoglobina glicata della prova');
  });

  it('Profilo sanitario sintetico: dalla cartella, scelto e confermato dal medico, validato, firmato e pubblicato (tappa 11)', async () => {
    // Le voci con i dati che il Profilo vuole: patologia cronica, organo mancante, allergia.
    await page.goto(`${base}/pazienti/${s.richPatient}/voci`);
    await page.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();
    await page.getByLabel('Descrizione').fill('Ipertensione della prova nel browser');
    await page.getByLabel('Codice ICD-9-CM').fill('401.9');
    await page.getByLabel(/Patologia cronica/).check();
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Voce registrata.').waitFor();
    await page
      .locator('.voce')
      .filter({ hasText: 'Ipertensione della prova nel browser' })
      .locator('.etichetta', { hasText: 'Cronico' })
      .waitFor();
    await page.getByLabel('Che cosa').selectOption('organo_mancante');
    // Il codice solo dall'elenco ufficiale; la descrizione si riempie con il nome dell'organo.
    await expect(page.getByLabel('Codice ICD-9-CM').count()).resolves.toBe(0);
    await page.getByLabel('Organo mancante').selectOption({ index: 1 });
    expect(await page.getByLabel('Descrizione').inputValue()).not.toBe('');
    await check(page, 'voce di un organo mancante', true);
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Voce registrata.').waitFor();
    await page
      .locator('.voce')
      .filter({ hasText: /^.*Organo mancante:/ })
      .first()
      .waitFor();
    await page.getByRole('button', { name: 'Allergie e reazioni' }).click();
    await page.getByLabel('Sostanza o farmaco').fill('Pollini della prova nel browser');
    await page.getByLabel('Agente', { exact: true }).selectOption('ambiente');
    await page.getByLabel('Allergene').selectOption({ index: 1 });
    await page.getByLabel('Criticità').selectOption('moderata');
    await check(page, 'allergia con agente e criticità', true);
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Voce registrata.').waitFor();
    await page
      .locator('.voce')
      .filter({ hasText: 'Pollini della prova nel browser' })
      .getByText('Criticità moderata')
      .waitFor();

    // Il Profilo dalla cartella: il programma propone, il medico controlla e conferma.
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await page
      .getByRole('navigation', { name: 'Sezioni della cartella' })
      .getByRole('link', { name: 'Profilo sanitario sintetico' })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Profilo sanitario sintetico' }).waitFor();
    await check(page, 'Profilo sanitario sintetico, prima della bozza');
    await page.getByRole('button', { name: 'Prepara il Profilo dalla cartella' }).click();
    await page.getByText('Bozza preparata dalla cartella.').waitFor();
    const problems = page.getByRole('group', {
      name: 'Patologie croniche, organi mancanti, trapianti, malformazioni',
    });
    await expect(
      problems.getByLabel(/Ipertensione della prova nel browser/).isChecked(),
    ).resolves.toBe(true);
    await expect(
      page
        .getByRole('group', { name: 'Allergie e intolleranze' })
        .getByLabel(/Pollini della prova/)
        .isChecked(),
    ).resolves.toBe(true);
    // Le voci del caso 476 nelle loro sezioni (D309); del piano di cura solo ciò che resta da fare.
    for (const [section, label] of [
      ['Protesi, impianti e ausili', /PACE MAKER IMPIANTABILI BICAMERALI/],
      ['Visite e ricoveri', /Ricovero, Ospedale della prova nel browser/],
      ['Trattamenti e procedure terapeutiche, chirurgiche e diagnostiche', /pace-maker permanente/],
      ['Piano di cura (attività ancora da fare)', /Controllo cardiologico della prova/],
      ['Assenso o dissenso alla donazione degli organi', /^Assenso \(/],
      ['Reti di patologia', /Rete oncologica della prova/],
      // I dati in codice (D310): il vaccino della banca dati, i numeri, l'esame da fare.
      ['Vaccinazioni', /FLUARIX TETRA/],
      ['Gravidanze e parto', /Gravidanze 2, Nati vivi 1, Aborti spontanei 1/],
      ['Piano di cura (attività ancora da fare)', /Emoglobina glicata della prova/],
    ] as const)
      await expect(
        page.getByRole('group', { name: section }).getByLabel(label).isChecked(),
        section,
      ).resolves.toBe(true);
    await expect(
      page
        .getByRole('group', { name: 'Piano di cura (attività ancora da fare)' })
        .getByLabel(/Ecocardiogramma della prova/)
        .count(),
    ).resolves.toBe(0);
    await check(page, 'Profilo sanitario sintetico, bozza', true);
    // Si toglie una voce: la scelta resta.
    await problems.getByLabel(/Ipertensione della prova nel browser/).uncheck();
    await page.getByText('Scelta salvata.').waitFor();
    await expect(
      problems.getByLabel(/Ipertensione della prova nel browser/).isChecked(),
    ).resolves.toBe(false);
    await problems.getByLabel(/Ipertensione della prova nel browser/).check();
    await page.getByText('Scelta salvata.').waitFor();
    // Senza la conferma del medico non si valida.
    const validate = page.getByRole('button', { name: 'Valida con il Gateway' });
    await expect(validate.isDisabled()).resolves.toBe(true);
    await page.getByLabel('Ho controllato il contenuto del Profilo, voce per voce').check();
    await validate.click();
    await page.getByText('Validato dal Gateway. Ora puoi firmarlo e pubblicarlo.').waitFor();
    await check(page, 'Profilo validato');
    const draftPdf = page.getByRole('link', { name: 'Apri il PDF' });
    const preview = await page.request.get(`${base}${await draftPdf.getAttribute('href')}`);
    expect(preview.headers()['content-type']).toBe('application/pdf');
    await page.getByRole('button', { name: 'Firma e pubblica' }).click();
    await page.getByText('Profilo firmato e pubblicato nel Fascicolo.').waitFor();
    await page.getByRole('heading', { name: 'Versioni nel Fascicolo' }).waitFor();
    // L'identificativo del documento con il suo nome (suggerimento S9 dell'audit, D259).
    // Pubblicato con i servizi del Fascicolo regionale: l'identificativo è l'OID della Regione (D280).
    await page
      .getByText(
        /^Identificativo nel Fascicolo regionale: 2\.16\.840\.1\.113883\.2\.9\.2\.10\.4\.4\^\d+$/,
      )
      .first()
      .waitFor();
    const signed = page.getByRole('link', { name: 'PDF firmato della versione 1' });
    const res = await page.request.get(`${base}${await signed.getAttribute('href')}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('application/pdf');
    expect((await res.body()).includes(Buffer.from('/ETSI.CAdES.detached'))).toBe(true);
    await check(page, 'Profilo pubblicato', true);
    // Oscuramento su richiesta dell'assistito: solo i metadati (UPDATE, V09), con la conferma.
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Oscura nel Fascicolo' }).click();
    await page.getByText('Profilo oscurato nel Fascicolo.').waitFor();
    await page.getByText('Oscurato nel Fascicolo', { exact: true }).waitFor();
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Togli l’oscuramento' }).click();
    await page.getByText('Oscuramento tolto.').waitFor();
    await page.getByRole('button', { name: 'Cancella dal Fascicolo' }).waitFor();
  });

  it('recapiti di studio del medico e impostazioni del Fascicolo dell’amministratore (tappa 11)', async () => {
    await page.goto(`${base}/profilo/credenziali`);
    await page.getByRole('link', { name: 'Recapiti di studio' }).click();
    await page.getByRole('heading', { level: 1, name: 'Recapiti di studio' }).waitFor();
    await page.getByText('Ci sono i dati che il Profilo sanitario sintetico richiede.').waitFor();
    await page.getByLabel('Telefono dello studio').fill('011 000 0000');
    await page.getByRole('button', { name: 'Salva i recapiti' }).click();
    await page.getByText('Recapiti salvati.').waitFor();
    // I dati per la ricetta bianca elettronica (D447): nello scenario ci sono tutti.
    await page.getByText('Ci sono i dati che la ricetta bianca elettronica richiede.').waitFor();
    await page.getByLabel('Specializzazione clinica (facoltativa)').fill('Medicina interna');
    await page.getByRole('button', { name: 'Salva i dati per la ricetta bianca' }).click();
    await page.getByText('Dati per la ricetta bianca salvati.').waitFor();
    await check(page, 'recapiti di studio', true);

    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'it-IT',
    });

    await ctx.clock.setFixedTime(s.clock.now());
    const admin = settling(await ctx.newPage());
    try {
      await loginInBrowser(admin, 'amministratore');
      await admin
        .getByRole('navigation', { name: 'Sezioni' })
        .getByRole('link', { name: 'Strumenti' })
        .click();
      await admin.getByRole('heading', { level: 1, name: 'Strumenti dello studio' }).waitFor();
      // L'amministratore non è medico: niente impaginazione, che è del medico.
      await expect(admin.getByRole('button', { name: 'Impaginazione' }).count()).resolves.toBe(0);
      await admin.getByRole('button', { name: 'Fascicolo sanitario' }).click();
      await admin.getByText('Impostazioni complete.').waitFor();
      // Il tipo di attività lo fissa la Regione per il Profilo: «ERP» (V09, D280).
      await admin.getByText(/Erogazione Prestazione Prenotata, come vuole la Regione/).waitFor();
      await admin.getByLabel('Regime').selectOption('SSN');
      await admin.getByRole('button', { name: 'Salva le impostazioni' }).click();
      await admin.getByText('Impostazioni salvate.').waitFor();
      await check(admin, 'strumenti dello studio', true);
      // Invii al Fascicolo sospesi su richiesta del supporto della regione, poi ripresi.
      await admin.getByLabel('Motivo (facoltativo)').fill('Richiesta del supporto della regione');
      await admin.getByRole('button', { name: 'Sospendi gli invii' }).click();
      await admin.getByText(/Invii sospesi dal .*: Richiesta del supporto della regione/).waitFor();
      await admin.getByRole('button', { name: 'Riprendi gli invii' }).click();
      await admin.getByRole('button', { name: 'Sospendi gli invii' }).waitFor();
    } finally {
      await ctx.close();
    }
  });

  it('aggiornamento delle banche dati: quando parte, com’è andato, «Aggiorna adesso» dell’amministratore per tutti gli studi (D156, D194)', async () => {
    // Chi usa le banche dati vede quando è stata controllata la fonte, e da lì l'aggiornamento.
    await page.goto(`${base}/banche-dati`);
    await page
      .getByText(/fonte controllata il/)
      .first()
      .waitFor();
    await page.getByRole('link', { name: 'Aggiornamento delle banche dati' }).click();
    await page
      .getByRole('heading', { level: 2, name: 'Aggiornamento delle banche dati' })
      .waitFor();
    await page.getByText('Aggiornamento automatico: ogni notte alle 03:30.').waitFor();
    await page
      .getByText('Automatico, di notte (orologio del servizio)', { exact: false })
      .waitFor();
    // Le aggiorna chi gestisce il servizio, per tutti gli studi (D191).
    await page
      .getByText(/le aggiorna chi gestisce il servizio, e lo studio non deve fare nulla/)
      .waitFor();
    // Il medico non è amministratore: niente pulsante.
    await expect(page.getByRole('button', { name: 'Aggiorna adesso' }).count()).resolves.toBe(0);
    await check(page, 'aggiornamento delle banche dati', true);

    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'it-IT',
    });

    await ctx.clock.setFixedTime(s.clock.now());
    const admin = settling(await ctx.newPage());
    try {
      await loginInBrowser(admin, 'amministratore');
      await admin.goto(`${base}/strumenti?sezione=banche-dati`);
      // Il pulsante resta all'amministratore dello studio, e dice che vale per tutti (D194).
      await admin.getByText(/L’aggiornamento vale per tutti gli studi del servizio/).waitFor();
      await admin.getByRole('button', { name: 'Aggiorna adesso' }).click();
      // La pagina segue il giro da sola; alla fine l'ultimo è quello del pulsante.
      await admin.getByText(/Pulsante «Aggiorna adesso» \(/).waitFor({ timeout: 30_000 });
      await admin.getByRole('caption').filter({ hasText: 'Aggiornamenti recenti' }).waitFor();
      await expect(
        admin.getByRole('table', { name: 'Aggiornamenti recenti' }).getByRole('row').count(),
      ).resolves.toBe(3);
      await check(admin, 'aggiornamento delle banche dati (amministratore)', true);
    } finally {
      await ctx.close();
    }
  });

  it('modelli dei certificati: impaginazione del medico, modello dello studio, rilascio e annullamento (tappa 13)', async () => {
    // Impaginazione del medico, con la prova di stampa.
    await page
      .getByRole('navigation', { name: 'Sezioni' })
      .getByRole('link', { name: 'Strumenti' })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Strumenti dello studio' }).waitFor();
    await page.getByRole('button', { name: 'Impaginazione' }).click();
    await page.getByRole('heading', { name: 'Impaginazione dei certificati' }).waitFor();
    await page.getByLabel('Con grazie (Times)').check();
    await page
      .getByLabel('Intestazione', { exact: true })
      .fill('Dott.ssa Medica Inventata\nMedicina generale – Via di prova 1');
    await page.getByLabel('Al centro').check();
    await page.getByLabel('Luogo proposto per «luogo e data»').fill('Comune di prova');
    await page.getByLabel('Timbro').fill('Timbro di prova');
    const [proof] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/profilo/impaginazione/anteprima')),
      page.getByRole('button', { name: 'Prova di stampa (PDF)' }).click(),
    ]);
    expect(proof.headers()['content-type']).toBe('application/pdf');
    for (const other of doctor.pages()) if (other !== page) await other.close();
    await page.getByRole('button', { name: 'Salva l’impaginazione' }).click();
    await page.getByText('Impaginazione salvata.').waitFor();
    await check(page, 'impaginazione dei certificati', true);

    // Un modello dello studio, con i segnaposto.
    await page.getByRole('button', { name: 'Modelli dei certificati' }).click();
    await page.getByRole('heading', { name: 'Modelli dello studio' }).waitFor();
    await page.getByLabel('Titolo').fill('Certificato di prova nel browser');
    await page
      .getByLabel('Testo', { exact: true })
      .fill(
        'Si certifica che {{paziente.cognome}} {{paziente.nome}}, nato/a il {{paziente.nato_il}}: {{campo.testo}}\n\n{{rilascio.luogo}}, {{rilascio.data}}',
      );
    await page.getByRole('button', { name: 'Salva il modello' }).click();
    await page.getByText('Modello salvato.').waitFor();
    await page.locator('.voce').filter({ hasText: 'Certificato di prova nel browser' }).waitFor();
    await page.getByText('Segnaposto che si possono usare').click();
    await check(page, 'modelli dei certificati', true);

    // Dalla cartella: anteprima, rilascio, PDF, annullamento.
    await page.goto(`${base}/pazienti/${s.richPatient}`);
    await openModule(page, 'Altri certificati');
    await page.getByRole('heading', { level: 1, name: 'Altri certificati' }).waitFor();
    await page.getByLabel('Modello').selectOption({ label: 'Certificato di prova nel browser' });
    // Il luogo arriva con una richiesta a sé, che può finire dopo la cartella (caduta 746, WebKit).
    await expect
      .poll(() => page.getByLabel('Luogo del rilascio').inputValue(), { timeout: 10_000 })
      .toBe('Comune di prova');
    await page.getByLabel('Testo', { exact: true }).fill('testo scritto nel browser.');
    const [preview] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/certificati-modelli/anteprima')),
      page.getByRole('button', { name: 'Anteprima (PDF)' }).click(),
    ]);
    expect(preview.headers()['content-type']).toBe('application/pdf');
    for (const other of doctor.pages()) if (other !== page) await other.close();
    await check(page, 'altri certificati, prima del rilascio', true);
    await page.getByRole('button', { name: 'Rilascia il certificato' }).click();
    await page
      .getByText('Certificato rilasciato: è nella cartella, da stampare e firmare.')
      .waitFor();
    const item = page.locator('.voce').filter({ hasText: 'Certificato di prova nel browser' });
    const href = await item.getByRole('link', { name: /PDF/ }).getAttribute('href');
    const pdf = await page.request.get(`${base}${href}`);
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    // La bozza si cancella dopo il rilascio.
    expect(await page.getByLabel('Modello').inputValue()).toBe('');
    await item.getByRole('button', { name: /Annulla/ }).click();
    await item.getByLabel('Motivo dell’annullamento').fill('Rilasciato per prova');
    await item.getByRole('button', { name: 'Conferma l’annullamento' }).click();
    await item.locator('.etichetta', { hasText: 'Annullato' }).waitFor();
    await check(page, 'altri certificati, rilasciati', true);
  });

  it('modello ufficiale del porto d’armi: le caselle come pulsanti in riga, poi il rilascio (D158)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}/certificati-modelli`);
    await page.getByRole('heading', { level: 1, name: 'Altri certificati' }).waitFor();
    await page.getByLabel('Modello').selectOption('porto-armi-anamnestico');
    const groups = page.locator('form fieldset.scelta-in-riga');
    await expect(groups.count()).resolves.toBe(17);
    for (const g of await groups.all()) await g.getByLabel('No', { exact: true }).check();
    await page
      .getByRole('group', { name: 'Malattie del sistema nervoso: epilessia' })
      .getByLabel('Pregressa', { exact: true })
      .check();
    await page.getByLabel('Professione').fill('Impiegata di prova');
    await page.getByLabel('Unità sanitaria locale n.').fill('ASL di prova');
    await page.getByLabel('Regione').fill('Regione di prova');
    await page.getByLabel('Luogo del rilascio').fill('Comune di prova');
    await check(page, 'altri certificati, porto d’armi', true);
    await page.getByRole('button', { name: 'Rilascia il certificato' }).click();
    await page
      .getByText('Certificato rilasciato: è nella cartella, da stampare e firmare.')
      .waitFor();
    const item = page.locator('.voce').filter({ hasText: 'PORTO D' }).first();
    const href = await item.getByRole('link', { name: /PDF/ }).getAttribute('href');
    expect((await page.request.get(`${base}${href}`)).headers()['content-type']).toBe(
      'application/pdf',
    );
  });

  it('Mod. 500 dell’INAIL: si stampa sul modulo, i «quali» compaiono con «SI», niente luogo (D321)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}/certificati-modelli`);
    await page.getByRole('heading', { level: 1, name: 'Altri certificati' }).waitFor();
    await page.getByLabel('Modello').selectOption('mod-500-medico');
    await page.getByText(/^Si stampa sul modulo ufficiale dell’ente/).waitFor();
    // Il modulo non stampa il luogo del rilascio: il campo non c'è.
    await expect(page.getByLabel('Luogo del rilascio').count()).resolves.toBe(0);
    await page
      .getByRole('group', { name: /^Prestazione/ })
      .getByLabel('Rendita diretta')
      .check();
    await page.getByLabel('Infortunio avvenuto il').fill('2026-06-03');
    await page.getByLabel('Data della prima visita').fill('2026-06-03');
    await page
      .getByLabel('Struttura dove è stata effettuata la prima visita')
      .fill('Pronto soccorso di prova');
    await page.getByLabel('Data della guarigione clinica').fill('2026-09-30');
    await page.getByLabel('Esame obiettivo e diagnosi').fill('Esame obiettivo di prova.');
    await page
      .getByLabel('Descrizione dei postumi invalidanti conseguenti all’evento')
      .fill('Postumi di prova.');
    await page.getByLabel('Valutazione medico legale dei postumi (%)').fill('18 per cento');
    // «Quali» si vede solo con «SI»; tornando a «NO» sparisce e non si manda.
    const esiti = page.getByRole('group', {
      name: /^Sono presenti esiti di altre lesioni o patologie pregresse/,
    });
    const quali = page.getByLabel('Quali esiti di altre lesioni o patologie pregresse');
    await esiti.getByLabel('NO', { exact: true }).check();
    await expect(quali.count()).resolves.toBe(0);
    await esiti.getByLabel('SI', { exact: true }).check();
    await quali.fill('Esiti di prova');
    // Scritto un «quali» e poi tornati a «NO», il testo scritto non si manda: il rilascio riesce.
    const invalid = page.getByRole('group', { name: /^Invalidità riconosciute/ });
    await invalid.getByLabel('SI', { exact: true }).check();
    await page.getByLabel('Quali invalidità riconosciute').fill('Invalidità civile di prova');
    await invalid.getByLabel('NO', { exact: true }).check();
    await expect(page.getByLabel('Quali invalidità riconosciute').count()).resolves.toBe(0);
    // Le menomazioni sono frasi: in colonna, con «Nessuna scelta» perché la scelta è facoltativa.
    const meno = page.getByRole('group', { name: /^Menomazione per l’assegno/ });
    expect(await meno.evaluate((e) => e.classList.contains('scelta-in-riga'))).toBe(false);
    expect(await meno.getByLabel('Nessuna scelta').isChecked()).toBe(true);
    await check(page, 'altri certificati, Mod. 500', true);
    // Senza il CAP nella cartella il programma lo dice prima del rilascio. Le prove di prima (il
    // certificato di malattia) danno la residenza al paziente: qui il CAP si toglie apposta.
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx.update(patient).set({ residencePostalCode: null }).where(eq(patient.id, s.richPatient)),
    );
    await page.getByRole('button', { name: 'Rilascia il certificato' }).click();
    await page.getByText('Paziente: manca cap di residenza').waitFor();
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx.update(patient).set({ residencePostalCode: '10100' }).where(eq(patient.id, s.richPatient)),
    );
    await page.getByRole('button', { name: 'Rilascia il certificato' }).click();
    await page
      .getByText('Certificato rilasciato: è nella cartella, da stampare e firmare.')
      .waitFor();
    const item = page.locator('.voce').filter({ hasText: 'Mod. 500' }).first();
    await item.getByText('Modello ufficiale, sul modulo dell’ente').waitFor();
    await item
      .getByText(/Quali esiti di altre lesioni o patologie pregresse: Esiti di prova/)
      .waitFor();
    await expect(item.getByText(/Quali invalidità riconosciute/).count()).resolves.toBe(0);
    const href = await item.getByRole('link', { name: /PDF/ }).getAttribute('href');
    expect((await page.request.get(`${base}${href}`)).headers()['content-type']).toBe(
      'application/pdf',
    );
  });

  it('AFT: il titolare crea l’AFT e condivide, il collega accetta l’invito e consulta la scheda (tappa 12, D187)', async () => {
    await page.goto(`${base}/strumenti?sezione=aft`);
    await page
      .getByRole('heading', { level: 2, name: 'Aggregazione funzionale territoriale' })
      .waitFor();
    await page.getByLabel('Nome dell’AFT').fill('AFT di prova');
    await page.getByRole('button', { name: 'Crea l’AFT' }).click();
    await page.getByRole('table', { name: 'Medici dell’AFT nel programma' }).waitFor();
    await page
      .getByLabel(
        'Condivido con i medici dell’AFT la scheda dei miei pazienti che hanno dato il consenso',
      )
      .check();
    await page.getByLabel('Invita un medico titolare: codice regionale').fill('MMG-PROVA-2');
    await page.getByRole('button', { name: 'Invita' }).click();
    await page.getByRole('cell', { name: 'Invitato, in attesa' }).waitFor();
    await check(page, 'AFT del titolare', true);
    // Il consenso del paziente, come lo registra lo studio nella sua cartella.
    const [rich] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    for (const tipo of ['aft_condivisione', 'aft_condivisione_pregressi']) {
      const given = await page.request.post(`${base}/api/pazienti/${s.richPatient}/consensi`, {
        data: { tipo, stato: 'dato', data: '2026-11-18' },
      });
      expect(given.status(), tipo).toBe(201);
    }

    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'it-IT',
    });

    await ctx.clock.setFixedTime(s.clock.now());
    const colleague = settling(await ctx.newPage());
    try {
      await loginInBrowser(colleague, 'collega');
      await colleague.goto(`${base}/strumenti?sezione=aft`);
      await colleague.getByRole('button', { name: 'Accetta l’invito' }).click();
      await colleague
        .getByRole('heading', { level: 2, name: 'Scheda di un paziente di un collega' })
        .waitFor();
      await colleague.getByLabel('Codice fiscale del paziente').fill(rich!.fiscalCode);
      await colleague
        .getByLabel('Motivo dell’accesso')
        .fill('Visita nell’ambulatorio serale dell’AFT');
      await colleague.getByRole('button', { name: 'Mostra la scheda' }).click();
      await colleague
        .getByText('Scheda condivisa con il consenso del paziente.', { exact: false })
        .waitFor();
      await colleague.getByText('Sostanza di prova', { exact: false }).first().waitFor();
      await expect(colleague.getByText('Farmaco riservato di prova').count()).resolves.toBe(0);
      // Si dice che la scheda può non essere completa (Garante, par. 5.1).
      await colleague.getByText('La scheda può non essere completa', { exact: false }).waitFor();
      // La scheda intera non riservata, sotto il riepilogo (D187).
      await colleague
        .getByRole('heading', {
          level: 4,
          name: 'Scheda: note di visita, esami, ricette e altre voci',
        })
        .waitFor();
      await check(colleague, 'AFT del collega, scheda', true);
      // L'attività svolta va nel registro di AFT e nella cronologia del medico curante.
      await colleague.getByLabel('Tipologia').selectOption('ambulatorio');
      await colleague.getByLabel('Esito', { exact: true }).fill('Controllo pressorio di prova');
      await colleague.getByRole('button', { name: 'Registra l’attività' }).click();
      await colleague
        .getByText('Attività registrata: il medico curante la vede nella cronologia.')
        .waitFor();
    } finally {
      await ctx.close();
    }
    // Il titolare vede chi ha consultato e perché, e che cosa ha fatto il collega.
    await page.reload();
    await page
      .getByRole('table', { name: 'Consultazioni dei colleghi sui miei pazienti' })
      .getByRole('cell', { name: 'Visita nell’ambulatorio serale dell’AFT' })
      .waitFor();
    await page
      .getByRole('table', { name: 'Attività dei colleghi sui miei pazienti' })
      .getByRole('cell', { name: 'Controllo pressorio di prova' })
      .waitFor();
    await check(page, 'AFT del titolare, consultazioni e attività', true);
  });

  it('Strumenti dell’amministratore: dati dello studio, postazioni e stato del servizio (tappa 14)', async () => {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'it-IT',
    });
    await ctx.clock.setFixedTime(s.clock.now());
    const admin = settling(await ctx.newPage());
    try {
      await loginInBrowser(admin, 'amministratore');
      await admin.goto(`${base}/strumenti?sezione=studio`);
      await admin
        .getByRole('heading', { level: 2, name: 'Dati e impostazioni dello studio' })
        .waitFor();
      await admin.getByLabel('Regione').fill(SCENARIO_REGION);
      await admin.getByLabel('Telefono').fill('000 0000002');
      await admin.getByRole('button', { name: 'Salva i dati dello studio' }).click();
      await admin.getByText('Dati e impostazioni dello studio salvati.').waitFor();
      await check(admin, 'dati dello studio, amministratore', true);

      await admin.goto(`${base}/strumenti?sezione=stampa`);
      await admin.getByRole('heading', { level: 2, name: 'Postazioni dello studio' }).waitFor();
      await admin.getByLabel('Nome della postazione').fill('Ambulatorio di prova');
      await admin.getByRole('button', { name: 'Aggiungi la postazione' }).click();
      await admin
        .getByRole('table', { name: 'Postazioni attive' })
        .getByRole('cell', { name: 'Ambulatorio di prova', exact: true })
        .first()
        .waitFor();
      await check(admin, 'postazioni e stampa, amministratore', true);
      // Preferenze di stampa dello studio (D180): i certificati dai modelli in A5.
      await admin
        .getByRole('heading', { level: 3, name: 'Preferenze dello studio e delle postazioni' })
        .waitFor();
      await admin
        .getByRole('button', {
          name: 'Modifica le preferenze dello studio per «Certificati dai modelli»',
        })
        .click();
      await admin.getByLabel('Stampante consigliata').fill('Stampante di prova');
      await admin.getByLabel('Carta', { exact: true }).selectOption('A5');
      await check(admin, 'preferenze di stampa di un documento', true);
      await admin.getByRole('button', { name: 'Salva le preferenze' }).click();
      await admin
        .getByRole('table', { name: 'Preferenze dello studio' })
        .getByText('Stampante di prova')
        .waitFor();

      await admin.goto(`${base}/strumenti?sezione=servizio`);
      await admin.getByRole('heading', { level: 2, name: 'Stato del servizio' }).waitFor();
      await check(admin, 'stato del servizio', true);
    } finally {
      await ctx.close();
    }
    // Il medico legge i dati dello studio senza poterli cambiare.
    await page.goto(`${base}/strumenti?sezione=studio`);
    await page
      .getByRole('heading', { level: 2, name: 'Dati e impostazioni dello studio' })
      .waitFor();
    await expect(
      page.getByRole('button', { name: 'Salva i dati dello studio' }).count(),
    ).resolves.toBe(0);
    // Il medico vede che cosa vale sulla sua postazione, senza le preferenze delle altre.
    await page.goto(`${base}/strumenti?sezione=stampa`);
    await page.getByRole('heading', { level: 3, name: 'Questa postazione' }).waitFor();
    await page
      .getByText(/Stampante di prova/)
      .first()
      .waitFor();
    await expect(
      page
        .getByRole('heading', { level: 3, name: 'Preferenze dello studio e delle postazioni' })
        .count(),
    ).resolves.toBe(0);
    await check(page, 'postazioni e stampa, medico', true);
  });

  it('utenti: l’amministratore crea una segreteria, che aspetta; il medico titolare la conferma e riceve la password (tappa 14, D179)', async () => {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'it-IT',
    });
    await ctx.clock.setFixedTime(s.clock.now());
    const admin = settling(await ctx.newPage());
    try {
      await loginInBrowser(admin, 'amministratore');
      await admin.goto(`${base}/strumenti?sezione=utenti`);
      await admin.getByRole('heading', { level: 2, name: 'Utenti e ruoli' }).waitFor();
      const form = admin.getByRole('form', { name: 'Nuovo utente' });
      await form.getByLabel('Nome utente').fill('segreteria.e2e');
      await form.getByLabel('Nome mostrato').fill('Segreteria di prova e2e');
      await form.getByLabel('Segreteria', { exact: true }).check();
      await form.getByRole('button', { name: 'Crea l’utente' }).click();
      await admin.getByText('Utente creato: Segreteria di prova e2e.').waitFor();
      // L'amministratore non riceve la password di chi lavora con i dati dei pazienti.
      await expect(admin.locator('.segreto').count()).resolves.toBe(0);
      await admin
        .getByRole('table', { name: 'Utenti dello studio' })
        .getByRole('row')
        .filter({ hasText: 'segreteria.e2e' })
        .getByText('In attesa di conferma di un titolare')
        .waitFor();
      await check(admin, 'utenti e ruoli, utente in attesa', true);
    } finally {
      await ctx.close();
    }
    // Il medico titolare la trova fra gli utenti da confermare, la conferma e riceve la password.
    await page.goto(`${base}/strumenti?sezione=conferme`);
    await page.getByRole('heading', { level: 2, name: 'Utenti da confermare' }).waitFor();
    const row = page
      .getByRole('table', { name: 'Utenti in attesa della conferma di un medico titolare' })
      .getByRole('row')
      .filter({ hasText: 'segreteria.e2e' });
    await row.waitFor();
    await check(page, 'utenti da confermare', true);
    page.once('dialog', (d) => void d.accept());
    await row.getByRole('button', { name: 'Conferma Segreteria di prova e2e' }).click();
    await page.getByText('Password temporanea di Segreteria di prova e2e').waitFor();
    await expect(page.locator('.segreto').innerText()).resolves.toMatch(/\S{8,}/);
    await page.getByRole('button', { name: 'Consegnata: nascondi la password' }).click();
    await page.getByText('Nessun utente da confermare.').waitFor();
    await expect(page.locator('.segreto').count()).resolves.toBe(0);
  });

  it('nuovo paziente e dati amministrativi: identità controllata, canale del promemoria (tappa 15)', async () => {
    // Un paziente inventato (D12): codice fiscale con la X in dodicesima posizione.
    const [nuovo] = generatePatients({ seed: `nuovo-paziente-e2e-${s.studioId}`, count: 1 });
    await page.goto(`${base}/pazienti`);
    await page.getByRole('heading', { level: 1, name: 'Pazienti' }).waitFor();
    await page.getByRole('link', { name: 'Nuovo paziente' }).click();
    await page.getByRole('heading', { level: 1, name: 'Nuovo paziente' }).waitFor();
    await page.getByLabel('Cognome').fill(nuovo!.lastName);
    await page.getByLabel('Nome', { exact: true }).fill(nuovo!.firstName);
    await page.getByLabel(nuovo!.sex === 'M' ? 'Maschile' : 'Femminile').check();
    await page.getByLabel('Data di nascita').fill(nuovo!.birthDate);
    await page.getByLabel('Comune o Stato estero di nascita').fill(nuovo!.birthPlace.name);
    await page.getByLabel('Codice catastale del luogo di nascita').fill(nuovo!.birthPlace.code);
    await page.getByLabel('Codice fiscale').fill(nuovo!.fiscalCode);
    await check(page, 'nuovo paziente', true);
    await registerPatient(page);

    // Dati amministrativi: il canale del promemoria scelto dal paziente (R15).
    await page.getByRole('link', { name: 'Dati amministrativi' }).first().click();
    // Si apre l'identità; le altre sezioni dal sottomenu, una alla volta (D244).
    await page.getByRole('heading', { level: 2, name: 'Identità' }).waitFor();
    await expect(
      page.getByRole('heading', { level: 2, name: 'Canale del promemoria' }).count(),
    ).resolves.toBe(0);
    await adminSection(page, 'Canale del promemoria');
    await page.getByRole('heading', { level: 2, name: 'Canale del promemoria' }).waitFor();
    await expect(page.getByRole('heading', { level: 2, name: 'Identità' }).count()).resolves.toBe(
      0,
    );
    await check(page, 'dati amministrativi', true);
    await page.getByRole('button', { name: 'Modifica canale del promemoria' }).click();
    await page
      .getByLabel('Canale scelto dal paziente')
      .selectOption({ label: 'Promemoria cartaceo' });
    const promemoria = page.getByRole('region', { name: 'Canale del promemoria' });
    await promemoria.getByRole('button', { name: /^Salva/ }).click();
    await promemoria.getByText('Promemoria cartaceo').first().waitFor();
  });

  it('genitori, tutori e familiari (D316): la madre di un minorenne lo rappresenta, nella fascia e nei consensi', async () => {
    // Un paziente del titolare reso minorenne: quindici anni oggi (persona inventata).
    const minor = s.patients.titolare[3]!;
    const today = studioDate(s.clock.now());
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(patient)
        .set({ birthDate: `${Number(today.slice(0, 4)) - 15}${today.slice(4)}` })
        .where(eq(patient.id, minor)),
    );
    await page.goto(`${base}/pazienti/${minor}/amministrazione#familiari`);
    const section = page.getByRole('region', { name: 'Genitori, tutori e familiari' });
    await section.getByText('Nessun familiare registrato.').waitFor();
    await section.getByRole('button', { name: 'Aggiungi un familiare' }).click();
    await section.getByLabel('Ruolo').selectOption({ label: 'Madre' });
    await section.getByLabel('Cognome').fill('Esempio');
    await section.getByLabel('Nome', { exact: true }).fill('Maria');
    await section.getByLabel('Telefono').fill('000 0000101');
    await check(page, 'familiare nuovo', true);
    await section.getByRole('button', { name: 'Salva il familiare' }).click();
    await section.getByText('Familiare aggiunto.').waitFor();
    const mother = section.locator('.familiare', { hasText: 'Maria Esempio (madre)' });
    await mother.getByText('Rappresenta il paziente').waitFor();
    await mother.getByText(/L\. 219\/2017, art\. 3, c\. 2/).waitFor();
    // La fascia, che si ricarica con il salvataggio: chi rappresenta il paziente, con il telefono.
    await page.getByText('Rappresentante: Maria Esempio (madre) · 000 0000101').waitFor();
    await check(page, 'genitori, tutori e familiari', true);

    // I consensi: chi rappresenta il paziente si mette in «Espresso da» con un clic.
    await page.goto(`${base}/pazienti/${minor}/privacy`);
    const proposals = page.getByRole('group', { name: 'Chi rappresenta il paziente' });
    await proposals.getByRole('button', { name: 'Maria Esempio (madre)' }).click();
    await expect(page.getByLabel('Espresso da, se non dal paziente').inputValue()).resolves.toBe(
      'Maria Esempio (madre)',
    );

    // «Togli», con la conferma: la madre non è più fra i familiari né nella fascia.
    await page.goto(`${base}/pazienti/${minor}/amministrazione#familiari`);
    const representative = page.getByText(/^Rappresentante: Maria Esempio/);
    await representative.waitFor();
    await section.getByRole('button', { name: 'Togli Maria Esempio' }).click();
    await section.getByRole('button', { name: 'Conferma: togli Maria Esempio' }).click();
    await section.getByText(/tolto dai familiari: resta nello storico/).waitFor();
    await section.getByText('Nessun familiare registrato.').waitFor();
    // Elenco e fascia si ricaricano con due richieste separate: si aspetta anche la fascia.
    await representative.waitFor({ state: 'detached' });
  });

  it('informative per i pazienti (D317): il testo dello studio in Strumenti, informativa e modulo dalla pagina Privacy', async () => {
    // Strumenti › Informative per i pazienti: il titolare scrive quella dello studio.
    await page.goto(`${base}/strumenti?sezione=informative`);
    const studio = page.getByRole('region', { name: 'Informativa dello studio' });
    await studio.getByText(/Non ancora scritta/).waitFor();
    await studio.getByRole('button', { name: /Scrivi il testo/ }).click();
    expect(await studio.getByLabel('Titolo').inputValue()).toBe('Informativa dello studio');
    await studio
      .getByLabel('Testo')
      .fill('Testo di prova dello studio, scritto nel browser.\n\nSecondo paragrafo di prova.');
    await check(page, 'informativa dello studio da scrivere', true);
    await studio.getByRole('button', { name: 'Salva la versione nuova' }).click();
    await studio.getByText('Informativa salvata: è la versione in vigore.').waitFor();
    await studio.getByText(/Secondo paragrafo di prova/).waitFor();
    await check(page, 'informative per i pazienti', true);

    // La pagina Privacy del paziente: l'informativa si stampa; poi un consenso e il suo modulo.
    const pid = s.patients.titolare[4]!;
    await page.goto(`${base}/pazienti/${pid}/privacy`);
    const notices = page.getByRole('list', { name: 'Informative da consegnare' });
    await notices.getByText(/«Informativa dello studio», versione del/).waitFor();
    await notices
      .getByText(/non ancora scritta dallo studio/)
      .first()
      .waitFor();
    const [notice] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/informative/studio/pdf')),
      notices.getByRole('button', { name: /Stampa\s*Informativa dello studio/ }).click(),
    ]);
    expect(notice.status()).toBe(200);
    expect(notice.headers()['content-type']).toBe('application/pdf');
    for (const other of doctor.pages()) if (other !== page) await other.close();
    await page
      .getByLabel('Consenso', { exact: true })
      .selectOption({ label: 'Fascicolo: consultazione per finalità di cura' });
    await page.getByRole('button', { name: 'Registra il consenso' }).click();
    await page.getByText('Consenso registrato.').waitFor();
    const table = page.getByRole('table', { name: 'Consensi del Fascicolo in vigore' });
    const [form] = await Promise.all([
      page.waitForResponse((r) => /\/consensi\/[^/]+\/modulo$/.test(new URL(r.url()).pathname)),
      table
        .getByRole('button', {
          name: /Stampa il modulo\s*Fascicolo: consultazione per finalità di cura/,
        })
        .click(),
    ]);
    expect(form.status()).toBe(200);
    expect(form.headers()['content-type']).toBe('application/pdf');
    for (const other of doctor.pages()) if (other !== page) await other.close();
    await check(page, 'privacy con le informative e il modulo del consenso', true);
  });

  it('nuovo paziente temporaneo: stato e scadenza della scelta in un passo solo (D199)', async () => {
    const [nuovo] = generatePatients({ seed: `temporaneo-e2e-${s.studioId}`, count: 1 });
    const scadenza = studioDayFrom(s.clock.now(), 120);
    await page.goto(`${base}/pazienti`);
    await page.getByRole('heading', { level: 1, name: 'Pazienti' }).waitFor();
    await page.getByRole('link', { name: 'Nuovo paziente' }).click();
    await page.getByRole('heading', { level: 1, name: 'Nuovo paziente' }).waitFor();
    await page.getByLabel('Cognome').fill(nuovo!.lastName);
    await page.getByLabel('Nome', { exact: true }).fill(nuovo!.firstName);
    await page.getByLabel(nuovo!.sex === 'M' ? 'Maschile' : 'Femminile').check();
    await page.getByLabel('Data di nascita').fill(nuovo!.birthDate);
    await page.getByLabel('Codice catastale del luogo di nascita').fill(nuovo!.birthPlace.code);
    await page.getByLabel('Codice fiscale').fill(nuovo!.fiscalCode);
    await page.getByLabel('Temporaneo, con la scadenza della scelta').check();
    await page.getByLabel('Scadenza della scelta', { exact: true }).fill(scadenza);
    await check(page, 'nuovo paziente temporaneo', true);
    await registerPatient(page);
    await page.locator('.testata-paziente').getByText('temporaneo', { exact: true }).waitFor();
    // La scelta del titolare c'è, in corso, con la scadenza.
    await page.getByRole('link', { name: 'Dati amministrativi' }).first().click();
    await adminSection(page, 'Scelta del medico');
    const choices = page.getByRole('table', { name: 'Scelte del medico registrate' });
    const row = choices
      .getByRole('row')
      .filter({ hasText: scadenza.split('-').reverse().join('/') });
    await row.waitFor();
    await row.getByText('In corso').waitFor();
  });

  it('importazione a passi: file, destinazione proposta, colonne, anteprima, prova, importazione (tappa 15)', async () => {
    // Pazienti inventati (D12): in prova si importano solo codici fiscali con la X.
    const nuovi = generatePatients({ seed: `importazione-e2e-${s.studioId}`, count: 3 });
    const csv = [
      'Codice fiscale;Cognome;Nome;Sesso;Data di nascita',
      ...nuovi.map((p) => [p.fiscalCode, p.lastName, p.firstName, p.sex, p.birthDate].join(';')),
    ].join('\r\n');
    await page.goto(`${base}/strumenti?sezione=importazione`);
    await page
      .getByRole('heading', { level: 2, name: 'Importazione da altri programmi' })
      .waitFor();
    await check(page, 'importazione: scegli il file', true);
    await page.getByLabel('File da importare').setInputFiles({
      name: 'pazienti-inventati.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf-8'),
    });
    await page.getByRole('button', { name: 'Carica e leggi il file' }).click();
    await page.getByRole('heading', { level: 4, name: 'File letto' }).waitFor();
    await page.getByRole('definition').filter({ hasText: 'Punto e virgola (;)' }).waitFor();

    // La destinazione è proposta dai nomi delle colonne: è solo un suggerimento.
    await page.getByRole('button', { name: 'Avanti: dove vanno i dati' }).click();
    await page.getByRole('heading', { level: 3, name: '2. Dove vanno i dati' }).waitFor();
    expect(await page.getByLabel('Dove vanno le righe').inputValue()).toBe('pazienti');
    await check(page, 'importazione: dove vanno i dati', true);

    await page.getByRole('button', { name: 'Avanti: colonne e campi' }).click();
    await page.getByRole('heading', { level: 3, name: '3. Colonne e campi' }).waitFor();
    await check(page, 'importazione: colonne e campi', true);

    await page.getByRole('button', { name: 'Mostra l’anteprima' }).click();
    await page.getByRole('heading', { level: 3, name: '4. Anteprima' }).waitFor();
    await page.getByText(nuovi[0]!.lastName).first().waitFor();
    await check(page, 'importazione: anteprima', true);

    await page.getByRole('button', { name: 'Avanti: prova senza scrivere' }).click();
    await page.getByRole('heading', { level: 3, name: '5. Prova senza scrivere' }).waitFor();
    await page.getByRole('button', { name: 'Fai la prova (non scrive nulla)' }).click();
    await page.getByText('Prova finita: nessun dato è stato scritto.').waitFor();
    await check(page, 'importazione: prova senza scrivere', true);
    // La prova non ha scritto nulla.
    const codici = nuovi.map((p) => p.fiscalCode);
    const scritti = async () =>
      (await t.db.select({ cf: patient.fiscalCode }).from(patient)).filter((r) =>
        codici.includes(r.cf),
      ).length;
    expect(await scritti()).toBe(0);

    await page.getByRole('button', { name: 'Avanti: importa' }).click();
    await page.getByRole('heading', { level: 3, name: '6. Importa' }).waitFor();
    const importa = page.getByRole('button', { name: 'Importa', exact: true });
    await expect(importa.isDisabled()).resolves.toBe(true);
    await page.getByLabel('Ho controllato la prova: importa i dati nel mio archivio').check();
    await check(page, 'importazione: conferma', true);
    await importa.click();
    await page.getByRole('heading', { level: 3, name: '7. Esito' }).waitFor();
    await page.getByText('Importazione finita.').waitFor();
    await check(page, 'importazione: esito', true);
    expect(await scritti()).toBe(3);

    // Il paziente importato si trova nell'elenco, come uno scritto a mano.
    await page.goto(`${base}/pazienti`);
    await page.getByLabel('Cerca un paziente').fill(nuovi[0]!.lastName);
    await page
      .locator('.paziente-riga', { hasText: new RegExp(nuovi[0]!.lastName, 'i') })
      .first()
      .waitFor();
  });

  it('importazione del Profilo Sanitario Sintetico in CDA2: mappatura proposta, tipo di terapia e confezioni scelti dal medico (D322)', async () => {
    // Il Profilo che scrive il programma, con un paziente inventato (D12).
    const [nuovo] = generatePatients({ seed: `pss-e2e-${s.studioId}`, count: 1 });
    const profilo = buildPssCda(
      sampleInput({
        patient: {
          ...sampleInput().patient,
          fiscalCode: nuovo!.fiscalCode,
          firstName: nuovo!.firstName,
          lastName: nuovo!.lastName,
          sex: nuovo!.sex,
          birthDate: nuovo!.birthDate,
        },
      }),
    );
    await page.goto(`${base}/strumenti?sezione=importazione`);
    await page
      .getByRole('heading', { level: 2, name: 'Importazione da altri programmi' })
      .waitFor();
    await page.getByLabel('File da importare').setInputFiles({
      name: 'profilo-sanitario-sintetico.xml',
      mimeType: 'application/xml',
      buffer: Buffer.from(profilo, 'utf-8'),
    });
    await page.getByRole('button', { name: 'Carica e leggi il file' }).click();
    await page.getByRole('heading', { level: 4, name: 'File letto' }).waitFor();
    await page
      .getByRole('definition')
      .filter({ hasText: 'Profilo Sanitario Sintetico in CDA2' })
      .waitFor();
    // Le note dicono che cosa resta fuori, con i conteggi.
    await page.getByText(/^Voci del piano di cura: non si importano: \d+$/).waitFor();
    await check(page, 'importazione: Profilo Sanitario Sintetico letto', true);

    // Le destinazioni sono già proposte; tipo di terapia e confezioni li sceglie il medico.
    await page.getByRole('button', { name: 'Avanti: dove vanno i dati' }).click();
    await page.getByRole('heading', { level: 3, name: '2. Dove vanno i dati' }).waitFor();
    await page.getByRole('button', { name: 'Avanti: colonne e campi' }).click();
    await page.getByRole('heading', { level: 3, name: '3. Colonne e campi' }).waitFor();
    const terapie = page.getByRole('region', { name: 'Foglio «Terapie» → Farmaci in terapia' });
    await terapie.getByLabel('Da dove arriva «Tipo di terapia»').selectOption('costante');
    await terapie
      .getByLabel('Valore di «Tipo di terapia» per tutte le righe')
      .selectOption({ label: 'Cronica' });
    await terapie.getByLabel('Da dove arriva «Confezioni per ricetta»').selectOption('costante');
    await terapie.getByLabel('Valore di «Confezioni per ricetta» per tutte le righe').fill('1');
    await check(page, 'importazione: Profilo, tipo di terapia e confezioni', true);

    await page.getByRole('button', { name: 'Mostra l’anteprima' }).click();
    await page.getByRole('heading', { level: 3, name: '4. Anteprima' }).waitFor();
    await page.getByRole('button', { name: 'Avanti: prova senza scrivere' }).click();
    await page.getByRole('heading', { level: 3, name: '5. Prova senza scrivere' }).waitFor();
    await page.getByRole('button', { name: 'Fai la prova (non scrive nulla)' }).click();
    await page.getByText('Prova finita: nessun dato è stato scritto.').waitFor();
    await page.getByRole('button', { name: 'Avanti: importa' }).click();
    await page.getByRole('heading', { level: 3, name: '6. Importa' }).waitFor();
    await page.getByLabel('Ho controllato la prova: importa i dati nel mio archivio').check();
    await page.getByRole('button', { name: 'Importa', exact: true }).click();
    await page.getByRole('heading', { level: 3, name: '7. Esito' }).waitFor();
    await page.getByText('Importazione finita.').waitFor();
    await check(page, 'importazione: esito del Profilo', true);

    // Le voci del Profilo sono nella cartella del paziente nuovo.
    const [importato] = await t.db
      .select()
      .from(patient)
      .where(eq(patient.fiscalCode, nuovo!.fiscalCode));
    expect(importato).toBeDefined();
    const voci = await t.db
      .select({ kind: clinicalEntry.kind })
      .from(clinicalEntry)
      .where(eq(clinicalEntry.patientId, importato!.id));
    expect(new Set(voci.map((v) => v.kind))).toEqual(
      new Set([
        'allergy',
        'anamnesis',
        'device',
        'encounter',
        'functional_status',
        'lab_result',
        'measurement',
        'problem',
        'procedure',
        'risk_factor',
        'vaccination',
      ]),
    );
  });

  it('elenchi dello studio: il medico aggiunge un contatto utile (tappa 14, D175)', async () => {
    await page.goto(`${base}/strumenti?sezione=elenchi&elenco=contatto`);
    await page.getByRole('heading', { level: 2, name: 'Elenchi dello studio' }).waitFor();
    await page.getByLabel('Nome', { exact: true }).fill('Laboratorio di prova e2e');
    await page.getByLabel('Tipo', { exact: true }).selectOption({ label: 'Laboratorio' });
    await page.getByLabel('Telefono (facoltativo)').fill('000 0000099');
    await page.getByRole('button', { name: 'Aggiungi all’elenco' }).click();
    await page.getByText(/«Laboratorio di prova e2e» aggiunto/).waitFor();
    await page
      .getByRole('table', { name: /Contatti utili in uso/ })
      .getByText('Laboratorio di prova e2e')
      .waitFor();
    await check(page, 'elenchi dello studio', true);
  });

  it('archivio: autorizzazione al sostituto e sua revoca, avvisi da completare; registro di amministrazione (tappa 14, D177)', async () => {
    await page.goto(`${base}/archivio?sezione=autorizzazioni`);
    await page.getByRole('heading', { level: 2, name: 'Autorizzazioni sull’archivio' }).waitFor();
    await page.getByLabel('Medico', { exact: true }).selectOption({ index: 1 });
    await page.getByLabel('Dal', { exact: true }).fill(studioDate(s.clock.now()));
    await page.getByLabel('Al (compreso)').fill(studioDayFrom(s.clock.now(), 3));
    await page.getByLabel('Motivo', { exact: true }).fill('Ferie di prova nel browser');
    await page.getByRole('button', { name: 'Autorizza', exact: true }).click();
    const row = page.getByRole('row').filter({ hasText: 'Ferie di prova nel browser' });
    await row.getByText('Attiva').waitFor();
    await check(page, 'archivio: autorizzazioni', true);
    // La revoca chiede conferma e chiude subito.
    page.once('dialog', (d) => void d.accept());
    await row.getByRole('button', { name: /^Revoca/ }).click();
    await row.getByText('Revocata').waitFor();
    // Avvisi: con le soglie vuote la pagina dice che cosa completare, con la fonte.
    await archiveSection(page, 'Avvisi sugli accessi');
    await page.getByRole('heading', { level: 2, name: 'Avvisi sugli accessi anomali' }).waitFor();
    await page.getByText('Soglie da completare.').waitFor();
    await check(page, 'archivio: avvisi sugli accessi anomali');

    await page.goto(`${base}/strumenti?sezione=registro`);
    await page
      .getByRole('heading', { level: 2, name: 'Registro delle azioni di amministrazione' })
      .waitFor();
    await page
      .getByRole('cell', { name: /Autorizzazione revocata/ })
      .first()
      .waitFor();
    await check(page, 'registro di amministrazione', true);
  });

  it('referto di laboratorio con due esami e vaccinazione, scritti a mano (tappa 15, D176)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}/esami`);
    await page.getByRole('heading', { level: 2, name: 'Nuovo referto di laboratorio' }).waitFor();
    await page.getByLabel('Data del referto').fill(studioDate(s.clock.now()));
    const first = page.getByRole('group', { name: 'Esame 1' });
    await first.getByLabel('Esame', { exact: true }).fill('Esame di prova nel browser');
    await first.getByLabel('Valore', { exact: true }).fill('13,5');
    await first.getByLabel('Min.', { exact: true }).fill('12');
    await first.getByLabel('Max.', { exact: true }).fill('16');
    // Il codice LOINC stampato sul referto e l'unità UCUM, dai dizionari del Ministero (D310).
    await first.getByRole('button', { name: 'Cerca l’esame nel dizionario LOINC' }).click();
    await first
      .getByLabel('Dizionario LOINC del Ministero: parole in inglese o codice')
      .fill('718-7');
    await first.getByRole('button', { name: 'Usa 718-7', exact: true }).click();
    await expect(first.getByLabel('Codice LOINC').inputValue()).resolves.toBe('718-7');
    await first.getByRole('button', { name: 'Cerca l’unità UCUM' }).click();
    await first
      .getByLabel('Unità di misura UCUM: parole in inglese o codice')
      .fill('gram deciliter');
    await first.getByRole('button', { name: 'Usa g/dL', exact: true }).click();
    await expect(first.getByLabel('Unità di misura', { exact: true }).inputValue()).resolves.toBe(
      'g/dL',
    );
    await page.getByRole('button', { name: 'Aggiungi un esame' }).click();
    const second = page.getByRole('group', { name: 'Esame 2' });
    await second.getByLabel('Esame', { exact: true }).fill('Altro esame di prova nel browser');
    await second.getByLabel('Valore', { exact: true }).fill('negativo');
    await check(page, 'nuovo referto di laboratorio', true);
    await page.getByRole('button', { name: 'Registra il referto' }).click();
    await page.getByText('Altro esame di prova nel browser').last().waitFor();
    await page.getByText('Esame di prova nel browser', { exact: true }).last().waitFor();
    // Il codice è registrato con la descrizione del dizionario.
    const [coded] = await t.db
      .select({ code: labResultDetail.loincCode, description: labResultDetail.loincDescription })
      .from(labResultDetail)
      .where(eq(labResultDetail.analyte, 'Esame di prova nel browser'));
    expect(coded).toEqual({ code: '718-7', description: 'Hemoglobin (Bld) [Mass/Vol]' });

    await page.goto(`${base}/pazienti/${s.richPatient}/voci`);
    await page.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();
    await page.getByRole('button', { name: 'Vaccinazioni' }).click();
    // Con WebKit la vaccinazione scritta mentre la scheda finiva di caricarsi non era stata
    // registrata (giri 965 e 966 dell'8/12/2026): si aspetta la pagina ferma, come dopo ogni
    // caricamento, e si controlla il campo prima di registrare.
    await settle(page);
    await page.getByLabel('Vaccino', { exact: true }).fill('Vaccino di prova nel browser');
    await page.getByLabel('Campagna vaccinale').fill('Campagna di prova');
    expect(await page.getByLabel('Vaccino', { exact: true }).inputValue()).toBe(
      'Vaccino di prova nel browser',
    );
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.locator('.voce').filter({ hasText: 'Vaccino di prova nel browser' }).waitFor();
    await check(page, 'voci cliniche: vaccinazioni', true);
  });

  it(
    'referto letto dal file: PDF con il testo dall’importazione, scansione PNG e PDF di sole immagini dagli esami (D370)',
    { timeout: 300_000 },
    async () => {
      // Un paziente inventato del titolare che le altre prove non usano.
      const pid = s.patients.titolare.filter((x) => x !== s.richPatient).at(-1)!;
      const [who] = await t.db
        .select({ cf: patient.fiscalCode, nome: patient.firstName, cognome: patient.lastName })
        .from(patient)
        .where(eq(patient.id, pid));
      const day = studioDate(s.clock.now());
      // Le righe del PDF con il testo sono quelle della «scansione» inventata.
      const rows = SCAN_ROWS;
      const header = [
        'Laboratorio di prova Beta srl',
        `Paziente: ${who!.cognome} ${who!.nome}`,
        `Codice fiscale: ${who!.cf}`,
        `Data referto: ${day.split('-').reverse().join('/')}`,
      ];
      const titles = SCAN_TITLES;
      // Il PDF con il testo, come lo scrive un laboratorio.
      const textPdf = await (async () => {
        const doc = await PDFDocument.create();
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const sheet = doc.addPage([595, 842]);
        const put = (text: string, x: number, y: number) =>
          sheet.drawText(text, { x, y, size: 11, font });
        header.forEach((l, i) => put(l, 50, 780 - i * 18));
        const cols = [50, 230, 320, 400];
        titles.forEach((h, i) => put(h, cols[i]!, 680));
        rows.forEach(([n, v, u, lo, hi], i) =>
          [n, v, u, `${lo} - ${hi}`].forEach((x, k) => put(x, cols[k]!, 655 - i * 20)),
        );
        return Buffer.from(await doc.save());
      })();
      // La scansione: un referto inventato disegnato da Chromium e fotografato una volta sola
      // (immagini/genera.ts): la fotografia fatta a ogni giro cambiava da una macchina all'altra, e
      // con lei il riconoscimento del testo (CI, giro 901). Poi la stessa immagine in un PDF.
      const png = readFileSync(join(import.meta.dirname, 'immagini', 'referto-scansione.png'));
      const scanPdf = await (async () => {
        const doc = await PDFDocument.create();
        const image = await doc.embedPng(png);
        const height = (595 * image.height) / image.width;
        doc.addPage([595, 842]).drawImage(image, { x: 0, y: 842 - height, width: 595, height });
        return Buffer.from(await doc.save());
      })();
      const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
      const reportWith = async (bytes: Buffer) =>
        (
          await t.db
            .select({
              patient: clinicalEntry.patientId,
              kind: clinicalEntry.kind,
              lab: reportDetail.facility,
              type: attachment.mediaType,
            })
            .from(attachment)
            .innerJoin(clinicalEntry, eq(clinicalEntry.id, attachment.entryId))
            .innerJoin(reportDetail, eq(reportDetail.entryId, attachment.entryId))
            .where(eq(attachment.sha256, sha(bytes)))
        )[0];
      // Le righe lette sono quelle del referto; dalla scansione il nome può avere una lettera
      // sbagliata, i numeri no (verificato su un referto vero, D370).
      const expectRows = async (scan: boolean) => {
        for (const [i, [n, v, u, lo, hi]] of rows.entries()) {
          const g = page.getByRole('group', { name: new RegExp(`^Esame ${i + 1}( |$)`) });
          const value = (label: string) => g.getByLabel(label, { exact: true }).inputValue();
          if (scan) await expect(value('Esame')).resolves.toMatch(new RegExp(n.slice(0, 5), 'i'));
          else await expect(value('Esame')).resolves.toBe(n);
          await expect(value('Valore')).resolves.toBe(v);
          if (!scan) await expect(value('Unità di misura')).resolves.toBe(u);
          await expect(value('Min.')).resolves.toBe(lo);
          await expect(value('Max.')).resolves.toBe(hi);
        }
        await expect(page.getByRole('group', { name: /^Esame 4( |$)/ }).count()).resolves.toBe(0);
        await expect(page.getByLabel('Data del referto').inputValue()).resolves.toBe(
          scan ? SCAN_DAY : day,
        );
      };
      // Dalla scansione il codice fiscale può uscire con una lettera sbagliata: allora si conferma.
      const patientChecked = async () => {
        if (
          !(await page
            .getByText('Il codice fiscale del referto è quello del paziente.')
            .isVisible())
        )
          await page.getByLabel('Ho controllato sul referto: è di questo paziente').check();
      };

      // 1. Dall'importazione: il PDF non è rifiutato, si legge qui e si trova il paziente.
      await page.goto(`${base}/strumenti?sezione=importazione`);
      await page
        .getByRole('heading', { level: 2, name: 'Importazione da altri programmi' })
        .waitFor();
      await page.getByLabel('File da importare').setInputFiles({
        name: 'referto-inventato.pdf',
        mimeType: 'application/pdf',
        buffer: textPdf,
      });
      await page.getByRole('button', { name: 'Carica e leggi il file' }).click();
      await page.getByRole('heading', { level: 4, name: 'Referto di laboratorio letto' }).waitFor();
      await check(page, 'importazione: referto letto', true);
      await page.getByRole('button', { name: 'Apri i suoi esami con i valori letti' }).click();
      await page.getByRole('heading', { level: 1, name: 'Risultati degli esami' }).waitFor();
      await page.getByText('Letto dal testo del PDF').waitFor();
      await page.getByText('Il codice fiscale del referto è quello del paziente.').waitFor();
      await expect(page.getByLabel('Laboratorio', { exact: true }).inputValue()).resolves.toBe(
        'Laboratorio di prova Beta srl',
      );
      await expectRows(false);
      await check(page, 'esami: referto letto dal PDF', true);
      await page.getByRole('button', { name: 'Registra il referto' }).click();
      await page.getByText('Registrati 3 esami, con il file del referto allegato.').waitFor();
      await expect(reportWith(textPdf)).resolves.toEqual({
        patient: pid,
        kind: 'report',
        lab: 'Laboratorio di prova Beta srl',
        type: 'application/pdf',
      });

      // 2. Dagli esami, la scansione in PNG.
      const reader = page.getByLabel('Leggi il referto dal file');
      await reader.setInputFiles({
        name: 'referto-scansionato.png',
        mimeType: 'image/png',
        buffer: png,
      });
      await page.getByText('Letto dalla scansione').waitFor({ timeout: 180_000 });
      await expectRows(true);
      await patientChecked();
      await page.getByRole('button', { name: 'Registra il referto' }).click();
      await page.getByText('Registrati 3 esami, con il file del referto allegato.').waitFor();
      await expect(reportWith(png)).resolves.toMatchObject({ patient: pid, type: 'image/png' });

      // 3. Il PDF di sole immagini: si legge come una scansione; il file si può non allegare.
      await reader.setInputFiles({
        name: 'referto-immagine.pdf',
        mimeType: 'application/pdf',
        buffer: scanPdf,
      });
      await page.getByText('Letto dalla scansione').waitFor({ timeout: 180_000 });
      await expectRows(true);
      await patientChecked();
      await page.getByRole('button', { name: 'Non allegare il file' }).click();
      await page.getByRole('button', { name: 'Registra il referto' }).click();
      await page.getByText('Registrati 3 esami.').waitFor();
      await expect(reportWith(scanPdf)).resolves.toBeUndefined();
    },
  );

  it(
    'letture dei referti: la segreteria prepara dal file, il medico apre da «Oggi», corregge e conferma (D371)',
    { timeout: 120_000 },
    async () => {
      // Il paziente inventato della prova del referto letto (D370).
      const pid = s.patients.titolare.filter((x) => x !== s.richPatient).at(-1)!;
      const [who] = await t.db
        .select({ cf: patient.fiscalCode, nome: patient.firstName, cognome: patient.lastName })
        .from(patient)
        .where(eq(patient.id, pid));
      const day = studioDate(s.clock.now());
      const pdf = await (async () => {
        const doc = await PDFDocument.create();
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const sheet = doc.addPage([595, 842]);
        const put = (text: string, x: number, y: number) =>
          sheet.drawText(text, { x, y, size: 11, font });
        [
          'Laboratorio di prova Delta srl',
          `Paziente: ${who!.cognome} ${who!.nome}`,
          `Codice fiscale: ${who!.cf}`,
          `Data referto: ${day.split('-').reverse().join('/')}`,
        ].forEach((l, i) => put(l, 50, 780 - i * 18));
        const cols = [50, 230, 320, 400];
        ['Esame', 'Risultato', 'Unità', 'Valori di riferimento'].forEach((h, i) =>
          put(h, cols[i]!, 680),
        );
        [
          ['Glucosio', '104', 'mg/dl', '70 - 99'],
          ['Creatinina', '0,9', 'mg/dl', '0,5 - 1,1'],
        ].forEach((r, i) => r.forEach((x, k) => put(x, cols[k]!, 655 - i * 20)));
        return Buffer.from(await doc.save());
      })();

      // 1. La segreteria legge il file e prepara la lettura: i risultati non li vede.
      const ctx = await browser.newContext({
        viewport: { width: 1024, height: 768 },
        locale: 'it-IT',
      });
      await ctx.clock.setFixedTime(s.clock.now());
      const sec = settling(await ctx.newPage());
      try {
        await loginInBrowser(sec, 'segreteria');
        await sec.goto(`${base}/pazienti/${pid}/esami`);
        await sec
          .getByRole('heading', { level: 2, name: 'Lettura di un referto per il medico' })
          .waitFor();
        await expect(
          sec.getByRole('heading', { level: 2, name: 'Risultati' }).count(),
        ).resolves.toBe(0);
        await sec.getByLabel('Leggi il referto dal file').setInputFiles({
          name: 'referto-delta.pdf',
          mimeType: 'application/pdf',
          buffer: pdf,
        });
        await sec.getByText('Letto dal testo del PDF').waitFor({ timeout: 60_000 });
        await sec.getByText('Il codice fiscale del referto è quello del paziente.').waitFor();
        await check(sec, 'esami: lettura preparata dalla segreteria', true);
        await sec.getByRole('button', { name: 'Prepara per il medico' }).click();
        await sec
          .getByText('Lettura preparata: 2 esami in attesa del medico, con il file del referto.')
          .waitFor();
        await sec.getByRole('button', { name: 'Ritira la lettura' }).waitFor();
        await check(sec, 'esami: letture in attesa, vista della segreteria');
      } finally {
        await ctx.close();
      }

      // 2. Il medico la trova in «Oggi», la apre, corregge un valore e conferma.
      await gotoNewPage(page, base);
      await page.getByRole('link', { name: /^Referti da confermare \d+$/ }).click();
      const heading = page.getByRole('heading', { level: 3, name: 'Referti da confermare' });
      await expect.poll(() => heading.evaluate((el) => el === document.activeElement)).toBe(true);
      await check(page, 'Oggi con i referti da confermare', true);
      await page.getByRole('link', { name: `${who!.nome} ${who!.cognome}` }).click();
      await page
        .getByRole('heading', { level: 2, name: 'Lettura del referto da confermare' })
        .waitFor();
      await page.getByText(/Lettura preparata da Lucia Bassi, dal testo del PDF/).waitFor();
      await expect(
        page.getByRole('link', { name: 'Apri il file «referto-delta.pdf»' }).getAttribute('href'),
      ).resolves.toMatch(/\/letture-referti\/[0-9a-f-]+\/file$/);
      const second = page.getByRole('group', { name: /^Esame 2( |$)/ });
      await expect(second.getByLabel('Esame', { exact: true }).inputValue()).resolves.toBe(
        'Creatinina',
      );
      await second.getByLabel('Valore', { exact: true }).fill('0,8');
      await check(page, 'esami: lettura da confermare', true);
      await page.getByRole('button', { name: 'Conferma e registra' }).click();
      await page
        .getByText('Registrati 2 esami, con il file del referto allegato: la lettura è confermata.')
        .waitFor();
      const [r] = await t.db.select().from(labReading).where(eq(labReading.patientId, pid));
      expect(r).toMatchObject({
        status: 'confirmed',
        preparedBy: s.users.segreteria.id,
        decidedBy: s.users.titolare.id,
      });
      const [att] = await t.db
        .select({ sha256: attachment.sha256 })
        .from(attachment)
        .where(eq(attachment.entryId, r!.reportEntryId!));
      expect(att?.sha256).toBe(createHash('sha256').update(pdf).digest('hex'));
    },
  );

  it('vaccinazione antinfluenzale: stagione, categoria scelta dal medico, elenco della stagione e CSV (D354)', async () => {
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/voci`);
    await page.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();
    await page.getByRole('button', { name: 'Vaccinazioni' }).click();
    // Il vaccino scritto si perdeva se in quel momento arrivava la risposta dell'elenco (giri 971 e
    // 990 dell'8/12/2026): la causa era il controllo della versione (`update.ts`), che cambiava il
    // suo stato durante l'evento. Si aspetta comunque la pagina ferma, come per le altre
    // vaccinazioni, e si controlla il campo prima di registrare.
    await settle(page);
    const vaccine = page.getByLabel('Vaccino', { exact: true });
    await vaccine.fill('Vaccino antinfluenzale di prova nel browser');
    await page.getByLabel('Stagione antinfluenzale').selectOption('2026-2027');
    // La categoria la sceglie il medico: il programma non la propone (regola 3).
    const category = page.getByLabel('Categoria', { exact: true });
    await expect(category.inputValue()).resolves.toBe('');
    await category.selectOption('CONTATTI');
    await page
      .locator('p.aiuto', { hasText: 'Familiari e contatti (adulti e bambini) di persone ad alto' })
      .waitFor();
    await check(page, 'nuova vaccinazione antinfluenzale', true);
    expect(await vaccine.inputValue()).toBe('Vaccino antinfluenzale di prova nel browser');
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Voce registrata.').waitFor();
    await page
      .locator('.voce')
      .filter({ hasText: 'stagione 2026-2027, categoria CONTATTI' })
      .first()
      .waitFor();

    // L'elenco della stagione dell'archivio, con il CSV.
    await gotoNewPage(page, `${base}/archivio/vaccinazioni-antinfluenzali?stagione=2026-2027`);
    await page.getByRole('heading', { level: 1, name: 'Vaccinazioni antinfluenzali' }).waitFor();
    await page
      .getByRole('table', { name: 'Vaccinati della stagione 2026-2027, per cognome' })
      .getByRole('row', { name: new RegExp(`${lastName} ${firstName}.*CONTATTI`) })
      .first()
      .waitFor();
    await check(page, 'elenco dei vaccinati antinfluenzali', true);
    const href = await page
      .getByRole('link', { name: 'Scarica l’elenco in CSV' })
      .getAttribute('href');
    expect(href).toBe(
      `/api/archivi/${s.archives.titolare}/vaccinazioni-antinfluenzali/esportazione?stagione=2026-2027&formato=elenco-vaccinati`,
    );
    const csv = await page.request.get(`${base}${href}`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()['content-type']).toMatch(/^text\/csv/);
    const lines = (await csv.text()).split('\r\n');
    expect(lines[0]).toBe(
      '\uFEFFCognome;Nome;Codice fiscale;Data di nascita;Data della vaccinazione;Categoria;Descrizione della categoria',
    );
    expect(
      lines.some((l) => l.startsWith(`${lastName};${firstName};`) && l.includes(';CONTATTI;')),
    ).toBe(true);
  });

  it('ricetta fatta con un altro programma nei farmaci prescritti; terapia conclusa (tappa 15, D176)', async () => {
    await page.goto(`${base}/pazienti/${s.richPatient}/farmaci`);
    await page
      .getByRole('heading', { level: 2, name: /Farmaci prescritti con un altro programma/ })
      .waitFor();
    await page
      .getByRole('button', { name: 'Registra una ricetta fatta con un altro programma' })
      .click();
    await page.getByLabel('Data della ricetta').fill('2026-01-15');
    await page.getByLabel('Nome del farmaco').fill('Farmaco di un altro programma');
    await page.getByLabel('Programma con cui è stata fatta').fill('Programma di prova');
    await check(page, 'ricetta fatta con un altro programma', true);
    await page.getByRole('button', { name: 'Registra la ricetta' }).click();
    // La riga del farmaco dice da dove viene l'ultima ricetta, anche chiusa (D246).
    await page
      .locator('.elenco-farmaci > li')
      .filter({ hasText: 'Farmaco di un altro programma' })
      .locator('.farmaco-ultima', { hasText: 'con un altro programma' })
      .waitFor();

    // Una terapia in corso, conclusa dalla sua pagina: non si sospende e non si ripete più.
    const [t1] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(therapy)
        .values({
          patientId: s.richPatient,
          drugName: 'Farmaco da concludere nel browser',
          kind: 'chronic',
          startOn: '2026-01-01',
          createdBy: s.users.titolare.id,
        })
        .returning({ id: therapy.id }),
    );
    await page.goto(`${base}/pazienti/${s.richPatient}/terapie/${t1!.id}`);
    await page.getByRole('button', { name: 'Concludi…' }).click();
    await page.getByRole('heading', { level: 2, name: 'Concludi la terapia' }).waitFor();
    await page.getByLabel('Conclusa il').fill(studioDate(s.clock.now()));
    await check(page, 'conclusione della terapia', true);
    await page.getByRole('button', { name: 'Concludi la terapia' }).click();
    // L'avviso dell'azione, poi la testata della terapia riletta: «Terapia conclusa il …» compare in
    // tutti e due, e un browser veloce (Firefox) li mostra insieme.
    await page.getByText(/è tra le terapie sospese o concluse dei farmaci prescritti/).waitFor();
    await page.locator('strong', { hasText: /^Terapia conclusa il / }).waitFor();
    // La pagina rilegge la terapia dopo l'avviso: si aspetta che «Sospendi…» sparisca.
    await expect
      .poll(() => page.getByRole('button', { name: 'Sospendi…' }).count(), { timeout: 5000 })
      .toBe(0);
  });

  it('pagina della password: regole lette dal servizio, accessibile (tappa 14)', async () => {
    await page.goto(`${base}/profilo/password`);
    await page.getByRole('heading', { level: 1, name: 'Cambia la password' }).waitFor();
    await check(page, 'cambio della password', true);
  });

  it('promemoria del medico e ricerca dei pazienti (D391, D392): «Sposta» apre la data; la ricerca trova il paziente; accessibili', async () => {
    // Un promemoria sulla terapia del paziente ricco, per oggi: «Fatto» e «Sposta».
    const [current] = await t.db
      .select({ id: therapy.id })
      .from(therapy)
      .where(and(eq(therapy.patientId, s.richPatient), eq(therapy.reserved, false)));
    await t.db
      .update(therapy)
      .set({ reminderOn: studioDate(s.clock.now()), reminderDoneAt: null, reminderDoneBy: null })
      .where(eq(therapy.id, current!.id));
    await page.goto(`${base}/promemoria`);
    await page.getByRole('heading', { level: 1, name: 'Promemoria' }).waitFor();
    await page.getByRole('heading', { level: 2, name: /^Di oggi/ }).waitFor();
    await page
      .getByRole('button', { name: /^Sposta il promemoria di / })
      .first()
      .click();
    await page.getByLabel('Promemoria il').first().waitFor();
    await check(page, 'promemoria del medico', true);
    await page.goto(`${base}/archivio/ricerche`);
    await page.getByRole('heading', { level: 1, name: 'Ricerca dei pazienti' }).waitFor();
    await page.getByLabel('Con uno di questi codici').fill('000');
    // Con l'esame scritto compaiono i mesi, i valori e l'unità (D466).
    await page
      .getByLabel('Un risultato dell’esame: nome che contiene', { exact: true })
      .fill('glicata');
    await page.getByLabel('Unità, come sul referto').waitFor();
    await page.getByRole('button', { name: 'Cerca', exact: true }).click();
    await page.getByRole('heading', { level: 2, name: /^Trovati / }).waitFor();
    await check(page, 'ricerca dei pazienti', true);
  });

  it('blocchi del conto: l’avviso nella cornice porta alla pagina, accessibile; visti, l’avviso sparisce (D188)', async () => {
    // Un blocco della segreteria, con indirizzi di documentazione (RFC 5737): lo vede il titolare.
    await t.db.insert(accountLock).values({
      studioId: s.studioId,
      userId: s.users.segreteria.id,
      reason: 'passwords',
      failures: 50,
      lockedAt: s.clock.now(),
      lockedUntil: new Date(s.clock.now().getTime() + 15 * 60_000),
      addresses: ['192.0.2.10', '192.0.2.11'],
      workstations: ['pc-fuori'],
    });
    await page.goto(base);
    await page.getByText(/Un blocco del conto dopo troppi tentativi sbagliati/).waitFor();
    await page.getByRole('link', { name: 'Vedi i blocchi' }).click();
    await page.getByRole('heading', { level: 1, name: 'Blocchi del conto' }).waitFor();
    await page.getByText('192.0.2.10, 192.0.2.11').waitFor();
    await check(page, 'blocchi del conto', true);
    await page.getByRole('button', { name: 'Segna come visti' }).click();
    await page.getByText('Nessun blocco da vedere.').waitFor();
    await page.goto(base);
    await page.getByText('Controllo di prova').waitFor();
    expect(await page.getByText(/blocchi? del conto dopo troppi tentativi/).count()).toBe(0);
  });

  it('molte cartelle aperte (D68): venti schede, la ventunesima chiude la meno usata; pagine nuove e scritti ricordati per paziente', async () => {
    // Pazienti inventati in più nell'archivio del titolare, per superare il massimo di 20. Il primo
    // è omonimo del primo paziente, apposta: le schede degli omonimi si distinguono con la data di
    // nascita (D68). Le schede si cercano per cartella, non per nome: i nomi inventati cambiano a
    // ogni giro, e due pazienti dello scenario con lo stesso nome facevano cadere la prova (prove su
    // GitHub del 20/11/2026, con Firefox e con WebKit).
    const [first] = await t.db
      .select()
      .from(patient)
      .where(eq(patient.id, s.patients.titolare[0]!));
    const extra = generatePatients({ seed: `molte-cartelle-${s.studioId}`, count: 18 }).map(
      (p, i) => {
        if (i > 0) return p;
        const birthDate = p.birthDate === first!.birthDate ? '1950-01-01' : p.birthDate;
        const fiscalCode = buildFiscalCode({
          surname: first!.lastName,
          name: first!.firstName,
          birthDate,
          sex: first!.sex,
          placeCode: p.birthPlace.code,
        });
        return {
          ...p,
          firstName: first!.firstName,
          lastName: first!.lastName,
          sex: first!.sex,
          birthDate,
          fiscalCode,
        };
      },
    );
    const added = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(patient)
        .values(
          extra.map((p) => ({
            studioId: s.studioId,
            archiveId: s.archives.titolare,
            firstName: p.firstName,
            lastName: p.lastName,
            sex: p.sex,
            birthDate: p.birthDate,
            birthPlaceCode: p.birthPlace.code,
            birthPlaceName: p.birthPlace.name,
            fiscalCode: p.fiscalCode,
            status: p.status,
          })),
        )
        .returning({ id: patient.id }),
    );
    const ids = [...s.patients.titolare, ...added.map((r) => r.id)];
    const all = await t.db.select().from(patient);
    const names = new Map(all.map((p) => [p.id, `${p.lastName} ${p.firstName}`]));
    const births = new Map(all.map((p) => [p.id, p.birthDate.split('-').reverse().join('/')]));
    const bar = page.getByRole('navigation', { name: 'Cartelle aperte' });
    /** La scheda della cartella, dal suo indirizzo, con il nome del paziente. */
    const tab = (id: string) =>
      bar.locator(`a[href^="/pazienti/${id}"]`).filter({ hasText: names.get(id)! });
    /** La scheda attiva si vede tutta nella barra, anche quando la barra scorre. */
    const activeVisible = () =>
      page.evaluate(() => {
        const nav = document.querySelector('nav.schede-aperte');
        const li = nav?.querySelector('a[aria-current="page"]')?.closest('li');
        if (!nav || !li) return false;
        const n = nav.getBoundingClientRect();
        const r = li.getBoundingClientRect();
        return r.left >= n.left - 1 && r.right <= n.right + 1;
      });

    await page.goto(`${base}/pazienti`);
    await page.getByRole('heading', { level: 1, name: 'Pazienti' }).waitFor();
    // Le schede rimaste dalle prove di prima: «Chiudi tutte» c'è solo da due in su.
    const closeAll = page.getByRole('button', { name: 'Chiudi tutte' });
    if (await closeAll.count()) await closeAll.click();
    const closeOne = bar.getByRole('button', { name: /^Chiudi la cartella di / });
    if (await closeOne.count()) await closeOne.click();
    await expect.poll(() => bar.getByRole('link').count(), { timeout: 5000 }).toBe(0);
    // Le cartelle si aprono una dopo l'altra dentro l'interfaccia, come nell'uso vero: la pagina
    // non si ricarica (D234). Ricaricare la pagina con le cartelle aperte lo prova «dopo
    // l'inattività», più avanti.
    for (const id of ids.slice(0, 20)) {
      await openInApp(page, `/pazienti/${id}`);
      // La cartella entra nella barra con un effetto di React, dopo la pagina: si aspetta che la
      // barra la mostri, come scheda attiva, prima di aprire la successiva.
      await tab(id).and(bar.locator('a[aria-current="page"]')).waitFor();
      await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
    }
    // La barra si aggiorna dopo la pagina: con i motori più lenti (WebKit) si aspetta un attimo.
    await expect.poll(() => bar.getByRole('link').count(), { timeout: 5000 }).toBe(20);
    await expect.poll(activeVisible, { timeout: 5000 }).toBe(true);
    // Due omonimi aperti insieme: ognuno con la sua data di nascita.
    for (const id of [ids[0]!, added[0]!.id])
      await tab(id)
        .getByText(`${names.get(id)} (${births.get(id)})`)
        .waitFor();
    await check(page, 'venti cartelle aperte', true);

    // La ventunesima: si chiude quella usata meno di recente, con l'avviso.
    await openInApp(page, `/pazienti/${ids[20]}`);
    await tab(ids[20]!).and(bar.locator('a[aria-current="page"]')).waitFor();
    await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
    await page.getByText(`chiusa quella di ${names.get(ids[0]!)}, usata meno di recente`).waitFor();
    await expect.poll(() => bar.getByRole('link').count(), { timeout: 5000 }).toBe(20);
    await expect(tab(ids[0]!).count()).resolves.toBe(0);
    await expect.poll(activeVisible, { timeout: 5000 }).toBe(true);
    for (const v of TABLETS) {
      await page.setViewportSize(v);
      // Il riposizionamento segue l'evento di ridimensionamento: si aspetta un attimo.
      await expect
        .poll(() => activeVisible(), { timeout: 2000, message: `tablet ${v.width}×${v.height}` })
        .toBe(true);
    }
    await page.setViewportSize({ width: 1280, height: 900 });

    // Pagine nuove nelle schede: si torna alla pagina lasciata, con quello che si stava scrivendo.
    const [a, b] = [ids[20]!, ids[19]!];
    await page.goto(`${base}/pazienti/${a}/voci?tipo=diario`);
    await page.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();
    await page.getByLabel('Testo', { exact: true }).fill('Nota lasciata a metà.');
    await tab(b).click();
    await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
    // Ciascuno il suo: mentre la nota del primo è in sospeso, la cartella dell'altro non la mostra.
    await page.goto(`${base}/pazienti/${b}/voci?tipo=diario`);
    await page.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();
    await expect(page.getByLabel('Testo', { exact: true }).inputValue()).resolves.toBe('');
    await page.goto(`${base}/pazienti/${b}`);
    await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
    await page
      .getByRole('navigation', { name: 'Sezioni della cartella' })
      .getByRole('link', { name: 'Parametri' })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Parametri' }).waitFor();
    // Il peso si scrive a pagina ferma, e si controlla che sia nel campo. Scritto mentre il modulo
    // finiva di caricarsi, con WebKit, la pagina non l'ha ricordato: nella traccia, la scrittura
    // 2 ms dopo l'ultima risposta del modulo e il cambio di scheda 40 ms dopo (giro 980 su main).
    await settle(page);
    const weight = page.getByRole('textbox', { name: /^Peso/ });
    await weight.fill('70');
    await expect(weight.inputValue()).resolves.toBe('70');
    await tab(a).click();
    await page.waitForURL(`**/pazienti/${a}/voci?tipo=diario`);
    await expect(page.getByLabel('Testo', { exact: true }).inputValue()).resolves.toBe(
      'Nota lasciata a metà.',
    );
    await expect.poll(activeVisible, { timeout: 5000 }).toBe(true);
    // Registrata, la bozza non resta: tornando, il modulo è vuoto.
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Voce registrata.').waitFor();
    await expect(page.getByLabel('Testo', { exact: true }).inputValue()).resolves.toBe('');
    await tab(b).click();
    await page.waitForURL(`**/pazienti/${b}/parametri`);
    await expect(page.getByRole('textbox', { name: /^Peso/ }).inputValue()).resolves.toBe('70');
    await tab(a).click();
    await page.waitForURL(`**/pazienti/${a}/voci?tipo=diario`);
    await expect(page.getByLabel('Testo', { exact: true }).inputValue()).resolves.toBe('');
  });

  it('anagrafe regionale (D197): «Aggiorna» porta l’esenzione con la sua fonte; la variazione è in Oggi', async () => {
    const [rich] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    // 013, diabete mellito (allegato 8 del DPCM LEA), su un assistito inventato del simulatore.
    const registryId = registrySim.register({
      fiscalCode: rich!.fiscalCode,
      lastName: rich!.lastName,
      firstName: rich!.firstName,
      birthDate: rich!.birthDate,
      exemptions: [{ code: '013', prescriptionCode: null, validFrom: '2026-01-01', validTo: null }],
      choices: [],
    });
    // Una sezione alla volta (D244): «#anagrafe» apre quella dell'anagrafe regionale.
    await page.goto(`${base}/pazienti/${s.richPatient}/amministrazione#anagrafe`);
    const section = page.getByRole('region', { name: registrySection });
    await section.getByText('Collegamento simulato', { exact: false }).waitFor();
    await section.getByRole('button', { name: `Aggiorna ${registryNames.from}` }).click();
    await section.getByText(`Aggiornato ${registryNames.from}: 1 variazione.`).waitFor();
    await section.getByText(`Allineato ${registryNames.with}`).waitFor();
    await section.getByRole('rowheader', { name: /Esenzione 013 dal 01\/01\/2026/ }).waitFor();
    await check(page, 'anagrafe regionale nei dati amministrativi', true);
    await adminSection(page, 'Esenzioni');
    const exemptions = page.getByRole('region', { name: 'Esenzioni' });
    const row = exemptions.getByRole('row', { name: /013/ });
    await row.getByText(registryNames.name).waitFor();
    // L'esenzione arrivata dall'anagrafe regionale non si modifica dal pannello.
    await expect(row.getByRole('button', { name: /Modifica/ }).count()).resolves.toBe(0);
    await page.goto(`${base}/`);
    const today = page.getByRole('region', { name: `Variazioni ${registryNames.from}` });
    await today.getByRole('link', { name: `${rich!.firstName} ${rich!.lastName}` }).waitFor();
    await check(page, 'variazioni dell’anagrafe regionale in Oggi');

    // Anagrafica (D198): una ASL diversa nell'anagrafe si vede nel pannello e si usa con un clic.
    registrySim.setDemographics(registryId, { asl: 'ASL DIMOSTRATIVA NUOVA' });
    for (let i = 0; i < 100; i++) {
      const [link] = await t.db
        .select()
        .from(registryLink)
        .where(eq(registryLink.patientId, s.richPatient));
      if (link?.demographics) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    await page.goto(`${base}/pazienti/${s.richPatient}/amministrazione#anagrafe`);
    await section
      .getByRole('heading', { name: `Anagrafica diversa ${registryNames.in}, da confermare` })
      .waitFor();
    await check(page, 'differenze con l’anagrafe regionale', true);
    await section
      .getByRole('button', { name: `Usa il dato ${registryNames.of}: ASL di assistenza` })
      .click();
    await section.getByText(`ASL di assistenza: ora c’è il dato ${registryNames.of}.`).waitFor();
    const [after] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    expect(after!.asl).toBe('ASL DIMOSTRATIVA NUOVA');
  });

  it('nuovi assistiti dall’anagrafe regionale (D199): in Oggi, registrati con un clic, con la cartella pronta', async () => {
    const [owner] = await t.db
      .select({ cf: doctorProfile.fiscalCode })
      .from(doctorProfile)
      .where(eq(doctorProfile.userId, s.users.titolare.id));
    // Un assistito inventato (D12) che sceglie il titolare nell'anagrafe: la notifica lo porta in Oggi.
    const [nuovo] = generatePatients({
      seed: `nuovo-anagrafe-e2e-${s.studioId}`,
      count: 1,
      minAge: 18,
    });
    const registryId = registrySim.register({
      fiscalCode: nuovo!.fiscalCode,
      lastName: nuovo!.lastName,
      firstName: nuovo!.firstName,
      birthDate: nuovo!.birthDate,
      exemptions: [{ code: '013', prescriptionCode: null, validFrom: '2026-01-01', validTo: null }],
      choices: [],
    });
    registrySim.setChoice(registryId, {
      doctorFiscalCode: owner!.cf!,
      chosenOn: studioDate(s.clock.now()),
      expiresOn: null,
      endedOn: null,
      endReason: null,
    });
    await page.goto(`${base}/`);
    const region = page.getByRole('region', { name: `Nuovi assistiti ${registryNames.in}` });
    const name = `${nuovo!.firstName} ${nuovo!.lastName}`;
    // La notifica arriva senza aspettare: se la pagina è stata più veloce, si ricarica.
    for (let i = 0; i < 20 && !(await region.isVisible()); i++) {
      await new Promise((r) => setTimeout(r, 100));
      await page.reload();
    }
    await region.getByRole('rowheader', { name }).waitFor();
    await check(page, 'nuovi assistiti in Oggi', true);
    await region.getByRole('button', { name: `Registra ${name}` }).click();
    await region.getByText(`${name}: registrato con i dati ${registryNames.of}.`).waitFor();
    await region.getByRole('link', { name: 'Apri la cartella' }).click();
    // Il nome sta nella fascia della cartella; il titolo è la voce aperta (D244).
    await page.getByRole('region', { name: `Paziente: ${name}` }).waitFor();
    await page.getByRole('heading', { level: 1, name: 'Riepilogo' }).waitFor();
    await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
    // Esenzione e scelta sono arrivate dall'anagrafe regionale.
    await page.locator('.testata-avvisi').getByText('Esenzione 013').waitFor();
  });

  it('paziente deceduto (D198, D199): l’anagrafe regionale segnala il decesso, il medico lo conferma, la ricetta non si fa', async () => {
    // Un paziente inventato dell'archivio del titolare che le altre prove nel browser non usano.
    const deadId = s.patients.titolare.at(-1)!;
    await t.db
      .update(patient)
      .set({ status: 'active', deceasedOn: null, deathCauseIcd: null })
      .where(eq(patient.id, deadId));
    const [dead] = await t.db.select().from(patient).where(eq(patient.id, deadId));
    const name = `${dead!.firstName} ${dead!.lastName}`;
    // Prima del decesso la segreteria aveva preparato una ricetta: è nella coda «da firmare».
    const rxId = await withActor(t.db, s.users.segreteria.id, async (tx) => {
      const [rx] = await tx
        .insert(prescription)
        .values({
          patientId: deadId,
          archiveId: s.archives.titolare,
          kind: 'pharma_ssn',
          status: 'to_sign',
          preparedBy: s.users.segreteria.id,
        })
        .returning({ id: prescription.id });
      await tx.insert(prescriptionLine).values({
        prescriptionId: rx!.id,
        position: 1,
        drugName: 'Farmaco di prova 10 mg',
        activeIngredient: 'principio di prova',
        quantity: 1,
      });
      return rx!.id;
    });
    // L'anagrafe simulata, con dati inventati, segnala il decesso.
    const died = studioDayFrom(s.clock.now(), -3);
    const diedIt = died.split('-').reverse().join('/');
    registrySim.register({
      fiscalCode: dead!.fiscalCode,
      lastName: dead!.lastName,
      firstName: dead!.firstName,
      birthDate: dead!.birthDate,
      exemptions: [],
      choices: [],
      demographics: { ...EMPTY_DEMOGRAPHICS, deceasedOn: died },
    });
    await page.goto(`${base}/pazienti/${deadId}/amministrazione#anagrafe`);
    const section = page.getByRole('region', { name: registrySection });
    await section.getByRole('button', { name: `Aggiorna ${registryNames.from}` }).click();
    await section.getByText(updatedFrom).waitFor();

    // In Oggi il decesso è in evidenza, da confermare, con il collegamento al pannello.
    await page.goto(`${base}/`);
    const today = page.getByRole('region', { name: `Variazioni ${registryNames.from}` });
    await today
      .getByText(`il ${diedIt}: da confermare nei dati amministrativi.`, { exact: false })
      .waitFor();
    await check(page, 'decesso segnalato dall’anagrafe regionale in Oggi');
    await today.getByRole('link', { name }).first().click();
    await section.getByRole('button', { name: 'Conferma il decesso' }).click();
    // Il decesso non si cambia dopo: prima la domanda (audit D259).
    await section.getByRole('button', { name: 'Sì, conferma il decesso' }).click();
    await section.getByText('Decesso confermato.').waitFor();
    const [after] = await t.db.select().from(patient).where(eq(patient.id, deadId));
    expect(after).toMatchObject({ status: 'deceased', deceasedOn: died });

    // La ricetta nuova non si fa: la pagina lo dice subito, con il rimedio; la testata ha la data.
    for (const kind of ['ricetta', 'specialistica']) {
      await page.goto(`${base}/pazienti/${deadId}/${kind}`);
      await page
        .getByRole('alert')
        .getByText(`Il paziente risulta deceduto il ${diedIt}: la ricetta non si fa.`)
        .waitFor();
      await page.locator('.testata-paziente').getByText(`deceduto il ${diedIt}`).waitFor();
      // Il rimedio nell'avviso; «Dati amministrativi» c'è anche nel menu della cartella (D244).
      await expect(
        page.getByRole('alert').getByRole('link', { name: 'dati amministrativi' }).count(),
      ).resolves.toBe(1);
    }
    await check(page, 'ricetta per un paziente deceduto', true);

    // La ricetta preparata prima del decesso si ferma con R19: «Firma e invia» è spento e la pagina
    // dice perché e dove si corregge (audit D259); la ricetta non parte.
    await page.goto(`${base}/ricette`);
    await page.getByRole('heading', { name: 'Da firmare' }).waitFor();
    const group = page
      .locator('.coda-ricette > li')
      .filter({ has: page.getByRole('link', { name }) });
    await group
      .getByText(`Il paziente risulta deceduto il ${diedIt}: la ricetta non si fa`)
      .first()
      .waitFor();
    // R19 blocca: a differenza degli avvisi, nessun campo per un motivo con cui procedere.
    const reason = group.getByLabel('Motivo per procedere nonostante l’avviso R19');
    await expect(reason.count()).resolves.toBe(0);
    await check(page, 'ricetta di un deceduto nella coda da firmare', true);
    await group
      .getByRole('alert')
      .getByText(/^La ricetta non può partire: R19 blocca\./)
      .waitFor();
    await group
      .getByText('Se lo stato è sbagliato, correggilo nei «Dati amministrativi»', {
        exact: false,
      })
      .first()
      .waitFor();
    await expect(group.getByRole('button', { name: 'Firma e invia' }).isDisabled()).resolves.toBe(
      true,
    );
    await expect(reason.count()).resolves.toBe(0);
    const [still] = await t.db.select().from(prescription).where(eq(prescription.id, rxId));
    expect(still!.status).toBe('to_sign');
    expect(still!.sentAt).toBeNull();
  });

  it('dopo l’inattività la sessione si blocca e si sblocca con il codice; le cartelle aperte restano', async () => {
    const bar = page.getByRole('navigation', { name: 'Cartelle aperte' });
    const before = await bar.getByRole('link').count();
    expect(before).toBeGreaterThan(1);
    s.clock.advance(6 * 60_000);
    await page.goto(`${base}/pazienti`);
    await page.getByRole('heading', { name: 'Sessione bloccata' }).waitFor();
    await check(page, 'sessione bloccata');
    const secret = s.secrets.get(s.users.titolare.id)!;
    s.clock.advance(30_000);
    await page.getByLabel('Codice a 6 cifre').fill(totp(secret, s.clock.now().getTime()));
    await page.getByRole('button', { name: 'Sblocca' }).click();
    await page.getByRole('heading', { level: 1, name: 'Pazienti' }).waitFor();
    await expect(bar.getByRole('link').count()).resolves.toBe(before);
  });

  // In fondo: cambia la password del sostituto, che le prove prima non usano più.
  it('ripristino con SPID o CIE senza sessione: nome utente, pagina simulata, password nuova (D189)', async () => {
    const [profile] = await t.db
      .select({ cf: doctorProfile.fiscalCode })
      .from(doctorProfile)
      .where(eq(doctorProfile.userId, s.users.sostituto.id));
    const anonymous = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'it-IT',
    });
    await anonymous.clock.setFixedTime(s.clock.now());
    try {
      const p = settling(await anonymous.newPage());
      await p.goto(base);
      await p.getByRole('link', { name: /Ripristina con SPID o CIE/ }).click();
      await p.getByRole('heading', { level: 1, name: 'Ripristino con SPID o CIE' }).waitFor();
      await check(p, 'avvio del ripristino', true);
      await p.getByLabel('Nome utente').fill(s.users.sostituto.username);
      await p.getByLabel('Postazione').fill('casa del sostituto');
      await p.getByRole('button', { name: 'Entra con SPID o CIE' }).click();
      // La pagina simulata, servita dal programma solo in prova.
      await p.getByRole('heading', { name: 'Accesso con SPID o CIE simulato' }).waitFor();
      await p.getByLabel('Codice fiscale di chi entra').fill(profile!.cf!);
      await p.getByRole('button', { name: 'Entra con SPID (simulato)' }).click();
      await p.getByText(/Riconosciuto con SPID/).waitFor();
      await check(p, 'password nuova del ripristino', true);
      await p.getByLabel('Nuova password', { exact: true }).fill('il sostituto ritrova la sua');
      await p.getByLabel('Ripeti la nuova password').fill('il sostituto ritrova la sua');
      await p.getByRole('button', { name: 'Salva la password nuova' }).click();
      await p.getByText('Credenziali ripristinate: entra con la password nuova.').waitFor();
      await p.getByRole('link', { name: 'Vai all’accesso' }).click();
      await p.getByLabel('Nome utente').fill(s.users.sostituto.username);
      await p.getByLabel('Password').fill('il sostituto ritrova la sua');
      await p.getByLabel('Postazione').fill('casa del sostituto');
      await p.getByRole('button', { name: 'Continua' }).click();
      await p.getByLabel('Codice a 6 cifre').waitFor();
    } finally {
      await anonymous.close();
    }
  });

  it('cambio di medico dentro lo studio (D200): l’anagrafe regionale dice il collega, il titolare di prima sposta il paziente con un clic', async () => {
    // Un paziente inventato dell'archivio del titolare che le altre prove nel browser non usano.
    const movingId = s.patients.titolare.at(-2)!;
    await t.db.update(patient).set({ status: 'active' }).where(eq(patient.id, movingId));
    const [moving] = await t.db.select().from(patient).where(eq(patient.id, movingId));
    const name = `${moving!.firstName} ${moving!.lastName}`;
    const cf = async (userId: string) =>
      (
        await t.db
          .select({ cf: doctorProfile.fiscalCode })
          .from(doctorProfile)
          .where(eq(doctorProfile.userId, userId))
      )[0]!.cf!;
    // Nell'anagrafe simulata, con dati inventati: da ieri ha scelto il collega dello studio.
    const yesterday = studioDayFrom(s.clock.now(), -1);
    registrySim.register({
      fiscalCode: moving!.fiscalCode,
      lastName: moving!.lastName,
      firstName: moving!.firstName,
      birthDate: moving!.birthDate,
      exemptions: [],
      choices: [
        {
          doctorFiscalCode: await cf(s.users.titolare.id),
          chosenOn: '2020-01-01',
          expiresOn: null,
          endedOn: yesterday,
          endReason: 'Scelta di un altro medico',
        },
        {
          doctorFiscalCode: await cf(s.users.collega.id),
          chosenOn: yesterday,
          expiresOn: null,
          endedOn: null,
          endReason: null,
        },
      ],
    });
    await page.goto(`${base}/pazienti/${movingId}/amministrazione#anagrafe`);
    const section = page.getByRole('region', { name: registrySection });
    await section.getByRole('button', { name: `Aggiorna ${registryNames.from}` }).click();
    await section.getByText(updatedFrom).waitFor();

    // In Oggi lo decide il titolare di prima: chi, il medico scelto e da quando, con un clic.
    await page.goto(`${base}/`);
    const changes = page.getByRole('region', { name: 'Cambi di medico nello studio' });
    await changes
      .getByRole('row', { name: new RegExp(name) })
      .getByText(`Dott. Paolo Serra, dal ${yesterday.split('-').reverse().join('/')}`)
      .waitFor();
    await check(page, 'cambio di medico da decidere in Oggi', true);
    await changes
      .getByRole('button', { name: `Sposta ${name} nell’archivio di Dott. Paolo Serra` })
      .click();
    // Lo spostamento non si annulla: prima la domanda (audit D259).
    await changes.getByRole('button', { name: 'Sì, sposta' }).click();
    await changes.getByText(`${name}: spostato nell’archivio di Dott. Paolo Serra.`).waitFor();
    await check(page, 'paziente spostato nell’archivio del collega');
    const [after] = await t.db.select().from(patient).where(eq(patient.id, movingId));
    expect(after).toMatchObject({ archiveId: s.archives.collega, status: 'active' });
  });

  it('riepiloghi per periodo (D201): dall’Archivio, accessibili anche su tablet, con il CSV', async () => {
    await page.goto(`${base}/archivio?sezione=riepiloghi`);
    await page.getByRole('link', { name: 'Apri i riepiloghi' }).click();
    await page.getByRole('heading', { level: 1, name: 'Riepiloghi' }).waitFor();
    await page
      .getByRole('status')
      .getByText(/^Riepilogo dal /)
      .waitFor();
    await page.getByRole('table', { name: 'Ricette fatte nell’archivio, per tipo' }).waitFor();
    await check(page, 'riepiloghi per periodo', true);
    // Il CSV dello stesso periodo, con la sessione di chi guarda.
    const href = await page.getByRole('link', { name: 'Scarica in CSV' }).getAttribute('href');
    expect(href).toMatch(
      /^\/api\/archivi\/[0-9a-f-]+\/riepiloghi\/esportazione\?dal=\d{4}-\d{2}-01&al=/,
    );
    const csv = await page.request.get(`${base}${href}`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()['content-type']).toMatch(/^text\/csv/);
    expect((await csv.text()).split('\r\n')[0]).toBe(
      '\uFEFFSezione;Data;Tipo;Cognome;Nome;Codice fiscale;Dettaglio;Medico',
    );
  });

  it('farmaci carenti (D202): avviso in Oggi, in cartella, nella scheda e nella ricerca con gli equivalenti', async () => {
    // AMLODIPINA TEVA ITALIA è nell'elenco dei carenti del sito d'esempio (riga vera del 17/11/2026).
    const [row] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(therapy)
        .values({
          patientId: s.richPatient,
          drugAic: '038548032',
          drugName: 'AMLODIPINA TEVA ITALIA 5 MG COMPRESSE',
          activeIngredient: 'AMLODIPINA BESILATO',
          kind: 'chronic',
          startOn: '2026-01-01',
          createdBy: s.users.titolare.id,
        })
        .returning({ id: therapy.id }),
    );
    await gotoNewPage(page, `${base}/`);
    await page.getByRole('heading', { name: 'Farmaci in terapia carenti' }).waitFor();
    const patients = page.getByRole('list', {
      name: 'Pazienti con AMLODIPINA TEVA ITALIA 5 MG COMPRESSE in terapia',
    });
    await patients.getByRole('link').first().waitFor();
    await check(page, 'Oggi con un farmaco carente in terapia', true);
    await patients.getByRole('link').first().click();
    await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
    await page
      .locator('.terapia-riga')
      .filter({ hasText: 'AMLODIPINA TEVA ITALIA' })
      .getByText(/^Farmaco carente: nell’elenco AIFA dei farmaci carenti dal 02\/11\/2026/)
      .waitFor();
    await check(page, 'cartella con un farmaco carente', true);
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/terapie/${row!.id}`);
    await page.getByText(/Indicazioni AIFA: Per trattamento alternativo/).waitFor();
    await check(page, 'scheda della terapia con la carenza', true);
    // Nella ricerca: la carenza con i dettagli; gli equivalenti con la differenza e la carenza.
    await gotoNewPage(page, `${base}/banche-dati`);
    await page
      .getByLabel('Nome commerciale, principio attivo, codice AIC o ATC')
      .fill('amlodipina');
    const teva = page.locator('.risultato').filter({ hasText: 'AMLODIPINA TEVA ITALIA' });
    await teva.getByText(/^Farmaco carente:/).waitFor();
    const doc = page.locator('.risultato').filter({ hasText: 'AMLODIPINA DOC GENERICI' });
    await doc.getByRole('button', { name: 'Mostra gli equivalenti' }).click();
    const table = doc.getByRole('table', { name: 'Medicinali dello stesso gruppo di equivalenza' });
    await table.getByRole('row', { name: /NORVASC .* 5,53\s€ 1,79\s€/ }).waitFor();
    await table.getByRole('row', { name: /TEVA ITALIA .*Farmaco carente:/ }).waitFor();
    await check(page, 'ricerca dei farmaci con la carenza e gli equivalenti', true);
    // Concluse le prove, la terapia non resta in corso per le altre pagine.
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(therapy)
        .set({ status: 'ended', endOn: studioDate(s.clock.now()) })
        .where(eq(therapy.id, row!.id)),
    );
  });

  it('variazioni AIFA (D205): la confezione sospesa in Oggi, in cartella, nella scheda e nella ricerca', async () => {
    // RANITIDINA DOC GENERICI è «Sospesa» nell'anagrafica del sito d'esempio (riga vera del 20/11/2026).
    const [row] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(therapy)
        .values({
          patientId: s.richPatient,
          drugAic: '034471021',
          drugName: 'RANITIDINA DOC GENERICI 300 MG COMPRESSE',
          activeIngredient: 'RANITIDINA CLORIDRATO',
          atc: 'A02BA02',
          kind: 'chronic',
          startOn: '2026-01-01',
          createdBy: s.users.titolare.id,
        })
        .returning({ id: therapy.id }),
    );
    await gotoNewPage(page, `${base}/`);
    await page.getByRole('heading', { name: 'Variazioni AIFA sui farmaci in terapia' }).waitFor();
    const patients = page.getByRole('list', {
      name: 'Pazienti con RANITIDINA DOC GENERICI 300 MG COMPRESSE in terapia: confezione sospesa',
    });
    await patients.getByRole('link').first().waitFor();
    await check(page, 'Oggi con una variazione AIFA', true);
    await patients.getByRole('link').first().click();
    await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
    await page
      .locator('.terapia-riga')
      .filter({ hasText: 'RANITIDINA DOC GENERICI' })
      .getByText(
        /^Variazione AIFA: confezione sospesa secondo l’anagrafica AIFA delle confezioni \(versione del \d{2}\/\d{2}\/\d{4}\)\.$/,
      )
      .waitFor();
    await check(page, 'cartella con una variazione AIFA', true);
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/terapie/${row!.id}`);
    await page
      .getByText(/Si chiude quando la terapia passa a un’altra confezione o è conclusa\.$/)
      .waitFor();
    await check(page, 'scheda della terapia con una variazione AIFA', true);
    await gotoNewPage(page, `${base}/banche-dati`);
    await page
      .getByLabel('Nome commerciale, principio attivo, codice AIC o ATC')
      .fill('ranitidina');
    await page
      .locator('.risultato')
      .filter({ hasText: 'RANITIDINA DOC GENERICI' })
      .getByText('Confezione sospesa secondo l’anagrafica AIFA delle confezioni.')
      .waitFor();
    await check(page, 'ricerca dei farmaci con una confezione sospesa', true);
    // Registri e piani AIFA (D206): ENTRESTO ha due piani terapeutici nell'elenco d'esempio (righe vere).
    await page.getByLabel('Nome commerciale, principio attivo, codice AIC o ATC').fill('entresto');
    const entresto = page.locator('.risultato').filter({ hasText: 'ENTRESTO' });
    const sheet = entresto.getByRole('link', { name: 'scheda di ENTRESTO sul sito di AIFA' });
    await sheet.waitFor();
    expect(await sheet.getAttribute('href')).toBe(
      'https://www.aifa.gov.it/documents/20142/2152764/Scheda_ENTRESTO_HF_07.12.2023.zip',
    );
    expect(await sheet.getAttribute('rel')).toBe('noreferrer');
    await entresto
      .getByText(/^ENTRESTO PEDIATRICO: Piano Terapeutico, attivo dal 04\/09\/2025\./)
      .waitFor();
    await check(page, 'ricerca dei farmaci con i registri AIFA', true);
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(therapy)
        .set({ status: 'ended', endOn: studioDate(s.clock.now()) })
        .where(eq(therapy.id, row!.id)),
    );
  });

  it('Fascicolo regionale (D220): dalla cartella in una scheda nuova, con la pagina simulata', async () => {
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}`);
    await page
      .getByRole('navigation', { name: 'Sezioni della cartella' })
      .getByRole('link', { name: 'Fascicolo regionale', exact: true })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Fascicolo regionale' }).waitFor();
    await page.getByText(/^Collegamento simulato: si apre una pagina di prova/).waitFor();
    await page
      .getByLabel('Documenti da mostrare')
      .selectOption({ label: 'Referto di laboratorio' });
    await check(page, 'apertura del Fascicolo regionale', true);
    // La scheda nuova si apre al clic e riceve l'indirizzo con il token, che vale una volta.
    const [tab] = await Promise.all([
      doctor.waitForEvent('page'),
      page.getByRole('button', { name: 'Apri il Fascicolo' }).click(),
    ]);
    await tab
      .getByText(
        /^Fascicolo Sanitario Elettronico regionale \(simulatore\)\. Qui si aprirebbe il Fascicolo dell’assistito [A-Z0-9]{16}, con i documenti di tipo REFERTO DI LABORATORIO\.$/,
      )
      .waitFor();
    expect(new URL(tab.url()).pathname).toBe('/api/simulatori/chiamate-di-contesto');
    // La pagina regionale non vede la cartella che l'ha aperta.
    expect(await tab.evaluate(() => window.opener)).toBeNull();
    await page.getByText('Fascicolo aperto in una scheda nuova.').waitFor();
    // Il token è già usato: riaprire lo stesso indirizzo non vale.
    const again = await page.request.get(tab.url());
    expect(again.status()).toBe(403);
    expect(await again.text()).toContain('Token di autenticazione non valido (WEB_001)');
    await tab.close();
  });

  it('prestazioni aggiuntive (D212): dalla cartella, distinta del mese con il CSV, invio simulato all’ASL', async () => {
    // La distinta si manda per il mese finito: la prestazione è del 10 del mese scorso.
    const [y, m] = studioDate(s.clock.now()).split('-').map(Number) as [number, number];
    const month = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    const performed = `${month}-10`;
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}`);
    await page.getByRole('link', { name: 'Prestazioni aggiuntive', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: 'Prestazioni aggiuntive' }).waitFor();
    await page.getByLabel('Data dell’esecuzione').fill(performed);
    // B2 dell'allegato 6 (trascrizione d'esempio): con autorizzazione, 6,16 € per iniezione.
    await page.getByLabel('Prestazione', { exact: true }).selectOption('B2');
    const auth = page.getByLabel(/^Estremi dell’autorizzazione/);
    await expect.poll(() => auth.evaluate((el) => (el as HTMLInputElement).required)).toBe(true);
    await auth.fill('Distretto di prova, autorizzazione n. 1');
    await page.getByLabel('Quantità').fill('3');
    await page.getByLabel('A domicilio').check();
    await page.getByText(/^Fonte: Accordo collettivo nazionale/).waitFor();
    await check(page, 'nuova prestazione aggiuntiva', true);
    await page.getByRole('button', { name: 'Registra la prestazione' }).click();
    await page.getByText('Prestazione registrata.').waitFor();
    const registered = page
      .getByRole('region', { name: 'Prestazioni registrate' })
      .getByRole('listitem')
      .filter({ hasText: 'Ciclo curativo di iniezioni endovenose' });
    await registered.getByText('Da inviare', { exact: true }).waitFor();
    await check(page, 'prestazioni aggiuntive in cartella', true);

    // Dall'archivio, la distinta del mese finito.
    await gotoNewPage(page, `${base}/archivio?sezione=prestazioni`);
    await page.getByRole('link', { name: 'Apri la distinta' }).click();
    await page.getByRole('heading', { level: 1, name: 'Prestazioni aggiuntive' }).waitFor();
    await page
      .getByRole('status')
      .getByText(
        /^Distinta di .+: 1 prestazione, 18,48\s€; da inviare entro il 15\/\d{2}\/\d{4}\. 1 prestazione ancora da inviare\.$/,
      )
      .waitFor();
    const distinta = page.getByRole('table', { name: /, una riga per prestazione$/ });
    await distinta
      .getByRole('row', { name: new RegExp(`${lastName} ${firstName}.*Autorizzazione:`) })
      .waitFor();
    await page
      .getByRole('table', { name: 'Quantità e importo per voce del catalogo' })
      .getByRole('row', { name: /^Totale 3 18,48\s€$/ })
      .waitFor();
    await check(page, 'distinta del mese delle prestazioni aggiuntive', true);
    // Il CSV con i campi dell'allegato 6, con la sessione di chi guarda.
    const href = await page
      .getByRole('link', { name: 'Scarica la distinta in CSV' })
      .getAttribute('href');
    expect(href).toBe(
      `/api/archivi/${s.archives.titolare}/ppip/esportazione?mese=${month}&formato=acn-allegato-6`,
    );
    const csv = await page.request.get(`${base}${href}`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()['content-type']).toMatch(/^text\/csv/);
    const lines = (await csv.text()).split('\r\n');
    expect(lines[0]).toBe(
      '﻿Data di effettuazione;Cognome;Nome;Indirizzo;Codice fiscale;Codice prestazione;Prestazione;Quantità;Luogo;Autorizzazione;Compenso unitario (euro);Importo (euro)',
    );
    expect(lines[1]).toMatch(
      new RegExp(
        `^10/${month.slice(5)}/${month.slice(0, 4)};${lastName};${firstName};.*;B2;Ciclo curativo di iniezioni endovenose \\(per ogni iniezione\\);3;A domicilio;Distretto di prova, autorizzazione n\\. 1;6,16;18,48$`,
      ),
    );

    // L'invio, simulato, dopo il controllo della distinta.
    const send = page.getByRole('button', { name: 'Invia all’ASL 1 prestazione' });
    expect(await send.isDisabled()).toBe(true);
    await page
      .getByText(/^Invio simulato: il collegamento vero si scrive quando Regione e ASL/)
      .waitFor();
    await page.getByLabel(/^Ho controllato la distinta/).check();
    await send.click();
    await page
      .getByText(/^Distinta inviata: 1 prestazione, protocollo SIM-PPIP-\d{4}-\d{2}-0001\.$/)
      .waitFor();
    await page
      .getByRole('status')
      .getByText(/0 prestazioni ancora da inviare\.$/)
      .waitFor();
    expect(await page.getByRole('button', { name: /^Invia all’ASL/ }).count()).toBe(0);
    await check(page, 'distinta inviata all’ASL', true);

    // In cartella la prestazione è inviata, con il protocollo, e non si annulla più.
    await distinta.getByRole('link', { name: `${lastName} ${firstName}` }).click();
    await page.getByRole('heading', { level: 1, name: 'Prestazioni aggiuntive' }).waitFor();
    await registered.getByText(/^Inviata all’ASL \(SIM-PPIP-\d{4}-\d{2}-0001\)$/).waitFor();
    expect(await registered.getByRole('button', { name: /^Annulla/ }).count()).toBe(0);
  });
  it('certificato di infortunio (D318): modulo con le tabelle dell’INAIL, file per l’invio, protocollo, copie e Oggi', async () => {
    const today = studioDate(s.clock.now());
    const day = today.split('-').reverse().join('/');
    const plus = (n: number) =>
      new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    // Il paziente è nato in un comune immaginario (codice con la X, regola 1): nelle banche dati
    // d'esempio quei comuni ci sono, come nella dimostrazione. Lo si fa abitare a Roma, comune delle
    // tabelle d'esempio dell'INAIL.
    await addImaginaryInailTowns(t.db, 'prova');
    await t.db
      .update(patient)
      .set({
        residenceStreet: 'Via di Prova',
        residenceNumber: '1',
        residencePostalCode: '00120',
        residenceTown: 'Roma',
        residenceProvince: 'RM',
      })
      .where(eq(patient.id, s.richPatient));

    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}`);
    await openModule(page, 'Infortunio sul lavoro');
    await page
      .getByRole('heading', { level: 1, name: 'Certificati di infortunio sul lavoro' })
      .waitFor();
    await page.getByRole('button', { name: 'Nuovo certificato di infortunio' }).click();
    const form = page.getByRole('form', { name: /^Certificato \d+ · primo$/ });
    await form.waitFor();
    const identifier = /^Certificato (\d+)/.exec(
      (await form.getByRole('heading', { level: 2 }).innerText()).trim(),
    )![1]!;

    // Il comune della visita: lo studio di prova non ne ha uno, si cerca nelle tabelle dell'INAIL.
    await form.getByLabel('Comune della visita: nome del comune').fill('torin');
    await form.getByRole('button', { name: 'Usa TORINO' }).click();
    await form.getByText('TORINO (TO)').first().waitFor();

    const event = form.getByRole('group', { name: 'Evento, come dichiarato dal lavoratore' });
    await event.getByLabel('Data dell’evento').fill(today);
    await event.getByLabel('Ora dell’evento').fill('10:30');
    await event.getByLabel('Luogo dell’evento', { exact: true }).fill('Magazzino');
    await event.getByLabel('Comune dell’evento: nome del comune').fill('roma');
    await event.getByRole('button', { name: 'Usa ROMA' }).click();
    await event
      .getByLabel('Cause e circostanze')
      .fill('Caduta da una scala durante lo scarico della merce');

    const health = form.getByRole('group', { name: 'Dati sanitari' });
    await health.getByLabel('Esame obiettivo').fill('Tumefazione e dolore alla mobilizzazione');
    await health.getByLabel('Diagnosi').fill('Distorsione della caviglia destra');
    await health.getByLabel('Periodo').check();
    await health.getByLabel('Fine della prognosi').fill(plus(4));
    await health.getByText('5 giorni di prognosi').waitFor();

    // Il lavoratore dalla cartella: nato nel suo comune immaginario, residente a Roma con il CAP
    // dell'anagrafica.
    const worker = form.getByRole('group', { name: 'Lavoratore', exact: true });
    await worker.getByText(/^COMUNE IMMAGINARIO \d+$/).waitFor();
    await worker.getByLabel('Cittadinanza: nome o codice').fill('ital');
    await worker.getByRole('button', { name: 'Usa ITALIANA' }).click();
    const residence = worker.getByRole('group', { name: 'Residenza', exact: true });
    await residence.getByText('ROMA (RM)').waitFor();
    // CAP e ASL del comune arrivano con una richiesta loro: poi i campi sono scelte fra quelli.
    await expect
      .poll(() => residence.getByLabel('ASL').evaluate((el) => el.tagName))
      .toBe('SELECT');
    expect(await residence.getByLabel('CAP').inputValue()).toBe('00120');
    // Roma ha tre ASL: la sceglie il medico, fra quelle della tabella.
    await residence.getByLabel('ASL').selectOption('RM202');
    await check(page, 'certificato di infortunio, modulo', true);

    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    await form
      .getByText('Salvato. Nessun problema nei controlli: si può mettere nel file per l’INAIL.')
      .waitFor();
    await form.getByRole('button', { name: 'Salva e chiudi' }).click();
    await form.waitFor({ state: 'detached' });

    const card = page.getByRole('listitem').filter({
      has: page.getByRole('heading', { name: new RegExp(`identificativo ${identifier}$`) }),
    });
    await card.getByText('Bozza', { exact: true }).waitFor();
    await card
      .getByText(`In tempo: entro le 24 del ${plus(1).split('-').reverse().join('/')}`)
      .waitFor();
    await card.getByText('5 giorni di prognosi', { exact: false }).waitFor();
    await check(page, 'certificati di infortunio in cartella', true);

    // Il file per l'«Invio tramite file» sul sito dell'INAIL.
    await card.getByRole('button', { name: 'Prepara il file per l’INAIL' }).click();
    const download = card.getByRole('link', {
      name: `scarica certificati-infortunio-${today}-1.xml`,
    });
    await download.waitFor();
    const xml = await page.request.get(`${base}${await download.getAttribute('href')}`);
    expect(xml.status()).toBe(200);
    expect(await xml.text()).toContain(
      `<IdentificativoCertificatoUtente>${identifier}</IdentificativoCertificatoUtente>`,
    );
    await card.getByText('Nel file per l’INAIL', { exact: true }).waitFor();

    // In Oggi, finché il protocollo non c'è.
    await gotoNewPage(page, base);
    await page
      .getByRole('link', { name: /^Certificati di infortunio da inviare all’INAIL \d+$/ })
      .waitFor();
    await page
      .getByRole('listitem')
      .filter({ hasText: `certificato ${identifier}, stato «Nel file per l’INAIL».` })
      .getByRole('link', { name: `${firstName} ${lastName}` })
      .waitFor();

    // La pagina dei file: il certificato nel file, il file fatto, il numero dei certificati.
    await gotoNewPage(page, `${base}/archivio/infortuni`);
    await page
      .getByRole('heading', { level: 1, name: 'Certificati di infortunio da inviare' })
      .waitFor();
    await page
      .getByRole('table', { name: 'Certificati di infortunio non ancora arrivati all’INAIL' })
      .getByRole('row')
      .filter({ hasText: `certificato ${identifier}` })
      .getByText('Nel file per l’INAIL')
      .waitFor();
    await page.getByRole('link', { name: `certificati-infortunio-${today}-1.xml` }).waitFor();
    await page.getByText(/^Il prossimo certificato avrà il numero \d+\.$/).waitFor();
    await check(page, 'certificati di infortunio da inviare', true);

    // Il protocollo che il sito dell'INAIL ha dato: il certificato è inviato.
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/infortuni`);
    await card.getByLabel('Protocollo', { exact: true }).fill(`E.INAIL.24400.${day}.0000001`);
    await card.getByLabel('Inviato il').fill(today);
    await card.getByRole('button', { name: 'Segna il protocollo' }).click();
    await card.getByText('Protocollo registrato: il certificato è inviato.').waitFor();
    await card.getByText('Inviato', { exact: true }).waitFor();
    await card
      .getByText(`Protocollo dell’INAIL E.INAIL.24400.${day}.0000001 · inviato il ${day}`)
      .waitFor();
    // La copia per il lavoratore e il foglio per il datore di lavoro, in PDF.
    for (const name of ['Copia per il lavoratore (PDF)', 'Dati per il datore di lavoro (PDF)']) {
      const href = await card.getByRole('link', { name }).getAttribute('href');
      const pdf = await page.request.get(`${base}${href}`);
      expect(pdf.status(), name).toBe(200);
      expect(pdf.headers()['content-type'], name).toBe('application/pdf');
    }
    // Inviato: il continuativo dello stesso infortunio.
    await card.getByRole('button', { name: 'Continuativo' }).waitFor();
    await check(page, 'certificato di infortunio inviato', true);
  });

  it('certificato di infortunio dal programma (D319): sessione con l’INAIL, profilo, invio con il protocollo', async () => {
    const today = studioDate(s.clock.now());
    // Un certificato completo, scritto come nella prova di prima, con le richieste del servizio.
    const created = await page.request.post(`${base}/api/pazienti/${s.richPatient}/infortuni`);
    expect(created.status()).toBe(201);
    const draft = (await created.json()) as {
      id: string;
      identificativo: string;
      certificato: { worker: Record<string, unknown> & { residence: object } };
    };
    const saved = await page.request.put(`${base}/api/infortuni/${draft.id}`, {
      data: {
        certificato: {
          ...draft.certificato,
          visitIstat: '001272',
          diagnosis: 'Contusione della mano sinistra',
          objectiveExam: 'Ecchimosi del dorso della mano',
          prognosis: { kind: 'normal', start: today, end: today },
          event: {
            date: today,
            time: '09:15',
            place: 'Officina',
            location: { nation: 'W001', istatCode: '058091' },
            causes: 'Urto contro un banco di lavoro',
          },
          worker: {
            ...draft.certificato.worker,
            citizenship: 'W001',
            residence: { ...draft.certificato.worker.residence, asl: 'RM202' },
          },
        },
      },
    });
    expect(saved.status(), await saved.text()).toBe(200);

    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/infortuni`);
    const panel = page.getByRole('region', { name: 'Invio dal programma all’INAIL' });
    await panel.getByRole('button', { name: 'Chiedi il codice per l’INAIL' }).click();
    // Nel simulatore il codice torna anche alla pagina, già scritto nel campo.
    await expect
      .poll(() => panel.getByLabel('Codice ricevuto per email').inputValue())
      .not.toBe('');
    await check(page, 'sessione con l’INAIL, codice', true);
    await panel.getByRole('button', { name: 'Apri la sessione' }).click();
    await panel.getByText('Sessione aperta').waitFor();
    // Due profili nel Token TS del simulatore: si sceglie quello convenzionato.
    await panel.getByLabel(/convenzionato con il Servizio sanitario$/).check();
    await panel
      .getByText(/Profilo: regione REGIONE SIMULATA · ASL SIMULATA · convenzionato/)
      .first()
      .waitFor();
    await check(page, 'sessione con l’INAIL, profilo', true);

    const card = page.getByRole('listitem').filter({
      has: page.getByRole('heading', {
        name: new RegExp(`identificativo ${draft.identificativo}$`),
      }),
    });
    await card.getByRole('button', { name: 'Invia all’INAIL' }).click();
    await card.getByText(/^Inviato all’INAIL: protocollo E\.INAIL\.99999\./).waitFor();
    await card.getByText('Inviato', { exact: true }).waitFor();
    await card.getByText(/^Inviato dal programma · sede dell’INAIL 99999-SEDE SIMULATA/).waitFor();
    await check(page, 'certificato di infortunio inviato dal programma', true);

    await panel.getByRole('button', { name: 'Chiudi la sessione con l’INAIL' }).click();
    await panel.getByRole('button', { name: 'Chiedi il codice per l’INAIL' }).waitFor();
  });

  it('certificato di malattia professionale (D320): modulo, elenco dell’art. 139, scheda, numero dell’INAIL, denuncia e Oggi', async () => {
    const today = studioDate(s.clock.now());
    const day = today.split('-').reverse().join('/');
    // L'elenco del DM 15/11/2023, copiato con chi lo ha controllato (A8).
    expect(await importOccupationalDiseaseList(t.db, work)).toEqual(['importato']);
    await addImaginaryInailTowns(t.db, 'prova');
    await t.db
      .update(patient)
      .set({
        residenceStreet: 'Via di Prova',
        residenceNumber: '1',
        residencePostalCode: '00120',
        residenceTown: 'Roma',
        residenceProvince: 'RM',
      })
      .where(eq(patient.id, s.richPatient));
    // La bozza vuota dello scenario ha lo stesso titolo e la stessa data: si scarta, così in
    // pagina e in Oggi c'è solo il certificato di questa prova.
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(occupationalDiseaseCertificate)
        .set({
          status: 'discarded',
          discardReason: 'Bozza dello scenario, non serve a questa prova',
          discardedAt: s.clock.now(),
          discardedBy: s.users.titolare.id,
        })
        .where(eq(occupationalDiseaseCertificate.id, s.draftOccupationalDisease)),
    );

    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}`);
    await openModule(page, 'Malattia professionale');
    await page
      .getByRole('heading', { level: 1, name: 'Certificati di malattia professionale' })
      .waitFor();
    await page.getByRole('button', { name: 'Nuovo certificato di malattia professionale' }).click();
    const form = page.getByRole('form', { name: 'Certificato di malattia professionale · primo' });
    await form.waitFor();

    await form.getByLabel('Comune del rilascio: nome del comune').fill('torin');
    await form.getByRole('button', { name: 'Usa TORINO' }).click();
    await form.getByText('TORINO (TO)').first().waitFor();

    const worker = form.getByRole('group', { name: 'Lavoratore', exact: true });
    await worker.getByText(/^COMUNE IMMAGINARIO \d+$/).waitFor();
    await worker.getByLabel('Cittadinanza: nome o codice').fill('ital');
    await worker.getByRole('button', { name: 'Usa ITALIANA' }).click();
    const residence = worker.getByRole('group', { name: 'Residenza', exact: true });
    await residence.getByText('ROMA (RM)').waitFor();
    await expect
      .poll(() => residence.getByLabel('ASL').evaluate((el) => el.tagName))
      .toBe('SELECT');
    await residence.getByLabel('ASL').selectOption('RM202');

    const job = form.getByRole('group', { name: 'Ultimo o attuale datore di lavoro' });
    await job.getByLabel('Cognome e nome o ragione sociale').fill('Officina di prova');
    await job.getByLabel('Dal').fill('2001-03-01');
    await job.getByLabel('Comune della sede: nome del comune').fill('torin');
    await job.getByRole('button', { name: 'Usa TORINO' }).click();
    await job.getByLabel('Settore lavorativo').selectOption('industria');
    await job.getByLabel('Sotto-settore').fill('Metallurgia. Fabbricazione di prodotti in metallo');
    await job.getByLabel('Attività lavorativa o mansione').fill('Saldatore');

    // La malattia dall'elenco dell'art. 139: lista, codice e ICD-10 come li stampa il decreto, e il
    // rischio dall'agente.
    const disease = form.getByRole('group', { name: 'Malattia professionale' });
    await disease.getByLabel('Cerca nell’elenco dell’art. 139').fill('rumore');
    await disease.getByRole('button', { name: 'Cerca' }).click();
    const found = disease
      .getByRole('listitem')
      .filter({ hasText: 'IPOACUSIA PERCETTIVA BILATERALE' });
    await found.getByText('I.2.01.', { exact: true }).waitFor();
    await found.getByRole('button', { name: 'Aggiungi al certificato' }).click();
    const first = disease.getByRole('group', { name: /^Malattia 1 · Lista I/ });
    expect(await first.getByLabel('Codice identificativo').inputValue()).toBe('I.2.01.');
    expect(await first.getByLabel('ICD-10').inputValue()).toBe('H83.3');
    expect(
      await form
        .getByLabel('Rischio: agente, lavorazione o esposizione per patologia')
        .inputValue(),
    ).toBe('RUMORE OTOLESIVO');
    await check(page, 'certificato di malattia professionale, modulo', true);

    // Una malattia scritta a mano e segnata come dell'elenco (senza l'elenco in uso è la sola
    // strada, A8): lista e codice si scrivono, e il servizio controlla il codice con l'elenco.
    await disease.getByRole('button', { name: 'Aggiungi una malattia scritta a mano' }).click();
    const second = disease.getByRole('group', { name: /^Malattia 2 · / });
    await second.getByLabel('Nell’elenco dell’art. 139', { exact: true }).check();
    await second.getByLabel('Codice identificativo').fill('I.2.99.');
    await second.getByLabel('Malattia', { exact: true }).fill('Malattia scritta a mano');
    await second.getByLabel('Lista', { exact: true }).selectOption('I');
    await disease.getByRole('group', { name: /^Malattia 2 · Lista I/ }).waitFor();
    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    await form.getByText('Malattia 2: il codice I.2.99. non è nell’elenco in uso').waitFor();
    await second.getByRole('button', { name: 'Togli la malattia 2' }).click();
    await second.waitFor({ state: 'detached' });

    await form.getByLabel('Senza prognosi').check();
    await form
      .getByLabel('Esame obiettivo, con particolare riferimento alla malattia')
      .fill('Esame audiometrico con deficit percettivo bilaterale');
    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    await form
      .getByText(
        'Salvato. Nessun problema nei controlli: si può compilare sul servizio online dell’INAIL con la scheda.',
      )
      .waitFor();
    await form.getByRole('button', { name: 'Salva e chiudi' }).click();
    await form.waitFor({ state: 'detached' });

    const card = page.getByRole('listitem').filter({
      has: page.getByRole('heading', { name: `Primo · rilascio del ${day}` }),
    });
    await card.getByText('Bozza', { exact: true }).waitFor();
    await card.getByText('IPOACUSIA PERCETTIVA BILATERALE', { exact: false }).waitFor();
    const href = await card
      .getByRole('link', { name: 'Scheda per il servizio dell’INAIL (PDF)' })
      .getAttribute('href');
    const pdf = await page.request.get(`${base}${href}`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toBe('application/pdf');

    // In Oggi, finché il numero dell'INAIL non c'è.
    await gotoNewPage(page, base);
    await page
      .getByRole('heading', { name: 'Certificati di malattia professionale da inviare' })
      .waitFor();
    await page
      .getByRole('listitem')
      .filter({ hasText: `primo del ${day}.` })
      .getByRole('link', { name: `${firstName} ${lastName}` })
      .waitFor();

    // Il numero che il servizio online dell'INAIL ha dato, poi la denuncia dell'art. 139.
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/malattie-professionali`);
    await card.getByLabel('Numero del certificato').fill('MP-0001');
    await card.getByLabel('Inviato il').fill(today);
    await card.getByRole('button', { name: 'Segna il numero' }).click();
    await card
      .getByText('Registrato: il certificato è inviato all’INAIL e non si modifica più.')
      .waitFor();
    await card.getByText('Inviato', { exact: true }).waitFor();
    await card.getByText(`Numero dell’INAIL MP-0001 · inviato il ${day}`).waitFor();
    const art139 = card.getByRole('group', {
      name: 'Denuncia dell’art. 139 all’ASL e all’Ispettorato del lavoro',
    });
    await art139.getByLabel('Inviata il').fill(today);
    await art139
      .getByLabel('A chi')
      .fill('ASL Roma 2; Ispettorato territoriale del lavoro di Roma');
    await art139.getByRole('button', { name: 'Registra la denuncia' }).click();
    await card.getByText('Denuncia registrata.').waitFor();
    await card
      .getByText(
        `Denuncia dell’art. 139 inviata il ${day} a ASL Roma 2; Ispettorato territoriale del lavoro di Roma`,
      )
      .waitFor();
    await card.getByRole('button', { name: 'Continuativo' }).waitFor();
    await check(page, 'certificato di malattia professionale inviato', true);
  });

  it('governo clinico (D360, D361): schede per area, «Come si conta», CSV per l’ASL, senza nomi', async () => {
    // Un assistito inventato in carico, con un diabete: in fondo, per non cambiare le altre prove.
    const [p] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(patient)
        .values({
          studioId: s.studioId,
          archiveId: s.archives.titolare,
          firstName: 'Prova',
          lastName: 'Cruscotto',
          sex: 'F',
          birthDate: '1950-02-02',
          fiscalCode: buildFiscalCode({
            surname: 'Cruscotto',
            name: 'Prova',
            birthDate: '1950-02-02',
            sex: 'F',
            placeCode: 'X001',
          }),
        })
        .returning({ id: patient.id }),
    );
    await t.db.insert(patientChoice).values({
      patientId: p!.id,
      doctorUserId: s.users.titolare.id,
      chosenOn: '2020-01-01',
      source: 'manual',
    });
    const [e] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(clinicalEntry)
        .values({
          patientId: p!.id,
          kind: 'problem',
          occurredOn: '2024-01-10',
          authorUserId: s.users.titolare.id,
        })
        .returning({ id: clinicalEntry.id }),
    );
    await t.db
      .insert(problemDetail)
      .values({ entryId: e!.id, icdCode: '250.00', description: 'Diabete mellito' });

    await gotoNewPage(page, `${base}/archivio?sezione=governo`);
    await page.getByRole('link', { name: 'Apri il governo clinico' }).click();
    await page.getByRole('heading', { level: 1, name: 'Governo clinico' }).waitFor();
    const chronic = page.getByRole('region', { name: 'Malattie croniche' });
    await chronic.getByRole('heading', { level: 3, name: /Diabete mellito/ }).waitFor();
    await chronic
      .getByRole('img', { name: /^Valore \d+,\d\s%/ })
      .first()
      .waitFor();
    await page.getByRole('region', { name: 'Scadenze della rendicontazione' }).waitFor();
    await page
      .getByRole('status')
      .filter({ hasText: /assistit[oi] in carico/ })
      .waitFor();
    // I quattro numeri in cima (D360): il pacchetto della regione ha indicatori da completare.
    await page.getByText(/^indicatori da completare$/).waitFor();
    await page.getByText(/^prossima scadenza: /).waitFor();
    await chronic.getByText('Come si conta').first().click();
    await chronic.getByText('Chi l’ha scritto').first().waitFor();
    // Il punteggio della gestione integrata del diabete (D365): totale, stato e fasce della fonte.
    const gid = page.getByRole('region', { name: /^Gestione integrata del diabete/ });
    await gid.getByRole('heading', { level: 3, name: 'Punteggio' }).waitFor();
    await gid.getByRole('table', { name: 'Fasce e importi come nella fonte' }).waitFor();
    await gid.getByText('Nessuna fascia: la prima comincia da 300 punti.').waitFor();
    await gid
      .getByText(/^Periodo dal 1° agosto \d{4} al 31 luglio \d{4}; gruppo: (AFT|équipe)/)
      .waitFor();
    await check(page, 'governo clinico', true);
    expect(await page.locator('main').innerText()).not.toMatch(/Cruscotto/);
    const href = await page
      .getByRole('link', { name: 'Scarica il CSV per l’ASL' })
      .getAttribute('href');
    expect(href).toBe(`/api/archivi/${s.archives.titolare}/governo-clinico/esportazione`);
    const csv = await page.request.get(`${base}${href}`);
    expect(csv.status()).toBe(200);
    const text = await csv.text();
    expect(text.split('\r\n')[0]).toMatch(/^\uFEFFarchivio;al;area;indicatore;/);
    expect(text).not.toMatch(/Cruscotto/);
  });

  it('scansione dal telefono (D418): il QR negli allegati della terapia, le foto dal telefono, il documento allegato', async () => {
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/terapie/${therapyId}`);
    const attachments = page.getByRole('region', { name: 'Allegati', exact: true });
    const created = page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().endsWith('/allegati-voce/telefono'),
    );
    await attachments.getByRole('button', { name: 'Scansiona con il telefono' }).click();
    const scan = (await (await created).json()) as { id: string; codice: string };
    await attachments
      .getByRole('img', { name: 'Codice QR per la scansione dal telefono' })
      .waitFor();
    await attachments.getByText('In attesa del telefono…').waitFor();
    await check(page, 'codice QR della scansione dal telefono');

    // Il telefono: un altro browser, senza accesso, con l'indirizzo del QR. Due «foto»: l'immagine
    // inventata del referto, scelta due volte; la pagina le riduce e fa il PDF.
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      locale: 'it-IT',
    });
    const mobile = await phone.newPage();
    await mobile.goto(`${base}/scansione#${scan.codice}`);
    await mobile.getByText(/Il codice vale fino alle \d\d:\d\d, per un invio solo\./).waitFor();
    const png = readFileSync(join(import.meta.dirname, 'immagini', 'referto-scansione.png'));
    await mobile.getByLabel('Scegli dalle foto').setInputFiles([
      { name: 'pagina-1.png', mimeType: 'image/png', buffer: png },
      { name: 'pagina-2.png', mimeType: 'image/png', buffer: png },
    ]);
    await mobile.getByRole('img', { name: 'Pagina 2' }).waitFor();
    await check(mobile, 'pagina del telefono con due pagine');
    await mobile.getByRole('button', { name: 'Manda al computer (2 pagine)' }).click();
    await mobile.getByText(/Documento mandato al computer: 2 pagine\./).waitFor();
    // Il codice vale per un invio: riaperto, non vale più.
    await mobile.reload();
    await mobile.getByText('Il codice non vale più: chiedine uno nuovo dal computer').waitFor();
    await phone.close();

    // Il computer: il documento arriva da solo, si guarda e si allega con un nome.
    await attachments.getByText('Documento arrivato dal telefono').waitFor({ timeout: 15_000 });
    await attachments.getByText(/: 2 pagine, \d+ kB\./).waitFor();
    const pdf = await page.request.get(
      `${base}/api/pazienti/${s.richPatient}/allegati-voce/telefono/${scan.id}`,
    );
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    expect((await pdf.body()).toString('latin1')).toMatch(/^%PDF-1\.4[\s\S]*\/Count 2/);
    await check(page, 'documento arrivato dal telefono');
    await attachments.getByLabel('Nome dell’allegato').fill('Referto dal telefono.pdf');
    // D472: chi allega sceglie; il segno «da analizzare» resta finché un medico non lo toglie.
    await attachments.getByRole('button', { name: 'Da analizzare dal medico' }).click();
    await attachments
      .getByText('Allegato aggiunto, da analizzare dal medico: Referto dal telefono.pdf')
      .waitFor();
    await attachments.getByText(/^\s*Da analizzare dal medico \(/).waitFor();
    await attachments.getByRole('checkbox', { name: 'Referto dal telefono.pdf' }).waitFor();
    expect(await attachments.getByText('Documento arrivato dal telefono').count()).toBe(0);
  });

  it('scanner del PC (D433): il codice in Strumenti, il programma abbinato, la scansione dagli allegati della terapia', async () => {
    // L'amministratore crea il codice in Strumenti › Scanner dei PC.
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'it-IT',
    });
    await ctx.clock.setFixedTime(s.clock.now());
    const admin = settling(await ctx.newPage());
    let pairing: string;
    try {
      await loginInBrowser(admin, 'amministratore');
      await admin.goto(`${base}/strumenti?sezione=scanner`);
      await admin.getByRole('heading', { level: 2, name: 'Scanner dei PC' }).waitFor();
      await admin.getByLabel('Nome del PC').fill('PC della segreteria');
      await admin.getByRole('button', { name: 'Crea il codice di abbinamento' }).click();
      pairing = await admin.getByLabel('Testo da incollare nel programma').inputValue();
      await check(admin, 'codice di abbinamento dello scanner', true);
    } finally {
      await ctx.close();
    }

    // Il programma sul PC, qui simulato: il testo incollato porta il servizio e il codice; si
    // abbina e dice quali scanner ha trovato.
    const target = new URL(pairing);
    expect(target.origin).toBe(new URL(base).origin);
    expect(target.pathname).toBe('/abbina-scanner');
    const program = async (path: string, body: object, credential?: string) => {
      const r = await fetch(`${target.origin}/api/programma-scanner/${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(credential ? { authorization: `Bearer ${credential}` } : {}),
        },
        body: JSON.stringify(body),
      });
      return { status: r.status, json: (await r.json()) as Record<string, unknown> };
    };
    const paired = await program('abbinamento', {
      codice: target.hash.slice(1),
      computer: 'PC-SEGRETERIA',
      sistema: 'Windows 11',
      versione: '1.0.0',
    });
    expect(paired.status).toBe(201);
    const credential = paired.json.credenziale as string;
    const scanners = [
      {
        id: 'wia:1',
        nome: 'Scanner piano',
        driver: 'wia',
        lati: ['vetro', 'alimentatore'],
        colori: ['colori', 'grigi'],
        dpi: [150, 300],
        note: true,
      },
    ];
    expect((await program('attesa', { secondi: 0, scanner: scanners }, credential)).status).toBe(
      200,
    );

    // Il medico chiede la scansione negli allegati della terapia.
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/terapie/${therapyId}`);
    const attachments = page.getByRole('region', { name: 'Allegati', exact: true });
    await attachments.getByRole('button', { name: 'Scansiona con lo scanner' }).click();
    await attachments.getByLabel('PC', { exact: true }).waitFor();
    await check(page, 'scelta dello scanner del PC');
    await attachments.getByRole('button', { name: 'Scansiona', exact: true }).click();
    await attachments.getByText('In attesa del programma per lo scanner…').waitFor();

    // Il programma prende la richiesta, con lo scanner e le scelte, e manda il PDF.
    const taken = await program('attesa', { secondi: 5 }, credential);
    const request = taken.json.richiesta as { id: string };
    expect(request).toMatchObject({ scanner: 'wia:1', lato: 'vetro', colori: 'colori', dpi: 300 });
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    const sent = await program(
      `richieste/${request.id}/documento`,
      { contenuto: Buffer.from(await doc.save()).toString('base64') },
      credential,
    );
    expect(sent.status).toBe(201);

    await attachments.getByText('Documento arrivato dallo scanner').waitFor({ timeout: 15_000 });
    await check(page, 'documento arrivato dallo scanner');
    await attachments.getByLabel('Nome dell’allegato').fill('Referto dallo scanner.pdf');
    await attachments.getByRole('button', { name: 'Chiudi con i dati in cartella' }).click();
    await attachments
      .getByText('Allegato aggiunto, chiuso con i dati in cartella: Referto dallo scanner.pdf')
      .waitFor();
    await attachments.getByRole('checkbox', { name: 'Referto dallo scanner.pdf' }).waitFor();
  });

  it('segnalazione di malattia infettiva (D426): elenco dell’allegato A, modulo, informativa, scheda, Oggi e invio registrato', async () => {
    const today = studioDate(s.clock.now());
    // L'elenco dell'allegato A del DM 7/8/2026, copiato con chi lo ha controllato (A8).
    expect(await importInfectiousDiseaseList(t.db, work)).toEqual(['importato']);
    // La bozza vuota dello scenario: si scarta, così in pagina e in Oggi c'è solo questa prova.
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(infectiousDiseaseReport)
        .set({
          status: 'discarded',
          discardReason: 'Bozza dello scenario, non serve a questa prova',
          discardedAt: s.clock.now(),
          discardedBy: s.users.titolare.id,
        })
        .where(eq(infectiousDiseaseReport.id, s.draftInfectiousDisease)),
    );

    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}`);
    await openModule(page, 'Malattia infettiva');
    await page
      .getByRole('heading', { level: 1, name: 'Segnalazioni di malattia infettiva' })
      .waitFor();
    await page.getByRole('button', { name: 'Nuova segnalazione' }).click();
    const form = page.getByRole('form', { name: 'Segnalazione di malattia infettiva' });
    await form.waitFor();

    // La malattia dall'elenco: codici e allerta del decreto, e il termine di 12 ore.
    const disease = form.getByRole('group', { name: 'Malattia e caso' });
    await disease.getByLabel('Cerca nell’elenco delle malattie (allegato A)').fill('epatite');
    await disease.getByRole('button', { name: 'Cerca' }).click();
    await disease.getByText('5 malattie. Elenco controllato da: Persona di prova.').waitFor();
    await disease
      .getByRole('listitem')
      .filter({ hasText: 'EPATITE VIRALE A' })
      .getByRole('button', { name: 'Scegli' })
      .click();
    await disease.getByText('· genera allerta', { exact: false }).waitFor();
    await disease.getByText(/12 ore: entro il \d\d\/\d\d\/\d{4} alle \d\d:\d\d\./).waitFor();
    await disease.getByLabel('Probabile').check();
    // Il paziente proposto dalla cartella.
    const who = form.getByRole('group', { name: 'Paziente', exact: true });
    expect(await who.getByLabel('Cognome').inputValue()).toBe(lastName);
    expect(await who.getByLabel('Nome', { exact: true }).inputValue()).toBe(firstName);
    // Senza il recapito del paziente la segnalazione parte lo stesso, con l'avviso.
    await who.getByLabel('Recapito telefonico').fill('');
    // L'informativa, prima della segnalazione.
    const notice = form.getByRole('group', { name: 'Informativa al paziente (art. 4, c. 3)' });
    await notice.getByLabel('Data', { exact: true }).check();
    await notice.getByLabel('Data il').fill(today);
    await notice.getByLabel('A chi').fill('Al paziente');
    await check(page, 'segnalazione di malattia infettiva, modulo', true);
    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    await form
      .getByText(
        'Salvato. Nessun problema nei controlli: la scheda si stampa e si manda all’ASL, poi si registra l’invio.',
      )
      .waitFor();
    await form
      .getByText('Paziente: manca il recapito telefonico, che serve all’indagine dell’ASL')
      .waitFor();
    await form.getByRole('button', { name: 'Salva e chiudi' }).click();
    await form.waitFor({ state: 'detached' });

    const card = page.getByRole('listitem').filter({
      has: page.getByRole('heading', { name: /^EPATITE VIRALE A · caso rilevato il / }),
    });
    await card.getByText('Bozza', { exact: true }).waitFor();
    await card.getByText(/^Da inviare: 12 ore, entro il /).waitFor();
    for (const name of ['Informativa (PDF)', 'Scheda di segnalazione (PDF)']) {
      const href = await card.getByRole('link', { name }).getAttribute('href');
      const pdf = await page.request.get(`${base}${href}`);
      expect(pdf.status(), name).toBe(200);
      expect(pdf.headers()['content-type']).toBe('application/pdf');
    }

    // In Oggi finché l'invio non è registrato: il paziente e il termine, non la malattia.
    await gotoNewPage(page, base);
    await page
      .getByRole('heading', { name: 'Segnalazioni di malattia infettiva da inviare' })
      .waitFor();
    const pending = page.getByRole('listitem').filter({ hasText: /: caso rilevato il / });
    await pending.getByRole('link', { name: `${firstName} ${lastName}` }).waitFor();
    expect(await pending.innerText()).not.toMatch(/epatite/i);

    // L'invio, fatto fuori dal programma con il mezzo che l'ASL indica, si registra.
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/malattie-infettive`);
    const sending = card.getByRole('group', { name: 'Invio all’ASL' });
    expect(await sending.getByLabel('Destinatario').inputValue()).toBe(
      'Servizio di Igiene e Sanità Pubblica (SISP) – ASL di prova',
    );
    // L'ora dell'orologio del servizio di prova, non quella del computer che fa la prova.
    await sending.getByLabel('Inviata il (data e ora)').fill(romeInput(s.clock.now()));
    await sending.getByLabel('Mezzo').selectOption('pec');
    await sending.getByLabel('Nota (facoltativa)').fill('Ricevuta di consegna 1');
    await sending.getByRole('button', { name: 'Registra l’invio' }).click();
    await card.getByText('Invio registrato: la segnalazione non si modifica più.').waitFor();
    await card.getByText('Inviata', { exact: true }).waitFor();
    await card.getByText(/^Inviata nel termine: 12 ore/).waitFor();
    await card
      .getByText(
        /^Inviata il .+ con posta elettronica certificata a Servizio di Igiene e Sanità Pubblica \(SISP\) – ASL di prova · Ricevuta di consegna 1$/,
      )
      .waitFor();
    expect(await card.getByRole('button', { name: 'Modifica' }).count()).toBe(0);
    await check(page, 'segnalazione di malattia infettiva inviata', true);
  });

  it('certificato medico introduttivo per l’INPS (D427): modulo a passaggi, documentazione del DM 94/2025, scheda, Oggi e invio registrato', async () => {
    const titolareId = s.users.titolare.id;
    // Il catalogo ICD-9-CM e la documentazione del DM 94/2025, con chi li ha controllati (A8).
    await importCheckedTranscriptions(t.db, work, ['icd9cm', 'documentazione-disabilita']);
    // La bozza vuota dello scenario si scarta: in pagina e in Oggi c'è solo questa prova.
    await withActor(t.db, titolareId, (tx) =>
      tx
        .update(disabilityCertificate)
        .set({
          status: 'discarded',
          discardReason: 'Bozza dello scenario, non serve a questa prova',
          discardedAt: s.clock.now(),
          discardedBy: titolareId,
        })
        .where(eq(disabilityCertificate.id, s.draftDisabilityCertificate)),
    );
    // Il paziente dello scenario ha un'età a caso: qui ha almeno 70 anni, per le due domande della
    // legge 50/2026 (il codice fiscale si controlla solo nella forma).
    await withActor(t.db, titolareId, (tx) =>
      tx.update(patient).set({ birthDate: '1950-06-15' }).where(eq(patient.id, s.richPatient)),
    );
    // Una relazione in PDF fra gli allegati del paziente.
    await withActor(t.db, titolareId, (tx) =>
      tx.insert(attachment).values({
        patientId: s.richPatient,
        itemKind: 'prestazione',
        itemKey: 'descrizione:Visita diabetologica',
        itemLabel: 'Visita diabetologica',
        filename: 'relazione-diabetologica.pdf',
        mediaType: 'application/pdf',
        sizeBytes: 300_000,
        sha256: '0'.repeat(64),
        storageKey: 'database',
        createdBy: titolareId,
      }),
    );

    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}`);
    await openModule(page, 'Certificato introduttivo');
    await page
      .getByRole('heading', { level: 1, name: 'Certificati medici introduttivi' })
      .waitFor();
    await page.getByRole('button', { name: 'Nuovo certificato' }).click();
    const form = page.getByRole('form', { name: 'Certificato medico introduttivo' });
    await form.waitFor();

    // Passaggio 1: il paziente proposto dalla cartella; documento e tessera li scrive il medico.
    const who = form.getByRole('group', { name: 'Passaggio 1 – Anagrafica' });
    expect(await who.getByLabel('Cognome').inputValue()).toBe(lastName);
    expect(await who.getByLabel('Nome', { exact: true }).inputValue()).toBe(firstName);
    await who.getByLabel('Luogo di nascita').fill('Comune Uno (XX)');
    await who.getByLabel('Cellulare', { exact: true }).fill('+39 333 0000001');
    await who
      .getByLabel('Numero di identificazione della tessera sanitaria')
      .fill('80380000000000000001');
    await who.getByLabel('Tipo di documento').fill('Carta d’identità');
    await who.getByLabel('Numero del documento').fill('CA00000XX');
    await who.getByLabel('Rilasciato da').fill('Comune di prova');
    await who.getByLabel('Data di emissione').fill('2022-03-01');
    await who.getByLabel('Data di scadenza').fill('2032-03-01');
    const home = who.getByRole('group', { name: 'Residenza' });
    await home.getByLabel('Indirizzo').fill('Via delle Prove');
    await home.getByLabel('Numero civico').fill('3');
    await home.getByLabel('Comune').fill('Comune di prova');
    await home.getByLabel('Provincia (sigla)').fill('XX');
    await home.getByLabel('CAP').fill('10100');
    // Paziente maggiorenne: senza rappresentante legale. Dai 70 anni le due domande della legge
    // 50/2026: con due «sì» il certificato di prima della riforma (D436), con due «no» resta il
    // certificato della riforma.
    await form
      .getByRole('group', { name: 'Passaggio 2 – Rappresentante legale' })
      .getByLabel('Il paziente ha un rappresentante legale')
      .uncheck();
    const elderly = form.getByRole('group', {
      name: 'Paziente di almeno 70 anni (legge 20 aprile 2026, n. 50)',
    });
    const answer = async (word: 'Sì' | 'No') => {
      for (const question of ['Almeno una patologia cronica', /^Progressiva riduzione/])
        await elderly
          .getByRole('group', { name: question })
          .getByLabel(word, { exact: true })
          .check();
    };
    await answer('Sì');
    await form.getByRole('button', { name: 'Passa al certificato di prima della riforma' }).click();
    await form
      .getByRole('heading', { name: 'Certificato medico introduttivo di prima della riforma' })
      .waitFor();
    // I dati in comune restano; il certificato di prima ha i suoi campi.
    const subject = form.getByRole('group', { name: 'Sezione 1 – Dati del soggetto' });
    expect(await subject.getByLabel('Comune della residenza').inputValue()).toBe('Comune di prova');
    await subject.getByLabel('ASL di appartenenza').fill('ASL di prova');
    await form
      .getByRole('group', { name: 'Sezione 2 – Elementi clinici' })
      .getByLabel('Diagnosi', { exact: true })
      .fill('Diagnosi di prova.');
    await form
      .getByRole('group', { name: 'Il certificato è rilasciato ai fini della domanda di' })
      .getByLabel('Invalidità civile')
      .check();
    const certifies = form.getByRole('group', { name: 'Si certifica che la persona è' });
    await certifies
      .getByRole('group', { name: /^Impossibilitata a deambulare/ })
      .getByLabel('No', { exact: true })
      .check();
    await certifies
      .getByRole('group', { name: /^Non in grado di compiere/ })
      .getByLabel('Non mi esprimo')
      .check();
    await certifies
      .getByRole('group', { name: 'Affetta da patologia di competenza ANFFAS' })
      .getByLabel('No', { exact: true })
      .check();
    const curing = form.getByRole('group', { name: 'Medico curante' });
    await curing.getByLabel('Numero di iscrizione all’ordine provinciale dei medici').fill('12345');
    await curing.getByLabel('Luogo', { exact: true }).fill('Comune di prova');
    await check(page, 'certificato introduttivo di prima della riforma, modulo', true);
    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    await form
      .getByText(
        'Salvato. Nessun problema nei controlli: il certificato si invia dal servizio dell’INPS, poi qui si registra il numero.',
      )
      .waitFor();
    await form.getByRole('button', { name: 'Torna al certificato della riforma' }).click();
    await form.getByRole('group', { name: 'Passaggio 1 – Anagrafica' }).waitFor();
    await answer('No');

    // Passaggio 3: la diagnosi con il codice ICD-9-CM.
    const dx = form.getByRole('group', { name: 'Passaggio 3 – Diagnosi' });
    await dx.getByLabel(/^Il paziente è stato informato/).check();
    await dx.getByLabel(/^Anamnesi e catamnesi/).fill('Anamnesi e catamnesi di prova.');
    await dx.getByLabel('Decorso e prognosi').fill('Decorso cronico.');
    await dx.getByLabel('Diagnosi', { exact: true }).fill('Diagnosi di prova.');
    await dx.getByLabel('Oppure scrivi il codice').fill('250.00');
    await dx.getByRole('button', { name: 'Aggiungi il codice' }).click();
    // Passaggio 4 e 5: il medico e la documentazione fra gli allegati.
    const doctor = form.getByRole('group', { name: 'Passaggio 4 – Certificazione del medico' });
    await doctor.getByLabel('Numero di iscrizione all’ordine provinciale').fill('12345');
    await doctor.getByLabel('Luogo', { exact: true }).fill('Comune di prova');
    await form
      .getByRole('group', { name: 'Passaggio 5 – Documentazione sanitaria' })
      .getByLabel(/^relazione-diabetologica\.pdf · /)
      .check();
    await check(page, 'certificato introduttivo, modulo', true);
    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    await form
      .getByText(
        'Salvato. Nessun problema nei controlli: il certificato si invia dal servizio dell’INPS, poi qui si registra il numero.',
      )
      .waitFor();
    // La descrizione del catalogo e la documentazione del DM 94/2025 per il codice salvato.
    await dx
      .getByText(
        'Diabete mellito, tipo II o non specificato, non definito se scompensato, senza menzione di complicazioni',
        { exact: false },
      )
      .waitFor();
    await dx.getByRole('heading', { name: 'Diabete mellito di tipo 2 (250.00)' }).waitFor();
    await dx.getByText('Emoglobina glicata (A1c) recente').waitFor();
    await check(page, 'certificato introduttivo, documentazione del DM 94/2025', true);
    await form.getByRole('button', { name: 'Salva e chiudi' }).click();
    await form.waitFor({ state: 'detached' });

    const card = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: /^Certificato introduttivo del / }) })
      .filter({ hasNotText: 'Scartato' });
    await card.getByText('Da inviare', { exact: true }).waitFor();
    const href = await card
      .getByRole('link', { name: 'Scheda per il servizio dell’INPS (PDF)' })
      .getAttribute('href');
    const pdf = await page.request.get(`${base}${href}`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toBe('application/pdf');

    // In Oggi finché l'invio non è registrato: il paziente, non la diagnosi.
    await gotoNewPage(page, base);
    await page
      .getByRole('heading', { name: 'Certificati introduttivi da inviare all’INPS' })
      .waitFor();
    // La riga del certificato introduttivo: lo stesso paziente ha anche la bozza del mod. SS3.
    const pending = page
      .getByRole('listitem')
      .filter({
        has: page.locator(`a[href="/pazienti/${s.richPatient}/certificati-introduttivi"]`),
      })
      // La riga di «Oggi», non la linguetta delle cartelle aperte che porta alla stessa pagina.
      .filter({ hasText: /: bozza del / });
    await pending.getByRole('link', { name: `${firstName} ${lastName}` }).waitFor();
    expect(await pending.innerText()).not.toMatch(/diabete|250/i);

    // L'invio, fatto dal medico nel servizio dell'INPS, si registra con il numero.
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/certificati-introduttivi`);
    const sending = card.getByRole('group', { name: 'Invio all’INPS' });
    // L'ora dell'orologio del servizio di prova, non quella del computer che fa la prova.
    await sending.getByLabel('Inviato il (data e ora)').fill(romeInput(s.clock.now()));
    await sending.getByLabel('Numero del certificato dato dall’INPS').fill('INPS-PROVA-1');
    await sending.getByRole('button', { name: 'Registra l’invio' }).click();
    await card.getByText('Invio registrato: il certificato non si modifica più.').waitFor();
    await card.getByText('Inviato all’INPS', { exact: true }).waitFor();
    await card.getByText(/^Inviato all’INPS il .+ · numero INPS-PROVA-1$/).waitFor();
    expect(await card.getByRole('button', { name: 'Modifica' }).count()).toBe(0);
    await check(page, 'certificato introduttivo inviato', true);

    // I dati da copiare nel servizio dell'INPS (D437), campo per campo. Senza gli appunti del
    // browser il testo si seleziona: la prova accetta i due esiti.
    const fields = card.locator('details.dati-da-copiare');
    await fields.locator('summary').click();
    await fields.getByRole('button', { name: 'Copia: Cognome' }).first().click();
    await fields
      .getByRole('status')
      .filter({ hasText: /^(Copiato: Cognome\.|Gli appunti non si raggiungono: .+)$/ })
      .waitFor({ state: 'attached' });

    // Il certificato scaricato dal servizio si lega al certificato inviato.
    await card.getByLabel('Allega – Certificato scaricato dal servizio dell’INPS').setInputFiles({
      name: 'certificato-inps.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n% certificato di prova\n%%EOF\n', 'latin1'),
    });
    await card.getByText('Certificato scaricato dal servizio dell’INPS: allegato.').waitFor();
    await card.getByRole('link', { name: 'certificato-inps.pdf' }).waitFor();
    await card.getByLabel('Sostituisci – Certificato scaricato dal servizio dell’INPS').waitFor();
    await check(page, 'certificato introduttivo, dati da copiare e documenti dell’invio', true);

    // L'integrativo si prepara dal certificato inviato, con il suo numero.
    await card.getByRole('button', { name: 'Prepara il certificato integrativo' }).click();
    const supplementary = page.getByRole('form', { name: 'Certificato medico integrativo' });
    await supplementary.getByText(/^Integra il certificato n\. INPS-PROVA-1/).waitFor();
    await check(page, 'certificato integrativo preparato', true);
  });

  it('certificato medico mod. SS3 per l’INPS (D428): modulo, scheda, Oggi e invio registrato con il termine della domanda', async () => {
    const titolareId = s.users.titolare.id;
    // La bozza vuota dello scenario si scarta: in pagina e in Oggi c'è solo questa prova.
    await withActor(t.db, titolareId, (tx) =>
      tx
        .update(ss3Certificate)
        .set({
          status: 'discarded',
          discardReason: 'Bozza dello scenario, non serve a questa prova',
          discardedAt: s.clock.now(),
          discardedBy: titolareId,
        })
        .where(eq(ss3Certificate.id, s.draftSs3Certificate)),
    );

    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}`);
    await openModule(page, 'Certificato SS3');
    await page.getByRole('heading', { level: 1, name: 'Certificati medici mod. SS3' }).waitFor();
    await page.getByRole('button', { name: 'Nuovo certificato' }).click();
    const form = page.getByRole('form', { name: 'Certificato medico mod. SS3' });
    await form.waitFor();

    // Il paziente proposto dalla cartella; il documento e il certificato li scrive il medico.
    const who = form.getByRole('group', { name: 'Dati del paziente' });
    expect(await who.getByLabel('Cognome').inputValue()).toBe(lastName);
    expect(await who.getByLabel('Nome', { exact: true }).inputValue()).toBe(firstName);
    // Senza il documento e i dati del certificato, i controlli dicono che cosa manca.
    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    const missing = form.getByRole('alert').filter({ hasText: 'Da completare prima dell’invio:' });
    await missing
      .getByText('Documento di riconoscimento: manca il tipo', { exact: true })
      .waitFor();
    await missing.getByText('Manca il campo «Diagnosi»', { exact: true }).waitFor();
    const doc = form.getByRole('group', { name: 'Documento di riconoscimento' });
    await doc.getByLabel('Documento', { exact: true }).fill('Carta d’identità');
    await doc.getByLabel('Numero', { exact: true }).fill('CA00000XX');
    await doc.getByLabel('Rilasciato da').fill('Comune di prova');
    await doc.getByLabel('Data di rilascio').fill('2022-03-01');
    const data = form.getByRole('group', { name: 'Dati del certificato' });
    await data
      .getByLabel('Anamnesi lavorativa pregressa e occupazione attuale')
      .fill('Impiegata dal 1995.');
    await data.getByLabel(/^Anamnesi remota e prossima/).fill('Anamnesi di prova.');
    await data.getByLabel('Obiettività').fill('Obiettività di prova.');
    await data.getByLabel('Terapia').fill('Terapia di prova.');
    await data.getByLabel('Diagnosi', { exact: true }).fill('Diagnosi di prova.');
    const doctor = form.getByRole('group', { name: 'Medico certificatore' });
    await doctor.getByLabel('Numero di iscrizione all’ordine provinciale dei medici').fill('12345');
    await doctor.getByLabel('Luogo', { exact: true }).fill('Comune di prova');
    await check(page, 'certificato mod. SS3, modulo', true);
    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    await form
      .getByText(
        'Salvato. Nessun problema nei controlli: il certificato si invia dal servizio dell’INPS, poi qui si registra il numero.',
      )
      .waitFor();
    await form.getByRole('button', { name: 'Salva e chiudi' }).click();
    await form.waitFor({ state: 'detached' });

    const card = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: /^Certificato mod\. SS3 del / }) })
      .filter({ hasNotText: 'Scartato' });
    await card.getByText('Da inviare', { exact: true }).waitFor();
    const href = await card
      .getByRole('link', { name: 'Scheda per il servizio dell’INPS (PDF)' })
      .getAttribute('href');
    const pdf = await page.request.get(`${base}${href}`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toBe('application/pdf');

    // In Oggi finché l'invio non è registrato: il paziente, non la diagnosi.
    await gotoNewPage(page, base);
    await page.getByRole('heading', { name: 'Certificati mod. SS3 da inviare all’INPS' }).waitFor();
    const pending = page
      .getByRole('listitem')
      .filter({ has: page.locator(`a[href="/pazienti/${s.richPatient}/certificati-ss3"]`) })
      // La riga di «Oggi», non la linguetta delle cartelle aperte che porta alla stessa pagina.
      .filter({ hasText: /: bozza del / });
    await pending.getByRole('link', { name: `${firstName} ${lastName}` }).waitFor();
    expect(await pending.innerText()).not.toMatch(/Diagnosi di prova|Terapia di prova/);

    // L'invio, fatto dal medico nel servizio dell'INPS, si registra con il numero.
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/certificati-ss3`);
    const sending = card.getByRole('group', { name: 'Invio all’INPS' });
    // L'ora dell'orologio del servizio di prova, non quella del computer che fa la prova.
    await sending.getByLabel('Inviato il (data e ora)').fill(romeInput(s.clock.now()));
    await sending.getByLabel('Numero del certificato dato dall’INPS').fill('20260000080');
    await sending.getByRole('button', { name: 'Registra l’invio' }).click();
    await card.getByText('Invio registrato: il certificato non si modifica più.').waitFor();
    await card.getByText('Inviato all’INPS', { exact: true }).waitFor();
    // La domanda del paziente entro 90 giorni dall'invio.
    const entro = italianDate(ss3Deadline(romeDay(s.clock.now())));
    await card
      .getByText(
        new RegExp(
          `^Inviato all’INPS il .+ · numero 20260000080 · domanda del paziente entro il ${entro}$`,
        ),
      )
      .waitFor();
    expect(await card.getByRole('button', { name: 'Modifica' }).count()).toBe(0);
    await check(page, 'certificato mod. SS3 inviato', true);
  });

  it('scheda di morte dell’ISTAT (D430): modulo, controlli, stampa, Oggi, consegna e comunicazione all’ASL', async () => {
    const titolareId = s.users.titolare.id;
    // La bozza vuota dello scenario si scarta: una scheda per persona, e in Oggi c'è solo questa.
    await withActor(t.db, titolareId, (tx) =>
      tx
        .update(deathCertificate)
        .set({
          status: 'discarded',
          discardReason: 'Bozza dello scenario, non serve a questa prova',
          discardedAt: s.clock.now(),
          discardedBy: titolareId,
        })
        .where(eq(deathCertificate.id, s.draftDeathCertificate)),
    );

    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}`);
    await openModule(page, 'Scheda di morte');
    await page.getByRole('heading', { level: 1, name: 'Scheda di morte dell’ISTAT' }).waitFor();
    await page.getByRole('button', { name: 'Nuova scheda' }).click();
    const form = page.getByRole('form', { name: 'Scheda di morte, parte A' });
    await form.waitFor();

    // Vuota, i controlli dicono che cosa manca, con le parole del modello.
    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    const missing = form
      .getByRole('alert')
      .filter({ hasText: 'Da completare prima della consegna:' });
    await missing.getByText('Manca quando è stato accertato il decesso', { exact: true }).waitFor();
    await missing.getByText('Quesito 1: manca il luogo del decesso', { exact: true }).waitFor();
    await missing
      .getByText('Quesito 4, parte I: manca la causa iniziale (riga 1)', { exact: true })
      .waitFor();

    // Il decesso tre ore fa, accertato due ore fa, con l'orologio del servizio di prova.
    const now = s.clock.now().getTime();
    const person = form.getByRole('group', { name: 'Persona deceduta e decesso' });
    await person.getByLabel('Data del decesso').fill(romeDay(new Date(now - 3 * 3_600_000)));
    await person
      .getByLabel('Accertamento del decesso (data e ora)')
      .fill(romeInput(new Date(now - 2 * 3_600_000)));
    await form
      .getByText(
        'Modello: ISTAT modello D4: scheda di morte oltre il 1° anno di vita, edizione 2026.',
      )
      .waitFor();
    const place = form.getByRole('group', { name: '1. Luogo del decesso' });
    await place.getByLabel('Luogo', { exact: true }).selectOption('1');
    await place.getByLabel('Comune', { exact: true }).fill('Comune di prova');
    await place.getByLabel('Provincia (sigla)').fill('TO');
    // Il codice dell'ASL è proposto dal profilo del medico.
    expect(await place.getByLabel('Codice ASL').inputValue()).toMatch(/^\d{3}$/);
    await form
      .getByRole('group', { name: 'È stato richiesto il riscontro diagnostico?' })
      .getByLabel('No', { exact: true })
      .check();
    const first = form
      .getByRole('group', { name: '4. Cause di morte' })
      .locator('.campi-in-riga')
      .filter({ has: page.getByLabel('Riga 1 (causa iniziale)') });
    await first.getByLabel('Riga 1 (causa iniziale)').fill('Malattia di prova');
    await first.getByLabel('Tempo fra insorgenza e morte').fill('3');
    await first.getByLabel('Unità').selectOption('anni');
    await form
      .getByRole('group', { name: 'Nella parte I c’è un traumatismo o un avvelenamento?' })
      .getByLabel('No', { exact: true })
      .check();
    // Chi compila: qualifica e telefono proposti dal profilo.
    const who = form.getByRole('group', { name: 'Chi compila' });
    expect(await who.getByLabel('Qualifica').inputValue()).toBe('1');
    expect(await who.getByLabel('Telefono').inputValue()).not.toBe('');
    await check(page, 'scheda di morte, modulo', true);
    await form.getByRole('button', { name: 'Salva e controlla' }).click();
    await form
      .getByText(
        'Salvata. Nessun problema nei controlli: si ricopiano i dati sul modello di carta, che si firma, si timbra e si consegna al comune; poi qui si registra la consegna.',
      )
      .waitFor();
    await form.getByRole('button', { name: 'Salva e chiudi' }).click();
    await form.waitFor({ state: 'detached' });

    const card = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: /^Scheda di morte, modello D4, del / }) })
      .filter({ hasNotText: 'Scartata' });
    await card.getByText('Da consegnare', { exact: true }).waitFor();
    await card.getByText(/^Da consegnare al comune entro il /).waitFor();
    const href = await card
      .getByRole('link', { name: 'Dati della parte A da ricopiare (PDF)' })
      .getAttribute('href');
    const pdf = await page.request.get(`${base}${href}`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toBe('application/pdf');

    // In Oggi finché la consegna non è registrata: il paziente e il termine, non le cause.
    await gotoNewPage(page, base);
    await page.getByRole('heading', { name: 'Schede di morte da consegnare al comune' }).waitFor();
    const pending = page
      .getByRole('listitem')
      .filter({ has: page.locator(`a[href="/pazienti/${s.richPatient}/schede-morte"]`) })
      // La riga di «Oggi», non la linguetta delle cartelle aperte che porta alla stessa pagina.
      .filter({ hasText: /: entro il / });
    await pending.getByRole('link', { name: `${firstName} ${lastName}` }).waitFor();
    expect(await pending.innerText()).not.toMatch(/Malattia di prova/);

    // La consegna del modello di carta al comune: giorno, ora e a chi.
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/schede-morte`);
    const delivery = card.getByRole('group', { name: 'Consegna al comune' });
    // L'ora dell'orologio del servizio di prova, non quella del computer che fa la prova.
    await delivery.getByLabel('Consegnata il (data e ora)').fill(romeInput(s.clock.now()));
    await delivery.getByLabel('A chi').fill('Ufficio di stato civile del Comune di prova');
    await delivery.getByRole('button', { name: 'Registra la consegna' }).click();
    await card.getByText('Consegna registrata: la scheda non si modifica più.').waitFor();
    await card.getByText('Consegnata', { exact: true }).waitFor();
    await card
      .getByText(/^Consegnata il .+ a Ufficio di stato civile del Comune di prova\.$/)
      .waitFor();
    expect(await card.getByRole('button', { name: 'Modifica' }).count()).toBe(0);

    // Dopo la consegna le informazioni nuove si comunicano all'ASL, e qui si registrano.
    const notice = card.getByRole('group', { name: 'Comunicazione all’ASL' });
    await notice.getByLabel('Comunicata il').fill(romeDay(s.clock.now()));
    await notice.getByLabel('Che cosa').fill('Esito del riscontro di prova, senza cambiamenti.');
    await notice.getByRole('button', { name: 'Registra la comunicazione' }).click();
    await card.getByText('Comunicazione all’ASL registrata.').waitFor();
    await card.getByText(/: Esito del riscontro di prova, senza cambiamenti\.$/).waitFor();
    await check(page, 'scheda di morte consegnata', true);
  });

  it('codici ICD-9-CM proposti dalle parole del medico (D446): accesi dallo studio, dalla nota al problema e nel modulo del problema', async () => {
    // Spenti per difetto: li accende l'amministratore in Strumenti › Studio.
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'it-IT',
    });
    await ctx.clock.setFixedTime(s.clock.now());
    const admin = settling(await ctx.newPage());
    try {
      await loginInBrowser(admin, 'amministratore');
      await admin.goto(`${base}/strumenti?sezione=studio`);
      const toggle = admin.getByLabel('Proposta dei codici ICD-9-CM dalle parole del medico');
      await expect(toggle.isChecked()).resolves.toBe(false);
      await toggle.check();
      await admin.getByRole('button', { name: 'Salva i dati dello studio' }).click();
      await admin.getByText('Dati e impostazioni dello studio salvati.').waitFor();
      await check(admin, 'proposta dei codici accesa nello studio', true);
    } finally {
      await ctx.close();
    }

    // Un'ipertensione già fra i problemi aperti: la proposta lo dice e non la aggiunge di nuovo.
    const titolareId = s.users.titolare.id;
    await withActor(t.db, titolareId, (tx) =>
      insertEntry(tx, s.richPatient, titolareId, {
        tipo: 'problema',
        data: romeDay(s.clock.now()),
        descrizione: 'Ipertensione arteriosa della prova dei codici',
        categoria: 'diagnosi',
        classificazione: 'ICD-9-CM',
        codice: '401.9',
        stato: 'attivo',
      }),
    );
    // Una nota del diario con tre diagnosi, una negata: si propongono le altre due.
    await gotoNewPage(page, `${base}/pazienti/${s.richPatient}/voci?tipo=diario`);
    await settle(page);
    await page
      .getByLabel('Testo', { exact: true })
      .fill(
        'Controllo della prova dei codici. Ipertensione arteriosa nota. Lombalgia da sforzo. Non diabete mellito.',
      );
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    const note = page.locator('.voce').filter({ hasText: 'Controllo della prova dei codici.' });
    await note.getByRole('button', { name: /^Proponi i codici per la nota / }).click();
    const panel = note.getByRole('region', { name: 'Codici proposti' });
    await panel.locator('mark.evidenza', { hasText: 'Lombalgia' }).waitFor();
    await panel.getByText('Proposta automatica').waitFor();
    expect(await panel.locator('mark').allTextContents()).toEqual([
      'Ipertensione arteriosa',
      'Lombalgia',
    ]);
    const hypertension = panel.getByRole('listitem').filter({ hasText: '401.9' });
    await hypertension.getByText('Già fra i problemi aperti').waitFor();
    expect(await hypertension.getByRole('button', { name: /^Aggiungi ai problemi/ }).count()).toBe(
      0,
    );
    await check(page, 'codici proposti dalla nota del diario', true);
    // «Aggiungi ai problemi» apre il problema nuovo con il codice e le parole del medico; il
    // problema nasce quando si salva.
    await panel.getByRole('button', { name: 'Aggiungi ai problemi 724.2' }).click();
    await page.waitForURL('**/voci?tipo=problema');
    await settle(page);
    // Il modulo si riempie dopo il cambio di pagina: si aspetta il valore, non lo si legge una volta.
    await expect
      .poll(() => page.getByLabel('Codice ICD-9-CM', { exact: true }).inputValue(), {
        timeout: 5000,
      })
      .toBe('724.2');
    await expect
      .poll(() => page.getByLabel('Descrizione', { exact: true }).inputValue(), { timeout: 5000 })
      .toBe('Lombalgia');
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Voce registrata.').waitFor();
    await page
      .locator('.voce')
      .filter({ hasText: 'Lombalgia' })
      .filter({ hasText: '724.2' })
      .waitFor();

    // Nel modulo del problema: dalle parole della descrizione, il codice entra nel campo.
    await page
      .getByRole('group', { name: 'Classificazione del codice' })
      .getByLabel('ICD-9-CM', { exact: true })
      .check();
    await page.getByLabel('Descrizione', { exact: true }).fill('Ipotiroidismo');
    await page.getByRole('button', { name: 'Proponi i codici dalla descrizione' }).click();
    const formPanel = page.getByRole('region', { name: 'Codici proposti' });
    await formPanel.getByRole('button', { name: 'Usa questo codice 244.9' }).click();
    await expect
      .poll(() => page.getByLabel('Codice ICD-9-CM', { exact: true }).inputValue(), {
        timeout: 5000,
      })
      .toBe('244.9');
    // Il problema non si salva: la bozza si svuota.
    await page.getByLabel('Descrizione', { exact: true }).fill('');
    await page.getByLabel('Codice ICD-9-CM', { exact: true }).fill('');
  });

  it('nessuna violazione delle regole di sicurezza della pagina in tutte le prove (D407)', () => {
    expect(violations).toEqual([]);
  });
});
