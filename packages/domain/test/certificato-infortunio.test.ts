import { describe, expect, it } from 'vitest';
import {
  buildFiscalCode,
  checkWorkInjury,
  hasInvalidXmlCharacter,
  INAIL_ITALY,
  INAIL_PROTOCOL_PATTERN,
  WORK_INJURY_LIMITS,
  WORK_INJURY_PROGNOSIS_KINDS,
  WORK_INJURY_TYPE_LABELS,
  WORK_INJURY_TYPES,
  workInjuryDeadline,
  workInjuryDeadlineState,
  workInjuryIdentifier,
  workInjuryPrognosisDays,
  workInjuryTransition,
  type WorkInjuryInput,
} from '../src';

/**
 * Certificato medico di infortunio all'INAIL (D318): le regole dello schema 2.1 e del servizio per
 * i gestionali ripetute prima dell'invio. Medico e lavoratore inventati, nati in comuni che non
 * esistono (X001, X002: il codice fiscale non può essere di una persona vera, regola 1); codici di
 * comune e di ASL solo nel formato (sei cifre, due lettere e tre cifre).
 */
const doctorCf = buildFiscalCode({
  surname: 'Prova',
  name: 'Medica',
  birthDate: '1970-03-04',
  sex: 'F',
  placeCode: 'X002',
});
const workerCf = buildFiscalCode({
  surname: 'Inventato',
  name: 'Lavoratore',
  birthDate: '1985-07-09',
  sex: 'M',
  placeCode: 'X001',
});
const TODAY = '2026-12-02';

function valid(): WorkInjuryInput {
  return {
    identifier: '1',
    type: 'P',
    visitIstat: '000001',
    visitDate: TODAY,
    infectiousDisease: false,
    diagnosis: 'Distorsione della caviglia destra',
    objectiveExam: 'Tumefazione e dolore alla mobilizzazione',
    prognosis: { kind: 'normal', start: TODAY, end: '2026-12-09' },
    event: {
      date: '2026-12-01',
      time: '10:30',
      place: 'Magazzino',
      location: { nation: INAIL_ITALY, istatCode: '000001' },
      causes: 'Caduta da una scala durante lo scarico della merce',
      leftWorkDate: '2026-12-01',
      leftWorkTime: '11:00',
    },
    employer: { name: 'Azienda di prova' },
    doctor: { fiscalCode: doctorCf, lastName: 'Prova', firstName: 'Medica' },
    worker: {
      fiscalCode: workerCf,
      lastName: 'Inventato',
      firstName: 'Lavoratore',
      sex: 'M',
      birthDate: '1985-07-09',
      citizenship: INAIL_ITALY,
      birthPlace: { nation: INAIL_ITALY, istatCode: '000001' },
      email: 'lavoratore@example.invalid',
      residence: {
        street: 'Via delle Prove',
        number: '1',
        postalCode: '00000',
        place: { nation: INAIL_ITALY, istatCode: '000001' },
        asl: 'XX001',
      },
    },
  };
}

const fields = (c: WorkInjuryInput) => checkWorkInjury(c, { today: TODAY }).map((i) => i.field);

