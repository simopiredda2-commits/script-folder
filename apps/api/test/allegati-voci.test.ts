import { createHash } from 'node:crypto';
import { ATTACHMENT_MAX_BYTES } from '@mmg/domain';
import { and, eq, sql } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { itemAttachmentsForChronology } from '../src/clinical/item-attachments';
import {
  accessLog,
  attachment,
  changeHistory,
  historicalPrescription,
  prescription,
  prescriptionLine,
  therapy,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { packsCoverages } from '../src/prescriptions/coverage';
import { studioDate } from '../src/prescriptions/rules-check';
import type { ReferenceData } from '../src/reference/lookup';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Allegati sulla singola voce (D376, D389): sui farmaci in terapia e sui farmaci, le visite e gli
 * esami prescritti, anche dalla riga di una ricetta preparata; la segreteria allega, il medico
 * apre, cambia il nome e toglie; nulla si cancella. L'esportazione con o senza i file (D380). Le
 * note del medico, il promemoria e la data in cui finiscono le confezioni sulla terapia.
 */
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

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);
const file = (nome: string) => ({
  nome,
  tipo: 'application/pdf',
  contenuto: pdf(nome).toString('base64'),
});
const shift = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const AIC = '000000017';
const DRUG = 'Farmaco occasionale di prova';

