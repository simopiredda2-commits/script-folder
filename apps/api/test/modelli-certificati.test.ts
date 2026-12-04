import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REGIONAL_PACKAGES } from '@mmg/regions';
import { eq } from 'drizzle-orm';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { patient, templateCertificate } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import {
  loadOfficialTemplates,
  loadRegionalTemplates,
  OFFICIAL_TEMPLATES_DIR,
  officialTemplates,
  templatesForRegion,
} from '../src/templates/catalog';
import { validityEnd } from '../src/templates/service';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { pdfText } from './helpers/pdf-text';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/** Un modello di prova nel formato dei file ufficiali: testo inventato, non quello di un atto. */
const sampleOfficial = (over: Record<string, unknown> = {}) => ({
  key: 'prova-ufficiale',
  title: 'Certificato di prova',
  version: '2026-11-18',
  official: true,
  source: {
    act: 'Atto di prova, allegato A',
    url: 'https://www.esempio.invalid/atto',
    checkedOn: '2026-11-18',
  },
  validityMonths: 12,
  forDoctor: [],
  fields: [{ key: 'esito', label: 'Esito', type: 'testo', required: true }],
  body: ['{{paziente.cognome}} {{paziente.nome}}: {{campo.esito}}.'],
  signature: 'Timbro e firma del medico',
  ...over,
});

/** I caratteri usati in un PDF (nomi dei caratteri standard). */
async function fontsOf(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const out = new Set<string>();
  for (const page of doc.getPages()) {
    const fonts = page.node.Resources()?.lookup(PDFName.of('Font'), PDFDict);
    for (const [, ref] of fonts?.entries() ?? []) {
      const dict = doc.context.lookup(ref, PDFDict);
      out.add(String(dict.get(PDFName.of('BaseFont'))).replace('/', ''));
    }
  }
  return [...out].sort();
}

