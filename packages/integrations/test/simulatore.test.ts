import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SimulatedGateway,
  SimulatedSecondFactor,
  SimulatedSickLeaveGateway,
  systemFor,
  type PrescriptionMessage,
  type ServiceAuth,
} from '../src';

/**
 * Credenziali inventate: i simulatori ne controllano solo la forma. Il codice del gestionale lo
 * vogliono alcuni servizi della regione (D266): qui c'è, e il simulatore nazionale non lo guarda.
 */
const auth: ServiceAuth = {
  username: 'utente-di-prova',
  password: 'parola-di-prova',
  pin: '1234',
  software: 'MIOAPPLICATIVO_301',
};

const message = (localId = 'r1'): PrescriptionMessage => ({
  localId,
  kind: 'pharma_ssn',
  patientFiscalCode: 'RTOLNI50C54X101X',
  doctor: { userId: 'u1', name: 'Dott.ssa di prova' },
  lines: [{ drugName: 'Farmaco di prova', quantity: 1 }],
  compiledAt: '2026-11-18',
});

describe('simulatore nazionale delle ricette (servizio della regione e Sistema TS, D300)', () => {
  it('per difetto accetta e dà numeri di ricetta di fantasia, uno diverso per ricetta', async () => {
    const sar = new SimulatedGateway('regional');
    const a = await sar.send(message('a'), auth);
    const b = await sar.send(message('b'), auth);
    expect(a.outcome).toBe('accepted');
    if (a.outcome === 'accepted' && b.outcome === 'accepted') {
      expect(a.nre).toMatch(/^SIMR\d{12}$/);
      expect(a.nre).not.toBe(b.nre);
    }
    expect(sar.received.map((m) => m.localId)).toEqual(['a', 'b']);
  });

  it.each(['rejected', 'unreachable', 'timeout'] as const)(
    'simula l’esito «%s»',
    async (outcome) => {
      const sar = new SimulatedGateway('regional', { decide: () => outcome });
      const r = await sar.send(message(), auth);
      expect(r.outcome).toBe(outcome);
      if (r.outcome === 'rejected') expect(r.message).toMatch(/rifiutata/);
    },
  );

  it('non sostituibile senza il codice della motivazione: rifiutata, come dal SAC (D273)', async () => {
    const sar = new SimulatedGateway('regional');
    const line = {
      drugName: 'Farmaco di prova',
      drugAic: '099998011',
      quantity: 1,
      notSubstitutable: true,
    };
    await expect(sar.send({ ...message('a'), lines: [line] }, auth)).resolves.toMatchObject({
      outcome: 'rejected',
      code: 'SIM-MOTIVAZIONE',
    });
    await expect(
      sar.send({ ...message('b'), lines: [{ ...line, notSubstitutableCode: '1' }] }, auth),
    ).resolves.toMatchObject({ outcome: 'accepted' });
  });

  it('annulla solo ricette che ha emesso, una volta', async () => {
    const sar = new SimulatedGateway('regional');
    const r = await sar.send(message(), auth);
    if (r.outcome !== 'accepted') throw new Error('atteso accettato');
    const doctor = message().doctor;
    expect((await sar.cancel({ nre: r.nre, reason: 'prova', doctor }, auth)).outcome).toBe(
      'accepted',
    );
    expect((await sar.cancel({ nre: r.nre, reason: 'prova', doctor }, auth)).outcome).toBe(
      'rejected',
    );
    expect((await sar.cancel({ nre: 'SIMR999', reason: 'prova', doctor }, auth)).outcome).toBe(
      'rejected',
    );
  });

  it('la ricetta bianca va al Sistema TS, le altre al servizio della regione', () => {
    expect(systemFor('white')).toBe('sistema_ts');
    for (const k of ['pharma_ssn', 'specialist_ssn', 'devices'] as const)
      expect(systemFor(k)).toBe('regional');
  });
});

