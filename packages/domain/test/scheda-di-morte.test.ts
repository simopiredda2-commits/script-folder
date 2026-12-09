import { describe, expect, it } from 'vitest';
import {
  checkDeathCertificate,
  deathCertificateTransition,
  deathDeclarationDeadline,
  deathDeclarationState,
  deathFormFor,
  type DeathCause,
  type DeathCertificateInput,
} from '../src/death-certificate';

/**
 * Scheda di morte dell'ISTAT (D430): il modello dalla data di nascita e del decesso, i campi della
 * parte A, le righe della sequenza con il tempo, i quesiti da 5 a 9, il termine di 24 ore e il
 * ciclo bozza, consegnata, scartata. Persone inventate, in comuni immaginari.
 */
const NOW = new Date('2026-12-09T10:00:00Z');

const row = (text: string | null, duration: number | null, unit: DeathCause['unit']) => ({
  text,
  duration,
  unit,
});
const empty = () => row(null, null, null);

function scheda(over: Partial<DeathCertificateInput> = {}): DeathCertificateInput {
  return {
    deceased: { lastName: 'Verdi', firstName: 'Marta', sex: 'F', birthDate: '1940-05-12' },
    deathDate: '2026-12-08',
    ascertainedAt: '2026-12-08T20:30:00Z',
    infantAge: { value: null, unit: null },
    place: {
      code: '1',
      other: null,
      municipality: 'Comune Uno',
      province: 'XX',
      aslCode: '301',
    },
    diagnosticCheck: false,
    pregnancy: null,
    infant: { birthWeightGrams: null, gestationalWeeks: null, parity: null, motherAge: null },
    sequence: [
      row('Malattia di prova iniziale', 3, 'anni'),
      row('Complicazione di prova', 1, 'anni'),
      row('Causa terminale di prova', 10, 'giorni'),
      empty(),
    ],
    contributing: [row('Altro stato di prova', 10, 'anni'), empty(), empty()],
    injury: {
      present: false,
      event: null,
      manner: null,
      atWork: null,
      transport: null,
      vehicle: null,
      role: null,
      accidentType: null,
      counterpart: null,
      date: null,
      time: null,
      placeCode: null,
      placeOther: null,
    },
    doctor: {
      lastName: 'Rossi',
      firstName: 'Anna',
      role: '1',
      phone: '0110000000',
      date: '2026-12-09',
    },
    ...over,
  };
}

/** Un bambino morto nel primo anno: D4bis, con il quesito 3 del neonato. */
function infant(over: Partial<DeathCertificateInput> = {}): DeathCertificateInput {
  const base = scheda();
  return scheda({
    deceased: { ...base.deceased, firstName: 'Luca', sex: 'M', birthDate: '2026-11-13' },
    infantAge: { value: 25, unit: 'giorni' },
    infant: { birthWeightGrams: 3350, gestationalWeeks: 40, parity: 2, motherAge: 33 },
    sequence: [
      row('Malattia di prova', 25, 'giorni'),
      row('Infezione di prova', 7, 'giorni'),
      empty(),
      empty(),
    ],
    contributing: [empty(), empty(), empty()],
    ...over,
  });
}

const fields = (c: DeathCertificateInput, now = NOW, registryDeathDate?: string | null) =>
  checkDeathCertificate(c, { now, registryDeathDate }).problems.map((p) => p.field);
const warned = (c: DeathCertificateInput, now = NOW, registryDeathDate?: string | null) =>
  checkDeathCertificate(c, { now, registryDeathDate }).warnings.map((p) => p.field);

