import { createHash } from 'node:crypto';
import { and, asc, eq, isNotNull, max } from 'drizzle-orm';
import { checkFiscalCode } from '@mmg/domain';
import {
  HttpReadyClient,
  ReadyError,
  readyBaseUrl,
  type ReadyClient,
  type ReadyPatient,
  type ReadySettings,
} from '@mmg/integrations';
import { logAccess } from '../audit/access-log';
import type { Database } from '../db/client';
import { archive, readyLink, readyListArchive } from '../db/schema';
import { HttpError } from '../http/errors';
import { studioDate } from '../prescriptions/rules-check';
import { decryptSecret, deriveKey, encryptSecret } from '../security/secrets';
import { appListRows } from './app-list';

/** La chiave dello studio per l'app si cifra con una chiave derivata, legata allo studio. */
export const readyKey = (appKey: Buffer) => deriveKey(appKey, 'collegamento-app-studio');
export const readyAad = (studioId: string) => Buffer.from(`app-studio:${studioId}`, 'utf8');

export type ReadyClientFactory = (link: { baseUrl: string; key: string }) => ReadyClient;
type Link = typeof readyLink.$inferSelect;

export interface ReadyActor {
  userId: string;
  studioId: string;
  workstation?: string | null;
}

/** Perché parte l'elenco: il giro di notte, un cambio trovato dal controllo, l'amministratore. */
export type ListReason = 'notte' | 'cambio' | 'a_mano';

/**
 * Indirizzi della rete dello studio o del server: in produzione l'app non sta lì, e la cartella
 * non chiama i servizi interni con l'indirizzo scritto da un amministratore di studio.
 */
const INTERNAL_HOST =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[[0-9a-f:.]*\])$/i;

const hashOf = (rows: ReadyPatient[]) =>
  createHash('sha256').update(JSON.stringify(rows)).digest('hex');
const EMPTY_HASH = hashOf([]);

const DAYS = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];

/** I testi dei motivi per cui l'app ha scartato righe, contati: senza i dati dei pazienti. */
function rejectedSummary(scartati: { motivo: string }[]) {
  const counts = new Map<string, number>();
  for (const s of scartati) counts.set(s.motivo, (counts.get(s.motivo) ?? 0) + 1);
  return [...counts].map(([motivo, righe]) => ({ motivo, righe }));
}

/**
 * Il collegamento dello studio con la sua app delle prenotazioni e delle richieste (Ready!, D449,
 * D451). La cartella chiama sempre l'app, con le chiamate firmate; l'app non chiama mai la
 * cartella. Scambio 5: l'elenco degli assistiti in carico degli archivi che lo mandano, ogni notte
 * e dopo un cambio; ogni invio resta nel registro, senza il contenuto.
 */
