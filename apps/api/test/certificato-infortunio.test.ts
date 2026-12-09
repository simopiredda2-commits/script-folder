import { buildFiscalCode, INAIL_ITALY } from '@mmg/domain';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessLog,
  archiveGrant,
  doctorProfile,
  patient,
  referenceDataset,
  refInailAsl,
  refInailMunicipality,
  refInailNation,
  refInailPostalCode,
  studio,
  workInjuryCertificate,
  workInjuryFile,
} from '../src/db/schema';
import { studioDate } from '../src/prescriptions/rules-check';
import { addImaginaryInailTowns } from '../src/reference/imaginary-towns';
import { ReferenceData } from '../src/reference/lookup';
import { createWorkInjuryService, phoneFromRegistry } from '../src/work-injury/service';
import { middayOf } from './helpers/dates';
import { pdfText } from './helpers/pdf-text';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Certificato di infortunio all'INAIL nel servizio (D318): bozza proposta dalla cartella con le
 * tabelle dell'INAIL, controlli, file XML per l'invio dal sito dell'INAIL, protocollo, riapertura,
 * scarto, permessi, registro degli accessi e Oggi. Le righe delle tabelle sono quelle vere dei file
 * dell'INAIL (le stesse dei dati d'esempio delle banche dati); il lavoratore è inventato.
 */
// Nati in comuni immaginari (X001, X002), come i pazienti generati: il codice fiscale non può
// essere di una persona vera (regola 1).
const WORKER_CF = buildFiscalCode({
  surname: 'Inventato',
  name: 'Lavoratore',
  birthDate: '1985-07-09',
  sex: 'M',
  placeCode: 'X001',
});
const DOCTOR_CF = buildFiscalCode({
  surname: 'Marchi',
  name: 'Elena',
  birthDate: '1970-03-04',
  sex: 'F',
  placeCode: 'X002',
});

/** Un errore del database con il suo messaggio, che Drizzle mette nella causa. */
async function rejectsWith(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  try {
    await promise;
  } catch (err) {
    const e = err as { message: string; cause?: { message: string } };
    expect(e.cause?.message ?? e.message).toMatch(pattern);
    return;
  }
  throw new Error(`Doveva fallire con ${pattern}`);
}

