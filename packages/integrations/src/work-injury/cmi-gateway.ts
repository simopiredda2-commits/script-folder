import { randomUUID } from 'node:crypto';
import {
  authShapeProblem,
  type AuthProblem,
  type ServiceAuth,
  type SessionRequestResult,
} from '../service-auth';
import {
  cmiDate,
  cmiResponseOf,
  INAIL_DUPLICATE_CERTIFICATE,
  type CmiCertificateRequest,
  type CmiCertificateResponse,
} from './cmi-gest';

/**
 * Il colloquio con il servizio dell'INAIL per i programmi dei medici (D319), dall'allegato tecnico
 * 6.9 della convenzione MEF–INAIL («Accesso tramite gestionale»), dalle specifiche IRest_Gest_v1.1
 * e dal descrittore OpenAPI 1.0 del servizio:
 *
 * 1. il programma chiede al Sistema TS un ID-SESSIONE con contesto «INAIL» e applicazione
 *    «CERT-MED», con utente, password e PIN del medico: il Sistema TS lo manda per email al medico
 *    (nell'ambiente di prova anche nella risposta) e vale dieci minuti;
 * 2. con l'ID-SESSIONE, una volta sola, chiede il «Token TS» (servizio CERTIFICATI_MEDICI): un
 *    token firmato dal MEF con il codice fiscale del medico e i suoi profili (regione, ASL,
 *    struttura, posizione);
 * 3. legge la configurazione pubblica dell'INAIL (global-config, poi il well-known) e chiede il
 *    «voucher» con il Token TS come client_assertion: dura un'ora e vale per più certificati;
 * 4. manda ogni certificato con il voucher, il client_id, la chiave dell'API e il JWT di
 *    tracciamento AGID (chi invia, da dove, con quale profilo scelto, un jti per certificato);
 * 5. alla fine revoca il voucher.
 *
 * Qui l'interfaccia e il simulatore. L'adattatore vero arriva con l'adesione di SCRIPT al servizio:
 * client_id, chiave dell'API, client id per il Sistema TS e chiave di firma del tracciamento li dà
 * l'INAIL e non stanno nel repository (regola 7). I nomi delle intestazioni sono quelli del
 * descrittore, tranne la chiave dell'API: il descrittore scrive «INAIL- API-KEY», con uno spazio
 * che un nome di intestazione HTTP non può avere, l'esempio dell'allegato «INAIL-API-KEY».
 */

/** Contesto e applicazione della richiesta dell'ID-SESSIONE (allegato tecnico 6.9). */
export const INAIL_TS_CONTEXT = { contesto: 'INAIL', applicazione: 'CERT-MED' } as const;
/** Servizio della richiesta del Token TS. */
export const INAIL_TS_SERVICE = 'CERTIFICATI_MEDICI';
/** L'operazione nel JWT di tracciamento, come negli esempi. */
export const INAIL_TRACKING_OPERATION = 'Invio Certificato CMI';
/** Intestazioni dell'invio (descrittore 1.0; la chiave dell'API come nell'esempio dell'allegato). */
export const INAIL_HEADERS = {
  clientId: 'client_id',
  apiKey: 'INAIL-API-KEY',
  tracking: 'AGID-JWT-TrackingEvidence',
} as const;

/**
 * Un profilo del medico nel Token TS: la stessa coppia che il Sistema TS manda all'INAIL. Regione
 * e ASL come «codice|nome» o il solo codice; la posizione C (convenzionato) o N (non convenzionato).
 */
export interface InailRole {
  /** Il profilo come sta nel token (JSON in Base64): torna uguale nel tracciamento. */
  value: string;
  region: string;
  asl: string;
  structure: string;
  position: string;
}

const part = (s: unknown) => (typeof s === 'string' ? s.trim() : '');

/** Il profilo letto dal token; null se non è un JSON in Base64 con i campi attesi. */
export function decodeInailRole(value: string): InailRole | null {
  try {
    const o = JSON.parse(Buffer.from(value, 'base64').toString('utf8')) as Record<string, unknown>;
    if (!o || typeof o !== 'object' || !('reg' in o) || !('pos' in o)) return null;
    return {
      value,
      region: part(o.reg),
      asl: part(o.asl),
      structure: part(o.str),
      position: part(o.pos),
    };
  } catch {
    return null;
  }
}

