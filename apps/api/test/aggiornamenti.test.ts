import { PROGRAM_VERSION, RELEASE_NOTES } from '@mmg/domain';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appUser } from '../src/db/schema';
import { addAnnouncement } from '../src/service-info/announcements';
import { runAnnouncementsCommand } from '../src/service-info/announcements-command';
import { createScenario, login, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Aggiornamenti del programma (D406): la versione del servizio, che la pagina chiede da sola senza
 * allungare la sessione; gli avvisi di SCRIPT nel loro periodo; le «Novità» non ancora lette; il
 * comando del server per gli avvisi.
 */
describe('aggiornamenti del programma (D406)', () => {
  let t: TestDatabase;
  let s: Scenario;
  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
  });
  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  const get = (url: string, cookie?: string) =>
    s.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });

  it('la versione del servizio, solo con la sessione, e la richiesta non allunga la sessione', async () => {
    expect((await get('/api/servizio')).statusCode).toBe(401);
    const cookie = await login(s, 'titolare');
    const first = await get('/api/servizio', cookie);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ versione: PROGRAM_VERSION, avvisi: [] });
    // La pagina chiede la versione dopo 4 minuti: non è attività. Due minuti dopo sono passati 6
    // minuti dall'ultima attività vera, oltre i 5 dello studio: la sessione è bloccata.
    s.clock.advance(4 * 60_000);
    expect((await get('/api/servizio', cookie)).statusCode).toBe(200);
    s.clock.advance(2 * 60_000);
    expect((await get('/api/io', cookie)).statusCode).toBe(423);
  });

  it('gli avvisi di SCRIPT si vedono solo nel loro periodo, dal più vicino', async () => {
    const now = s.clock.now().getTime();
    const at = (hours: number) => new Date(now + hours * 3_600_000);
    const add = async (
      kind: 'maintenance' | 'change',
      text: string,
      showFrom: number,
      startsAt: number,
      endsAt: number | null,
    ) => {
      const r = await addAnnouncement(s.db, {
        kind,
        text,
        showFrom: at(showFrom),
        startsAt: at(startsAt),
        endsAt: endsAt === null ? null : at(endsAt),
        author: 'Operatore di prova',
      });
      if ('errors' in r) throw new Error(r.errors.join(' '));
      return r.id;
    };
    const maintenance = await add('maintenance', 'Manutenzione in vista.', -24, 48, 50);
    await add('maintenance', 'Si vedrà domani.', 24, 72, 74);
    await add('maintenance', 'Finita.', -120, -3, -1);
    const change = await add('change', 'Cambiamento in arrivo.', -1, 24, null);
    await add('change', 'Già rilasciato.', -48, -1, null);
    const cookie = await login(s, 'collega');
    const r = await get('/api/servizio', cookie);
    const avvisi = r.json<{ avvisi: { id: string; tipo: string; fine: string | null }[] }>().avvisi;
    expect(avvisi.map((a) => a.id)).toEqual([change, maintenance]);
    expect(avvisi.map((a) => a.tipo)).toEqual(['cambiamento', 'manutenzione']);
    expect(avvisi[0]!.fine).toBeNull();
  });

  it('le «Novità» non lette arrivano con i dati dell’utente, finché non si leggono', async () => {
    const cookie = await login(s, 'segreteria');
    const userId = s.users.segreteria.id;
    const io = async () =>
      (await get('/api/io', cookie)).json<{ novita: { versione: string; voci: string[] }[] }>()
        .novita;
    const withItems = RELEASE_NOTES.filter((n) => n.items.length > 0);
    // Letta l'ultima versione prima delle «Novità»: tutte da leggere, dalla più nuova.
    await s.db.update(appUser).set({ releaseNotesSeen: '0.27.0' }).where(eq(appUser.id, userId));
    const unread = await io();
    expect(unread.map((n) => n.versione)).toEqual(withItems.map((n) => n.version).reverse());
    expect(unread[0]!.versione).toBe(PROGRAM_VERSION);
    expect(unread[0]!.voci.length).toBeGreaterThan(0);
    const all = await get('/api/novita', cookie);
    expect(all.json<{ daLeggere: string[] }>().daLeggere).toContain(PROGRAM_VERSION);
    // «Ho letto».
    const read = await s.app.inject({
      method: 'POST',
      url: '/api/novita/lette',
      payload: {},
      headers: { cookie },
    });
    expect(read.statusCode).toBe(200);
    expect(await io()).toEqual([]);
    const [row] = await s.db
      .select({ seen: appUser.releaseNotesSeen })
      .from(appUser)
      .where(eq(appUser.id, userId));
    expect(row!.seen).toBe(PROGRAM_VERSION);
    // La pagina «Novità» le tiene tutte.
    const page = (await get('/api/novita', cookie)).json<{
      versione: string;
      rilasci: { versione: string }[];
      daLeggere: string[];
    }>();
    expect(page.versione).toBe(PROGRAM_VERSION);
    expect(page.rilasci.map((n) => n.versione)).toEqual(withItems.map((n) => n.version).reverse());
    expect(page.daLeggere).toEqual([]);
  });

  it('chi non ne ha mai lette vede le «Novità» dei rilasci dal giorno in cui è stato creato', async () => {
    const cookie = await login(s, 'amministratore');
    const userId = s.users.amministratore.id;
    const io = async () =>
      (await get('/api/io', cookie)).json<{ novita: { versione: string }[] }>().novita;
    // Un utente nuovo comincia dalla versione in cui è creato: nessuna storia di prima.
    expect(await io()).toEqual([]);
    const [created] = await s.db
      .select({ seen: appUser.releaseNotesSeen })
      .from(appUser)
      .where(eq(appUser.id, userId));
    expect(created!.seen).toBe(PROGRAM_VERSION);
    // Chi c'era prima delle «Novità» non ne ha lette: vede quelle dal giorno in cui è stato creato.
    const latest = RELEASE_NOTES.at(-1)!;
    // Creato il giorno dell'ultimo rilascio: la vede.
    await s.db
      .update(appUser)
      .set({ releaseNotesSeen: null, createdAt: new Date(`${latest.date}T08:00:00Z`) })
      .where(eq(appUser.id, userId));
    expect((await io()).map((n) => n.versione)).toContain(latest.version);
    // Creato dopo: un utente nuovo non riceve la storia di prima.
    const after = new Date(`${latest.date}T12:00:00Z`);
    after.setUTCDate(after.getUTCDate() + 1);
    await s.db.update(appUser).set({ createdAt: after }).where(eq(appUser.id, userId));
    expect(await io()).toEqual([]);
  });
});