describe('Certificato di infortunio INAIL (D318)', () => {
  it('tre tipi, come lo schema 2.1: primo, continuativo, definitivo', () => {
    expect(WORK_INJURY_TYPES).toEqual(['P', 'C', 'D']);
    expect(WORK_INJURY_TYPE_LABELS.C).toBe('Continuativo');
  });

  it('un certificato completo non ha problemi', () => {
    expect(checkWorkInjury(valid(), { today: TODAY })).toEqual([]);
  });

  it('serve almeno un recapito del lavoratore fra telefono, cellulare, email e PEC', () => {
    const c = valid();
    c.worker.email = null;
    expect(fields(c)).toContain('Lavoratore.Recapiti');
    c.worker.mobile = { prefix: '39', number: '0000000000' };
    expect(fields(c)).toEqual([]);
    c.worker.mobile = { prefix: '0039', number: '0000000000' };
    expect(fields(c)).toContain(
      'Lavoratore.DomicilioLavoratore.RecapitiTelefonici.Cellulare.PrefissoInternazionale',
    );
    c.worker.mobile = null;
    c.worker.pec = 'lavoratore@pec.example.invalid';
    expect(fields(c)).toEqual([]);
  });

  it('la prognosi: periodo, assenza o riservata; nessuna solo con malattia infettiva o decesso', () => {
    const c = valid();
    c.prognosis = { kind: 'none' };
    expect(fields(c)).toContain('PrognosiNormale');
    c.infectiousDisease = true;
    c.event.leftWorkDate = null;
    c.event.leftWorkTime = null;
    expect(fields(c)).toEqual([]);
  });

  it('il periodo: inizio fra evento e visita, fine non prima dell’inizio', () => {
    const c = valid();
    c.prognosis = { kind: 'normal', start: '2026-12-03', end: '2026-12-09' };
    expect(fields(c)).toContain('PrognosiNormale.DataInizioPrognosi');
    c.prognosis = { kind: 'normal', start: '2026-11-30', end: '2026-12-09' };
    expect(fields(c)).toContain('PrognosiNormale.DataInizioPrognosi');
    c.prognosis = { kind: 'normal', start: TODAY, end: '2026-12-01' };
    expect(fields(c)).toContain('PrognosiNormale.DataFinePrognosi');
    c.prognosis = { kind: 'normal', start: TODAY, end: null };
    expect(fields(c)).toContain('PrognosiNormale.DataFinePrognosi');
  });

  it('un giorno che non esiste non è una data (D431)', () => {
    const c = valid();
    c.prognosis = { kind: 'normal', start: TODAY, end: '2027-02-29' };
    expect(checkWorkInjury(c, { today: TODAY })).toContainEqual({
      field: 'PrognosiNormale.DataFinePrognosi',
      message: expect.stringMatching(/: data non valida$/),
    });
  });

  it('con il decesso: niente assenza né prognosi riservata, la fine del periodo è il decesso', () => {
    const c = valid();
    c.deathDate = TODAY;
    c.prognosis = { kind: 'absent' };
    expect(fields(c)).toContain('AssenzaPrognosi');
    c.prognosis = { kind: 'reserved' };
    expect(fields(c)).toContain('PrognosiRiservata');
    c.prognosis = { kind: 'normal', start: TODAY, end: '2026-12-09' };
    expect(fields(c)).toContain('PrognosiNormale.DataFinePrognosi');
    c.prognosis = { kind: 'normal', start: TODAY, end: TODAY };
    c.judicialAutopsy = true;
    c.diagnosticFinding = true;
    c.objectiveExam = null;
    expect(fields(c)).toEqual([]);
    c.prognosis = { kind: 'none' };
    expect(fields(c)).toEqual([]);
  });

  it('autopsia e riscontro diagnostico solo con la data del decesso', () => {
    const c = valid();
    c.judicialAutopsy = true;
    c.diagnosticFinding = true;
    expect(fields(c)).toEqual(['AutopsiaGiudiziaria', 'RiscontroDiagnostico']);
  });

  it('l’esame obiettivo serve, tranne con decesso, malattia infettiva o prognosi riservata', () => {
    const c = valid();
    c.objectiveExam = '';
    expect(fields(c)).toContain('EsameObiettivo');
    c.prognosis = { kind: 'reserved', start: TODAY };
    expect(fields(c)).toEqual([]);
  });

  it('l’abbandono del lavoro non si scrive con la malattia infettiva o l’assenza di prognosi', () => {
    const c = valid();
    c.prognosis = { kind: 'absent' };
    expect(fields(c)).toContain('Evento.DataAbbandonoLavoro');
    c.event.leftWorkDate = null;
    c.event.leftWorkTime = null;
    expect(fields(c)).toEqual([]);
    const d = valid();
    d.event.leftWorkDate = '2026-11-30';
    expect(fields(d)).toContain('Evento.DataAbbandonoLavoro');
  });

  it('il ricovero vuole la struttura', () => {
    const c = valid();
    c.hospitalized = true;
    expect(fields(c)).toContain('StrutturaRicovero');
    c.hospital = 'Ospedale di prova';
    expect(fields(c)).toEqual([]);
  });

  it('in Italia la residenza vuole comune, CAP e ASL; all’estero niente CAP né ASL e il domicilio in Italia', () => {
    const c = valid();
    c.worker.residence.asl = null;
    c.worker.residence.postalCode = '0000';
    expect(fields(c)).toEqual([
      'Lavoratore.ResidenzaLavoratore.ASL',
      'Lavoratore.ResidenzaLavoratore.Cap',
    ]);
    const abroad = valid();
    abroad.worker.residence = {
      street: 'Rue des Essais',
      number: '2',
      postalCode: '00000',
      asl: 'XX001',
      place: { nation: 'Z999', istatCode: '000001' },
    };
    expect(fields(abroad)).toEqual([
      'Lavoratore.ResidenzaLavoratore.DatiComunali.CodiceISTAT',
      'Lavoratore.ResidenzaLavoratore.DatiComunali.ComuneEstero',
      'Lavoratore.ResidenzaLavoratore.Cap',
      'Lavoratore.ResidenzaLavoratore.ASL',
      'Lavoratore.DomicilioLavoratore',
      'Lavoratore.DomicilioLavoratore',
    ]);
    abroad.worker.residence = {
      street: 'Rue des Essais',
      number: '2',
      place: { nation: 'Z999', foreignTown: 'Ville d’essai' },
    };
    abroad.worker.domicile = {
      street: 'Via del Domicilio',
      number: '3',
      postalCode: '00000',
      asl: 'XX001',
      place: { nation: INAIL_ITALY, istatCode: '000001' },
    };
    expect(fields(abroad)).toEqual([]);
  });

  it('nato all’estero: il comune estero, mai il codice ISTAT', () => {
    const c = valid();
    c.worker.birthPlace = { nation: 'Z999', istatCode: '000001' };
    expect(fields(c)).toEqual([
      'Lavoratore.Anagrafica.DatiComunali.CodiceISTAT',
      'Lavoratore.Anagrafica.DatiComunali.ComuneEstero',
    ]);
  });

  it('formati e lunghezze dello schema', () => {
    const c = valid();
    c.diagnosis = 'x'.repeat(WORK_INJURY_LIMITS.diagnosis + 1);
    c.visitIstat = '12345';
    c.event.time = '25:00';
    c.identifier = 'x'.repeat(WORK_INJURY_LIMITS.identifier + 1);
    c.worker.residence.number = 'troppo-lungo';
    expect(fields(c)).toEqual([
      'IdentificativoCertificatoUtente',
      'CodiceISTAT',
      'Diagnosi',
      'Evento.OraEvento',
      'Lavoratore.ResidenzaLavoratore.Civico',
    ]);
  });

  it('codici fiscali controllati; visita ed evento non dopo oggi', () => {
    const c = valid();
    c.doctor.fiscalCode = 'XXXXXXXXXXXXXXXX';
    c.visitDate = '2026-12-03';
    c.event.date = '2026-12-03';
    c.prognosis = { kind: 'normal', start: '2026-12-03', end: '2026-12-09' };
    c.event.leftWorkDate = null;
    expect(fields(c)).toEqual(['Medico.CodiceFiscale', 'DataVisita', 'Evento.DataEvento']);
  });

  it('termine di invio: le 24 del giorno dopo la visita', () => {
    expect(workInjuryDeadline('2026-12-31')).toBe('2027-01-01');
    expect(workInjuryDeadlineState('2026-12-01', '2026-12-01')).toBe('in_time');
    expect(workInjuryDeadlineState('2026-12-01', '2026-12-02')).toBe('last_day');
    expect(workInjuryDeadlineState('2026-12-01', '2026-12-03')).toBe('late');
  });

  it('giorni di prognosi, identificativo del medico e protocollo dell’INAIL', () => {
    expect(workInjuryPrognosisDays('2026-12-02', '2026-12-09')).toBe(8);
    expect(workInjuryIdentifier(7)).toBe('7');
    expect(() => workInjuryIdentifier(0)).toThrow();
    // L'esempio del manuale V1.05 (§ 7) e della risposta del servizio per i gestionali.
    expect(INAIL_PROTOCOL_PATTERN.test('E.INAIL.21520.13/05/2022.0000001')).toBe(true);
    expect(INAIL_PROTOCOL_PATTERN.test('E.INAIL.24441.25/05/2021.0000500')).toBe(true);
    expect(INAIL_PROTOCOL_PATTERN.test('INAIL 123')).toBe(false);
  });

  it('il ciclo: due strade per arrivare all’INAIL, niente annullamento', () => {
    expect(workInjuryTransition('draft', 'start_sending')).toEqual({ ok: true, to: 'sending' });
    expect(workInjuryTransition('sending', 'send_succeeded')).toEqual({ ok: true, to: 'sent' });
    expect(workInjuryTransition('draft', 'prepare_file')).toEqual({ ok: true, to: 'file' });
    expect(workInjuryTransition('file', 'record_protocol')).toEqual({ ok: true, to: 'sent' });
    expect(workInjuryTransition('file', 'edit').ok).toBe(false);
    expect(workInjuryTransition('file', 'reopen')).toEqual({ ok: true, to: 'draft' });
    expect(workInjuryTransition('error', 'start_sending', { lastErrorKind: 'rejected' }).ok).toBe(
      false,
    );
    expect(workInjuryTransition('error', 'edit', { lastErrorKind: 'rejected' })).toEqual({
      ok: true,
      to: 'draft',
    });
    expect(workInjuryTransition('error', 'start_sending', { lastErrorKind: 'timeout' })).toEqual({
      ok: true,
      to: 'sending',
    });
    // Dopo una risposta persa il protocollo si segna anche dall'errore: senza risposta in tempo,
    // o con l'INAIL che dice di averlo già (D319). Non dopo un rifiuto o con la rete assente.
    expect(workInjuryTransition('error', 'record_protocol', { lastErrorKind: 'timeout' })).toEqual({
      ok: true,
      to: 'sent',
    });
    expect(
      workInjuryTransition('error', 'record_protocol', {
        lastErrorKind: 'rejected',
        duplicate: true,
      }),
    ).toEqual({ ok: true, to: 'sent' });
    expect(workInjuryTransition('error', 'record_protocol', { lastErrorKind: 'rejected' }).ok).toBe(
      false,
    );
    expect(
      workInjuryTransition('error', 'record_protocol', { lastErrorKind: 'unreachable' }).ok,
    ).toBe(false);
    expect(workInjuryTransition('sent', 'discard').ok).toBe(false);
    expect(workInjuryTransition('draft', 'discard')).toEqual({ ok: true, to: 'discarded' });
  });

  it('quali caratteri un file XML non ammette', () => {
    expect(hasInvalidXmlCharacter('Riga uno\nriga due\tcon tabulazione\r\n')).toBe(false);
    // Lettere accentate, apostrofo tipografico e un carattere fatto di due metà.
    expect(hasInvalidXmlCharacter('Nicolò d’Aragona 😀')).toBe(false);
    expect(hasInvalidXmlCharacter('a\u0000b')).toBe(true);
    expect(hasInvalidXmlCharacter('a\u001Fb')).toBe(true);
    expect(hasInvalidXmlCharacter('a￾b')).toBe(true);
    expect(hasInvalidXmlCharacter('a\uD83Db')).toBe(true);
    expect(hasInvalidXmlCharacter('a\uDE00b')).toBe(true);
    const c = valid();
    c.diagnosis = 'Distorsione\u0007';
    expect(checkWorkInjury(c, { today: TODAY })).toEqual([
      { field: 'Diagnosi', message: 'Diagnosi: contiene un carattere non ammesso' },
    ]);
  });

  it('un carattere che il file XML non ammette, in qualunque testo del certificato, è un problema', () => {
    const base = complete();
    expect(checkWorkInjury(base, { today: TODAY })).toEqual([]);
    const paths = stringPaths(base);
    expect(paths.length).toBeGreaterThan(50);
    for (const path of paths) {
      const c = structuredClone(base);
      setAt(c, path, `${String(getAt(c, path))}\u0001`);
      expect(checkWorkInjury(c, { today: TODAY }), path.join('.')).not.toEqual([]);
    }
  });

  it('una prognosi di un tipo che non esiste è un problema', () => {
    const c = valid();
    (c.prognosis as { kind: string }).kind = 'altra';
    expect(fields(c)).toContain('PrognosiNormale');
    expect(WORK_INJURY_PROGNOSIS_KINDS).toEqual(['normal', 'absent', 'reserved', 'none']);
  });
});