describe('modello (D430)', () => {
  it('D4bis se nel giorno del decesso non aveva compiuto un anno, D4 dal primo compleanno', () => {
    expect(deathFormFor('2025-12-10', '2026-12-09')).toBe('D4bis');
    expect(deathFormFor('2025-12-10', '2026-12-10')).toBe('D4');
    expect(deathFormFor('2024-02-29', '2025-02-28')).toBe('D4bis');
    expect(deathFormFor('2024-02-29', '2025-03-01')).toBe('D4');
    expect(deathFormFor('1940-05-12', '2026-12-08')).toBe('D4');
  });

  it('una scheda D4 completa non ha problemi né avvisi, con gli anni compiuti', () => {
    const r = checkDeathCertificate(scheda(), { now: NOW, registryDeathDate: '2026-12-08' });
    expect(r.problems).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.form).toBe('D4');
    expect(r.ageYears).toBe(86);
  });

  it('una scheda D4bis completa non ha problemi né avvisi', () => {
    const r = checkDeathCertificate(infant(), { now: NOW });
    expect(r.problems).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.form).toBe('D4bis');
    expect(r.ageYears).toBeNull();
  });
});

describe('parte A: persona, decesso, luogo (D430)', () => {
  it('i dati della persona e il decesso sono obbligatori', () => {
    const f = fields(
      scheda({
        deceased: { lastName: ' ', firstName: null, sex: null, birthDate: null },
        deathDate: null,
        ascertainedAt: null,
      }),
    );
    for (const k of [
      'deceduto.cognome',
      'deceduto.nome',
      'deceduto.sesso',
      'deceduto.nascita',
      'decesso.data',
      'decesso.accertamento',
      'modello',
    ])
      expect(f, k).toContain(k);
  });

  it('il decesso non dopo oggi né prima della nascita; il 30 febbraio non esiste', () => {
    expect(fields(scheda({ deathDate: '2026-12-10' }))).toContain('decesso.data');
    expect(fields(scheda({ deathDate: '1939-01-01' }))).toContain('decesso.data');
    expect(fields(scheda({ deathDate: '2026-02-30' }))).toContain('decesso.data');
  });

  it('le date non prima del 1900; un carattere non ammesso nei testi è un problema', () => {
    const problems = (c: DeathCertificateInput) => checkDeathCertificate(c, { now: NOW }).problems;
    const old = scheda({
      deceased: { ...scheda().deceased, birthDate: '1899-12-31' },
      deathDate: '1899-12-31',
    });
    expect(problems(old)).toEqual(
      expect.arrayContaining([
        { field: 'deceduto.nascita', message: 'Data di nascita: non prima del 01/01/1900' },
        { field: 'decesso.data', message: 'Data del decesso: non prima del 01/01/1900' },
      ]),
    );
    const place = scheda().place;
    expect(problems(scheda({ place: { ...place, municipality: 'Comune\u0001' } }))).toContainEqual({
      field: 'luogo.comune',
      message: 'Il comune del decesso: contiene un carattere non ammesso',
    });
  });

  it('l’accertamento: non dopo adesso, non prima del giorno del decesso', () => {
    expect(fields(scheda({ ascertainedAt: '2026-12-09T10:05:00Z' }))).toContain(
      'decesso.accertamento',
    );
    expect(fields(scheda({ ascertainedAt: '2026-12-09T10:00:30Z' }))).not.toContain(
      'decesso.accertamento',
    );
    expect(fields(scheda({ ascertainedAt: '2026-12-07T20:00:00Z' }))).toContain(
      'decesso.accertamento',
    );
    expect(fields(scheda({ ascertainedAt: 'ieri sera' }))).toContain('decesso.accertamento');
  });

  it('24 ore dall’accertamento: il termine, e l’avviso quando è passato', () => {
    expect(deathDeclarationDeadline('2026-12-08T09:00:00Z')).toBe('2026-12-09T09:00:00.000Z');
    expect(deathDeclarationDeadline(null)).toBeNull();
    expect(deathDeclarationState('2026-12-09T09:00:00.000Z', NOW)).toBe('late');
    expect(deathDeclarationState('2026-12-09T10:00:00.000Z', NOW)).toBe('in_time');
    expect(deathDeclarationState(null, NOW)).toBe('unknown');
    expect(warned(scheda({ ascertainedAt: '2026-12-08T09:59:00Z' }))).toContain(
      'decesso.accertamento',
    );
    expect(warned(scheda({ ascertainedAt: '2026-12-08T10:00:00Z' }))).not.toContain(
      'decesso.accertamento',
    );
  });

  it('una data del decesso diversa dall’anagrafica è un avviso', () => {
    expect(warned(scheda(), NOW, '2026-12-07')).toContain('decesso.data');
    expect(warned(scheda(), NOW, null)).not.toContain('decesso.data');
  });

  it('quesito 1: luogo del modello, altro con il testo, comune, sigla della provincia, ASL di tre cifre', () => {
    const base = scheda().place;
    expect(fields(scheda({ place: { ...base, code: null } }))).toContain('luogo.codice');
    expect(fields(scheda({ place: { ...base, code: '6' } }))).toContain('luogo.codice');
    expect(fields(infant({ place: { ...base, code: '3' } }))).toContain('luogo.codice');
    expect(fields(infant({ place: { ...base, code: '5' } }))).toContain('luogo.codice');
    expect(fields(scheda({ place: { ...base, code: '3' } }))).not.toContain('luogo.codice');
    expect(fields(scheda({ place: { ...base, code: '9' } }))).toContain('luogo.altro');
    expect(fields(scheda({ place: { ...base, code: '9', other: 'Strada' } }))).not.toContain(
      'luogo.altro',
    );
    expect(fields(scheda({ place: { ...base, municipality: '' } }))).toContain('luogo.comune');
    expect(fields(scheda({ place: { ...base, province: 'Xx1' } }))).toContain('luogo.provincia');
    expect(fields(scheda({ place: { ...base, province: null } }))).toContain('luogo.provincia');
    expect(fields(scheda({ place: { ...base, aslCode: '30' } }))).toContain('luogo.asl');
    expect(fields(scheda({ place: { ...base, aslCode: null } }))).toContain('luogo.asl');
  });

  it('quesito 2: il riscontro diagnostico si dice sempre', () => {
    expect(fields(scheda({ diagnosticCheck: null }))).toContain('riscontro');
    expect(fields(scheda({ diagnosticCheck: true }))).not.toContain('riscontro');
  });

  it('quesito 3 del D4: solo per le decedute, con le risposte del modello; vuoto si può', () => {
    expect(fields(scheda({ pregnancy: '5' }))).not.toContain('gravidanza');
    expect(fields(scheda({ pregnancy: null }))).not.toContain('gravidanza');
    expect(fields(scheda({ pregnancy: '6' }))).toContain('gravidanza');
    const male = scheda().deceased;
    expect(fields(scheda({ deceased: { ...male, sex: 'M' }, pregnancy: '1' }))).toContain(
      'gravidanza',
    );
    expect(fields(infant({ pregnancy: '1' }))).toContain('gravidanza');
  });
});

