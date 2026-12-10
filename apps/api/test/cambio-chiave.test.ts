import { randomBytes } from 'node:crypto';
import { and, eq, isNotNull } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { identityVerifierAad } from '../src/auth/identity-service';
import { readSecrets } from '../src/backup/restore-check';
import { credentialKey, credentialsOpen, regionalPkceAad } from '../src/credentials/service';
import {
  accessLog,
  appUser,
  authChallenge,
  identityRequest,
  readyLink,
  regionalAuthorizationRequest,
  serviceCredential,
  serviceSession,
} from '../src/db/schema';
import { readyAad, readyKey } from '../src/ready/service';
import { ENCRYPTED_FIELDS, rotateSecretsKey } from '../src/security/key-rotation';
import { decryptSecret, encryptSecret } from '../src/security/secrets';
import { createScenario, login, PASSWORD, type Scenario } from './helpers/scenario';
import { createTestDatabase, type TestDatabase } from './helpers/test-db';

/**
 * Cambio della chiave dei segreti (D442): ogni campo cifrato si apre con la chiave nuova, con la
 * stessa chiave derivata e gli stessi dati legati del programma, e non più con quella di prima.
 */
describe('cambio della chiave dei segreti (D442)', () => {
  let t: TestDatabase;
  let s: Scenario;
  const newKey = randomBytes(32);
  const later = new Date(Date.now() + 3_600_000);

  beforeAll(async () => {
    t = await createTestDatabase();
    s = await createScenario(t.db);
    // Il secondo fattore attivato dal programma, e un'attivazione lasciata a metà.
    await login(s, 'titolare');
    const pending = await s.app.inject({
      method: 'POST',
      url: '/api/accesso',
      payload: { username: s.users.collega.username, password: PASSWORD, postazione: 'p' },
    });
    expect(pending.statusCode, pending.body).toBe(200);
    // Le due richieste d'accesso in corso, cifrate come le cifra il programma.
    await t.db.insert(regionalAuthorizationRequest).values({
      userId: s.users.titolare.id,
      service: 'sistema_ts',
      stateHash: 'stato-regionale',
      verifierEnc: encryptSecret(
        credentialKey(s.encryptionKey),
        Buffer.from('verificatore-regionale'),
        regionalPkceAad(s.users.titolare.id),
      ),
      redirectUri: '/ritorno',
      expiresAt: later,
    });
    await t.db.insert(identityRequest).values({
      purpose: 'recovery',
      userId: s.users.titolare.id,
      stateHash: 'stato-identita',
      verifierEnc: encryptSecret(
        s.encryptionKey,
        Buffer.from('verificatore-identita'),
        identityVerifierAad('recovery'),
      ),
      redirectUri: '/ritorno',
      createdAt: new Date(),
      expiresAt: later,
    });
    // La chiave dell'app dello studio (D451), cifrata come la cifra il programma.
    await t.db.insert(readyLink).values({
      studioId: s.studioId,
      baseUrl: 'https://app.esempio.it/',
      keyEnc: encryptSecret(
        readyKey(s.encryptionKey),
        Buffer.from('chiave-app'),
        readyAad(s.studioId),
      ),
    });
  });

  afterAll(async () => {
    await s?.app.close();
    await t?.drop();
  });

  it('l’elenco ha tutte le colonne cifrate del database', async () => {
    const { rows } = await t.pool.query<{ c: string }>(
      `select table_name || '.' || column_name as c from information_schema.columns
       where table_schema = 'public' and column_name like '%\\_enc' order by 1`,
    );
    expect(ENCRYPTED_FIELDS.map((f) => `${f.table}.${f.column}`).sort()).toEqual(
      rows.map((r) => r.c),
    );
  });

  it('il resoconto prima, poi il cambio: tutto si apre con la chiave nuova e niente con quella di prima', async () => {
    const dry = await rotateSecretsKey(t.db, s.encryptionKey, newKey, false);
    expect(dry.every((r) => r.current > 0 && r.alreadyNew === 0 && r.unreadable === 0)).toBe(true);
    const client = new pg.Client({ connectionString: t.url });
    await client.connect();
    try {
      expect(await readSecrets(client, s.encryptionKey)).toMatchObject({
        totp: { unreadable: 0 },
        credentials: { unreadable: 0 },
      });

      const done = await rotateSecretsKey(t.db, s.encryptionKey, newKey, true);
      expect(done.map((r) => r.current)).toEqual(dry.map((r) => r.current));
      const totp = await readSecrets(client, newKey);
      expect(totp.totp.unreadable).toBe(0);
      expect(totp.credentials.unreadable).toBe(0);
      expect((await readSecrets(client, s.encryptionKey)).totp.unreadable).toBe(totp.totp.total);
    } finally {
      await client.end();
    }

    // Il segreto del secondo fattore è lo stesso: i codici dell'app di chi accede valgono ancora.
    const [user] = await t.db.select().from(appUser).where(eq(appUser.id, s.users.titolare.id));
    expect(decryptSecret(newKey, user!.totpSecretEnc!)).toEqual(s.secrets.get(s.users.titolare.id));
    const [pending] = await t.db
      .select()
      .from(authChallenge)
      .where(
        and(
          eq(authChallenge.userId, s.users.collega.id),
          isNotNull(authChallenge.pendingSecretEnc),
        ),
      );
    expect(() => decryptSecret(newKey, pending!.pendingSecretEnc!)).not.toThrow();
    for (const c of await t.db.select().from(serviceCredential))
      expect(credentialsOpen(newKey, c.userId, c.service, c.secretEnc)).toBe(true);
    const sessions = await t.db.select().from(serviceSession);
    expect(sessions.length).toBeGreaterThan(0);
    const [regional] = await t.db.select().from(regionalAuthorizationRequest);
    expect(
      decryptSecret(
        credentialKey(newKey),
        regional!.verifierEnc,
        regionalPkceAad(regional!.userId),
      ).toString(),
    ).toBe('verificatore-regionale');
    const [identity] = await t.db.select().from(identityRequest);
    expect(
      decryptSecret(newKey, identity!.verifierEnc, identityVerifierAad('recovery')).toString(),
    ).toBe('verificatore-identita');
    const [link] = await t.db.select().from(readyLink);
    expect(
      decryptSecret(readyKey(newKey), link!.keyEnc!, readyAad(link!.studioId)).toString(),
    ).toBe('chiave-app');

    // Un secondo giro non cambia niente; la riga del registro dice quanti, senza i segreti.
    const again = await rotateSecretsKey(t.db, s.encryptionKey, newKey, true);
    expect(again.every((r) => r.current === 0 && r.alreadyNew > 0)).toBe(true);
    const logged = await t.db
      .select()
      .from(accessLog)
      .where(eq(accessLog.action, 'amministrazione'));
    const rotations = logged.filter((l) => (l.details as { area?: string }).area === 'segreti');
    expect(rotations).toHaveLength(2);
    expect(JSON.stringify(rotations[0]!.details)).not.toMatch(/verificatore|parola-di-prova/);
  });

  it('con la stessa chiave non parte', async () => {
    await expect(rotateSecretsKey(t.db, newKey, newKey, true)).rejects.toThrow(/uguale/);
  });
});