export function encodeInailRole(r: { reg: string; asl: string; str: string; pos: string }): string {
  return Buffer.from(JSON.stringify(r), 'utf8').toString('base64');
}

/** «130|Abruzzo» → «Abruzzo»; «041» → «041»: il nome quando il token lo porta. */
const named = (v: string) => (v.includes('|') ? v.split('|').slice(1).join('|').trim() || v : v);

/** Il profilo in parole, per la scelta del medico. */
export function inailRoleLabel(r: InailRole): string {
  const position =
    r.position === 'C'
      ? 'convenzionato con il Servizio sanitario'
      : r.position === 'N'
        ? 'non convenzionato'
        : `posizione ${r.position}`;
  return [r.region && `regione ${named(r.region)}`, r.asl && named(r.asl), r.structure, position]
    .filter(Boolean)
    .join(' · ');
}

/** Il JWT di tracciamento AGID dell'invio (allegato tecnico 6.9 e descrittore 1.0). */
export interface InailTracking {
  /** Il programma che invia («id del gestionale»). */
  iss: string;
  /** Il codice fiscale del medico: l'allegato lo scrive come «userID» e come «sub». */
  sub: string;
  userID: string;
  iat: number;
  nbf: number;
  exp: number;
  /** Uno per certificato, contro il doppio invio. */
  jti: string;
  hostname: string;
  /** Indirizzo di chi invia: «userLocation» nella tabella dell'allegato. */
  userLocation: string;
  /** Il profilo scelto dal medico, uguale a quello del Token TS. */
  roleselected: string;
  operation: string;
  aud: string;
}

/**
 * Il JWT di tracciamento di un invio. Vale cinque minuti: le fonti non dicono quanto, e serve a un
 * solo invio (scelta di D319, da verificare al collaudo). «loa», che c'è solo nella tabella
 * dell'allegato, non si manda finché l'INAIL non ne dice il valore per chi entra con il Sistema TS.
 */
export function inailTracking(input: {
  software: string;
  fiscalCode: string;
  role: string;
  hostname: string;
  address: string;
  audience: string;
  now: Date;
  jti?: string;
}): InailTracking {
  const iat = Math.floor(input.now.getTime() / 1000);
  return {
    iss: input.software,
    sub: input.fiscalCode,
    userID: input.fiscalCode,
    iat,
    nbf: iat,
    exp: iat + 300,
    jti: input.jti ?? randomUUID(),
    hostname: input.hostname,
    userLocation: input.address,
    roleselected: input.role,
    operation: INAIL_TRACKING_OPERATION,
    aud: input.audience,
  };
}

export type InailOpenResult =
  | {
      outcome: 'opened';
      /** Il voucher dell'INAIL: si manda a ogni invio, fino alla scadenza. */
      voucher: string;
      expiresAt: string;
      /** Il Token TS: serve alla revoca del voucher. */
      tokenTs: string;
      roles: InailRole[];
      raw: unknown;
    }
  | { outcome: 'rejected'; code: string; message: string; authProblem: AuthProblem; raw: unknown }
  | { outcome: 'unreachable'; message: string };

export type InailSendResult =
  | { outcome: 'accepted'; response: CmiCertificateResponse; raw: unknown }
  | { outcome: 'rejected'; response: CmiCertificateResponse; raw: unknown }
  /** 401 o 403: voucher scaduto o revocato, profilo non ammesso. */
  | { outcome: 'auth'; status: number; message: string; raw: unknown }
  | { outcome: 'unreachable'; message: string }
  | { outcome: 'timeout'; message: string };

export type InailRevokeResult =
  { outcome: 'revoked'; raw: unknown } | { outcome: 'unreachable'; message: string };

export interface InailCmiGateway {
  readonly environment: 'simulator' | 'test' | 'production';
  /** L'indirizzo del servizio: è anche il destinatario («aud») del tracciamento. */
  readonly endpoint: string;
  /** Passo 1: l'ID-SESSIONE del Sistema TS per l'INAIL, mandato per email al medico. */
  requestSessionCode(input: {
    auth: ServiceAuth;
    fiscalCode: string;
  }): Promise<SessionRequestResult>;
  /** Passi 2 e 3: Token TS con l'ID-SESSIONE, poi il voucher dell'INAIL. */
  openSession(input: {
    auth: ServiceAuth;
    fiscalCode: string;
    sessionCode: string;
  }): Promise<InailOpenResult>;
  /** Passo 4: un certificato. */
  send(input: {
    voucher: string;
    tracking: InailTracking;
    request: CmiCertificateRequest;
  }): Promise<InailSendResult>;
  /** Passo 5: la revoca del voucher. */
  revoke(input: { voucher: string; tokenTs: string }): Promise<InailRevokeResult>;
}