describe('certificato di infortunio all’INAIL (D318)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let titolare: string;
  let segreteria: string;
  let sostituto: string;
  let today: string;

  const req = (cookie: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

  /** Le quattro tabelle dell'INAIL, con le righe vere che servono alle prove. */
  async function inailTables() {
    const dataset = async (kind: string, series: string, rows: number) =>
      (
        await t.db
          .insert(referenceDataset)
          .values({
            kind,
            series,
            title: `Tabella INAIL di prova (${kind})`,
            mappingVersion: '1',
            origin: 'sync',
            sha256: `prova-${series}`,
            bytes: 1,
            validFrom: '2026-05-22',
            validFromBasis: 'scaricamento',
            rows,
            importedBy: 'prova',
          })
          .returning()
      )[0]!.id;
    const comuni = await dataset('inail_comuni', 'inail-comuni', 4);
    await t.db.insert(refInailMunicipality).values(
      [
        ['TO', '001272', 'TORINO', 'L219', '1889-08-12', null, 'A'],
        ['RM', '058091', 'ROMA', 'H501', '1884-09-11', null, 'A'],
        ['CA', '092003', 'ASSEMINI', 'A474', '1974-08-20', '2025-12-31', 'I'],
        ['CA', '118002', 'ASSEMINI', 'A474', '2026-01-01', null, 'A'],
      ].map(([provinceAbbr, istatCode, name, cadastralCode, validFrom, validTo, status]) => ({
        datasetId: comuni,
        provinceAbbr,
        istatCode: istatCode!,
        name: name!,
        cadastralCode: cadastralCode!,
        validFrom: validFrom!,
        validTo,
        status: status!,
      })),
    );
    const asl = await dataset('inail_asl', 'inail-asl', 5);
    await t.db.insert(refInailAsl).values(
      [
        ['TO', '001272', 'TORINO', 'TO301', "ASL CITTA' DI TORINO"],
        ['RM', '058091', 'ROMA', 'RM203', 'ROMA 3'],
        ['RM', '058091', 'ROMA', 'RM201', 'ROMA 1'],
        ['RM', '058091', 'ROMA', 'RM202', 'ROMA 2'],
        ['CA', '118002', 'ASSEMINI', 'CA308', 'ASL8 DI CAGLIARI'],
      ].map(([provinceAbbr, istatCode, name, aslCode, aslName]) => ({
        datasetId: asl,
        provinceAbbr,
        istatCode: istatCode!,
        name: name!,
        aslCode: aslCode!,
        aslName,
      })),
    );
    const cap = await dataset('inail_cap', 'inail-cap', 3);
    await t.db.insert(refInailPostalCode).values(
      [
        ['TO', '001272', 'TORINO', '10121', '11500', 'TORINO CENTRO'],
        ['TO', '001272', 'TORINO', '10156', '11580', 'TORINO NORD'],
        ['RM', '058091', 'ROMA', '00120', '24400', 'ROMA CENTRO'],
      ].map(([provinceAbbr, istatCode, name, postalCode, branchCode, branchName]) => ({
        datasetId: cap,
        provinceAbbr,
        istatCode: istatCode!,
        name: name!,
        postalCode: postalCode!,
        branchCode,
        branchName,
      })),
    );
    const nazioni = await dataset('inail_nazioni', 'inail-nazioni', 2);
    await t.db.insert(refInailNation).values([
      { datasetId: nazioni, code: 'W001', nation: 'ITALIA', citizenship: 'ITALIANA' },
      {
        datasetId: nazioni,
        code: 'Z404',
        nation: "STATI UNITI D'AMERICA",
        citizenship: 'STATUNITENSE',
      },
    ]);
  }

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db, {}, { clockAt: middayOf(new Date()) });
    today = studioDate(s.clock.now());
    await inailTables();
    // I comuni immaginari dei pazienti di prova, come nelle banche dati d'esempio.
    expect(await addImaginaryInailTowns(t.db, 'prova')).toBe(999);
    expect(await addImaginaryInailTowns(t.db, 'prova')).toBe(0);
    // Il paziente ricco con i dati che le tabelle conoscono: nato nel comune immaginario 1, residente
    // a Torino.
    await t.db
      .update(patient)
      .set({
        fiscalCode: WORKER_CF,
        lastName: 'Inventato',
        firstName: 'Lavoratore',
        sex: 'M',
        birthDate: '1985-07-09',
        birthPlaceCode: 'X001',
        birthPlaceName: 'Comune immaginario 1',
        residenceStreet: 'Via delle Prove',
        residenceNumber: '1',
        residencePostalCode: '10121',
        residenceTown: 'Torino',
        residenceProvince: 'TO',
        // Come i pazienti generati: prefisso 000, che nessun numero vero ha.
        phone: '+39 000 0000000',
        email: 'lavoratore@example.invalid',
        occupation: 'Magazziniere',
      })
      .where(eq(patient.id, s.richPatient));
    await t.db
      .update(studio)
      .set({ municipality: 'Torino', province: 'TO' })
      .where(eq(studio.id, s.studioId));
    await t.db
      .update(doctorProfile)
      .set({ fiscalCode: DOCTOR_CF, lastName: 'Marchi', firstName: 'Elena' })
      .where(eq(doctorProfile.userId, s.users.titolare.id));
    titolare = await login(s, 'titolare');
    segreteria = await login(s, 'segreteria');
    sostituto = await login(s, 'sostituto');
  }, 60_000);
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  /** Il certificato completo per il file: la bozza proposta più quello che scrive il medico. */
  const complete = (proposed: Record<string, unknown>) => ({
    ...proposed,
    diagnosis: 'Distorsione della caviglia destra',
    objectiveExam: 'Tumefazione e dolore alla mobilizzazione',
    prognosis: { kind: 'normal', start: today, end: today },
    event: {
      date: today,
      time: '10:30',
      place: 'Magazzino',
      location: { nation: INAIL_ITALY, istatCode: '001272' },
      causes: 'Caduta da una scala durante lo scarico della merce',
    },
    worker: { ...(proposed.worker as object), citizenship: INAIL_ITALY },
  });

  let draftId: string;
  let proposed: Record<string, unknown>;

  it('la bozza proposta dalla cartella: comuni dalle tabelle dell’INAIL, ASL unica, telefono', async () => {
    const res = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/infortuni`);
    expect(res.statusCode, res.body).toBe(201);
    const c = res.json();
    draftId = c.id;
    // La bozza vuota dello scenario ha l'1: il progressivo del medico va avanti.
    expect(c).toMatchObject({ stato: 'draft', identificativo: '2', tipo: 'P', dataVisita: today });
    expect(c.termine.stato).toBe('in_time');
    proposed = c.certificato;
    expect(proposed).not.toHaveProperty('doctor');
    expect(c.medico).toEqual({ fiscalCode: DOCTOR_CF, lastName: 'Marchi', firstName: 'Elena' });
    expect(proposed).toMatchObject({
      visitIstat: '001272',
      prognosis: { kind: 'none' },
      employer: { task: 'Magazziniere' },
      worker: {
        fiscalCode: WORKER_CF,
        birthPlace: { nation: INAIL_ITALY, istatCode: '999001' },
        phone: { prefix: '39', number: '0000000000' },
        mobile: null,
        email: 'lavoratore@example.invalid',
        citizenship: '',
        residence: {
          street: 'Via delle Prove',
          number: '1',
          postalCode: '10121',
          place: { nation: INAIL_ITALY, istatCode: '001272' },
          asl: 'TO301',
        },
      },
    });
  });

  it('la segreteria non scrive e non legge i certificati di infortunio, e il registro lo dice', async () => {
    const res = await req(segreteria, 'GET', `/api/pazienti/${s.richPatient}/infortuni`);
    expect(res.statusCode).toBe(403);
    const created = await req(segreteria, 'POST', `/api/pazienti/${s.richPatient}/infortuni`);
    expect(created.statusCode).toBe(403);
    const rows = await t.db
      .select({ action: accessLog.action, outcome: accessLog.outcome })
      .from(accessLog)
      .where(
        and(
          eq(accessLog.userId, s.users.segreteria.id),
          eq(accessLog.patientId, s.richPatient),
          sql`${accessLog.action} like '%infortunio%'`,
        ),
      );
    expect(rows).toEqual(
      expect.arrayContaining([
        { action: 'lettura_certificati_infortunio', outcome: 'negato' },
        { action: 'bozza_certificato_infortunio', outcome: 'negato' },
      ]),
    );
  });

  it('i controlli: quelli dello schema e quelli delle tabelle dell’INAIL', async () => {
    let res = await req(titolare, 'POST', `/api/infortuni/${draftId}/controlla`);
    expect(res.statusCode).toBe(200);
    const fields = (r: typeof res) =>
      (r.json().problemi as { field: string }[]).map((p) => p.field);
    expect(fields(res)).toEqual(
      expect.arrayContaining(['Diagnosi', 'Lavoratore.Anagrafica.Cittadinanza']),
    );
    expect(res.json().avvisi).toEqual([]);
    const body = complete(proposed);
    res = await req(titolare, 'PUT', `/api/infortuni/${draftId}`, { certificato: body });
    expect(res.statusCode, res.body).toBe(200);
    res = await req(titolare, 'POST', `/api/infortuni/${draftId}/controlla`);
    expect(res.json().problemi).toEqual([]);
    // L'ASL di un altro comune: lo dice la tabella dell'INAIL.
    const wrong = structuredClone(body) as typeof body & { worker: { residence: { asl: string } } };
    wrong.worker.residence.asl = 'RM201';
    await req(titolare, 'PUT', `/api/infortuni/${draftId}`, { certificato: wrong });
    res = await req(titolare, 'POST', `/api/infortuni/${draftId}/controlla`);
    expect(res.json().problemi).toEqual([
      {
        field: 'Lavoratore.ResidenzaLavoratore.ASL',
        message: 'Residenza: l’ASL del comune è TO301',
      },
    ]);
    // Con un problema il file non si fa.
    const file = await req(titolare, 'POST', '/api/infortuni-file', { certificati: [draftId] });
    expect(file.statusCode).toBe(422);
    expect(file.json().dettagli.certificati[0].problemi[0].field).toBe(
      'Lavoratore.ResidenzaLavoratore.ASL',
    );
    await req(titolare, 'PUT', `/api/infortuni/${draftId}`, { certificato: body });
  });

  let fileId: string;
  it('il file XML per l’invio dal sito dell’INAIL: scritto, conservato, scaricato solo dal suo medico', async () => {
    const res = await req(titolare, 'POST', '/api/infortuni-file', { certificati: [draftId] });
    expect(res.statusCode, res.body).toBe(201);
    fileId = res.json().id;
    expect(res.json()).toMatchObject({
      nome: `certificati-infortunio-${today}-1.xml`,
      certificati: 1,
    });
    const c = (await req(titolare, 'GET', `/api/infortuni/${draftId}`)).json();
    expect(c).toMatchObject({
      stato: 'file',
      fileId,
      protocolloDaSegnare: true,
      modificabile: false,
    });
    const xml = await req(titolare, 'GET', `/api/infortuni-file/${fileId}`);
    expect(xml.statusCode).toBe(200);
    expect(xml.headers['content-type']).toContain('application/xml');
    expect(xml.headers['content-disposition']).toContain(`certificati-infortunio-${today}-1.xml`);
    expect(xml.body).toContain(
      '<IdentificativoCertificatoUtente>2</IdentificativoCertificatoUtente>',
    );
    expect(xml.body).toContain(`<CodiceFiscale>${WORKER_CF}</CodiceFiscale>`);
    // Il file resta com'è stato scritto: con la sua impronta, e non si cambia.
    const [stored] = await t.db.select().from(workInjuryFile).where(eq(workInjuryFile.id, fileId));
    expect(stored!.xml).toBe(xml.body);
    await rejectsWith(
      t.db.execute(sql`update work_injury_file set xml = '' where id = ${fileId}`),
      /non si modificano/,
    );
    // Il sostituto lavora sull'archivio ma il file è del titolare: negato, e il registro lo dice.
    const other = await req(sostituto, 'GET', `/api/infortuni-file/${fileId}`);
    expect(other.statusCode).toBe(403);
    const [denied] = await t.db
      .select({ outcome: accessLog.outcome })
      .from(accessLog)
      .where(
        and(
          eq(accessLog.userId, s.users.sostituto.id),
          eq(accessLog.action, 'scaricamento_file_infortunio'),
        ),
      );
    expect(denied?.outcome).toBe('negato');
  });

  it('il protocollo dell’INAIL: nella sua forma, e il certificato è inviato', async () => {
    let res = await req(titolare, 'POST', `/api/infortuni/${draftId}/protocollo`, {
      protocollo: '12345',
      inviatoIl: today,
    });
    expect(res.statusCode).toBe(400);
    const protocol = `E.INAIL.11500.${today.slice(8, 10)}/${today.slice(5, 7)}/${today.slice(0, 4)}.0000001`;
    res = await req(titolare, 'POST', `/api/infortuni/${draftId}/protocollo`, {
      protocollo: protocol,
      inviatoIl: today,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      stato: 'sent',
      protocollo: protocol,
      inviatoIl: today,
      termine: { stato: null },
      continuabile: true,
    });
    // Inviato: non si modifica e non si scarta.
    expect(
      (await req(titolare, 'PUT', `/api/infortuni/${draftId}`, { tipo: 'C' })).statusCode,
    ).toBe(409);
    expect(
      (
        await req(titolare, 'POST', `/api/infortuni/${draftId}/scarta`, {
          motivo: 'Prova di scarto',
        })
      ).statusCode,
    ).toBe(409);
  });

  it('la copia per il lavoratore e il foglio per il datore di lavoro, senza la diagnosi', async () => {
    const text = async (per: string) => {
      const res = await req(titolare, 'GET', `/api/infortuni/${draftId}/copia?per=${per}`);
      expect(res.statusCode, res.body.slice(0, 200)).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      return (await pdfText(res.rawPayload)).replace(/\s+/g, ' ');
    };
    const day = `${today.slice(8, 10)}/${today.slice(5, 7)}/${today.slice(0, 4)}`;
    const copy = await text('lavoratore');
    // In testa i tre dati che il lavoratore dà al datore di lavoro (circolare INAIL 10/2016).
    expect(copy).toContain('Numero identificativo del certificato: 2');
    expect(copy).toContain(`Data di rilascio: ${day}`);
    expect(copy).toContain(`Giorni di prognosi: 1 giorno, dal ${day} al ${day}`);
    // Il protocollo e i nomi dei codici, dalle tabelle dell'INAIL.
    expect(copy).toMatch(/Protocollo dell’INAIL: E\.INAIL\.11500\./);
    expect(copy).toContain('Comune della visita: TORINO (TO)');
    expect(copy).toContain('Cittadinanza: ITALIANA');
    expect(copy).toContain('Diagnosi: Distorsione della caviglia destra');
    const slip = await text('datore');
    expect(slip).toContain('Numero identificativo del certificato: 2');
    expect(slip).toContain(`Giorni di prognosi: 1 giorno, dal ${day} al ${day}`);
    expect(slip).toContain(WORKER_CF);
    // Al datore di lavoro niente diagnosi, esame obiettivo, cause dell'evento.
    for (const secret of ['Distorsione', 'Tumefazione', 'scala', 'Diagnosi'])
      expect(slip, secret).not.toContain(secret);
    // Nel registro, ognuna con la sua azione.
    const rows = await t.db
      .select({ action: accessLog.action })
      .from(accessLog)
      .where(
        and(
          eq(accessLog.userId, s.users.titolare.id),
          sql`${accessLog.action} like 'stampa_%infortunio%'`,
        ),
      );
    expect(rows.map((r) => r.action).sort()).toEqual([
      'stampa_certificato_infortunio',
      'stampa_dati_infortunio_datore',
    ]);
    // Una bozza può ancora cambiare: niente copia (la bozza vuota dello scenario).
    expect(
      (await req(titolare, 'GET', `/api/infortuni/${s.draftWorkInjury}/copia`)).statusCode,
    ).toBe(409);
    // La segreteria non la stampa.
    expect((await req(segreteria, 'GET', `/api/infortuni/${draftId}/copia`)).statusCode).toBe(403);
  });

  it('il continuativo dello stesso infortunio: stessi dati, prognosi nuova, il primo collegato', async () => {
    const res = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/infortuni`, {
      continuaDa: draftId,
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      tipo: 'C',
      identificativo: '3',
      primoId: draftId,
      certificato: { prognosis: { kind: 'none' }, diagnosis: 'Distorsione della caviglia destra' },
    });
  });

  it('riaprire un certificato nel file e scartare una bozza: i dati restano', async () => {
    const created = (
      await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/infortuni`)
    ).json();
    await req(titolare, 'PUT', `/api/infortuni/${created.id}`, { certificato: complete(proposed) });
    const file = await req(titolare, 'POST', '/api/infortuni-file', { certificati: [created.id] });
    expect(file.statusCode, file.body).toBe(201);
    let res = await req(titolare, 'POST', `/api/infortuni/${created.id}/riapri`);
    expect(res.json()).toMatchObject({ stato: 'draft', modificabile: true });
    res = await req(titolare, 'POST', `/api/infortuni/${created.id}/scarta`, { motivo: 'no' });
    expect(res.statusCode).toBe(400);
    res = await req(titolare, 'POST', `/api/infortuni/${created.id}/scarta`, {
      motivo: 'Visita registrata per errore',
    });
    expect(res.json()).toMatchObject({
      stato: 'discarded',
      scarto: { motivo: 'Visita registrata per errore' },
      termine: { stato: null },
    });
    await rejectsWith(
      t.db.delete(workInjuryCertificate).where(eq(workInjuryCertificate.id, created.id)),
      /non si cancellano/,
    );
  });

  it('il certificato è del medico che lo ha scritto: gli altri lo leggono, non lo cambiano', async () => {
    // Il sostituto, autorizzato sull'archivio, ne scrive uno a suo nome, con il suo progressivo.
    const mine = await req(sostituto, 'POST', `/api/pazienti/${s.richPatient}/infortuni`);
    expect(mine.statusCode, mine.body).toBe(201);
    expect(mine.json()).toMatchObject({ identificativo: '1', medicoId: s.users.sostituto.id });
    const read = await req(titolare, 'GET', `/api/infortuni/${mine.json().id}`);
    expect(read.statusCode).toBe(200);
    const edit = await req(titolare, 'PUT', `/api/infortuni/${mine.json().id}`, { tipo: 'D' });
    expect(edit.statusCode).toBe(403);
    const [denied] = await t.db
      .select({ outcome: accessLog.outcome, details: accessLog.details })
      .from(accessLog)
      .where(
        and(
          eq(accessLog.userId, s.users.titolare.id),
          eq(accessLog.action, 'modifica_certificato_infortunio'),
          eq(accessLog.outcome, 'negato'),
        ),
      );
    expect(denied?.details).toMatchObject({ motivo: 'il certificato è di un altro medico' });
  });

  it('un file porta i certificati di un archivio solo', async () => {
    // Il sostituto autorizzato anche sull'archivio del collega.
    const day = 86_400_000;
    await t.db.insert(archiveGrant).values({
      archiveId: s.archives.collega,
      granteeUserId: s.users.sostituto.id,
      kind: 'substitution',
      validFrom: new Date(s.clock.now().getTime() - day),
      validTo: new Date(s.clock.now().getTime() + day),
      reason: 'Ferie del collega',
      grantedBy: s.users.collega.id,
    });
    const a = (await req(sostituto, 'POST', `/api/pazienti/${s.richPatient}/infortuni`)).json();
    const b = await req(sostituto, 'POST', `/api/pazienti/${s.patients.collega[0]}/infortuni`);
    expect(b.statusCode, b.body).toBe(201);
    const res = await req(sostituto, 'POST', '/api/infortuni-file', {
      certificati: [a.id, b.json().id],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errore).toMatch(/un archivio solo/);
  });

  it('il primo numero del medico: chi ha già mandato certificati con un altro programma', async () => {
    let res = await req(titolare, 'GET', '/api/infortuni-impostazioni');
    expect(res.json()).toEqual({ primoNumero: null, prossimoNumero: 5 });
    res = await req(titolare, 'PUT', '/api/infortuni-impostazioni', { primoNumero: 120 });
    expect(res.json()).toEqual({ primoNumero: 120, prossimoNumero: 120 });
    // Due bozze insieme non prendono lo stesso numero.
    const [x, y] = await Promise.all([
      req(titolare, 'POST', `/api/pazienti/${s.richPatient}/infortuni`),
      req(titolare, 'POST', `/api/pazienti/${s.richPatient}/infortuni`),
    ]);
    expect([x.json().identificativo, y.json().identificativo].sort()).toEqual(['120', '121']);
    expect((await req(segreteria, 'GET', '/api/infortuni-impostazioni')).statusCode).toBe(403);
    expect(
      (await req(titolare, 'PUT', '/api/infortuni-impostazioni', { primoNumero: 0 })).statusCode,
    ).toBe(400);
  });

  it('in Oggi i certificati del medico non ancora arrivati all’INAIL, con il termine', async () => {
    let res = await req(titolare, 'GET', '/api/oggi');
    expect(res.statusCode, res.body).toBe(200);
    const pending = res.json().code.infortuniDaInviare as {
      identificativo: string;
      statoTermine: string;
    }[];
    // La bozza vuota dello scenario, il continuativo, le due bozze del primo numero.
    expect(pending.map((p) => p.identificativo).sort()).toEqual(['1', '120', '121', '3']);
    expect(pending.every((p) => p.statoTermine === 'in_time')).toBe(true);
    expect((await req(segreteria, 'GET', '/api/oggi')).json().code.infortuniDaInviare).toBeNull();
    // Una visita di tre giorni fa: il termine è passato.
    await t.db.execute(
      sql`update work_injury_certificate set visit_date = visit_date - 3 where identifier = '3' and doctor_user_id = ${s.users.titolare.id}`,
    );
    res = await req(titolare, 'GET', '/api/oggi');
    const late = (
      res.json().code.infortuniDaInviare as { identificativo: string; statoTermine: string }[]
    )
      .filter((p) => p.statoTermine === 'late')
      .map((p) => p.identificativo);
    expect(late).toEqual(['3']);
  });

  it('senza le tabelle dell’INAIL i codici non si controllano, e lo si dice', async () => {
    const service = createWorkInjuryService({ db: t.db, now: s.clock.now });
    const actor = {
      userId: s.users.titolare.id,
      studioId: s.studioId,
      roles: ['owner_doctor' as const],
      displayName: 'Titolare',
      sessionId: 'prova',
      workstation: 'prova',
      mustChangePassword: false,
    };
    const res = await service.checkOnly(actor, draftId);
    expect(res.avvisi).toEqual([
      'Le tabelle di decodifica dell’INAIL non sono nelle banche dati: comuni, ASL, CAP e nazioni non sono controllati',
    ]);
  });

  it('con le voci «Lavoro» la bozza propone il datore di lavoro dell’attività in corso (D420)', async () => {
    for (const body of [
      {
        tipo: 'lavoro',
        datore: 'Datore concluso di prova',
        dal: '2001-01-01',
        al: '2010-12-31',
        assicurato: 'dipendente',
        mansione: 'Mansione conclusa di prova',
      },
      {
        tipo: 'lavoro',
        datore: 'Magazzini di prova S.r.l.',
        dal: '2011-01-01',
        assicurato: 'dipendente',
        via: 'Via di Prova',
        civico: '7',
        cap: '10121',
        comune: '001272',
        mansione: 'Carrellista',
      },
    ]) {
      const r = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/voci`, {
        data: today,
        ...body,
      });
      expect(r.statusCode, r.body).toBe(201);
    }
    const res = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/infortuni`);
    expect(res.statusCode, res.body).toBe(201);
    // Torino ha una sola ASL: si propone.
    expect(res.json().certificato.employer).toEqual({
      name: 'Magazzini di prova S.r.l.',
      street: 'Via di Prova',
      number: '7',
      postalCode: '10121',
      istatCode: '001272',
      asl: 'TO301',
      task: 'Carrellista',
    });
    // Un'attività in corso cominciata dopo, a Roma, che ha tre ASL: l'ASL la sceglie il medico.
    const rome = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/voci`, {
      tipo: 'lavoro',
      data: today,
      datore: 'Uffici di prova S.p.A.',
      dal: '2015-01-01',
      assicurato: 'dipendente',
      comune: '058091',
    });
    expect(rome.statusCode, rome.body).toBe(201);
    const again = await req(titolare, 'POST', `/api/pazienti/${s.richPatient}/infortuni`);
    expect(again.statusCode, again.body).toBe(201);
    expect(again.json().certificato.employer).toEqual({
      name: 'Uffici di prova S.p.A.',
      street: null,
      number: null,
      postalCode: null,
      istatCode: '058091',
      asl: null,
      task: 'Magazziniere',
    });
  });
});

