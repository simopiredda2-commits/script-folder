import { createHash } from 'node:crypto';
import {
  AFT_CONSENT_KEY,
  aftChatPatientLink,
  type AftMembership,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_MAX_MB,
  can,
  canUseStudioChat,
  CHAT_ALL_LABELS,
  CHAT_ATTACHMENTS_MAX,
  CHAT_EDIT_MINUTES,
  CHAT_GROUP_MEMBERS_MAX,
  CHAT_GROUP_NAME_MAX,
  CHAT_NOTICES,
  CHAT_PRESENCE_SECONDS,
  CHAT_SCOPES,
  CHAT_TEXT_MAX,
  chatCutoff,
  chatEditable,
  chatEditableUntil,
  type ChatScope,
  currentConsents,
  type Role,
  ROLE_LABELS,
} from '@mmg/domain';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { logAccess } from '../audit/access-log';
import type { Actor } from '../auth/service';
import { decodeFile, fileBody } from '../clinical/followup';
import type { Database } from '../db/client';
import {
  aft,
  aftMember,
  appUser,
  archive,
  archiveGrant,
  chatAttachment,
  chatConversation,
  chatMember,
  chatMessage,
  chatPresence,
  chatRead,
  consent,
  patient,
  studio,
} from '../db/schema';
import { HttpError } from '../http/errors';
import { guardPatient, loadArchiveContext, studioGrantsOf } from '../patients/access';

/**
 * La chat interna (D479): nello studio fra medici, sostituti e segreteria; nell'AFT fra i medici
 * che hanno aderito. I messaggi restano 10 giorni e poi si cancellano; chi li scrive li modifica o
 * li ritira entro 2 minuti. Un messaggio può portare allegati e il collegamento a un paziente: chi
 * lo apre passa dai permessi di sempre, e nell'AFT solo con il consenso alla condivisione.
 */

/** Un avviso a chi ha la pagina aperta: niente testo, solo la conversazione da rileggere. */
export interface ChatEvent {
  tipo: 'messaggio' | 'conversazione' | 'letto';
  conversazione: string;
}

/**
 * Gli avvisi della chat, nella memoria del servizio: in produzione il servizio è un solo processo
 * (D407), e chi non riceve l'avviso rilegge comunque lo stato a ogni ritorno sulla pagina.
 */
export function createChatEvents() {
  const listeners = new Map<string, Set<(e: ChatEvent) => void>>();
  return {
    subscribe(userId: string, fn: (e: ChatEvent) => void): () => void {
      let set = listeners.get(userId);
      if (!set) listeners.set(userId, (set = new Set()));
      set.add(fn);
      return () => {
        set.delete(fn);
        if (set.size === 0) listeners.delete(userId);
      };
    },
    publish(userIds: Iterable<string>, event: ChatEvent) {
      for (const id of new Set(userIds)) for (const fn of listeners.get(id) ?? []) fn(event);
    },
  };
}
export type ChatEvents = ReturnType<typeof createChatEvents>;

export const sendBody = z
  .object({
    testo: z.string().max(CHAT_TEXT_MAX).default(''),
    pazienteId: z.uuid().optional(),
    allegati: z.array(fileBody).max(CHAT_ATTACHMENTS_MAX).default([]),
  })
  .strict();
export const editBody = z.object({ testo: z.string().max(CHAT_TEXT_MAX) }).strict();
export const readBody = z.object({ fino: z.iso.datetime({ offset: true }) }).strict();
export const directBody = z.object({ ambito: z.enum(CHAT_SCOPES), utenteId: z.uuid() }).strict();
export const groupBody = z
  .object({
    ambito: z.enum(CHAT_SCOPES),
    nome: z.string().trim().min(1).max(CHAT_GROUP_NAME_MAX),
    partecipanti: z
      .array(z.uuid())
      .min(1)
      .max(CHAT_GROUP_MEMBERS_MAX - 1),
  })
  .strict();
export const memberBody = z.object({ utenteId: z.uuid() }).strict();

/** I messaggi di una pagina della conversazione: i più recenti, poi i precedenti a richiesta. */
const PAGE = 200;
/** La presenza si scrive al più ogni 30 secondi per utente: basta per «collegato» (90 secondi). */
const PRESENCE_WRITE_MS = 30_000;

type Conversation = typeof chatConversation.$inferSelect;
interface Person {
  id: string;
  nome: string;
  ruoli: Role[];
  /** Lo studio, per chi è in un altro studio dell'AFT. */
  studio: string | null;
}
interface Visible {
  c: Conversation;
  /** Da quando l'utente vede i messaggi della conversazione. */
  since: Date;
}
interface Scopes {
  studio: boolean;
  aft: { id: string; name: string; since: Date } | null;
  userCreatedAt: Date;
}

const NOT_FOUND = 'Conversazione non trovata';