describe('allegati sulle voci (D376, D389)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let today: string;
  let normal: string;
  let reserved: string;
  let draftLine: string;
  let occasionalLine: string;
  let reservedLine: string;
  let first: string;
  let occasional: string;
  let created: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    today = studioDate(s.clock.now());
    const therapies = await t.db.select().from(therapy).where(eq(therapy.patientId, s.richPatient));
    normal = therapies.find((x) => !x.reserved)!.id;
    reserved = therapies.find((x) => x.reserved)!.id;
    [{ id: draftLine }] = (await t.db
      .select({ id: prescriptionLine.id })
      .from(prescriptionLine)
      .where(eq(prescriptionLine.prescriptionId, s.draftPrescription))) as [{ id: string }];
    const author = s.users.titolare.id;
    await withActor(t.db, author, async (tx) => {
      const draft = async (kind: 'pharma_ssn' | 'specialist_ssn') =>
        (
          await tx
            .insert(prescription)
            .values({
              patientId: s.richPatient,
              archiveId: s.archives.titolare,
              kind,
              preparedBy: author,
            })
            .returning({ id: prescription.id })
        )[0]!.id;
      const pharma = await draft('pharma_ssn');
      const specialist = await draft('specialist_ssn');
      const lines = await tx
        .insert(prescriptionLine)
        .values([
          { prescriptionId: pharma, position: 1, drugAic: AIC, drugName: DRUG, quantity: 1 },
          {
            prescriptionId: pharma,
            position: 2,
            therapyId: reserved,
            drugName: 'Farmaco riservato di prova',
            quantity: 1,
          },
          {
            prescriptionId: specialist,
            position: 1,
            serviceCode: '89.7',
            serviceDescription: 'Visita di prova',
            quantity: 1,
          },
        ])
        .returning({ id: prescriptionLine.id });
      occasionalLine = lines[0]!.id;
      reservedLine = lines[1]!.id;
      // Lo stesso farmaco e la visita, prescritti con un altro programma: le voci degli elenchi.
      await tx.insert(historicalPrescription).values([
        {
          patientId: s.richPatient,
          archiveId: s.archives.titolare,
          kind: 'farmaco',
          prescribedOn: shift(today, -10),
          drugAic: AIC,
          drugName: DRUG,
          quantity: 2,
          sourceProgram: 'Programma di prova',
          recordedBy: author,
        },
        {
          patientId: s.richPatient,
          archiveId: s.archives.titolare,
          kind: 'prestazione',
          prescribedOn: shift(today, -10),
          serviceCode: '89.7',
          serviceDescription: 'Visita di prova',
          sourceProgram: 'Programma di prova',
          recordedBy: author,
        },
      ]);
    });
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const base = () => `/api/pazienti/${s.richPatient}/allegati-voce`;
  const get = (cookie: string, url: string) =>
    s.app.inject({ method: 'GET', url, headers: { cookie } });
  const post = (cookie: string, url: string, payload: unknown) =>
    s.app.inject({ method: 'POST', url, headers: { cookie }, payload: payload as object });
  const list = async (cookie: string, query: string) => {
    const res = await get(cookie, `${base()}?${query}`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{
      allegati: { id: string; nome: string; dimensione: number; aggiuntoDa: string | null }[];
      puoAllegare: boolean;
      puoAprire: boolean;
    }>();
  };
  const add = async (cookie: string, payload: object) => {
    const res = await post(cookie, base(), payload);
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const row = async (id: string) =>
    (await t.db.select().from(attachment).where(eq(attachment.id, id)))[0]!;
  const logged = async (action: string, userId = s.users.titolare.id) =>
    (
      await t.db
        .select()
        .from(accessLog)
        .where(
          and(
            eq(accessLog.action, action),
            eq(accessLog.userId, userId),
            eq(accessLog.patientId, s.richPatient),
          ),
        )
    ).length;
  const drugs = async (cookie = doctor) =>
    (await get(cookie, `/api/pazienti/${s.richPatient}/farmaci-prescritti`)).json<{
      farmaci: { chiave: string; allegati: number }[];
    }>().farmaci;

  it('il medico allega alla terapia, vede l’elenco e apre il file: ogni passo si registra', async () => {
    first = await add(doctor, { terapia: normal, file: file('Lettera dello specialista.pdf') });
    const l = await list(doctor, `terapia=${normal}`);
    expect(l).toMatchObject({ puoAllegare: true, puoAprire: true });
    expect(l.allegati).toEqual([
      expect.objectContaining({
        id: first,
        nome: 'Lettera dello specialista.pdf',
        dimensione: pdf('Lettera dello specialista.pdf').length,
        aggiuntoDa: expect.any(String),
      }),
    ]);
    const open = await get(doctor, `${base()}/${first}`);
    expect(open.statusCode).toBe(200);
    expect(open.headers['content-type']).toBe('application/pdf');
    expect(open.headers['content-security-policy']).toBe('sandbox');
    expect(open.headers['cache-control']).toBe('no-store');
    expect(open.headers['content-disposition']).toContain('Lettera%20dello%20specialista.pdf');
    expect(Buffer.from(open.rawPayload).equals(pdf('Lettera dello specialista.pdf'))).toBe(true);
    expect(await logged('nuovo_allegato')).toBe(1);
    expect(await logged('lettura_allegati_voce')).toBe(1);
    expect(await logged('lettura_allegato')).toBe(1);
    const r = await row(first);
    expect(r).toMatchObject({ therapyId: normal, itemKey: null, entryId: null });
    expect(r.sha256).toBe(
      createHash('sha256').update(pdf('Lettera dello specialista.pdf')).digest('hex'),
    );
  });

  it('la riga di una ricetta preparata ha la voce dell’elenco: la terapia che la prende', async () => {
    // La bozza del titolare ha lo stesso principio attivo della terapia, senza esserle legata.
    expect((await list(doctor, `riga=${draftLine}`)).allegati.map((a) => a.id)).toEqual([first]);
    const fromLine = await add(doctor, { riga: draftLine, file: file('Esito del controllo.pdf') });
    expect(await row(fromLine)).toMatchObject({ therapyId: normal, itemKey: null });
    expect((await drugs()).find((d) => d.chiave === `terapia:${normal}`)!.allegati).toBe(2);
    const therapies = (await get(doctor, `/api/pazienti/${s.richPatient}/terapie`)).json<{
      terapie: { id: string; allegati: number }[];
    }>().terapie;
    expect(therapies.find((x) => x.id === normal)!.allegati).toBe(2);
  });

  it('un farmaco senza terapia e una prestazione: la chiave della voce; la terapia nata dopo prende i loro allegati', async () => {
    occasional = await add(doctor, { riga: occasionalLine, file: file('Foglietto.pdf') });
    expect(await row(occasional)).toMatchObject({
      therapyId: null,
      itemKind: 'farmaco',
      itemKey: `aic:${AIC}`,
      itemLabel: DRUG,
    });
    const visit = await add(doctor, {
      tipo: 'prestazione',
      chiave: '89.7',
      nomeVoce: 'Visita di prova',
      file: file('Referto della visita.pdf'),
    });
    expect(await row(visit)).toMatchObject({ itemKind: 'prestazione', itemKey: '89.7' });
    const services = (
      await get(doctor, `/api/pazienti/${s.richPatient}/prestazioni-prescritte`)
    ).json<{ prestazioni: { chiave: string; allegati: number }[] }>().prestazioni;
    expect(services.find((p) => p.chiave === '89.7')!.allegati).toBe(1);
    expect((await drugs()).find((d) => d.chiave === `aic:${AIC}`)!.allegati).toBe(1);

    // Il farmaco diventa una terapia: la voce dell'elenco è la terapia, con l'allegato di prima.
    const res = await post(doctor, `/api/pazienti/${s.richPatient}/terapie`, {
      drugAic: AIC,
      drugName: DRUG,
      kind: 'chronic',
      startOn: today,
      unitsPerDay: '1',
      packsPerPrescription: 1,
    });
    expect(res.statusCode, res.body).toBe(201);
    created = res.json<{ id: string }>().id;
    const after = await drugs();
    expect(after.find((d) => d.chiave === `aic:${AIC}`)).toBeUndefined();
    expect(after.find((d) => d.chiave === `terapia:${created}`)!.allegati).toBe(1);
    expect((await list(doctor, `terapia=${created}`)).allegati.map((a) => a.id)).toEqual([
      occasional,
    ]);
    expect((await list(doctor, `riga=${occasionalLine}`)).allegati.map((a) => a.id)).toEqual([
      occasional,
    ]);
  });

  it('la segreteria allega i documenti che riceve, non apre, non cambia il nome e non toglie; le riservate non le vede', async () => {
    const mine = await add(secretary, { terapia: normal, file: file('Lettera arrivata.pdf') });
    expect(await row(mine)).toMatchObject({ createdBy: s.users.segreteria.id });
    const l = await list(secretary, `terapia=${normal}`);
    expect(l).toMatchObject({ puoAllegare: true, puoAprire: false });
    expect(l.allegati.map((a) => a.id)).toContain(mine);
    expect((await get(secretary, `${base()}/${mine}`)).statusCode).toBe(403);
    expect(
      (await post(secretary, `${base()}/nomi`, { nomi: [{ id: mine, nome: 'Altro nome' }] }))
        .statusCode,
    ).toBe(403);
    expect(
      (await post(secretary, `${base()}/togli`, { allegati: [mine], motivo: 'Prova' })).statusCode,
    ).toBe(403);
    // La terapia riservata, e la riga legata a lei, non esistono per chi non legge le riservate.
    expect((await get(secretary, `${base()}?terapia=${reserved}`)).statusCode).toBe(404);
    expect((await get(secretary, `${base()}?riga=${reservedLine}`)).statusCode).toBe(404);
    expect(
      (await post(secretary, base(), { terapia: reserved, file: file('Riservato.pdf') }))
        .statusCode,
    ).toBe(404);
    const hidden = await add(doctor, { riga: reservedLine, file: file('Riservato.pdf') });
    expect(await row(hidden)).toMatchObject({ therapyId: reserved });
    const forSecretary = await itemAttachmentsForChronology(t.db, s.richPatient, false);
    expect(forSecretary.map((x) => x.a.id)).not.toContain(hidden);
    expect(forSecretary.map((x) => x.a.id)).toContain(mine);
    const forDoctor = await itemAttachmentsForChronology(t.db, s.richPatient, true);
    expect(forDoctor.find((x) => x.a.id === hidden)!.voce).toBe(
      'Terapia: Farmaco riservato di prova',
    );
    // Il collega di un altro archivio non arriva alla cartella.
    const colleague = await login(s, 'collega');
    expect((await get(colleague, `${base()}?terapia=${normal}`)).statusCode).toBe(403);
  });

  it('una voce scritta male si ferma; una chiave che le ricette non danno non esiste; il file oltre i 20 MB no', async () => {
    const before = await logged('lettura_allegati_voce');
    for (const q of [
      '',
      `terapia=${normal}&riga=${draftLine}`,
      'tipo=farmaco&chiave=89.7',
      'tipo=prestazione&chiave=aic:1',
      'tipo=farmaco',
      'altro=1',
    ])
      expect((await get(doctor, `${base()}?${q}`)).statusCode, q).toBe(400);
    // Anche le richieste sbagliate entrano nel registro: la guardia viene prima.
    expect(await logged('lettura_allegati_voce')).toBe(before + 6);
    expect((await get(doctor, `${base()}?tipo=farmaco&chiave=aic:999999999`)).statusCode).toBe(404);
    const noName = await post(doctor, base(), {
      tipo: 'prestazione',
      chiave: '89.7',
      file: file('x.pdf'),
    });
    expect(noName.statusCode).toBe(400);
    const big = await post(doctor, base(), {
      terapia: normal,
      file: {
        nome: 'Grande.pdf',
        tipo: 'application/pdf',
        // Un byte oltre il limite: il controllo è sui byte del file, non sul testo in base64.
        contenuto: Buffer.concat([
          pdf('grande'),
          Buffer.alloc(ATTACHMENT_MAX_BYTES + 1 - pdf('grande').length),
        ]).toString('base64'),
      },
    });
    expect(big.statusCode).toBe(400);
    expect(big.body).toMatch(/supera 20 MB/);
  });

  it('cambia il nome e togli: lo storico conserva il nome di prima e il motivo; un allegato tolto non si cambia', async () => {
    const renamed = await post(doctor, `${base()}/nomi`, {
      nomi: [{ id: first, nome: 'Lettera del cardiologo' }],
    });
    expect(renamed.statusCode, renamed.body).toBe(200);
    const [h] = await t.db
      .select()
      .from(changeHistory)
      .where(
        and(
          eq(changeHistory.tableName, 'attachment'),
          eq(changeHistory.rowId, first),
          eq(changeHistory.operation, 'UPDATE'),
        ),
      );
    expect(h!.oldRow).toMatchObject({ filename: 'Lettera dello specialista.pdf' });
    expect(h!.newRow).toMatchObject({ filename: 'Lettera del cardiologo' });
    const reason = 'Documento di un altro paziente (prova)';
    const removed = await post(doctor, `${base()}/togli`, { allegati: [first], motivo: reason });
    expect(removed.statusCode, removed.body).toBe(200);
    expect((await list(doctor, `terapia=${normal}`)).allegati.map((a) => a.id)).not.toContain(
      first,
    );
    expect(await row(first)).toMatchObject({
      removedBy: s.users.titolare.id,
      removeReason: reason,
    });
    expect(
      (await post(doctor, `${base()}/nomi`, { nomi: [{ id: first, nome: 'Ancora' }] })).statusCode,
    ).toBe(409);
    expect(
      (await post(doctor, `${base()}/togli`, { allegati: [first], motivo: reason })).statusCode,
    ).toBe(409);
    // Nella cronologia, con le ricette: il nome di adesso, tolto con il motivo, e il file da aprire.
    const c = (await get(doctor, `/api/pazienti/${s.richPatient}/cronologia?tipo=ricette`)).json<{
      cronologia: {
        id: string;
        tipo: string;
        titolo: string;
        testo: string;
        annullata: boolean;
        apri?: string | null;
      }[];
    }>().cronologia;
    expect(c.find((i) => i.id === first)).toMatchObject({
      tipo: 'attachment',
      titolo: 'Lettera del cardiologo',
      testo: `Terapia: Farmaco di prova 5 mg; tolto: ${reason}`,
      annullata: true,
      apri: `${base()}/${first}`,
    });
  });

  it('il database protegge gli allegati: un paziente solo, cambiano solo il nome e lo stato «tolto»', async () => {
    const author = s.users.titolare.id;
    const other = s.patients.titolare.find((p) => p !== s.richPatient)!;
    const values = {
      patientId: other,
      therapyId: normal,
      filename: 'x.pdf',
      mediaType: 'application/pdf',
      sizeBytes: 1,
      sha256: '0'.repeat(64),
      storageKey: 'database',
    };
    await rejectsWith(
      withActor(t.db, author, (tx) => tx.insert(attachment).values(values)),
      /pazienti diversi/,
    );
    await rejectsWith(
      withActor(t.db, author, (tx) =>
        tx
          .insert(attachment)
          .values({ ...values, patientId: s.richPatient, removedAt: new Date() }),
      ),
      /non nasce tolto/,
    );
    await rejectsWith(
      withActor(t.db, author, (tx) =>
        tx.insert(attachment).values({
          ...values,
          patientId: s.richPatient,
          itemKind: 'farmaco',
          itemKey: `aic:${AIC}`,
          itemLabel: DRUG,
        }),
      ),
      /attachment_one_owner/,
    );
    await rejectsWith(
      withActor(t.db, author, (tx) =>
        tx
          .update(attachment)
          .set({ sha256: '1'.repeat(64) })
          .where(eq(attachment.id, occasional)),
      ),
      /solo il nome/,
    );
    await rejectsWith(
      withActor(t.db, author, (tx) =>
        tx
          .update(attachment)
          .set({ removedAt: null, removedBy: null, removeReason: null })
          .where(eq(attachment.id, first)),
      ),
      /tolto non si cambia/,
    );
    await rejectsWith(
      withActor(t.db, author, (tx) => tx.delete(attachment).where(eq(attachment.id, occasional))),
      /non si cancellano/,
    );
  });

  it('esportazione con i file (per difetto) e senza i file: l’elenco e le impronte restano', async () => {
    type Doc = {
      versione: number;
      allegati_con_i_file: boolean;
      allegati: {
        id: string;
        sha256: string;
        dimensione: number;
        contenuto_base64: string | null;
      }[];
      tabelle: { attachment: { id: string; item_key: string | null; therapy_id: string | null }[] };
    };
    const withFiles = await get(doctor, '/api/esportazione?formato=json');
    expect(withFiles.statusCode).toBe(200);
    const full = withFiles.json<Doc>();
    expect(full).toMatchObject({ versione: 3, allegati_con_i_file: true });
    const one = full.allegati.find((a) => a.id === occasional)!;
    expect(Buffer.from(one.contenuto_base64!, 'base64').equals(pdf('Foglietto.pdf'))).toBe(true);
    expect(full.tabelle.attachment.find((a) => a.id === occasional)).toMatchObject({
      item_key: `aic:${AIC}`,
    });
    // Anche i tolti, nell'elenco e con il file.
    expect(full.allegati.map((a) => a.id)).toContain(first);

    const without = await get(doctor, '/api/esportazione?formato=json&allegati=senza-file');
    expect(without.headers['content-disposition']).toMatch(/-senza-file\.json/);
    const light = without.json<Doc>();
    expect(light.allegati_con_i_file).toBe(false);
    expect(light.allegati.length).toBe(full.allegati.length);
    for (const a of light.allegati) {
      expect(a.contenuto_base64).toBeNull();
      const same = full.allegati.find((x) => x.id === a.id)!;
      expect([a.sha256, a.dimensione]).toEqual([same.sha256, same.dimensione]);
    }
    const [exportLog] = await t.db
      .select()
      .from(accessLog)
      .where(eq(accessLog.action, 'esportazione'))
      .orderBy(sql`${accessLog.id} desc`)
      .limit(1);
    expect(exportLog!.details).toMatchObject({ allegati: 'senza-file' });

    const zip = (q: string) =>
      get(doctor, `/api/esportazione?formato=csv${q}`).then((r) => unzipSync(r.rawPayload));
    const zipFull = await zip('');
    const zipLight = await zip('&allegati=senza-file');
    const stored = Object.keys(zipFull).find((f) => f.startsWith(`allegati/${occasional}-`))!;
    expect(Buffer.from(zipFull[stored]!).equals(pdf('Foglietto.pdf'))).toBe(true);
    expect(Object.keys(zipLight).filter((f) => f.startsWith('allegati/'))).toEqual([]);
    const index = strFromU8(zipLight['allegati.csv']!);
    expect(index).toContain(one.sha256);
    expect(JSON.parse(strFromU8(zipLight['manifest.json']!))).toMatchObject({
      allegati_con_i_file: false,
    });

    // L'importazione della nostra esportazione dice che cosa lascia fuori.
    const up = await post(doctor, '/api/importazioni', {
      nome: 'esportazione.json',
      contenuto: Buffer.from(without.body).toString('base64'),
    });
    expect(up.statusCode, up.body).toBe(201);
    const notes = up.json<{ note: string[] }>().note;
    const active = full.tabelle.attachment.filter(
      (a) =>
        !(a as { entry_id?: string | null }).entry_id &&
        !(a as { removed_at?: string | null }).removed_at,
    ).length;
    expect(notes).toContain(
      `${active} allegati di terapie, farmaci, visite ed esami: non si importano da qui (restano nell’esportazione; si allegano alla voce con «Aggiungi un file»)`,
    );
    expect(notes).toContain(
      `Esportazione senza i file degli allegati: ${light.allegati.length} allegati solo nell’elenco, con l’impronta; non si importano`,
    );
  });

  it('le note del medico sulla terapia le legge chi legge il diario; il promemoria va nello scadenzario di Oggi', async () => {
    const [current] = await t.db.select().from(therapy).where(eq(therapy.id, normal));
    const body = (extra: object) => ({
      drugName: current!.drugName,
      activeIngredient: current!.activeIngredient,
      kind: current!.kind,
      startOn: current!.startOn,
      packsPerPrescription: current!.packsPerPrescription,
      indicationEntryId: current!.indicationEntryId,
      doctorNotes: 'Nota del medico inventata',
      ...extra,
    });
    const put = (extra: object) =>
      s.app.inject({
        method: 'PUT',
        url: `/api/pazienti/${s.richPatient}/terapie/${normal}`,
        headers: { cookie: doctor },
        payload: body(extra),
      });
    expect((await put({ reminderOn: today })).statusCode).toBe(200);
    const read = async (cookie: string) =>
      (await get(cookie, `/api/pazienti/${s.richPatient}/terapie`)).json<{
        terapie: { id: string; doctorNotes: string | null }[];
        puoLeggereNote: boolean;
      }>();
    const mine = await read(doctor);
    expect(mine.puoLeggereNote).toBe(true);
    expect(mine.terapie.find((x) => x.id === normal)!.doctorNotes).toBe(
      'Nota del medico inventata',
    );
    const theirs = await read(secretary);
    expect(theirs.puoLeggereNote).toBe(false);
    expect(theirs.terapie.find((x) => x.id === normal)!.doctorNotes).toBeNull();

    type Today = {
      scadenzario: { terapiaId: string | null; voceId: string | null; titolo: string }[] | null;
    };
    const deadlines = async (cookie = doctor) =>
      (await get(cookie, '/api/oggi')).json<Today>().scadenzario;
    expect((await deadlines())!.find((r) => r.terapiaId === normal)).toMatchObject({
      voceId: null,
      etichetta: 'Terapia',
      titolo: 'Farmaco di prova 5 mg',
      testo: 'Nota del medico inventata',
      puoSegnare: true,
    });
    expect(await deadlines(secretary)).toBeNull();
    const done = () =>
      post(doctor, `/api/pazienti/${s.richPatient}/terapie/${normal}/promemoria-fatto`, {});
    expect((await done()).statusCode).toBe(200);
    expect((await done()).statusCode).toBe(409);
    expect((await deadlines())!.find((r) => r.terapiaId === normal)).toBeUndefined();
    // Una data nuova riapre il promemoria; dal suo giorno torna nello scadenzario.
    expect((await put({ reminderOn: shift(today, 1) })).statusCode).toBe(200);
    expect(
      (await t.db.select().from(therapy).where(eq(therapy.id, normal)))[0]!.reminderDoneAt,
    ).toBeNull();
    expect((await deadlines())!.find((r) => r.terapiaId === normal)).toBeUndefined();
    expect((await put({ reminderOn: today })).statusCode).toBe(200);
    expect((await deadlines())!.find((r) => r.terapiaId === normal)).toBeDefined();
    const none = await post(
      doctor,
      `/api/pazienti/${s.richPatient}/terapie/${created}/promemoria-fatto`,
      {},
    );
    expect(none.statusCode).toBe(409);
    expect(none.body).toMatch(/non ha un promemoria/);
  });

  it('fin quando bastano le confezioni prescritte: il conto del contatore, senza suggerire', async () => {
    const rows = await t.db.select().from(therapy).where(eq(therapy.patientId, s.richPatient));
    const reference = {
      drugs: (aics: readonly string[]) =>
        Promise.resolve(new Map(aics.map((a) => [a, { facts: { unitsPerPack: 28 } }]))),
    } as unknown as ReferenceData;
    const coverage = await packsCoverages(
      t.db,
      reference,
      s.richPatient,
      s.archives.titolare,
      rows,
      s.clock.now(),
    );
    // La ricetta dell'altro programma, 2 confezioni da 28 a una al giorno: 56 giorni.
    expect(coverage.get(created)).toEqual({
      ultimaIl: shift(today, -10),
      confezioni: 2,
      finoAl: shift(today, 45),
      altroProgramma: true,
    });
    // Senza AIC o senza unità al giorno, nessuna data.
    expect(coverage.has(normal)).toBe(false);
    // Senza le unità per confezione nelle banche dati, nemmeno: nessun valore inventato.
    const listed = (await get(doctor, `/api/pazienti/${s.richPatient}/terapie`)).json<{
      terapie: { id: string; confezioni: unknown }[];
    }>().terapie;
    expect(listed.find((x) => x.id === created)!.confezioni).toBeNull();
  });
});
