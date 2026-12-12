/**
 * Fotografa le schermate principali con i dati dimostrativi, per la revisione (docs/interfaccia.md).
 *
 *   pnpm db:seed && pnpm banche-dati:importa -- --esempio
 *   SCHERMATE_UTENTE=medico SCHERMATE_PASSWORD=… \
 *     [SCHERMATE_AMMINISTRATORE=amministratore SCHERMATE_PASSWORD_AMMINISTRATORE=…] \
 *     pnpm --filter @mmg/api exec tsx test/e2e/schermate.ts
 *
 * Vuole DATABASE_URL e APP_ENCRYPTION_KEY, e un medico che non ha ancora attivato il secondo
 * fattore (il primo accesso dopo il seed); lo stesso per l'amministratore, se si danno le sue
 * credenziali (schermate della tappa 14 che vede solo lui). Solo pazienti inventati; nessun sito
 * esterno.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { buildFiscalCode } from '@mmg/domain';
import { generatePatients } from '@mmg/fixtures';
import { EMPTY_DEMOGRAPHICS } from '@mmg/integrations';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { chromium, type Browser, type Page } from 'playwright';
import { buildApp } from '../../src/app';
import type { Actor } from '../../src/auth/service';
import { loadConfig } from '../../src/config';
import { referenceUpdatesFromConfig } from '../../src/reference/updates-service';
import { createDatabase, createPool } from '../../src/db/client';
import { withActor } from '../../src/db/tx';
import { DEMO_REFERENCE_DATE } from '../../src/db/demo';
import { studioDate } from '../../src/prescriptions/rules-check';
import { base32Decode } from '../../src/security/base32';
import { totp } from '../../src/security/totp';
import { importOccupationalDiseaseList } from '../helpers/occupational-list';
import { regionalCredentials, regionalRegistry } from '../helpers/regional-gateway';
import { buildWeb, serveWeb } from './serve-web';
import { settle, settling } from './settle';
import { studioDayFrom } from '../helpers/dates';

const OUT = resolve(import.meta.dirname, '..', '..', '..', '..', 'docs', 'schermate');
const user = process.env.SCHERMATE_UTENTE;
const password = process.env.SCHERMATE_PASSWORD;
if (!user || !password) throw new Error('Servono SCHERMATE_UTENTE e SCHERMATE_PASSWORD');
const adminUser = process.env.SCHERMATE_AMMINISTRATORE ?? 'amministratore';
const adminPassword = process.env.SCHERMATE_PASSWORD_AMMINISTRATORE;

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const db = createDatabase(pool);
const work = mkdtempSync(join(tmpdir(), 'mmg-schermate-'));
// Aggiornamento delle banche dati sul sito d'esempio (D156), per la schermata degli strumenti.
const referenceUpdates = referenceUpdatesFromConfig(db, {
  dataDir: join(work, 'dati-pubblici'),
  sources: 'esempio',
  time: '03:30',
});
// L'anagrafe regionale simulata della regione dello studio dimostrativo (D197, D302): parte vuota;
// più sotto ci entra un paziente dimostrativo. Le scritte delle pagine vengono dalle sue parole.
const { gateway: registrySim, names: registryNames } = regionalRegistry();
const registrySection = `${registryNames.name}, anagrafe regionale`;
const updatedFrom = new RegExp(
  `^Aggiornato ${registryNames.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
);
const app = buildApp({
  db,
  config: { ...config, cookieSecure: false },
  referenceUpdates,
  registry: { gateway: registrySim, names: registryNames },
  // SCHERMATE_REGISTRO=1: il servizio scrive le sue richieste e i suoi errori.
  logger: process.env.SCHERMATE_REGISTRO === '1',
});
mkdirSync(OUT, { recursive: true });

// A pagina intera la chat, fissa in basso a destra della finestra, cadrebbe a metà della pagina,
// sopra il contenuto: in quelle schermate non si mostra.
const WITHOUT_CHAT = 'section[aria-label="Chat"] { visibility: hidden !important; }';

async function shot(page: Page, name: string, fullPage = false) {
  await settle(page);
  await page.screenshot({
    path: join(OUT, `${name}.png`),
    fullPage,
    ...(fullPage ? { style: WITHOUT_CHAT } : {}),
  });
  console.log(`  ${name}.png`);
}

/** Primo accesso di un utente del seed: password, poi l'attivazione del secondo fattore. */
async function firstLogin(
  browser: Browser,
  base: string,
  username: string,
  secret: string,
  workstation = 'Studio',
) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    locale: 'it-IT',
  });
  const p = settling(await ctx.newPage());
  await p.goto(base);
  await p.getByLabel('Nome utente').fill(username);
  await p.getByLabel('Password').fill(secret);
  await p.getByLabel('Postazione').fill(workstation);
  await p.getByRole('button', { name: 'Continua' }).click();
  const code = (await p.locator('.segreto').innerText()).replace(/\s/g, '');
  await p.getByLabel('Codice a 6 cifre').fill(totp(base32Decode(code), Date.now()));
  await p.getByRole('button', { name: 'Entra' }).click();
  await p.getByRole('heading', { level: 1, name: 'Oggi' }).waitFor();
  return { ctx, page: p };
}