describe('D4bis: età e quesito 3 (D430)', () => {
  it('età con l’unità: obbligatoria, nei limiti delle istruzioni', () => {
    expect(fields(infant({ infantAge: { value: null, unit: null } }))).toEqual(
      expect.arrayContaining(['eta.unita', 'eta.valore']),
    );
    expect(fields(infant({ infantAge: { value: 24, unit: 'ore' } }))).toContain('eta.valore');
    expect(fields(infant({ infantAge: { value: 30, unit: 'giorni' } }))).toContain('eta.valore');
    expect(fields(infant({ infantAge: { value: 12, unit: 'mesi' } }))).toContain('eta.valore');
    expect(fields(infant({ infantAge: { value: 2.5, unit: 'giorni' } }))).toContain('eta.valore');
  });

  it('un’età lontana dalle date è un avviso; il giorno di confine no', () => {
    expect(warned(infant({ infantAge: { value: 10, unit: 'giorni' } }))).toContain('eta.valore');
    expect(warned(infant({ infantAge: { value: 24, unit: 'giorni' } }))).not.toContain(
      'eta.valore',
    );
    expect(warned(infant({ infantAge: { value: 5, unit: 'ore' } }))).toContain('eta.valore');
    const born = infant().deceased;
    const today = { ...born, birthDate: '2026-12-08' };
    expect(warned(infant({ deceased: today, infantAge: { value: 5, unit: 'ore' } }))).not.toContain(
      'eta.valore',
    );
    const months = { ...born, birthDate: '2026-03-08' };
    expect(
      warned(infant({ deceased: months, infantAge: { value: 9, unit: 'mesi' } })),
    ).not.toContain('eta.valore');
    expect(warned(infant({ deceased: months, infantAge: { value: 7, unit: 'mesi' } }))).toContain(
      'eta.valore',
    );
  });

  it('peso, settimane, parità ed età della madre: obbligatori, numeri interi nelle caselle', () => {
    const none = { birthWeightGrams: null, gestationalWeeks: null, parity: null, motherAge: null };
    expect(fields(infant({ infant: none }))).toEqual(
      expect.arrayContaining([
        'neonato.peso',
        'neonato.settimane',
        'neonato.parita',
        'neonato.madre',
      ]),
    );
    const base = infant().infant;
    expect(fields(infant({ infant: { ...base, birthWeightGrams: 10000 } }))).toContain(
      'neonato.peso',
    );
    expect(fields(infant({ infant: { ...base, gestationalWeeks: 0 } }))).toContain(
      'neonato.settimane',
    );
    expect(fields(infant({ infant: { ...base, parity: 0 } }))).not.toContain('neonato.parita');
    expect(fields(infant({ infant: { ...base, parity: -1 } }))).toContain('neonato.parita');
    expect(fields(infant({ infant: { ...base, motherAge: 100 } }))).toContain('neonato.madre');
  });
});

