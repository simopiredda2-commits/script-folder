import { randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, patient, referenceDataset, refService } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Outcome {
  ricette: { codice: string; codiceNazionale: string | null; descrizione: string | null }[][];
  inCorso: boolean;
  fuoriCatalogo: string[];
  giaInRicetta: string[];
  catalogo: boolean;
}

/**
 * Visite ed esami già prescritti, di nuovo in ricetta (D375): il servizio prepara le righe dal
 * catalogo in uso oggi e le divide sulle ricette che servono con le regole in vigore. Codici,
 * descrizioni e branche inventati.
 */
describe('visite ed esami già prescritti, di nuovo in ricetta (D375)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  const labs = Array.from({ length: 12 }, (_, i) => `PRV.LAB${i + 1}`);

  const again = (body: object, cookie = doctor, patientId = s.richPatient) =>
    s.app.inject({
      method: 'POST',
      url: `/api/pazienti/${patientId}/prestazioni-prescritte/di-nuovo`,
      headers: { cookie },
      payload: body,
    });
  const ok = async (body: object) => {
    const res = await again(body);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Outcome>();
  };
  const codes = (o: Outcome) => o.ricette.map((r) => r.map((x) => x.codice));

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    const [d] = await t.db
      .insert(referenceDataset)
      .values({
        kind: 'prestazioni',
        series: 'catalogo-prova-di-nuovo',
        title: 'Catalogo di prova delle prestazioni di nuovo in ricetta',
        mappingVersion: 'prova',
        origin: 'trascrizione',
        sha256: randomBytes(32).toString('hex'),
        bytes: 1,
        validFrom: '2026-01-01',
        validFromBasis: 'atto',
        rows: labs.length + 1,
        importedBy: 'prova',
      })
      .returning();
    await t.db.insert(refService).values([
      ...labs.map((regionalCode, i) => ({
        datasetId: d!.id,
        regionalCode,
        nationalCode: `90.${i + 10}.1`,
        description: `ESAME DI PROVA ${i + 1}`,
        branch: 'Laboratorio di prova',
      })),
      {
        datasetId: d!.id,
        regionalCode: 'PRV.CARD',
        nationalCode: '89.7.1',
        description: 'VISITA CARDIOLOGICA DI PROVA',
        branch: 'Cardiologia di prova',
      },
    ]);
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('dodici esami della stessa branca e una visita: tre ricette, dal catalogo di oggi', async () => {
    const out = await ok({ codici: [...labs.slice(0, 5), 'PRV.CARD', ...labs.slice(5)] });
    expect(codes(out)).toEqual([labs.slice(0, 8), ['PRV.CARD'], labs.slice(8)]);
    expect(out.ricette[1]).toEqual([
      {
        codice: 'PRV.CARD',
        codiceNazionale: '89.7.1',
        descrizione: 'VISITA CARDIOLOGICA DI PROVA',
      },
    ]);
    expect(out).toMatchObject({ inCorso: false, fuoriCatalogo: [], catalogo: true });
    // Nessuna ricetta nasce: le righe vanno nell'editor, da rivedere e firmare.
    const log = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.patientId, s.richPatient),
          eq(accessLog.action, 'ricetta_rinnovo_prestazioni'),
        ),
      );
    expect(log.map((r) => r.outcome)).toEqual(['consentito']);
  });

  it('senza doppioni; le voci che il catalogo di oggi non ha restano fuori e si dicono', async () => {
    const out = await ok({ codici: ['PRV.LAB1', 'prv.lab1', 'PRV.VECCHIO', 'PRV.LAB2'] });
    expect(codes(out)).toEqual([['PRV.LAB1', 'PRV.LAB2']]);
    expect(out.fuoriCatalogo).toEqual(['PRV.VECCHIO']);
  });

  it('con una ricetta in corso: le voci già in ricetta non si ripetono, le nuove la raggiungono se le regole lo permettono', async () => {
    const out = await ok({
      codici: ['PRV.LAB6', 'PRV.LAB7', 'PRV.LAB8', 'PRV.CARD'],
      inRicetta: labs.slice(0, 6),
    });
    expect(out.inCorso).toBe(true);
    expect(out.giaInRicetta).toEqual(['PRV.LAB6']);
    expect(codes(out)).toEqual([['PRV.LAB7', 'PRV.LAB8'], ['PRV.CARD']]);
  });

  it('solo il medico: la segreteria è respinta, e il tentativo resta nel registro', async () => {
    const res = await again({ codici: ['PRV.LAB1'] }, secretary);
    expect(res.statusCode).toBe(403);
    const [last] = await t.db
      .select()
      .from(accessLog)
      .where(
        and(
          eq(accessLog.userId, s.users.segreteria.id),
          eq(accessLog.action, 'ricetta_rinnovo_prestazioni'),
        ),
      );
    expect(last?.outcome).toBe('negato');
  });

  it('per un paziente deceduto la ricetta non si prepara; il corpo si controlla', async () => {
    const other = s.patients.titolare.find((id) => id !== s.richPatient)!;
    expect((await again({ codici: [] })).statusCode).toBe(400);
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(patient)
        .set({ status: 'deceased', deceasedOn: '2026-10-10' })
        .where(eq(patient.id, other)),
    );
    const res = await again({ codici: ['PRV.LAB1'] }, doctor, other);
    expect(res.statusCode).toBe(409);
    expect(res.json<{ errore: string }>().errore).toBe(
      'Il paziente risulta deceduto il 10/10/2026: la ricetta non si fa',
    );
  });
});
