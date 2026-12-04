import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { PDFDict, PDFDocument, PDFName, type PDFRef, type PDFWidgetAnnotation } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { patient, templateCertificate } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import {
  loadOfficialTemplates,
  OFFICIAL_TEMPLATES_DIR,
  officialTemplates,
} from '../src/templates/catalog';
import { studioDate } from '../src/prescriptions/rules-check';
import { officialFormIssues } from '../src/templates/official-form';
import { middayOf } from './helpers/dates';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { pdfText } from './helpers/pdf-text';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Il Mod. 500 – Medico dell'INAIL (D321): il certificato si stampa sul PDF ufficiale del modulo,
 * compilato nei suoi campi. Paziente inventato del giro di prova; i testi clinici sono di prova.
 */
const APC = 'Assegno per l’assistenza personale continuativa (Apc)';
const FORM_FILE = 'moduli/Mod-500-Prest econ Medico.pdf';

/** Stato «segnato» di un pulsante o di una casella del modulo. */
const onOf = (w: PDFWidgetAnnotation) => w.getOnValue()?.decodeText() ?? '';

/** I riferimenti all'aspetto «segnato» e «non segnato» di ogni pulsante del modulo ufficiale. */
async function buttonAppearances() {
  const doc = await PDFDocument.load(readFileSync(join(OFFICIAL_TEMPLATES_DIR, FORM_FILE)));
  const out: { field: string; state: string; on: string; off: string }[] = [];
  for (const name of [
    'altre lesioni',
    'invalidità',
    'menomazioni',
    'arti inferiori',
    'perdita arto',
  ]) {
    for (const w of doc.getForm().getRadioGroup(name).acroField.getWidgets()) {
      const n = w.dict.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'), PDFDict);
      const ref = (state: string) => (n.get(PDFName.of(state)) as PDFRef).toString();
      out.push({ field: name, state: onOf(w), on: ref(onOf(w)), off: ref('Off') });
    }
  }
  return out;
}

/** Gli oggetti disegnati sulle pagine di un PDF (le risorse XObject di ogni pagina). */
async function drawnObjects(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const out = new Set<string>();
  for (const page of doc.getPages()) {
    const xobjects = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
    for (const [, ref] of xobjects?.entries() ?? []) out.add(ref.toString());
  }
  return { doc, out };
}