describe('comando del server per gli avvisi (D406)', () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.drop();
  });

  /** Lunedì 30/11/2026 alle 9:00, ora di Roma. */
  const NOW = new Date('2026-11-30T08:00:00Z');

  async function run(...argv: string[]) {
    const out: string[] = [];
    const err: string[] = [];
    const code = await runAnnouncementsCommand(
      t.db,
      argv,
      NOW,
      (l) => out.push(l),
      (l) => err.push(l),
    );
    return { code, out, err };
  }

  it('scrive una manutenzione nelle fasce, annunciata in tempo, senza avvertimenti', async () => {
    // Sabato 12/12/2026 dalle 22 all'1:30, annunciata da martedì 1/12: sette giorni lavorativi
    // interi (2, 3, 4, 7, 9, 10, 11), perché l'8 dicembre è festivo.
    const r = await run(
      '--manutenzione',
      '--inizio',
      '2026-12-12 22:00',
      '--fine',
      '2026-12-13 01:30',
      '--dal',
      '2026-12-01 09:00',
      '--testo',
      'Aggiornamento del database.',
      '--autore',
      'Operatore di prova',
    );
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out[0]).toMatch(/^Avviso scritto: [0-9a-f-]{36}$/);
    expect(r.out.filter((l) => l.startsWith('Attenzione'))).toEqual([]);
    expect(r.out).toContain(
      'La manutenzione va annunciata anche per posta elettronica al referente di ogni studio.',
    );
    const list = await run('--elenco');
    expect(list.out.join('\n')).toContain(
      'manutenzione  programmato  dal 12/12/2026, 22:00 al 13/12/2026, 01:30',
    );
  });

  it('avverte se la manutenzione cade nell’orario degli studi o è annunciata tardi, e la scrive', async () => {
    const r = await run(
      '--manutenzione',
      '--inizio',
      '2026-12-15 10:00',
      '--fine',
      '2026-12-15 15:00',
      '--dal',
      '2026-12-14 09:00',
      '--testo',
      'Intervento urgente.',
      '--autore',
      'Operatore di prova',
    );
    expect(r.code).toBe(0);
    const warnings = r.out.filter((l) => l.startsWith('Attenzione'));
    expect(warnings).toHaveLength(3);
    expect(warnings.join('\n')).toContain('al più 4');
    expect(warnings.join('\n')).toContain('conta come indisponibilità');
    expect(warnings.join('\n')).toContain('0 giorni lavorativi');
  });

  it('rifiuta un avviso incompleto o con date che non esistono, e lo dice in chiaro', async () => {
    const missing = await run('--manutenzione', '--inizio', '2026-12-12 22:00', '--testo', 'x');
    expect(missing.code).toBe(1);
    expect(missing.err).toContain('--fine: manca.');
    expect(missing.err).toContain('--autore: manca.');
    const bad = await run(
      '--cambiamento',
      '--inizio',
      '2026-02-30 10:00',
      '--testo',
      'Nuova ricetta.',
      '--autore',
      'Operatore di prova',
    );
    expect(bad.code).toBe(1);
    expect(bad.err[0]).toContain('non è una data e un’ora');
    const both = await run('--elenco', '--togli', '00000000-0000-0000-0000-000000000000');
    expect(both.code).toBe(1);
    const late = await run(
      '--cambiamento',
      '--inizio',
      '2026-12-10 08:00',
      '--dal',
      '2026-12-11 08:00',
      '--testo',
      'Nuova ricetta.',
      '--autore',
      'Operatore di prova',
    );
    expect(late.code).toBe(1);
    expect(late.err).toContain('L’avviso comincerebbe a vedersi dopo l’inizio.');
  });

  it('avverte anche se un cambiamento si vede troppo tardi, e lo scrive', async () => {
    // Da lunedì 30/11 a mercoledì 2/12 c'è un giorno lavorativo intero, l'1/12.
    const r = await run(
      '--cambiamento',
      '--inizio',
      '2026-12-02 06:00',
      '--testo',
      'Cambia la stampa del promemoria.',
      '--autore',
      'Operatore di prova',
    );
    expect(r.code).toBe(0);
    expect(r.out.slice(1)).toEqual([
      'Attenzione: Si vede con 1 giorno lavorativo intero di anticipo: ne servono almeno 5.',
    ]);
  });

  it('toglie un avviso con il suo identificativo', async () => {
    const r = await run(
      '--cambiamento',
      '--inizio',
      '2026-12-20 06:00',
      '--testo',
      'Cambia la stampa del promemoria.',
      '--autore',
      'Operatore di prova',
    );
    const id = r.out[0]!.replace('Avviso scritto: ', '');
    expect((await run('--togli', id)).out).toEqual(['Avviso tolto.']);
    expect((await run('--togli', id)).err).toEqual(['Nessun avviso con questo identificativo.']);
    expect((await run('--togli', 'qualcosa')).code).toBe(1);
  });
});
