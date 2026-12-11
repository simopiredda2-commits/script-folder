import { createHash, randomBytes } from 'node:crypto';
import {
  ATTACHMENT_MAX_MB,
  can,
  SCANNER_COLORS,
  SCANNER_DPI,
  SCANNER_MAX_PAGES,
  SCANNER_NAME_MAX,
  SCANNER_ONLINE_SECONDS,
  SCANNER_PAIRING_MINUTES,
  SCANNER_SCAN_MINUTES,
  SCANNER_SIDES,
  SCANNER_TAKE_SECONDS,
  SCANNER_WAIT_SECONDS,
} from '@mmg/domain';
import { and, asc, eq, gt, isNotNull, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { logAccess } from '../audit/access-log';
import type { Actor } from '../auth/service';
import type { Database } from '../db/client';
import {
  scannerDevice,
  scannerPresence,
  scannerScan,
  scannerScanContent,
  studio,
} from '../db/schema';
import { withActor, type Tx } from '../db/tx';
import { HttpError } from '../http/errors';
import { storeAttachment } from './followup';
import {
  insertReview,
  resolveOwner,
  type ResolvedItem,
  type ReviewChoice,
} from './item-attachments';
import { checkScannedPdf, ownerColumns, pdfContent } from './phone-scan';

/**
 * Lo scanner del PC (D378, D419, D432, D433). Il programma per lo scanner si abbina allo studio
 * una volta, con un codice chiesto dall'amministratore; poi aspetta le richieste dal nostro
 * servizio, con domande che restano aperte qualche secondo. Negli allegati di una voce chi può
 * allegare sceglie il PC, lo scanner, il lato, i colori e la risoluzione; il programma prende la
 * richiesta, scansiona e manda il PDF, oppure dice perché non è riuscita. Il documento aspetta chi
 * l'ha chiesto, che lo guarda e lo allega alla voce o lo scarta, come quello dal telefono (D418).
 * Il programma non riceve niente della cartella: solo lo scanner e le scelte.
 */

/** Codici e credenziali: 32 byte casuali in base64url. Si tiene solo la loro impronta. */
const secret = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Codice di abbinamento non valido');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const newSecret = () => randomBytes(32).toString('base64url');

const NOT_PAIRED =
  'Il programma non è abbinato allo studio, o l’abbinamento è stato tolto: va abbinato di nuovo';
const PAIRING_NOT_VALID =
  'Il codice di abbinamento non vale più: chiedine uno nuovo in Strumenti, sezione «Scanner»';

// ---------------------------------------------------------------------------------------------
// Corpi delle richieste

export const pairingNameBody = z
  .object({ nome: z.string().trim().min(1).max(SCANNER_NAME_MAX) })
  .strict();

export const pairingCheckBody = z.object({ codice: secret }).strict();

export const pairBody = z
  .object({
    codice: secret,
    computer: z.string().trim().min(1).max(100),
    sistema: z.string().trim().min(1).max(100),
    versione: z.string().trim().min(1).max(40),
  })
  .strict();

const dpiValue = z
  .number()
  .int()
  .refine((d) => (SCANNER_DPI as readonly number[]).includes(d), 'Risoluzione non valida');

/** Uno scanner trovato dal programma, con le scelte che offre (quando le conosce). */
const scannerEntry = z
  .object({
    id: z.string().min(1).max(300),
    nome: z.string().trim().min(1).max(200),
    driver: z.string().max(20),
    lati: z.array(z.enum(SCANNER_SIDES)).max(SCANNER_SIDES.length),
    colori: z.array(z.enum(SCANNER_COLORS)).max(SCANNER_COLORS.length),
    dpi: z.array(dpiValue).max(SCANNER_DPI.length),
    /** Vero se le scelte vengono dallo scanner; falso se il driver non le dice. */
    note: z.boolean(),
  })
  .strict();
export type ScannerEntry = z.infer<typeof scannerEntry>;

/**
 * La domanda del programma: con l'elenco degli scanner quando è nuovo o è cambiato, e quanti
 * secondi può restare aperta (meno di quelli soliti dopo un aggiornamento dell'elenco).
 */
export const waitBody = z
  .object({
    scanner: z.array(scannerEntry).max(20).optional(),
    secondi: z.number().int().min(0).max(SCANNER_WAIT_SECONDS).optional(),
  })
  .strict();

export const deviceUploadBody = z.object({ contenuto: pdfContent }).strict();

export const deviceFailBody = z
  .object({
    codice: z.string().regex(/^[a-z-]{1,40}$/, 'Codice dell’errore non valido'),
    messaggio: z.string().trim().min(1).max(500),
  })
  .strict();

/** La richiesta dagli allegati della voce: la voce, il PC, lo scanner e le scelte. */
export const desktopScanBody = z
  .object({
    voce: z.unknown(),
    dispositivo: z.uuid(),
    scanner: z.string().min(1).max(300),
    lato: z.enum(SCANNER_SIDES),
    colori: z.enum(SCANNER_COLORS),
    dpi: dpiValue,
  })
  .strict();

// ---------------------------------------------------------------------------------------------
// Attesa del programma: una domanda resta aperta finché arriva una richiesta o passa il tempo

const sleepers = new Map<string, Set<() => void>>();

/** Sveglia le domande aperte del programma di quel PC: c'è una richiesta nuova. */
function wakeDevice(deviceId: string) {
  for (const wake of sleepers.get(deviceId) ?? []) wake();
}

/** Aspetta una sveglia, il tempo dato o la fine della domanda (il programma ha chiuso). */
function nap(deviceId: string, ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    let set = sleepers.get(deviceId);
    if (!set) sleepers.set(deviceId, (set = new Set()));
    const done = () => {
      clearTimeout(timer);
      set.delete(done);
      if (set.size === 0) sleepers.delete(deviceId);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    set.add(done);
    signal.addEventListener('abort', done, { once: true });
  });
}