/**
 * Il destinatario («aud») del tracciamento nel simulatore. Quello vero è l'indirizzo del servizio,
 * nel descrittore 1.0 quello di collaudo: lo darà la configurazione dell'adattatore vero, non il
 * codice, che non contiene indirizzi di rete (regola 7).
 */
export const SIMULATED_INAIL_AUDIENCE = 'simulatore-inail-cmi-gest/v1';

/**
 * Esito simulato di un invio: arriva, rete assente, nessuna risposta in tempo (il certificato non
 * arriva), risposta persa (il certificato arriva, il programma non lo sa), voucher revocato
 * dall'INAIL (l'allegato prevede che anche l'INAIL possa chiudere la sessione).
 */
export type SimulatedInailOutcome =
  'accepted' | 'unreachable' | 'timeout' | 'lost' | 'revoked' | null;

export interface SimulatedInailOptions {
  now?: () => Date;
  /** Profili del medico nel Token TS. Per difetto due, uno convenzionato e uno no. */
  roles?: (fiscalCode: string) => { reg: string; asl: string; str: string; pos: string }[];
  /** Esito della rete per un invio, per provare gli errori. Per difetto si arriva. */
  decide?: (request: CmiCertificateRequest) => SimulatedInailOutcome;
  /** Esito della rete per l'apertura della sessione. */
  decideOpen?: () => 'opened' | 'unreachable';
  /** Durata del voucher in secondi: per difetto un'ora, come nell'esempio dell'allegato. */
  voucherSeconds?: number;
}

const SIMULATED_ROLES = [
  { reg: '000|REGIONE SIMULATA', asl: '000|ASL SIMULATA', str: '', pos: 'C' },
  { reg: '000|REGIONE SIMULATA', asl: '', str: '', pos: 'N' },
];

/** Campi obbligatori del servizio con i codici della codifica degli errori (soggetto, campo). */
const REQUIRED: readonly [
  section: keyof CmiCertificateRequest,
  key: string,
  subject: string,
  field: string,
][] = [
  ['anagrafica', 'codiceFiscale', '010', '0030'],
  ['anagrafica', 'cognome', '010', '0020'],
  ['anagrafica', 'nome', '010', '0010'],
  ['anagrafica', 'sesso', '010', '0040'],
  ['anagrafica', 'dataNascita', '010', '0050'],
  ['anagrafica', 'nazione', '010', '0061'],
  ['anagrafica', 'cittadinanza', '010', '2007'],
  ['anagrafica', 'nazioneResidenza', '010', '0060'],
  ['anagrafica', 'indirizzoResidenza', '010', '0101'],
  ['anagrafica', 'civicoResidenza', '010', '0102'],
  ['infortunio', 'dataEvento', '040', '0940'],
  ['infortunio', 'luogoEvento', '040', '2006'],
  ['infortunio', 'nazioneEvento', '040', '0065'],
  ['infortunio', 'causeEvento', '040', '1110'],
  ['datiSanitari', 'dataVisita', '060', '0670'],
  ['datiSanitari', 'tipoCertificato', '060', '0710'],
  ['datiSanitari', 'diagnosi', '060', '0720'],
  ['datiSanitari', 'malattiaInfettiva', '060', '0640'],
  ['datiSanitari', 'comuneInvio', '060', '0073'],
  ['medico', 'cognomeMedCert', '120', '1200'],
  ['medico', 'nomeMedCert', '120', '1210'],
  ['medico', 'codiceFiscaleMedCert', '120', '1220'],
];

/** L'età compiuta alla data, da due date gg/mm/aaaa. */
function ageAt(birth: string, at: string): number | null {
  const b = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(birth);
  const a = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(at);
  if (!b || !a) return null;
  let age = Number(a[3]) - Number(b[3]);
  if (Number(a[2]) < Number(b[2]) || (a[2] === b[2] && Number(a[1]) < Number(b[1]))) age -= 1;
  return age;
}

