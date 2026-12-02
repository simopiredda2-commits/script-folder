import { describe, expect, it } from 'vitest';
import {
  decodeInailRole,
  encodeInailRole,
  inailRoleLabel,
  inailTracking,
  SIMULATED_INAIL_AUDIENCE,
  SimulatedInailCmi,
  type InailTracking,
} from '../src/work-injury/cmi-gateway';
import {
  cmiRequestOf,
  decodeInailMessage,
  INAIL_DUPLICATE_CERTIFICATE,
} from '../src/work-injury/cmi-gest';
import { minimalInjury } from './helpers/infortunio-esempio';

/**
 * La catena del servizio dei gestionali dell'INAIL con il simulatore (D319): codice di sessione del
 * Sistema TS, Token TS con i profili, voucher, invio con il tracciamento, revoca.
 */
const AUTH = { username: 'utente-di-prova', password: 'password-di-prova', pin: '0000' };
const NOW = new Date('2026-12-02T10:00:00Z');

async function opened(sim: SimulatedInailCmi, fiscalCode: string) {
  const sent = await sim.requestSessionCode({ auth: AUTH, fiscalCode });
  if (sent.outcome !== 'sent' || !sent.testCode) throw new Error('codice non mandato');
  const open = await sim.openSession({ auth: AUTH, fiscalCode, sessionCode: sent.testCode });
  if (open.outcome !== 'opened') throw new Error(`sessione non aperta: ${open.outcome}`);
  return open;
}

function tracking(fiscalCode: string, role: string, jti?: string): InailTracking {
  return inailTracking({
    software: 'SIMULATORE',
    fiscalCode,
    role,
    hostname: 'postazione-di-prova',
    address: '127.0.0.1',
    audience: SIMULATED_INAIL_AUDIENCE,
    now: NOW,
    ...(jti ? { jti } : {}),
  });
}

