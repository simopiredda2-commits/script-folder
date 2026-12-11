/**
 * La chat interna nella dimostrazione (D479): qualche messaggio inventato nello studio e nell'AFT,
 * la collega dello studio collegata, e i due colleghi simulati che rispondono, dopo qualche
 * secondo, a chi scrive loro in una conversazione a due.
 *
 * I messaggi d'esempio hanno orari di poco fa: per vederli, gli utenti dello studio risultano nel
 * programma da un mese (la chat mostra a ognuno i messaggi da quando c'è). Tutto inventato
 * (regola 1).
 */
import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Actor } from '../../../api/src/auth/service';
import type { ChatService } from '../../../api/src/chat/service';
import type { Database } from '../../../api/src/db/client';
import {
  aftMember,
  appUser,
  chatConversation,
  chatMember,
  chatMessage,
  chatPresence,
  chatRead,
  patient,
} from '../../../api/src/db/schema';
import type { ChatHints } from '../protocol';

/** Le risposte dei colleghi simulati, a turno. */
const REPLIES: Record<string, string[]> = {
  collega: [
    'Ricevuto, grazie.',
    'Va bene: ne parliamo alla riunione delle 13.',
    'Ci penso io, ti faccio sapere entro sera.',
  ],
  'medico.aft': ['Grazie, ricevuto.', 'D’accordo, ci sentiamo domani in mattinata.'],
};

/** Dopo quanto risponde il collega simulato. */
const REPLY_MS = 3_500;
/** La collega dello studio resta «collegata»: la presenza dura 90 secondi. */
const PRESENCE_MS = 60_000;

export interface ChatDemo {
  hints: ChatHints;
  /** Dopo un messaggio mandato dall'interfaccia: la risposta del collega simulato, se c'è. */
  afterSend(conversationId: string): void;
}

function actorOf(u: typeof appUser.$inferSelect): Actor {
  return {
    userId: u.id,
    studioId: u.studioId,
    roles: u.roles,
    displayName: u.displayName,
    sessionId: 'dimostrazione',
    workstation: 'Ambulatorio',
    mustChangePassword: false,
  };
}