/**
 * Simulatore della catena: ID-SESSIONE di dieci minuti e da usare una volta, Token TS con i profili,
 * voucher di un'ora, invio con i controlli che il servizio fa sui dati del chiamante e alcuni dei
 * suoi errori (campo obbligatorio mancante, medico diverso da chi invia, profilo non del medico,
 * identificativo già usato, avviso sull'età), revoca. Codici di errore composti con la codifica
 * ufficiale v1.5; protocolli di fantasia con la sede «99999». Il simulatore non conosce le
 * credenziali vere: rifiuta solo quelle mancanti.
 */
export class SimulatedInailCmi implements InailCmiGateway {
  readonly environment = 'simulator' as const;
  readonly endpoint = SIMULATED_INAIL_AUDIENCE;
  private readonly codes = new Map<string, { code: string; until: number; used: boolean }>();
  private readonly vouchers = new Map<
    string,
    { fiscalCode: string; roles: string[]; until: number; revoked: boolean }
  >();
  private readonly identifiers = new Set<string>();
  private readonly jtis = new Set<string>();
  private counter = 0;
  /** Gli invii arrivati, con il tracciamento (mai credenziali, voucher o chiavi). */
  readonly received: { tracking: InailTracking; request: CmiCertificateRequest }[] = [];
  /** Le «email» con l'ID-SESSIONE. */
  readonly outbox: { fiscalCode: string; code: string }[] = [];

  constructor(private readonly options: SimulatedInailOptions = {}) {}

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  requestSessionCode(input: {
    auth: ServiceAuth;
    fiscalCode: string;
  }): Promise<SessionRequestResult> {
    return Promise.resolve(this.issueCode(input));
  }

  openSession(input: {
    auth: ServiceAuth;
    fiscalCode: string;
    sessionCode: string;
  }): Promise<InailOpenResult> {
    return Promise.resolve(this.open(input));
  }

  send(input: {
    voucher: string;
    tracking: InailTracking;
    request: CmiCertificateRequest;
  }): Promise<InailSendResult> {
    return Promise.resolve(this.receive(input));
  }

  revoke(input: { voucher: string; tokenTs: string }): Promise<InailRevokeResult> {
    const v = this.vouchers.get(input.voucher);
    if (v) v.revoked = true;
    return Promise.resolve({ outcome: 'revoked', raw: { result: 'revoked' } });
  }

  private issueCode(input: { auth: ServiceAuth; fiscalCode: string }): SessionRequestResult {
    const shape = authShapeProblem(input.auth);
    if (shape)
      return {
        outcome: 'rejected',
        ...shape,
        authProblem: 'credentials',
        raw: { simulatore: true },
      };
    const code = randomUUID();
    this.codes.set(input.fiscalCode, {
      code,
      until: this.now().getTime() + 10 * 60_000,
      used: false,
    });
    this.outbox.push({ fiscalCode: input.fiscalCode, code });
    return { outcome: 'sent', testCode: code, raw: { simulatore: true, ...INAIL_TS_CONTEXT } };
  }

  private open(input: {
    auth: ServiceAuth;
    fiscalCode: string;
    sessionCode: string;
  }): InailOpenResult {
    if (this.options.decideOpen?.() === 'unreachable')
      return { outcome: 'unreachable', message: 'Sistema TS non raggiungibile (simulato)' };
    const shape = authShapeProblem(input.auth);
    if (shape)
      return {
        outcome: 'rejected',
        ...shape,
        authProblem: 'credentials',
        raw: { simulatore: true },
      };
    const issued = this.codes.get(input.fiscalCode);
    const now = this.now().getTime();
    if (!issued || issued.code !== input.sessionCode.trim() || issued.used || issued.until <= now)
      return {
        outcome: 'rejected',
        code: 'ID-SESSIONE',
        message: 'Codice di sessione sbagliato, scaduto o già usato (simulato)',
        authProblem: 'session',
        raw: { simulatore: true },
      };
    issued.used = true;
    const roles = (this.options.roles?.(input.fiscalCode) ?? SIMULATED_ROLES).map(encodeInailRole);
    const seconds = this.options.voucherSeconds ?? 3600;
    const voucher = `SIM-VOUCHER-${randomUUID()}`;
    const tokenTs = `SIM-TOKEN-TS-${randomUUID()}`;
    this.vouchers.set(voucher, {
      fiscalCode: input.fiscalCode,
      roles,
      until: now + seconds * 1000,
      revoked: false,
    });
    return {
      outcome: 'opened',
      voucher,
      tokenTs,
      expiresAt: new Date(now + seconds * 1000).toISOString(),
      roles: roles.map((r) => decodeInailRole(r)!),
      raw: { simulatore: true, token_type: 'Bearer', expires_in: seconds },
    };
  }

