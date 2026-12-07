import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, archive } from '../src/db/schema';
import {
  CERTIFICATE_TABLES,
  ENTRY_TABLES,
  HANDLED_SEPARATELY,
  PATIENT_TABLES,
  PRESCRIPTION_TABLES,
  PSS_TABLES,
  SIAP_CONTACT_TABLES,
  type ExportDocument,
} from '../src/export/export';
import { studioDate } from '../src/prescriptions/rules-check';
import { middayOf } from './helpers/dates';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

describe('esportazione completa dei dati del medico', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doc: ExportDocument;
  let raw: string;
  beforeAll(async () => {
    t = await createTestDatabase();
    // Orologio del servizio a mezzogiorno: «oggi» non cambia se il giro passa dalla mezzanotte (D203).
    s = await createScenario(t.db, {}, { clockAt: middayOf(new Date()) });
    const cookie = await login(s, 'titolare');
    await s.app.inject({
      method: 'GET',
      url: `/api/pazienti/${s.richPatient}`,
      headers: { cookie },
    });
    // Un'autorizzazione sull'archivio del collega: non deve uscire nell'esportazione del titolare.
    const colleague = await login(s, 'collega');
    const today = studioDate(s.clock.now());
    const grant = await s.app.inject({
      method: 'POST',
      url: `/api/archivi/${s.archives.collega}/autorizzazioni`,
      headers: { cookie: colleague },
      payload: {
        medico: s.users.sostituto.id,
        tipo: 'substitution',
        dal: today,
        al: today,
        motivo: 'Sostituzione di prova di un giorno',
      },
    });
    expect(grant.statusCode, grant.body).toBe(201);
    // Una voce degli elenchi dello studio (tappa 14): anche questi sono dati dello studio.
    const voce = await s.app.inject({
      method: 'POST',
      url: '/api/studio/elenchi',
      headers: { cookie },
      payload: { tipo: 'contatto', dati: { nome: 'Laboratorio di prova', tipo: 'laboratorio' } },
    });
    expect(voce.statusCode, voce.body).toBe(201);
    // I parametri dello studio (D312): il peso proposto in grammi, con un massimo.
    const parametri = await s.app.inject({
      method: 'GET',
      url: '/api/studio/parametri',
      headers: { cookie },
    });
    const salvati = await s.app.inject({
      method: 'PUT',
      url: '/api/studio/parametri',
      headers: { cookie },
      payload: {
        parametri: parametri
          .json<{ parametri: { chiave: string; unita: string }[] }>()
          .parametri.map((x) =>
            x.chiave === 'peso'
              ? { chiave: x.chiave, unita: 'g', minimo: null, massimo: 400 }
              : { chiave: x.chiave, unita: x.unita, minimo: null, massimo: null },
          ),
      },
    });
    expect(salvati.statusCode, salvati.body).toBe(200);
    // Le scelte del titolare sull'archivio (D30, D238), scritte qui come le avrebbe salvate.
    await t.db
      .update(archive)
      .set({ secretaryCanReadSummary: true, advancedDressingCodes: ['04.49.03.103'] })
      .where(eq(archive.id, s.archives.titolare));
    const res = await s.app.inject({
      method: 'GET',
      url: '/api/esportazione',
      headers: { cookie },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="esportazione-/);
    raw = res.body;
    doc = res.json<ExportDocument>();
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('è JSON con formato e versione dichiarati', () => {
    expect(doc.formato).toBe('mmg-esportazione');
    // La 2 dal D302: i nomi nazionali delle tabelle dell'anagrafe regionale.
    expect(doc.versione).toBe(3);
  });

  it('contiene le impostazioni dell’archivio scelte dal titolare (D30, D238)', () => {
    expect(doc.archivio).toEqual({
      id: s.archives.titolare,
      nome: 'Archivio Marchi',
      impostazioni: {
        segreteria_legge_diario: false,
        segreteria_legge_riepilogo: true,
        medicazioni_avanzate: ['04.49.03.103'],
      },
    });
  });

  it('contiene tutti e soli i pazienti dell’archivio del titolare', () => {
    const ids = doc.tabelle.patient!.map((p) => p.id);
    expect([...ids].sort()).toEqual([...s.patients.titolare].sort());
    for (const id of s.patients.collega) expect(raw).not.toContain(id);
  });

  it('contiene voci cliniche, dettagli, terapie, esenzioni, storico e registro', () => {
    expect(doc.tabelle.clinical_entry!.length).toBe(4);
    expect(doc.tabelle.diary_detail!.length).toBe(2);
    expect(doc.tabelle.therapy!.length).toBe(2);
    expect(doc.tabelle.exemption!.length).toBe(1);
    expect(doc.storico_modifiche.length).toBeGreaterThan(0);
    expect(doc.registro_accessi.some((r) => r.action === 'apertura_cartella')).toBe(true);
  });

  it('contiene le autorizzazioni sull’archivio, solo di questo archivio (tappa 14)', () => {
    const grants = doc.tabelle.archive_grant!;
    expect(grants.length).toBeGreaterThan(0);
    for (const g of grants) expect(g.archive_id).toBe(s.archives.titolare);
  });

  it('contiene le decisioni del titolare sulla segreteria, solo di questo archivio (D181)', () => {
    const rows = doc.tabelle.archive_secretary!;
    expect(rows.map((r) => [r.archive_id, r.user_id, r.decision])).toEqual([
      [s.archives.titolare, s.users.segreteria.id, 'confermata'],
    ]);
  });

  it('contiene gli elenchi dello studio (tappa 14)', () => {
    expect(doc.tabelle.studio_list_item).toHaveLength(1);
    expect(JSON.stringify(doc.tabelle.studio_list_item)).toContain('Laboratorio di prova');
  });

  it('contiene unità e limiti dei parametri scritti dallo studio (D312)', () => {
    expect(doc.tabelle.studio_measure_setting).toEqual([
      expect.objectContaining({ measure: 'peso', unit: 'g', min_value: null, max_value: '400.00' }),
    ]);
  });

  it('ogni tabella del database con dati dei pazienti è esportata', async () => {
    const res = await s.db.execute<{ table_name: string }>(sql`
      select distinct table_name from information_schema.columns
      where table_schema = 'public'
        and column_name in ('patient_id', 'entry_id', 'prescription_id', 'certificate_id', 'document_id', 'contact_id')`);
    const known = new Set<string>([
      ...PATIENT_TABLES,
      ...ENTRY_TABLES,
      ...PRESCRIPTION_TABLES,
      ...CERTIFICATE_TABLES,
      ...PSS_TABLES,
      ...SIAP_CONTACT_TABLES,
      ...Object.keys(HANDLED_SEPARATELY),
    ]);
    for (const { table_name } of res.rows) expect(known, table_name).toContain(table_name);
    for (const tname of [
      ...PATIENT_TABLES,
      ...ENTRY_TABLES,
      ...PRESCRIPTION_TABLES,
      ...CERTIFICATE_TABLES,
      ...PSS_TABLES,
      ...SIAP_CONTACT_TABLES,
      'patient',
      'family',
      // Esportata per archivio, non per paziente (D199).
      'registry_new_patient',
      // Per paziente e per archivio (D240).
      'ppip_record',
      'patient_archive_move',
      // Per paziente e per medico (D291).
      'siap_contact',
      // Per archivio, con i loro certificati (D318).
      'work_injury_file',
      'work_injury_file_item',
      // Per certificato di infortunio, gli invii all'INAIL (D319).
      'work_injury_submission',
    ]) {
      expect(doc.tabelle, tname).toHaveProperty(tname);
    }
  });

  it('le date restano date: nessuno spostamento di fuso orario', async () => {
    const [p] = (
      await s.db.execute<{ id: string; birth_date: string }>(
        sql`select id, birth_date::text from patient where id = ${s.richPatient}`,
      )
    ).rows;
    const exported = doc.tabelle.patient!.find((r) => r.id === s.richPatient)!;
    expect(exported.birth_date).toBe(p!.birth_date);
    expect(String(exported.birth_date)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('non contiene password né segreti', () => {
    for (const secret of [
      'password_hash',
      'passwordHash',
      'totp_secret',
      'external_credentials',
      'scrypt$',
    ]) {
      expect(raw).not.toContain(secret);
    }
  });

  it('le impronte corrispondono al contenuto', () => {
    for (const [name, rows] of Object.entries(doc.tabelle)) {
      const hash = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
      expect(doc.impronte[name], name).toBe(hash);
    }
  });

  it('l’esportazione è registrata', async () => {
    const rows = await s.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.action, 'esportazione'), eq(accessLog.userId, s.users.titolare.id)));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.outcome).toBe('consentito');
  });
});