// ---------------------------------------------------------------------------------------------
// Il programma

type DeviceRow = typeof scannerDevice.$inferSelect;

/** Il PC dalla sua credenziale, nell'intestazione Authorization; abbinato e non tolto. */
export async function deviceFromHeader(db: Database, header: string | undefined) {
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header ?? '');
  if (!m) throw new HttpError(401, NOT_PAIRED);
  const [row] = await db
    .select()
    .from(scannerDevice)
    .where(
      and(
        eq(scannerDevice.secretHash, hash(m[1]!)),
        isNotNull(scannerDevice.pairedAt),
        isNull(scannerDevice.revokedAt),
      ),
    );
  if (!row) throw new HttpError(401, NOT_PAIRED);
  return row;
}

/** Il codice ancora valido: non usato, non tolto, non scaduto. */
async function pendingPairing(db: Database | Tx, codice: string, now: Date) {
  const [row] = await db
    .select({ device: scannerDevice, studioName: studio.name })
    .from(scannerDevice)
    .innerJoin(studio, eq(studio.id, scannerDevice.studioId))
    .where(
      and(
        eq(scannerDevice.pairingHash, hash(codice)),
        isNull(scannerDevice.pairedAt),
        isNull(scannerDevice.revokedAt),
        gt(scannerDevice.pairingExpiresAt, now),
      ),
    );
  if (!row) throw new HttpError(410, PAIRING_NOT_VALID);
  return row;
}

/**
 * Prima dell'abbinamento il programma mostra a chi lo fa lo studio e il nome del PC, senza
 * prendere il codice: chi incolla un codice sbagliato se ne accorge prima.
 */
export async function checkPairing(db: Database, codice: string, now: Date) {
  const { device, studioName } = await pendingPairing(db, codice, now);
  return {
    studio: studioName,
    nome: device.name,
    scade: device.pairingExpiresAt.toISOString(),
  };
}