describe('nessuna chiamata a servizi reali (regola 7)', () => {
  it('il codice delle integrazioni non contiene indirizzi di rete né richieste HTTP', () => {
    const dir = join(import.meta.dirname, '..', 'src');
    // Spazi dei nomi XML: identificativi dei messaggi, non indirizzi da chiamare. Le integrazioni
    // dei pacchetti regionali hanno la loro prova (`packages/regions/test/regola-7.test.ts`).
    const XML_NAMESPACES = [
      'http://purl.oclc.org/dsdl/schematron',
      'http://www.w3.org/2001/XMLSchema-instance',
    ];
    // Ready! (D451, D456): l'app dello studio, collegata fra i server dal progetto approvato
    // (D449). Il client chiama solo l'indirizzo che danno i titolari dello studio, senza indirizzi
    // scritti nel codice; il simulatore è un servizio sul computer stesso, che riceve e non chiama.
    // Nelle prove e nella dimostrazione nessuna chiamata esce dal computer.
    const READY_CLIENT = join('ready', 'client.ts');
    const READY_SIMULATOR = join('ready', 'simulator.ts');
    const SIMULATOR_ADDRESSES = ['http://127.0.0.1:', 'http://simulatore'];
    const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) =>
      e.isFile(),
    );
    expect(files.map((e) => e.name)).toContain('schematron.ts');
    const names = files.map((e) => relative(dir, join(e.parentPath, e.name)));
    expect(names).toEqual(expect.arrayContaining([READY_CLIENT, READY_SIMULATOR]));
    for (const name of names) {
      let text = readFileSync(join(dir, name), 'utf8');
      for (const ns of XML_NAMESPACES) text = text.replaceAll(ns, '');
      if (name === READY_SIMULATOR) {
        for (const a of SIMULATOR_ADDRESSES) text = text.replaceAll(a, '');
        expect(text, name).toMatch(/\.listen\(0, '127\.0\.0\.1'/);
        expect(text, name).not.toMatch(/\.listen\((?!0, '127\.0\.0\.1')/);
        expect(text, name).not.toMatch(/\bfetch\b|node:https|from 'undici'|axios|\brequest\(/);
      } else if (name === READY_CLIENT) {
        expect(text, name).not.toMatch(/node:https?|from 'undici'|axios/);
      } else {
        expect(text, name).not.toMatch(/\bfetch\b|node:https?|from 'undici'|axios/);
      }
      expect(text, name).not.toMatch(/https?:\/\//);
    }
  });
});

describe('stato di erogazione (D70)', () => {
  const doctor = { userId: 'u1', name: 'Medico inventato' };
  it('per difetto non ancora presa in carico; annullata dopo l’annullamento; sconosciuta se l’NRE non c’è', async () => {
    const g = new SimulatedGateway('regional');
    const sent = await g.send(
      {
        localId: 'r1',
        kind: 'specialist_ssn',
        patientFiscalCode: 'XXXXXX00X00X000X',
        doctor,
        lines: [{ serviceDescription: 'Visita di prova', quantity: 1 }],
        compiledAt: '2026-11-18',
      },
      auth,
    );
    if (sent.outcome !== 'accepted') throw new Error('invio non accettato');
    expect(await g.status({ nre: sent.nre, doctor }, auth)).toMatchObject({
      outcome: 'ok',
      state: 'non_erogata',
    });
    await g.cancel({ nre: sent.nre, reason: 'prova', doctor }, auth);
    expect(await g.status({ nre: sent.nre, doctor }, auth)).toMatchObject({
      outcome: 'ok',
      state: 'annullata',
    });
    expect((await g.status({ nre: 'SCONOSCIUTO', doctor }, auth)).outcome).toBe('rejected');
  });

  it('nelle prove si sceglie lo stato, anche «non raggiungibile»', async () => {
    const g = new SimulatedGateway('regional', {
      decideStatus: (nre) => (nre === 'A' ? 'erogata' : 'unreachable'),
    });
    expect(await g.status({ nre: 'A', doctor }, auth)).toMatchObject({
      outcome: 'ok',
      state: 'erogata',
    });
    expect((await g.status({ nre: 'B', doctor }, auth)).outcome).toBe('unreachable');
  });
});

describe('credenziali e secondo fattore nei simulatori (D100–D102)', () => {
  it('senza utente, password o PIN il simulatore nazionale rifiuta, con parole sue', async () => {
    const sar = new SimulatedGateway('regional');
    expect(await sar.send(message(), { ...auth, password: '' })).toMatchObject({
      outcome: 'rejected',
      code: 'CREDENZIALI',
      message: 'Utente o password mancanti (simulato)',
      authProblem: 'credentials',
    });
    expect(await sar.send(message(), { ...auth, pin: '' })).toMatchObject({
      outcome: 'rejected',
      code: 'PIN',
      authProblem: 'credentials',
    });
    expect(sar.receivedAuth.at(-1)).toEqual({
      username: 'utente-di-prova',
      sessionId: null,
      bearer: false,
      software: 'MIOAPPLICATIVO_301',
    });
    expect(JSON.stringify(sar.receivedAuth)).not.toMatch(/parola-di-prova|1234/);
  });

  it('il codice arriva «per email», vale 8 ore, e uno nuovo annulla il precedente', async () => {
    let t = Date.parse('2026-11-18T08:00:00Z');
    const sf = new SimulatedSecondFactor('servizio_di_prova', { now: () => new Date(t) });
    const cf = 'MRCLNE70A41X001X';
    const first = await sf.requestCode({ auth, fiscalCode: cf });
    if (first.outcome !== 'sent' || !first.testCode) throw new Error('codice non inviato');
    expect(sf.outbox).toEqual([{ fiscalCode: cf, code: first.testCode }]);
    expect(await sf.check({ auth, fiscalCode: cf, sessionId: first.testCode })).toMatchObject({
      outcome: 'valid',
      validUntil: '2026-11-18T16:00:00.000Z',
    });
    expect((await sf.check({ auth, fiscalCode: 'ALTRO', sessionId: first.testCode })).outcome).toBe(
      'invalid',
    );
    const second = await sf.requestCode({ auth, fiscalCode: cf });
    if (second.outcome !== 'sent') throw new Error('codice non inviato');
    expect(sf.isValid(first.testCode)).toBe(false);
    expect(sf.isValid(second.testCode)).toBe(true);
    t += 8 * 3_600_000;
    expect(sf.isValid(second.testCode)).toBe(false);
  });

  it('il codice non si chiede senza credenziali, né con la password scaduta', async () => {
    const sf = new SimulatedSecondFactor('servizio_di_prova', {
      rejectCredentials: () => 'expired',
    });
    expect(
      await sf.requestCode({ auth: { ...auth, username: '' }, fiscalCode: 'X' }),
    ).toMatchObject({
      outcome: 'rejected',
      authProblem: 'credentials',
    });
    expect(await sf.requestCode({ auth, fiscalCode: 'X' })).toMatchObject({
      outcome: 'rejected',
      message: 'Password scaduta (simulato)',
    });
  });

  it('con il secondo fattore, il simulatore vuole un Id-Sessione valido a ogni chiamata', async () => {
    const sf = new SimulatedSecondFactor('servizio_di_prova');
    const sar = new SimulatedGateway('regional', { sessions: sf });
    expect(await sar.send(message(), auth)).toMatchObject({
      outcome: 'rejected',
      code: 'ID_SESSIONE',
      authProblem: 'session',
    });
    const r = await sf.requestCode({ auth, fiscalCode: 'CF' });
    if (r.outcome !== 'sent' || !r.testCode) throw new Error('codice non inviato');
    const ok = await sar.send(message(), { ...auth, sessionId: r.testCode });
    expect(ok.outcome).toBe('accepted');
    await sf.revoke({ auth, fiscalCode: 'CF', sessionId: r.testCode });
    if (ok.outcome !== 'accepted') throw new Error('invio non accettato');
    expect(
      (
        await sar.status(
          { nre: ok.nre, doctor: message().doctor },
          { ...auth, sessionId: r.testCode },
        )
      ).outcome,
    ).toBe('rejected');
  });

  it('il simulatore dei certificati vuole le credenziali del Sistema TS', async () => {
    const inps = new SimulatedSickLeaveGateway();
    const doctor = {
      userId: 'u1',
      name: 'Medico inventato',
      fiscalCode: 'CF',
      regionCode: '010',
      aslCode: '301',
    };
    expect(
      await inps.cancel({ protocol: 'SIM1', workerFiscalCode: 'W', doctor }, { ...auth, pin: '' }),
    ).toMatchObject({ outcome: 'rejected', code: 'PIN', authProblem: 'credentials' });
    expect(inps.receivedAuth).toEqual([{ operation: 'annullamento', username: 'utente-di-prova' }]);
  });

  it('il simulatore dei certificati scarta i codici di regione e ASL del medico non validi (221, 222)', async () => {
    const inps = new SimulatedSickLeaveGateway();
    const address = {
      street: 'Via Inventata',
      number: '1',
      postalCode: '00000',
      town: 'Comune',
      province: 'XX',
    };
    const sickLeave = (regionCode: string, aslCode: string) => ({
      localId: 'c1',
      doctor: { userId: 'u1', name: 'Medico inventato', fiscalCode: 'CF', regionCode, aslCode },
      workerFiscalCode: 'W',
      residence: address,
      sickness: {
        role: 'S' as const,
        releaseDate: '2026-12-01',
        startDate: '2026-12-01',
        endDate: '2026-12-03',
        visit: 'A' as const,
        type: 'I' as const,
        diagnosisNotes: 'Diagnosi inventata',
      },
    });
    expect(await inps.send(sickLeave('10', '301'), auth)).toMatchObject({
      outcome: 'rejected',
      code: '221',
    });
    expect(await inps.send(sickLeave('010', ''), auth)).toMatchObject({
      outcome: 'rejected',
      code: '222',
    });
    expect(await inps.send(sickLeave('010', '301'), auth)).toMatchObject({ outcome: 'accepted' });
  });
});