describe('quesito 4: le cause (D430)', () => {
  it('la causa iniziale (riga 1) è obbligatoria', () => {
    expect(fields(scheda({ sequence: [empty(), empty(), empty(), empty()] }))).toContain(
      'parteI.1.causa',
    );
  });

  it('le righe si compilano di seguito, dalla 1', () => {
    const f = fields(
      scheda({
        sequence: [row('Causa di prova', 2, 'anni'), empty(), row('Altra', 1, 'mesi'), empty()],
      }),
    );
    expect(f).toContain('parteI.3.causa');
  });

  it('ogni riga ha il tempo, anche 0 giorni come negli esempi dell’ISTAT', () => {
    const missing = fields(
      scheda({ sequence: [row('Causa di prova', null, null), empty(), empty(), empty()] }),
    );
    expect(missing).toContain('parteI.1.tempo');
    const zero = fields(
      scheda({
        sequence: [row('Causa di prova', 1, 'giorni'), row('Altra', 0, 'giorni'), empty(), empty()],
      }),
    );
    expect(zero).toEqual([]);
    expect(
      fields(scheda({ sequence: [row('Causa', 100, 'anni'), empty(), empty(), empty()] })),
    ).toContain('parteI.1.tempo');
    expect(
      fields(scheda({ sequence: [row('Causa', 1.5, 'anni'), empty(), empty(), empty()] })),
    ).toContain('parteI.1.tempo');
  });

  it('il tempo manca anche senza il numero o senza l’unità', () => {
    const missing =
      'Parte I, riga 1: manca il tempo fra l’insorgenza e la morte (anche approssimativo)';
    for (const r of [row('Causa', null, null), row('Causa', 3, null), row('Causa', null, 'anni')])
      expect(
        checkDeathCertificate(scheda({ sequence: [r, empty(), empty(), empty()] }), { now: NOW })
          .problems,
      ).toContainEqual({ field: 'parteI.1.tempo', message: missing });
  });

  it('parte I: al massimo quattro righe', () => {
    const four = [
      row('Uno', 4, 'anni'),
      row('Due', 3, 'anni'),
      row('Tre', 2, 'anni'),
      row('Quattro', 1, 'anni'),
    ];
    expect(fields(scheda({ sequence: four }))).toEqual([]);
    expect(fields(scheda({ sequence: [...four, row('Cinque', 1, 'giorni')] }))).toContain('parteI');
  });

  it('il tempo nelle unità del modello: anni no nel D4bis, ore no nel D4', () => {
    expect(
      fields(scheda({ sequence: [row('Causa', 5, 'ore'), empty(), empty(), empty()] })),
    ).toContain('parteI.1.tempo');
    expect(
      fields(infant({ sequence: [row('Causa', 1, 'anni'), empty(), empty(), empty()] })),
    ).toContain('parteI.1.tempo');
    expect(
      fields(infant({ sequence: [row('Causa', 5, 'ore'), empty(), empty(), empty()] })),
    ).not.toContain('parteI.1.tempo');
  });

  it('il tempo senza la causa è un problema', () => {
    expect(fields(scheda({ contributing: [row(null, 2, 'anni'), empty(), empty()] }))).toContain(
      'parteII.1.causa',
    );
  });

  it('durate dalla più remota alla più recente: altrimenti un avviso', () => {
    const w = warned(
      scheda({
        sequence: [row('Causa iniziale', 10, 'giorni'), row('Altra', 1, 'anni'), empty(), empty()],
      }),
    );
    expect(w).toContain('parteI.2.tempo');
    expect(warned(scheda())).not.toContain('parteI.2.tempo');
  });

  it('parte II: al massimo tre righe, ognuna con il tempo', () => {
    const three = [row('Uno', 1, 'anni'), row('Due', 2, 'anni'), row('Tre', 3, 'anni')];
    expect(fields(scheda({ contributing: three }))).toEqual([]);
    expect(fields(scheda({ contributing: [...three, row('Quattro', 4, 'anni')] }))).toContain(
      'parteII',
    );
    expect(fields(scheda({ contributing: [row('Uno', null, null)] }))).toContain('parteII.1.tempo');
  });

  it('un carattere non ammesso nella causa è un problema', () => {
    expect(
      fields(scheda({ sequence: [row('Causa\u0001', 1, 'anni'), empty(), empty(), empty()] })),
    ).toContain('parteI.1.causa');
  });
});