/** L'abbinamento: il codice si usa una volta sola, e il programma riceve la sua credenziale. */
export async function pair(db: Database, body: z.infer<typeof pairBody>, now: Date) {
  const credenziale = newSecret();
  const result = await withActor(db, null, async (tx) => {
    const { device, studioName } = await pendingPairing(tx, body.codice, now);
    const [row] = await tx
      .update(scannerDevice)
      .set({
        pairedAt: now,
        secretHash: hash(credenziale),
        computer: body.computer,
        system: body.sistema,
        programVersion: body.versione,
      })
      .where(and(eq(scannerDevice.id, device.id), isNull(scannerDevice.pairedAt)))
      .returning({ id: scannerDevice.id });
    if (!row) throw new HttpError(410, PAIRING_NOT_VALID);
    await tx
      .insert(scannerPresence)
      .values({ deviceId: device.id, lastSeenAt: now })
      .onConflictDoNothing();
    return { dispositivo: device.id, nome: device.name, studio: studioName };
  });
  return { ...result, credenziale };
}

/** Il programma si è fatto sentire; con l'elenco degli scanner, se lo manda. */
async function touch(
  db: Database,
  deviceId: string,
  scanners: ScannerEntry[] | undefined,
  now: Date,
) {
  await db
    .insert(scannerPresence)
    .values({
      deviceId,
      lastSeenAt: now,
      scanners: scanners ?? [],
      listedAt: scanners ? now : null,
    })
    .onConflictDoUpdate({
      target: scannerPresence.deviceId,
      set: scanners ? { lastSeenAt: now, scanners, listedAt: now } : { lastSeenAt: now },
    });
}

/** La richiesta per il programma: lo scanner e le scelte, niente della cartella. */
export interface DeviceRequest {
  id: string;
  scanner: string;
  nomeScanner: string;
  lato: string;
  colori: string;
  dpi: number;
  pagineMassime: number;
  megabyteMassimi: number;
  /** Entro quando il documento deve arrivare. */
  scadenza: string;
}

/** La richiesta più vecchia ancora da prendere, presa una volta sola, senza utente. */
async function take(db: Database, deviceId: string, now: Date): Promise<DeviceRequest | null> {
  return withActor(db, null, async (tx) => {
    const [row] = await tx
      .select()
      .from(scannerScan)
      .where(
        and(
          eq(scannerScan.deviceId, deviceId),
          isNull(scannerScan.takenAt),
          isNull(scannerScan.outcome),
          gt(scannerScan.expiresAt, now),
        ),
      )
      .orderBy(asc(scannerScan.createdAt))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!row) return null;
    await tx.update(scannerScan).set({ takenAt: now }).where(eq(scannerScan.id, row.id));
    return {
      id: row.id,
      scanner: row.scannerId,
      nomeScanner: row.scannerName,
      lato: row.side,
      colori: row.colors,
      dpi: row.dpi,
      pagineMassime: SCANNER_MAX_PAGES,
      megabyteMassimi: ATTACHMENT_MAX_MB,
      scadenza: new Date(now.getTime() + SCANNER_SCAN_MINUTES * 60_000).toISOString(),
    };
  });
}

/**
 * La domanda del programma: dice che il PC c'è (con gli scanner, se li manda) e aspetta una
 * richiesta per i secondi chiesti, al più 25. Una richiesta nuova la sveglia subito; ogni due secondi si
 * guarda comunque il database, per le richieste scritte da un altro processo.
 */
export async function waitForRequest(
  db: Database,
  device: DeviceRow,
  body: z.infer<typeof waitBody>,
  signal: AbortSignal,
  now: () => Date,
): Promise<DeviceRequest | null> {
  await touch(db, device.id, body.scanner, now());
  const until = Date.now() + (body.secondi ?? SCANNER_WAIT_SECONDS) * 1000;
  for (;;) {
    const request = await take(db, device.id, now());
    if (request) return request;
    const left = until - Date.now();
    if (left <= 0 || signal.aborted) return null;
    await nap(device.id, Math.min(2000, left), signal);
  }
}

