import { buildFiscalCode } from '@mmg/domain';
import { and, desc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, anamnesisDetail, patient, patientRelative } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { buildExport } from '../src/export/export';
import { studioDate } from '../src/prescriptions/rules-check';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

interface Relative {
  id: string;
  ruolo: string;
  ruoloNome: string;
  relazione: string | null;
  cognome: string;
  nome: string;
  codiceFiscale: string | null;
  telefono: string | null;
  email: string | null;
  rappresentanzaSanitaria: boolean;
  provvedimento: string | null;
  dal: string | null;
  al: string | null;
  etichetta: string;
  rappresenta: boolean;
  perche: string;
}

interface Representative {
  id: string;
  etichetta: string;
  ruoloNome: string;
  telefono: string | null;
  perche: string;
}

/** Codice fiscale formalmente valido di una persona inventata, nato in un luogo che non c'è (X001). */
const INVENTED_CF = buildFiscalCode({
  surname: 'Rossi',
  name: 'Mario',
  birthDate: '1980-01-01',
  sex: 'M',
  placeCode: 'X001',
});

/**
 * Genitori, tutori e familiari di riferimento come dato a sé (D316, requisito lombardo F1.5), con
 * chi rappresenta il paziente per il consenso secondo la legge 219/2017, art. 3; anamnesi
 * patologica prossima (F1.6). Pazienti e familiari inventati.
 */