describe('quesiti da 5 a 9: traumatismo o avvelenamento (D430)', () => {
  const trauma = (over: Partial<DeathCertificateInput['injury']> = {}) => ({
    present: true,
    event: 'Scivolava su superficie ghiacciata',
    manner: '1',
    atWork: false,
    transport: false,
    vehicle: null,
    role: null,
    accidentType: null,
    counterpart: null,
    date: '2026-12-07',
    time: '18:30',
    placeCode: '8',
    placeOther: null,
    ...over,
  });

  it('si dice sempre se c’è un traumatismo o un avvelenamento', () => {
    const base = scheda().injury;
    expect(fields(scheda({ injury: { ...base, present: null } }))).toContain('trauma');
  });

  it('un traumatismo completo non ha problemi', () => {
    expect(fields(scheda({ injury: trauma() }))).toEqual([]);
  });

  it('5, 6, 7, 8 e 9 sono obbligatori; l’orario mancante è un avviso', () => {
    const f = fields(
      scheda({
        injury: trauma({
          event: null,
          manner: null,
          atWork: null,
          transport: null,
          date: null,
          time: null,
          placeCode: null,
        }),
      }),
    );
    for (const k of [
      'trauma.evento',
      'trauma.modalita',
      'trauma.trasporto',
      'trauma.data',
      'trauma.luogo',
    ])
      expect(f, k).toContain(k);
    expect(warned(scheda({ injury: trauma({ time: null }) }))).toContain('trauma.ora');
    expect(fields(scheda({ injury: trauma({ time: '25:00' }) }))).toContain('trauma.ora');
  });

  it('6.1 nel D4 se accidentale; il suicidio non è nel D4bis', () => {
    expect(fields(scheda({ injury: trauma({ atWork: null }) }))).toContain('trauma.lavoro');
    expect(fields(scheda({ injury: trauma({ manner: '3', atWork: null }) }))).not.toContain(
      'trauma.lavoro',
    );
    expect(fields(infant({ injury: trauma({ atWork: null }) }))).not.toContain('trauma.lavoro');
    expect(fields(infant({ injury: trauma({ manner: '2' }) }))).toContain('trauma.modalita');
    expect(fields(scheda({ injury: trauma({ manner: '2' }) }))).not.toContain('trauma.modalita');
  });

  it('incidente da trasporto: 7.1, 7.2 e 7.3 obbligatori, il ruolo del modello', () => {
    const f = fields(scheda({ injury: trauma({ transport: true }) }));
    for (const k of ['trauma.mezzo', 'trauma.ruolo', 'trauma.tipo']) expect(f, k).toContain(k);
    const car = trauma({
      transport: true,
      vehicle: 'Automobile',
      role: '2',
      accidentType: 'Scontro',
      counterpart: 'Muro',
      placeCode: '5',
    });
    expect(fields(scheda({ injury: car }))).toEqual([]);
    expect(fields(scheda({ injury: { ...car, counterpart: 'Muro\u0001' } }))).toContain(
      'trauma.oggetto',
    );
    expect(fields(infant({ injury: car }))).toContain('trauma.ruolo');
    expect(fields(infant({ injury: { ...car, role: '1' } }))).not.toContain('trauma.ruolo');
  });

  it('la data dell’evento fra la nascita e il decesso; altri luoghi con il testo', () => {
    expect(fields(scheda({ injury: trauma({ date: '2026-12-09' }) }))).toContain('trauma.data');
    expect(fields(infant({ injury: trauma({ date: '2026-11-01' }) }))).toContain('trauma.data');
    expect(fields(scheda({ injury: trauma({ placeCode: '9' }) }))).toContain('trauma.luogoAltro');
    expect(fields(scheda({ injury: trauma({ placeCode: '10' }) }))).toContain('trauma.luogo');
  });
});