/** Il certificato con tutti i campi facoltativi scritti, ancora senza problemi. */
function complete(): WorkInjuryInput {
  const c = valid();
  c.type = 'C';
  c.priorInjuries = true;
  c.priorInjuriesNotes = 'Frattura dello stesso arto anni fa';
  c.prescriptions = 'Riposo e ghiaccio';
  c.doctorNotes = 'Controllo fra una settimana';
  c.recognizedDisabilities = true;
  c.recognizedDisabilitiesNotes = 'Invalidità riconosciuta in passato';
  c.hospitalized = true;
  c.hospital = 'Ospedale di prova';
  c.event.street = 'Via del Magazzino';
  c.event.number = '2/A';
  c.event.examsDone = 'Radiografia della caviglia';
  c.employer = {
    name: 'Azienda di prova',
    street: 'Via dell’Azienda',
    number: '3',
    postalCode: '00000',
    istatCode: '000001',
    asl: 'XX001',
    task: 'Magazziniere',
  };
  c.worker.pec = 'lavoratore@pec.example.invalid';
  // Prefisso 000, come i pazienti generati: nessun numero vero comincia così.
  c.worker.phone = { prefix: '39', number: '0000000000' };
  c.worker.mobile = { prefix: '39', number: '0000000001' };
  c.worker.domicile = {
    street: 'Via del Domicilio',
    number: '4',
    postalCode: '00000',
    place: { nation: INAIL_ITALY, istatCode: '000002' },
    asl: 'XX002',
  };
  c.worker.careDomicile = {
    street: 'Via delle Cure',
    number: '5',
    postalCode: '00000',
    place: { nation: INAIL_ITALY, istatCode: '000003' },
    asl: 'XX003',
    careOf: 'Citofono Prova',
  };
  return c;
}

type Path = (string | number)[];

/** I percorsi di tutti i testi dentro un oggetto. */
function stringPaths(o: unknown, at: Path = []): Path[] {
  if (typeof o === 'string') return [at];
  if (o && typeof o === 'object')
    return Object.entries(o).flatMap(([k, v]) => stringPaths(v, [...at, k]));
  return [];
}

function getAt(o: unknown, path: Path): unknown {
  return path.reduce<unknown>((x, k) => (x as Record<string | number, unknown>)[k], o);
}

function setAt(o: unknown, path: Path, value: unknown) {
  const parent = getAt(o, path.slice(0, -1)) as Record<string | number, unknown>;
  parent[path[path.length - 1]!] = value;
}
