import { type AftConsentState, type AftMembership } from './aft';
import { can, type ArchiveGrant, type Role } from './permissions';

/**
 * La chat interna (D479): nello studio fra medici, sostituti e segreteria; nell'AFT fra i medici
 * che hanno aderito, anche di studi diversi. Qui le regole che non dipendono dal database: chi
 * scrive, per quanto restano i messaggi, fino a quando si modificano, quando un paziente si può
 * collegare a un messaggio dell'AFT. La chat non è la cartella: ciò che serve al paziente si
 * scrive nella sua cartella.
 */

/**
 * Per quanto restano i messaggi, con i loro allegati: 10 giorni dalla scrittura, poi si
 * cancellano; più indietro non si va (Simone, 11/12/2026).
 */
export const CHAT_RETENTION_DAYS = 10;

/** Chi scrive un messaggio lo modifica o lo ritira entro 2 minuti (Simone, 11/12/2026). */
export const CHAT_EDIT_MINUTES = 2;

/** Lunghezza massima del testo di un messaggio. */
export const CHAT_TEXT_MAX = 4000;

/** Lunghezza massima del nome di un gruppo. */
export const CHAT_GROUP_NAME_MAX = 80;

/** Allegati in un messaggio: al più 5, insieme non oltre il limite di un allegato della cartella. */
export const CHAT_ATTACHMENTS_MAX = 5;

/** Partecipanti di un gruppo, oltre a chi lo crea. */
export const CHAT_GROUP_MEMBERS_MAX = 30;

/** Collegato: il programma aperto, con la sessione valida, visto negli ultimi 90 secondi. */
export const CHAT_PRESENCE_SECONDS = 90;

/** «studio»: fra gli utenti dello studio; «aft»: fra i medici dell'AFT. */
export const CHAT_SCOPES = ['studio', 'aft'] as const;
export type ChatScope = (typeof CHAT_SCOPES)[number];

/** «tutti»: tutto lo studio o tutta l'AFT; «due»: a due; «gruppo»: con nome e partecipanti. */
export const CHAT_KINDS = ['tutti', 'due', 'gruppo'] as const;
export type ChatKind = (typeof CHAT_KINDS)[number];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Il primo istante che si vede ancora: i messaggi scritti prima sono scaduti. */
export const chatCutoff = (now: Date): Date => new Date(now.getTime() - CHAT_RETENTION_DAYS * DAY);

/** Fino a quando si modifica un messaggio scritto in quell'istante. */
export const chatEditableUntil = (createdAt: Date): Date =>
  new Date(createdAt.getTime() + CHAT_EDIT_MINUTES * MINUTE);

/**
 * Se chi guarda può modificare o ritirare il messaggio: è suo, non è ritirato e non sono passati
 * i 2 minuti dalla scrittura.
 */
export function chatEditable(
  message: { authorUserId: string; createdAt: Date; withdrawnAt: Date | null },
  userId: string,
  now: Date,
): boolean {
  return (
    message.authorUserId === userId &&
    message.withdrawnAt === null &&
    now.getTime() <= chatEditableUntil(message.createdAt).getTime()
  );
}

/**
 * La chat dello studio: i medici titolari e la segreteria; il sostituto mentre sostituisce, cioè
 * con un'autorizzazione attiva su un archivio dello studio, come per gli elenchi dello studio
 * (D181). L'amministratore senza un altro ruolo no: la chat parla di pazienti.
 */
export function canUseStudioChat(
  actor: { userId: string; studioId: string; roles: readonly Role[] },
  grants: readonly ArchiveGrant[],
  now: Date,
): boolean {
  return can(actor, 'studio.chat', { grants, now }).allowed;
}

/**
 * Se un paziente si può collegare a un messaggio della chat di questa AFT, e mostrare a chi la
 * legge: il medico curante è nell'AFT e condivide i suoi pazienti, e il paziente ha dato il
 * consenso alla condivisione (D161, D352). Si decide all'invio e di nuovo a ogni lettura: se il
 * curante smette di condividere o il paziente revoca il consenso, il paziente non si mostra più.
 */
export function aftChatPatientLink(input: {
  aftId: string;
  ownerUserId: string;
  /** Le appartenenze del medico curante. */
  memberships: readonly AftMembership[];
  consent: AftConsentState;
  now: Date;
}): { allowed: boolean; reason: string } {
  const t = input.now.getTime();
  const owner = input.memberships.find(
    (m) =>
      m.userId === input.ownerUserId &&
      m.aftId === input.aftId &&
      m.since.getTime() <= t &&
      (m.until === null || m.until.getTime() > t),
  );
  if (!owner) return { allowed: false, reason: 'Il medico curante non è in questa AFT' };
  if (!owner.sharing)
    return { allowed: false, reason: 'Il medico curante non condivide i suoi pazienti nell’AFT' };
  if (input.consent !== 'given')
    return {
      allowed: false,
      reason: 'Il paziente non ha dato il consenso alla condivisione nell’AFT',
    };
  return { allowed: true, reason: 'Paziente condiviso nell’AFT, con il consenso' };
}

/** Il nome della conversazione di tutti, nell'elenco. */
export const CHAT_ALL_LABELS: Record<ChatScope, string> = {
  studio: 'Tutto lo studio',
  aft: 'Tutta l’AFT',
};

/** Le avvertenze che stanno sopra il campo del messaggio. */
export const CHAT_NOTICES = {
  retention: `I messaggi e gli allegati restano ${CHAT_RETENTION_DAYS} giorni, poi si cancellano. Ciò che serve al paziente va scritto nella sua cartella.`,
  aft: 'Nella chat dell’AFT non scrivere e non allegare dati che identificano un paziente senza il suo consenso alla condivisione: menziona il paziente con «Menziona un paziente», e il programma controlla il consenso.',
} as const;
