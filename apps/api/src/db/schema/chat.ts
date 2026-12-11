import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { aft } from './aft';
import { patient } from './patients';
import { studio } from './studio';
import { appUser, bytea } from './users';

/**
 * Chat interna (D479). Una conversazione è dello studio (fra i suoi utenti) o dell'AFT (fra i
 * medici che hanno aderito, anche di studi diversi): quella di tutti, una a due o un gruppo con
 * nome. Quella di tutti non ha partecipanti scritti: sono gli utenti dello studio che usano la
 * chat, o i medici dell'AFT. I messaggi restano 10 giorni, poi si cancellano con gli allegati;
 * per questo le tabelle della chat non hanno la storia delle modifiche, che li terrebbe.
 */
export const chatConversation = pgTable(
  'chat_conversation',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** «studio» o «aft». */
    scope: text().notNull(),
    /** «tutti», «due» o «gruppo». */
    kind: text().notNull(),
    studioId: uuid().references(() => studio.id),
    aftId: uuid().references(() => aft.id),
    /** Il nome del gruppo. */
    name: text(),
    /** Per la conversazione a due: i due utenti in ordine, una sola conversazione per coppia. */
    pairKey: text(),
    /**
     * Chi l'ha aperta (per quella di tutti, il primo che è entrato nella chat): nella cancellazione
     * dei dati di uno studio (D408) la conversazione è una riga comune, che se ne va se l'ha aperta
     * lo studio e non resta nessun messaggio, partecipante o lettura di altri studi.
     */
    createdBy: uuid()
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('chat_conversation_studio_all')
      .on(t.studioId)
      .where(sql`${t.scope} = 'studio' and ${t.kind} = 'tutti'`),
    uniqueIndex('chat_conversation_aft_all')
      .on(t.aftId)
      .where(sql`${t.scope} = 'aft' and ${t.kind} = 'tutti'`),
    uniqueIndex('chat_conversation_studio_pair')
      .on(t.studioId, t.pairKey)
      .where(sql`${t.scope} = 'studio' and ${t.kind} = 'due'`),
    uniqueIndex('chat_conversation_aft_pair')
      .on(t.aftId, t.pairKey)
      .where(sql`${t.scope} = 'aft' and ${t.kind} = 'due'`),
    check(
      'chat_conversation_form',
      sql`((${t.scope} = 'studio' and ${t.studioId} is not null and ${t.aftId} is null)
          or (${t.scope} = 'aft' and ${t.aftId} is not null and ${t.studioId} is null))
        and ${t.kind} in ('tutti', 'due', 'gruppo')
        and (${t.kind} = 'gruppo') = (${t.name} is not null)
        and (${t.name} is null or char_length(${t.name}) between 1 and 80)
        and (${t.kind} = 'due') = (${t.pairKey} is not null)`,
    ),
  ],
);

/**
 * Chi partecipa a una conversazione a due o a un gruppo, da quando e fino a quando. Chi esce da un
 * gruppo e ci rientra ha una riga nuova: vede i messaggi da quando è rientrato.
 */
export const chatMember = pgTable(
  'chat_member',
  {
    id: uuid().primaryKey().defaultRandom(),
    conversationId: uuid()
      .notNull()
      .references(() => chatConversation.id),
    userId: uuid()
      .notNull()
      .references(() => appUser.id),
    joinedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index().on(t.userId),
    uniqueIndex('chat_member_open')
      .on(t.conversationId, t.userId)
      .where(sql`${t.leftAt} is null`),
    check(
      'chat_member_dates',
      sql`${t.leftAt} is null or ${t.leftAt} >= ${t.joinedAt}`,
    ),
  ],
);

/** Fin dove ha letto ognuno, per conversazione: i messaggi dopo sono «non letti». */
export const chatRead = pgTable(
  'chat_read',
  {
    conversationId: uuid()
      .notNull()
      .references(() => chatConversation.id),
    userId: uuid()
      .notNull()
      .references(() => appUser.id),
    readUntil: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.userId] }), index().on(t.userId)],
);

/**
 * Un messaggio. Chi lo scrive lo modifica o lo ritira entro 2 minuti (il programma lo controlla
 * con il suo orologio): la modifica cambia il testo e lascia «modificato» con l'ora; il ritiro
 * cancella testo, collegamento al paziente e allegati e lascia «messaggio ritirato».
 */
export const chatMessage = pgTable(
  'chat_message',
  {
    id: uuid().primaryKey().defaultRandom(),
    conversationId: uuid()
      .notNull()
      .references(() => chatConversation.id),
    authorUserId: uuid()
      .notNull()
      .references(() => appUser.id),
    body: text().notNull(),
    /** Il paziente collegato al messaggio: si apre con i permessi di chi legge. */
    patientId: uuid().references(() => patient.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp({ withTimezone: true }),
    withdrawnAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index().on(t.conversationId, t.createdAt),
    index().on(t.createdAt),
    index().on(t.patientId),
    check(
      'chat_message_form',
      sql`char_length(${t.body}) <= 4000
        and (${t.withdrawnAt} is null or (${t.body} = '' and ${t.patientId} is null))
        and (${t.editedAt} is null or ${t.editedAt} >= ${t.createdAt})
        and (${t.withdrawnAt} is null or ${t.withdrawnAt} >= ${t.createdAt})`,
    ),
  ],
);

/** Un file allegato a un messaggio: PDF, JPEG o PNG, come gli allegati della cartella. */
export const chatAttachment = pgTable(
  'chat_attachment',
  {
    id: uuid().primaryKey().defaultRandom(),
    messageId: uuid()
      .notNull()
      .references(() => chatMessage.id),
    filename: text().notNull(),
    mediaType: text().notNull(),
    sizeBytes: integer().notNull(),
    sha256: text().notNull(),
    content: bytea().notNull(),
  },
  (t) => [
    index().on(t.messageId),
    check(
      'chat_attachment_form',
      sql`${t.mediaType} in ('application/pdf', 'image/jpeg', 'image/png')
        and ${t.sizeBytes} > 0 and ${t.sizeBytes} = octet_length(${t.content})`,
    ),
  ],
);

/**
 * Chi è collegato: il programma aperto con la sessione valida, visto di recente dal flusso dei
 * messaggi o dalla richiesta dello stato. Una riga per utente, che cambia.
 */
export const chatPresence = pgTable('chat_presence', {
  userId: uuid()
    .primaryKey()
    .references(() => appUser.id),
  seenAt: timestamp({ withTimezone: true }).notNull(),
});