describe('Genitori, tutori e familiari; anamnesi patologica prossima (D316)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let doctor: string;
  let secretary: string;
  let colleague: string;
  let admin: string;
  let today: string;
  /** Un paziente del titolare reso minorenne: quindici anni oggi. */
  let minor: string;
  let adult: string;
  const req = (method: 'GET' | 'POST' | 'PUT', url: string, cookie: string, payload?: object) =>
    s.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const add = async (patientId: string, body: object, cookie = doctor) => {
    const res = await req('POST', `/api/pazienti/${patientId}/familiari`, cookie, body);
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const relatives = async (patientId: string, cookie = doctor) => {
    const res = await req('GET', `/api/pazienti/${patientId}/amministrazione`, cookie);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ familiari: Relative[] }>().familiari;
  };
  const representatives = async (patientId: string) => {
    const res = await req('GET', `/api/pazienti/${patientId}`, doctor);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ paziente: { rappresentanti: Representative[] } }>().paziente.rappresentanti;
  };
  const yearsAgo = (years: number) => `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    doctor = await login(s, 'titolare');
    secretary = await login(s, 'segreteria');
    colleague = await login(s, 'collega');
    admin = await login(s, 'amministratore');
    today = studioDate(s.clock.now());
    [adult, minor] = [s.richPatient, s.patients.titolare[1]!];
    await withActor(t.db, s.users.titolare.id, (tx) =>
      Promise.all([
        tx
          .update(patient)
          .set({ birthDate: yearsAgo(15) })
          .where(eq(patient.id, minor)),
        tx
          .update(patient)
          .set({ birthDate: yearsAgo(40) })
          .where(eq(patient.id, adult)),
      ]),
    );
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  describe('Chi rappresenta il paziente (L. 219/2017, art. 3)', () => {
    it('i genitori di un minorenne lo rappresentano, e la fascia li mostra con il telefono', async () => {
      const mother = await add(minor, {
        ruolo: 'madre',
        cognome: 'Esempio',
        nome: 'Maria',
        telefono: '000 0000101',
        email: 'maria.esempio@example.org',
      });
      await add(minor, { ruolo: 'padre', cognome: 'Esempio', nome: 'Paolo' });
      const list = await relatives(minor);
      expect(list.map((r) => [r.ruolo, r.rappresenta])).toEqual([
        ['madre', true],
        ['padre', true],
      ]);
      expect(list[0]!.perche).toContain('L. 219/2017, art. 3, c. 2');
      expect(list[0]!.etichetta).toBe('Maria Esempio (madre)');
      const reps = await representatives(minor);
      expect(reps.map((r) => r.id)).toContain(mother);
      expect(reps.find((r) => r.id === mother)).toMatchObject({
        telefono: '000 0000101',
        ruoloNome: 'Madre',
      });
    });

    it('per un maggiorenne i genitori restano un recapito, non lo rappresentano', async () => {
      await add(adult, { ruolo: 'madre', cognome: 'Esempio', nome: 'Anna' });
      const [mother] = await relatives(adult);
      expect(mother).toMatchObject({ rappresenta: false });
      expect(mother!.perche).toContain('maggiorenne');
      expect(await representatives(adult)).toEqual([]);
    });

    it('tutore sì; curatore no; amministratore di sostegno solo con la rappresentanza in ambito sanitario', async () => {
      const guardian = await add(adult, {
        ruolo: 'tutore',
        cognome: 'Prova',
        nome: 'Tullio',
        provvedimento: 'Sentenza di interdizione di prova',
        dal: '2025-01-01',
      });
      const curator = await add(adult, { ruolo: 'curatore', cognome: 'Prova', nome: 'Carla' });
      const adsWithout = await add(adult, {
        ruolo: 'amministratore_sostegno',
        cognome: 'Prova',
        nome: 'Aldo',
      });
      const adsWith = await add(adult, {
        ruolo: 'amministratore_sostegno',
        cognome: 'Prova',
        nome: 'Bruna',
        rappresentanzaSanitaria: true,
      });
      const byId = new Map((await relatives(adult)).map((r) => [r.id, r]));
      expect(byId.get(guardian)).toMatchObject({ rappresenta: true });
      expect(byId.get(curator)!.perche).toContain('inabilitata esprime il consenso da sé');
      expect(byId.get(curator)!.rappresenta).toBe(false);
      expect(byId.get(adsWithout)!.rappresenta).toBe(false);
      expect(byId.get(adsWith)!.rappresenta).toBe(true);
      expect((await representatives(adult)).map((r) => r.id).sort()).toEqual(
        [guardian, adsWith].sort(),
      );
    });

    it('fuori dal periodo scritto non rappresenta: non ancora cominciato, già finito', async () => {
      const later = await add(minor, {
        ruolo: 'tutore',
        cognome: 'Prova',
        nome: 'Futuro',
        dal: `${Number(today.slice(0, 4)) + 1}-01-01`,
      });
      const ended = await add(minor, {
        ruolo: 'tutore',
        cognome: 'Prova',
        nome: 'Passato',
        dal: '2020-01-01',
        al: '2021-01-01',
      });
      const byId = new Map((await relatives(minor)).map((r) => [r.id, r]));
      expect(byId.get(later)).toMatchObject({ rappresenta: false });
      expect(byId.get(later)!.perche).toContain('non è ancora cominciato');
      expect(byId.get(ended)!.perche).toContain('è finito');
    });

    it('i familiari stanno prima per ruolo: genitori, tutori, poi gli altri', async () => {
      await add(minor, {
        ruolo: 'familiare',
        relazione: 'nonna',
        cognome: 'Anziana',
        nome: 'Ada',
        telefono: '000 0000102',
      });
      const list = await relatives(minor);
      expect(list.at(-1)).toMatchObject({ ruolo: 'familiare', etichetta: 'Ada Anziana (nonna)' });
      expect(list.at(-1)!.rappresenta).toBe(false);
    });
  });

  describe('Controlli', () => {
    it('codice fiscale non valido, periodo rovesciato, rappresentanza sanitaria fuori ruolo: 400', async () => {
      for (const [body, message] of [
        [{ codiceFiscale: 'XXXXXX00A00X000X' }, 'Codice fiscale del familiare'],
        [{ dal: '2026-05-01', al: '2026-04-01' }, 'La fine del periodo viene prima'],
        [{ rappresentanzaSanitaria: true }, 'solo per l’amministratore di sostegno'],
      ] as const) {
        const res = await req('POST', `/api/pazienti/${adult}/familiari`, doctor, {
          ruolo: 'madre',
          cognome: 'Errata',
          nome: 'Prova',
          ...body,
        });
        expect(res.statusCode, res.body).toBe(400);
        expect(res.body).toContain(message);
      }
    });

    it('la stessa persona con lo stesso ruolo due volte: 409; con un altro ruolo sì', async () => {
      const body = {
        ruolo: 'genitore',
        cognome: 'Rossi',
        nome: 'Mario',
        codiceFiscale: INVENTED_CF,
      };
      await add(minor, body);
      const again = await req('POST', `/api/pazienti/${minor}/familiari`, doctor, body);
      expect(again.statusCode).toBe(409);
      await add(minor, { ...body, ruolo: 'familiare' });
    });
  });

  describe('Modifica, «Togli», storico, esportazione', () => {
    it('la segreteria cambia un familiare; lo storico tiene la versione di prima', async () => {
      const id = await add(adult, { ruolo: 'familiare', cognome: 'Vecchio', nome: 'Recapito' });
      const res = await req('PUT', `/api/pazienti/${adult}/familiari/${id}`, secretary, {
        ruolo: 'familiare',
        relazione: 'figlio',
        cognome: 'Vecchio',
        nome: 'Recapito',
        telefono: '000 0000103',
      });
      expect(res.statusCode, res.body).toBe(200);
      expect((await relatives(adult)).find((r) => r.id === id)).toMatchObject({
        relazione: 'figlio',
        telefono: '000 0000103',
      });
      const history = await t.db.execute<{ old_row: { phone: string | null } | null }>(sql`
        select old_row from change_history
        where table_name = 'patient_relative' and row_id = ${id} and operation = 'UPDATE'`);
      expect(history.rows.map((h) => h.old_row?.phone)).toEqual([null]);
    });

    it('«Togli»: sparisce dai familiari, resta nell’esportazione; una seconda volta 409; dal database non si cancella', async () => {
      const id = await add(adult, { ruolo: 'familiare', cognome: 'Tolto', nome: 'Presto' });
      const res = await req('POST', `/api/pazienti/${adult}/familiari/${id}/rimozione`, doctor);
      expect(res.statusCode, res.body).toBe(200);
      expect((await relatives(adult)).map((r) => r.id)).not.toContain(id);
      const twice = await req('POST', `/api/pazienti/${adult}/familiari/${id}/rimozione`, doctor);
      expect(twice.statusCode).toBe(409);
      const edit = await req('PUT', `/api/pazienti/${adult}/familiari/${id}`, doctor, {
        ruolo: 'familiare',
        cognome: 'Tolto',
        nome: 'Presto',
      });
      expect(edit.statusCode).toBe(409);
      const [row] = await t.db.select().from(patientRelative).where(eq(patientRelative.id, id));
      expect(row!.removedBy).toBe(s.users.titolare.id);
      const doc = await buildExport(s.db, s.archives.titolare, new Date());
      expect((doc.tabelle.patient_relative ?? []).find((r) => r.id === id)).toMatchObject({
        removed_by: s.users.titolare.id,
      });
      await expect(
        withActor(t.db, s.users.titolare.id, (tx) =>
          tx.delete(patientRelative).where(eq(patientRelative.id, id)),
        ),
      ).rejects.toThrow();
    });

    it('un familiare di un altro paziente non si cambia da qui: 404', async () => {
      const id = await add(minor, { ruolo: 'familiare', cognome: 'Altrui', nome: 'Prova' });
      const res = await req('PUT', `/api/pazienti/${adult}/familiari/${id}`, doctor, {
        ruolo: 'familiare',
        cognome: 'Altrui',
        nome: 'Prova',
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('Permessi e registro degli accessi', () => {
    it('l’amministratore e il collega senza autorizzazione no (403), e il tentativo resta nel registro', async () => {
      for (const cookie of [admin, colleague]) {
        const res = await req('POST', `/api/pazienti/${adult}/familiari`, cookie, {
          ruolo: 'familiare',
          cognome: 'Negato',
          nome: 'Prova',
        });
        expect(res.statusCode).toBe(403);
      }
      const denied = await t.db
        .select({ outcome: accessLog.outcome })
        .from(accessLog)
        .where(and(eq(accessLog.action, 'nuovo_familiare'), eq(accessLog.patientId, adult)))
        .orderBy(desc(accessLog.seq))
        .limit(2);
      expect(denied.map((d) => d.outcome)).toEqual(['negato', 'negato']);
    });

    it('nuovo, modifica e «Togli» sono nel registro degli accessi', async () => {
      const actions = (
        await t.db
          .select({ action: accessLog.action })
          .from(accessLog)
          .where(and(eq(accessLog.patientId, adult), eq(accessLog.outcome, 'consentito')))
      ).map((r) => r.action);
      for (const a of ['nuovo_familiare', 'modifica_familiare', 'rimozione_familiare'])
        expect(actions).toContain(a);
    });

    it('la pagina della privacy propone per «Espresso da» chi rappresenta il paziente', async () => {
      const res = await req('GET', `/api/pazienti/${minor}/privacy`, secretary);
      expect(res.statusCode, res.body).toBe(200);
      const labels = res
        .json<{ rappresentanti: Representative[] }>()
        .rappresentanti.map((r) => r.etichetta);
      expect(labels).toContain('Maria Esempio (madre)');
      expect(labels).not.toContain('Ada Anziana (nonna)');
    });
  });

  describe('Anamnesi patologica prossima (F1.6)', () => {
    it('si scrive e si legge come sezione a sé, dopo la patologica remota', async () => {
      const res = await req('POST', `/api/pazienti/${adult}/voci`, doctor, {
        tipo: 'anamnesi',
        data: today,
        sezione: 'patologica_prossima',
        testo: 'Da tre giorni febbre e tosse: anamnesi dimostrativa.',
      });
      expect(res.statusCode, res.body).toBe(201);
      const id = res.json<{ id: string }>().id;
      const [d] = await t.db
        .select({ section: anamnesisDetail.section })
        .from(anamnesisDetail)
        .where(eq(anamnesisDetail.entryId, id));
      expect(d!.section).toBe('recent_pathological');
      const catalog = await req('GET', '/api/voci-cliniche/catalogo', doctor);
      expect(catalog.statusCode, catalog.body).toBe(200);
      const keys = catalog
        .json<{ sezioniAnamnesi: { chiave: string; nome: string }[] }>()
        .sezioniAnamnesi.map((x) => x.chiave);
      expect(keys.indexOf('patologica_prossima')).toBe(keys.indexOf('patologica_remota') + 1);
      const read = await req('GET', `/api/pazienti/${adult}/voci?tipo=anamnesi`, doctor);
      expect(read.statusCode, read.body).toBe(200);
      expect(read.body).toContain('patologica_prossima');
    });
  });
});
