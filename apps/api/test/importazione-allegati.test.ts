import { drugItemKey } from '@mmg/domain';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storeAttachment } from '../src/clinical/followup';
import {
  accessLog,
  attachment,
  attachmentContent,
  importOrigin,
  patient,
  therapy,
} from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { PendingAttachments } from '../src/import/store';
import { storedEntry, zipEntries } from '../../web/src/pages/import/zip-entries';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);

interface Outcome {
  scritti: number;
  giaImportati: number;
  daCaricare: { allegato: string; nome: string; dimensione: number }[];
  scartati: { nome: string; motivo: string }[];
}

interface ExportDoc {
  allegati: { id: string; nome: string; contenuto_base64: string | null }[];
  letture_referti: { contenuto_base64: string | null }[];
  documenti_profilo: { contenuto_base64: string | null }[];
}

/** Come fa la pagina con un'esportazione oltre il tetto: i dati senza i file (D398). */
function withoutContents(body: string): { data: string; files: Map<string, string> } {
  const doc = JSON.parse(body) as ExportDoc;
  const files = new Map<string, string>();
  for (const f of doc.allegati) {
    if (f.contenuto_base64 !== null) files.set(f.id, f.contenuto_base64);
    f.contenuto_base64 = null;
  }
  for (const f of [...doc.letture_referti, ...doc.documenti_profilo]) f.contenuto_base64 = null;
  return { data: JSON.stringify(doc), files };
}

/**
 * Gli allegati delle voci nell'importazione della nostra esportazione (D394, punto 6; D398): dopo
 * i dati, ognuno nella voce dello stesso paziente, con il file dell'esportazione o, se la pagina
 * lo ha tolto perché l'esportazione supera il tetto di un file da importare, con il file mandato
 * dopo, da solo, confrontato con dimensione e impronta dell'elenco. Niente doppioni.
 */
