import { describe, expect, it } from 'vitest';
import {
  buildFiscalCode,
  checkCharacter,
  checkWorkInjury,
  checkWorkInjuryTables,
  INAIL_ITALY,
  municipalityAt,
  type InailMunicipality,
  type WorkInjuryInput,
  type WorkInjuryTables,
} from '../src';

/**
 * I controlli del certificato di infortunio che chiedono le tabelle di decodifica dell'INAIL
 * (D318). Le righe delle tabelle sono quelle vere dei file dell'INAIL (le stesse dei dati d'esempio
 * delle banche dati, fixtures/banche-dati/genera.py); medico e lavoratore sono inventati e nascono
 * in comuni immaginari (codici con la X, ISTAT 999…) o in una nazione immaginaria (X900): il loro
 * codice fiscale non può essere di una persona vera (regola 1). Il comune immaginario 1 cambia
 * codice ISTAT il 01/01/2026, come i comuni della Sardegna passati alle province nuove.
 */
const COMUNI: InailMunicipality[] = [
  row('084001', 'AGRIGENTO', 'AG', 'A089', '1927-07-27', null, 'A'),
  row('084001', 'GIRGENTI', 'AG', 'A089', '1861-03-17', '1927-07-26', 'I'),
  row('092003', 'ASSEMINI', 'CA', 'A474', '1974-08-20', '2025-12-31', 'I'),
  row('118002', 'ASSEMINI', 'CA', 'A474', '2026-01-01', null, 'A'),
  row('058091', 'ROMA', 'RM', 'H501', '1884-09-11', null, 'A'),
  row('001272', 'TORINO', 'TO', 'L219', '1889-08-12', null, 'A'),
  row('999001', 'COMUNE IMMAGINARIO 1', 'XX', 'X001', '1900-01-01', '2025-12-31', 'I'),
  row('999101', 'COMUNE IMMAGINARIO 1', 'XX', 'X001', '2026-01-01', null, 'A'),
  row('999002', 'COMUNE IMMAGINARIO 2', 'XX', 'X002', '1900-01-01', null, 'A'),
];
const ASL: Record<string, string[]> = {
  '084001': ['AG201'],
  '118002': ['CA308'],
  '058091': ['RM203', 'RM201', 'RM202'],
  '001272': ['TO301'],
};
const CAP: Record<string, string[]> = {
  '084001': ['92100'],
  '118002': ['09032'],
  '058091': ['00118', '00120'],
  '001272': ['10121', '10122', '10156'],
};
// X900: una nazione immaginaria, per il lavoratore nato all'estero.
const NAZIONI = new Set(['W001', 'W002', 'Z100', 'Z112', 'Z200', 'Z356', 'Z404', 'X900']);

function row(
  istatCode: string,
  name: string,
  provinceAbbr: string,
  cadastralCode: string,
  validFrom: string,
  validTo: string | null,
  status: string,
): InailMunicipality {
  return { istatCode, name, provinceAbbr, cadastralCode, validFrom, validTo, status };
}

const tables: WorkInjuryTables = {
  municipalities: (istat) => COMUNI.filter((r) => r.istatCode === istat),
  aslCodes: (istat) => ASL[istat] ?? [],
  postalCodes: (istat) => CAP[istat] ?? [],
  hasNation: (code) => NAZIONI.has(code),
};

const TODAY = '2026-12-02';
const cf = (birthDate: string, placeCode: string) =>
  buildFiscalCode({
    surname: 'Inventato',
    name: 'Lavoratore',
    birthDate,
    sex: 'M',
    placeCode,
  });

function valid(): WorkInjuryInput {
  return {
    identifier: '1',
    type: 'P',
    visitIstat: '001272',
    visitDate: TODAY,
    infectiousDisease: false,
    diagnosis: 'Distorsione della caviglia destra',
    objectiveExam: 'Tumefazione e dolore alla mobilizzazione',
    prognosis: { kind: 'normal', start: TODAY, end: '2026-12-09' },
    event: {
      date: '2026-12-01',
      place: 'Magazzino',
      location: { nation: INAIL_ITALY, istatCode: '001272' },
      causes: 'Caduta da una scala durante lo scarico della merce',
    },
    employer: {
      name: 'Azienda di prova',
      istatCode: '058091',
      postalCode: '00120',
      asl: 'RM201',
    },
    doctor: {
      fiscalCode: buildFiscalCode({
        surname: 'Prova',
        name: 'Medica',
        birthDate: '1970-03-04',
        sex: 'F',
        placeCode: 'X002',
      }),
      lastName: 'Prova',
      firstName: 'Medica',
    },
    worker: {
      fiscalCode: cf('1985-07-09', 'X002'),
      lastName: 'Inventato',
      firstName: 'Lavoratore',
      sex: 'M',
      birthDate: '1985-07-09',
      citizenship: INAIL_ITALY,
      birthPlace: { nation: INAIL_ITALY, istatCode: '999002' },
      email: 'lavoratore@example.invalid',
      residence: {
        street: 'Via delle Prove',
        number: '1',
        postalCode: '10121',
        place: { nation: INAIL_ITALY, istatCode: '001272' },
        asl: 'TO301',
      },
    },
  };
}