export async function prepareChat(
  db: Database,
  services: { chatService: ChatService },
  aftFiscalCode: string,
  run: <T>(fn: () => Promise<T>) => Promise<T>,
): Promise<ChatDemo> {
  const now = Date.now();
  const at = (minutes: number) => new Date(now - minutes * 60_000);
  const users = await db
    .select()
    .from(appUser)
    .where(inArray(appUser.username, ['medico', 'segreteria', 'collega', 'medico.aft']));
  const by = (username: string) => users.find((u) => u.username === username)!;
  const owner = by('medico');
  const secretary = by('segreteria');
  const colleague = by('collega');
  const aftDoctor = by('medico.aft');

  await db
    .update(appUser)
    .set({ createdAt: at(30 * 24 * 60) })
    .where(inArray(appUser.id, [owner.id, secretary.id, colleague.id]));

  const chat = services.chatService;
  // Le conversazioni di tutto lo studio e di tutta l'AFT nascono alla prima lettura.
  await chat.state(actorOf(owner));
  const [all] = await db
    .select()
    .from(chatConversation)
    .where(
      and(
        eq(chatConversation.scope, 'studio'),
        eq(chatConversation.kind, 'tutti'),
        eq(chatConversation.studioId, owner.studioId),
      ),
    );
  const [membership] = await db
    .select({ aftId: aftMember.aftId })
    .from(aftMember)
    .where(and(eq(aftMember.userId, owner.id), isNotNull(aftMember.joinedAt)));

  // Le conversazioni a due, con i partecipanti da un'ora prima dei messaggi.
  const pair = async (scope: 'studio' | 'aft', a: string, b: string, since: Date) => {
    const [c] = await db
      .insert(chatConversation)
      .values({
        scope,
        kind: 'due',
        studioId: scope === 'studio' ? owner.studioId : null,
        aftId: scope === 'aft' ? membership!.aftId : null,
        pairKey: [a, b].sort().join(':'),
        createdBy: a,
        createdAt: since,
      })
      .returning();
    await db.insert(chatMember).values([
      { conversationId: c!.id, userId: a, joinedAt: since },
      { conversationId: c!.id, userId: b, joinedAt: since },
    ]);
    return c!.id;
  };
  const withColleague = await pair('studio', owner.id, colleague.id, at(120));
  const withAftDoctor = await pair('aft', aftDoctor.id, owner.id, at(26 * 60));
  const [aftPatient] = await db
    .select({ id: patient.id })
    .from(patient)
    .where(eq(patient.fiscalCode, aftFiscalCode));

  await db.insert(chatMessage).values([
    {
      conversationId: all!.id,
      authorUserId: secretary.id,
      body: 'Buongiorno a tutti: le ricette ripetibili chieste ieri sono pronte da firmare.',
      createdAt: at(95),
    },
    {
      conversationId: all!.id,
      authorUserId: colleague.id,
      body: 'Oggi alle 13 riunione per i turni di gennaio, nella saletta.',
      createdAt: at(40),
    },
    {
      conversationId: withColleague,
      authorUserId: owner.id,
      body: 'Giovedì pomeriggio ci sei tu per i domiciliari?',
      createdAt: at(25),
    },
    {
      conversationId: withColleague,
      authorUserId: colleague.id,
      body: 'Sì, ci sono io. Mandami l’elenco quando puoi.',
      createdAt: at(12),
    },
    {
      conversationId: withAftDoctor,
      authorUserId: aftDoctor.id,
      body: 'Ti ho collegato la mia paziente che ha dato il consenso: domani passa da te per la ricetta.',
      patientId: aftPatient!.id,
      createdAt: at(25 * 60),
    },
  ]);
  // Letti: la Dott.ssa Marchi ha due messaggi nuovi, uno nello studio e uno dalla collega.
  const read = (conversationId: string, userId: string, until: Date) =>
    db
      .insert(chatRead)
      .values({ conversationId, userId, readUntil: until })
      .onConflictDoUpdate({
        target: [chatRead.conversationId, chatRead.userId],
        set: { readUntil: sql`excluded.read_until` },
      });
  await read(all!.id, owner.id, at(95));
  await read(withColleague, owner.id, at(25));
  await read(withColleague, colleague.id, at(12));
  await read(withAftDoctor, owner.id, at(25 * 60));
  await read(withAftDoctor, aftDoctor.id, at(25 * 60));

  const present = (userId: string) =>
    db
      .insert(chatPresence)
      .values({ userId, seenAt: new Date() })
      .onConflictDoUpdate({ target: chatPresence.userId, set: { seenAt: new Date() } });
  await present(colleague.id);
  setInterval(() => void run(() => present(colleague.id)).catch(() => undefined), PRESENCE_MS);

  let turn = 0;
  const reply = async (conversationId: string) => {
    const [c] = await db
      .select()
      .from(chatConversation)
      .where(eq(chatConversation.id, conversationId));
    if (c?.kind !== 'due') return;
    const members = await db
      .select({ userId: chatMember.userId })
      .from(chatMember)
      .where(and(eq(chatMember.conversationId, conversationId), isNull(chatMember.leftAt)));
    const [last] = await db
      .select({ author: chatMessage.authorUserId })
      .from(chatMessage)
      .where(eq(chatMessage.conversationId, conversationId))
      .orderBy(desc(chatMessage.createdAt))
      .limit(1);
    const responder = [colleague, aftDoctor].find(
      (u) => members.some((m) => m.userId === u.id) && last?.author !== u.id,
    );
    if (!responder) return;
    const lines = REPLIES[responder.username]!;
    await present(responder.id);
    await chat.send(actorOf(responder), conversationId, {
      testo: lines[turn++ % lines.length]!,
      allegati: [],
    });
  };

  return {
    hints: { colleague: colleague.displayName, aftColleague: aftDoctor.displayName },
    afterSend(conversationId) {
      setTimeout(() => void run(() => reply(conversationId)).catch(() => undefined), REPLY_MS);
    },
  };
}