  private receive(input: {
    voucher: string;
    tracking: InailTracking;
    request: CmiCertificateRequest;
  }): InailSendResult {
    const v = this.vouchers.get(input.voucher);
    const now = this.now();
    if (!v || v.revoked || v.until <= now.getTime())
      return {
        outcome: 'auth',
        status: 401,
        message: 'Voucher dell’INAIL scaduto o revocato (simulato)',
        raw: { simulatore: true },
      };
    const t = input.tracking;
    if (!v.roles.includes(t.roleselected) || t.sub !== v.fiscalCode || t.userID !== v.fiscalCode)
      return {
        outcome: 'auth',
        status: 403,
        message: 'Profilo o utente del tracciamento diversi da quelli del Token TS (simulato)',
        raw: { simulatore: true },
      };
    const decided = this.options.decide?.(input.request) ?? 'accepted';
    if (decided === 'revoked') {
      v.revoked = true;
      return {
        outcome: 'auth',
        status: 401,
        message: 'L’INAIL ha chiuso la sessione (simulato)',
        raw: { simulatore: true },
      };
    }
    if (decided === 'unreachable')
      return {
        outcome: 'unreachable',
        message: 'Servizio dell’INAIL non raggiungibile (simulato)',
      };
    if (decided === 'timeout')
      return {
        outcome: 'timeout',
        message: 'Servizio dell’INAIL: nessuna risposta in tempo (simulato)',
      };
    this.received.push({ tracking: t, request: input.request });
    const r = input.request;
    const errors: string[] = [];
    for (const [section, key, subject, field] of REQUIRED) {
      const value = (r[section] as unknown as Record<string, unknown> | undefined)?.[key];
      if (typeof value !== 'string' || !value.trim()) errors.push(`E${subject}${field}001`);
    }
    if (!r.idEsterno?.trim()) errors.push('E0001300001');
    // I dati del medico certificatore devono essere quelli di chi invia (esempio della richiesta).
    if (r.medico?.codiceFiscaleMedCert && r.medico.codiceFiscaleMedCert !== v.fiscalCode)
      errors.push('E1201220003');
    const key = `${v.fiscalCode}|${r.idEsterno}`;
    // Più certificati con lo stesso identificativo: i successivi al primo non sono acquisiti.
    if (r.idEsterno && this.identifiers.has(key)) errors.push(INAIL_DUPLICATE_CERTIFICATE);
    if (this.jtis.has(t.jti)) errors.push('E0000000039');
    const today = cmiDate(now.toISOString().slice(0, 10));
    const warnings: string[] = [];
    const age = r.anagrafica?.dataNascita ? ageAt(r.anagrafica.dataNascita, today) : null;
    if (age !== null && (age > 81 || age < 10)) warnings.push('W0100050140');
    let result: InailSendResult;
    if (errors.length) {
      const raw = {
        idCertificato: null,
        idEsterno: null,
        protocollo: null,
        sedeInail: null,
        codFis: null,
        dataEvento: null,
        dataInvio: null,
        warnings,
        errors,
      };
      result = { outcome: 'rejected', response: cmiResponseOf(raw), raw };
    } else {
      this.identifiers.add(key);
      this.jtis.add(t.jti);
      this.counter += 1;
      const raw = {
        idCertificato: String(9_000_000 + this.counter),
        idEsterno: r.idEsterno,
        protocollo: `E.INAIL.99999.${today}.${String(this.counter).padStart(7, '0')}`,
        sedeInail: '99999-SEDE SIMULATA',
        codFis: r.anagrafica.codiceFiscale,
        dataEvento: r.infortunio.dataEvento,
        dataInvio: today,
        warnings,
        errors: [],
      };
      result = { outcome: 'accepted', response: cmiResponseOf(raw), raw };
    }
    // Risposta persa: l'INAIL ha fatto il suo lavoro, il programma non riceve niente.
    if (decided === 'lost')
      return {
        outcome: 'timeout',
        message: 'Servizio dell’INAIL: risposta persa (simulato)',
      };
    return result;
  }
}
