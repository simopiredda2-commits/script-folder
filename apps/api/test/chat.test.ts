import { AFT_CONSENT_KEY } from '@mmg/domain';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accessLog,
  aft,
  aftMember,
  chatAttachment,
  chatMessage,
  consent,
  patient,
  session,
} from '../src/db/schema';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * La chat interna (D479): nello studio fra medici, sostituti e segreteria, nell'AFT fra i medici
 * che hanno aderito. Messaggi modificabili da chi li scrive entro 2 minuti, cancellati dopo 10
 * giorni, con allegati e il collegamento a un paziente. Medici e pazienti inventati.
 */
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const file = (nome: string, tipo: string, bytes: Buffer) => ({
  nome,
  tipo,
  contenuto: bytes.toString('base64'),
});

interface Summary {
  id: string;
  ambito: string;
  tipo: string;
  titolo: string;
  nonLetti: number;
  ultimo: { autore: string; testo: string } | null;
}
interface State {
  nonLetti: number;
  conversazioni: Summary[];
  ambiti: { studio: boolean; aft: { id: string; nome: string } | null };
}
interface Message {
  id: string;
  testo: string;
  mio: boolean;
  autore: { nome: string };
  modificatoIl: string | null;
  ritirato: boolean;
  modificabileFino: string | null;
  ora: string;
  paziente: Record<string, unknown> | null;
  allegati: { id: string; nome: string; tipo: string; dimensione: number }[];
}
interface Thread {
  conversazione: { titolo: string; puoScrivere: boolean; avvisi: string[] };
  messaggi: Message[];
}

