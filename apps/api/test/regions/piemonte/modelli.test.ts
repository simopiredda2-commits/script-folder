import { templateIssues, type CertificateTemplate } from '@mmg/domain';
import { eq } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { patient, studio, templateCertificate } from '../../../src/db/schema';
import { studioDate } from '../../../src/prescriptions/rules-check';
import { loadRegionalTemplates, templatesForRegion } from '../../../src/templates/catalog';
import { officialFormIssues } from '../../../src/templates/official-form';
import { pdfText } from '../../helpers/pdf-text';
import { createScenario, login, type Scenario } from '../../helpers/scenario';
import { createTestDatabase, type TestDatabase } from '../../helpers/test-db';

/**
 * I modelli del pacchetto del Piemonte (D347): il modulo di consenso informato alle vaccinazioni dei
 * medici di medicina generale, dalla D.D. 579/2026. Lo vedono solo gli studi del Piemonte.
 */
describe('modelli del pacchetto del Piemonte (D347)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (method: 'GET' | 'POST', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie: doctor }, ...(payload ? { payload } : {}) });
  const base = () => `/api/pazienti/${s.richPatient}/certificati-modelli`;
  const keys = async () =>
    (await req('GET', '/api/modelli'))
      .json<{ ufficiali: { chiave: string }[] }>()
      .ufficiali.map((x) => x.chiave);

  it('il consenso alle vaccinazioni della D.D. 579/2026, con il testo del modulo', () => {
    const c = loadRegionalTemplates('piemonte').find((x) => x.key === 'consenso-vaccinazioni');
    expect(c).toMatchObject({
      key: 'consenso-vaccinazioni',
      title: 'MODULO DI CONSENSO INFORMATO ALLA/E VACCINAZIONE/I',
      version: '2026-09-16',
      official: true,
      signature: 'Timbro e Firma del Medico',
    });
    expect(c!.source?.url).toMatch(/\/2026\/38\/attach\/dda1400000579_11200\.pdf$/);
    // I cinque punti di «DICHIARO», con il refuso del modulo com'è.
    expect(c!.body.filter((p) => p.startsWith('– di '))).toHaveLength(5);
    expect(c!.body.join(' ')).toContain(
      'di aver compreso le rispose alle richieste di chiarimento',
    );
    // Le due dichiarazioni, ognuna con la sua firma.
    expect(c!.body.filter((p) => /^(ACCONSENTO E AUTORIZZO|RIFIUTO)\n/.test(p))).toHaveLength(2);
    expect(templatesForRegion('piemonte').map((x) => x.key)).toContain('consenso-vaccinazioni');
    expect(templatesForRegion(null).map((x) => x.key)).not.toContain('consenso-vaccinazioni');
  });

  it('lo studio del Piemonte lo vede e lo rilascia; uno studio senza pacchetto non lo vede', async () => {
    expect(await keys()).toContain('consenso-vaccinazioni');
    const issued = await req('POST', base(), {
      modello: 'consenso-vaccinazioni',
      valori: { vaccinazioni: 'anti-herpes zoster' },
      luogo: 'Comune di prova',
    });
    expect(issued.statusCode, issued.body).toBe(201);
    const pdf = await req('GET', `${base()}/${issued.json<{ id: string }>().id}/pdf`);
    const text = (await pdfText(new Uint8Array(pdf.rawPayload))).replace(/\s+/g, ' ');
    expect(text).toContain('MODULO DI CONSENSO INFORMATO ALLA/E VACCINAZIONE/I');
    expect(text).toContain('In relazione alla/e vaccinazione/i anti-herpes zoster');
    expect(text).toContain('ACCONSENTO E AUTORIZZO');
    expect(text).toContain('Firma della persona che rifiuta il vaccino');
    expect(text).toContain('Timbro e Firma del Medico');

    await t.db.update(studio).set({ regionName: null }).where(eq(studio.id, s.studioId));
    expect(await keys()).not.toContain('consenso-vaccinazioni');
    expect(await keys()).toContain('sportivo-non-agonistico');
    const refused = await req('POST', base(), {
      modello: 'consenso-vaccinazioni',
      valori: { vaccinazioni: 'anti-herpes zoster' },
      luogo: 'Comune di prova',
    });
    expect(refused.statusCode).toBe(404);
  });
});

/**
 * I due modelli della Regione per gli ausili per l'assorbenza (D452): il semplificato della D.G.R.
 * 47-7790/2018 per i pazienti a domicilio e l'avanzato della D.D. 738/2023 per i pazienti in RSA.
 * Sono scansioni o PDF senza campi: il programma scrive i testi e le X nei loro punti, e stampa solo
 * le pagine della prescrizione, non gli strumenti del medico.
 */