describe('chi compila (D430)', () => {
  it('nome, qualifica e data; il telefono mancante è un avviso', () => {
    const f = fields(
      scheda({ doctor: { lastName: null, firstName: ' ', role: null, phone: null, date: null } }),
    );
    for (const k of ['medico.cognome', 'medico.nome', 'medico.qualifica', 'medico.data'])
      expect(f, k).toContain(k);
    expect(warned(scheda({ doctor: { ...scheda().doctor, phone: '' } }))).toContain(
      'medico.telefono',
    );
    expect(fields(scheda({ doctor: { ...scheda().doctor, role: '6' } }))).toContain(
      'medico.qualifica',
    );
  });

  it('la data della scheda non dopo oggi né prima del decesso', () => {
    const doc = scheda().doctor;
    expect(fields(scheda({ doctor: { ...doc, date: '2026-12-10' } }))).toContain('medico.data');
    expect(fields(scheda({ doctor: { ...doc, date: '2026-12-07' } }))).toContain('medico.data');
  });
});

describe('ciclo della scheda (D430)', () => {
  it('bozza: si corregge, si consegna, si scarta; non si comunica all’ASL', () => {
    expect(deathCertificateTransition('draft', 'edit')).toEqual({ ok: true, to: 'draft' });
    expect(deathCertificateTransition('draft', 'record_delivery')).toEqual({
      ok: true,
      to: 'delivered',
    });
    expect(deathCertificateTransition('draft', 'discard')).toEqual({ ok: true, to: 'discarded' });
    expect(deathCertificateTransition('draft', 'notify_asl').ok).toBe(false);
  });

  it('consegnata: solo le comunicazioni all’ASL; scartata: niente', () => {
    expect(deathCertificateTransition('delivered', 'notify_asl')).toEqual({
      ok: true,
      to: 'delivered',
    });
    for (const e of ['edit', 'record_delivery', 'discard'] as const) {
      expect(deathCertificateTransition('delivered', e).ok, e).toBe(false);
      expect(deathCertificateTransition('discarded', e).ok, e).toBe(false);
    }
    expect(deathCertificateTransition('discarded', 'notify_asl').ok).toBe(false);
  });
});