describe('modelli dei certificati (tappa 13)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let studioKey: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const req = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, cookie = doctor) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const base = () => `/api/pazienti/${s.richPatient}/certificati-modelli`;
  const layout = {
    carattere: 'serif',
    dimensione: 12,
    intestazione: ['Dott.ssa Medica Inventata', 'Medicina generale – Via di prova 1'],
    allineamento: 'center',
    margini: 25,
    luogo: 'Comune di prova',
    timbro: 'Timbro di prova',
  };

  it('i modelli ufficiali: ogni file controllato, con la fonte; un file sbagliato ferma la lettura', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mmg-modelli-'));
    try {
      writeFileSync(join(dir, 'prova-ufficiale.json'), JSON.stringify(sampleOfficial()));
      expect(loadOfficialTemplates(dir).map((x) => [x.key, x.source?.act])).toEqual([
        ['prova-ufficiale', 'Atto di prova, allegato A'],
      ]);
      writeFileSync(
        join(dir, 'prova-ufficiale.json'),
        JSON.stringify(sampleOfficial({ body: ['{{paziente.segreto}} {{campo.esito}}'] })),
      );
      expect(() => loadOfficialTemplates(dir)).toThrow(
        /prova-ufficiale\.json: Segnaposto sconosciuto: \{\{paziente\.segreto\}\}/,
      );
      writeFileSync(
        join(dir, 'prova-ufficiale.json'),
        JSON.stringify(sampleOfficial({ source: undefined })),
      );
      expect(() => loadOfficialTemplates(dir)).toThrow(/prova-ufficiale\.json/);
      rmSync(join(dir, 'prova-ufficiale.json'));
      writeFileSync(join(dir, 'altro-nome.json'), JSON.stringify(sampleOfficial()));
      expect(() => loadOfficialTemplates(dir)).toThrow(/deve chiamarsi prova-ufficiale\.json/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // I modelli del programma si leggono tutti, e ognuno ha la sua fonte.
    for (const m of officialTemplates()) expect(m.source?.url, m.key).toMatch(/^https:\/\//);
    // Ufficiali, con il testo dell'atto, o proposti, con che cosa resta da verificare (D160).
    expect(officialTemplates().map((m) => [m.key, m.official, Boolean(m.proposal)])).toEqual([
      ['mod-500-medico', true, false],
      ['patente-anamnestico', false, true],
      ['porto-armi-anamnestico', true, false],
      ['sportivo-non-agonistico', true, false],
    ]);
  });

  it('certificato sportivo non agonistico: da 0 a 6 anni non è obbligatorio, con le parole del decreto (D344)', () => {
    const sport = officialTemplates().find((m) => m.key === 'sportivo-non-agonistico')!;
    expect(sport.forDoctor[0]).toContain(
      "«Non sono sottoposti ad obbligo di certificazione medica, per l'esercizio dell'attività sportiva in età prescolare, i bambini di età compresa tra 0 e 6 anni, ad eccezione dei casi specifici indicati dal pediatra»",
    );
    expect(sport.forDoctor[0]).toMatch(/28 febbraio 2018, art\. 1\)\.$/);
  });

  it('i modelli dei pacchetti regionali (D347): ogni file controllato, nessuno con la chiave di un nazionale; senza pacchetto solo i nazionali', () => {
    for (const p of REGIONAL_PACKAGES)
      expect(() => loadRegionalTemplates(p.key), p.key).not.toThrow();
    expect(templatesForRegion(null)).toEqual(officialTemplates());
    expect(loadRegionalTemplates('pacchetto-senza-modelli')).toEqual([]);
    const dir = mkdtempSync(join(tmpdir(), 'mmg-modelli-regionali-'));
    try {
      const file = 'sportivo-non-agonistico.json';
      mkdirSync(join(dir, 'regions', 'prova'), { recursive: true });
      copyFileSync(join(OFFICIAL_TEMPLATES_DIR, file), join(dir, file));
      copyFileSync(join(OFFICIAL_TEMPLATES_DIR, file), join(dir, 'regions', 'prova', file));
      expect(() => loadRegionalTemplates('prova', dir)).toThrow(
        /sportivo-non-agonistico\.json del pacchetto prova: la chiave è di un modello nazionale/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('modello proposto (D160): ufficiale oppure proposto, mai tutti e due e mai nessuno', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mmg-modelli-'));
    try {
      const file = join(dir, 'prova-ufficiale.json');
      writeFileSync(file, JSON.stringify(sampleOfficial({ official: false })));
      expect(() => loadOfficialTemplates(dir)).toThrow(
        /ufficiale \(official true\) oppure proposto/,
      );
      writeFileSync(file, JSON.stringify(sampleOfficial({ proposal: 'Da verificare.' })));
      expect(() => loadOfficialTemplates(dir)).toThrow(
        /ufficiale \(official true\) oppure proposto/,
      );
      writeFileSync(
        file,
        JSON.stringify(sampleOfficial({ official: false, proposal: 'Da verificare.' })),
      );
      expect(loadOfficialTemplates(dir).map((x) => [x.key, x.official, x.proposal])).toEqual([
        ['prova-ufficiale', false, 'Da verificare.'],
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('modelli dello studio: li scrivono i medici e l’amministratore, non la segreteria; segnaposto controllati', async () => {
    const body = {
      titolo: 'Certificato di prova dello studio',
      testo: [
        'Si certifica che {{paziente.cognome}} {{paziente.nome}}, nato/a il {{paziente.nato_il}}, codice fiscale {{paziente.codice_fiscale}}: {{campo.testo}}',
        '{{rilascio.luogo}}, {{rilascio.data}}',
      ],
    };
    expect((await req('POST', '/api/modelli/studio', body, secretary)).statusCode).toBe(403);
    const wrong = await req('POST', '/api/modelli/studio', {
      ...body,
      testo: ['{{paziente.indirizzo_segreto}}'],
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json<{ dettagli: { problemi: string[] } }>().dettagli.problemi).toEqual([
      'Segnaposto sconosciuto: {{paziente.indirizzo_segreto}}',
    ]);
    const created = await req('POST', '/api/modelli/studio', body);
    expect(created.statusCode, created.body).toBe(201);
    studioKey = created.json<{ chiave: string }>().chiave;
    expect(studioKey).toMatch(/^studio:/);
    const admin = await login(s, 'amministratore');
    const renamed = await req(
      'PUT',
      `/api/modelli/studio/${studioKey.slice('studio:'.length)}`,
      { ...body, titolo: 'Certificato di prova dello studio, rivisto' },
      admin,
    );
    expect(renamed.statusCode, renamed.body).toBe(200);
    const catalog = (await req('GET', '/api/modelli')).json<{
      studio: { chiave: string; titolo: string; campi: { key: string }[] }[];
      puoGestire: boolean;
    }>();
    expect(catalog.puoGestire).toBe(true);
    expect(catalog.studio).toMatchObject([
      {
        chiave: studioKey,
        titolo: 'Certificato di prova dello studio, rivisto',
        campi: [{ key: 'testo' }],
      },
    ]);
    // Un modello archiviato non si usa più, ma resta (con lo storico).
    const spare = await req('POST', '/api/modelli/studio', { ...body, titolo: 'Da archiviare' });
    const spareId = spare.json<{ id: string }>().id;
    expect((await req('POST', `/api/modelli/studio/${spareId}/archivia`)).statusCode).toBe(204);
    expect(
      (await req('GET', '/api/modelli'))
        .json<{ studio: { id: string }[] }>()
        .studio.map((x) => x.id),
    ).not.toContain(spareId);
    const issued = await req('POST', base(), {
      modello: `studio:${spareId}`,
      valori: { testo: 'x' },
      luogo: 'Comune di prova',
    });
    expect(issued.statusCode).toBe(404);
  });

  it('impaginazione del medico: carattere, dimensione, intestazione, margini; prova di stampa', async () => {
    expect((await req('GET', '/api/profilo/impaginazione', undefined, secretary)).statusCode).toBe(
      403,
    );
    const wrong = await req('PUT', '/api/profilo/impaginazione', { ...layout, dimensione: 30 });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json<{ dettagli: { problemi: string[] } }>().dettagli.problemi).toEqual([
      'Dimensione del testo: da 9 a 14 punti',
    ]);
    const saved = await req('PUT', '/api/profilo/impaginazione', layout);
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await req('GET', '/api/profilo/impaginazione')).json()).toEqual(layout);
    const preview = await req('POST', '/api/profilo/impaginazione/anteprima', {
      ...layout,
      carattere: 'mono',
    });
    expect(preview.headers['content-type']).toBe('application/pdf');
    const bytes = new Uint8Array(preview.rawPayload);
    expect(await fontsOf(bytes)).toEqual(['Courier', 'Courier-Bold']);
    expect(await pdfText(bytes)).toContain('Dott.ssa Medica Inventata');
  });

  it('rilascio: dati del paziente dalla cartella, campi del modello, PDF con l’impaginazione del medico', async () => {
    const [p] = await t.db.select().from(patient).where(eq(patient.id, s.richPatient));
    const values = {
      modello: studioKey,
      valori: { testo: 'testo scritto dal medico.' },
      luogo: 'Comune di prova',
    };
    const preview = await req('POST', `${base()}/anteprima`, values);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(await pdfText(new Uint8Array(preview.rawPayload))).toContain(p!.fiscalCode);
    // L'anteprima non rilascia niente.
    expect((await req('GET', base())).json<{ certificati: unknown[] }>().certificati).toEqual([]);
    const issued = await req('POST', base(), values);
    expect(issued.statusCode, issued.body).toBe(201);
    const c = issued.json<{ id: string; titolo: string; campi: { value: string }[] }>();
    expect(c.titolo).toBe('Certificato di prova dello studio, rivisto');
    expect(c.campi).toEqual([{ key: 'testo', label: 'Testo', value: 'testo scritto dal medico.' }]);
    const pdf = await req('GET', `${base()}/${c.id}/pdf`);
    const bytes = new Uint8Array(pdf.rawPayload);
    const text = await pdfText(bytes);
    const birth = `${p!.birthDate.slice(8, 10)}/${p!.birthDate.slice(5, 7)}/${p!.birthDate.slice(0, 4)}`;
    expect(text).toContain(`${p!.lastName} ${p!.firstName}`);
    expect(text).toContain(birth);
    expect(text).toContain('testo scritto dal medico.');
    expect(text).toContain('Timbro di prova');
    expect(await fontsOf(bytes)).toEqual(['Times-Bold', 'Times-Roman']);
    // La data del file è quella del rilascio conservata: così lo stesso certificato dà lo stesso file.
    const [row] = await t.db
      .select()
      .from(templateCertificate)
      .where(eq(templateCertificate.id, c.id));
    const created = (await PDFDocument.load(bytes)).getCreationDate()!;
    expect(created.getTime()).toBe(Math.floor(row!.issuedAt.getTime() / 1000) * 1000);
    expect(Buffer.from((await req('GET', `${base()}/${c.id}/pdf`)).rawPayload)).toEqual(
      Buffer.from(bytes),
    );
    // L'impaginazione nuova non cambia il certificato già rilasciato.
    await req('PUT', '/api/profilo/impaginazione', { ...layout, carattere: 'sans' });
    expect(
      await fontsOf(new Uint8Array((await req('GET', `${base()}/${c.id}/pdf`)).rawPayload)),
    ).toEqual(['Times-Bold', 'Times-Roman']);
  });

  it('modelli ufficiali (D158): porto d’armi con le caselle, le note e la firma del dichiarante', async () => {
    const scelte = Object.fromEntries(
      officialTemplates()
        .find((x) => x.key === 'porto-armi-anamnestico')!
        .fields.filter((f) => f.type === 'scelta')
        .map((f) => [f.key, 'No']),
    );
    const values = {
      modello: 'porto-armi-anamnestico',
      valori: {
        ...scelte,
        a_epilessia: 'Pregressa',
        a_epilessia_ultima_crisi: '2019-05-04',
        professione: 'Impiegata di prova',
        usl: 'ASL di prova',
        regione: 'Regione di prova',
      },
      luogo: 'Comune di prova',
    };
    const issued = await req('POST', base(), values);
    expect(issued.statusCode, issued.body).toBe(201);
    const c = issued.json<{ id: string; rilasciatoIl: string; validoFinoAl: string }>();
    // «di data non anteriore a tre mesi» (art. 3).
    expect(c.validoFinoAl).toBe(validityEnd(c.rilasciatoIl, 3));
    const text = await pdfText(
      new Uint8Array((await req('GET', `${base()}/${c.id}/pdf`)).rawPayload),
    );
    const flat = text.replace(/\s+/g, ' ');
    expect(flat).toContain(
      'DM Sanità 28 aprile 1998, allegato 1 (GU Serie generale n. 143 del 22/6/1998)',
    );
    expect(flat).toContain('Centrale [X] No [ ] Pregressa [ ] In atto');
    expect(flat).toContain('Epilessia (2) [ ] No [X] Pregressa [ ] In atto 04/05/2019');
    expect(flat).toContain('Uso di sostenze psicotrope (3) [X] No');
    expect(flat).toContain('(1) Barrare con una X le caselle interessate.');
    expect(flat).toContain('(Luogo e data del rilascio) Comune di prova,');
    expect(flat).toContain('In fede, il dichiarante');
    expect(flat).toContain('In fede, il medico');
    // La dichiarazione finale resta sulla pagina di luogo, data e firme; le note in fondo.
    const signed = text.split('\n').find((page) => page.includes('In fede, il medico'))!;
    expect(signed).toContain('Il sottoscritto afferma');
    expect(signed).toContain('(Luogo e data del rilascio)');
    expect(flat.indexOf('In fede, il medico')).toBeLessThan(flat.indexOf('Note per la corretta'));
    // Le parti restano con il certificato: la ristampa è identica anche se il modello cambiasse.
    const [row] = await t.db
      .select()
      .from(templateCertificate)
      .where(eq(templateCertificate.id, c.id));
    expect(row!.parts).toMatchObject({
      reference: 'DM Sanità 28 aprile 1998, allegato 1 (GU Serie generale n. 143 del 22/6/1998)',
      otherSignatures: ['In fede, il dichiarante'],
    });
    expect(row!.parts!.notes).toHaveLength(5);
  });

  it('modelli ufficiali (D158): sportivo non agonistico, valido un anno, luogo e data sopra la firma', async () => {
    const issued = await req('POST', base(), {
      modello: 'sportivo-non-agonistico',
      valori: { data_ecg: '2026-10-01' },
      luogo: 'Comune di prova',
    });
    expect(issued.statusCode, issued.body).toBe(201);
    const c = issued.json<{ id: string; rilasciatoIl: string; validoFinoAl: string }>();
    expect(c.validoFinoAl).toBe(validityEnd(c.rilasciatoIl, 12));
    const flat = (
      await pdfText(new Uint8Array((await req('GET', `${base()}/${c.id}/pdf`)).rawPayload))
    ).replace(/\s+/g, ' ');
    expect(flat).toContain(
      'DM Salute 8 agosto 2014, allegato 2 (GU Serie generale n. 243 del 18/10/2014)',
    );
    expect(flat).toContain('referto del tracciato ECG eseguito in data 01/10/2026');
    expect(flat).toContain('Il presente certificato ha validità annuale dalla data del rilascio.');
    // Senza la parola davanti: la frase dell'atto sta sotto la firma.
    expect(flat).not.toContain('Luogo e data:');
    expect(flat).toContain('Luogo, data, timbro e firma del medico certificatore.');
  });

  it('modello proposto (D160): anamnestico per la patente, con i gruppi di malattie della legge', async () => {
    const patente = officialTemplates().find((x) => x.key === 'patente-anamnestico')!;
    const scelte = Object.fromEntries(
      patente.fields.filter((f) => f.type === 'scelta').map((f) => [f.key, f.options![0]!]),
    );
    const issued = await req('POST', base(), {
      modello: 'patente-anamnestico',
      valori: {
        ...scelte,
        in_cura: 'da un anno o più',
        cardio: 'Sì',
        cardio_note: 'Ipertensione arteriosa di prova, in terapia',
      },
      luogo: 'Comune di prova',
    });
    expect(issued.statusCode, issued.body).toBe(201);
    const c = issued.json<{
      id: string;
      ufficiale: boolean;
      fonte: { act: string } | null;
      rilasciatoIl: string;
      validoFinoAl: string;
    }>();
    // Non ufficiale, ma con la sua base di legge: nella lista è un «modello proposto».
    expect(c.ufficiale).toBe(false);
    expect(c.fonte?.act).toMatch(/art\. 119, comma 3/);
    expect(c.validoFinoAl).toBe(validityEnd(c.rilasciatoIl, 3));
    const text = await pdfText(
      new Uint8Array((await req('GET', `${base()}/${c.id}/pdf`)).rawPayload),
    );
    const flat = text.replace(/\s+/g, ' ');
    expect(flat).toContain('CERTIFICATO ANAMNESTICO DEL MEDICO DI FIDUCIA PER LA PATENTE DI GUIDA');
    expect(flat).toContain('Art. 119, comma 3, del D.Lgs. 30 aprile 1992, n. 285');
    expect(flat).toContain('In cura presso il medico [ ] da meno di un anno [X] da un anno o più');
    expect(flat).toContain(
      'Patologie cardiovascolari [ ] No [X] Sì Ipertensione arteriosa di prova, in terapia',
    );
    expect(flat).toContain('Epilessia o crisi convulsive [X] No [ ] Sì Malattie neurologiche');
    expect(flat).toContain('Sostanze stupefacenti o psicotrope, medicinali [X] No [ ] Sì');
    expect(flat).toContain('Firma dell’interessato'.replace('’', "'"));
    expect(flat).toContain('Timbro e firma del medico di fiducia');
    // La dichiarazione dell'interessato resta con le firme; le note in fondo.
    const signed = text.split('\n').find((page) => page.includes('Timbro e firma del medico'))!;
    expect(signed).toContain('L’interessato dichiara'.replace('’', "'"));
    expect(flat.indexOf('Timbro e firma del medico')).toBeLessThan(
      flat.indexOf('Il giudizio di idoneità alla guida spetta'),
    );
  });

  it('il certificato rilasciato non cambia nel database; si annulla una volta con un motivo', async () => {
    const [c] = await t.db
      .select()
      .from(templateCertificate)
      .where(eq(templateCertificate.patientId, s.richPatient));
    const dbError = async (p: Promise<unknown>) => {
      try {
        await p;
        return 'nessun errore';
      } catch (e) {
        const err = e as { cause?: { message?: string }; message: string };
        return err.cause?.message ?? err.message;
      }
    };
    expect(
      await dbError(
        withActor(t.db, s.users.titolare.id, (tx) =>
          tx
            .update(templateCertificate)
            .set({ paragraphs: ['cambiato'] })
            .where(eq(templateCertificate.id, c!.id)),
        ),
      ),
    ).toMatch(/non si modifica: si annulla con un motivo/);
    expect(
      await dbError(
        withActor(t.db, s.users.titolare.id, (tx) =>
          tx.delete(templateCertificate).where(eq(templateCertificate.id, c!.id)),
        ),
      ),
    ).toMatch(/Non si cancella/);
    expect((await req('POST', `${base()}/${c!.id}/annulla`, {})).statusCode).toBe(400);
    const annulled = await req('POST', `${base()}/${c!.id}/annulla`, {
      motivo: 'Rilasciato per prova',
    });
    expect(annulled.statusCode, annulled.body).toBe(200);
    expect(
      (await req('POST', `${base()}/${c!.id}/annulla`, { motivo: 'Di nuovo' })).statusCode,
    ).toBe(409);
    const text = await pdfText(
      new Uint8Array((await req('GET', `${base()}/${c!.id}/pdf`)).rawPayload),
    );
    expect(text).toMatch(/ANNULLATO il \d{2}\/\d{2}\/\d{4}: Rilasciato per prova/);
  });

  it('dati mancanti e campi sbagliati si dicono prima del rilascio; la segreteria non rilascia', async () => {
    const values = { modello: studioKey, valori: { testo: 'x' }, luogo: 'Comune di prova' };
    expect((await req('POST', base(), values, secretary)).statusCode).toBe(403);
    const empty = await req('POST', base(), { ...values, valori: {} });
    expect(empty.statusCode).toBe(400);
    expect(empty.json<{ dettagli: { problemi: string[] } }>().dettagli.problemi).toEqual([
      'Testo: da compilare',
    ]);
    const unknown = await req('POST', base(), { ...values, modello: 'modello-che-non-esiste' });
    expect(unknown.statusCode).toBe(404);
    const noPlace = await req('POST', base(), { ...values, luogo: '' });
    expect(noPlace.statusCode).toBe(400);
  });

  it('validità: fino al giorno prima della stessa data, N mesi dopo', () => {
    expect(validityEnd('2026-11-18', 12)).toBe('2027-11-17');
    expect(validityEnd('2026-01-31', 1)).toBe('2026-02-28');
    expect(validityEnd('2028-02-29', 12)).toBe('2029-02-28');
  });
});