describe('ausili per l’assorbenza sui modelli della Regione (D452)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (method: 'GET' | 'POST', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie: doctor }, ...(payload ? { payload } : {}) });
  const base = () => `/api/pazienti/${s.richPatient}/certificati-modelli`;
  const problems = (res: { json: () => unknown }) =>
    (res.json() as { dettagli: { problemi: string[] } }).dettagli.problemi;
  const template = (key: string) => loadRegionalTemplates('piemonte').find((x) => x.key === key)!;
  const valori = (over: Record<string, string> = {}) => ({
    urinaria: 'Da urgenza',
    fecale: 'No',
    catetere: 'No',
    deficit_cognitivo: 'Sì',
    deficit_motorio: 'Tutti e due',
    doppia_incontinenza: 'No',
    lesioni_cutanee: 'No',
    incontinenza: 'Stabilizzata',
    punteggio_1: '4',
    punteggio_2: '4',
    giudizio: 'Media',
    durata: 'Numero di mesi',
    mesi: '6',
    ...over,
  });
  const without = (v: Record<string, string>, ...keys: string[]) =>
    Object.fromEntries(Object.entries(v).filter(([k]) => !keys.includes(k)));
  const issue = (modello: string, v: Record<string, string>) =>
    req('POST', base(), { modello, valori: v });
  const pages = async (id: string) => {
    const pdf = await req('GET', `${base()}/${id}/pdf`);
    expect(pdf.statusCode).toBe(200);
    const bytes = new Uint8Array(pdf.rawPayload);
    return {
      count: (await PDFDocument.load(bytes)).getPageCount(),
      text: (await pdfText(bytes)).replace(/\s+/g, ' '),
    };
  };

  it('i due modelli, con il modulo della Regione nel pacchetto e le pagine della prescrizione', async () => {
    for (const [key, file, printed] of [
      ['ausili-assorbenza-domicilio', 'Modello_prescrizione_ausili_assorbenza_domicilio.pdf', [1]],
      ['ausili-assorbenza-rsa', 'Modello_prescrizione_ausili_assorbenza_RSA.pdf', [1, 2]],
    ] as const) {
      const c = template(key);
      expect(c.official).toBe(true);
      expect(c.body).toEqual([]);
      expect(c.officialForm?.file).toBe(`regions/piemonte/moduli/${file}`);
      expect(c.officialForm?.pages).toEqual(printed);
      expect(templateIssues(c)).toEqual([]);
      expect(await officialFormIssues(c)).toEqual([]);
      // Il giudizio lo sceglie il medico: nessuna «lievissima», che non si prescrive.
      expect(c.fields.find((f) => f.key === 'giudizio')?.options).toEqual([
        'Lieve',
        'Media',
        'Grave',
        'Gravissima',
        'Cateterizzato',
        'Incontinenza solo fecale',
        'Entero-urostomizzato',
      ]);
    }
    expect(template('ausili-assorbenza-domicilio').source?.url).toMatch(
      /\/2018\/45\/attach\/dgr_07790_1050_30102018\.pdf$/,
    );
    expect(template('ausili-assorbenza-rsa').source?.url).toMatch(
      /\/2023\/14\/attach\/dda1400000738_10100\.pdf$/,
    );
    expect(templatesForRegion('piemonte').map((x) => x.key)).toEqual(
      expect.arrayContaining(['ausili-assorbenza-domicilio', 'ausili-assorbenza-rsa']),
    );
    expect(templatesForRegion(null).map((x) => x.key)).not.toContain('ausili-assorbenza-rsa');
  });

  it('i punti fuori dalla pagina o su una pagina che non si stampa, e i punti con i campi, si dicono', async () => {
    const c = template('ausili-assorbenza-domicilio');
    const form = c.officialForm!;
    const moved = (spot: { page: number; x: number; y: number; width?: number }) =>
      ({
        ...c,
        officialForm: {
          ...form,
          texts: [{ ...form.texts[0]!, spots: [spot] }, ...form.texts.slice(1)],
        },
      }) as CertificateTemplate;
    expect(await officialFormIssues(moved({ page: 1, x: 500, y: 600, width: 200 }))).toEqual([
      'Modulo ufficiale, «Cognome e nome»: il punto (500, 600) è fuori dalla pagina 1 che si stampa',
    ]);
    expect(await officialFormIssues(moved({ page: 2, x: 100, y: 600, width: 100 }))).toEqual([
      'Modulo ufficiale, «Cognome e nome»: il punto (100, 600) è fuori dalla pagina 2 che si stampa',
    ]);
    const mixed = {
      ...c,
      officialForm: {
        ...form,
        texts: [{ ...form.texts[0]!, fields: ['Cognome'] }, ...form.texts.slice(1)],
        marks: [
          { ...form.marks[1]!, boxes: [{ field: 'x', state: 'On' }] },
          ...form.marks.slice(2),
        ],
      },
    } as CertificateTemplate;
    expect(templateIssues(mixed)).toEqual([
      'Modulo ufficiale, «Cognome e nome»: servono i punti del PDF, senza campi, e il testo',
      'Modulo ufficiale, caselle di «urinaria»: servono i punti, senza campi',
      'Modulo ufficiale: il valore «No» di «urinaria» non segna nessuna casella',
    ]);
  });

  it('i campi: il giudizio va scelto, la durata solo con l’incontinenza stabilizzata, i mesi con la durata', async () => {
    const noJudgement = without(valori(), 'giudizio');
    expect(problems(await issue('ausili-assorbenza-domicilio', noJudgement))).toEqual([
      'Giudizio diagnostico finale: da compilare',
    ]);
    expect(
      problems(
        await issue('ausili-assorbenza-domicilio', valori({ incontinenza: 'Irreversibile' })),
      ),
    ).toEqual([
      'Durata della prescrizione: si compila solo con «Stabilizzata» in «L’incontinenza è»',
    ]);
    const noMonths = without(valori(), 'mesi');
    expect(problems(await issue('ausili-assorbenza-domicilio', noMonths))).toEqual([
      'Numero di mesi: da compilare con «Numero di mesi»',
    ]);
    expect((await req('GET', base())).json<{ certificati: unknown[] }>().certificati).toEqual([]);
  });

  it('il semplificato: una pagina, i dati del paziente e del medico nei loro punti, le X nelle caselle', async () => {
    const res = await issue('ausili-assorbenza-domicilio', valori());
    expect(res.statusCode, res.body).toBe(201);
    const { id } = res.json<{ id: string }>();
    const [row] = await t.db
      .select()
      .from(templateCertificate)
      .where(eq(templateCertificate.id, id));
    const [p] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    const form = row!.officialForm!;
    const placed = (label: string) =>
      form.placed?.find((x) =>
        template('ausili-assorbenza-domicilio')
          .officialForm!.texts.find((y) => y.label === label)!
          .spots!.some((sp) => sp.x === x.spot.x && sp.y === x.spot.y),
      )?.text;
    expect(placed('Cognome e nome')).toBe(`${p!.lastName} ${p!.firstName}`);
    expect(placed('Punteggio domanda 1')).toBe('4');
    expect(placed('N° mesi')).toBe('6');
    const today = studioDate(s.clock.now());
    expect(placed('Data')).toBe(`${today.slice(8, 10)}/${today.slice(5, 7)}/${today.slice(0, 4)}`);
    // Urinaria e il suo tipo, deficit cognitivo, deficit motorio con i due dettagli,
    // stabilizzata, media e numero di mesi: nove caselle.
    expect(form.marks).toHaveLength(9);
    expect(form.pages).toEqual([1]);
    const pdf = await pages(id);
    expect(pdf.count).toBe(1);
    expect(pdf.text).toContain(`${p!.lastName} ${p!.firstName}`);
    expect(pdf.text).toContain('Firma e Timbro');
  });

  it('l’avanzato: le pagine 1 e 2, con «Definitiva» segnata per l’incontinenza irreversibile', async () => {
    const v = without(valori({ incontinenza: 'Irreversibile' }), 'durata', 'mesi');
    const res = await issue('ausili-assorbenza-rsa', v);
    expect(res.statusCode, res.body).toBe(201);
    const { id } = res.json<{ id: string }>();
    const [row] = await t.db
      .select()
      .from(templateCertificate)
      .where(eq(templateCertificate.id, id));
    const marks = template('ausili-assorbenza-rsa').officialForm!.marks;
    const irreversible = marks.find((m) => m.when.value === 'Irreversibile')!.spots!;
    expect(irreversible).toHaveLength(2);
    expect(row!.officialForm!.marks).toEqual(expect.arrayContaining(irreversible));
    expect(row!.officialForm!.placed?.filter((x) => x.spot.page === 2)).toHaveLength(1);
    const pdf = await pages(id);
    expect(pdf.count).toBe(2);
    expect(pdf.text).toContain('AVANZATO');
    expect(pdf.text).not.toContain('QUESTIONARIO PER IL PAZIENTE');
  });
});
