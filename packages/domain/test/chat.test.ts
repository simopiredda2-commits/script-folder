import { describe, expect, it } from 'vitest';
import {
  aftChatPatientLink,
  canUseStudioChat,
  CHAT_EDIT_MINUTES,
  CHAT_NOTICES,
  CHAT_RETENTION_DAYS,
  chatCutoff,
  chatEditable,
  chatEditableUntil,
  type ArchiveGrant,
} from '../src';

/** La chat interna (D479): durata, modifica entro 2 minuti, chi la usa, il paziente nell'AFT. */
const now = new Date('2026-12-11T10:00:00Z');
const actor = (
  roles: ('owner_doctor' | 'secretary' | 'substitute_doctor' | 'administrator')[],
) => ({
  userId: 'u1',
  studioId: 's1',
  roles,
});
const grant = (from: string, to: string, revokedAt: Date | null = null): ArchiveGrant => ({
  archiveId: 'a1',
  granteeUserId: 'u1',
  kind: 'substitution',
  validFrom: new Date(from),
  validTo: new Date(to),
  revokedAt,
});

describe('chat interna (D479)', () => {
  it('i messaggi restano 10 giorni e si modificano entro 2 minuti', () => {
    expect(CHAT_RETENTION_DAYS).toBe(10);
    expect(CHAT_EDIT_MINUTES).toBe(2);
    expect(chatCutoff(now).toISOString()).toBe('2026-12-01T10:00:00.000Z');
    const m = { authorUserId: 'u1', createdAt: now, withdrawnAt: null };
    expect(chatEditableUntil(now).toISOString()).toBe('2026-12-11T10:02:00.000Z');
    expect(chatEditable(m, 'u1', new Date('2026-12-11T10:02:00Z'))).toBe(true);
    expect(chatEditable(m, 'u1', new Date('2026-12-11T10:02:00.001Z'))).toBe(false);
    expect(chatEditable(m, 'u2', now)).toBe(false);
    expect(chatEditable({ ...m, withdrawnAt: now }, 'u1', now)).toBe(false);
    expect(CHAT_NOTICES.retention).toMatch(/10 giorni/);
  });

  it('la chat dello studio: titolari e segreteria, sostituti solo in servizio, non l’amministratore', () => {
    expect(canUseStudioChat(actor(['owner_doctor']), [], now)).toBe(true);
    expect(canUseStudioChat(actor(['secretary']), [], now)).toBe(true);
    expect(canUseStudioChat(actor(['administrator']), [], now)).toBe(false);
    expect(canUseStudioChat(actor(['substitute_doctor']), [], now)).toBe(false);
    expect(
      canUseStudioChat(
        actor(['substitute_doctor']),
        [grant('2026-12-10T00:00:00Z', '2026-12-12T00:00:00Z')],
        now,
      ),
    ).toBe(true);
    expect(
      canUseStudioChat(
        actor(['substitute_doctor']),
        [grant('2026-12-01T00:00:00Z', '2026-12-05T00:00:00Z')],
        now,
      ),
    ).toBe(false);
    expect(
      canUseStudioChat(
        actor(['substitute_doctor']),
        [grant('2026-12-10T00:00:00Z', '2026-12-12T00:00:00Z', new Date('2026-12-10T12:00:00Z'))],
        now,
      ),
    ).toBe(false);
  });

  it('nell’AFT il paziente si collega se il curante è membro, condivide e il paziente consente', () => {
    const member = {
      aftId: 'aft1',
      userId: 'cur',
      since: new Date('2026-11-01T00:00:00Z'),
      until: null,
      sharing: true,
    };
    const link = (over: Partial<Parameters<typeof aftChatPatientLink>[0]>) =>
      aftChatPatientLink({
        aftId: 'aft1',
        ownerUserId: 'cur',
        memberships: [member],
        consent: 'given',
        now,
        ...over,
      });
    expect(link({}).allowed).toBe(true);
    expect(link({ consent: null }).reason).toMatch(/consenso/);
    expect(link({ consent: 'revoked' }).allowed).toBe(false);
    expect(link({ consent: 'refused' }).allowed).toBe(false);
    expect(link({ memberships: [{ ...member, sharing: false }] }).reason).toMatch(/non condivide/);
    expect(
      link({ memberships: [{ ...member, until: new Date('2026-12-01T00:00:00Z') }] }).reason,
    ).toMatch(/non è in questa AFT/);
    expect(link({ aftId: 'aft2' }).allowed).toBe(false);
    expect(
      link({ memberships: [{ ...member, since: new Date('2026-12-12T00:00:00Z') }] }).allowed,
    ).toBe(false);
  });
});