/** La richiesta presa da questo PC, ancora aperta per il documento o per l'errore. */
async function takenRequest(db: Database, deviceId: string, scanId: string, now: Date) {
  const [row] = await db
    .select()
    .from(scannerScan)
    .where(and(eq(scannerScan.id, scanId), eq(scannerScan.deviceId, deviceId)));
  if (!row || !row.takenAt) throw new HttpError(404, 'Richiesta di scansione non trovata');
  if (row.outcome) throw new HttpError(410, 'La richiesta è stata annullata da chi l’aveva fatta');
  if (row.receivedAt || row.failedAt)
    throw new HttpError(409, 'Per questa richiesta il programma ha già risposto');
  if (now.getTime() > deliveryDeadline(row.takenAt).getTime())
    throw new HttpError(410, 'Il tempo per mandare il documento è finito');
  return row;
}

const deliveryDeadline = (takenAt: Date) =>
  new Date(takenAt.getTime() + SCANNER_SCAN_MINUTES * 60_000);

/** Le condizioni dell'aggiornamento: la stessa richiesta, ancora aperta, nel tempo giusto. */
const stillOpen = (deviceId: string, scanId: string, now: Date) =>
  and(
    eq(scannerScan.id, scanId),
    eq(scannerScan.deviceId, deviceId),
    isNotNull(scannerScan.takenAt),
    isNull(scannerScan.receivedAt),
    isNull(scannerScan.failedAt),
    isNull(scannerScan.outcome),
    gt(scannerScan.takenAt, new Date(now.getTime() - SCANNER_SCAN_MINUTES * 60_000)),
  );

/** Il PDF dello scanner: controllato come quello del telefono, e scritto senza utente. */
export async function receiveDesktopScan(
  db: Database,
  device: DeviceRow,
  scanId: string,
  body: z.infer<typeof deviceUploadBody>,
  now: Date,
) {
  await takenRequest(db, device.id, scanId, now);
  const { bytes, pages, sha256 } = await checkScannedPdf(
    body.contenuto,
    SCANNER_MAX_PAGES,
    'Dallo scanner',
  );
  await withActor(db, null, async (tx) => {
    const [row] = await tx
      .update(scannerScan)
      .set({ receivedAt: now, pages, sizeBytes: bytes.length, sha256 })
      .where(stillOpen(device.id, scanId, now))
      .returning({ id: scannerScan.id });
    if (!row) throw new HttpError(410, 'La richiesta non è più aperta');
    await tx.insert(scannerScanContent).values({ scanId: row.id, content: bytes });
  });
  return { pagine: pages };
}

/** La scansione non riuscita, con il codice e il messaggio del programma. */
export async function failDesktopScan(
  db: Database,
  device: DeviceRow,
  scanId: string,
  body: z.infer<typeof deviceFailBody>,
  now: Date,
) {
  await takenRequest(db, device.id, scanId, now);
  await withActor(db, null, async (tx) => {
    const [row] = await tx
      .update(scannerScan)
      .set({ failedAt: now, errorCode: body.codice, errorMessage: body.messaggio })
      .where(stillOpen(device.id, scanId, now))
      .returning({ id: scannerScan.id });
    if (!row) throw new HttpError(410, 'La richiesta non è più aperta');
  });
  return { registrato: true };
}

/** Il programma toglie da sé l'abbinamento («Togli l'abbinamento» nella sua pagina). */
export async function unpairDevice(db: Database, device: DeviceRow, now: Date) {
  await withActor(db, null, (tx) =>
    tx
      .update(scannerDevice)
      .set({ revokedAt: now })
      .where(and(eq(scannerDevice.id, device.id), isNull(scannerDevice.revokedAt))),
  );
  return { tolto: true };
}

