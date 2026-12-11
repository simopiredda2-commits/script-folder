import { randomBytes } from 'node:crypto';
import { buildFiscalCode } from '@mmg/domain';
import { startReadySimulator, type ReadySimulator } from '@mmg/integrations';
import { and, desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessLog, patient, patientChoice, patientRequest, readyLink } from '../src/db/schema';
import { withActor } from '../src/db/tx';
import { containsNre } from '../src/ready/requests';
import { createReadyService } from '../src/ready/service';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

const KEY = 'chiave-di-prova-dello-studio-0123456789';

/**
 * Il collegamento con l'app dello studio (Ready!, D449, D451), scambio 5: l'amministratore dà
 * l'indirizzo e la chiave, che si salva cifrata e non torna mai indietro; il titolare sceglie se
 * il suo archivio manda l'elenco; l'elenco parte firmato, a mano, dopo un cambio e di notte, e
 * nell'app prende il posto del precedente. Nel registro nessun dato dei pazienti.
 */
describe('collegamento con l’app dello studio (D451)', () => {
  let t: TestDatabase;
  let s: Scenario;
  let sim: ReadySimulator;
  const cookies: Record<string, string> = {};
  const call = (who: string, method: 'GET' | 'PUT' | 'POST', url: string, payload?: object) =>
    s.app.inject({
      method,
      url,
      headers: { cookie: cookies[who]! },
      ...(payload ? { payload } : {}),
    });
  const listCalls = () =>
    sim.state.chiamate.filter((c) => c.metodo === 'PUT' && c.percorso.endsWith('/elenco')).length;

  const now = () => new Date('2026-12-10T10:00:00Z');

  beforeAll(async () => {
    t = await createTestDatabase();
    sim = await startReadySimulator({ key: KEY, now });
    s = await createScenario(t.db, {}, { clockAt: now() });
    for (const who of ['titolare', 'collega', 'segreteria', 'amministratore'] as const)
      cookies[who] = await login(s, who);
    const rows = await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .insert(patient)
        .values(
          [
            ['Invio Uno', 'F', '3331234567', 'uno@esempio.it', '1916-05-04'],
            ['Invio Due', 'M', null, null, '1916-05-05'],
          ].map(([surname, sex, phone, email, birth]) => ({
            studioId: s.studioId,
            archiveId: s.archives.titolare,
            firstName: 'Prova',
            lastName: surname!,
            sex: sex as 'M' | 'F',
            birthDate: birth!,
            fiscalCode: buildFiscalCode({
              surname: surname!,
              name: 'Prova',
              sex: sex as 'M' | 'F',
              birthDate: birth!,
              placeCode: 'X001',
            }),
            phone,
            email,
          })),
        )
        .returning({ id: patient.id }),
    );
    await t.db.insert(patientChoice).values(
      rows.map((r) => ({
        patientId: r.id,
        doctorUserId: s.users.titolare.id,
        chosenOn: '2020-01-01',
        source: 'manual' as const,
      })),
    );
  });
  afterAll(async () => {
    await s?.app.close();
    await sim?.close();
    await t?.drop();
  });

  it('solo l’amministratore imposta il collegamento; la chiave si salva cifrata e non si mostra', async () => {
    const body = { attivo: true, indirizzo: sim.url, chiave: KEY };
    expect((await call('titolare', 'PUT', '/api/studio/app', body)).statusCode).toBe(403);
    expect(
      (await call('amministratore', 'PUT', '/api/studio/app', { ...body, chiave: 'corta' }))
        .statusCode,
    ).toBe(400);
    const saved = await call('amministratore', 'PUT', '/api/studio/app', body);
    expect(saved.statusCode).toBe(200);
    expect(saved.body).not.toContain(KEY);
    expect(saved.json()).toMatchObject({ attivo: true, indirizzo: sim.url, chiaveSalvata: true });
    const [row] = await t.db.select().from(readyLink).where(eq(readyLink.studioId, s.studioId));
    expect(row!.keyEnc!.toString('utf8')).not.toContain(KEY);
    const logs = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.studioId, s.studioId), eq(accessLog.action, 'amministrazione')));
    expect(JSON.stringify(logs)).not.toContain(KEY);
    expect(logs.some((l) => (l.details as { area?: string }).area === 'app_studio')).toBe(true);

    const test = await call('amministratore', 'POST', '/api/studio/app/prova');
    expect(test.json()).toMatchObject({ riuscita: true });
  });

  it('la prova del collegamento dice quando la chiave non è quella dell’app', async () => {
    const wrong = await startReadySimulator({
      key: 'un-altra-chiave-0123456789-0123456789',
      now,
    });
    try {
      await call('amministratore', 'PUT', '/api/studio/app', {
        attivo: false,
        indirizzo: wrong.url,
        chiave: KEY,
      });
      const test = await call('amministratore', 'POST', '/api/studio/app/prova');
      expect(test.json()).toEqual({
        riuscita: false,
        errore: 'L’app ha risposto 401: firma non valida',
      });
    } finally {
      await wrong.close();
      // Di nuovo il simulatore giusto; la chiave salvata resta quella di prima.
      await call('amministratore', 'PUT', '/api/studio/app', { attivo: true, indirizzo: sim.url });
    }
  });

  it('l’elenco lo manda l’archivio il cui titolare l’ha scelto, e solo quando cambia', async () => {
    // Nessun archivio ancora: a mano si dice che cosa manca.
    const none = await call('amministratore', 'POST', '/api/studio/app/elenco');
    expect(none.statusCode).toBe(409);

    const url = `/api/archivi/${s.archives.titolare}/elenco-app/automatico`;
    for (const who of ['collega', 'segreteria', 'amministratore'])
      expect((await call(who, 'PUT', url, { attivo: true })).statusCode).toBe(403);
    expect((await call('titolare', 'PUT', url, { attivo: true })).json()).toEqual({
      incluso: true,
    });
    const archives = (await call('titolare', 'GET', '/api/app-studio/archivi')).json();
    expect(archives).toMatchObject({ collegamento: true, archivi: [{ automatico: true }] });

    const sent = await call('amministratore', 'POST', '/api/studio/app/elenco');
    expect(sent.json()).toEqual({ righe: 2, ricevuti: 2, scartati: [] });
    expect(sim.state.assistiti.map((a) => a.cognome).sort()).toEqual(['Invio Due', 'Invio Uno']);
    expect(sim.state.assistiti.find((a) => a.cognome === 'Invio Uno')).toMatchObject({
      email: 'uno@esempio.it',
      cellulare: '3331234567',
    });

    // Senza cambi il controllo non manda niente; dopo un cambio l'elenco riparte.
    const before = listCalls();
    await s.app.readyService.sendLists('cambio');
    expect(listCalls()).toBe(before);
    await withActor(t.db, s.users.titolare.id, (tx) =>
      tx
        .update(patient)
        .set({ email: 'due@esempio.it' })
        .where(and(eq(patient.lastName, 'Invio Due'), eq(patient.studioId, s.studioId))),
    );
    await s.app.readyService.sendLists('cambio');
    expect(listCalls()).toBe(before + 1);
    expect(sim.state.assistiti.find((a) => a.cognome === 'Invio Due')?.email).toBe(
      'due@esempio.it',
    );

    // Nel registro motivo, archivi e righe; nessun dato dei pazienti.
    const logs = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.studioId, s.studioId), eq(accessLog.action, 'invio_elenco_app')));
    expect(logs.map((l) => (l.details as { motivo: string }).motivo)).toEqual(['a_mano', 'cambio']);
    expect(JSON.stringify(logs.map((l) => l.details))).not.toMatch(/Invio|esempio\.it|3331234567/);

    // Il titolare spegne l'invio: l'elenco nell'app si svuota, poi non parte più niente.
    await call('titolare', 'PUT', url, { attivo: false });
    await s.app.readyService.sendLists('cambio');
    expect(sim.state.assistiti).toEqual([]);
    const after = listCalls();
    await s.app.readyService.sendLists('notte');
    await s.app.readyService.sendLists('cambio');
    expect(listCalls()).toBe(after);
  });

  it('scambio 3: entrano le richieste dei pazienti in carico; la risposta è solo testo, senza NRE', async () => {
    // Il titolare riaccende l'invio: le richieste aperte si rileggono dall'inizio.
    await call('titolare', 'PUT', `/api/archivi/${s.archives.titolare}/elenco-app/automatico`, {
      attivo: true,
    });
    const [uno] = sim.state.assistiti.length
      ? sim.state.assistiti
      : (await s.app.readyService.sendList(s.studioId, 'a_mano'), sim.state.assistiti);
    const pdf = new TextEncoder().encode('%PDF-1.4\n% prova\n');
    const asked = sim.addRequest(
      {
        codiceFiscale: uno!.codiceFiscale,
        cognome: uno!.cognome,
        nome: uno!.nome,
        testo: 'Le solite pastiglie per la pressione',
      },
      [{ nome: 'lettera.pdf', tipo: 'application/pdf', dati: pdf }],
    );
    sim.addRequest({
      codiceFiscale: 'RSSMRA80A01H501U',
      cognome: 'Fuori',
      nome: 'Elenco',
      testo: 'x',
    });
    sim.addRequest({
      codiceFiscale: uno!.codiceFiscale,
      cognome: uno!.cognome,
      nome: uno!.nome,
      tipo: 'impegnativa',
      testo: 'Già chiusa nell’app',
      stato: 'trattato',
    });

    const read = await call('segreteria', 'POST', '/api/richieste/aggiorna');
    expect(read.json()).toEqual({ lette: 3, nuove: 1, aggiornate: 0, nonAbbinate: 1 });
    // Una seconda lettura riconosce quella che c'è già.
    expect((await call('segreteria', 'POST', '/api/richieste/aggiorna')).json()).toMatchObject({
      nuove: 0,
    });
    const list = (await call('segreteria', 'GET', '/api/richieste')).json<{
      richieste: { id: string; origine: string; tipo: string; allegatiApp?: { id: string }[] }[];
      app: { nonAbbinate: number } | null;
    }>();
    const mine = list.richieste.filter((r) => r.origine === 'app');
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ tipo: 'therapy_repeat', registrataDa: null });
    expect(list.app).toMatchObject({ nonAbbinate: 1 });
    const id = mine[0]!.id;
    const attachmentId = mine[0]!.allegatiApp![0]!.id;

    // Presa in carico: l'app lo sa.
    await call('segreteria', 'POST', `/api/richieste/${id}/presa-in-carico`);
    expect(sim.state.richieste.get(asked.id)?.presaInCaricoIl).not.toBeNull();

    // L'allegato si apre; in cartella lo tiene il medico, una volta sola.
    const opened = await call('segreteria', 'GET', `/api/richieste/${id}/allegati/${attachmentId}`);
    expect(opened.statusCode).toBe(200);
    expect(opened.headers['content-type']).toBe('application/pdf');
    expect(
      (await call('segreteria', 'POST', `/api/richieste/${id}/allegati/${attachmentId}/tieni`))
        .statusCode,
    ).toBe(403);

    // La segreteria l'ha aperto: nessun segno. Il documento aspetta la scelta (D472): il filtro lo
    // dice, e la richiesta non si chiude finché ogni documento non ha la sua.
    type Seen = { vistoDa?: string; vistoIl?: string; scelta?: object; analisi?: object };
    const filtered = async (filter: string) =>
      (await call('segreteria', 'GET', `/api/richieste?scheda=tutte&${filter}=1`))
        .json<{ richieste: { id: string }[] }>()
        .richieste.map((r) => r.id);
    const todayCount = async (who: string) =>
      (await call(who, 'GET', '/api/oggi')).json<{
        code: { richiesteAllegatiDaAnalizzare: number | null };
      }>().code.richiesteAllegatiDaAnalizzare;
    const attachment = async () =>
      (await call('segreteria', 'GET', '/api/richieste?scheda=tutte'))
        .json<{ richieste: { id: string; allegatiApp?: Seen[] }[] }>()
        .richieste.find((r) => r.id === id)!.allegatiApp![0]!;
    const base = `/api/richieste/${id}/allegati/${attachmentId}`;
    expect(await filtered('dascegliere')).toEqual([id]);
    expect(await filtered('davedere')).toEqual([]);
    expect(await attachment()).not.toHaveProperty('vistoIl');
    const early = await call('segreteria', 'POST', `/api/richieste/${id}/stato`, {
      stato: 'done',
      esito: 'Pronta',
    });
    expect(early.statusCode).toBe(409);
    expect(early.body).toMatch(/scelta/);
    // «Chiudi con i dati in cartella» vuole i dati in cartella; il programma non sceglie.
    const noData = await call('segreteria', 'POST', `${base}/scelta`, { scelta: 'cartella' });
    expect(noData.statusCode).toBe(409);
    expect(noData.body).toMatch(/Prima i dati in cartella/);
    expect((await call('segreteria', 'POST', `${base}/scelta`, {})).statusCode).toBe(400);
    const chosen = await call('segreteria', 'POST', `${base}/scelta`, { scelta: 'medico' });
    expect(chosen.statusCode, chosen.body).toBe(200);
    expect(
      (await call('segreteria', 'POST', `${base}/scelta`, { scelta: 'medico' })).statusCode,
    ).toBe(409);
    expect(await filtered('dascegliere')).toEqual([]);
    expect(await filtered('davedere')).toEqual([id]);
    expect(await todayCount('segreteria')).toBe(1);
    expect(await todayCount('titolare')).toBe(1);
    // Il segno lo toglie solo un medico.
    expect(
      (await call('segreteria', 'POST', `${base}/analizzato`, { esito: 'analizzato' })).statusCode,
    ).toBe(403);

    const kept = await call(
      'titolare',
      'POST',
      `/api/richieste/${id}/allegati/${attachmentId}/tieni`,
    );
    expect(kept.statusCode, kept.body).toBe(200);
    const again = await call(
      'titolare',
      'POST',
      `/api/richieste/${id}/allegati/${attachmentId}/tieni`,
    );
    expect(again.json()).toEqual(kept.json());

    // Il medico l'ha tenuto in cartella, quindi l'ha visto: chi e quando, come informazione (D471).
    // Il segno «da analizzare» resta finché il medico non sceglie (D472).
    expect(await attachment()).toMatchObject({
      vistoDa: 'Dott.ssa Elena Marchi',
      vistoIl: expect.stringMatching(/^2026-12-10T/),
      scelta: { strada: 'medico', da: 'Lucia Bassi' },
    });
    expect(await filtered('davedere')).toEqual([id]);
    const analyzed = await call('titolare', 'POST', `${base}/analizzato`, { esito: 'cartella' });
    expect(analyzed.statusCode, analyzed.body).toBe(200);
    expect(
      (await call('titolare', 'POST', `${base}/analizzato`, { esito: 'analizzato' })).statusCode,
    ).toBe(409);
    const seen = await attachment();
    expect(seen).toMatchObject({ analisi: { esito: 'cartella', da: 'Dott.ssa Elena Marchi' } });
    expect(await filtered('davedere')).toEqual([]);
    expect(await todayCount('segreteria')).toBe(0);
    // Riaprirlo non cambia niente; una nuova lettura dall'app non perde la scelta.
    await call('collega', 'GET', `/api/richieste/${id}/allegati/${attachmentId}`);
    await call('titolare', 'GET', `/api/richieste/${id}/allegati/${attachmentId}`);
    await call('segreteria', 'POST', '/api/richieste/aggiorna');
    expect(await attachment()).toEqual(seen);
    const allLogs = await t.db.select().from(accessLog).where(eq(accessLog.studioId, s.studioId));
    const choiceLogs = allLogs
      .filter((l) => (l.details as { allegato?: string } | null)?.allegato === attachmentId)
      .filter((l) => l.action.startsWith('documento_'))
      .map((l) => [l.action, l.userId, (l.details as { esito?: string }).esito ?? null]);
    expect(choiceLogs).toEqual(
      expect.arrayContaining([
        ['documento_da_analizzare', s.users.segreteria.id, null],
        ['documento_analizzato', s.users.titolare.id, 'cartella'],
      ]),
    );

    // La risposta: l'esito si scrive, e senza il numero della ricetta.
    const close = (esito?: string) =>
      call('segreteria', 'POST', `/api/richieste/${id}/stato`, {
        stato: 'done',
        ...(esito ? { esito } : {}),
      });
    expect((await close()).statusCode).toBe(400);
    const nre = await close('Pronta, NRE 010A0 1 234567890');
    expect(nre.statusCode).toBe(400);
    expect(nre.json().errore ?? nre.body).toMatch(/NRE/);
    expect((await close('Pronta: il promemoria arriva come sempre')).statusCode).toBe(200);
    expect(sim.state.risposte.at(-1)).toMatchObject({
      richiesta: asked.id,
      risposta: { esito: 'trattato', testo: 'Pronta: il promemoria arriva come sempre' },
    });
    const logs = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.studioId, s.studioId), eq(accessLog.action, 'risposta_app')));
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0]!.details)).not.toContain('promemoria');
  });

  it('documento da analizzare dal medico: il segno lo toglie solo il medico con una scelta, aprirlo non basta (D472)', async () => {
    const [uno] = sim.state.assistiti;
    sim.addRequest(
      {
        codiceFiscale: uno!.codiceFiscale,
        cognome: uno!.cognome,
        nome: uno!.nome,
        testo: 'Vi mando il referto: il cardiologo consiglia un controllo',
      },
      [
        {
          nome: 'referto.pdf',
          tipo: 'application/pdf',
          dati: new TextEncoder().encode('%PDF-1.4\n'),
        },
      ],
    );
    // E una richiesta chiusa poi nell'app, con un documento senza scelta: da lavorare (D472).
    const later = sim.addRequest(
      {
        codiceFiscale: uno!.codiceFiscale,
        cognome: uno!.cognome,
        nome: uno!.nome,
        testo: 'Chiusa nell’app con un documento',
      },
      [{ nome: 'foto.jpg', tipo: 'image/jpeg', dati: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]) }],
    );
    await s.app.readyRequests.syncAll();
    sim.state.richieste.get(later.id)!.stato = 'trattato';
    await s.app.readyRequests.syncAll();
    type Row = {
      id: string;
      testo: string;
      allegatiApp?: { id: string; vistoDa?: string; scelta?: object; analisi?: object }[];
    };
    const rows = async (filter = '') =>
      (await call('segreteria', 'GET', `/api/richieste?scheda=tutte${filter}`)).json<{
        richieste: Row[];
      }>().richieste;
    const req = (await rows('&dascegliere=1')).find((r) => r.testo.includes('cardiologo'));
    const file = `/api/richieste/${req!.id}/allegati/${req!.allegatiApp![0]!.id}`;
    const closedInApp = (await rows('&dascegliere=1')).find((r) => r.testo.includes('Chiusa'));
    expect(closedInApp).toBeDefined();
    const today = async (who: string) =>
      (await call(who, 'GET', '/api/oggi')).json<{
        code: {
          richiesteChiuseSenzaScelta: number | null;
          richiesteAllegatiDaAnalizzare: number | null;
        };
      }>().code;
    expect((await today('segreteria')).richiesteChiuseSenzaScelta).toBe(1);

    // La segreteria lo apre, lo lascia da analizzare dal medico e chiude la richiesta.
    expect((await call('segreteria', 'GET', file)).statusCode).toBe(200);
    expect(
      (await call('segreteria', 'POST', `${file}/scelta`, { scelta: 'medico' })).statusCode,
    ).toBe(200);
    const done = await call('segreteria', 'POST', `/api/richieste/${req!.id}/stato`, {
      stato: 'done',
      esito: 'Ricevuto: lo vede il medico',
    });
    expect(done.statusCode, done.body).toBe(200);
    expect((await rows('&davedere=1')).map((r) => r.id)).toEqual([req!.id]);

    // Lo apre il medico: visto, ma resta da analizzare finché il medico non sceglie.
    expect((await call('titolare', 'GET', file)).statusCode).toBe(200);
    expect((await rows('&davedere=1')).map((r) => r.id)).toEqual([req!.id]);
    expect((await rows()).find((r) => r.id === req!.id)!.allegatiApp![0]).toMatchObject({
      vistoDa: 'Dott.ssa Elena Marchi',
    });
    // «Dati in cartella» vuole i dati in cartella; «Analizzato» toglie il segno.
    expect(
      (await call('titolare', 'POST', `${file}/analizzato`, { esito: 'cartella' })).statusCode,
    ).toBe(409);
    expect(
      (await call('titolare', 'POST', `${file}/analizzato`, { esito: 'analizzato' })).statusCode,
    ).toBe(200);
    expect(await rows('&davedere=1')).toEqual([]);
    expect((await rows()).find((r) => r.id === req!.id)!.allegatiApp![0]).toMatchObject({
      analisi: { esito: 'analizzato', da: 'Dott.ssa Elena Marchi' },
    });
    const opened = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.studioId, s.studioId), eq(accessLog.action, 'lettura_allegato_app')));
    const mine = opened
      .filter((l) => (l.details as { richiestaId?: string }).richiestaId === req!.id)
      .map((l) => ({ chi: l.userId, medico: (l.details as { medico?: boolean }).medico ?? false }));
    expect(mine).toEqual(
      expect.arrayContaining([
        { chi: s.users.segreteria.id, medico: false },
        { chi: s.users.titolare.id, medico: true },
      ]),
    );

    // La richiesta chiusa nell'app: la segreteria mette il documento sulla voce di un esame
    // prescritto, poi chiude con i dati in cartella.
    const other = `/api/richieste/${closedInApp!.id}/allegati/${closedInApp!.allegatiApp![0]!.id}`;
    const onItem = await call('segreteria', 'POST', `${other}/voce`, {
      tipo: 'prestazione',
      chiave: 'descrizione:ecografia dell’addome',
      nomeVoce: 'Ecografia dell’addome',
    });
    // La voce deve essere una di quelle che le ricette del paziente danno: qui non c'è.
    expect(onItem.statusCode).toBe(404);
    expect(
      (await call('segreteria', 'POST', `${other}/scelta`, { scelta: 'cartella' })).statusCode,
    ).toBe(409);
    expect(
      (await call('segreteria', 'POST', `${other}/scelta`, { scelta: 'medico' })).statusCode,
    ).toBe(200);
    expect((await today('segreteria')).richiesteChiuseSenzaScelta).toBe(0);
    expect((await today('titolare')).richiesteAllegatiDaAnalizzare).toBe(1);
  });

  it('la lettura dall’app aspetta chi segna l’allegato visto, e non lo perde (D471)', async () => {
    const [uno] = sim.state.assistiti;
    const asked = sim.addRequest(
      {
        codiceFiscale: uno!.codiceFiscale,
        cognome: uno!.cognome,
        nome: uno!.nome,
        testo: 'Gli esami di controllo',
      },
      [
        {
          nome: 'esami.pdf',
          tipo: 'application/pdf',
          dati: new TextEncoder().encode('%PDF-1.4\n'),
        },
      ],
    );
    await s.app.readyRequests.syncAll();
    const [row] = await t.db
      .select()
      .from(patientRequest)
      .where(eq(patientRequest.externalId, asked.id));
    // Il paziente aggiunge una riga: la lettura dopo rifonde gli allegati. Intanto un medico segna
    // l'allegato visto, con la riga bloccata come fa l'apertura.
    sim.patientReplies(asked.id, 'Allego anche la lettera');
    const seenAt = '2026-12-10T10:00:00.000Z';
    // La lettura parte fuori dalla transazione della prova, come farebbe il giro: la prova tiene
    // la riga, la lettura arriva, poi la prova segna l'allegato e chiude.
    let taken!: (rows: (typeof patientRequest.$inferSelect)[]) => void;
    const lockTaken = new Promise<(typeof patientRequest.$inferSelect)[]>((ok) => (taken = ok));
    let release!: () => void;
    const held = new Promise<void>((ok) => (release = ok));
    const marking = t.db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(patientRequest)
        .where(eq(patientRequest.id, row!.id))
        .for('update');
      taken(rows);
      await held;
      await tx
        .update(patientRequest)
        .set({
          appAttachments: rows[0]!.appAttachments!.map((a) => ({
            ...a,
            vistoDa: 'Dott.ssa Elena Marchi',
            vistoDaId: s.users.titolare.id,
            vistoIl: seenAt,
            // E la scelta, con i dati in cartella (D472): la lettura dopo non li perde.
            scelta: { strada: 'medico' as const, da: 'x', daId: s.users.segreteria.id, il: seenAt },
            analisi: { esito: 'cartella' as const, da: 'y', daId: s.users.titolare.id, il: seenAt },
            allegatoId: s.users.titolare.id,
            voce: 'Ecografia',
            letturaId: s.users.titolare.id,
          })),
        })
        .where(eq(patientRequest.id, row!.id));
    });
    await lockTaken;
    const reading = s.app.readyRequests.syncAll();
    await new Promise((ok) => setTimeout(ok, 400));
    release();
    await marking;
    await reading;
    const [after] = await t.db.select().from(patientRequest).where(eq(patientRequest.id, row!.id));
    expect(after!.messages?.at(-1)?.testo).toBe('Allego anche la lettera');
    expect(after!.appAttachments![0]).toMatchObject({
      vistoIl: seenAt,
      scelta: { strada: 'medico' },
      analisi: { esito: 'cartella' },
      voce: 'Ecografia',
      letturaId: s.users.titolare.id,
    });
  });

  it('scambio 3: la risposta che non arriva riparte al giro dopo; la domanda al paziente', async () => {
    const [uno] = sim.state.assistiti;
    const asked = sim.addRequest({
      codiceFiscale: uno!.codiceFiscale,
      cognome: uno!.cognome,
      nome: uno!.nome,
      tipo: 'impegnativa',
      testo: 'Visita cardiologica chiesta dallo specialista',
    });
    await s.app.readyRequests.syncAll();
    const list = (await call('titolare', 'GET', '/api/richieste')).json<{
      richieste: { id: string; tipo: string; origine: string }[];
    }>();
    const req = list.richieste.find((r) => r.origine === 'app' && r.tipo === 'referral')!;

    // Prima una domanda al paziente: resta da fare, l'app attende il paziente.
    const ask = await call('titolare', 'POST', `/api/richieste/${req.id}/al-paziente`, {
      testo: 'Serve la lettera dello specialista',
    });
    expect(ask.statusCode, ask.body).toBe(200);
    expect(sim.state.richieste.get(asked.id)?.stato).toBe('attesa_paziente');

    // Collegamento spento: la richiesta si chiude lo stesso, la risposta aspetta.
    await call('amministratore', 'PUT', '/api/studio/app', { attivo: false, indirizzo: sim.url });
    const closed = await call('titolare', 'POST', `/api/richieste/${req.id}/stato`, {
      stato: 'rejected',
      esito: 'La visita la prescrive lo specialista',
    });
    expect(closed.statusCode).toBe(200);
    const pending = (await call('titolare', 'GET', '/api/richieste?tutte=1')).json<{
      richieste: {
        id: string;
        rispostaApp?: { inviataIl: string | null; errore: string | null };
      }[];
    }>();
    expect(pending.richieste.find((r) => r.id === req.id)?.rispostaApp).toEqual({
      inviataIl: null,
      errore: 'Il collegamento con l’app è spento',
    });
    await call('amministratore', 'PUT', '/api/studio/app', { attivo: true, indirizzo: sim.url });
    await s.app.readyRequests.retryReplies();
    expect(sim.state.risposte.at(-1)).toMatchObject({
      richiesta: asked.id,
      risposta: { esito: 'non_accolto' },
    });
  });

  it('le richieste come in Ready! (D461): chi ha scritto, scadenza, per il medico, la risposta del paziente', async () => {
    const [uno] = sim.state.assistiti;
    const asked = sim.addRequest({
      codiceFiscale: uno!.codiceFiscale,
      cognome: uno!.cognome,
      nome: uno!.nome,
      testo: 'La ricetta della pressione',
      scrittoDa: 'La figlia',
    });
    await s.app.readyRequests.syncAll();
    interface Item {
      id: string;
      stato: string;
      origine: string;
      scrittaDa: string | null;
      scadenza: string | null;
      messaggi: { da: string; testo: string }[];
    }
    const tab = async (scheda: string) =>
      (await call('segreteria', 'GET', `/api/richieste?scheda=${scheda}`)).json<{
        richieste: Item[];
      }>().richieste;
    const mine = (await tab('da_trattare')).find((r) => r.scrittaDa === 'La figlia')!;
    expect(mine.scadenza).toBe(asked.scadenza);

    // Per il medico e di nuovo da trattare: anche nell'app.
    await call('segreteria', 'POST', `/api/richieste/${mine.id}/stato`, { stato: 'for_doctor' });
    expect(sim.state.richieste.get(asked.id)?.stato).toBe('per_medico');
    await call('titolare', 'POST', `/api/richieste/${mine.id}/stato`, { stato: 'open' });
    expect(sim.state.richieste.get(asked.id)?.stato).toBe('da_trattare');

    // La domanda al paziente; la risposta arriva dall'app e la richiesta torna da trattare.
    await call('segreteria', 'POST', `/api/richieste/${mine.id}/al-paziente`, {
      testo: 'Quante confezioni?',
    });
    expect((await tab('attesa')).map((r) => r.id)).toContain(mine.id);
    sim.patientReplies(asked.id, 'Due confezioni, grazie');
    await s.app.readyRequests.syncAll();
    const back = (await tab('da_trattare')).find((r) => r.id === mine.id)!;
    expect(back.messaggi.map((m) => [m.da, m.testo])).toEqual([
      ['studio', 'Quante confezioni?'],
      ['paziente', 'Due confezioni, grazie'],
    ]);

    // Trattata: la risposta arriva nell'app, e la richiesta non si riapre.
    await call('segreteria', 'POST', `/api/richieste/${mine.id}/stato`, {
      stato: 'done',
      esito: 'Pronta in farmacia',
    });
    expect(sim.state.richieste.get(asked.id)?.stato).toBe('trattato');
    const reopen = await call('segreteria', 'POST', `/api/richieste/${mine.id}/stato`, {
      stato: 'open',
    });
    expect(reopen.statusCode).toBe(409);
    expect((await tab('trattate')).map((r) => r.id)).toContain(mine.id);
  });

  it('scambio 4: l’Agenda mostra il calendario dell’app e prenota, sposta e annulla prima lì', async () => {
    const [due, uno] = [...sim.state.assistiti].sort((a, b) => a.cognome.localeCompare(b.cognome));
    // Invio Due, Invio Uno: in ordine di cognome.
    const fromApp = sim.addAppointment({
      codiceFiscale: due!.codiceFiscale,
      cognome: due!.cognome,
      nome: due!.nome,
      inizio: '2026-12-11T08:00:00.000Z',
      durata: 20,
      motivo: 'referti',
      stato: 'confermato',
    });
    sim.addAppointment({
      codiceFiscale: 'RSSMRA80A01H501U',
      cognome: 'Fuori',
      nome: 'Elenco',
      inizio: '2026-12-11T09:00:00.000Z',
      durata: 15,
      motivo: 'visita',
      stato: 'in_attesa',
    });
    type Day = {
      appuntamenti: {
        id: string;
        stato: string;
        note: string | null;
        paziente: { cognome: string } | null;
        prenotatoDa: string | null;
        app: boolean;
        motivoAnnullamento: string | null;
      }[];
      app: { errore: string | null } | null;
    };
    const agenda = `/api/agenda?giorno=2026-12-11&medico=${s.users.titolare.id}`;
    const first = (await call('segreteria', 'GET', agenda)).json<Day>();
    expect(first.app).toEqual({ errore: null });
    expect(
      first.appuntamenti.map((a) => [a.paziente?.cognome ?? null, a.note, a.prenotatoDa]),
    ).toEqual([
      ['Invio Due', 'Dall’app: referti', null],
      [null, 'Occupato dall’app', null],
    ]);

    // Prenotato dalla cartella: prima nell'app, con codice fiscale, cognome e nome.
    const ids = await t.db
      .select({ id: patient.id, cognome: patient.lastName })
      .from(patient)
      .where(eq(patient.studioId, s.studioId));
    const unoId = ids.find((p) => p.cognome === uno!.cognome)!.id;
    const booked = await call('segreteria', 'POST', '/api/agenda', {
      medicoId: s.users.titolare.id,
      pazienteId: unoId,
      giorno: '2026-12-11',
      ora: '11:00',
      durata: 15,
      tipo: 'office',
      note: null,
    });
    expect(booked.statusCode, booked.body).toBe(201);
    const inApp = [...sim.state.appuntamenti.values()].find(
      (a) => a.codiceFiscale === uno!.codiceFiscale,
    )!;
    expect(inApp).toMatchObject({
      inizio: '2026-12-11T10:00:00.000Z',
      durata: 15,
      stato: 'confermato',
    });
    const id = booked.json<{ id: string }>().id;

    // Spostato e annullato: anche nell'app; annullato non torna prenotato.
    const moved = await call('segreteria', 'POST', `/api/agenda/${id}/modifica`, { ora: '12:00' });
    expect(moved.statusCode, moved.body).toBe(200);
    expect(sim.state.appuntamenti.get(inApp.id)?.inizio).toBe('2026-12-11T11:00:00.000Z');
    await call('segreteria', 'POST', `/api/agenda/${id}/stato`, { stato: 'cancelled' });
    expect(sim.state.appuntamenti.get(inApp.id)?.stato).toBe('disdetto');
    expect(
      (await call('segreteria', 'POST', `/api/agenda/${id}/stato`, { stato: 'booked' })).statusCode,
    ).toBe(409);

    // Disdetto dal paziente nell'app: annullato anche nell'Agenda, alla lettura dopo.
    sim.state.appuntamenti.get(fromApp.id)!.stato = 'disdetto';
    const after = (await call('segreteria', 'GET', agenda)).json<Day>();
    expect(after.appuntamenti.find((a) => a.paziente?.cognome === 'Invio Due')).toMatchObject({
      stato: 'cancelled',
      motivoAnnullamento: 'Disdetto nell’app',
    });
    // Nelle note dell'app niente passa: il motivo soltanto.
    expect(JSON.stringify(sim.state.appuntamenti.get(inApp.id))).not.toContain('note');
  });

  it('versione completa: le fasce e i tipi del calendario dell’app si impostano dalla cartella', async () => {
    await call('amministratore', 'PUT', '/api/studio/app', { attivo: true, indirizzo: sim.url });
    const read = await call('segreteria', 'GET', '/api/studio/app/calendario');
    expect(read.json()).toEqual(sim.state.impostazioni);

    const tipi = [
      { motivo: 'visita', durata: 20, prenotabile: true },
      { motivo: 'referti', durata: 10, prenotabile: false },
    ];
    const orari = [
      { giorno: 3, dalle: '15:00', alle: '18:00' },
      { giorno: 1, dalle: '09:00', alle: '12:00' },
    ];
    const url = '/api/studio/app/calendario';
    for (const who of ['titolare', 'segreteria'])
      expect((await call(who, 'PUT', url, { orari, tipi })).statusCode).toBe(403);
    const overlap = await call('amministratore', 'PUT', url, {
      orari: [...orari, { giorno: 3, dalle: '17:30', alle: '19:00' }],
      tipi,
    });
    expect(overlap.statusCode).toBe(400);
    expect(overlap.json<{ errore: string }>().errore).toContain('mercoledì');
    for (const bad of [
      { orari, tipi: [{ ...tipi[0], durata: 17 }] },
      { orari: [{ giorno: 8, dalle: '09:00', alle: '12:00' }], tipi },
      { orari, tipi: [tipi[0], tipi[0]] },
    ])
      expect((await call('amministratore', 'PUT', url, bad)).statusCode).toBe(400);
    expect(sim.state.impostazioni.tipi).not.toEqual(tipi);

    const saved = await call('amministratore', 'PUT', url, { orari, tipi });
    expect(saved.statusCode).toBe(200);
    expect(sim.state.impostazioni).toEqual({ orari: [orari[1], orari[0]], tipi });
    const [logged] = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.studioId, s.studioId), eq(accessLog.action, 'amministrazione')))
      .orderBy(desc(accessLog.id))
      .limit(1);
    expect(logged).toMatchObject({ outcome: 'riuscito', details: { azione: 'calendario_app' } });

    await call('amministratore', 'PUT', '/api/studio/app', { attivo: false, indirizzo: sim.url });
    expect((await call('segreteria', 'GET', url)).statusCode).toBe(409);
    await call('amministratore', 'PUT', '/api/studio/app', { attivo: true, indirizzo: sim.url });
  });

  it('versione completa: il titolare manda un messaggio ai pazienti trovati, senza NRE', async () => {
    await call('amministratore', 'PUT', '/api/studio/app', { attivo: true, indirizzo: sim.url });
    const auto = `/api/archivi/${s.archives.titolare}/elenco-app/automatico`;
    await call('titolare', 'PUT', auto, { attivo: true });
    await call('amministratore', 'POST', '/api/studio/app/elenco');
    const criteri = { eta_min: 110 };
    const url = '/api/ricerche/messaggio-app';
    const testo = 'Lo studio resta chiuso il 24 dicembre.';
    for (const who of ['segreteria', 'amministratore'])
      expect((await call(who, 'POST', url, { criteri, testo })).statusCode).toBe(403);
    // Il collega cerca solo nel suo archivio: i pazienti del titolare non li raggiunge.
    const other = await call('collega', 'POST', url, { criteri, testo });
    expect(other.json()).toEqual({ errore: 'Nessun paziente trovato' });
    const nre = await call('titolare', 'POST', url, { criteri, testo: 'Ricetta 010A01234567890' });
    expect(nre.statusCode).toBe(400);
    expect((await call('titolare', 'POST', url, { criteri, testo: ' ' })).statusCode).toBe(400);
    expect(sim.state.messaggi).toHaveLength(0);

    const sent = await call('titolare', 'POST', url, { criteri, testo });
    expect(sent.statusCode).toBe(200);
    expect(sent.json()).toEqual({ trovati: 2, inviati: 2, destinatari: 2 });
    expect(sim.state.messaggi).toEqual([
      { codiciFiscali: sim.state.assistiti.map((p) => p.codiceFiscale).sort(), testo },
    ]);
    const logs = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.studioId, s.studioId), eq(accessLog.action, 'messaggio_gruppo_app')));
    expect(logs.filter((l) => l.patientId !== null)).toHaveLength(2);
    expect(logs.find((l) => l.outcome === 'riuscito')).toMatchObject({
      details: { testo, inviati: 2, destinatari: 2 },
    });

    // L'archivio che non manda l'elenco: i suoi pazienti l'app non li conosce.
    await call('titolare', 'PUT', auto, { attivo: false });
    expect((await call('titolare', 'POST', url, { criteri, testo })).statusCode).toBe(409);
    await call('titolare', 'PUT', auto, { attivo: true });
    await call('amministratore', 'PUT', '/api/studio/app', { attivo: false, indirizzo: sim.url });
    const logged = async () =>
      (
        await t.db
          .select({ id: accessLog.id })
          .from(accessLog)
          .where(eq(accessLog.action, 'messaggio_gruppo_app'))
      ).length;
    const before = await logged();
    // Con il collegamento spento la ricerca non parte: nessuna riga nel registro.
    expect((await call('titolare', 'POST', url, { criteri, testo })).statusCode).toBe(409);
    expect(await logged()).toBe(before);
    expect(sim.state.messaggi).toHaveLength(1);
    await call('amministratore', 'PUT', '/api/studio/app', { attivo: true, indirizzo: sim.url });
  });

  it('il numero della ricetta si riconosce anche a gruppi; i telefoni no', () => {
    expect(containsNre('NRE 010A01234567890')).toBe(true);
    expect(containsNre('ricetta 010A0 1 234567890 pronta')).toBe(true);
    expect(containsNre('chiamare il 333 1234567 dopo le 10')).toBe(false);
    expect(containsNre('Pronta da ritirare in studio')).toBe(false);
  });

  it('in produzione l’indirizzo è https e non della rete interna', async () => {
    const ready = createReadyService({
      db: t.db,
      encryptionKey: randomBytes(32),
      now: () => new Date('2026-12-10T10:00:00Z'),
      allowLocal: false,
    });
    const actor = { userId: s.users.amministratore.id, studioId: s.studioId };
    for (const indirizzo of [
      sim.url,
      'https://localhost/app/',
      'https://10.1.2.3/app/',
      'https://192.168.0.10/app/',
      'https://[::1]/app/',
      'https://utente:segreto@app.esempio.it/',
    ])
      await expect(ready.save(actor, { attivo: true, indirizzo, chiave: KEY })).rejects.toThrow(
        /https|credenziali/,
      );
  });
});