export function createReadyService(deps: {
  db: Database;
  encryptionKey: Buffer;
  now: () => Date;
  /** Il cliente dell'app: per difetto le chiamate firmate; nelle prove il simulatore. */
  client?: ReadyClientFactory;
  /** Indirizzi http e della rete interna: solo in prova, per il simulatore. */
  allowLocal?: boolean;
}) {
  const { db, now } = deps;
  const key = readyKey(deps.encryptionKey);
  const clientFor: ReadyClientFactory =
    deps.client ?? ((l) => new HttpReadyClient({ baseUrl: l.baseUrl, key: l.key, now }));

  const linkOf = async (studioId: string): Promise<Link | null> =>
    (await db.select().from(readyLink).where(eq(readyLink.studioId, studioId)))[0] ?? null;

  /** Il cliente dell'app dello studio: null se il collegamento è spento o non è completo. */
  function clientOf(l: Link | null, evenIfOff = false): ReadyClient | null {
    if (!l || (!l.enabled && !evenIfOff) || !l.baseUrl || !l.keyEnc) return null;
    const secret = decryptSecret(key, l.keyEnc, readyAad(l.studioId)).toString('utf8');
    return clientFor({ baseUrl: l.baseUrl, key: secret });
  }

  function checkedUrl(raw: string): string {
    let url: URL;
    try {
      url = readyBaseUrl(raw);
    } catch (err) {
      throw new HttpError(
        400,
        err instanceof TypeError ? 'Indirizzo dell’app non valido' : (err as Error).message,
      );
    }
    if (!deps.allowLocal && (url.protocol !== 'https:' || INTERNAL_HOST.test(url.hostname)))
      throw new HttpError(400, 'L’indirizzo dell’app deve essere un indirizzo https:// pubblico');
    return url.toString();
  }

  async function settings(studioId: string) {
    const l = await linkOf(studioId);
    const archives = await db
      .select({ id: archive.id, nome: archive.name, incluso: readyListArchive.archiveId })
      .from(archive)
      .leftJoin(readyListArchive, eq(readyListArchive.archiveId, archive.id))
      .where(eq(archive.studioId, studioId))
      .orderBy(asc(archive.name));
    return {
      attivo: l?.enabled ?? false,
      indirizzo: l?.baseUrl ?? null,
      chiaveSalvata: !!l?.keyEnc,
      elenco: l?.listSentAt
        ? {
            inviatoIl: l.listSentAt.toISOString(),
            righe: l.listRows,
            scartati: l.listRejected,
            errore: l.listError,
          }
        : null,
      richieste: l?.requestsCheckedAt
        ? {
            letteIl: l.requestsCheckedAt.toISOString(),
            errore: l.requestsError,
            nonAbbinate: l.requestsUnmatched ?? 0,
          }
        : null,
      archivi: archives.map((a) => ({ id: a.id, nome: a.nome, incluso: a.incluso !== null })),
    };
  }

  /**
   * Le impostazioni, dall'amministratore. La chiave si scrive solo per cambiarla e non torna mai
   * indietro; con un indirizzo o una chiave nuovi l'elenco e le richieste ripartono da capo.
   */
  async function save(
    actor: ReadyActor,
    input: { attivo: boolean; indirizzo?: string | null; chiave?: string | null },
  ) {
    const l = await linkOf(actor.studioId);
    const baseUrl = input.indirizzo?.trim() ? checkedUrl(input.indirizzo) : null;
    const newKey = input.chiave?.trim() || null;
    if (newKey && !/^[\x21-\x7e]{32,200}$/.test(newKey))
      throw new HttpError(400, 'La chiave dell’app ha almeno 32 caratteri, senza spazi');
    if (input.attivo && !baseUrl) throw new HttpError(400, 'Serve l’indirizzo dell’app');
    if (input.attivo && !newKey && !l?.keyEnc)
      throw new HttpError(400, 'Serve la chiave che l’app ha dato allo studio');
    const changed = !!newKey || baseUrl !== (l?.baseUrl ?? null);
    const values = {
      enabled: input.attivo,
      baseUrl,
      ...(newKey
        ? { keyEnc: encryptSecret(key, Buffer.from(newKey, 'utf8'), readyAad(actor.studioId)) }
        : {}),
      ...(changed ? { listHash: null, requestsCursor: null } : {}),
      updatedAt: now(),
      updatedBy: actor.userId,
    };
    await db.transaction(async (tx) => {
      await tx
        .insert(readyLink)
        .values({ studioId: actor.studioId, ...values })
        .onConflictDoUpdate({ target: readyLink.studioId, set: values });
      await logAccess(tx, {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'amministrazione',
        outcome: 'riuscito',
        workstation: actor.workstation ?? null,
        details: {
          area: 'app_studio',
          azione: 'impostazioni_app',
          attivo: input.attivo,
          indirizzo: baseUrl,
          chiave_cambiata: !!newKey,
        },
      });
    });
    return settings(actor.studioId);
  }

  /** La prova del collegamento, anche prima di accenderlo: l'app risponde con la sua versione. */
  async function test(actor: ReadyActor) {
    const client = clientOf(await linkOf(actor.studioId), true);
    if (!client) throw new HttpError(400, 'Servono l’indirizzo e la chiave dell’app');
    let result: { riuscita: true; versione: string } | { riuscita: false; errore: string };
    try {
      result = { riuscita: true, versione: (await client.status()).versione };
    } catch (err) {
      result = {
        riuscita: false,
        errore: err instanceof ReadyError ? err.message : 'Collegamento non riuscito',
      };
    }
    await logAccess(db, {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'amministrazione',
      outcome: result.riuscita ? 'riuscito' : 'fallito',
      workstation: actor.workstation ?? null,
      details: {
        area: 'app_studio',
        azione: 'prova_collegamento_app',
        ...(result.riuscita ? {} : { errore: result.errore }),
      },
    });
    return result;
  }

  /**
   * L'elenco per l'app: gli assistiti in carico degli archivi che lo mandano, una riga per codice
   * fiscale. Solo i codici fiscali di persona fisica validi: con un codice provvisorio (STP, ENI)
   * l'app non apre un accesso.
   */
  async function listOf(studioId: string) {
    const ids = (
      await db
        .select({ id: readyListArchive.archiveId })
        .from(readyListArchive)
        .where(eq(readyListArchive.studioId, studioId))
    ).map((r) => r.id);
    const day = studioDate(now());
    const byCode = new Map<string, ReadyPatient>();
    for (const id of ids)
      for (const r of await appListRows(db, id, day)) {
        const code = r['codice fiscale'];
        if (byCode.has(code) || !checkFiscalCode(code).valid) continue;
        byCode.set(code, {
          codiceFiscale: code,
          cognome: r.cognome,
          nome: r.nome,
          email: r.email,
          cellulare: r.cellulare,
        });
      }
    const rows = [...byCode.values()].sort((a, b) =>
      a.codiceFiscale.localeCompare(b.codiceFiscale),
    );
    return { rows, archives: ids.length };
  }

  /**
   * Manda l'elenco, che nell'app prende il posto del precedente. Con «cambio» parte solo se
   * l'elenco è diverso dall'ultimo arrivato. Senza archivi che lo mandano parte un elenco vuoto
   * solo se prima ne era partito uno: i dati tolti escono anche dall'app.
   */
  async function sendList(studioId: string, reason: ListReason, actor?: ReadyActor) {
    const l = await linkOf(studioId);
    const client = clientOf(l);
    if (!l || !client) throw new HttpError(409, 'Il collegamento con l’app è spento');
    const { rows, archives } = await listOf(studioId);
    // Senza archivi: niente da mandare, se nell'app non c'è un elenco da togliere.
    if (!archives && (l.listHash === null || l.listHash === EMPTY_HASH)) {
      if (reason === 'a_mano')
        throw new HttpError(
          409,
          'Nessun archivio manda il suo elenco: lo sceglie il titolare in Strumenti › Elenchi',
        );
      return null;
    }
    const hash = hashOf(rows);
    if (reason === 'cambio' && hash === l.listHash) return null;
    const at = now();
    const log = (outcome: 'riuscito' | 'fallito', details: Record<string, unknown>) =>
      logAccess(db, {
        studioId,
        userId: actor?.userId ?? null,
        action: 'invio_elenco_app',
        outcome,
        workstation: actor?.workstation ?? null,
        details: { motivo: reason, archivi: archives, righe: rows.length, ...details },
      });
    try {
      const r = await client.replacePatientList(rows);
      await db
        .update(readyLink)
        .set({
          listSentAt: at,
          listRows: r.ricevuti,
          listRejected: r.scartati.length,
          listError: null,
          listHash: hash,
        })
        .where(eq(readyLink.studioId, studioId));
      await log('riuscito', { ricevuti: r.ricevuti, scartati: r.scartati.length });
      return { righe: rows.length, ricevuti: r.ricevuti, scartati: rejectedSummary(r.scartati) };
    } catch (err) {
      const message = err instanceof ReadyError ? err.message : 'Elenco non arrivato all’app';
      await db
        .update(readyLink)
        .set({ listSentAt: at, listError: message })
        .where(eq(readyLink.studioId, studioId));
      await log('fallito', { errore: message });
      throw new HttpError(502, message);
    }
  }

  /** Il giro su tutti gli studi con il collegamento acceso; un errore non ferma gli altri. */
  async function sendLists(reason: 'notte' | 'cambio', onError?: (err: unknown) => void) {
    const links = await db
      .select({ studioId: readyLink.studioId })
      .from(readyLink)
      .where(eq(readyLink.enabled, true));
    for (const { studioId } of links)
      try {
        await sendList(studioId, reason);
      } catch (err) {
        if (!(err instanceof HttpError && err.statusCode === 502)) onError?.(err);
      }
  }

  /** L'ultimo elenco partito, per sapere se il giro di stanotte manca. */
  async function lastListAt(): Promise<Date | null> {
    const [r] = await db
      .select({ at: max(readyLink.listSentAt) })
      .from(readyLink)
      .where(and(eq(readyLink.enabled, true), isNotNull(readyLink.listSentAt)));
    return r?.at ?? null;
  }

  /** Il titolare sceglie se il suo archivio manda l'elenco (D21: ogni esportazione è sua). */
  async function setArchive(actor: ReadyActor, archiveId: string, on: boolean) {
    await db.transaction(async (tx) => {
      if (on) {
        await tx
          .insert(readyListArchive)
          .values({
            archiveId,
            studioId: actor.studioId,
            enabledAt: now(),
            enabledBy: actor.userId,
          })
          .onConflictDoNothing();
        // Le richieste aperte nell'app dei pazienti di questo archivio entrano alla lettura dopo.
        await tx
          .update(readyLink)
          .set({ requestsCursor: null })
          .where(eq(readyLink.studioId, actor.studioId));
      } else await tx.delete(readyListArchive).where(eq(readyListArchive.archiveId, archiveId));
      await logAccess(tx, {
        studioId: actor.studioId,
        userId: actor.userId,
        action: 'elenco_app_automatico',
        outcome: 'riuscito',
        workstation: actor.workstation ?? null,
        details: { archivio: archiveId, attivo: on },
      });
    });
    return { incluso: on };
  }

  /** Un errore dell'app come risposta: un rifiuto dell'app (4xx) è 409, il resto 502. */
  const appFailure = (err: unknown, what: string) =>
    new HttpError(
      err instanceof ReadyError && err.status >= 400 && err.status < 500 ? 409 : 502,
      err instanceof ReadyError ? `${what}: ${err.message}` : `${what}: l’app non risponde`,
    );

  async function onClient(studioId: string) {
    const client = clientOf(await linkOf(studioId));
    if (!client) throw new HttpError(409, 'Il collegamento con l’app è spento');
    return client;
  }

  /** Versione completa: le fasce e i tipi di appuntamento del calendario dell'app, dall'app. */
  async function calendar(studioId: string): Promise<ReadySettings> {
    const client = await onClient(studioId);
    try {
      return await client.settings();
    } catch (err) {
      throw appFailure(err, 'Impostazioni dell’app non lette');
    }
  }

  /**
   * Le impostazioni del calendario dell'app, scritte dall'amministratore dalla cartella: fasce che
   * non si sovrappongono nello stesso giorno, un tipo per motivo. Nel registro le impostazioni
   * mandate, che non hanno dati dei pazienti.
   */
  async function saveCalendar(actor: ReadyActor, s: ReadySettings) {
    const hours = [...s.orari].sort(
      (a, b) => a.giorno - b.giorno || a.dalle.localeCompare(b.dalle),
    );
    for (const [i, h] of hours.entries()) {
      const day = DAYS[h.giorno - 1];
      if (h.dalle >= h.alle)
        throw new HttpError(400, `La fascia di ${day} finisce prima di cominciare`);
      const prev = hours[i - 1];
      if (prev && prev.giorno === h.giorno && prev.alle > h.dalle)
        throw new HttpError(
          400,
          `Due fasce di ${day} si sovrappongono: ${prev.dalle}–${prev.alle} e ${h.dalle}–${h.alle}`,
        );
    }
    if (new Set(s.tipi.map((t) => t.motivo)).size !== s.tipi.length)
      throw new HttpError(400, 'Un solo tipo di appuntamento per motivo');
    const client = await onClient(actor.studioId);
    const sent: ReadySettings = { orari: hours, tipi: s.tipi };
    const entry = {
      studioId: actor.studioId,
      userId: actor.userId,
      action: 'amministrazione' as const,
      workstation: actor.workstation ?? null,
    };
    try {
      const saved = await client.saveSettings(sent);
      await logAccess(db, {
        ...entry,
        outcome: 'riuscito',
        details: { area: 'app_studio', azione: 'calendario_app', ...sent },
      });
      return saved;
    } catch (err) {
      const failure = appFailure(err, 'Impostazioni non salvate nell’app');
      await logAccess(db, {
        ...entry,
        outcome: 'fallito',
        details: { area: 'app_studio', azione: 'calendario_app', errore: failure.message },
      });
      throw failure;
    }
  }

  /**
   * Versione completa: un messaggio ai pazienti di un gruppo (D451). L'app lo consegna solo agli
   * assistiti del suo elenco, e la sua notifica non dice il contenuto.
   */
  async function sendMessage(studioId: string, codes: string[], text: string) {
    const client = await onClient(studioId);
    try {
      return await client.sendMessage({ codiciFiscali: codes, testo: text });
    } catch (err) {
      throw appFailure(err, 'Messaggio non mandato');
    }
  }

  return {
    linkOf,
    clientOf,
    settings,
    save,
    test,
    sendList,
    sendLists,
    lastListAt,
    setArchive,
    calendar,
    saveCalendar,
    sendMessage,
  };
}

export type ReadyService = ReturnType<typeof createReadyService>;