describe('chat interna (D479)', () => {
  let t: TestDatabase;
  let a: Scenario;
  let b: Scenario;
  const c: Record<string, string> = {};
  let studioAll = '';

  const req = (
    s: Scenario,
    cookie: string,
    method: 'GET' | 'POST' | 'PATCH',
    url: string,
    payload?: object,
  ) => s.app.inject({ method, url, headers: { cookie }, payload });
  const state = async (s: Scenario, cookie: string) =>
    (await req(s, cookie, 'GET', '/api/chat/stato')).json<State>();
  const thread = async (s: Scenario, cookie: string, id: string) => {
    const r = await req(s, cookie, 'GET', `/api/chat/${id}/messaggi`);
    expect(r.statusCode, r.body).toBe(200);
    return r.json<Thread>();
  };
  // Ogni messaggio in un istante suo, come nella realtà: l'orologio delle prove è fermo.
  const send = async (s: Scenario, cookie: string, id: string, body: object) => {
    s.clock.advance(1);
    const r = await req(s, cookie, 'POST', `/api/chat/${id}/messaggi`, body);
    expect(r.statusCode, r.body).toBe(201);
    return r.json<{ id: string }>().id;
  };

  beforeAll(async () => {
    t = await createTestDatabase();
    a = await createScenario(t.db, { name: 'Studio A di prova' }, { chat: { heartbeatMs: 100 } });
    b = await createScenario(t.db, { name: 'Studio B di prova' });
    for (const who of ['titolare', 'collega', 'segreteria', 'sostituto', 'amministratore'] as const)
      c[who] = await login(a, who);
    c.bTitolare = await login(b, 'titolare');
  });

  afterAll(async () => {
    await a?.app.close();
    await b?.app.close();
    await t?.drop();
  });

  it('la chat dello studio è per medici, sostituti in servizio e segreteria, non per l’amministratore', async () => {
    const view = (await req(a, c.titolare!, 'GET', '/api/chat')).json<
      State & { contatti: { studio: { nome: string; ruolo: string }[]; aft: unknown[] } }
    >();
    expect(view.ambiti).toEqual({ studio: true, aft: null });
    expect(view.conversazioni).toEqual([
      expect.objectContaining({ ambito: 'studio', tipo: 'tutti', titolo: 'Tutto lo studio' }),
    ]);
    studioAll = view.conversazioni[0]!.id;
    expect(view.contatti.studio.map((p) => p.ruolo).sort()).toEqual([
      'Medico sostituto',
      'Medico titolare',
      'Segreteria',
    ]);
    // Tutti vedono la stessa conversazione dello studio.
    for (const who of ['collega', 'segreteria', 'sostituto'] as const)
      expect((await state(a, c[who]!)).conversazioni.map((x) => x.id)).toEqual([studioAll]);
    const admin = await state(a, c.amministratore!);
    expect(admin.ambiti.studio).toBe(false);
    expect(admin.conversazioni).toEqual([]);
    expect(
      (await req(a, c.amministratore!, 'POST', `/api/chat/${studioAll}/messaggi`, { testo: 'x' }))
        .statusCode,
    ).toBe(404);
    // Un altro studio non vede la conversazione.
    expect((await req(b, c.bTitolare!, 'GET', `/api/chat/${studioAll}/messaggi`)).statusCode).toBe(
      404,
    );
  });

  it('un messaggio a tutto lo studio: contatore dei non letti, poi letto', async () => {
    await send(a, c.titolare!, studioAll, { testo: '  Riunione alle 13 in sala  ' });
    const s = await state(a, c.collega!);
    expect(s.nonLetti).toBe(1);
    expect(s.conversazioni[0]).toMatchObject({
      nonLetti: 1,
      ultimo: { autore: 'Dott.ssa Elena Marchi', testo: 'Riunione alle 13 in sala' },
    });
    // Chi scrive non ha messaggi da leggere.
    expect((await state(a, c.titolare!)).nonLetti).toBe(0);
    const th = await thread(a, c.collega!, studioAll);
    const m = th.messaggi.at(-1)!;
    expect(m).toMatchObject({ mio: false, testo: 'Riunione alle 13 in sala', ritirato: false });
    expect(m.modificabileFino).toBeNull();
    expect(th.conversazione.avvisi[0]).toMatch(/10 giorni/);
    const read = await req(a, c.collega!, 'POST', `/api/chat/${studioAll}/letto`, { fino: m.ora });
    expect(read.statusCode, read.body).toBe(200);
    expect((await state(a, c.collega!)).nonLetti).toBe(0);
    expect((await state(a, c.segreteria!)).nonLetti).toBe(1);
  });

  it('modifica e ritiro solo di chi scrive, entro 2 minuti', async () => {
    const id = await send(a, c.titolare!, studioAll, { testo: 'Testo sbagliato' });
    expect(
      (await req(a, c.collega!, 'PATCH', `/api/chat/messaggi/${id}`, { testo: 'Altro' }))
        .statusCode,
    ).toBe(409);
    const ok = await req(a, c.titolare!, 'PATCH', `/api/chat/messaggi/${id}`, {
      testo: 'Testo giusto',
    });
    expect(ok.statusCode, ok.body).toBe(200);
    let m = (await thread(a, c.titolare!, studioAll)).messaggi.find((x) => x.id === id)!;
    expect(m.testo).toBe('Testo giusto');
    expect(m.modificatoIl).not.toBeNull();
    expect(m.modificabileFino).not.toBeNull();
    a.clock.advance(2 * 60_000 + 1000);
    const late = await req(a, c.titolare!, 'PATCH', `/api/chat/messaggi/${id}`, { testo: 'Tardi' });
    expect(late.statusCode).toBe(409);
    expect(late.json<{ errore: string }>().errore).toMatch(/entro 2 minuti/);
    expect((await req(a, c.titolare!, 'POST', `/api/chat/messaggi/${id}/ritira`)).statusCode).toBe(
      409,
    );
    m = (await thread(a, c.titolare!, studioAll)).messaggi.find((x) => x.id === id)!;
    expect(m.modificabileFino).toBeNull();

    // Ritirato: testo e allegati se ne vanno, resta il segno.
    const w = await send(a, c.titolare!, studioAll, {
      testo: 'Con allegato',
      allegati: [file('esito.pdf', 'application/pdf', PDF)],
    });
    const fileId = (await thread(a, c.collega!, studioAll)).messaggi.find((x) => x.id === w)!
      .allegati[0]!.id;
    expect((await req(a, c.titolare!, 'POST', `/api/chat/messaggi/${w}/ritira`)).statusCode).toBe(
      200,
    );
    m = (await thread(a, c.collega!, studioAll)).messaggi.find((x) => x.id === w)!;
    expect(m).toMatchObject({ ritirato: true, testo: '', allegati: [], paziente: null });
    expect((await req(a, c.collega!, 'GET', `/api/chat/allegati/${fileId}`)).statusCode).toBe(404);
    expect(
      await t.db.select().from(chatAttachment).where(eq(chatAttachment.messageId, w)),
    ).toHaveLength(0);
    // La protezione del database: autore e ritiro restano.
    await expect(
      t.db.execute(
        sql`update chat_message set author_user_id = ${a.users.collega.id} where id = ${id}`,
      ),
    ).rejects.toThrow();
    await expect(
      t.db.execute(sql`update chat_message set body = 'di nuovo' where id = ${w}`),
    ).rejects.toThrow();
    // Il ritiro è definitivo: il vincolo della forma ammette un messaggio vuoto non ritirato, la
    // protezione no.
    await expect(
      t.db.execute(sql`update chat_message set withdrawn_at = null where id = ${w}`),
    ).rejects.toThrow();
    await expect(
      t.db.execute(sql`update chat_message set body = 'senza ora' where id = ${id}`),
    ).rejects.toThrow();
  });

  it('allegati: PDF, JPEG e PNG, al massimo 5, aperti da chi vede la conversazione', async () => {
    const id = await send(a, c.titolare!, studioAll, {
      testo: '',
      allegati: [file('referto.pdf', 'application/pdf', PDF), file('foto.png', 'image/png', PNG)],
    });
    const m = (await thread(a, c.segreteria!, studioAll)).messaggi.find((x) => x.id === id)!;
    expect(m.allegati.map((f) => [f.nome, f.tipo, f.dimensione])).toEqual([
      ['foto.png', 'image/png', PNG.length],
      ['referto.pdf', 'application/pdf', PDF.length],
    ]);
    const pdf = m.allegati.find((f) => f.tipo === 'application/pdf')!;
    const got = await req(a, c.segreteria!, 'GET', `/api/chat/allegati/${pdf.id}`);
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('application/pdf');
    expect(got.headers['content-security-policy']).toBe('sandbox');
    expect(got.rawPayload.equals(PDF)).toBe(true);
    expect(
      (await req(a, c.amministratore!, 'GET', `/api/chat/allegati/${pdf.id}`)).statusCode,
    ).toBe(404);
    expect((await req(b, c.bTitolare!, 'GET', `/api/chat/allegati/${pdf.id}`)).statusCode).toBe(
      404,
    );
    const wrong = await req(a, c.titolare!, 'POST', `/api/chat/${studioAll}/messaggi`, {
      allegati: [file('finto.png', 'image/png', PDF)],
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json<{ errore: string }>().errore).toMatch(/tipo dichiarato/);
    const six = await req(a, c.titolare!, 'POST', `/api/chat/${studioAll}/messaggi`, {
      allegati: Array.from({ length: 6 }, (_, i) => file(`f${i}.pdf`, 'application/pdf', PDF)),
    });
    expect(six.statusCode).toBe(400);
    const empty = await req(a, c.titolare!, 'POST', `/api/chat/${studioAll}/messaggi`, {
      testo: '   ',
    });
    expect(empty.statusCode).toBe(400);
  });

  it('il paziente collegato: i permessi di sempre per aprirlo, l’accesso nel registro', async () => {
    const pid = a.patients.collega[0]!;
    await send(a, c.collega!, studioAll, { testo: 'Lo vedi tu domani?', pazienteId: pid });
    const [log] = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.patientId, pid), eq(accessLog.action, 'chat_collegamento')));
    expect(log).toMatchObject({ outcome: 'consentito', userId: a.users.collega.id });
    const [p] = await t.db.select().from(patient).where(eq(patient.id, pid));
    const own = (await thread(a, c.collega!, studioAll)).messaggi.at(-1)!;
    expect(own.paziente).toEqual({
      apri: 'cartella',
      id: pid,
      nome: `${p!.lastName} ${p!.firstName}`,
      codiceFiscale: p!.fiscalCode,
    });
    // Il sostituto ha l'autorizzazione solo sull'archivio del titolare: niente nome, niente cartella.
    const sub = (await thread(a, c.sostituto!, studioAll)).messaggi.at(-1)!;
    expect(sub.paziente).toEqual({
      apri: null,
      nota: 'Paziente menzionato: non hai accesso alla sua cartella',
    });
    // Un paziente di un altro studio non si collega.
    const other = await req(a, c.titolare!, 'POST', `/api/chat/${studioAll}/messaggi`, {
      testo: 'x',
      pazienteId: b.patients.titolare[0],
    });
    expect(other.statusCode).toBe(404);
  });

  it('conversazioni a due e gruppi: le vede solo chi partecipa, da quando entra', async () => {
    const open = async (cookie: string, utenteId: string) => {
      const r = await req(a, cookie, 'POST', '/api/chat/diretta', { ambito: 'studio', utenteId });
      expect(r.statusCode, r.body).toBe(200);
      return r.json<{ id: string }>().id;
    };
    const pair = await open(c.titolare!, a.users.collega.id);
    expect(await open(c.titolare!, a.users.collega.id)).toBe(pair);
    expect(await open(c.collega!, a.users.titolare.id)).toBe(pair);
    expect((await req(a, c.segreteria!, 'GET', `/api/chat/${pair}/messaggi`)).statusCode).toBe(404);
    expect(
      (
        await req(a, c.titolare!, 'POST', '/api/chat/diretta', {
          ambito: 'studio',
          utenteId: a.users.amministratore.id,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await req(a, c.titolare!, 'POST', '/api/chat/diretta', {
          ambito: 'studio',
          utenteId: a.users.titolare.id,
        })
      ).statusCode,
    ).toBe(400);
    await send(a, c.titolare!, pair, { testo: 'Ci sei?' });
    const s = await state(a, c.collega!);
    expect(s.conversazioni.find((x) => x.id === pair)).toMatchObject({
      tipo: 'due',
      titolo: 'Dott.ssa Elena Marchi',
      nonLetti: 1,
    });

    const g = await req(a, c.titolare!, 'POST', '/api/chat/gruppi', {
      ambito: 'studio',
      nome: 'Turni di dicembre',
      partecipanti: [a.users.segreteria.id],
    });
    expect(g.statusCode, g.body).toBe(201);
    const group = g.json<{ id: string }>().id;
    expect((await req(a, c.collega!, 'GET', `/api/chat/${group}/messaggi`)).statusCode).toBe(404);
    await send(a, c.titolare!, group, { testo: 'prima' });
    a.clock.advance(1000);
    const add = await req(a, c.segreteria!, 'POST', `/api/chat/${group}/partecipanti`, {
      utenteId: a.users.collega.id,
    });
    expect(add.statusCode, add.body).toBe(200);
    await send(a, c.titolare!, group, { testo: 'dopo' });
    const seen = await thread(a, c.collega!, group);
    expect(seen.conversazione.titolo).toBe('Turni di dicembre');
    expect(seen.messaggi.map((m) => m.testo)).toEqual(['dopo']);
    expect((await req(a, c.collega!, 'POST', `/api/chat/${group}/esci`)).statusCode).toBe(200);
    expect((await req(a, c.collega!, 'GET', `/api/chat/${group}/messaggi`)).statusCode).toBe(404);
    expect((await req(a, c.titolare!, 'POST', `/api/chat/${studioAll}/esci`)).statusCode).toBe(409);
    // Un gruppo con chi non usa la chat dello studio non si crea.
    expect(
      (
        await req(a, c.titolare!, 'POST', '/api/chat/gruppi', {
          ambito: 'studio',
          nome: 'Con l’amministratore',
          partecipanti: [a.users.amministratore.id],
        })
      ).statusCode,
    ).toBe(404);
  });

  it('la chat dell’AFT: solo i medici che hanno aderito; il paziente solo con il consenso', async () => {
    const [x] = await t.db
      .insert(aft)
      .values({ name: 'AFT di prova', createdBy: a.users.titolare.id })
      .returning();
    // I due studi hanno orologi propri: il secondo si rimette pari al primo.
    const lag = a.clock.now().getTime() - b.clock.now().getTime();
    if (lag > 0) b.clock.advance(lag);
    const at = new Date(a.clock.now().getTime() - 60_000);
    await t.db.insert(aftMember).values([
      { aftId: x!.id, userId: a.users.titolare.id, joinedAt: at, sharing: true },
      { aftId: x!.id, userId: b.users.titolare.id, joinedAt: at, sharing: false },
    ]);
    const mine = await state(a, c.titolare!);
    expect(mine.ambiti.aft).toEqual({ id: x!.id, nome: 'AFT di prova' });
    const all = mine.conversazioni.find((s) => s.ambito === 'aft')!;
    expect(all).toMatchObject({ tipo: 'tutti', titolo: 'Tutta l’AFT' });
    // Chi non ha aderito, e la segreteria, non la vedono.
    expect((await state(a, c.collega!)).ambiti.aft).toBeNull();
    expect((await state(a, c.segreteria!)).ambiti.aft).toBeNull();
    expect((await state(b, c.bTitolare!)).conversazioni.map((s) => s.id)).toContain(all.id);
    const th = await thread(b, c.bTitolare!, all.id);
    expect(th.conversazione.avvisi.join(' ')).toMatch(/consenso alla condivisione/);

    const pid = a.richPatient;
    const refused = await req(a, c.titolare!, 'POST', `/api/chat/${all.id}/messaggi`, {
      testo: 'Un parere?',
      pazienteId: pid,
    });
    expect(refused.statusCode).toBe(403);
    expect(refused.json<{ errore: string }>().errore).toMatch(/consenso/);
    const logs = await t.db
      .select()
      .from(accessLog)
      .where(and(eq(accessLog.patientId, pid), eq(accessLog.action, 'chat_collegamento')));
    expect(logs.map((l) => l.outcome)).toContain('negato');

    await t.db.insert(consent).values({
      patientId: pid,
      kind: AFT_CONSENT_KEY,
      status: 'given',
      givenOn: '2026-11-02',
      recordedBy: a.users.titolare.id,
    });
    await send(a, c.titolare!, all.id, { testo: 'Un parere?', pazienteId: pid });
    const [p] = await t.db.select().from(patient).where(eq(patient.id, pid));
    const seenB = (await thread(b, c.bTitolare!, all.id)).messaggi.at(-1)!;
    expect(seenB.paziente).toEqual({
      apri: 'aft',
      nome: `${p!.lastName} ${p!.firstName}`,
      codiceFiscale: p!.fiscalCode,
    });
    expect((await thread(a, c.titolare!, all.id)).messaggi.at(-1)!.paziente).toMatchObject({
      apri: 'cartella',
      id: pid,
    });
    // Il curante smette di condividere: il nome non si vede più nell'altro studio.
    await t.db
      .update(aftMember)
      .set({ sharing: false })
      .where(eq(aftMember.userId, a.users.titolare.id));
    expect((await thread(b, c.bTitolare!, all.id)).messaggi.at(-1)!.paziente).toEqual({
      apri: null,
      nota: 'Paziente non più condiviso nell’AFT',
    });
    // Conversazione a due fra medici di studi diversi dell'AFT.
    const d = await req(a, c.titolare!, 'POST', '/api/chat/diretta', {
      ambito: 'aft',
      utenteId: b.users.titolare.id,
    });
    expect(d.statusCode, d.body).toBe(200);
    const pairId = d.json<{ id: string }>().id;
    await send(b, c.bTitolare!, pairId, { testo: 'Ciao, ti chiamo dopo' });
    expect((await state(a, c.titolare!)).conversazioni.find((s) => s.id === pairId)).toMatchObject({
      nonLetti: 1,
    });
    expect(
      (
        await req(a, c.collega!, 'POST', '/api/chat/diretta', {
          ambito: 'aft',
          utenteId: b.users.titolare.id,
        })
      ).statusCode,
    ).toBe(403);
  });

  it('gli avvisi in tempo reale, la presenza e la fine del flusso con la sessione bloccata', async () => {
    await a.app.listen({ port: 0, host: '127.0.0.1' });
    const address = a.app.server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${address.port}/api/chat/eventi`, {
      headers: { cookie: c.collega! },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
    expect(res.headers.get('x-accel-buffering')).toBe('no');
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const s = { buf: '', done: false };
    const until = async (pattern: RegExp) => {
      const deadline = Date.now() + 5000;
      while (!pattern.test(s.buf) && !s.done) {
        const left = deadline - Date.now();
        if (left <= 0) throw new Error(`Manca ${pattern} in: ${s.buf}`);
        const r = await Promise.race([
          reader.read(),
          new Promise<'tempo'>((ok) => setTimeout(() => ok('tempo'), left)),
        ]);
        if (r === 'tempo') continue;
        if (r.done) s.done = true;
        else s.buf += decoder.decode(r.value, { stream: true });
      }
      expect(s.buf).toMatch(pattern);
    };
    await until(/event: pronto/);
    await send(a, c.titolare!, studioAll, { testo: 'Avviso in tempo reale' });
    await until(
      new RegExp(`event: chat\\ndata: \\{"tipo":"messaggio","conversazione":"${studioAll}"\\}`),
    );
    // L'avviso non porta il testo.
    expect(s.buf).not.toMatch(/Avviso in tempo reale/);
    // La collega ha la pagina aperta: è collegata.
    const view = (await req(a, c.titolare!, 'GET', '/api/chat')).json<{
      contatti: { studio: { nome: string; collegato: boolean }[] };
    }>();
    expect(view.contatti.studio.find((p) => p.nome === 'Dott. Paolo Serra')!.collegato).toBe(true);
    // Sessione bloccata: il flusso si chiude.
    await t.db
      .update(session)
      .set({ lockedAt: a.clock.now() })
      .where(eq(session.userId, a.users.collega.id));
    await until(/event: fine/);
    while (!s.done) {
      const r = await reader.read();
      s.done = r.done;
    }
    expect(s.done).toBe(true);
    // Dopo 90 secondi senza pagina aperta non è più collegata.
    a.clock.advance(91_000);
    const later = (await req(a, c.titolare!, 'GET', '/api/chat')).json<{
      contatti: { studio: { nome: string; collegato: boolean }[] };
    }>();
    expect(later.contatti.studio.find((p) => p.nome === 'Dott. Paolo Serra')!.collegato).toBe(
      false,
    );
  });

  it('dopo 10 giorni i messaggi non si vedono e la pulizia li cancella con gli allegati', async () => {
    const old = await send(a, c.titolare!, studioAll, {
      testo: 'Messaggio che scade',
      allegati: [file('scade.pdf', 'application/pdf', PDF)],
    });
    a.clock.advance(10 * 86_400_000 + 60_000);
    // Le sessioni sono scadute con il tempo: si rientra.
    c.titolare = await login(a, 'titolare');
    c.collega = await login(a, 'collega');
    c.sostituto = await login(a, 'sostituto');
    const th = await thread(a, c.collega, studioAll);
    expect(th.messaggi.map((m) => m.id)).not.toContain(old);
    expect((await state(a, c.collega)).nonLetti).toBe(0);
    const purged = await a.app.chatService.purge();
    expect(purged.messaggi).toBeGreaterThan(0);
    expect(purged.allegati).toBeGreaterThan(0);
    expect(await t.db.select().from(chatMessage).where(eq(chatMessage.id, old))).toHaveLength(0);
    // L'autorizzazione del sostituto è finita: niente più chat dello studio.
    expect((await state(a, c.sostituto)).ambiti.studio).toBe(false);
  });
});