describe('simulatore del servizio dei gestionali dell’INAIL (D319)', () => {
  const c = minimalInjury();
  const doctor = c.doctor.fiscalCode;

  it('il codice di sessione: senza credenziali no; vale una volta e dieci minuti', async () => {
    let now = NOW;
    const sim = new SimulatedInailCmi({ now: () => now });
    expect((await sim.requestSessionCode({ auth: {}, fiscalCode: doctor })).outcome).toBe(
      'rejected',
    );
    const sent = await sim.requestSessionCode({ auth: AUTH, fiscalCode: doctor });
    expect(sent).toMatchObject({
      outcome: 'sent',
      raw: { contesto: 'INAIL', applicazione: 'CERT-MED' },
    });
    const code = sent.outcome === 'sent' ? sent.testCode! : '';
    expect(sim.outbox).toEqual([{ fiscalCode: doctor, code }]);
    const wrong = await sim.openSession({ auth: AUTH, fiscalCode: doctor, sessionCode: 'altro' });
    expect(wrong).toMatchObject({ outcome: 'rejected', authProblem: 'session' });
    const first = await sim.openSession({ auth: AUTH, fiscalCode: doctor, sessionCode: code });
    expect(first.outcome).toBe('opened');
    const again = await sim.openSession({ auth: AUTH, fiscalCode: doctor, sessionCode: code });
    expect(again).toMatchObject({ outcome: 'rejected', authProblem: 'session' });
    // Un codice nuovo, usato dopo undici minuti: scaduto.
    const late = await sim.requestSessionCode({ auth: AUTH, fiscalCode: doctor });
    now = new Date(NOW.getTime() + 11 * 60_000);
    const expired = await sim.openSession({
      auth: AUTH,
      fiscalCode: doctor,
      sessionCode: late.outcome === 'sent' ? late.testCode! : '',
    });
    expect(expired).toMatchObject({ outcome: 'rejected', authProblem: 'session' });
  });

  it('il voucher vale un’ora; i profili del medico, in parole', async () => {
    const sim = new SimulatedInailCmi({ now: () => NOW });
    const s = await opened(sim, doctor);
    expect(s.expiresAt).toBe('2026-12-02T11:00:00.000Z');
    expect(s.roles.map(inailRoleLabel)).toEqual([
      'regione REGIONE SIMULATA · ASL SIMULATA · convenzionato con il Servizio sanitario',
      'regione REGIONE SIMULATA · non convenzionato',
    ]);
    const role = encodeInailRole({ reg: '041', asl: '101|', str: '', pos: 'N' });
    expect(inailRoleLabel(decodeInailRole(role)!)).toBe('regione 041 · 101| · non convenzionato');
    expect(decodeInailRole('non è base64 di un profilo')).toBeNull();
  });

  it('invio accettato: protocollo, identificativo dell’INAIL, sede, data dell’invio', async () => {
    const sim = new SimulatedInailCmi({ now: () => NOW });
    const s = await opened(sim, doctor);
    const r = await sim.send({
      voucher: s.voucher,
      tracking: tracking(doctor, s.roles[0]!.value),
      request: cmiRequestOf(c),
    });
    expect(r).toMatchObject({
      outcome: 'accepted',
      response: {
        idEsterno: '1',
        protocollo: 'E.INAIL.99999.02/12/2026.0000001',
        sedeInail: '99999-SEDE SIMULATA',
        dataInvio: '02/12/2026',
        dataEvento: '01/12/2026',
        errors: [],
        warnings: [],
      },
    });
    expect(sim.received).toHaveLength(1);
    expect(sim.received[0]!.tracking).toMatchObject({
      sub: doctor,
      operation: 'Invio Certificato CMI',
    });
  });

  it('gli errori del servizio, con i codici della codifica ufficiale', async () => {
    const sim = new SimulatedInailCmi({ now: () => NOW });
    const s = await opened(sim, doctor);
    const role = s.roles[0]!.value;
    await sim.send({
      voucher: s.voucher,
      tracking: tracking(doctor, role),
      request: cmiRequestOf(c),
    });
    // Lo stesso identificativo una seconda volta: non acquisito.
    const dup = await sim.send({
      voucher: s.voucher,
      tracking: tracking(doctor, role),
      request: cmiRequestOf(c),
    });
    expect(dup).toMatchObject({
      outcome: 'rejected',
      response: { protocollo: null, errors: ['E0001300039'] },
    });
    // Il medico del certificato non è chi invia; un campo obbligatorio manca.
    const other = cmiRequestOf(minimalInjury({ identifier: '2' }));
    other.medico.codiceFiscaleMedCert = 'XXXXXX00X00X000X';
    other.datiSanitari.diagnosi = '';
    const ko = await sim.send({
      voucher: s.voucher,
      tracking: tracking(doctor, role),
      request: other,
    });
    expect(ko.outcome).toBe('rejected');
    const errors = ko.outcome === 'rejected' ? ko.response.errors : [];
    expect(errors).toEqual(['E0600720001', 'E1201220003']);
    expect(errors.map((e) => decodeInailMessage(e).text)).toEqual([
      'DATI SANITARI, DIAGNOSI: Mancante',
      'MEDICO CERTIFICATORE, CODICE FISCALE MEDICO: inesistente o non congruente o non presente in archivio',
    ]);
  });

  it('l’avviso sull’età: arriva con il certificato accettato', async () => {
    const sim = new SimulatedInailCmi({ now: () => NOW });
    const s = await opened(sim, doctor);
    const old = minimalInjury({ identifier: '3' });
    old.worker.birthDate = '1940-01-01';
    const r = await sim.send({
      voucher: s.voucher,
      tracking: tracking(doctor, s.roles[0]!.value),
      request: cmiRequestOf(old),
    });
    expect(r).toMatchObject({ outcome: 'accepted', response: { warnings: ['W0100050140'] } });
  });

  it('voucher scaduto o revocato, profilo non del medico: 401 e 403', async () => {
    let now = NOW;
    const sim = new SimulatedInailCmi({ now: () => now });
    const s = await opened(sim, doctor);
    const foreign = encodeInailRole({ reg: '000|ALTRA', asl: '', str: '', pos: 'C' });
    expect(
      await sim.send({
        voucher: s.voucher,
        tracking: tracking(doctor, foreign),
        request: cmiRequestOf(c),
      }),
    ).toMatchObject({ outcome: 'auth', status: 403 });
    now = new Date(NOW.getTime() + 61 * 60_000);
    expect(
      await sim.send({
        voucher: s.voucher,
        tracking: tracking(doctor, s.roles[0]!.value),
        request: cmiRequestOf(c),
      }),
    ).toMatchObject({ outcome: 'auth', status: 401 });
    now = NOW;
    const t = await opened(sim, doctor);
    expect(await sim.revoke({ voucher: t.voucher, tokenTs: t.tokenTs })).toMatchObject({
      outcome: 'revoked',
    });
    expect(
      await sim.send({
        voucher: t.voucher,
        tracking: tracking(doctor, t.roles[0]!.value),
        request: cmiRequestOf(c),
      }),
    ).toMatchObject({ outcome: 'auth', status: 401 });
  });

  it('rete assente e nessuna risposta in tempo', async () => {
    let next: 'unreachable' | 'timeout' = 'unreachable';
    const sim = new SimulatedInailCmi({ now: () => NOW, decide: () => next });
    const s = await opened(sim, doctor);
    const send = () =>
      sim.send({
        voucher: s.voucher,
        tracking: tracking(doctor, s.roles[0]!.value),
        request: cmiRequestOf(c),
      });
    expect((await send()).outcome).toBe('unreachable');
    next = 'timeout';
    expect((await send()).outcome).toBe('timeout');
    expect(sim.received).toEqual([]);
  });

  it('risposta persa: il certificato arriva, e il secondo invio è un duplicato', async () => {
    let next: 'lost' | null = 'lost';
    const sim = new SimulatedInailCmi({ now: () => NOW, decide: () => next });
    const s = await opened(sim, doctor);
    const send = () =>
      sim.send({
        voucher: s.voucher,
        tracking: tracking(doctor, s.roles[0]!.value),
        request: cmiRequestOf(c),
      });
    // Per il programma è nessuna risposta in tempo; l'INAIL il certificato ce l'ha.
    expect((await send()).outcome).toBe('timeout');
    expect(sim.received).toHaveLength(1);
    next = null;
    const again = await send();
    expect(again).toMatchObject({
      outcome: 'rejected',
      response: { errors: [INAIL_DUPLICATE_CERTIFICATE] },
    });
    expect(decodeInailMessage(INAIL_DUPLICATE_CERTIFICATE).text).toBe(
      'GENERALE, IDENTIFICATIVO ESTERNO ASSEGNATO DALLA STRUTTURA: Certificato duplicato',
    );
  });
});