const issues = (c: WorkInjuryInput) => checkWorkInjuryTables(c, tables);
const fields = (c: WorkInjuryInput) => issues(c).map((i) => i.field);

describe('certificato di infortunio: i controlli con le tabelle dell’INAIL (D318)', () => {
  it('un certificato con i codici delle tabelle non ha problemi, anche nella forma', () => {
    expect(checkWorkInjury(valid(), { today: TODAY })).toEqual([]);
    expect(issues(valid())).toEqual([]);
  });

  it('il comune valido alla data: il periodo la comprende, con la fine compresa', () => {
    const rows = tables.municipalities('084001');
    expect(municipalityAt(rows, '1900-01-01')?.name).toBe('GIRGENTI');
    expect(municipalityAt(rows, '1927-07-26')?.name).toBe('GIRGENTI');
    expect(municipalityAt(rows, '1927-07-27')?.name).toBe('AGRIGENTO');
    expect(municipalityAt(rows, '1850-01-01')).toBeNull();
  });

  it('il comune della visita deve essere nel foglio ISTAT_ASL', () => {
    const c = valid();
    c.visitIstat = '092003'; // Assemini prima della provincia nuova: cessato, senza ASL
    expect(fields(c)).toEqual(['CodiceISTAT']);
  });

  it('il comune di nascita valido alla data di nascita, con il suo codice Belfiore nel codice fiscale', () => {
    const c = valid();
    // Nato nel 1990 nel comune immaginario 1: il codice ISTAT di allora, non quello del 2026 (come
    // per Assemini, passato alla provincia nuova).
    c.worker.birthDate = '1990-05-06';
    c.worker.fiscalCode = cf('1990-05-06', 'X001');
    c.worker.birthPlace = { nation: INAIL_ITALY, istatCode: '999101' };
    expect(issues(c)).toEqual([
      {
        field: 'Lavoratore.Anagrafica.DatiComunali.CodiceISTAT',
        message:
          'Luogo di nascita: il comune non era valido alla data di nascita (COMUNE IMMAGINARIO 1, dal 01/01/2026)',
      },
    ]);
    c.worker.birthPlace = { nation: INAIL_ITALY, istatCode: '999001' };
    expect(issues(c)).toEqual([]);
    // Il codice fiscale con un altro comune.
    c.worker.fiscalCode = cf('1990-05-06', 'X002');
    expect(issues(c)).toEqual([
      {
        field: 'Lavoratore.Anagrafica.CodiceFiscale',
        message:
          'Codice fiscale: il codice del luogo di nascita è X002, quello di COMUNE IMMAGINARIO 1 è X001',
      },
    ]);
    // Un codice ISTAT che l'INAIL non ha.
    c.worker.birthPlace = { nation: INAIL_ITALY, istatCode: '999999' };
    expect(fields(c)).toEqual(['Lavoratore.Anagrafica.DatiComunali.CodiceISTAT']);
  });

  it('nel codice fiscale le lettere dell’omocodia valgono come cifre', () => {
    const c = valid();
    // X002 con l'ultima cifra scritta «N» (2) e il carattere di controllo rifatto.
    const omocode = `${c.worker.fiscalCode.slice(0, 14)}N`;
    c.worker.fiscalCode = omocode + checkCharacter(omocode);
    expect(checkWorkInjury(c, { today: TODAY }).map((i) => i.field)).toEqual([]);
    expect(issues(c)).toEqual([]);
  });

  it('nato all’estero: la nazione nella tabella e nel codice fiscale', () => {
    const c = valid();
    c.worker.birthPlace = { nation: 'X900', foreignTown: 'Città immaginaria' };
    c.worker.fiscalCode = cf('1985-07-09', 'X900');
    expect(issues(c)).toEqual([]);
    c.worker.fiscalCode = cf('1985-07-09', 'X002');
    expect(issues(c)).toEqual([
      {
        field: 'Lavoratore.Anagrafica.CodiceFiscale',
        message:
          'Codice fiscale: il codice del luogo di nascita è X002, quello della nazione di nascita è X900',
      },
    ]);
    c.worker.birthPlace = { nation: 'Z999', foreignTown: 'Altrove' };
    expect(fields(c)).toContain('Lavoratore.Anagrafica.DatiComunali.Nazione');
  });

  it('la cittadinanza nella tabella delle nazioni e cittadinanze', () => {
    const c = valid();
    c.worker.citizenship = 'W002';
    expect(issues(c)).toEqual([]);
    c.worker.citizenship = 'ITA';
    expect(fields(c)).toEqual(['Lavoratore.Anagrafica.Cittadinanza']);
  });

  it('residenza e domicili: l’ASL e il CAP del comune scelto', () => {
    const c = valid();
    c.worker.residence.asl = 'TO204';
    expect(issues(c)).toEqual([
      {
        field: 'Lavoratore.ResidenzaLavoratore.ASL',
        message: 'Residenza: l’ASL del comune è TO301',
      },
    ]);
    c.worker.residence.asl = 'to301';
    c.worker.residence.postalCode = '10011';
    expect(issues(c)).toEqual([
      {
        field: 'Lavoratore.ResidenzaLavoratore.Cap',
        message: 'Residenza: il CAP 10011 non è del comune (3 CAP: 10121, 10122, 10156)',
      },
    ]);
    // Roma ha tre ASL: ognuna va bene.
    c.worker.residence = {
      street: 'Via di Prova',
      number: '2',
      postalCode: '00118',
      place: { nation: INAIL_ITALY, istatCode: '058091' },
      asl: 'RM202',
    };
    expect(issues(c)).toEqual([]);
    c.worker.residence.asl = 'TO301';
    expect(issues(c)[0]!.message).toBe('Residenza: l’ASL del comune è RM203 o RM201 o RM202');
    // Un comune cessato non ha né ASL né CAP.
    c.worker.domicile = {
      street: 'Via Vecchia',
      number: '3',
      postalCode: '09032',
      place: { nation: INAIL_ITALY, istatCode: '092003' },
      asl: 'CA308',
    };
    expect(fields(c)).toEqual([
      'Lavoratore.ResidenzaLavoratore.ASL',
      'Lavoratore.DomicilioLavoratore.ASL',
      'Lavoratore.DomicilioLavoratore.Cap',
    ]);
    c.worker.careDomicile = {
      street: 'Via Estera',
      number: '4',
      place: { nation: 'Z999', foreignTown: 'Altrove' },
    };
    expect(fields(c)).toContain('Lavoratore.DomicilioCureLavoratore.DatiComunali.Nazione');
  });

  it('il comune dell’evento fra quelli dell’INAIL', () => {
    const c = valid();
    c.event.location = { nation: INAIL_ITALY, istatCode: '999999' };
    expect(fields(c)).toEqual(['Evento.DatiComunali.CodiceISTAT']);
    c.event.location = { nation: 'Z112', foreignTown: 'Berlino' };
    expect(issues(c)).toEqual([]);
  });

  it('datore di lavoro: comune del foglio ISTAT_ASL, con la sua ASL e il suo CAP', () => {
    const c = valid();
    c.employer.asl = 'RM301';
    c.employer.postalCode = '10121';
    expect(fields(c)).toEqual(['DatoreLavoro.Domicilio.ASL', 'DatoreLavoro.Domicilio.Cap']);
    c.employer.istatCode = '092003';
    expect(fields(c)).toEqual(['DatoreLavoro.Domicilio.CodiceISTAT']);
  });

  it('i codici scritti male li segnala solo il controllo della forma', () => {
    const c = valid();
    c.visitIstat = '12345';
    c.worker.residence.asl = 'T0301';
    c.worker.residence.postalCode = '1012';
    expect(issues(c)).toEqual([]);
    expect(checkWorkInjury(c, { today: TODAY }).map((i) => i.field)).toEqual([
      'CodiceISTAT',
      'Lavoratore.ResidenzaLavoratore.Cap',
      'Lavoratore.ResidenzaLavoratore.ASL',
    ]);
  });
});