// ---------------------------------------------------------------------------------------------
// Strumenti: l'amministratore abbina e toglie

/** Il permesso, oppure 403: il tentativo negato resta nel registro, con che cosa si tentava. */
async function requireScanners(db: Database, actor: Actor, azione: string) {
  const d = can(actor, 'admin.scanners');
  if (d.allowed) return;
  await logAccess(db, {
    studioId: actor.studioId,
    userId: actor.userId,
    patientId: null,
    action: 'amministrazione',
    outcome: 'negato',
    workstation: actor.workstation,
    details: { area: 'scanner', azione, permesso: 'admin.scanners', motivo: d.reason },
  });
  throw new HttpError(403, 'Gli scanner dei PC li abbina l’amministratore dello studio');
}

const online = (lastSeen: Date | null | undefined, now: Date) =>
  !!lastSeen && now.getTime() - lastSeen.getTime() <= SCANNER_ONLINE_SECONDS * 1000;

/** Un codice nuovo per un PC: vale pochi minuti, per un abbinamento solo. */
export async function createPairing(db: Database, actor: Actor, nome: string, now: Date) {
  await requireScanners(db, actor, 'codice');
  const codice = newSecret();
  const expiresAt = new Date(now.getTime() + SCANNER_PAIRING_MINUTES * 60_000);
  const id = await withActor(db, actor.userId, async (tx) => {
    const [row] = await tx
      .insert(scannerDevice)
      .values({
        studioId: actor.studioId,
        name: nome,
        createdBy: actor.userId,
        createdAt: now,
        pairingHash: hash(codice),
        pairingExpiresAt: expiresAt,
      })
      .returning({ id: scannerDevice.id });
    await logAccess(tx, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: null,
      action: 'amministrazione',
      outcome: 'riuscito',
      workstation: actor.workstation,
      details: { area: 'scanner', azione: 'codice', scanner: { id: row!.id, nome } },
    });
    return row!.id;
  });
  return { id, codice, scade: expiresAt.toISOString() };
}

/** I PC dello studio con il codice in attesa o abbinati, e quello che il programma ha detto. */
export async function adminDevices(db: Database, actor: Actor, now: Date) {
  await requireScanners(db, actor, 'lettura');
  const rows = await db
    .select({ device: scannerDevice, presence: scannerPresence })
    .from(scannerDevice)
    .leftJoin(scannerPresence, eq(scannerPresence.deviceId, scannerDevice.id))
    .where(
      and(
        eq(scannerDevice.studioId, actor.studioId),
        isNull(scannerDevice.revokedAt),
        or(isNotNull(scannerDevice.pairedAt), gt(scannerDevice.pairingExpiresAt, now)),
      ),
    )
    .orderBy(asc(scannerDevice.name), asc(scannerDevice.createdAt));
  return {
    dispositivi: rows.map(({ device: d, presence: p }) => ({
      id: d.id,
      nome: d.name,
      stato: d.pairedAt ? ('abbinato' as const) : ('in_attesa' as const),
      codiceScade: d.pairedAt ? null : d.pairingExpiresAt.toISOString(),
      abbinatoIl: d.pairedAt?.toISOString() ?? null,
      computer: d.computer,
      sistema: d.system,
      versione: d.programVersion,
      ultimoContatto: p?.lastSeenAt.toISOString() ?? null,
      collegato: online(p?.lastSeenAt, now),
      scanner: (p?.scanners as ScannerEntry[] | undefined) ?? [],
    })),
  };
}

