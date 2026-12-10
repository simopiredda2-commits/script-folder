import { sql, type SQL } from 'drizzle-orm';
import { logAccess } from '../audit/access-log';
import { identityVerifierAad } from '../auth/identity-service';
import { credentialAad, credentialKey, regionalPkceAad } from '../credentials/service';
import type { Database } from '../db/client';
import type { CredentialService } from '@mmg/domain';
import { readyAad, readyKey } from '../ready/service';
import { decryptSecret, encryptSecret } from './secrets';

/**
 * Cambio della chiave dei segreti (D442, D324): ogni campo cifrato del database si apre con la
 * chiave di oggi e si cifra di nuovo con quella nuova, con la stessa chiave derivata e gli stessi
 * dati legati, in una transazione sola. Si fa dal server, con il servizio fermo; poi la chiave nuova
 * va al posto di quella di oggi. Un segreto già cifrato con la chiave nuova (un secondo giro) resta
 * com'è; uno che non si apre con nessuna delle due resta com'è e si conta: chi lo usa lo
 * reinserisce, come oggi quando la chiave cambia.
 */
type Row = Record<string, string>;

interface EncryptedField {
  /** Che cosa è, per il resoconto. */
  name: string;
  table: string;
  column: string;
  /** Le colonne che individuano la riga e quelle dei dati legati. */
  keys: string[];
  extra?: string[];
  key: (appKey: Buffer) => Buffer;
  aad: (row: Row) => Buffer | undefined;
}

/** Tutti i campi cifrati: una prova li confronta con le colonne «_enc» del database. */
export const ENCRYPTED_FIELDS: readonly EncryptedField[] = [
  {
    name: 'Secondo fattore degli utenti',
    table: 'app_user',
    column: 'totp_secret_enc',
    keys: ['id'],
    key: (k) => k,
    aad: () => undefined,
  },
  {
    name: 'Secondo fattore in attivazione',
    table: 'auth_challenge',
    column: 'pending_secret_enc',
    keys: ['id'],
    key: (k) => k,
    aad: () => undefined,
  },
  {
    name: 'Credenziali dei servizi',
    table: 'service_credential',
    column: 'secret_enc',
    keys: ['user_id', 'service'],
    key: credentialKey,
    aad: (r) => credentialAad('credenziali', r.user_id!, r.service as CredentialService),
  },
  {
    name: 'Sessioni dei servizi',
    table: 'service_session',
    column: 'token_enc',
    keys: ['user_id', 'service'],
    key: credentialKey,
    aad: (r) => credentialAad('sessione', r.user_id!, r.service as CredentialService),
  },
  {
    name: 'Accessi regionali in corso',
    table: 'regional_authorization_request',
    column: 'verifier_enc',
    keys: ['id'],
    extra: ['user_id'],
    key: credentialKey,
    aad: (r) => regionalPkceAad(r.user_id!),
  },
  {
    name: 'Accessi con SPID o CIE in corso',
    table: 'identity_request',
    column: 'verifier_enc',
    keys: ['id'],
    extra: ['purpose'],
    key: (k) => k,
    aad: (r) => identityVerifierAad(r.purpose!),
  },
  {
    name: 'Chiave dell’app dello studio',
    table: 'ready_link',
    column: 'key_enc',
    keys: ['studio_id'],
    key: readyKey,
    aad: (r) => readyAad(r.studio_id!),
  },
];

export interface FieldReport {
  name: string;
  /** Aperti con la chiave di oggi: cifrati di nuovo (o da cifrare, se non si conferma). */
  current: number;
  /** Già cifrati con la chiave nuova. */
  alreadyNew: number;
  /** Non si aprono con nessuna delle due chiavi. */
  unreadable: number;
}

const opens = (key: Buffer, data: Buffer, aad: Buffer | undefined) => {
  try {
    return decryptSecret(key, data, aad);
  } catch {
    return null;
  }
};

const list = (names: string[]) =>
  sql.join(
    names.map((n) => sql.identifier(n)),
    sql`, `,
  );

/**
 * Il resoconto, e con `apply` il cambio. Le righe si bloccano mentre si leggono: un servizio
 * acceso per sbaglio aspetta, e non scrive con la chiave di prima una riga già cambiata.
 */
export async function rotateSecretsKey(
  db: Database,
  oldKey: Buffer,
  newKey: Buffer,
  apply: boolean,
): Promise<FieldReport[]> {
  if (oldKey.equals(newKey)) throw new Error('La chiave nuova è uguale a quella di oggi.');
  return db.transaction(async (tx) => {
    const reports: FieldReport[] = [];
    for (const f of ENCRYPTED_FIELDS) {
      const columns = [...f.keys, ...(f.extra ?? [])];
      const rows = (
        await tx.execute<Row & { enc: Buffer }>(
          sql`select ${list(columns)}, ${sql.identifier(f.column)} as enc from ${sql.identifier(f.table)}
              where ${sql.identifier(f.column)} is not null for update`,
        )
      ).rows;
      const report: FieldReport = { name: f.name, current: 0, alreadyNew: 0, unreadable: 0 };
      for (const row of rows) {
        const aad = f.aad(row);
        const plain = opens(f.key(oldKey), row.enc, aad);
        if (plain === null) {
          if (opens(f.key(newKey), row.enc, aad) !== null) report.alreadyNew++;
          else report.unreadable++;
          continue;
        }
        report.current++;
        if (!apply) continue;
        const where: SQL[] = f.keys.map((k) => sql`${sql.identifier(k)} = ${row[k]}`);
        await tx.execute(
          sql`update ${sql.identifier(f.table)} set ${sql.identifier(f.column)} = ${encryptSecret(f.key(newKey), plain, aad)}
              where ${sql.join(where, sql` and `)}`,
        );
      }
      reports.push(report);
    }
    if (apply)
      await logAccess(tx, {
        studioId: null,
        userId: null,
        patientId: null,
        action: 'amministrazione',
        outcome: 'riuscito',
        workstation: null,
        details: {
          area: 'segreti',
          azione: 'cambio_chiave',
          campi: reports.map((r) => ({
            campo: r.name,
            cifrati_di_nuovo: r.current,
            gia_con_la_chiave_nuova: r.alreadyNew,
            illeggibili: r.unreadable,
          })),
        },
      });
    return reports;
  });
}