describe('tabelle dell’INAIL non tutte importate (D318)', () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.drop();
  });

  const dataset = async (kind: string, series: string) =>
    (
      await t.db
        .insert(referenceDataset)
        .values({
          kind,
          series,
          title: `Tabella INAIL di prova (${kind})`,
          mappingVersion: '1',
          origin: 'sync',
          sha256: `prova-${series}`,
          bytes: 1,
          validFrom: '2026-05-22',
          validFromBasis: 'scaricamento',
          rows: 1,
          importedBy: 'prova',
        })
        .returning()
    )[0]!.id;

  it('senza una delle quattro tabelle le ricerche rispondono vuote e la disponibilità lo dice', async () => {
    const ref = new ReferenceData(t.db);
    const day = studioDate(new Date());
    await t.db.insert(refInailMunicipality).values({
      datasetId: await dataset('inail_comuni', 'inail-comuni'),
      provinceAbbr: 'TO',
      istatCode: '001272',
      name: 'TORINO',
      cadastralCode: 'L219',
      validFrom: '1889-08-12',
      validTo: null,
      status: 'A',
    });
    await t.db.insert(refInailPostalCode).values({
      datasetId: await dataset('inail_cap', 'inail-cap'),
      provinceAbbr: 'TO',
      istatCode: '001272',
      name: 'TORINO',
      postalCode: '10121',
      branchCode: '11500',
      branchName: 'TORINO CENTRO',
    });
    await t.db.insert(refInailNation).values({
      datasetId: await dataset('inail_nazioni', 'inail-nazioni'),
      code: 'W001',
      nation: 'ITALIA',
      citizenship: 'ITALIANA',
    });
    // Manca la tabella delle ASL: i controlli non si possono fare, e nemmeno le ricerche.
    expect(await ref.inailAvailable(day)).toBe(false);
    expect(await ref.searchInailMunicipalities('tor', day, day)).toEqual([]);
    expect(await ref.searchInailNations('ital', day)).toEqual([]);
    expect(await ref.inailTables({ istat: ['001272'], nations: ['W001'] }, day)).toBeUndefined();
    expect(await ref.inailBirthPlace('L219', '1985-07-09', day)).toBeUndefined();
    await t.db.insert(refInailAsl).values({
      datasetId: await dataset('inail_asl', 'inail-asl'),
      provinceAbbr: 'TO',
      istatCode: '001272',
      name: 'TORINO',
      aslCode: 'TO301',
      aslName: "ASL CITTA' DI TORINO",
    });
    expect(await ref.inailAvailable(day)).toBe(true);
    expect((await ref.searchInailMunicipalities('tor', day, day)).map((m) => m.name)).toEqual([
      'TORINO',
    ]);
    // Prima che le tabelle fossero in uso non c'è niente.
    expect(await ref.inailAvailable('2026-05-21')).toBe(false);
  });
});

describe('telefono dall’anagrafica per il certificato di infortunio (D318)', () => {
  it('numeri italiani con il prefisso 39; gli altri li scrive il medico', () => {
    expect(phoneFromRegistry('300 0000')).toEqual({
      kind: 'mobile',
      phone: { prefix: '39', number: '3000000' },
    });
    expect(phoneFromRegistry('+39 000 000000')).toEqual({
      kind: 'phone',
      phone: { prefix: '39', number: '000000000' },
    });
    expect(phoneFromRegistry('0039 300-0000')).toEqual({
      kind: 'mobile',
      phone: { prefix: '39', number: '3000000' },
    });
    for (const other of ['+41 00 000 00 00', '', null, '12345', '800 000 000'])
      expect(phoneFromRegistry(other), String(other)).toBeNull();
  });
});