/** Toglie l'abbinamento, o annulla il codice in attesa: il programma non riceve più niente. */
export async function revokeDevice(db: Database, actor: Actor, id: string, now: Date) {
  await requireScanners(db, actor, 'togli');
  await withActor(db, actor.userId, async (tx) => {
    const [row] = await tx
      .update(scannerDevice)
      .set({ revokedAt: now, revokedBy: actor.userId })
      .where(
        and(
          eq(scannerDevice.id, id),
          eq(scannerDevice.studioId, actor.studioId),
          isNull(scannerDevice.revokedAt),
        ),
      )
      .returning({ id: scannerDevice.id, name: scannerDevice.name });
    if (!row) throw new HttpError(404, 'Scanner non trovato, o già tolto');
    await logAccess(tx, {
      studioId: actor.studioId,
      userId: actor.userId,
      patientId: null,
      action: 'amministrazione',
      outcome: 'riuscito',
      workstation: actor.workstation,
      details: { area: 'scanner', azione: 'togli', scanner: { id: row.id, nome: row.name } },
    });
  });
  return { tolto: id };
}

/** I PC abbinati dello studio, per chi sceglie lo scanner negli allegati: niente della cartella. */
export async function devicesForUse(db: Database, studioId: string, now: Date) {
  const rows = await db
    .select({ device: scannerDevice, presence: scannerPresence })
    .from(scannerDevice)
    .leftJoin(scannerPresence, eq(scannerPresence.deviceId, scannerDevice.id))
    .where(
      and(
        eq(scannerDevice.studioId, studioId),
        isNotNull(scannerDevice.pairedAt),
        isNull(scannerDevice.revokedAt),
      ),
    )
    .orderBy(asc(scannerDevice.name), asc(scannerDevice.createdAt));
  return {
    dispositivi: rows.map(({ device: d, presence: p }) => ({
      id: d.id,
      nome: d.name,
      collegato: online(p?.lastSeenAt, now),
      ultimoContatto: p?.lastSeenAt.toISOString() ?? null,
      scanner: (p?.scanners as ScannerEntry[] | undefined) ?? [],
    })),
  };
}

// ---------------------------------------------------------------------------------------------
// Negli allegati della voce

export type DesktopScanState =
  'attesa' | 'in_corso' | 'arrivata' | 'non_riuscita' | 'scaduta' | 'confermata' | 'scartata';

type ScanRow = typeof scannerScan.$inferSelect;

export function desktopScanState(row: ScanRow, now: Date): DesktopScanState {
  if (row.outcome === 'confermata' || row.outcome === 'scartata') return row.outcome;
  if (row.receivedAt) return 'arrivata';
  if (row.failedAt) return 'non_riuscita';
  if (row.takenAt) return now > deliveryDeadline(row.takenAt) ? 'scaduta' : 'in_corso';
  return row.expiresAt > now ? 'attesa' : 'scaduta';
}

export interface DesktopScanView {
  id: string;
  stato: DesktopScanState;
  dispositivo: string;
  scanner: string;
  scade: string;
  presaIl: string | null;
  arrivataIl: string | null;
  pagine: number | null;
  dimensione: number | null;
  errore: { codice: string; messaggio: string } | null;
}

export const desktopScanView = (row: ScanRow, now: Date): DesktopScanView => ({
  id: row.id,
  stato: desktopScanState(row, now),
  dispositivo: row.deviceName,
  scanner: row.scannerName,
  scade: (row.takenAt ? deliveryDeadline(row.takenAt) : row.expiresAt).toISOString(),
  presaIl: row.takenAt?.toISOString() ?? null,
  arrivataIl: row.receivedAt?.toISOString() ?? null,
  pagine: row.pages,
  dimensione: row.sizeBytes,
  errore:
    row.errorCode && row.errorMessage
      ? { codice: row.errorCode, messaggio: row.errorMessage }
      : null,
});

/**
 * La richiesta: il PC dello studio, abbinato e collegato; lo scanner fra quelli che il programma
 * ha detto, con le scelte che offre, quando le conosce. Il programma la prende entro pochi
 * secondi: si sveglia la sua domanda aperta.
 */