export function createChatService({
  db,
  now,
  events,
}: {
  db: Database;
  now: () => Date;
  events: ChatEvents;
}) {
  const presenceWrites = new Map<string, number>();

  /** Dove l'utente può scrivere: lo studio (con i permessi) e la sua AFT, se è un titolare membro. */
  async function scopes(actor: Actor, t: Date): Promise<Scopes> {
    const grants = await studioGrantsOf(db, actor);
    const [me] = await db
      .select({ createdAt: appUser.createdAt })
      .from(appUser)
      .where(eq(appUser.id, actor.userId));
    let aftScope: Scopes['aft'] = null;
    if (actor.roles.includes('owner_doctor')) {
      const [row] = await db
        .select({ m: aftMember, name: aft.name })
        .from(aftMember)
        .innerJoin(aft, eq(aft.id, aftMember.aftId))
        .where(
          and(
            eq(aftMember.userId, actor.userId),
            isNotNull(aftMember.joinedAt),
            isNull(aftMember.leftAt),
            isNull(aftMember.declinedAt),
          ),
        );
      if (row) aftScope = { id: row.m.aftId, name: row.name, since: row.m.joinedAt! };
    }
    return {
      studio: canUseStudioChat(actor, grants, t),
      aft: aftScope,
      userCreatedAt: me?.createdAt ?? t,
    };
  }

  /** Chi può usare la chat dello studio adesso: medici titolari, segreteria, sostituti in servizio. */
  async function studioPeople(studioId: string, t: Date): Promise<Person[]> {
    const users = await db
      .select({
        id: appUser.id,
        nome: appUser.displayName,
        ruoli: appUser.roles,
        status: appUser.status,
        awaiting: appUser.awaitingConfirmation,
      })
      .from(appUser)
      .where(eq(appUser.studioId, studioId))
      .orderBy(asc(appUser.displayName));
    const grantRows = await db
      .select({ g: archiveGrant })
      .from(archiveGrant)
      .innerJoin(archive, eq(archive.id, archiveGrant.archiveId))
      .where(eq(archive.studioId, studioId));
    const grants = grantRows.map(({ g }) => ({
      archiveId: g.archiveId,
      granteeUserId: g.granteeUserId,
      kind: g.kind,
      validFrom: g.validFrom,
      validTo: g.validTo,
      revokedAt: g.revokedAt,
    }));
    return users
      .filter((u) => u.status === 'active' && !u.awaiting)
      .filter((u) =>
        canUseStudioChat(
          { userId: u.id, studioId, roles: u.ruoli },
          grants.filter((g) => g.granteeUserId === u.id),
          t,
        ),
      )
      .map((u) => ({ id: u.id, nome: u.nome, ruoli: u.ruoli, studio: null }));
  }

  /** I medici titolari membri dell'AFT, anche di altri studi. */
  async function aftPeople(aftId: string, myStudioId: string): Promise<Person[]> {
    const rows = await db
      .select({
        id: appUser.id,
        nome: appUser.displayName,
        ruoli: appUser.roles,
        studioId: appUser.studioId,
        studio: studio.name,
      })
      .from(aftMember)
      .innerJoin(appUser, eq(appUser.id, aftMember.userId))
      .innerJoin(studio, eq(studio.id, appUser.studioId))
      .where(
        and(
          eq(aftMember.aftId, aftId),
          isNotNull(aftMember.joinedAt),
          isNull(aftMember.leftAt),
          isNull(aftMember.declinedAt),
          eq(appUser.status, 'active'),
        ),
      )
      .orderBy(asc(appUser.displayName));
    return rows
      .filter((r) => r.ruoli.includes('owner_doctor'))
      .map((r) => ({
        id: r.id,
        nome: r.nome,
        ruoli: r.ruoli,
        studio: r.studioId === myStudioId ? null : r.studio,
      }));
  }

  async function ensureAll(
    scope: ChatScope,
    ownerId: string,
    userId: string,
  ): Promise<Conversation> {
    const where = and(
      eq(chatConversation.scope, scope),
      eq(chatConversation.kind, 'tutti'),
      scope === 'studio'
        ? eq(chatConversation.studioId, ownerId)
        : eq(chatConversation.aftId, ownerId),
    );
    const [found] = await db.select().from(chatConversation).where(where);
    if (found) return found;
    await db
      .insert(chatConversation)
      .values({
        scope,
        kind: 'tutti',
        studioId: scope === 'studio' ? ownerId : null,
        aftId: scope === 'aft' ? ownerId : null,
        createdBy: userId,
      })
      .onConflictDoNothing();
    const [c] = await db.select().from(chatConversation).where(where);
    return c!;
  }

  /** Le conversazioni che l'utente vede adesso, con l'istante da cui ne vede i messaggi. */
  async function visible(actor: Actor, t: Date) {
    const sc = await scopes(actor, t);
    const list: Visible[] = [];
    if (sc.studio)
      list.push({
        c: await ensureAll('studio', actor.studioId, actor.userId),
        since: sc.userCreatedAt,
      });
    if (sc.aft)
      list.push({ c: await ensureAll('aft', sc.aft.id, actor.userId), since: sc.aft.since });
    const mine = await db
      .select({ c: chatConversation, m: chatMember })
      .from(chatMember)
      .innerJoin(chatConversation, eq(chatConversation.id, chatMember.conversationId))
      .where(and(eq(chatMember.userId, actor.userId), isNull(chatMember.leftAt)));
    for (const { c, m } of mine) {
      const ok =
        c.scope === 'studio'
          ? sc.studio && c.studioId === actor.studioId
          : sc.aft !== null && c.aftId === sc.aft.id;
      if (ok) list.push({ c, since: m.joinedAt });
    }
    return { sc, list };
  }

  async function findVisible(actor: Actor, conversationId: string, t: Date) {
    const { sc, list } = await visible(actor, t);
    const v = list.find((x) => x.c.id === conversationId);
    if (!v) throw new HttpError(404, NOT_FOUND);
    return { sc, v };
  }

  /** Chi partecipa: per «tutti» chi può usare quella chat adesso, per gli altri i partecipanti. */
  async function membersOf(actor: Actor, c: Conversation, t: Date): Promise<Person[]> {
    if (c.kind === 'tutti')
      return c.scope === 'studio'
        ? studioPeople(c.studioId!, t)
        : aftPeople(c.aftId!, actor.studioId);
    const rows = await db
      .select({
        id: appUser.id,
        nome: appUser.displayName,
        ruoli: appUser.roles,
        studioId: appUser.studioId,
        studio: studio.name,
      })
      .from(chatMember)
      .innerJoin(appUser, eq(appUser.id, chatMember.userId))
      .innerJoin(studio, eq(studio.id, appUser.studioId))
      .where(and(eq(chatMember.conversationId, c.id), isNull(chatMember.leftAt)))
      .orderBy(asc(appUser.displayName));
    return rows.map((r) => ({
      id: r.id,
      nome: r.nome,
      ruoli: r.ruoli,
      studio: r.studioId === actor.studioId ? null : r.studio,
    }));
  }

  /** Chi può essere in una conversazione di quell'ambito adesso. */
  async function scopePeople(actor: Actor, scope: ChatScope, sc: Scopes, t: Date) {
    if (scope === 'studio') {
      if (!sc.studio) throw new HttpError(403, 'Non puoi usare la chat dello studio');
      return studioPeople(actor.studioId, t);
    }
    if (!sc.aft) throw new HttpError(403, 'Non sei in un’AFT');
    return aftPeople(sc.aft.id, actor.studioId);
  }

  function titleOf(c: Conversation, members: Person[], userId: string): string {
    if (c.kind === 'tutti') return CHAT_ALL_LABELS[c.scope as ChatScope];
    if (c.kind === 'gruppo') return c.name!;
    return members.find((m) => m.id !== userId)?.nome ?? 'Conversazione a due';
  }

  async function presenceOf(userIds: string[], t: Date): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const rows = await db
      .select()
      .from(chatPresence)
      .where(
        and(
          inArray(chatPresence.userId, [...new Set(userIds)]),
          gte(chatPresence.seenAt, new Date(t.getTime() - CHAT_PRESENCE_SECONDS * 1000)),
        ),
      );
    return new Set(rows.map((r) => r.userId));
  }

  /** «Collegato»: la pagina del programma aperta. Si scrive al più ogni 30 secondi. */
  async function touch(userId: string) {
    const t = now();
    const last = presenceWrites.get(userId);
    if (last !== undefined && t.getTime() - last < PRESENCE_WRITE_MS && t.getTime() >= last) return;
    presenceWrites.set(userId, t.getTime());
    await db
      .insert(chatPresence)
      .values({ userId, seenAt: t })
      .onConflictDoUpdate({ target: chatPresence.userId, set: { seenAt: t } });
  }

  /** Lo stato per il contatore e per l'elenco: conversazioni, non letti, ultimo messaggio. */
  async function state(actor: Actor) {
    const t = now();
    await touch(actor.userId);
    const { sc, list } = await visible(actor, t);
    const ids = list.map((v) => v.c.id);
    const cutoff = chatCutoff(t);
    const msgs = ids.length
      ? await db
          .select({
            conversationId: chatMessage.conversationId,
            authorUserId: chatMessage.authorUserId,
            createdAt: chatMessage.createdAt,
            withdrawnAt: chatMessage.withdrawnAt,
            preview: sql<string>`left(${chatMessage.body}, 140)`,
            hasPatient: sql<boolean>`${chatMessage.patientId} is not null`,
            attachments: sql<number>`(select count(*)::int from chat_attachment a where a.message_id = ${chatMessage.id})`,
          })
          .from(chatMessage)
          .where(and(inArray(chatMessage.conversationId, ids), gte(chatMessage.createdAt, cutoff)))
          .orderBy(asc(chatMessage.createdAt))
      : [];
    const reads = ids.length
      ? await db
          .select()
          .from(chatRead)
          .where(and(eq(chatRead.userId, actor.userId), inArray(chatRead.conversationId, ids)))
      : [];
    const small = list.filter((v) => v.c.kind !== 'tutti').map((v) => v.c.id);
    const memberRows = small.length
      ? await db
          .select({
            conversationId: chatMember.conversationId,
            id: appUser.id,
            nome: appUser.displayName,
          })
          .from(chatMember)
          .innerJoin(appUser, eq(appUser.id, chatMember.userId))
          .where(and(inArray(chatMember.conversationId, small), isNull(chatMember.leftAt)))
      : [];
    const authorIds = [...new Set(msgs.map((m) => m.authorUserId))];
    const authors = authorIds.length
      ? await db
          .select({ id: appUser.id, nome: appUser.displayName })
          .from(appUser)
          .where(inArray(appUser.id, authorIds))
      : [];
    const authorName = new Map(authors.map((a) => [a.id, a.nome]));
    const otherOfPair = new Map<string, string>();
    for (const v of list)
      if (v.c.kind === 'due') {
        const other = memberRows.find((r) => r.conversationId === v.c.id && r.id !== actor.userId);
        if (other) otherOfPair.set(v.c.id, other.id);
      }
    const online = await presenceOf([...otherOfPair.values()], t);
    let total = 0;
    const conversazioni = list.map((v) => {
      const start = Math.max(v.since.getTime(), cutoff.getTime());
      const own = msgs.filter((m) => m.conversationId === v.c.id && m.createdAt.getTime() >= start);
      const readUntil = reads.find((r) => r.conversationId === v.c.id)?.readUntil ?? null;
      const unread = own.filter(
        (m) =>
          m.authorUserId !== actor.userId &&
          m.withdrawnAt === null &&
          (readUntil === null || m.createdAt.getTime() > readUntil.getTime()),
      ).length;
      total += unread;
      const last = own.at(-1);
      const members = memberRows
        .filter((r) => r.conversationId === v.c.id)
        .map((r) => ({ id: r.id, nome: r.nome, ruoli: [], studio: null }));
      const other = otherOfPair.get(v.c.id);
      return {
        id: v.c.id,
        ambito: v.c.scope as ChatScope,
        tipo: v.c.kind,
        titolo: titleOf(v.c, members, actor.userId),
        nonLetti: unread,
        collegato: other ? online.has(other) : null,
        aggiornata: (last?.createdAt ?? v.c.createdAt).toISOString(),
        ultimo: last
          ? {
              autore:
                last.authorUserId === actor.userId
                  ? 'Tu'
                  : (authorName.get(last.authorUserId) ?? ''),
              testo: last.withdrawnAt ? '' : last.preview,
              ritirato: last.withdrawnAt !== null,
              allegati: last.attachments,
              paziente: last.hasPatient,
            }
          : null,
      };
    });
    conversazioni.sort((a, b) => b.aggiornata.localeCompare(a.aggiornata));
    return {
      nonLetti: total,
      conversazioni,
      ambiti: { studio: sc.studio, aft: sc.aft ? { id: sc.aft.id, nome: sc.aft.name } : null },
    };
  }

  /** Lo stato e chi si può aggiungere o chiamare a una conversazione a due. */
  async function overview(actor: Actor) {
    const s = await state(actor);
    const t = now();
    const sc = await scopes(actor, t);
    const studioContacts = sc.studio ? await studioPeople(actor.studioId, t) : [];
    const aftContacts = sc.aft ? await aftPeople(sc.aft.id, actor.studioId) : [];
    const online = await presenceOf(
      [...studioContacts, ...aftContacts].map((p) => p.id),
      t,
    );
    const contact = (p: Person) => ({
      id: p.id,
      nome: p.nome,
      ruolo: roleLabel(p.ruoli),
      studio: p.studio,
      collegato: online.has(p.id),
    });
    return {
      ...s,
      contatti: {
        studio: studioContacts.filter((p) => p.id !== actor.userId).map(contact),
        aft: aftContacts.filter((p) => p.id !== actor.userId).map(contact),
      },
      avvisi: CHAT_NOTICES,
      limiti: {
        testo: CHAT_TEXT_MAX,
        allegati: CHAT_ATTACHMENTS_MAX,
        megabyte: ATTACHMENT_MAX_MB,
        minutiModifica: CHAT_EDIT_MINUTES,
        nomeGruppo: CHAT_GROUP_NAME_MAX,
        partecipanti: CHAT_GROUP_MEMBERS_MAX,
      },
    };
  }

  /** Il paziente collegato come lo vede chi legge: dai permessi di sempre e, nell'AFT, dal consenso. */
  async function patientViews(actor: Actor, c: Conversation, patientIds: string[], t: Date) {
    const out = new Map<
      string,
      | { apri: 'cartella'; id: string; nome: string; codiceFiscale: string }
      | { apri: 'aft'; nome: string; codiceFiscale: string }
      | { apri: null; nota: string }
    >();
    if (patientIds.length === 0) return out;
    const rows = await db
      .select({
        id: patient.id,
        firstName: patient.firstName,
        lastName: patient.lastName,
        fiscalCode: patient.fiscalCode,
        studioId: patient.studioId,
        archiveId: patient.archiveId,
        ownerUserId: archive.ownerUserId,
      })
      .from(patient)
      .innerJoin(archive, eq(archive.id, patient.archiveId))
      .where(inArray(patient.id, patientIds));
    const contexts = new Map<string, Awaited<ReturnType<typeof loadArchiveContext>>>();
    const pending: typeof rows = [];
    for (const p of rows) {
      const nome = `${p.lastName} ${p.firstName}`;
      if (p.studioId === actor.studioId) {
        let ctx = contexts.get(p.archiveId);
        if (!ctx) contexts.set(p.archiveId, (ctx = await loadArchiveContext(db, p.archiveId)));
        if (can(actor, 'registry.read', { ...ctx, now: t }).allowed) {
          out.set(p.id, { apri: 'cartella', id: p.id, nome, codiceFiscale: p.fiscalCode });
          continue;
        }
      }
      pending.push(p);
    }
    if (pending.length && c.scope === 'aft') {
      const owners = [...new Set(pending.map((p) => p.ownerUserId))];
      const memberRows = await db
        .select()
        .from(aftMember)
        .where(and(inArray(aftMember.userId, owners), isNotNull(aftMember.joinedAt)));
      const memberships: AftMembership[] = memberRows
        .filter((r) => r.declinedAt === null)
        .map((r) => ({
          aftId: r.aftId,
          userId: r.userId,
          since: r.joinedAt!,
          until: r.leftAt,
          sharing: r.sharing,
        }));
      const consentRows = await db
        .select()
        .from(consent)
        .where(
          and(
            inArray(
              consent.patientId,
              pending.map((p) => p.id),
            ),
            eq(consent.kind, AFT_CONSENT_KEY),
          ),
        );
      for (const p of pending) {
        const state =
          currentConsents(consentRows.filter((r) => r.patientId === p.id)).get(AFT_CONSENT_KEY)
            ?.status ?? null;
        const link = aftChatPatientLink({
          aftId: c.aftId!,
          ownerUserId: p.ownerUserId,
          memberships,
          consent: state,
          now: t,
        });
        out.set(
          p.id,
          link.allowed
            ? { apri: 'aft', nome: `${p.lastName} ${p.firstName}`, codiceFiscale: p.fiscalCode }
            : { apri: null, nota: 'Paziente non più condiviso nell’AFT' },
        );
      }
    } else {
      for (const p of pending)
        out.set(p.id, {
          apri: null,
          nota: 'Paziente menzionato: non hai accesso alla sua cartella',
        });
    }
    return out;
  }

  async function canWrite(actor: Actor, v: Visible, members: Person[], sc: Scopes, t: Date) {
    if (v.c.kind !== 'due') return { si: true, motivo: null as string | null };
    const other = members.find((m) => m.id !== actor.userId);
    const allowed = await scopePeople(actor, v.c.scope as ChatScope, sc, t);
    return other && allowed.some((p) => p.id === other.id)
      ? { si: true, motivo: null }
      : {
          si: false,
          motivo:
            v.c.scope === 'studio'
              ? 'Il collega non usa più la chat dello studio'
              : 'Il collega non è più nell’AFT',
        };
  }

  /** La conversazione e i suoi messaggi degli ultimi 10 giorni, i più recenti per primi a pagine. */
  async function messages(actor: Actor, conversationId: string, before?: Date) {
    const t = now();
    const { sc, v } = await findVisible(actor, conversationId, t);
    const members = await membersOf(actor, v.c, t);
    const cutoff = chatCutoff(t);
    const start = new Date(Math.max(v.since.getTime(), cutoff.getTime()));
    const rows = await db
      .select({ m: chatMessage, autore: appUser.displayName })
      .from(chatMessage)
      .innerJoin(appUser, eq(appUser.id, chatMessage.authorUserId))
      .where(
        and(
          eq(chatMessage.conversationId, v.c.id),
          gte(chatMessage.createdAt, start),
          ...(before ? [lt(chatMessage.createdAt, before)] : []),
        ),
      )
      .orderBy(desc(chatMessage.createdAt), desc(chatMessage.id))
      .limit(PAGE + 1);
    const more = rows.length > PAGE;
    const page = rows.slice(0, PAGE).reverse();
    const ids = page.map((r) => r.m.id);
    const files = ids.length
      ? await db
          .select({
            id: chatAttachment.id,
            messageId: chatAttachment.messageId,
            nome: chatAttachment.filename,
            tipo: chatAttachment.mediaType,
            dimensione: chatAttachment.sizeBytes,
          })
          .from(chatAttachment)
          .where(inArray(chatAttachment.messageId, ids))
          .orderBy(asc(chatAttachment.filename))
      : [];
    const views = await patientViews(
      actor,
      v.c,
      [...new Set(page.flatMap((r) => (r.m.patientId ? [r.m.patientId] : [])))],
      t,
    );
    const online = await presenceOf(
      members.map((m) => m.id),
      t,
    );
    const [read] = await db
      .select()
      .from(chatRead)
      .where(and(eq(chatRead.conversationId, v.c.id), eq(chatRead.userId, actor.userId)));
    const write = await canWrite(actor, v, members, sc, t);
    const notices: string[] = [CHAT_NOTICES.retention];
    if (v.c.scope === 'aft') notices.push(CHAT_NOTICES.aft);
    return {
      conversazione: {
        id: v.c.id,
        ambito: v.c.scope as ChatScope,
        tipo: v.c.kind,
        titolo: titleOf(v.c, members, actor.userId),
        partecipanti: members.map((m) => ({
          id: m.id,
          nome: m.nome,
          ruolo: roleLabel(m.ruoli),
          studio: m.studio,
          collegato: online.has(m.id),
          io: m.id === actor.userId,
        })),
        puoScrivere: write.si,
        motivo: write.motivo,
        puoAggiungere: v.c.kind === 'gruppo' && members.length < CHAT_GROUP_MEMBERS_MAX,
        puoUscire: v.c.kind === 'gruppo',
        avvisi: notices,
      },
      messaggi: page.map(({ m, autore }) => {
        const editable = chatEditable(m, actor.userId, t);
        return {
          id: m.id,
          autore: { id: m.authorUserId, nome: autore },
          mio: m.authorUserId === actor.userId,
          testo: m.body,
          ora: m.createdAt.toISOString(),
          modificatoIl: m.editedAt?.toISOString() ?? null,
          ritirato: m.withdrawnAt !== null,
          modificabileFino: editable ? chatEditableUntil(m.createdAt).toISOString() : null,
          paziente: m.patientId ? (views.get(m.patientId) ?? null) : null,
          allegati: files
            .filter((f) => f.messageId === m.id)
            .map((f) => ({ id: f.id, nome: f.nome, tipo: f.tipo, dimensione: f.dimensione })),
        };
      }),
      altri: more,
      lettoFino: read?.readUntil.toISOString() ?? null,
    };
  }

  async function recipients(actor: Actor, c: Conversation, t: Date) {
    return (await membersOf(actor, c, t)).map((m) => m.id);
  }

  /** Un messaggio nuovo: testo, allegati (fino a 5, 20 MB in tutto), paziente collegato. */
  async function send(actor: Actor, conversationId: string, body: z.infer<typeof sendBody>) {
    const t = now();
    const { sc, v } = await findVisible(actor, conversationId, t);
    const members = await membersOf(actor, v.c, t);
    const write = await canWrite(actor, v, members, sc, t);
    if (!write.si) throw new HttpError(409, write.motivo!);
    const text = body.testo.trim();
    if (!text && body.allegati.length === 0)
      throw new HttpError(400, 'Scrivi un messaggio o allega un file');
    const files = body.allegati.map((f) => ({ f, bytes: decodeFile(f) }));
    const total = files.reduce((n, x) => n + x.bytes.length, 0);
    if (total > ATTACHMENT_MAX_BYTES)
      throw new HttpError(
        400,
        `Gli allegati di un messaggio non superano ${ATTACHMENT_MAX_MB} MB in tutto`,
      );
    if (body.pazienteId) {
      const details = { ambito: v.c.scope, conversazione: v.c.id };
      const { patient: p, context } = await guardPatient(
        db,
        actor,
        body.pazienteId,
        'registry.read',
        'chat_collegamento',
        undefined,
        details,
      );
      if (v.c.scope === 'aft') {
        const memberRows = await db
          .select()
          .from(aftMember)
          .where(
            and(eq(aftMember.userId, context.archive.ownerUserId), isNotNull(aftMember.joinedAt)),
          );
        const consentRows = await db
          .select()
          .from(consent)
          .where(and(eq(consent.patientId, p.id), eq(consent.kind, AFT_CONSENT_KEY)));
        const link = aftChatPatientLink({
          aftId: v.c.aftId!,
          ownerUserId: context.archive.ownerUserId,
          memberships: memberRows
            .filter((r) => r.declinedAt === null)
            .map((r) => ({
              aftId: r.aftId,
              userId: r.userId,
              since: r.joinedAt!,
              until: r.leftAt,
              sharing: r.sharing,
            })),
          consent: currentConsents(consentRows).get(AFT_CONSENT_KEY)?.status ?? null,
          now: t,
        });
        if (!link.allowed) {
          await logAccess(db, {
            studioId: actor.studioId,
            userId: actor.userId,
            patientId: p.id,
            action: 'chat_collegamento',
            outcome: 'negato',
            workstation: actor.workstation,
            details: { ...details, motivo: link.reason },
          });
          throw new HttpError(403, link.reason);
        }
      }
    }
    const id = await db.transaction(async (tx) => {
      const [m] = await tx
        .insert(chatMessage)
        .values({
          conversationId: v.c.id,
          authorUserId: actor.userId,
          body: text,
          patientId: body.pazienteId ?? null,
          createdAt: t,
        })
        .returning({ id: chatMessage.id });
      for (const { f, bytes } of files)
        await tx.insert(chatAttachment).values({
          messageId: m!.id,
          filename: f.nome,
          mediaType: f.tipo,
          sizeBytes: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          content: bytes,
        });
      // Chi scrive ha letto fin qui.
      await markReadTx(tx, v.c.id, actor.userId, t);
      return m!.id;
    });
    events.publish(
      members.map((m) => m.id),
      { tipo: 'messaggio', conversazione: v.c.id },
    );
    return id;
  }

  async function ownMessage(actor: Actor, messageId: string, t: Date) {
    const [m] = await db.select().from(chatMessage).where(eq(chatMessage.id, messageId));
    if (!m) throw new HttpError(404, 'Messaggio non trovato');
    const { v } = await findVisible(actor, m.conversationId, t);
    if (m.createdAt.getTime() < Math.max(v.since.getTime(), chatCutoff(t).getTime()))
      throw new HttpError(404, 'Messaggio non trovato');
    if (!chatEditable(m, actor.userId, t))
      throw new HttpError(
        409,
        `Un messaggio si modifica o si ritira solo entro ${CHAT_EDIT_MINUTES} minuti, da chi l’ha scritto`,
      );
    return { m, v };
  }

  /** La modifica, entro 2 minuti e solo di chi l'ha scritto: il messaggio porta l'ora della modifica. */
  async function edit(actor: Actor, messageId: string, body: z.infer<typeof editBody>) {
    const t = now();
    const { m, v } = await ownMessage(actor, messageId, t);
    const text = body.testo.trim();
    if (!text) {
      const [n] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(chatAttachment)
        .where(eq(chatAttachment.messageId, m.id));
      if (!n?.n) throw new HttpError(400, 'Un messaggio senza testo e senza allegati si ritira');
    }
    if (text !== m.body)
      await db.update(chatMessage).set({ body: text, editedAt: t }).where(eq(chatMessage.id, m.id));
    events.publish(await recipients(actor, v.c, t), { tipo: 'messaggio', conversazione: v.c.id });
  }

  /** Il ritiro, entro 2 minuti: testo, allegati e paziente collegato se ne vanno, resta il segno. */
  async function withdraw(actor: Actor, messageId: string) {
    const t = now();
    const { m, v } = await ownMessage(actor, messageId, t);
    await db.transaction(async (tx) => {
      await tx.delete(chatAttachment).where(eq(chatAttachment.messageId, m.id));
      await tx
        .update(chatMessage)
        .set({ body: '', patientId: null, withdrawnAt: t })
        .where(eq(chatMessage.id, m.id));
    });
    events.publish(await recipients(actor, v.c, t), { tipo: 'messaggio', conversazione: v.c.id });
  }

  async function markReadTx(
    tx: Pick<Database, 'insert'>,
    conversationId: string,
    userId: string,
    until: Date,
  ) {
    await tx
      .insert(chatRead)
      .values({ conversationId, userId, readUntil: until })
      .onConflictDoUpdate({
        target: [chatRead.conversationId, chatRead.userId],
        set: { readUntil: sql`greatest(${chatRead.readUntil}, excluded.read_until)` },
      });
  }

  /** Letto fino a un istante (mai oltre adesso): il contatore scende anche nelle altre pagine aperte. */
  async function markRead(actor: Actor, conversationId: string, body: z.infer<typeof readBody>) {
    const t = now();
    const { v } = await findVisible(actor, conversationId, t);
    const until = new Date(Math.min(new Date(body.fino).getTime(), t.getTime()));
    await markReadTx(db, v.c.id, actor.userId, until);
    events.publish([actor.userId], { tipo: 'letto', conversazione: v.c.id });
  }

  /** La conversazione a due con un collega: una sola per coppia e per ambito. */
  async function openDirect(actor: Actor, body: z.infer<typeof directBody>) {
    const t = now();
    const sc = await scopes(actor, t);
    if (body.utenteId === actor.userId)
      throw new HttpError(400, 'Una conversazione a due è con un collega');
    const people = await scopePeople(actor, body.ambito, sc, t);
    if (!people.some((p) => p.id === body.utenteId))
      throw new HttpError(
        404,
        body.ambito === 'studio'
          ? 'Collega dello studio non trovato'
          : 'Collega dell’AFT non trovato',
      );
    const pairKey = [actor.userId, body.utenteId].sort().join(':');
    const owner =
      body.ambito === 'studio'
        ? eq(chatConversation.studioId, actor.studioId)
        : eq(chatConversation.aftId, sc.aft!.id);
    const where = and(
      eq(chatConversation.scope, body.ambito),
      eq(chatConversation.kind, 'due'),
      owner,
      eq(chatConversation.pairKey, pairKey),
    );
    const id = await db.transaction(async (tx) => {
      await tx
        .insert(chatConversation)
        .values({
          scope: body.ambito,
          kind: 'due',
          studioId: body.ambito === 'studio' ? actor.studioId : null,
          aftId: body.ambito === 'aft' ? sc.aft!.id : null,
          pairKey,
          createdBy: actor.userId,
          createdAt: t,
        })
        .onConflictDoNothing();
      const [c] = await tx.select().from(chatConversation).where(where);
      const open = await tx
        .select({ userId: chatMember.userId })
        .from(chatMember)
        .where(and(eq(chatMember.conversationId, c!.id), isNull(chatMember.leftAt)));
      for (const userId of [actor.userId, body.utenteId])
        if (!open.some((o) => o.userId === userId))
          await tx.insert(chatMember).values({ conversationId: c!.id, userId, joinedAt: t });
      return c!.id;
    });
    events.publish([actor.userId, body.utenteId], { tipo: 'conversazione', conversazione: id });
    return id;
  }

  /** Un gruppo con un nome e i suoi partecipanti, dello studio o dell'AFT. */
  async function createGroup(actor: Actor, body: z.infer<typeof groupBody>) {
    const t = now();
    const sc = await scopes(actor, t);
    const people = await scopePeople(actor, body.ambito, sc, t);
    const others = [...new Set(body.partecipanti)].filter((id) => id !== actor.userId);
    if (others.length === 0) throw new HttpError(400, 'Scegli almeno un partecipante');
    for (const id of others)
      if (!people.some((p) => p.id === id))
        throw new HttpError(404, 'Un partecipante non può usare questa chat');
    const id = await db.transaction(async (tx) => {
      const [c] = await tx
        .insert(chatConversation)
        .values({
          scope: body.ambito,
          kind: 'gruppo',
          studioId: body.ambito === 'studio' ? actor.studioId : null,
          aftId: body.ambito === 'aft' ? sc.aft!.id : null,
          name: body.nome,
          createdBy: actor.userId,
          createdAt: t,
        })
        .returning({ id: chatConversation.id });
      for (const userId of [actor.userId, ...others])
        await tx.insert(chatMember).values({ conversationId: c!.id, userId, joinedAt: t });
      return c!.id;
    });
    events.publish([actor.userId, ...others], { tipo: 'conversazione', conversazione: id });
    return id;
  }

  /** Un partecipante in più in un gruppo: vede i messaggi da quando entra. */
  async function addMember(actor: Actor, conversationId: string, body: z.infer<typeof memberBody>) {
    const t = now();
    const { sc, v } = await findVisible(actor, conversationId, t);
    if (v.c.kind !== 'gruppo')
      throw new HttpError(409, 'Si aggiungono partecipanti solo a un gruppo');
    const members = await membersOf(actor, v.c, t);
    if (members.some((m) => m.id === body.utenteId)) throw new HttpError(409, 'È già nel gruppo');
    if (members.length >= CHAT_GROUP_MEMBERS_MAX)
      throw new HttpError(409, `Un gruppo ha al massimo ${CHAT_GROUP_MEMBERS_MAX} partecipanti`);
    const people = await scopePeople(actor, v.c.scope as ChatScope, sc, t);
    if (!people.some((p) => p.id === body.utenteId))
      throw new HttpError(404, 'Non può usare questa chat');
    await db
      .insert(chatMember)
      .values({ conversationId: v.c.id, userId: body.utenteId, joinedAt: t });
    events.publish([...members.map((m) => m.id), body.utenteId], {
      tipo: 'conversazione',
      conversazione: v.c.id,
    });
  }

  /** L'uscita da un gruppo: non si vedono più i messaggi. */
  async function leave(actor: Actor, conversationId: string) {
    const t = now();
    const { v } = await findVisible(actor, conversationId, t);
    if (v.c.kind !== 'gruppo') throw new HttpError(409, 'Si esce solo da un gruppo');
    const members = await membersOf(actor, v.c, t);
    await db
      .update(chatMember)
      .set({ leftAt: t })
      .where(
        and(
          eq(chatMember.conversationId, v.c.id),
          eq(chatMember.userId, actor.userId),
          isNull(chatMember.leftAt),
        ),
      );
    events.publish(
      members.map((m) => m.id),
      { tipo: 'conversazione', conversazione: v.c.id },
    );
  }

  /** Un allegato, per chi vede il messaggio: i permessi della conversazione, i 10 giorni. */
  async function attachment(actor: Actor, attachmentId: string) {
    const t = now();
    const [row] = await db
      .select({ a: chatAttachment, m: chatMessage })
      .from(chatAttachment)
      .innerJoin(chatMessage, eq(chatMessage.id, chatAttachment.messageId))
      .where(eq(chatAttachment.id, attachmentId));
    if (!row) throw new HttpError(404, 'Allegato non trovato');
    const { v } = await findVisible(actor, row.m.conversationId, t);
    if (row.m.createdAt.getTime() < Math.max(v.since.getTime(), chatCutoff(t).getTime()))
      throw new HttpError(404, 'Allegato non trovato');
    return { nome: row.a.filename, tipo: row.a.mediaType, contenuto: row.a.content };
  }

  /** La pulizia: messaggi e allegati oltre i 10 giorni si cancellano. */
  async function purge(): Promise<{ messaggi: number; allegati: number }> {
    const cutoff = chatCutoff(now());
    return db.transaction(async (tx) => {
      const old = tx
        .select({ id: chatMessage.id })
        .from(chatMessage)
        .where(lt(chatMessage.createdAt, cutoff));
      const files = await tx
        .delete(chatAttachment)
        .where(inArray(chatAttachment.messageId, old))
        .returning({ id: chatAttachment.id });
      const msgs = await tx
        .delete(chatMessage)
        .where(lt(chatMessage.createdAt, cutoff))
        .returning({ id: chatMessage.id });
      return { messaggi: msgs.length, allegati: files.length };
    });
  }

  return {
    state,
    overview,
    messages,
    send,
    edit,
    withdraw,
    markRead,
    openDirect,
    createGroup,
    addMember,
    leave,
    attachment,
    purge,
    touch,
  };
}
export type ChatService = ReturnType<typeof createChatService>;

function roleLabel(roles: readonly Role[]): string {
  const order: Role[] = ['owner_doctor', 'substitute_doctor', 'secretary', 'administrator'];
  const main = order.find((r) => roles.includes(r)) ?? roles[0];
  return main ? ROLE_LABELS[main] : '';
}