describe('allegati delle voci nell’importazione della nostra esportazione (D398)', () => {
  let t: TestDatabase;
  let source: Scenario;
  let exported: string;
  let withoutFiles: string;
  let rich: string;
  let richCf: string;
  let drugKey: string;
  const created = new Date('2026-03-04T10:00:00Z');

  beforeAll(async () => {
    t = await createTestDatabase();
    source = await createScenario(t.db);
    rich = source.richPatient;
    const author = source.users.titolare.id;
    const [cure] = await t.db
      .select()
      .from(therapy)
      .where(and(eq(therapy.patientId, rich), eq(therapy.reserved, false)));
    drugKey = drugItemKey(cure!);
    const [p] = await t.db.select().from(patient).where(eq(patient.id, rich));
    richCf = p!.fiscalCode;
    await withActor(t.db, author, async (tx) => {
      const meta = (nome: string) => ({ nome, tipo: 'application/pdf' as const });
      await storeAttachment(
        tx,
        rich,
        { therapyId: cure!.id },
        meta('Piano terapeutico.pdf'),
        pdf('piano'),
        author,
        created,
      );
      await storeAttachment(
        tx,
        rich,
        { itemKind: 'prestazione', itemKey: '90.27.1', itemLabel: 'Prestazione inventata' },
        meta('Referto della prestazione.pdf'),
        pdf('prestazione'),
        author,
      );
      const removed = await storeAttachment(
        tx,
        rich,
        { itemKind: 'prestazione', itemKey: '90.27.1', itemLabel: 'Prestazione inventata' },
        meta('Tolto.pdf'),
        pdf('tolto'),
        author,
      );
      await tx
        .update(attachment)
        .set({ removedAt: new Date(), removedBy: author, removeReason: 'Prova' })
        .where(eq(attachment.id, removed));
    });
    const cookie = await login(source, 'titolare');
    const get = async (url: string) => {
      const res = await source.app.inject({ method: 'GET', url, headers: { cookie } });
      expect(res.statusCode).toBe(200);
      return res.body;
    };
    exported = await get('/api/esportazione');
    withoutFiles = await get('/api/esportazione?allegati=senza-file');
  });

  afterAll(async () => {
    await source?.app.close();
    await t?.drop();
  });

  async function importInto(target: Scenario, cookie: string, body: string) {
    const up = await target.app.inject({
      method: 'POST',
      url: '/api/importazioni',
      headers: { cookie },
      payload: { nome: 'esportazione.json', contenuto: Buffer.from(body).toString('base64') },
    });
    expect(up.statusCode, up.body).toBe(201);
    const a = up.json<{ id: string; mappaturaProposta: unknown; note: string[] }>();
    for (const step of ['prova', 'importa']) {
      const res = await target.app.inject({
        method: 'POST',
        url: `/api/importazioni/${a.id}/${step}`,
        headers: { cookie },
        payload: { mappatura: a.mappaturaProposta },
      });
      expect(res.statusCode, res.body).toBe(200);
      if (step === 'importa')
        return {
          id: a.id,
          note: a.note,
          allegati: res.json<{ allegati: Outcome | null }>().allegati,
        };
    }
    throw new Error('non raggiunto');
  }

  const attachmentsOf = async (target: Scenario) => {
    const [p] = await t.db
      .select({ id: patient.id })
      .from(patient)
      .where(and(eq(patient.studioId, target.studioId), eq(patient.fiscalCode, richCf)));
    const rows = await t.db.select().from(attachment).where(eq(attachment.patientId, p!.id));
    return { patientId: p!.id, rows: rows.filter((r) => r.entryId === null) };
  };

  it('con i file nell’esportazione: gli allegati attivi nella voce dello stesso paziente, una volta sola', async () => {
    const target = await createScenario(t.db);
    try {
      const doctor = await login(target, 'titolare');
      const first = await importInto(target, doctor, exported);
      expect(first.note.join(' ')).toMatch(
        /2 allegati di terapie, farmaci, visite, esami, DAT e consensi informati: si scrivono dopo i dati/,
      );
      expect(first.allegati).toEqual({ scritti: 2, giaImportati: 0, daCaricare: [], scartati: [] });
      const { patientId, rows } = await attachmentsOf(target);
      expect(rows.map((r) => r.filename).sort()).toEqual([
        'Piano terapeutico.pdf',
        'Referto della prestazione.pdf',
      ]);
      // La terapia importata ha un altro identificativo: l'allegato va nella voce del farmaco.
      const plan = rows.find((r) => r.filename === 'Piano terapeutico.pdf')!;
      expect(plan).toMatchObject({ therapyId: null, itemKind: 'farmaco', itemKey: drugKey });
      expect(plan.createdAt.toISOString()).toBe(created.toISOString());
      expect(plan.createdBy).toBe(target.users.titolare.id);
      const service = rows.find((r) => r.filename === 'Referto della prestazione.pdf')!;
      expect(service).toMatchObject({ itemKind: 'prestazione', itemKey: '90.27.1' });
      const [content] = await t.db
        .select()
        .from(attachmentContent)
        .where(eq(attachmentContent.attachmentId, plan.id));
      expect(Buffer.from(content!.content).equals(pdf('piano'))).toBe(true);
      // Provenienza e registro: una riga per allegato, con il paziente.
      const origins = await t.db
        .select()
        .from(importOrigin)
        .where(and(eq(importOrigin.batchId, first.id), eq(importOrigin.tableName, 'attachment')));
      expect(origins.map((o) => o.rowId).sort()).toEqual(rows.map((r) => r.id).sort());
      const log = await t.db
        .select()
        .from(accessLog)
        .where(and(eq(accessLog.patientId, patientId), eq(accessLog.action, 'importazione')));
      expect(
        log
          .map((l) => (l.details as { allegato?: string }).allegato)
          .filter(Boolean)
          .sort(),
      ).toEqual(rows.map((r) => r.id).sort());

      // La stessa esportazione una seconda volta: nessun doppione.
      const second = await importInto(target, doctor, exported);
      expect(second.allegati).toEqual({
        scritti: 0,
        giaImportati: 2,
        daCaricare: [],
        scartati: [],
      });
      expect((await attachmentsOf(target)).rows).toHaveLength(2);

      // L'importazione ha scritto pazienti e allegati: non si annulla da qui, e lo dice.
      const undo = await target.app.inject({
        method: 'POST',
        url: `/api/importazioni/${first.id}/annulla`,
        headers: { cookie: doctor },
        payload: { motivo: 'Prova' },
      });
      expect(undo.statusCode).toBe(409);
      expect(undo.json<{ errore: string }>().errore).toMatch(/allegati/);
    } finally {
      await target.app.close();
    }
  });

  it('esportazione oltre il tetto: i dati prima, poi i file uno per uno, con l’impronta', async () => {
    const target = await createScenario(t.db);
    try {
      const doctor = await login(target, 'titolare');
      const { data, files } = withoutContents(exported);
      expect(data.length).toBeLessThan(exported.length);
      const run = await importInto(target, doctor, data);
      expect(run.note.join(' ')).toMatch(/2 file arrivano dopo i dati, uno per uno/);
      expect(run.allegati!.scritti).toBe(0);
      const waiting = run.allegati!.daCaricare;
      expect(waiting.map((w) => w.nome).sort()).toEqual([
        'Piano terapeutico.pdf',
        'Referto della prestazione.pdf',
      ]);
      expect((await attachmentsOf(target)).rows).toHaveLength(0);
      const send = (cookie: string, allegato: string, contenuto: string) =>
        target.app.inject({
          method: 'POST',
          url: `/api/importazioni/${run.id}/allegati`,
          headers: { cookie },
          payload: { allegato, contenuto },
        });
      const [one, two] = waiting;

      // Solo il titolare, e solo i file dell'elenco.
      const secretary = await login(target, 'segreteria');
      expect((await send(secretary, one!.allegato, files.get(one!.allegato)!)).statusCode).toBe(
        403,
      );
      expect((await send(doctor, crypto.randomUUID(), files.get(one!.allegato)!)).statusCode).toBe(
        404,
      );
      // Il file sbagliato non entra, resta da caricare, e va nel registro.
      const wrong = await send(doctor, one!.allegato, files.get(two!.allegato)!);
      expect(wrong.statusCode).toBe(400);
      expect(wrong.json<{ errore: string }>().errore).toMatch(/impronta dell’esportazione/);
      const failed = await t.db
        .select()
        .from(accessLog)
        .where(and(eq(accessLog.action, 'importazione'), eq(accessLog.outcome, 'fallito')));
      expect(failed.some((l) => (l.details as { fase?: string }).fase === 'allegati')).toBe(true);

      const ok = await send(doctor, one!.allegato, files.get(one!.allegato)!);
      expect(ok.statusCode, ok.body).toBe(200);
      expect(ok.json()).toEqual({ allegato: one!.allegato, restano: 1 });
      expect((await send(doctor, one!.allegato, files.get(one!.allegato)!)).statusCode).toBe(404);
      const last = await send(doctor, two!.allegato, files.get(two!.allegato)!);
      expect(last.json()).toEqual({ allegato: two!.allegato, restano: 0 });
      // Arrivati tutti, l'elenco non c'è più.
      expect((await send(doctor, two!.allegato, files.get(two!.allegato)!)).statusCode).toBe(409);

      const { rows } = await attachmentsOf(target);
      expect(rows.map((r) => r.filename).sort()).toEqual([
        'Piano terapeutico.pdf',
        'Referto della prestazione.pdf',
      ]);
      const contents = await t.db
        .select()
        .from(attachmentContent)
        .where(
          inArray(
            attachmentContent.attachmentId,
            rows.map((r) => r.id),
          ),
        );
      expect(contents.map((c) => Buffer.from(c.content).toString()).sort()).toEqual(
        [pdf('piano'), pdf('prestazione')].map((b) => b.toString()).sort(),
      );

      // L'esportazione «Senza i file»: gli allegati restano nell'elenco, e il rapporto lo dice.
      const bare = await importInto(target, doctor, withoutFiles);
      expect(bare.allegati).toBeNull();
      expect(bare.note.join(' ')).toMatch(/Esportazione senza i file degli allegati/);
    } finally {
      await target.app.close();
    }
  });

  it('esportazione in ZIP (D441): i dati da esportazione.json, poi i file dalle cartelle dello ZIP', async () => {
    const target = await createScenario(t.db);
    try {
      const res = await source.app.inject({
        method: 'GET',
        url: '/api/esportazione?formato=csv',
        headers: { cookie: await login(source, 'titolare') },
      });
      expect(res.statusCode).toBe(200);
      // Come la pagina: lo ZIP non si legge tutto; si prendono solo le voci che servono.
      const zip = new Blob([new Uint8Array(res.rawPayload)]);
      const items = (await zipEntries(zip))!;
      const json = await (await storedEntry(zip, items.get('esportazione.json')!)).text();
      const doc = JSON.parse(json) as ExportDoc & Record<string, unknown>;
      expect(doc.allegati.every((f) => f.contenuto_base64 === null)).toBe(true);
      // Lo storico e il registro dello studio d'origine non si importano: la pagina li toglie.
      const data = JSON.stringify({ ...doc, storico_modifiche: [], registro_accessi: [] });
      const doctor = await login(target, 'titolare');
      const run = await importInto(target, doctor, data);
      expect(run.note.join(' ')).toMatch(/2 file arrivano dopo i dati, uno per uno/);
      const waiting = run.allegati!.daCaricare;
      expect(waiting.map((w) => w.nome).sort()).toEqual([
        'Piano terapeutico.pdf',
        'Referto della prestazione.pdf',
      ]);
      for (const w of waiting) {
        const name = [...items.keys()].find((n) => n.startsWith(`allegati/${w.allegato}-`))!;
        const file = await storedEntry(zip, items.get(name)!);
        const sent = await target.app.inject({
          method: 'POST',
          url: `/api/importazioni/${run.id}/allegati`,
          headers: { cookie: doctor },
          payload: {
            allegato: w.allegato,
            contenuto: Buffer.from(await file.arrayBuffer()).toString('base64'),
          },
        });
        expect(sent.statusCode, sent.body).toBe(200);
      }
      const { rows } = await attachmentsOf(target);
      const contents = await t.db
        .select()
        .from(attachmentContent)
        .where(
          inArray(
            attachmentContent.attachmentId,
            rows.map((r) => r.id),
          ),
        );
      expect(contents.map((c) => Buffer.from(c.content).toString()).sort()).toEqual(
        [pdf('piano'), pdf('prestazione')].map((b) => b.toString()).sort(),
      );
    } finally {
      await target.app.close();
    }
  });

  it('l’elenco dei file in attesa: solo per chi ha importato, per un’ora dall’ultimo file', () => {
    let now = new Date('2026-12-07T10:00:00Z');
    const list = new PendingAttachments(() => now);
    const item = {
      id: 'a1',
      fiscalCode: 'RSSMRA80A01X000Y',
      owner: {
        itemKind: 'farmaco' as const,
        itemKey: 'aic:000000000',
        itemLabel: 'Farmaco inventato',
      },
      name: 'Piano.pdf',
      mediaType: 'application/pdf',
      size: 10,
      sha256: 'x',
      createdAt: null,
      patientId: 'p1',
    };
    list.put('b1', 'u1', 'r1', [item, { ...item, id: 'a2' }]);
    expect(list.get('b1', 'u2')).toBeUndefined();
    now = new Date('2026-12-07T10:50:00Z');
    expect(list.get('b1', 'u1')?.size).toBe(2);
    // La lettura sposta la scadenza: un'ora dall'ultimo file, non dall'importazione.
    now = new Date('2026-12-07T11:40:00Z');
    expect(list.done('b1', 'a1')).toBe(1);
    expect(list.get('b1', 'u1')?.size).toBe(1);
    now = new Date('2026-12-07T12:41:00Z');
    expect(list.get('b1', 'u1')).toBeUndefined();
    list.put('b2', 'u1', 'r1', []);
    expect(list.get('b2', 'u1')).toBeUndefined();
  });
});