export async function createDesktopScan(
  db: Database,
  patientId: string,
  item: ResolvedItem,
  actor: Actor,
  body: z.infer<typeof desktopScanBody>,
  now: Date,
) {
  const [found] = await db
    .select({ device: scannerDevice, presence: scannerPresence })
    .from(scannerDevice)
    .leftJoin(scannerPresence, eq(scannerPresence.deviceId, scannerDevice.id))
    .where(
      and(
        eq(scannerDevice.id, body.dispositivo),
        eq(scannerDevice.studioId, actor.studioId),
        isNotNull(scannerDevice.pairedAt),
        isNull(scannerDevice.revokedAt),
      ),
    );
  if (!found) throw new HttpError(404, 'Il PC scelto non è abbinato allo studio');
  const { device, presence } = found;
  if (!online(presence?.lastSeenAt, now))
    throw new HttpError(
      409,
      `Il PC «${device.name}» non è collegato: il programma per lo scanner dev’essere aperto su quel PC`,
    );
  const scanner = ((presence?.scanners as ScannerEntry[] | undefined) ?? []).find(
    (s) => s.id === body.scanner,
  );
  if (!scanner)
    throw new HttpError(
      409,
      `Lo scanner scelto non c’è più fra quelli del PC «${device.name}»: aggiorna l’elenco`,
    );
  if (scanner.note) {
    if (!scanner.lati.includes(body.lato))
      throw new HttpError(400, 'Questo scanner non offre il lato scelto');
    if (!scanner.colori.includes(body.colori))
      throw new HttpError(400, 'Questo scanner non offre i colori scelti');
    if (!scanner.dpi.includes(body.dpi))
      throw new HttpError(400, 'Questo scanner non offre la risoluzione scelta');
  }
  const expiresAt = new Date(now.getTime() + SCANNER_TAKE_SECONDS * 1000);
  const [row] = await withActor(db, actor.userId, (tx) =>
    tx
      .insert(scannerScan)
      .values({
        patientId,
        ...ownerColumns(item, 'Dallo scanner'),
        requestedBy: actor.userId,
        deviceId: device.id,
        deviceName: device.name,
        scannerId: scanner.id,
        scannerName: scanner.nome,
        side: body.lato,
        colors: body.colori,
        dpi: body.dpi,
        createdAt: now,
        expiresAt,
      })
      .returning(),
  );
  wakeDevice(device.id);
  return desktopScanView(row!, now);
}

/**
 * Le scansioni di chi guarda, sulla voce, ancora aperte: da prendere, in corso o arrivate. Quelle
 * non riuscite o scadute non tornano: la scheda le ha mostrate quando è successo.
 */
export async function openDesktopScansForItem(
  db: Database,
  patientId: string,
  item: ResolvedItem,
  userId: string,
  now: Date,
): Promise<DesktopScanView[]> {
  const o = item.owner;
  const sameItem =
    'therapyId' in o
      ? eq(scannerScan.therapyId, o.therapyId)
      : 'itemKind' in o
        ? and(eq(scannerScan.itemKind, o.itemKind), eq(scannerScan.itemKey, o.itemKey))
        : undefined;
  if (!sameItem) return [];
  const rows = await db
    .select()
    .from(scannerScan)
    .where(
      and(
        eq(scannerScan.patientId, patientId),
        eq(scannerScan.requestedBy, userId),
        sameItem,
        isNull(scannerScan.outcome),
        isNull(scannerScan.failedAt),
      ),
    )
    .orderBy(asc(scannerScan.createdAt));
  return rows
    .map((r) => desktopScanView(r, now))
    .filter((v) => v.stato === 'attesa' || v.stato === 'in_corso' || v.stato === 'arrivata');
}

/** Lo stato per chi aspetta: solo a chi ha chiesto la scansione, senza niente della cartella. */
export async function desktopScanStatus(db: Database, scanId: string, userId: string, now: Date) {
  const [row] = await db
    .select()
    .from(scannerScan)
    .where(and(eq(scannerScan.id, scanId), eq(scannerScan.requestedBy, userId)));
  if (!row) throw new HttpError(404, 'Scansione non trovata');
  return desktopScanView(row, now);
}