try {
  await app.listen({ port: 0, host: '127.0.0.1' });
  const web = await serveWeb(
    buildWeb(join(work, 'dist')),
    (app.server.address() as AddressInfo).port,
  );
  const base = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
  // Lingua del browser italiana: i campi data si leggono gg/mm/aaaa, come in studio.
  const browser = await chromium.launch({
    env: { ...process.env, LANG: 'it_IT.UTF-8', LANGUAGE: 'it' },
  });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    locale: 'it-IT',
  });
  const page = settling(await ctx.newPage());

  await page.goto(base);
  await shot(page, '01-accesso');
  await page.getByLabel('Nome utente').fill(user);
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Postazione').fill('Studio');
  await page.getByRole('button', { name: 'Continua' }).click();
  const secret = (await page.locator('.segreto').innerText()).replace(/\s/g, '');
  await page.getByLabel('Codice a 6 cifre').fill(totp(base32Decode(secret), Date.now()));
  await page.getByRole('button', { name: 'Entra' }).click();
  await page.getByRole('heading', { level: 1, name: 'Oggi' }).waitFor();
  await shot(page, '02-oggi');
  // Oggi intera (D314): lo scadenzario del medico sotto gli appuntamenti, presidi ed esenzioni in
  // scadenza fra le cose da fare.
  await shot(page, '85-oggi-con-lo-scadenzario', true);

  // Tappa 8: credenziali dei servizi; il codice di sessione serve prima di mandare le ricette.
  await page.locator('.utente-apri').click();
  await page.locator('.utente').getByRole('link', { name: 'Credenziali' }).click();
  await page.getByRole('heading', { level: 1, name: 'Credenziali dei servizi' }).waitFor();
  await shot(page, '19-credenziali');
  for (const name of [regionalCredentials().name, 'Sistema TS']) {
    const card = page.getByRole('region', { name });
    await card.getByRole('button', { name: 'Chiedi il codice' }).click();
    await card.getByText(/Ambiente di prova/).waitFor();
    await card.getByRole('button', { name: 'Attiva' }).click();
    await card.getByText(/^Attivo fino a/).waitFor();
  }

  await page.goto(`${base}/pazienti`);
  await page.locator('.paziente-riga').first().waitFor();
  await shot(page, '03-pazienti');

  await page.goto(`${base}/ricette`);
  await page.getByRole('button', { name: 'Firma e invia' }).first().waitFor();
  await shot(page, '04-ricette-da-firmare');
  await page.getByRole('button', { name: 'Firma e invia' }).first().click();
  await page.getByText(/Ricetta inviata per/).waitFor();
  // Tappa 7: il promemoria subito dopo l'invio, con stampa e invio al paziente.
  const reminder = page.getByRole('region', { name: 'Promemoria della ricetta' }).first();
  await reminder.getByRole('button', { name: 'Invia' }).waitFor();
  await reminder.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, '17-promemoria');
  // Il PDF del promemoria come lo riceve il paziente, in immagine (serve pdftoppm, di poppler):
  // mezzo foglio A4 (specifiche del 05/12/2024, D217), la pagina A5 orizzontale per difetto
  // (D222); con la carta A4 lo stesso riquadro prende la metà alta della pagina.
  const href = await reminder.getByRole('link', { name: 'Promemoria (PDF)' }).getAttribute('href');
  const pdfPath = join(work, 'promemoria.pdf');
  writeFileSync(pdfPath, await (await page.request.get(`${base}${href}`)).body());
  execFileSync('pdftoppm', [
    '-png',
    '-r',
    '120',
    '-W',
    '993',
    '-H',
    '702',
    '-singlefile',
    pdfPath,
    join(OUT, '18-promemoria-pdf'),
  ]);
  console.log('  18-promemoria-pdf.png');
  // La ricetta appena firmata è fra le confermate, con il menu di stampa e invio e «Archivia
  // ricette confermate» (D254).
  await page.getByRole('button', { name: /^Archivia ricette confermate/ }).waitFor();
  await page
    .getByRole('heading', { level: 2, name: 'Confermate' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '76-ricette-confermate');

  // Il paziente della ricetta appena inviata: cartella, scheda della terapia con lo storico.
  const sent = await db.execute<{ patient_id: string; therapy_id: string }>(sql`
    select p.patient_id, l.therapy_id from prescription p
    join prescription_line l on l.prescription_id = p.id
    where p.status = 'sent' and l.therapy_id is not null order by p.sent_at desc limit 1`);
  const { patient_id: patientId, therapy_id: therapyId } = sent.rows[0]!;
  await page.goto(`${base}/pazienti/${patientId}`);
  await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
  await shot(page, '05-cartella');
  // La cronologia a gruppi per problema (D315).
  const chronology = page.getByRole('region', { name: 'Cronologia' });
  await chronology.getByLabel('Ordina').selectOption('problema');
  await chronology.getByRole('heading', { level: 3 }).first().waitFor();
  await chronology.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '86-cronologia-per-problema');
  // La nota del paziente in scrittura, con i pulsanti dell'evidenza e l'anteprima, e la
  // telefonata con l'evidenza e il problema collegato (D315): il paziente dimostrativo che le ha.
  const noted = await db.execute<{ patient_id: string }>(
    sql`select patient_id from patient_note order by created_at desc limit 1`,
  );
  const notedId = noted.rows[0]!.patient_id;
  await page.goto(`${base}/pazienti/${notedId}`);
  const note = page.getByRole('region', { name: 'Nota sul paziente' });
  await note.getByRole('button', { name: 'Modifica la nota' }).click();
  await note.locator('.anteprima-evidenza').waitFor();
  await shot(page, '87-nota-del-paziente');
  await note.getByRole('button', { name: 'Lascia com’era' }).click();
  await page.goto(`${base}/pazienti/${notedId}/voci?tipo=diario`);
  const marked = page.locator('.voce', { has: page.locator('mark.evidenza') }).first();
  await marked.waitFor();
  // La voce sta sotto il modulo, nel riquadro della cartella che scorre.
  await marked.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, '88-diario-con-evidenza');
  // Genitori, tutori e familiari (D316): il paziente dimostrativo con l'amministratore di sostegno,
  // che lo rappresenta; nella fascia, con il telefono.
  const represented = await db.execute<{ patient_id: string }>(
    sql`select patient_id from patient_relative where role = 'support_administrator' limit 1`,
  );
  await page.goto(`${base}/pazienti/${represented.rows[0]!.patient_id}/amministrazione#familiari`);
  await page
    .getByRole('region', { name: 'Genitori, tutori e familiari' })
    .getByText('Rappresenta il paziente')
    .first()
    .waitFor();
  await shot(page, '89-genitori-tutori-familiari');
  // La cartella si richiude dalla pagina che segue, così le schermate dopo hanno le cartelle aperte
  // di prima. Chiusa mentre è attiva, riporterebbe all'elenco dei pazienti, con le sue richieste
  // ancora in corso quando lo script cambia pagina: non finirebbero mai.
  const representedTab = await page.locator('.scheda-aperta.attiva a span').first().innerText();
  await page.goto(`${base}/pazienti/${patientId}/terapie/${therapyId}`);
  await page
    .getByRole('button', { name: `Chiudi la cartella di ${representedTab}`, exact: true })
    .click();
  await page.locator('table').getByText(/NRE/).first().waitFor();
  await shot(page, '06-scheda-terapia-e-storico');

  // Ricetta rossa (D270): una ricetta rimasta «in invio» da 20 minuti, come dopo un arresto del
  // servizio mentre aspettava il servizio della regione. Il medico la stampa sul modulo del
  // Poligrafico e la segue in «Ricette rosse in DPCM». Modulo d'esempio della regione dello studio.
  const stuck = await db.execute<{ id: string }>(sql`
    insert into prescription
      (patient_id, archive_id, kind, status, prepared_by, prepared_at, signed_by, signed_at)
    select p.patient_id, p.archive_id, 'pharma_ssn', 'sending', p.prepared_by,
      now() - interval '30 minutes', p.signed_by, now() - interval '20 minutes'
    from prescription p where p.status = 'sent' and p.patient_id = ${patientId}
    order by p.sent_at desc limit 1
    returning id`);
  await db.execute(sql`
    insert into prescription_line (prescription_id, position, therapy_id, drug_aic, drug_name,
      active_ingredient, by_active_ingredient, quantity)
    select ${stuck.rows[0]!.id}, 1, t.id, t.drug_aic, t.drug_name, t.active_ingredient,
      t.by_active_ingredient, 1
    from therapy t where t.id = ${therapyId}`);
  await page.goto(`${base}/ricette#senza-risposta`);
  const interrupted = page.getByRole('region', { name: 'Invii senza risposta' });
  await interrupted.getByRole('button', { name: 'Stampa la ricetta rossa' }).first().click();
  const form = interrupted.getByRole('group', { name: 'Ricetta rossa sul modulo del Poligrafico' });
  await form.getByLabel(/Numero del modulo nella stampante/).fill('010260000000202');
  await form.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, '77-ricetta-rossa-modulo');
  await form.getByRole('button', { name: 'Prepara la ricetta rossa' }).click();
  await interrupted
    .getByText(/Ricetta rossa pronta sul modulo/)
    .waitFor()
    .catch(async (err: unknown) => {
      throw new Error(
        `Ricetta rossa non pronta. La sezione mostra:\n${await interrupted.innerText()}`,
        {
          cause: err,
        },
      );
    });
  const red = page.getByRole('region', { name: 'Ricette rosse in DPCM' });
  await red.getByRole('button', { name: 'Invia adesso' }).click();
  await red
    .getByText('Mandata', { exact: true })
    .or(red.getByText('Accolta', { exact: true }))
    .first()
    .waitFor();
  await page
    .getByRole('heading', { level: 2, name: 'Ricette rosse in DPCM' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '78-ricette-rosse-dpcm');

  // Pazienti con un quadro adatto al farmaco della schermata (D150): dulaglutide a chi ha il
  // diabete tipo 2, l'amlodipina a un iperteso; il paziente principale ha il diabete tipo 1.
  const withProblem = async (code: string) => {
    const rows = await db.execute<{ id: string }>(sql`
      select p.id, p.last_name from patient p
      join clinical_entry c on c.patient_id = p.id and c.kind = 'problem'
      join problem_detail d on d.entry_id = c.id and d.icd_code = ${code}
      where p.id <> ${patientId} group by p.id, p.last_name order by p.last_name limit 1`);
    return rows.rows[0]!.id;
  };
  const diabetes2PatientId = await withProblem('250.00');
  const hypertensionPatientId = await withProblem('401.9');

  await page.goto(`${base}/pazienti/${diabetes2PatientId}/ricetta`);
  // Dulaglutide: in DPC con nota AIFA 100 e piano terapeutico (elenco DPC della regione).
  await page.getByLabel('Farmaco, principio attivo, codice AIC o ATC').fill('dulaglutide');
  // Si aspetta il risultato della ricerca: i farmaci prescritti, sotto, hanno righe loro (D246).
  const withPlan = page.locator('.risultato').filter({ hasText: 'TRULICITY' });
  await withPlan.waitFor();
  await withPlan.getByRole('button', { name: 'Aggiungi' }).click();
  await page.getByRole('button', { name: 'Salva in bozza' }).click();
  await page.getByText(/Regole di prescrizione, versione/).waitFor();
  // I controlli in alto nella schermata, con un po' di spazio sopra.
  await page
    .getByRole('heading', { name: 'Controlli prima dell’invio' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -160));
  await shot(page, '07-ricetta-con-controlli');

  // I farmaci prescritti dentro «Nuova ricetta» (D246): una riga per farmaco; una, con
  // un'ultima ricetta, aperta col «+» per vedere i dati e le ultime ricette con l'NRE.
  await page.goto(`${base}/pazienti/${patientId}/ricetta`);
  const prescribed = page.getByRole('list', { name: 'Farmaci prescritti' });
  const withLast = prescribed
    .getByRole('listitem')
    .filter({ has: page.locator('.farmaco-ultima-data') })
    .first();
  await withLast.waitFor();
  await withLast.locator('.farmaco-apri').click();
  await withLast.getByRole('list', { name: /^Ultime ricette di / }).waitFor();
  await shot(page, '75-farmaci-prescritti-nella-ricetta');

  await page.goto(`${base}/pazienti/${patientId}/specialistica`);
  await page.getByLabel('Prestazione, branca o codice').fill('prova');
  await page.locator('.risultato').first().waitFor();
  await page.locator('.risultato').first().getByRole('button', { name: 'Aggiungi' }).click();
  await shot(page, '08-ricetta-specialistica');

  // Un paziente con un valore fuori dall'intervallo del referto, e i risultati in vista (D369).
  const withLabs = await db.execute<{ patient_id: string }>(
    sql`select e.patient_id from clinical_entry e join lab_result_detail d on d.entry_id = e.id
        where e.kind = 'lab_result' and d.analyte like 'Alanina aminotransferasi%' limit 1`,
  );
  await page.goto(`${base}/pazienti/${withLabs.rows[0]!.patient_id}/esami`);
  await page.locator('.esame-segno').first().waitFor();
  await page.getByRole('table').scrollIntoViewIfNeeded();
  await shot(page, '09-esami');

  await page.goto(`${base}/banche-dati`);
  await page.getByLabel('Nome commerciale, principio attivo, codice AIC o ATC').fill('amlodipina');
  await page.locator('.risultato').first().waitFor();
  await page
    .locator('.risultato')
    .first()
    .getByRole('button', { name: 'Mostra gli equivalenti' })
    .click();
  await page.getByRole('table').waitFor();
  await shot(page, '10-farmaci-ed-equivalenti');

  // Terapia completa (D80–D83), recapiti (D86) e archivio (D84). La terapia nuova, scelta dalla
  // banca dati con il nome della confezione, va a un paziente iperteso: le schermate della
  // cartella del paziente principale restano senza nomi di ditte, per il sito (D149, D150).
  const otherPatientId = hypertensionPatientId;
  await page.goto(`${base}/pazienti/${otherPatientId}/terapie/nuova`);
  await page.getByRole('heading', { level: 1, name: 'Nuova terapia' }).waitFor();
  const restart = page.getByRole('button', { name: 'Annulla le modifiche' });
  if (await page.getByRole('button', { name: 'Cambia farmaco' }).count()) {
    await restart.click();
    await page.goto(`${base}/pazienti/${otherPatientId}/terapie/nuova`);
  }
  await page.getByLabel('Farmaco, principio attivo, codice AIC o ATC').fill('amlodipina');
  // Un generico che nessun paziente dimostrativo ha già in terapia.
  const chosen = page.locator('.risultato').filter({ hasText: 'AMLODIPINA EG' });
  await chosen.waitFor();
  await chosen.getByRole('button', { name: 'Scegli' }).click();
  await page.getByLabel('Dose', { exact: true }).fill('1');
  await page.getByLabel('Unità', { exact: true }).selectOption('compressa');
  await page.getByLabel('Frequenza').selectOption('1 volta al giorno');
  await page.getByLabel('Momento').selectOption('la sera');
  await page.getByLabel('Via', { exact: true }).selectOption('per bocca');
  await page.getByLabel('Istruzioni per il paziente').fill('Dopo cena.');
  // La lettura composta dalla scheda (la stessa frase può essere anche una posologia dello studio).
  await page
    .getByRole('paragraph')
    .filter({ hasText: '1 compressa una volta al giorno, la sera, per bocca' })
    .waitFor();
  await page
    .getByRole('heading', { name: 'Come si prende' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -260));
  await shot(page, '12-nuova-terapia');
  await page.getByRole('button', { name: 'Salva la scheda' }).click();
  await page.getByText('Terapia aggiunta.').waitFor();
  await page.getByRole('button', { name: 'Sospendi…' }).click();
  await page.getByLabel('Motivo della sospensione').fill('Eruzione cutanea dopo l’inizio');
  await page.getByLabel(/È una reazione avversa/).check();
  await page.getByLabel('Reazione osservata (facoltativa)').fill('Eritema diffuso');
  await shot(page, '13-sospensione');
  await page.getByRole('button', { name: 'Non sospendere' }).click();

  await page.goto(`${base}/pazienti/${patientId}/schema-orario`);
  await page.getByRole('heading', { name: 'Schema orario della terapia' }).waitFor();
  await shot(page, '14-schema-orario');

  await page.goto(`${base}/pazienti/${patientId}`);
  await page.getByRole('button', { name: 'Modifica i recapiti' }).click();
  await page
    .getByRole('heading', { name: 'Anagrafica e recapiti' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -120));
  await shot(page, '15-recapiti');

  // Tappa 9: voci cliniche, parametri con l'andamento, privacy, piani terapeutici (dati inventati).
  await page.goto(`${base}/pazienti/${patientId}/voci?tipo=problema`);
  await page.getByRole('heading', { level: 1, name: 'Voci cliniche' }).waitFor();
  // Una voce credibile per un trentenne con il diabete tipo 1 (D150).
  await page.getByLabel('Descrizione').fill('Ipotiroidismo');
  await page.getByLabel('Codice ICD-9-CM').fill('244.9');
  await page.getByLabel(/Patologia cronica/).check();
  await page.getByLabel('Inizio', { exact: true }).fill(studioDayFrom(new Date(), -400));
  await page.getByRole('button', { name: 'Registra', exact: true }).click();
  await page.getByText('Voce registrata.').waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  // Pagina intera: modulo ed elenco insieme.
  await shot(page, '24-voci-cliniche', true);

  await page.goto(`${base}/pazienti/${patientId}/parametri`);
  await page.getByRole('heading', { level: 1, name: 'Parametri' }).waitFor();
  for (const [days, pas, pad, weight] of [
    [270, '126', '82', '74,8'],
    [180, '124', '80', '75,2'],
    [90, '120', '78', '75,6'],
    [7, '118', '76', '76'],
  ] as const) {
    await page.getByLabel('Data', { exact: true }).fill(studioDayFrom(new Date(), -days));
    await page.getByRole('textbox', { name: /Pressione sistolica/ }).fill(pas);
    await page.getByRole('textbox', { name: /Pressione diastolica/ }).fill(pad);
    await page.getByRole('textbox', { name: /^Peso/ }).fill(weight);
    await page.getByRole('button', { name: 'Registra', exact: true }).click();
    await page.getByText('Registrati 3 parametri.').waitFor();
  }
  const chart = page.getByRole('group', { name: /Pressione arteriosa: grafico/ });
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await page
    .getByRole('heading', { name: 'Andamento nel tempo' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -16));
  await shot(page, '25-parametri');

  await page.goto(`${base}/pazienti/${patientId}/privacy`);
  await page.getByRole('heading', { level: 1, name: 'Privacy' }).waitFor();
  await page.getByLabel('Consenso', { exact: true }).selectOption('fse_cura');
  await page.getByRole('button', { name: 'Registra il consenso' }).click();
  await page.getByText('Consenso registrato.').waitFor();
  await page.getByLabel('Consenso', { exact: true }).selectOption('fse_prevenzione_enti');
  await page.getByLabel('Nega il consenso').check();
  await page.getByRole('button', { name: 'Registra il consenso' }).click();
  await page.getByText('Consenso registrato.').waitFor();
  await page.getByLabel('Cognome e nome del delegato').fill('Delegato Dimostrativo');
  await page.getByLabel('Per che cosa vale').fill('Ritiro di ricette e promemoria');
  await page.getByRole('button', { name: 'Registra la delega' }).click();
  await page.getByText('Delega registrata.').waitFor();
  // L'inizio della pagina: informative da consegnare (D317) e consensi con il modulo da stampare.
  // La pagina scorre dentro la cartella, non la finestra: si porta in vista il titolo.
  await page
    .getByRole('heading', { level: 1, name: 'Privacy' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '26-privacy');

  await page.goto(`${base}/pazienti/${diabetes2PatientId}/piani`);
  await page.getByRole('heading', { level: 1, name: 'Piani terapeutici' }).waitFor();
  // Per principio attivo, con la descrizione AIFA del gruppo: nessun marchio a schermo (D149).
  await page
    .getByLabel('Farmaco', { exact: true })
    .fill("DULAGLUTIDE 1,5MG 4 UNITA' USO PARENTERALE");
  await page.getByLabel('Principio attivo').fill('DULAGLUTIDE');
  await page.getByLabel('Rilasciato il').fill(studioDayFrom(new Date(), -60));
  await page.getByLabel('Scade il').fill(studioDayFrom(new Date(), 20));
  await page.getByLabel('Confezioni autorizzate').fill('6');
  await page.getByLabel('Centro che l’ha rilasciato').fill('Diabetologia, centro dimostrativo');
  await page.getByRole('button', { name: 'Registra il piano' }).click();
  await page.getByText('Piano registrato.').waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '27-piani-terapeutici', true);

  // Tappa 10: una ricetta specialistica inviata (dal catalogo d'esempio), poi il suo seguito con
  // un referto inventato; presidi per diabetici.
  const found = await page.request.get(`${base}/api/prestazioni?q=prova`);
  // Con il codice del nomenclatore: la riga della specialistica lo vuole (R10, D154).
  const service = (
    (await found.json()) as {
      prestazioni: { regionalCode: string; nationalCode: string | null; description: string }[];
    }
  ).prestazioni.find((p) => p.nationalCode)!;
  const draft = await page.request.post(`${base}/api/pazienti/${patientId}/ricette`, {
    data: {
      kind: 'specialist_ssn',
      accessType: 'first',
      priority: 'P',
      diagnosticQuestion: 'Controllo dimostrativo',
      lines: [
        {
          serviceCode: service.regionalCode,
          serviceNationalCode: service.nationalCode,
          serviceDescription: service.description,
          quantity: 1,
        },
      ],
    },
  });
  const draftId = ((await draft.json()) as { id: string }).id;
  const sentVisit = await page.request.post(`${base}/api/ricette/${draftId}/firma-e-invia`, {
    data: {},
  });
  if (!sentVisit.ok()) throw new Error(`Invio della specialistica: ${await sentVisit.text()}`);
  await page.goto(`${base}/pazienti/${patientId}/seguito`);
  await page.getByRole('heading', { level: 1, name: 'Seguito delle prestazioni' }).waitFor();
  await page
    .getByRole('button', { name: /Registra (l’esecuzione|una seduta)/ })
    .first()
    .click();
  await page.getByLabel('Struttura').fill('Poliambulatorio dimostrativo');
  await page.getByLabel('Esito').fill('Esito dimostrativo: paziente inventato.');
  await page.getByLabel(/Referto \(PDF o immagine/).setInputFiles({
    name: 'referto-dimostrativo.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% referto dimostrativo\n%%EOF\n', 'latin1'),
  });
  await page.getByRole('button', { name: 'Registra', exact: true }).click();
  await page.getByText('Esecuzione registrata.').waitFor();
  await shot(page, '28-seguito-prestazioni');

  await page.goto(`${base}/pazienti/${patientId}/presidi`);
  await page.getByRole('heading', { level: 1, name: 'Presidi e assistenza integrativa' }).waitFor();
  await page.getByLabel('Categoria').selectOption('diabetici');
  await page.getByLabel('Prodotto').fill('Strisce reattive per glicemia');
  await page.getByLabel('Fabbisogno al mese').fill('50');
  await page.getByLabel('Unità').fill('strisce');
  await page.getByRole('button', { name: 'Registra la prescrizione' }).click();
  await page.getByText('Prescrizione registrata.').waitFor();
  await page.getByLabel('Categoria').selectOption('medicazione_avanzata');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '29-presidi', true);

  // Tappa 8: certificato di malattia di un lavoratore adulto con la residenza in anagrafica.
  const adult = await db.execute<{ id: string }>(sql`
    select id from patient
    where birth_date < current_date - interval '18 years'
      and residence_street is not null and residence_town is not null
      and residence_province ~ '^[A-Za-z]{2}$'
    order by last_name, first_name limit 1`);
  const worker = adult.rows[0]!.id;
  // Dalla cartella, come fa il medico: così il paziente è tra le cartelle aperte.
  await page.goto(`${base}/pazienti/${worker}`);
  await page.getByRole('link', { name: 'Certificati', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: 'Certificati di malattia' }).waitFor();
  await page.getByRole('button', { name: 'Nuovo certificato' }).click();
  await page.getByLabel('Prognosi a tutto il').fill(studioDayFrom(new Date(), 2));
  await page.getByLabel('Codice ICD-9-CM').fill('487.1');
  await page.getByLabel('Diagnosi', { exact: true }).fill('Sindrome influenzale');
  // I dati dimostrativi non hanno il CAP: il medico lo completa nel certificato (inventato).
  await page
    .getByRole('group', { name: 'Residenza o domicilio abituale' })
    .getByLabel('CAP')
    .fill('00000');
  await page.getByRole('button', { name: 'Salva e controlla' }).click();
  await page.getByText('Nessun problema nei controlli: si può inviare.').waitFor();
  await shot(page, '20-certificato');
  await page.getByRole('button', { name: 'Firma e invia all’INPS' }).click();
  const certificate = page.locator('.scheda-certificato').filter({ hasText: 'Inviato' }).first();
  await certificate.getByText(/protocollo SIM\d+/).waitFor();
  await shot(page, '21-certificati');
  for (const [link, file] of [
    ['Copia per il lavoratore (PDF)', '22-certificato-copia'],
    ['Attestato (PDF)', '23-certificato-attestato'],
  ] as const) {
    const url = await certificate.getByRole('link', { name: link }).getAttribute('href');
    const path = join(work, `${file}.pdf`);
    writeFileSync(path, await (await page.request.get(`${base}${url}`)).body());
    execFileSync('pdftoppm', ['-png', '-r', '96', '-singlefile', path, join(OUT, file)]);
    console.log(`  ${file}.png`);
  }

  // Tappa 11: Profilo Sanitario Sintetico, dalla cartella al Fascicolo (simulatore del Gateway).
  await page.goto(`${base}/pazienti/${patientId}`);
  await page
    .getByRole('navigation', { name: 'Sezioni della cartella' })
    .getByRole('link', { name: 'Profilo sanitario sintetico' })
    .click();
  await page.getByRole('heading', { level: 1, name: 'Profilo sanitario sintetico' }).waitFor();
  await page.getByRole('button', { name: 'Prepara il Profilo dalla cartella' }).click();
  await page.getByText('Bozza preparata dalla cartella.').waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '30-profilo-sanitario-bozza', true);
  // Le sezioni del caso 476 (D309) nella bozza, con le voci dei dati dimostrativi.
  await page.setViewportSize({ width: 1280, height: 1700 });
  await page
    .getByRole('group', { name: 'Protesi, impianti e ausili' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '81-profilo-sezioni-del-caso-476');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByLabel('Ho controllato il contenuto del Profilo, voce per voce').check();
  await page.getByRole('button', { name: 'Valida con il Gateway' }).click();
  await page.getByText('Validato dal Gateway. Ora puoi firmarlo e pubblicarlo.').waitFor();
  await page.getByRole('button', { name: 'Firma e pubblica' }).click();
  await page.getByText('Profilo firmato e pubblicato nel Fascicolo.').waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '31-profilo-sanitario-pubblicato');
  const pssHref = await page
    .getByRole('link', { name: 'PDF firmato della versione 1' })
    .getAttribute('href');
  const pssPath = join(work, 'profilo-sanitario.pdf');
  writeFileSync(pssPath, await (await page.request.get(`${base}${pssHref}`)).body());
  execFileSync('pdftoppm', [
    '-png',
    '-r',
    '96',
    '-singlefile',
    pssPath,
    join(OUT, '32-profilo-sanitario-pdf'),
  ]);
  console.log('  32-profilo-sanitario-pdf.png');
  // D220: aprire il Fascicolo regionale dalla cartella (simulatore del modulo della regione).
  await page.goto(`${base}/pazienti/${patientId}`);
  await page
    .getByRole('navigation', { name: 'Sezioni della cartella' })
    .getByRole('link', { name: 'Fascicolo regionale', exact: true })
    .click();
  await page.getByRole('heading', { level: 1, name: 'Fascicolo regionale' }).waitFor();
  await page.getByLabel('Documenti da mostrare').selectOption({ label: 'Referto di laboratorio' });
  await shot(page, '74-fascicolo-regionale');
  await page.goto(`${base}/profilo/recapiti`);
  await page.getByRole('heading', { level: 1, name: 'Recapiti di studio' }).waitFor();
  await shot(page, '33-recapiti-di-studio');
  // Le impostazioni del Fascicolo (D133): dalla tappa 14 la pagina apre una sezione alla volta.
  await page.goto(`${base}/strumenti?sezione=fascicolo`);
  await page.getByRole('heading', { level: 2, name: 'Fascicolo Sanitario Elettronico' }).waitFor();
  await shot(page, '34-strumenti', true);

  // Tappa 13: modelli ufficiali e proposti (D158, D160), e il certificato della patente.
  await page.goto(`${base}/strumenti?sezione=modelli`);
  await page.getByRole('heading', { level: 2, name: 'Modelli ufficiali e proposti' }).waitFor();
  await shot(page, '36-modelli', true);

  // Informative per i pazienti (D317): i testi d'esempio della dimostrazione, quella dell'AFT
  // ancora da scrivere.
  await page.goto(`${base}/strumenti?sezione=informative`);
  await page.getByRole('heading', { level: 2, name: 'Informativa dello studio' }).waitFor();
  await page.getByText(/Non ancora scritta/).waitFor();
  await shot(page, '90-informative-per-i-pazienti', true);
  await page.goto(`${base}/pazienti/${patientId}/certificati-modelli`);
  await page.getByRole('heading', { level: 1, name: 'Altri certificati' }).waitFor();
  await page.getByLabel('Modello').selectOption('patente-anamnestico');
  for (const g of await page.locator('form fieldset.scelta-in-riga').all())
    await g.getByRole('radio').first().check();
  await page
    .getByRole('group', { name: 'In cura presso il medico' })
    .getByLabel('da un anno o più')
    .check();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, '37-certificato-patente', true);

  // D156: aggiornamento delle banche dati, avviato dall'amministratore dello studio.
  await page.goto(`${base}/strumenti?sezione=banche-dati`);
  await page.getByRole('button', { name: 'Aggiorna adesso' }).click();
  await page.getByText(/Pulsante «Aggiorna adesso» \(/).waitFor({ timeout: 120_000 });
  await shot(page, '38-banche-dati', true);

  // Tappa 12: AFT. La prima volta il medico la crea; poi condivide i pazienti con il consenso.
  await page.goto(`${base}/strumenti?sezione=aft`);
  await page
    .getByRole('heading', { level: 2, name: 'Aggregazione funzionale territoriale' })
    .waitFor();
  if (await page.getByRole('button', { name: 'Crea l’AFT' }).count()) {
    await page.getByLabel('Nome dell’AFT').fill('AFT dimostrativa');
    await page.getByLabel('Azienda sanitaria (facoltativo)').fill('ASL dimostrativa');
    await page.getByRole('button', { name: 'Crea l’AFT' }).click();
  }
  await page.getByRole('table', { name: 'Medici dell’AFT nel programma' }).waitFor();
  const sharing = page.getByLabel(
    'Condivido con i medici dell’AFT la scheda dei miei pazienti che hanno dato il consenso',
  );
  if (!(await sharing.isChecked())) await sharing.check();
  await shot(page, '39-aft', true);

  await page.goto(`${base}/archivio`);
  await page.getByRole('heading', { level: 1, name: 'Archivio' }).waitFor();
  await page.getByLabel(/La segreteria legge il riepilogo clinico/).waitFor();
  await shot(page, '16-archivio');

  // Tappa 14: autorizzazioni sull'archivio (D177), nella loro sezione (D244).
  await page.goto(`${base}/archivio?sezione=autorizzazioni`);
  await page.getByRole('table', { name: /Autorizzazioni date sull’archivio/ }).waitFor();
  await shot(page, '50-archivio-autorizzazioni-e-avvisi', true);

  // Tappa 14: elenchi dello studio e registro di amministrazione (D175, D177).
  await page.goto(`${base}/strumenti?sezione=elenchi&elenco=posologia`);
  await page.getByRole('table', { name: /Posologie in uso/ }).waitFor();
  await shot(page, '40-elenchi-dello-studio', true);
  await page.goto(`${base}/strumenti?sezione=registro`);
  await page
    .getByRole('heading', { level: 2, name: 'Registro delle azioni di amministrazione' })
    .waitFor();
  await shot(page, '41-registro-di-amministrazione', true);

  // Tappa 15: importazione a passi con un CSV di pazienti inventati, fino alla prova senza
  // scrivere (D173): le cartelle dimostrative non cambiano.
  // Solo adulti, come in tutte le schermate (D149).
  const people = generatePatients({ seed: 'schermate-importazione', count: 40 })
    .filter((x) => x.birthDate < '2000-01-01')
    .slice(0, 4);
  const csv = [
    'Codice fiscale;Cognome;Nome;Sesso;Data di nascita',
    ...people.map((x) => [x.fiscalCode, x.lastName, x.firstName, x.sex, x.birthDate].join(';')),
  ].join('\r\n');
  await page.goto(`${base}/strumenti?sezione=importazione`);
  await page.getByLabel('File da importare').setInputFiles({
    name: 'pazienti-inventati.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf-8'),
  });
  await page.getByRole('button', { name: 'Carica e leggi il file' }).click();
  await page.getByRole('heading', { level: 4, name: 'File letto' }).waitFor();
  await page.getByRole('button', { name: 'Avanti: dove vanno i dati' }).click();
  await page.getByRole('heading', { level: 3, name: '2. Dove vanno i dati' }).waitFor();
  await shot(page, '42-importazione-destinazioni', true);
  await page.getByRole('button', { name: 'Avanti: colonne e campi' }).click();
  await page.getByRole('button', { name: 'Mostra l’anteprima' }).click();
  await page.getByRole('button', { name: 'Avanti: prova senza scrivere' }).click();
  await page.getByRole('button', { name: 'Fai la prova (non scrive nulla)' }).click();
  await page.getByText('Prova finita: nessun dato è stato scritto.').waitFor();
  await shot(page, '43-importazione-prova', true);

  // Tappa 15: pannello amministrativo del paziente (D169).
  await page.goto(`${base}/pazienti/nuovo`);
  await page.getByRole('heading', { level: 1, name: 'Nuovo paziente' }).waitFor();
  await shot(page, '44-nuovo-paziente', true);
  await page.goto(`${base}/pazienti/${patientId}/amministrazione#promemoria`);
  await page.getByRole('heading', { level: 2, name: 'Canale del promemoria' }).waitFor();
  await shot(page, '45-dati-amministrativi', true);

  // Tappa 15: menu che mancavano (D176).
  await page.goto(`${base}/pazienti/${patientId}/esami`);
  await page.getByRole('heading', { level: 2, name: 'Nuovo referto di laboratorio' }).waitFor();
  await shot(page, '46-esami-e-referto', true);
  await page.goto(`${base}/pazienti/${patientId}/voci`);
  await page.getByRole('button', { name: 'Vaccinazioni' }).click();
  await page.locator('.voce').filter({ hasText: 'Vaccino antinfluenzale dimostrativo' }).waitFor();
  await shot(page, '47-vaccinazioni', true);
  // Le voci delle sezioni del Profilo del caso 476 (D309): la protesi dei dati dimostrativi, poi la
  // ricerca nella classificazione dei dispositivi medici (CND) del Ministero.
  await page.getByRole('button', { name: 'Protesi e impianti' }).click();
  await page.locator('.voce').filter({ hasText: 'Pacemaker bicamerale dimostrativo' }).waitFor();
  await page
    .getByRole('button', { name: 'Cerca il dispositivo nella classificazione CND' })
    .click();
  await page
    .getByLabel('Classificazione CND: parole del dispositivo o codice')
    .fill('protesi anca');
  await page.locator('.risultato').first().waitFor();
  // La cartella scorre dentro il suo riquadro: una finestra più alta per schede, modulo e risultati.
  await page.setViewportSize({ width: 1280, height: 1700 });
  await page
    .getByRole('heading', { level: 1, name: 'Voci cliniche' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '80-protesi-e-impianti');
  // I dati in codice (D310): la glicemia dei dati dimostrativi con il codice LOINC, poi la ricerca
  // nel dizionario LOINC del Ministero.
  await page.getByRole('button', { name: 'Esami di laboratorio', exact: true }).click();
  await page.locator('.voce').filter({ hasText: 'LOINC 2345-7' }).first().waitFor();
  await page.getByRole('button', { name: 'Cerca l’esame nel dizionario LOINC' }).click();
  await page
    .getByLabel('Dizionario LOINC del Ministero: parole in inglese o codice')
    .fill('glucose bld');
  await page.locator('.risultato').first().waitFor();
  await page
    .getByRole('heading', { level: 1, name: 'Voci cliniche' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '82-esame-con-loinc');
  // ICD-10-IM (D311): il problema codificato nell'elenco d'esempio, con i due codici ICD-9-CM della
  // tabella di transcodifica fra cui sceglie il medico.
  await page.getByRole('button', { name: 'Problemi e diagnosi', exact: true }).click();
  await page
    .getByRole('group', { name: 'Classificazione del codice' })
    .getByLabel('ICD-10-IM', { exact: true })
    .check();
  await page.getByLabel('Descrizione').fill('Diabete mellito di tipo 2');
  await page.getByRole('button', { name: 'Cerca il codice per descrizione' }).click();
  await page.getByLabel('Elenco ICD-10-IM: parole della diagnosi o codice').fill('diabete tipo 2');
  await page.getByRole('button', { name: 'Usa E11.9' }).click();
  await page.getByText(/collega E11.9 a 2 codici ICD-9-CM/).waitFor();
  await page
    .getByRole('heading', { level: 1, name: 'Voci cliniche' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '83-problema-in-icd10im');

  // Parametri dello studio (D312): unità proposta e limiti contro l'errore di battitura.
  await page.goto(`${base}/strumenti?sezione=elenchi&elenco=parametri`);
  const limits = page.getByRole('heading', { level: 3, name: 'Parametri: unità e limiti' });
  await limits.waitFor();
  await page.getByLabel('Peso: minimo (kg)').fill('0,3');
  await page.getByLabel('Peso: massimo (kg)').fill('400');
  await page.getByLabel('Altezza: massimo (cm)').fill('250');
  await page.getByRole('button', { name: 'Salva i parametri' }).click();
  await page.getByText('Parametri salvati.').waitFor();
  await limits.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -16));
  await shot(page, '84-parametri-dello-studio');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}/pazienti/${patientId}/farmaci`);
  await page
    .getByRole('heading', { level: 2, name: /Farmaci prescritti con un altro programma/ })
    .waitFor();
  await shot(page, '48-farmaci-prescritti-con-un-altro-programma', true);
  const ended = await db.execute<{ id: string }>(sql`
    select id from therapy where patient_id = ${patientId} and status = 'ended' limit 1`);
  if (ended.rows[0]) {
    await page.goto(`${base}/pazienti/${patientId}/terapie/${ended.rows[0].id}`);
    await page.getByText(/Terapia conclusa il/).waitFor();
    await shot(page, '49-terapia-conclusa');
  }

  // Tappa 14: le schede che vede solo l'amministratore, se si danno le sue credenziali.
  if (adminPassword) {
    // Dalla postazione dell'ambulatorio: «Questa postazione» mostra le sue preferenze di stampa.
    const admin = await firstLogin(browser, base, adminUser, adminPassword, 'Ambulatorio');
    // Una segreteria nuova (inventata): aspetta la conferma di un medico titolare (D179).
    await admin.page.goto(`${base}/strumenti?sezione=utenti`);
    const form = admin.page.getByRole('form', { name: 'Nuovo utente' });
    await form.getByLabel('Nome utente').fill('segreteria.pomeriggio');
    await form.getByLabel('Nome mostrato').fill('Segreteria del pomeriggio');
    await form.getByLabel('Segreteria', { exact: true }).check();
    await form.getByRole('button', { name: 'Crea l’utente' }).click();
    await admin.page.getByText('Utente creato: Segreteria del pomeriggio.').waitFor();
    for (const [sezione, title, name] of [
      ['utenti', 'Utenti e ruoli', '51-utenti-e-ruoli'],
      ['studio', 'Dati e impostazioni dello studio', '52-dati-dello-studio'],
      ['stampa', 'Postazioni dello studio', '53-postazioni-e-stampa'],
      ['servizio', 'Stato del servizio', '54-stato-del-servizio'],
    ] as const) {
      await admin.page.goto(`${base}/strumenti?sezione=${sezione}`);
      await admin.page.getByRole('heading', { level: 2, name: title }).waitFor();
      await shot(admin.page, name, true);
    }
    await admin.ctx.close();
    // Il medico titolare la trova fra gli utenti da confermare, con chi l'ha chiesta e quando.
    await page.goto(`${base}/strumenti?sezione=conferme`);
    await page
      .getByRole('table', { name: 'Utenti in attesa della conferma di un medico titolare' })
      .getByText('segreteria.pomeriggio')
      .waitFor();
    await shot(page, '55-utenti-da-confermare', true);
  } else console.log('  (schermate dell’amministratore saltate: manca la sua password)');

  // Tappa 16 (D188): un blocco inventato del conto della segreteria, con indirizzi di
  // documentazione (RFC 5737); il medico titolare vede l'avviso nella cornice e la pagina.
  const secretaries = await db.execute<{ id: string; studio_id: string }>(sql`
    select id, studio_id from app_user where 'secretary' = any(roles) order by username limit 1`);
  const secretary = secretaries.rows[0];
  if (secretary) {
    await db.execute(sql`
      insert into account_lock
        (studio_id, user_id, reason, failures, locked_at, locked_until, addresses, workstations)
      values (${secretary.studio_id}, ${secretary.id}, 'passwords', 50, now(),
        now() + interval '15 minutes', array['192.0.2.10', '192.0.2.11'], array['pc-fuori'])`);
    await page.goto(base);
    await page.getByRole('link', { name: 'Vedi i blocchi' }).waitFor();
    await shot(page, '56-avviso-dei-blocchi');
    await page.getByRole('link', { name: 'Vedi i blocchi' }).click();
    await page.getByRole('heading', { level: 1, name: 'Blocchi del conto' }).waitFor();
    await shot(page, '57-blocchi-del-conto', true);
    // Il medico li segna visti: l'avviso resta nella 56 e non torna nelle schermate dopo (D484).
    await page.getByRole('button', { name: 'Segna come visti' }).click();
    await page.getByText('Nessun blocco da vedere.').waitFor();
  }

  // Tappa 16 (D189): ripristino con SPID o CIE, senza sessione; la pagina di SPID è il simulatore.
  const doctors = await db.execute<{ fiscal_code: string }>(sql`
    select p.fiscal_code from app_user u join doctor_profile p on p.user_id = u.id
    where u.username = ${user}`);
  const anonymous = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    locale: 'it-IT',
  });
  const anon = settling(await anonymous.newPage());
  await anon.goto(`${base}/ripristino`);
  await anon.getByRole('heading', { level: 1, name: 'Ripristino con SPID o CIE' }).waitFor();
  await shot(anon, '58-ripristino-con-spid-o-cie');
  const fiscalCode = doctors.rows[0]?.fiscal_code;
  if (fiscalCode) {
    await anon.getByLabel('Nome utente').fill(user);
    await anon.getByLabel('Postazione').fill('Casa');
    await anon.getByRole('button', { name: 'Entra con SPID o CIE' }).click();
    await anon.getByLabel('Codice fiscale di chi entra').fill(fiscalCode);
    await anon.getByRole('button', { name: 'Entra con SPID (simulato)' }).click();
    await anon.getByText(/Riconosciuto con SPID/).waitFor();
    await shot(anon, '59-ripristino-password-nuova');
  }
  await anonymous.close();

  // Più cartelle aperte insieme (D68, D129): una scheda per paziente nella barra sotto il menu,
  // quella attiva in giallo; ogni scheda riporta all'ultima pagina vista di quel paziente.
  const others = await db.execute<{ id: string }>(sql`
    select id from patient where id <> ${patientId} order by last_name, first_name limit 4`);
  for (const { id } of others.rows) {
    await page.goto(`${base}/pazienti/${id}`);
    await page.getByRole('heading', { name: 'Problemi attivi' }).waitFor();
  }
  await page.goto(`${base}/pazienti/${patientId}`);
  await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
  const tabs = page.getByRole('navigation', { name: 'Cartelle aperte' }).getByRole('link');
  if ((await tabs.count()) < 5) throw new Error('Servono almeno cinque cartelle aperte');
  await shot(page, '35-cartelle-aperte');

  // Su tablet la barra delle cartelle scorre e tiene in vista quella attiva.
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto(`${base}/pazienti/${patientId}`);
  await page.getByRole('heading', { name: 'Terapia in corso' }).waitFor();
  await shot(page, '11-cartella-tablet');

  // In fondo, per non cambiare le schermate di prima: di nuovo lo schermo del computer.
  await page.setViewportSize({ width: 1280, height: 900 });
  // Anagrafe regionale (D197): un paziente dimostrativo con il diabete riceve dal simulatore
  // l'esenzione 013 (diabete mellito, allegato 8 del DPCM LEA); «Aggiorna» la porta nella cartella.
  const diabetic = (
    await db.execute<{ id: string; cf: string; ln: string; fn: string; bd: string }>(sql`
      select p.id, p.fiscal_code as cf, p.last_name as ln, p.first_name as fn,
        p.birth_date::text as bd
      from patient p
      join clinical_entry e on e.patient_id = p.id
      join problem_detail d on d.entry_id = e.id
      where d.icd_code like '250%' and e.status = 'active'
      order by p.last_name, p.first_name
      limit 1`)
  ).rows[0];
  if (!diabetic) throw new Error('Serve un paziente dimostrativo con il diabete');
  const diabeticRegistryId = registrySim.register({
    fiscalCode: diabetic.cf,
    lastName: diabetic.ln,
    firstName: diabetic.fn,
    birthDate: diabetic.bd,
    exemptions: [{ code: '013', prescriptionCode: null, validFrom: '2026-01-01', validTo: null }],
    choices: [],
  });
  await page.goto(`${base}/pazienti/${diabetic.id}/amministrazione#anagrafe`);
  const registryRegion = page.getByRole('region', { name: registrySection });
  await registryRegion.getByRole('button', { name: `Aggiorna ${registryNames.from}` }).click();
  await registryRegion.getByText(`Aggiornato ${registryNames.from}: 1 variazione.`).waitFor();
  await registryRegion.scrollIntoViewIfNeeded();
  await shot(page, '60-anagrafe-regionale-nei-dati-amministrativi');

  // D198: l'anagrafe manda un'anagrafica diversa (dati inventati): differenze da confermare.
  registrySim.setDemographics(diabeticRegistryId, {
    residenceStreet: 'Via dei Dati Inventati',
    residenceNumber: '12',
    asl: 'ASL dimostrativa nuova',
  });
  // La notifica dell'anagrafe basta di solito; la segreteria può anche premere «Aggiorna».
  const arrived = async () =>
    (
      await db.execute<{ ok: boolean }>(
        sql`select demographics is not null as ok from registry_link where patient_id = ${diabetic.id}`,
      )
    ).rows[0]?.ok === true;
  for (let i = 0; i < 100 && !(await arrived()); i++) await new Promise((r) => setTimeout(r, 50));
  console.log(`  notifica dell'anagrafe ${(await arrived()) ? 'arrivata' : 'non arrivata'}`);
  await page.goto(`${base}/pazienti/${diabetic.id}/amministrazione#anagrafe`);
  await registryRegion.getByRole('button', { name: `Aggiorna ${registryNames.from}` }).click();
  await registryRegion.getByText(updatedFrom).waitFor();
  const pending = registryRegion.getByRole('heading', {
    name: `Anagrafica diversa ${registryNames.in}, da confermare`,
  });
  await pending.waitFor();
  await pending.scrollIntoViewIfNeeded();
  await shot(page, '62-anagrafica-diversa-da-confermare');

  // Un altro paziente dimostrativo: l'anagrafe segnala il decesso, da confermare (in evidenza in Oggi).
  const other = (
    await db.execute<{ id: string; cf: string; ln: string; fn: string; bd: string }>(sql`
      select id, fiscal_code as cf, last_name as ln, first_name as fn, birth_date::text as bd
      from patient
      where id <> ${diabetic.id} and status = 'active'
      order by birth_date, last_name
      limit 1`)
  ).rows[0];
  if (!other) throw new Error('Serve un secondo paziente dimostrativo in carico');
  registrySim.register({
    fiscalCode: other.cf,
    lastName: other.ln,
    firstName: other.fn,
    birthDate: other.bd,
    exemptions: [],
    choices: [],
    demographics: {
      ...EMPTY_DEMOGRAPHICS,
      deceasedOn: studioDayFrom(new Date(), -2),
    },
  });
  await page.goto(`${base}/pazienti/${other.id}/amministrazione#anagrafe`);
  await registryRegion.getByRole('button', { name: `Aggiorna ${registryNames.from}` }).click();
  await registryRegion.getByText(`Aggiornato ${registryNames.from}: 1 variazione.`).waitFor();
  await page.goto(base);
  await page
    .getByRole('region', { name: `Variazioni ${registryNames.from}` })
    .getByText(/segnala il decesso/)
    .waitFor();
  await shot(page, '61-variazioni-dell-anagrafe-in-oggi', true);

  // D199: due assistiti inventati scelgono il medico dimostrativo nell'anagrafe, uno con una scelta
  // temporanea; la notifica li porta fra i nuovi assistiti nella pagina Oggi.
  const doctorCf = (
    await db.execute<{ cf: string }>(sql`
      select fiscal_code as cf from doctor_profile where regional_code = 'DEMO-0001'`)
  ).rows[0]!.cf;
  const today = studioDate(new Date());
  const newOnes = generatePatients({
    seed: 'schermate-nuovi-assistiti',
    count: 2,
    minAge: 18,
    referenceDate: DEMO_REFERENCE_DATE,
  });
  for (const [i, n] of newOnes.entries()) {
    const id = registrySim.register({
      fiscalCode: n.fiscalCode,
      lastName: n.lastName.toUpperCase(),
      firstName: n.firstName.toUpperCase(),
      birthDate: n.birthDate,
      exemptions: [],
      choices: [],
      demographics: {
        ...EMPTY_DEMOGRAPHICS,
        residenceTown: 'COMUNE DIMOSTRATIVO',
        asl: 'ASL DIMOSTRATIVA',
      },
    });
    registrySim.setChoice(id, {
      doctorFiscalCode: doctorCf,
      chosenOn: today,
      expiresOn: i === 1 ? studioDayFrom(new Date(), 120) : null,
      endedOn: null,
      endReason: null,
    });
  }
  const signalled = async () =>
    Number(
      (
        await db.execute<{ n: string }>(
          sql`select count(*)::text as n from registry_new_patient where status = 'da_registrare'`,
        )
      ).rows[0]!.n,
    );
  for (let i = 0; i < 100 && (await signalled()) < 2; i++)
    await new Promise((r) => setTimeout(r, 50));
  await page.goto(base);
  const newRegion = page.getByRole('region', { name: `Nuovi assistiti ${registryNames.in}` });
  await newRegion.getByRole('table', { name: 'Nuovi assistiti da registrare' }).waitFor();
  await newRegion.scrollIntoViewIfNeeded();
  await shot(page, '63-nuovi-assistiti-in-oggi');

  // D199: il paziente temporaneo si registra in un passo solo, con la scadenza della scelta.
  const [temporary] = generatePatients({
    seed: 'schermate-temporaneo',
    count: 1,
    minAge: 18,
    referenceDate: DEMO_REFERENCE_DATE,
  });
  await page.goto(`${base}/pazienti/nuovo`);
  await page.getByRole('heading', { level: 1, name: 'Nuovo paziente' }).waitFor();
  await page.getByLabel('Cognome').fill(temporary!.lastName);
  await page.getByLabel('Nome', { exact: true }).fill(temporary!.firstName);
  await page.getByLabel(temporary!.sex === 'M' ? 'Maschile' : 'Femminile').check();
  await page.getByLabel('Data di nascita').fill(temporary!.birthDate);
  await page.getByLabel('Codice catastale del luogo di nascita').fill(temporary!.birthPlace.code);
  await page.getByLabel('Codice fiscale').fill(temporary!.fiscalCode);
  await page.getByLabel('Temporaneo, con la scadenza della scelta').check();
  await page
    .getByLabel('Scadenza della scelta', { exact: true })
    .fill(studioDayFrom(new Date(), 180));
  await page.getByRole('group', { name: 'Stato' }).scrollIntoViewIfNeeded();
  await shot(page, '64-nuovo-paziente-temporaneo');

  // D199: confermato il decesso segnalato dall'anagrafe, la ricetta non si fa (R19).
  await page.goto(`${base}/pazienti/${other.id}/amministrazione#anagrafe`);
  await registryRegion.getByRole('button', { name: 'Conferma il decesso' }).click();
  await registryRegion.getByRole('button', { name: 'Sì, conferma il decesso' }).click();
  await registryRegion
    .getByText(/decesso/i)
    .first()
    .waitFor();
  await page.goto(`${base}/pazienti/${other.id}/ricetta`);
  await page.getByText(/la ricetta non si fa/).waitFor();
  await shot(page, '65-ricetta-paziente-deceduto');

  // D200: un secondo titolare dello studio, inventato e senza accesso, con il suo archivio. Un
  // paziente dimostrativo della Dott.ssa Marchi lo sceglie nell'anagrafe: il cambio è da decidere in Oggi.
  const colleague = (
    await db.execute<{ id: string; studio: string }>(sql`
      insert into app_user (studio_id, username, display_name, password_hash, roles)
      select a.studio_id, 'collega.dimostrativo', 'Dott. Paolo Serra', 'nessun accesso',
        array['owner_doctor']::user_role[]
      from archive a join doctor_profile d on d.user_id = a.owner_user_id
      where d.regional_code = 'DEMO-0001'
      returning id, studio_id as studio`)
  ).rows[0]!;
  const colleagueCf = buildFiscalCode({
    surname: 'Serra',
    name: 'Paolo',
    birthDate: '1972-02-02',
    sex: 'M',
    placeCode: 'X001',
  });
  await db.execute(sql`
    insert into doctor_profile (user_id, regional_code, asl, first_name, last_name, fiscal_code)
    values (${colleague.id}, 'DEMO-0003', 'ASL dimostrativa', 'Paolo', 'Serra', ${colleagueCf})`);
  await db.execute(sql`
    insert into archive (studio_id, owner_user_id, name)
    values (${colleague.studio}, ${colleague.id}, 'Archivio del Dott. Serra')`);
  const moving = (
    await db.execute<{ id: string; cf: string; ln: string; fn: string; bd: string }>(sql`
      select id, fiscal_code as cf, last_name as ln, first_name as fn, birth_date::text as bd
      from patient
      where id not in (${diabetic.id}, ${other.id}) and status = 'active'
      order by birth_date desc, last_name
      limit 1`)
  ).rows[0];
  if (!moving) throw new Error('Serve un terzo paziente dimostrativo in carico');
  const chosenOn = studioDayFrom(new Date(), -1);
  registrySim.register({
    fiscalCode: moving.cf,
    lastName: moving.ln,
    firstName: moving.fn,
    birthDate: moving.bd,
    exemptions: [],
    choices: [
      {
        doctorFiscalCode: doctorCf,
        chosenOn: '2015-01-01',
        expiresOn: null,
        endedOn: chosenOn,
        endReason: 'Scelta di un altro medico',
      },
      { doctorFiscalCode: colleagueCf, chosenOn, expiresOn: null, endedOn: null, endReason: null },
    ],
  });
  await page.goto(`${base}/pazienti/${moving.id}/amministrazione#anagrafe`);
  await registryRegion.getByRole('button', { name: `Aggiorna ${registryNames.from}` }).click();
  await registryRegion.getByText(updatedFrom).waitFor();
  await page.goto(base);
  const changesRegion = page.getByRole('region', { name: 'Cambi di medico nello studio' });
  await changesRegion.getByRole('table', { name: 'Pazienti da spostare' }).waitFor();
  await changesRegion.scrollIntoViewIfNeeded();
  await shot(page, '66-cambio-di-medico-in-oggi');

  // D201: i riepiloghi dell'archivio, dall'inizio dell'anno a oggi.
  const thisDay = studioDate(new Date());
  await page.goto(`${base}/archivio/riepiloghi?dal=${thisDay.slice(0, 4)}-01-01&al=${thisDay}`);
  await page.getByRole('table', { name: 'Ricette fatte nell’archivio, per tipo' }).waitFor();
  await shot(page, '67-riepiloghi', true);

  // D291: i contatti per il SIAP di oggi, proposti dagli atti del medico.
  await page.goto(`${base}/archivio/contatti-siap?dal=${thisDay}&al=${thisDay}`);
  await page.getByRole('heading', { level: 1, name: 'Contatti per il SIAP' }).waitFor();
  await page.getByText(/^Dal .*: \d+ contatt/).waitFor();
  await shot(page, '79-contatti-siap', true);

  // D202: la ricerca con la carenza e gli equivalenti. Per la documentazione, non per il sito: la
  // carenza è di una confezione, che porta il nome della ditta (D149).
  await page.goto(`${base}/banche-dati`);
  await page.getByLabel('Nome commerciale, principio attivo, codice AIC o ATC').fill('amlodipina');
  const tevaResult = page.locator('.risultato').filter({ hasText: 'AMLODIPINA TEVA ITALIA' });
  await tevaResult.getByText(/^Farmaco carente:/).waitFor();
  const docResult = page.locator('.risultato').filter({ hasText: 'AMLODIPINA DOC GENERICI' });
  await docResult.getByRole('button', { name: 'Mostra gli equivalenti' }).click();
  await docResult
    .getByRole('table', { name: 'Medicinali dello stesso gruppo di equivalenza' })
    .waitFor();
  await shot(page, '68-farmaco-carente-ed-equivalenti', true);

  // D202: un iperteso dimostrativo prende l'amlodipina in quella confezione; in Oggi il farmaco
  // carente è fra le cose da fare, con il paziente.
  const amlodipine = (
    await db.execute<{ id: string }>(sql`
      select t.id from therapy t join patient p on p.id = t.patient_id
      where t.active_ingredient = 'AMLODIPINA' and t.status = 'active'
      order by p.last_name, p.first_name limit 1`)
  ).rows[0];
  if (!amlodipine) throw new Error('Serve una terapia dimostrativa con l’amlodipina');
  const me = (
    await db.execute<{ id: string }>(sql`select id from app_user where username = ${user}`)
  ).rows[0]!;
  await withActor(db, me.id, (tx) =>
    tx.execute(sql`
      update therapy set drug_aic = '038548032', by_active_ingredient = false,
        drug_name = 'AMLODIPINA TEVA ITALIA 5 MG COMPRESSE- 28 COMPRESSE IN BLISTER PVC/PVDC/AL'
      where id = ${amlodipine.id}`),
  );
  await page.goto(base);
  const shortHeading = page.getByRole('heading', { name: 'Farmaci in terapia carenti' });
  await shortHeading.waitFor();
  // La sezione è in fondo a «Da fare»: in alto nella schermata, con un po' di quello che c'è sopra.
  await shortHeading.evaluate((el) => {
    el.scrollIntoView({ block: 'start' });
    window.scrollBy(0, -320);
  });
  await shot(page, '69-farmaci-carenti-in-oggi');

  // D205: lo stesso paziente prende anche la ranitidina, in una confezione che l'anagrafica AIFA
  // d'esempio dà «Sospesa» (riga vera del 20/11/2026); in Oggi la variazione è fra le cose da fare.
  // Per la documentazione, non per il sito: la confezione porta il nome della ditta (D149).
  await withActor(db, me.id, (tx) =>
    tx.execute(sql`
      insert into therapy (patient_id, drug_aic, drug_name, active_ingredient, atc, kind, start_on,
        created_by)
      select patient_id, '034471021',
        'RANITIDINA DOC GENERICI 300 MG COMPRESSE RIVESTITE CON FILM- 20 COMPRESSE',
        'RANITIDINA CLORIDRATO', 'A02BA02', 'chronic', start_on, ${me.id}
      from therapy where id = ${amlodipine.id}`),
  );
  await page.goto(base);
  const changesHeading = page.getByRole('heading', {
    name: 'Variazioni AIFA sui farmaci in terapia',
  });
  await changesHeading.waitFor();
  await changesHeading.evaluate((el) => {
    el.scrollIntoView({ block: 'start' });
    window.scrollBy(0, -120);
  });
  await shot(page, '70-variazioni-aifa-in-oggi');

  // D206: i registri e i piani terapeutici AIFA nei dati del farmaco (righe vere dell'elenco).
  await page.goto(`${base}/banche-dati`);
  await page.getByLabel('Nome commerciale, principio attivo, codice AIC o ATC').fill('entresto');
  await page
    .locator('.risultato')
    .filter({ hasText: 'ENTRESTO' })
    .getByRole('link', { name: 'scheda di ENTRESTO sul sito di AIFA' })
    .waitFor();
  await shot(page, '71-registri-aifa', true);

  // D212: prestazioni aggiuntive del mese scorso per due pazienti dimostrativi dell'archivio del
  // medico, registrate dalla cartella; la distinta del mese è pronta da controllare e mandare.
  const [yearNow, monthNow] = studioDate(new Date()).split('-').map(Number) as [number, number];
  const ppipMonth =
    monthNow === 1 ? `${yearNow - 1}-12` : `${yearNow}-${String(monthNow - 1).padStart(2, '0')}`;
  const ppipPatients = (
    await db.execute<{ id: string }>(sql`
      select p.id from patient p join archive a on a.id = p.archive_id
      where a.owner_user_id = ${me.id} and p.status = 'active' and p.deceased_on is null
      order by p.last_name, p.first_name limit 2`)
  ).rows;
  if (ppipPatients.length < 2) throw new Error('Servono due pazienti dimostrativi attivi');
  const ppipRows = [
    { patient: ppipPatients[1]!.id, day: '06', code: 'A1', quantity: '1', home: false },
    { patient: ppipPatients[1]!.id, day: '07', code: 'A2', quantity: '1', home: false },
    { patient: ppipPatients[0]!.id, day: '12', code: 'B2', quantity: '5', home: true },
    { patient: ppipPatients[0]!.id, day: '19', code: 'A4', quantity: '1', home: true },
  ];
  for (const r of ppipRows) {
    await page.goto(`${base}/pazienti/${r.patient}/prestazioni-aggiuntive`);
    await page.getByLabel('Data dell’esecuzione').fill(`${ppipMonth}-${r.day}`);
    await page.getByLabel('Prestazione', { exact: true }).selectOption(r.code);
    if (r.code.startsWith('B')) {
      await page
        .getByLabel(/^Estremi dell’autorizzazione/)
        .fill('Distretto di prova, autorizzazione n. 12');
    }
    await page.getByLabel('Quantità').fill(r.quantity);
    if (r.home) await page.getByLabel('A domicilio').check();
    await page.getByRole('button', { name: 'Registra la prestazione' }).click();
    await page.getByText('Prestazione registrata.').waitFor();
  }
  // In cartella: una vaccinazione della campagna in corso di registrazione, con la nota della voce.
  await page.getByLabel('Prestazione', { exact: true }).selectOption('B4');
  await page.getByText(/^Eseguibili con autorizzazione complessiva/).waitFor();
  await shot(page, '72-prestazioni-aggiuntive-in-cartella', true);
  await page.goto(`${base}/archivio/prestazioni-aggiuntive?mese=${ppipMonth}`);
  await page.getByRole('table', { name: /, una riga per prestazione$/ }).waitFor();
  await shot(page, '73-distinta-prestazioni-aggiuntive', true);

  // Certificato di infortunio all'INAIL (D318): un paziente dimostrativo in età da lavoro, nato in
  // un comune immaginario delle banche dati d'esempio; il modulo con i comuni delle tabelle
  // dell'INAIL, la scheda con il file per l'INAIL e la pagina dei certificati da inviare.
  const injured = (
    await db.execute<{ id: string }>(sql`
      select p.id from patient p join archive a on a.id = p.archive_id
      where a.owner_user_id = ${me.id} and p.status = 'active' and p.deceased_on is null
        and p.birth_date between '1966-01-01' and '1996-12-31'
      order by p.last_name, p.first_name limit 1`)
  ).rows[0]!.id;
  await page.goto(`${base}/pazienti/${injured}/infortuni`);
  await page.getByRole('button', { name: 'Nuovo certificato di infortunio' }).click();
  const injury = page.getByRole('form', { name: /^Certificato \d+ · primo$/ });
  await injury.waitFor();
  const injuryId = /^Certificato (\d+)/.exec(
    (await injury.getByRole('heading', { level: 2 }).innerText()).trim(),
  )![1]!;
  const pickTown = async (scope: typeof injury, label: string, town: string) => {
    if (!(await scope.getByLabel(`${label}: nome del comune`).count()))
      await scope.getByRole('button', { name: `Cambia ${label.toLowerCase()}` }).click();
    await scope.getByLabel(`${label}: nome del comune`).fill(town.slice(0, 5).toLowerCase());
    await scope.getByRole('button', { name: `Usa ${town}` }).click();
  };
  const injuryDay = studioDate(new Date());
  await pickTown(injury, 'Comune della visita', 'TORINO');
  const injuryEvent = injury.getByRole('group', { name: 'Evento, come dichiarato dal lavoratore' });
  await injuryEvent.getByLabel('Data dell’evento').fill(injuryDay);
  await injuryEvent.getByLabel('Ora dell’evento').fill('10:30');
  await injuryEvent.getByLabel('Luogo dell’evento', { exact: true }).fill('Magazzino');
  await pickTown(injuryEvent, 'Comune dell’evento', 'TORINO');
  await injuryEvent
    .getByLabel('Cause e circostanze')
    .fill('Caduta da una scala durante lo scarico della merce');
  const injuryHealth = injury.getByRole('group', { name: 'Dati sanitari' });
  await injuryHealth
    .getByLabel('Esame obiettivo')
    .fill('Tumefazione e dolore alla mobilizzazione della caviglia destra');
  await injuryHealth.getByLabel('Diagnosi').fill('Distorsione della caviglia destra');
  await injuryHealth.getByLabel('Periodo').check();
  await injuryHealth
    .getByLabel('Fine della prognosi')
    .fill(
      new Date(Date.parse(`${injuryDay}T12:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10),
    );
  const injuryWorker = injury.getByRole('group', { name: 'Lavoratore', exact: true });
  await injuryWorker.getByLabel('Cittadinanza: nome o codice').fill('ital');
  await injuryWorker.getByRole('button', { name: 'Usa ITALIANA' }).click();
  const injuryHome = injuryWorker.getByRole('group', { name: 'Residenza', exact: true });
  await pickTown(injuryHome, 'Comune di residenza', 'TORINO');
  await injuryHome.locator('select[id$="-cap"]').waitFor();
  await injuryHome.getByLabel('CAP').selectOption('10121');
  await injury.getByRole('button', { name: 'Salva e controlla' }).click();
  await injury
    .getByText('Salvato. Nessun problema nei controlli: si può mettere nel file per l’INAIL.')
    .waitFor();
  await injury.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '91-certificato-di-infortunio');
  await injuryHome.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '92-infortunio-lavoratore-e-residenza');
  await injury.getByRole('button', { name: 'Salva e chiudi' }).click();
  const injuryCard = page.locator('.scheda-certificato').filter({
    has: page.getByRole('heading', { name: new RegExp(`identificativo ${injuryId}$`) }),
  });
  await injuryCard.getByRole('button', { name: 'Prepara il file per l’INAIL' }).click();
  await injuryCard.getByText('Nel file per l’INAIL', { exact: true }).waitFor();
  await injuryCard.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '93-certificato-di-infortunio-nel-file');
  const injuryPage = page.url();
  await page.goto(`${base}/archivio/infortuni`);
  await page
    .getByRole('heading', { level: 1, name: 'Certificati di infortunio da inviare' })
    .waitFor();
  await shot(page, '94-certificati-di-infortunio-da-inviare', true);
  // D319: la sessione con l'INAIL del simulatore e il certificato mandato dal programma.
  await page.goto(injuryPage);
  const inailPanel = page.getByRole('region', { name: 'Invio dal programma all’INAIL' });
  await inailPanel.getByRole('button', { name: 'Chiedi il codice per l’INAIL' }).click();
  await inailPanel.getByRole('button', { name: 'Apri la sessione' }).waitFor();
  await inailPanel.getByRole('button', { name: 'Apri la sessione' }).click();
  await inailPanel.getByText('Sessione aperta').waitFor();
  await inailPanel.getByLabel(/convenzionato con il Servizio sanitario$/).check();
  await inailPanel.getByText(/Profilo: regione/).waitFor();
  await inailPanel.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '95-sessione-con-l-inail');
  await injuryCard.getByRole('button', { name: 'Riapri per correggere' }).click();
  await injuryCard.getByText('Bozza', { exact: true }).waitFor();
  await injuryCard.getByRole('button', { name: 'Invia all’INAIL' }).click();
  await injuryCard.getByText(/^Inviato all’INAIL: protocollo/).waitFor();
  await injuryCard.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '96-certificato-di-infortunio-inviato-dal-programma');

  // Certificato di malattia professionale (D320): l'elenco dell'art. 139 copiato con chi lo ha
  // controllato, come nelle prove (nella dimostrazione è la copia «da controllare»); il modulo con
  // la malattia scelta dall'elenco, poi la scheda con il numero dell'INAIL e la denuncia.
  await importOccupationalDiseaseList(db, work);
  await page.goto(`${base}/pazienti/${injured}/malattie-professionali`);
  await page.getByRole('button', { name: 'Nuovo certificato di malattia professionale' }).click();
  const occupational = page.getByRole('form', {
    name: 'Certificato di malattia professionale · primo',
  });
  await occupational.waitFor();
  await pickTown(occupational, 'Comune del rilascio', 'TORINO');
  const occupationalWorker = occupational.getByRole('group', { name: 'Lavoratore', exact: true });
  await occupationalWorker.getByLabel('Cittadinanza: nome o codice').fill('ital');
  await occupationalWorker.getByRole('button', { name: 'Usa ITALIANA' }).click();
  const occupationalHome = occupationalWorker.getByRole('group', {
    name: 'Residenza',
    exact: true,
  });
  await pickTown(occupationalHome, 'Comune di residenza', 'TORINO');
  await occupationalHome.locator('select[id$="-cap"]').waitFor();
  await occupationalHome.getByLabel('CAP').selectOption('10121');
  const employer = occupational.getByRole('group', { name: 'Ultimo o attuale datore di lavoro' });
  await employer.getByLabel('Cognome e nome o ragione sociale').fill('Officina meccanica');
  await employer.getByLabel('Dal').fill('2001-03-01');
  await pickTown(employer, 'Comune della sede', 'TORINO');
  await employer.getByLabel('Settore lavorativo').selectOption('industria');
  await employer.getByLabel('Sotto-settore').fill('Fabbricazione di prodotti in metallo');
  await employer.getByLabel('Attività lavorativa o mansione').fill('Saldatore');
  const occupationalDisease = occupational.getByRole('group', { name: 'Malattia professionale' });
  await occupationalDisease.getByLabel('Cerca nell’elenco dell’art. 139').fill('rumore');
  await occupationalDisease.getByRole('button', { name: 'Cerca' }).click();
  await occupationalDisease
    .getByRole('listitem')
    .filter({ hasText: 'IPOACUSIA PERCETTIVA BILATERALE' })
    .getByRole('button', { name: 'Aggiungi al certificato' })
    .click();
  await occupationalDisease.getByRole('group', { name: /^Malattia 1 · Lista I/ }).waitFor();
  await occupational.getByLabel('Senza prognosi').check();
  await occupational
    .getByLabel('Esame obiettivo, con particolare riferimento alla malattia')
    .fill('Esame audiometrico con deficit percettivo bilaterale');
  await occupational.getByRole('button', { name: 'Salva e controlla' }).click();
  await occupational
    .getByText(
      'Salvato. Nessun problema nei controlli: si può compilare sul servizio online dell’INAIL con la scheda.',
    )
    .waitFor();
  await occupationalDisease.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '97-certificato-di-malattia-professionale');
  await occupational.getByRole('button', { name: 'Salva e chiudi' }).click();
  const occupationalCard = page
    .locator('.scheda-certificato')
    .filter({ hasText: 'IPOACUSIA PERCETTIVA BILATERALE' });
  await occupationalCard.getByLabel('Numero del certificato').fill('1234567');
  await occupationalCard.getByLabel('Inviato il').fill(injuryDay);
  await occupationalCard.getByRole('button', { name: 'Segna il numero' }).click();
  await occupationalCard
    .getByText('Registrato: il certificato è inviato all’INAIL e non si modifica più.')
    .waitFor();
  await occupationalCard.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '98-malattia-professionale-numero-e-denuncia');

  // Il Mod. 500 dell'INAIL fra i modelli (D321): si stampa sul modulo dell'ente; «quali» con «SI».
  const daysAgo = (days: number) =>
    new Date(Date.parse(`${injuryDay}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  await page.goto(`${base}/pazienti/${injured}/certificati-modelli`);
  await page.getByRole('heading', { level: 1, name: 'Altri certificati' }).waitFor();
  await page.getByLabel('Modello').selectOption('mod-500-medico');
  await page
    .getByRole('group', { name: /^Prestazione/ })
    .getByLabel('Rendita diretta')
    .check();
  await page.getByLabel('Infortunio avvenuto il').fill(daysAgo(150));
  await page.getByLabel('Data della prima visita').fill(daysAgo(150));
  await page
    .getByLabel('Struttura dove è stata effettuata la prima visita')
    .fill('Pronto soccorso dell’ospedale');
  await page.getByLabel('Data della guarigione clinica').fill(daysAgo(20));
  await page
    .getByLabel('Esame obiettivo e diagnosi')
    .fill('Esiti di frattura scomposta del polso destro trattata chirurgicamente.');
  await page
    .getByLabel('Descrizione dei postumi invalidanti conseguenti all’evento')
    .fill('Limitazione della flesso-estensione del polso destro.');
  await page.getByLabel('Valutazione medico legale dei postumi (%)').fill('16 per cento');
  await page
    .getByRole('group', { name: /^Sono presenti esiti di altre lesioni/ })
    .getByLabel('SI', { exact: true })
    .check();
  await page
    .getByLabel('Quali esiti di altre lesioni o patologie pregresse')
    .fill('Distorsione della caviglia sinistra');
  await page
    .getByRole('group', { name: /^Invalidità riconosciute/ })
    .getByLabel('NO', { exact: true })
    .check();
  // Dalla domanda sugli esiti: «quali» dopo «SI» e le menomazioni in colonna, con «Nessuna scelta».
  await page
    .getByRole('group', { name: /^Sono presenti esiti di altre lesioni/ })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '99-mod-500-medico');

  // Le schermate chieste per il sito di SCRIPT il 12/12/2026: chat, referto da analizzare, esame
  // con l'andamento, richiesta dall'app preparata con l'IA. Pazienti adulti e inventati, terapie per
  // principio attivo, nessun invio mostrato come fatto (D149).
  const staff = (
    await db.execute<{ id: string; studio: string; name: string; username: string }>(sql`
      select id, studio_id as studio, display_name as name, username from app_user
      where username in (${user}, 'segreteria')`)
  ).rows;
  const doctorRow = staff.find((u) => u.username === user)!;
  const secretaryRow = staff.find((u) => u.username === 'segreteria')!;
  // I colleghi scrivono con il servizio della chat, come dalle loro postazioni.
  const actorOf = (
    u: { id: string; studio: string; name: string },
    roles: Actor['roles'],
  ): Actor => ({
    userId: u.id,
    studioId: u.studio,
    roles,
    displayName: u.name,
    sessionId: randomUUID(),
    workstation: 'Studio',
    mustChangePassword: false,
  });
  const say = (who: Actor, conversation: string, testo: string) =>
    app.chatService.send(who, conversation, { testo, allegati: [] });
  // Pazienti adulti dell'archivio del medico, con le terapie tutte per principio attivo.
  const adultOfMine = sql`p.status = 'active' and p.birth_date < '1980-01-01'
    and p.archive_id in (select a.id from archive a where a.owner_user_id = ${doctorRow.id})
    and not exists (select 1 from therapy t where t.patient_id = p.id and t.end_on is null
      and (t.active_ingredient is null or t.drug_name not like t.active_ingredient || '%'))`;
  const asker = (
    await db.execute<{ id: string; ln: string; fn: string }>(sql`
      select p.id, p.last_name as ln, p.first_name as fn from patient p
      where ${adultOfMine}
        and exists (select 1 from therapy t where t.patient_id = p.id and t.end_on is null
          and t.active_ingredient = 'METFORMINA' and not t.reserved)
        and exists (select 1 from therapy t where t.patient_id = p.id and t.end_on is null
          and t.active_ingredient = 'AMLODIPINA' and not t.reserved)
        and not exists (select 1 from patient_request r where r.patient_id = p.id)
      order by p.birth_date desc, p.last_name limit 1`)
  ).rows[0];
  if (!asker) throw new Error('Serve un paziente dimostrativo con metformina e amlodipina');
  const examined = (
    await db.execute<{ id: string; ln: string; fn: string; cf: string }>(sql`
      select p.id, p.last_name as ln, p.first_name as fn, p.fiscal_code as cf from patient p
      where ${adultOfMine} and p.id <> ${asker.id}
        and not exists (select 1 from clinical_entry e
          where e.patient_id = p.id and e.kind = 'lab_result')
      order by p.birth_date desc, p.last_name limit 1`)
  ).rows[0];
  if (!examined) throw new Error('Serve un paziente dimostrativo adulto senza esami');

  // La chat dello studio (D479): la segreteria scrive al medico, che risponde dalla finestra
  // piccola sopra l'Agenda e menziona il paziente con «Menziona un paziente».
  const secretaryActor = actorOf(secretaryRow, ['secretary']);
  const direct = await app.chatService.openDirect(secretaryActor, {
    ambito: 'studio',
    utenteId: doctorRow.id,
  });
  await say(
    secretaryActor,
    direct,
    'Buongiorno dottoressa, è arrivato il referto di un’ecografia: lo allego alla cartella?',
  );
  // Sotto la chat l'Agenda del giorno. Oggi, a fine giro, ha i servizi che nominano la regione e,
  // fra le cose da fare, gli invii e i nomi delle ditte delle scene di prima.
  await page.goto(`${base}/agenda`);
  // Le scene di prima lasciano le cartelle aperte, che qui non servono: stanno nella memoria
  // della scheda del browser, e si tolgono.
  await page.evaluate(() => sessionStorage.removeItem('cartelle-aperte'));
  await page.reload();
  await page.getByRole('heading', { level: 1, name: 'Agenda' }).waitFor();
  // Il fuoco resta nel campo del messaggio: fuori, la schermata non ha il riquadro del fuoco.
  const unfocus = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const dock = page.getByRole('region', { name: 'Chat', exact: true });
  await dock.getByRole('button', { name: 'Chat, 1 messaggio non letto' }).click();
  await dock.locator('.chat-voce').filter({ hasText: secretaryRow.name }).click();
  await dock.getByRole('log', { name: `Messaggi di ${secretaryRow.name}` }).waitFor();
  await dock.getByRole('button', { name: 'Menziona un paziente' }).click();
  await dock.getByLabel('Cerca il paziente: cognome, nome o codice fiscale').fill(examined.ln);
  await dock.getByRole('button', { name: 'Cerca', exact: true }).click();
  await dock
    .getByRole('button', { name: new RegExp(`^${examined.ln} ${examined.fn}, nato/a il`) })
    .click();
  // Corto, perché nella finestra piccola il messaggio si legga intero con il paziente.
  await dock
    .getByRole('textbox', { name: 'Messaggio', exact: true })
    .fill('Sì, lo lasci da analizzare.');
  await dock.getByRole('button', { name: 'Invia', exact: true }).click();
  await dock.locator('.chat-paziente').waitFor();
  await unfocus();
  await shot(page, '100-chat-dello-studio');
  await dock.getByRole('button', { name: 'Ingrandisci la chat' }).click();
  await unfocus();
  await shot(page, '101-chat-ingrandita');
  await dock.getByRole('button', { name: 'Rimpicciolisci la chat' }).click();
  // Ridotta, la chat è il pulsante tondo con il numero dei non letti.
  await dock.getByRole('button', { name: 'Riduci la chat' }).click();
  await say(secretaryActor, direct, 'Fatto: è nella cartella, da analizzare.');
  await say(secretaryActor, direct, 'Gli fisso anche un controllo per la prossima settimana?');
  await dock
    .getByRole('button', { name: 'Chat, 2 messaggi non letti' })
    .waitFor({ timeout: 60_000 });
  await shot(page, '106-chat-ridotta-con-i-non-letti');

  // La chat dell'AFT (D479): solo i medici che hanno aderito, con l'avviso sui dati dei pazienti.
  // Due medici inventati di un altro studio dell'AFT dimostrativa, senza accesso.
  const aftId = (
    await db.execute<{ id: string }>(sql`
      select aft_id as id from aft_member
      where user_id = ${doctorRow.id} and joined_at is not null and left_at is null limit 1`)
  ).rows[0]?.id;
  if (!aftId) throw new Error('Serve l’AFT dimostrativa (schermata 39)');
  const otherStudio = (
    await db.execute<{ id: string }>(sql`
      insert into studio (name) values ('Studio medico associato dimostrativo') returning id`)
  ).rows[0]!.id;
  const aftDoctors: Actor[] = [];
  for (const d of [
    { title: 'Dott.ssa', first: 'Chiara', last: 'Valli', sex: 'F', born: '1978-05-14' },
    { title: 'Dott.', first: 'Franco', last: 'Ruggeri', sex: 'M', born: '1969-09-03' },
  ] as const) {
    const name = `${d.title} ${d.first} ${d.last}`;
    const id = (
      await db.execute<{ id: string }>(sql`
        insert into app_user (studio_id, username, display_name, password_hash, roles)
        values (${otherStudio}, ${`${d.last.toLowerCase()}.dimostrativo`}, ${name},
          'nessun accesso', array['owner_doctor']::user_role[])
        returning id`)
    ).rows[0]!.id;
    const cf = buildFiscalCode({
      surname: d.last,
      name: d.first,
      birthDate: d.born,
      sex: d.sex,
      placeCode: 'X001',
    });
    await db.execute(sql`
      insert into doctor_profile (user_id, regional_code, asl, first_name, last_name, fiscal_code)
      values (${id}, ${`DEMO-${d.last.toUpperCase()}`}, 'ASL dimostrativa', ${d.first},
        ${d.last}, ${cf})`);
    await withActor(db, doctorRow.id, (tx) =>
      tx.execute(sql`
        insert into aft_member (aft_id, user_id, invited_by, invited_at, joined_at, sharing)
        values (${aftId}, ${id}, ${doctorRow.id}, now(), now(), false)`),
    );
    aftDoctors.push(actorOf({ id, studio: otherStudio, name }, ['owner_doctor']));
  }
  const aftAll = (await app.chatService.state(aftDoctors[0]!)).conversazioni.find(
    (c) => c.ambito === 'aft',
  )!.id;
  await say(
    aftDoctors[0]!,
    aftAll,
    'Buongiorno a tutti. La riunione dell’AFT è giovedì alle 14: all’ordine del giorno la campagna antinfluenzale.',
  );
  await say(
    aftDoctors[1]!,
    aftAll,
    'Ci sarò. Porto il calendario delle sedute di vaccinazione del mio studio.',
  );
  await dock
    .getByRole('button', { name: /^Chat, \d+ messaggi non letti$/ })
    .click({ timeout: 60_000 });
  await dock.getByRole('button', { name: 'Tutte le conversazioni' }).click();
  await dock.locator('.chat-voce').filter({ hasText: 'Tutta l’AFT' }).click();
  await dock.getByRole('log', { name: 'Messaggi di Tutta l’AFT' }).waitFor();
  const aftReply = 'Ci sarò anch’io, con i numeri della campagna del mio studio.';
  await dock.getByRole('textbox', { name: 'Messaggio', exact: true }).fill(aftReply);
  await dock.getByRole('button', { name: 'Invia', exact: true }).click();
  await dock.getByText(aftReply).waitFor();
  // Ingrandita, perché l'avviso sui dati dei pazienti, in testa alla conversazione, si veda.
  await dock.getByRole('button', { name: 'Ingrandisci la chat' }).click();
  await unfocus();
  await shot(page, '102-chat-dell-aft');
  await dock.getByRole('button', { name: 'Rimpicciolisci la chat' }).click();
  await dock.getByRole('button', { name: 'Riduci la chat' }).click();

  // Il referto da analizzare (D472, D475, D476): un referto arrivato per posta elettronica si
  // allega alla scheda della prestazione. Prima di allegarlo si sceglie che cosa resta da fare;
  // accanto, le frasi del refertante con le parole scritte dal medico titolare in Strumenti.
  const words = await page.request.put(`${base}/api/studio/frasi-refertante`, {
    data: { parole: ['si consiglia', 'da rivalutare'] },
  });
  if (!words.ok()) throw new Error(`Parole del refertante: ${await words.text()}`);
  const scanDay = studioDayFrom(new Date(), -1).split('-').reverse().join('/');
  const reportPdf = await (async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const sheet = doc.addPage([595, 842]);
    const lines: [string, boolean][] = [
      ['Poliambulatorio dimostrativo - Servizio di ecografia', true],
      [`Paziente: ${examined.ln} ${examined.fn} - Codice fiscale: ${examined.cf}`, false],
      [`Data dell'esame: ${scanDay}`, false],
      ['', false],
      ["ECOGRAFIA DELL'ADDOME SUPERIORE", true],
      ['Fegato di dimensioni regolari, a margini regolari ed ecostruttura omogenea.', false],
      ['Colecisti distesa, a pareti sottili, senza immagini di calcoli.', false],
      ['Vie biliari intra ed extraepatiche non dilatate.', false],
      ['Pancreas, per quanto visibile, nei limiti. Milza di dimensioni regolari.', false],
      ['Al polo superiore del rene destro piccola cisti semplice di 12 mm.', false],
      ['Conclusioni: cisti renale semplice, da rivalutare nel tempo.', false],
      ['Si consiglia controllo ecografico fra dodici mesi.', false],
      ['', false],
      ['Il medico refertante (documento firmato digitalmente)', false],
    ];
    lines.forEach(([text, strong], i) =>
      sheet.drawText(text, { x: 50, y: 780 - i * 20, size: 11, font: strong ? bold : font }),
    );
    return Buffer.from(await doc.save());
  })();
  // Il referto si allega a una prestazione prescritta: l'ecografia, prescritta con il programma di
  // prima dello studio (D176), senza un invio simulato. Codice e nome della prestazione come nel
  // manuale RAO di AGENAS (packages/reference/data/rao).
  await withActor(db, doctorRow.id, (tx) =>
    tx.execute(sql`
      insert into historical_prescription (patient_id, archive_id, kind, prescribed_on,
        service_code, service_description, source_program, recorded_by)
      select p.id, p.archive_id, 'prestazione', ${studioDayFrom(new Date(), -40)}, '88.74.1',
        'ECOGRAFIA DELL''ADDOME SUPERIORE', 'Programma di prima dello studio', ${doctorRow.id}
      from patient p where p.id = ${examined.id}`),
  );
  await page.goto(
    `${base}/pazienti/${examined.id}/prestazioni?prestazione=88.74.1&descrizione=${encodeURIComponent("ECOGRAFIA DELL'ADDOME SUPERIORE")}`,
  );
  await page.getByRole('heading', { level: 2, name: 'Allegati' }).waitFor();
  await page.getByLabel('Aggiungi un file').setInputFiles({
    name: 'referto-ecografia.pdf',
    mimeType: 'application/pdf',
    buffer: reportPdf,
  });
  const toAttach = page.getByRole('group', { name: 'File da allegare' });
  const phrases = 'Frasi del refertante in «referto-ecografia.pdf»';
  await toAttach.getByRole('button', { name: phrases }).click();
  await toAttach.getByRole('region', { name: phrases }).waitFor({ timeout: 60_000 });
  await toAttach.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, '103-referto-da-analizzare');

  // Un esame con l'andamento e solo l'intervallo del laboratorio (D368, D369, D478): nessuna scheda
  // di linea guida; l'ultimo valore è fuori dall'intervallo del referto.
  for (const s of [
    { daysAgo: 540, tsh: '2,10', creatinina: '0,82', potassio: '4,1' },
    { daysAgo: 300, tsh: '3,05', creatinina: '0,86', potassio: '4,4' },
    { daysAgo: 20, tsh: '5,60', creatinina: '0,84', potassio: '4,3' },
  ]) {
    const res = await page.request.post(`${base}/api/pazienti/${examined.id}/esami`, {
      data: {
        data: studioDayFrom(new Date(), -s.daysAgo),
        risultati: [
          {
            esame: 'Tireotropina (TSH)',
            valore: s.tsh,
            unita: 'mUI/l',
            minimo: '0,27',
            massimo: '4,20',
          },
          {
            esame: 'Creatinina',
            valore: s.creatinina,
            unita: 'mg/dl',
            minimo: '0,50',
            massimo: '1,10',
          },
          { esame: 'Potassio', valore: s.potassio, unita: 'mmol/l', minimo: '3,5', massimo: '5,1' },
        ],
      },
    });
    if (!res.ok()) throw new Error(`Esami dimostrativi: ${await res.text()}`);
  }
  await page.goto(`${base}/pazienti/${examined.id}/esami`);
  const timeline = page.getByRole('heading', { level: 2, name: 'Esami nel tempo' });
  await timeline.waitFor();
  await timeline.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, '107-esami-nel-tempo');
  await page.locator('.esame-scheda').filter({ hasText: 'Tireotropina' }).click();
  const tsh = page.getByRole('heading', { level: 3, name: /^Tireotropina/ });
  await tsh.waitFor();
  // La pagina del paziente scorre dentro il suo riquadro: scrollIntoView, non window.scrollTo.
  await tsh.evaluate((el) => el.closest('.esame-aperto')?.scrollIntoView({ block: 'start' }));
  await shot(page, '104-esame-con-andamento');

  // Una richiesta arrivata dall'app (Ready!, D461, D462), preparata con il pulsante dell'IA: le
  // terapie nominate nel testo, spuntate con le parole che le hanno trovate. Le ricette non si
  // preparano: le farebbe il medico, dopo.
  await withActor(db, doctorRow.id, (tx) =>
    tx.execute(sql`
      insert into patient_request (patient_id, kind, text, source, external_id, created_at, due_at)
      values (${asker.id}, 'therapy_repeat',
        'Buongiorno dottoressa, mi servono le ricette della metformina e dell’amlodipina: le confezioni sono quasi finite. Grazie',
        'app', 'ready-dimostrativa-1', now() - interval '40 minutes', now() + interval '2 days')`),
  );
  // Nel browser delle prove le notifiche sono bloccate, e la pagina lo scrive sotto il titolo:
  // la 105 si scatta in un browser senza le notifiche, dove la pagina non ne scrive lo stato
  // (D484). È l'ultima scena: da qui in poi la pagina resta senza notifiche.
  await page.addInitScript(() => {
    delete (window as { Notification?: unknown }).Notification;
  });
  await page.goto(`${base}/richieste`);
  await page.getByRole('heading', { level: 1, name: 'Richieste dei pazienti' }).waitFor();
  await page
    .locator('.richiesta-apri')
    .filter({ hasText: `${asker.ln} ${asker.fn}` })
    .click();
  const request = page.getByRole('region', { name: new RegExp(`${asker.ln} ${asker.fn}`) });
  await request.getByRole('button', { name: 'Prepara con l’IA' }).click();
  const prepare = request.getByRole('button', { name: 'Prepara le ricette per il medico' });
  await prepare.waitFor();
  // Tutta la pagina: la richiesta, la proposta con le terapie spuntate e il pulsante.
  await shot(page, '105-richiesta-da-ready', true);

  await browser.close();
  await new Promise((ok) => web.close(ok));
  console.log(`Schermate in ${OUT}`);
} finally {
  await app.close();
  await pool.end();
  rmSync(work, { recursive: true, force: true });
}