describe('moduli ufficiali degli enti (D321): i file e le impronte', () => {
  it('la cartella dei moduli: ogni file con l’impronta di SHA256SUMS e del modello, niente di estraneo', () => {
    const dir = join(OFFICIAL_TEMPLATES_DIR, 'moduli');
    const sums = readFileSync(join(dir, 'SHA256SUMS'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => /^([0-9a-f]{64}) [ *](.+)$/.exec(line)!);
    for (const [, hash, name] of sums)
      expect(
        createHash('sha256')
          .update(readFileSync(join(dir, name!)))
          .digest('hex'),
        name,
      ).toBe(hash);
    expect(readdirSync(dir).sort()).toEqual(
      [...sums.map((m) => m[2]!), 'LEGGIMI.md', 'SHA256SUMS'].sort(),
    );
    const t500 = officialTemplates().find((x) => x.key === 'mod-500-medico')!;
    expect(sums.find((m) => `moduli/${m[2]}` === t500.officialForm!.file)?.[1]).toBe(
      t500.officialForm!.sha256,
    );
  });

  it('un modulo diverso da quello del modello, o mancante, ferma la lettura dei modelli', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mmg-moduli-'));
    try {
      const t500 = officialTemplates().find((x) => x.key === 'mod-500-medico')!;
      writeFileSync(join(dir, 'mod-500-medico.json'), JSON.stringify(t500));
      expect(() => loadOfficialTemplates(dir)).toThrow(
        /non ha l'impronta del modello \(file mancante\)/,
      );
      const pdf = readFileSync(join(OFFICIAL_TEMPLATES_DIR, t500.officialForm!.file));
      mkdirSync(join(dir, 'moduli'));
      writeFileSync(join(dir, t500.officialForm!.file), pdf);
      expect(loadOfficialTemplates(dir).map((x) => x.key)).toEqual(['mod-500-medico']);
      writeFileSync(join(dir, t500.officialForm!.file), Buffer.concat([pdf, Buffer.from('\n')]));
      expect(() => loadOfficialTemplates(dir)).toThrow(
        /mod-500-medico\.json: il modulo moduli\/Mod-500-Prest econ Medico\.pdf non ha l'impronta del modello \([0-9a-f]{64}\)/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Mod. 500 – Medico sul modulo ufficiale dell’INAIL (D321)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    // L'orologio del servizio a mezzogiorno di oggi, ora di Roma: la data del modulo è quella dello
    // studio, anche se il giro passa dalla mezzanotte (caduta 738, D203).
    s = await createScenario(t.db, {}, { clockAt: middayOf(new Date()) });
    doctor = await login(s, 'titolare');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, cookie = doctor) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const base = () => `/api/pazienti/${s.richPatient}/certificati-modelli`;
  const today = () => studioDate(s.clock.now());
  const short = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
  const valori = (over: Record<string, string> = {}) => ({
    sede_inail: 'Sede di prova',
    prestazione: 'Rendita diretta',
    data_infortunio: '2026-06-03',
    data_prima_visita: '2026-06-03',
    struttura_prima_visita: 'Pronto soccorso di prova',
    data_guarigione: '2026-09-30',
    esame_diagnosi: 'Esame obiettivo di prova con la diagnosi di prova.',
    postumi: 'Postumi di prova.',
    valutazione_postumi: '18 per cento, valutazione di prova',
    esiti_pregressi: 'NO',
    invalidita: 'SI',
    invalidita_quali: 'Invalidità di prova',
    ...over,
  });
  const problems = (res: { json: () => unknown }) =>
    (res.json() as { dettagli: { problemi: string[] } }).dettagli.problemi;

  it('il modello è nel catalogo e il PDF ha tutti i campi e le caselle che il modello usa', async () => {
    const t500 = officialTemplates().find((x) => x.key === 'mod-500-medico')!;
    expect(t500.official).toBe(true);
    expect(t500.body).toEqual([]);
    for (const m of officialTemplates()) expect(await officialFormIssues(m), m.key).toEqual([]);
    // Ogni campo di testo del PDF che il medico o la cartella riempiono è nel modello, tranne il
    // piede «Modulo aggiornato» (sola lettura) e la firma, che è a mano.
    const doc = await PDFDocument.load(readFileSync(join(OFFICIAL_TEMPLATES_DIR, FORM_FILE)));
    const used = new Set(t500.officialForm!.texts.flatMap((x) => x.fields));
    const texts = doc
      .getForm()
      .getFields()
      .filter((f) => f.constructor.name === 'PDFTextField')
      .map((f) => f.getName())
      .filter((n) => !used.has(n));
    expect(texts).toEqual(['Cell', 'Pec', 'Data1_af_date']);
    // Il catalogo dice che si stampa sul modulo e che il luogo non serve.
    const catalog = (await req('GET', '/api/modelli')).json<{
      ufficiali: { chiave: string; moduloUfficiale: boolean; chiedeLuogo: boolean }[];
    }>();
    // Qui i modelli nazionali: quelli del pacchetto della regione dello studio li prova il pacchetto
    // (D347).
    const national = new Set(officialTemplates().map((t) => t.key));
    expect(
      catalog.ufficiali
        .filter((x) => national.has(x.chiave))
        .map((x) => [x.chiave, x.moduloUfficiale, x.chiedeLuogo]),
    ).toEqual([
      ['mod-500-medico', true, false],
      ['patente-anamnestico', false, true],
      ['porto-armi-anamnestico', false, true],
      ['sportivo-non-agonistico', false, true],
    ]);
  });

  it('i dati che mancano nella cartella si dicono prima: qui il CAP di residenza', async () => {
    const res = await req('POST', base(), { modello: 'mod-500-medico', valori: valori() });
    expect(res.statusCode).toBe(400);
    expect(problems(res)).toEqual(['Paziente: manca cap di residenza']);
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx.update(patient).set({ residencePostalCode: '10100' }).where(eq(patient.id, s.richPatient)),
    );
  });

  it('campi condizionati, date e testi troppo lunghi per le righe del modulo', async () => {
    const issue = (v: Record<string, string>) =>
      req('POST', base(), { modello: 'mod-500-medico', valori: v });
    const v = valori();
    delete (v as Record<string, string>).invalidita_quali;
    expect(problems(await issue(v))).toEqual(['Quali invalidità riconosciute: da compilare']);
    expect(problems(await issue(valori({ esiti_pregressi_quali: 'Esiti di prova' })))).toEqual([
      'Quali esiti di altre lesioni o patologie pregresse: si compila solo con «SI» in «Sono presenti esiti di altre lesioni o patologie pregresse»',
    ]);
    expect(problems(await issue(valori({ prestazione: APC })))).toEqual([
      `Menomazione per l’assegno per l’assistenza personale continuativa (allegato 3 al DPR 30 giugno 1965 n. 1124): da compilare con «${APC}»`,
    ]);
    expect(
      problems(
        await issue(valori({ data_prima_visita: '2026-06-02', data_guarigione: '2099-01-01' })),
      ),
    ).toEqual([
      'Data della prima visita: non può essere prima di «Infortunio avvenuto il»',
      'Data della guarigione clinica: non può essere dopo la data del rilascio',
    ]);
    // 49 parole di 5 lettere: 294 caratteri, sotto il limite del campo, ma sul modulo ogni riga
    // ne accetta 100 e ne entrano 16 per riga: il testo non entra nelle tre righe.
    const long = Array.from({ length: 49 }, () => 'esame').join(' ');
    expect(problems(await issue(valori({ esame_diagnosi: long })))).toEqual([
      'Esame obiettivo e diagnosi: il testo non entra nelle 3 righe del modulo, va accorciato',
    ]);
    // Niente è stato rilasciato.
    expect((await req('GET', base())).json<{ certificati: unknown[] }>().certificati).toEqual([]);
  });

  it('rilascio: il PDF ufficiale compilato, con le caselle segnate come le segna il modulo', async () => {
    const v = valori({
      prestazione: APC,
      esiti_pregressi: 'SI',
      esiti_pregressi_quali: 'Esiti di prova',
      menomazione_apc:
        'amputazione bilaterale degli arti inferiori: b) all’altezza del collo del piede o al di sopra, quando sia impossibile l’applicazione di protesi',
      esame_diagnosi: Array.from({ length: 30 }, (_, i) => `parola${i}`).join(' '),
    });
    // L'anteprima non rilascia niente; senza il luogo, perché il modulo non lo stampa.
    const preview = await req('POST', `${base()}/anteprima`, {
      modello: 'mod-500-medico',
      valori: v,
    });
    expect(preview.statusCode, preview.body).toBe(200);
    expect((await req('GET', base())).json<{ certificati: unknown[] }>().certificati).toEqual([]);
    const issued = await req('POST', base(), { modello: 'mod-500-medico', valori: v });
    expect(issued.statusCode, issued.body).toBe(201);
    const c = issued.json<{ id: string; moduloUfficiale: boolean }>();
    expect(c.moduloUfficiale).toBe(true);

    const [row] = await t.db
      .select()
      .from(templateCertificate)
      .where(eq(templateCertificate.id, c.id));
    const [p] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    const form = row!.officialForm!;
    expect(row!.paragraphs).toEqual([]);
    expect(row!.parts).toBeNull();
    expect(form.file).toBe(FORM_FILE);
    const text = (field: string) => form.texts.find((x) => x.field === field)?.text;
    expect(text('Cognome')).toBe(p!.lastName);
    expect(text('Codice fiscale')).toBe(p!.fiscalCode);
    expect(text('Cap')).toBe('10100');
    // Le date come le formatta il modulo: GG/MM/AA.
    expect(text('il GGMMAA')).toBe(short(p!.birthDate));
    expect(text('Infortunio avvenuto il GGMMAA')).toBe('03/06/26');
    expect(text('data3')).toBe(short(today()));
    // Il testo lungo va a capo nelle righe del modulo, senza perdere parole.
    const lines = ['Esame obiettivo', 'Esame obiettivo2', 'Esame obiettivo3'].map((f) => text(f));
    expect(lines[1]).toBeTruthy();
    expect(lines.filter(Boolean).join(' ')).toBe(v.esame_diagnosi);
    expect(lines.every((l) => (l ?? '').length <= 100)).toBe(true);
    // Le caselle: la prestazione e «SI» nello stesso gruppo del modulo, la menomazione con il b).
    expect(form.boxes).toEqual([
      { field: 'altre lesioni', state: 'Scelta3' },
      { field: 'altre lesioni', state: 'Scelta4' },
      { field: 'invalidità', state: 'Scelta6' },
      { field: 'menomazioni', state: 'Scelta4' },
      { field: 'arti inferiori', state: 'Scelta1' },
    ]);

    const pdf = await req('GET', `${base()}/${c.id}/pdf`);
    expect(pdf.statusCode).toBe(200);
    const bytes = new Uint8Array(pdf.rawPayload);
    const printed = await pdfText(bytes);
    expect(printed).toContain('Mod. 500 - Medico');
    expect(printed).toContain(p!.fiscalCode);
    expect(printed).toContain('Esiti di prova');
    expect(printed).toContain('parola29');
    // Ogni pulsante è disegnato con l'aspetto del modulo: «segnato» solo dove si è scelto.
    const { doc, out } = await drawnObjects(bytes);
    const marked = new Set(form.boxes.map((b) => `${b.field}/${b.state}`));
    const buttons = await buttonAppearances();
    for (const b of buttons) {
      const isMarked = marked.has(`${b.field}/${b.state}`);
      expect(out.has(isMarked ? b.on : b.off), `${b.field}/${b.state}`).toBe(true);
      if (!buttons.some((o) => marked.has(`${o.field}/${o.state}`) && o.on === b.on))
        expect(out.has(b.on), `${b.field}/${b.state} segnato`).toBe(false);
    }
    // Il modulo non resta compilabile; titolo e date sono del rilascio, nessun autore del file.
    expect(doc.catalog.get(PDFName.of('AcroForm'))).toBeUndefined();
    expect(doc.catalog.get(PDFName.of('Metadata'))).toBeUndefined();
    expect(doc.getTitle()).toBe(row!.templateTitle);
    expect(doc.getAuthor() ?? '').toBe('');
    expect(doc.getCreationDate()!.getTime()).toBe(
      Math.floor(row!.issuedAt.getTime() / 1000) * 1000,
    );
    // Lo stesso certificato dà lo stesso file.
    expect(Buffer.from((await req('GET', `${base()}/${c.id}/pdf`)).rawPayload)).toEqual(
      Buffer.from(bytes),
    );
  });

  it('il modulo compilato non cambia nel database; annullato, il PDF lo dice', async () => {
    const [row] = await t.db
      .select()
      .from(templateCertificate)
      .where(eq(templateCertificate.templateKey, 'mod-500-medico'));
    const dbError = async (p: Promise<unknown>) => {
      try {
        await p;
        return 'nessun errore';
      } catch (e) {
        const err = e as { cause?: { message?: string }; message: string };
        return err.cause?.message ?? err.message;
      }
    };
    const changed = { ...row!.officialForm!, boxes: [] };
    expect(
      await dbError(
        withActor(t.db, s.users.titolare.id, (tx) =>
          tx
            .update(templateCertificate)
            .set({ officialForm: changed })
            .where(eq(templateCertificate.id, row!.id)),
        ),
      ),
    ).toMatch(/non si modifica: si annulla con un motivo/);
    // La protezione copre anche le parti della struttura comune degli altri certificati.
    expect(
      await dbError(
        withActor(t.db, s.users.titolare.id, (tx) =>
          tx
            .update(templateCertificate)
            .set({ parts: { reference: 'altro', notes: [], placeDate: null, otherSignatures: [] } })
            .where(eq(templateCertificate.id, row!.id)),
        ),
      ),
    ).toMatch(/non si modifica: si annulla con un motivo/);
    // Un certificato rilasciato su un modulo che il programma non ha più (un'impronta diversa):
    // la ristampa non si fa su un altro modulo, e la pagina lo dice.
    const { id, ...copy } = row!;
    expect(id).toBe(row!.id);
    const [orphan] = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(templateCertificate)
        .values({ ...copy, officialForm: { ...row!.officialForm!, sha256: '0'.repeat(64) } })
        .returning(),
    );
    const missing = await req('GET', `${base()}/${orphan!.id}/pdf`);
    expect(missing.statusCode).toBe(409);
    expect(missing.json<{ errore: string }>().errore).toBe(
      'Il modulo ufficiale su cui è stato rilasciato il certificato non è più nel programma',
    );
    const annulled = await req('POST', `${base()}/${row!.id}/annulla`, {
      motivo: 'Rilasciato per prova',
    });
    expect(annulled.statusCode, annulled.body).toBe(200);
    const printed = await pdfText(
      new Uint8Array((await req('GET', `${base()}/${row!.id}/pdf`)).rawPayload),
    );
    expect(printed).toMatch(/ANNULLATO il \d{2}\/\d{2}\/\d{4}: Rilasciato per prova/);
    expect(printed.split('\n').every((page) => page.includes('ANNULLATO'))).toBe(true);
  });
});