/** La scansione di chi la chiede, sul paziente, bloccata per la conferma o lo scarto. */
async function ownScan(tx: Tx, patientId: string, scanId: string, userId: string) {
  const [row] = await tx
    .select()
    .from(scannerScan)
    .where(
      and(
        eq(scannerScan.id, scanId),
        eq(scannerScan.patientId, patientId),
        eq(scannerScan.requestedBy, userId),
      ),
    )
    .for('update');
  if (!row) throw new HttpError(404, 'Scansione non trovata');
  return row;
}

/** Il documento arrivato, da guardare prima di confermarlo: solo a chi ha chiesto la scansione. */
export async function desktopScanFile(
  db: Database,
  patientId: string,
  scanId: string,
  userId: string,
) {
  return db.transaction(async (tx) => {
    const row = await ownScan(tx, patientId, scanId, userId);
    if (row.outcome || !row.receivedAt)
      throw new HttpError(404, 'Nessun documento in attesa di conferma');
    const [c] = await tx
      .select({ content: scannerScanContent.content })
      .from(scannerScanContent)
      .where(eq(scannerScanContent.scanId, row.id));
    if (!c) throw new HttpError(404, 'Nessun documento in attesa di conferma');
    return c.content;
  });
}

/** La conferma: il documento diventa un allegato della voce; il file in attesa si toglie. */
export async function confirmDesktopScan(
  db: Database,
  patientId: string,
  scanId: string,
  userId: string,
  nome: string,
  choice: ReviewChoice,
  reservedAllowed: boolean,
  now: Date,
) {
  return withActor(db, userId, async (tx) => {
    const row = await ownScan(tx, patientId, scanId, userId);
    if (row.outcome) throw new HttpError(409, 'La scansione è già stata confermata o scartata');
    if (!row.receivedAt)
      throw new HttpError(409, 'Il documento non è ancora arrivato dallo scanner');
    const item = await resolveOwner(
      tx,
      patientId,
      row.therapyId
        ? { terapia: row.therapyId }
        : { tipo: row.itemKind as 'farmaco' | 'prestazione', chiave: row.itemKey! },
      reservedAllowed,
      row.itemLabel ?? undefined,
    );
    const [c] = await tx
      .select({ content: scannerScanContent.content })
      .from(scannerScanContent)
      .where(eq(scannerScanContent.scanId, row.id));
    if (!c) throw new HttpError(409, 'Il documento della scansione non c’è più');
    const attachmentId = await storeAttachment(
      tx,
      patientId,
      item.owner,
      { nome, tipo: 'application/pdf' },
      c.content,
      userId,
      now,
    );
    await insertReview(tx, patientId, attachmentId, choice, { userId, at: now });
    await tx
      .update(scannerScan)
      .set({ outcome: 'confermata', closedAt: now, attachmentId })
      .where(eq(scannerScan.id, row.id));
    await tx.delete(scannerScanContent).where(eq(scannerScanContent.scanId, row.id));
    return attachmentId;
  });
}

/**
 * Lo scarto: del documento arrivato, della richiesta non ancora presa (annullata) o di quella non
 * riuscita (chiusa). Il file, se c'è, si toglie. Se il programma sta scansionando, il PDF che
 * manda dopo è rifiutato.
 */
export async function discardDesktopScan(
  db: Database,
  patientId: string,
  scanId: string,
  userId: string,
  now: Date,
) {
  await withActor(db, userId, async (tx) => {
    const row = await ownScan(tx, patientId, scanId, userId);
    if (row.outcome) throw new HttpError(409, 'La scansione è già stata confermata o scartata');
    await tx
      .update(scannerScan)
      .set({ outcome: 'scartata', closedAt: now })
      .where(eq(scannerScan.id, row.id));
    await tx.delete(scannerScanContent).where(eq(scannerScanContent.scanId, row.id));
  });
}
