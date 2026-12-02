import { DOMParser } from '@xmldom/xmldom';
import { INAIL_ITALY, WORK_INJURY_FILE_MAX } from '@mmg/domain';
import { describe, expect, it } from 'vitest';
import { buildWorkInjuryXml, WorkInjuryFileError } from '../src/work-injury/xml';
import { validateWorkInjuryXml } from '../src/work-injury/xsd';
import { completeInjury, minimalInjury, TODAY } from './helpers/infortunio-esempio';

/**
 * Il file per l'«Invio tramite file» dell'INAIL (D318), controllato con lo schema ufficiale 2.1
 * (inail-ufficiale/). Tutti i casi sono inventati.
 */
const ctx = { today: TODAY };

async function expectValid(xml: string) {
  const r = await validateWorkInjuryXml(xml);
  expect(r.errors).toEqual([]);
  expect(r.valid).toBe(true);
}

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml');
const text = (xml: string, tag: string, i = 0) =>
  parse(xml).getElementsByTagName(tag)[i]?.textContent ?? null;
const count = (xml: string, tag: string) => parse(xml).getElementsByTagName(tag).length;

function fileError(fn: () => unknown): WorkInjuryFileError {
  try {
    fn();
  } catch (e) {
    if (e instanceof WorkInjuryFileError) return e;
    throw e;
  }
  throw new Error('Nessun errore');
}

describe('file XML dei certificati di infortunio (D318)', () => {
  it('un certificato con tutti i campi rispetta lo schema 2.1', async () => {
    const xml = buildWorkInjuryXml([completeInjury()], ctx);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true);
    expect(xml).toContain('<ElencoCertificati Versione="2.1">');
    await expectValid(xml);
    expect(text(xml, 'TipoCertificato')).toBe('C');
    expect(text(xml, 'MalattiaInfettiva')).toBe('N');
    expect(text(xml, 'EsitoLesioni')).toBe('S');
    expect(text(xml, 'InvaliditaRiconosciute')).toBe('N');
    expect(text(xml, 'StrutturaRicovero')).toBe('Ospedale di prova');
    // Il programma tiene ore e minuti; lo schema vuole anche i secondi.
    expect(text(xml, 'OraEvento')).toBe('10:30:00');
    expect(text(xml, 'OraAbbandonoLavoro')).toBe('11:05:00');
    expect(count(xml, 'RecapitiTelefonici')).toBe(1);
    expect(text(xml, 'Presso')).toBe('Citofono Prova');
  });

  it('con i soli campi obbligatori: il datore di lavoro c’è, vuoto', async () => {
    const xml = buildWorkInjuryXml([minimalInjury()], ctx);
    await expectValid(xml);
    expect(xml).toContain('<DatoreLavoro/>');
    expect(count(xml, 'DomicilioLavoratore')).toBe(0);
    expect(count(xml, 'DomicilioCureLavoratore')).toBe(0);
    expect(count(xml, 'EsitoLesioni')).toBe(0);
  });

  it('residenza all’estero con il domicilio in Italia e il solo cellulare', async () => {
    const c = minimalInjury();
    c.worker.email = null;
    c.worker.mobile = { prefix: '33', number: '612345678' };
    c.worker.residence = {
      street: 'Rue des Essais',
      number: '7',
      place: { nation: 'Z110', foreignTown: 'Città di prova' },
    };
    c.worker.domicile = {
      street: 'Via del Domicilio',
      number: '4',
      postalCode: '00000',
      place: { nation: INAIL_ITALY, istatCode: '000002' },
      asl: 'XX002',
    };
    const xml = buildWorkInjuryXml([c], ctx);
    await expectValid(xml);
    expect(text(xml, 'ComuneEstero')).toBe('Città di prova');
    expect(count(xml, 'Telefono')).toBe(0);
    expect(text(xml, 'PrefissoInternazionale')).toBe('33');
    expect(text(xml, 'Numero')).toBe('612345678');
  });

  it('il solo telefono, senza un domicilio diverso: il domicilio porta solo i recapiti', async () => {
    const c = minimalInjury();
    c.worker.email = null;
    c.worker.phone = { prefix: '39', number: '0000000000' };
    const xml = buildWorkInjuryXml([c], ctx);
    await expectValid(xml);
    const dom = parse(xml).getElementsByTagName('DomicilioLavoratore')[0]!;
    expect(dom.getElementsByTagName('RecapitiTelefonici').length).toBe(1);
    expect(dom.getElementsByTagName('Indirizzo').length).toBe(0);
  });

  it.each([
    ['assenza di prognosi', minimalInjury({ prognosis: { kind: 'absent' } }), 'AssenzaPrognosi'],
    [
      'prognosi riservata con l’inizio',
      minimalInjury({ prognosis: { kind: 'reserved', start: TODAY }, objectiveExam: null }),
      'PrognosiRiservata',
    ],
    [
      'prognosi riservata senza date',
      minimalInjury({ prognosis: { kind: 'reserved' } }),
      'PrognosiRiservata',
    ],
    [
      'malattia infettiva senza prognosi né esame obiettivo',
      minimalInjury({ infectiousDisease: true, prognosis: { kind: 'none' }, objectiveExam: null }),
      'MalattiaInfettiva',
    ],
    [
      'decesso con il periodo che finisce il giorno del decesso',
      minimalInjury({
        deathDate: TODAY,
        judicialAutopsy: true,
        diagnosticFinding: false,
        objectiveExam: null,
        prognosis: { kind: 'normal', start: '2026-12-01', end: TODAY },
      }),
      'AutopsiaGiudiziaria',
    ],
    [
      'decesso senza prognosi',
      minimalInjury({ deathDate: TODAY, prognosis: { kind: 'none' } }),
      'DataDecesso',
    ],
  ])('%s', async (_, c, tag) => {
    const xml = buildWorkInjuryXml([c], ctx);
    await expectValid(xml);
    expect(count(xml, tag)).toBe(1);
  });

  it('autopsia e riscontro si scrivono solo con il decesso', () => {
    const xml = buildWorkInjuryXml(
      [minimalInjury({ judicialAutopsy: false, diagnosticFinding: false })],
      ctx,
    );
    expect(count(xml, 'AutopsiaGiudiziaria')).toBe(0);
    expect(count(xml, 'RiscontroDiagnostico')).toBe(0);
  });

  it('testi con caratteri speciali e a capo: il file resta valido e il testo resta lo stesso', async () => {
    const diagnosis = 'Ferita <2 cm> & contusione "lieve" all’alluce\r\nseconda riga';
    const xml = buildWorkInjuryXml([minimalInjury({ diagnosis: `  ${diagnosis}  ` })], ctx);
    await expectValid(xml);
    expect(text(xml, 'Diagnosi')).toBe(diagnosis.replace('\r\n', '\n'));
  });

  it('codici fiscali e codici delle nazioni scritti in minuscolo vanno in maiuscolo', async () => {
    const c = minimalInjury();
    c.worker.fiscalCode = c.worker.fiscalCode.toLowerCase();
    c.worker.birthPlace = { nation: 'w001', istatCode: '000001' };
    const xml = buildWorkInjuryXml([c], ctx);
    await expectValid(xml);
    expect(text(xml, 'CodiceFiscale', 1)).toBe(c.worker.fiscalCode.toUpperCase());
    expect(text(xml, 'Nazione')).toBe(INAIL_ITALY);
  });

  it(`fino a ${WORK_INJURY_FILE_MAX} certificati in un file`, async () => {
    const certs = Array.from({ length: WORK_INJURY_FILE_MAX }, (_, i) =>
      minimalInjury({ identifier: String(i + 1) }),
    );
    const xml = buildWorkInjuryXml(certs, ctx);
    await expectValid(xml);
    expect(count(xml, 'Certificato_Medico')).toBe(WORK_INJURY_FILE_MAX);
  });

  it('file vuoto, troppi certificati, identificativi ripetuti: errore, e nessun file', () => {
    expect(fileError(() => buildWorkInjuryXml([], ctx)).issues[0]!.message).toBe(
      'Il file non ha certificati',
    );
    const many = Array.from({ length: WORK_INJURY_FILE_MAX + 1 }, (_, i) =>
      minimalInjury({ identifier: String(i + 1) }),
    );
    expect(fileError(() => buildWorkInjuryXml(many, ctx)).issues.map((i) => i.field)).toEqual([
      'ElencoCertificati',
    ]);
    const twice = fileError(() =>
      buildWorkInjuryXml([minimalInjury(), minimalInjury({ identifier: ' 1 ' })], ctx),
    );
    expect(twice.issues).toEqual([
      {
        position: 2,
        identifier: '1',
        field: 'IdentificativoCertificatoUtente',
        message: 'Identificativo già usato dal certificato 1: l’INAIL scarterebbe questo',
      },
    ]);
  });

  it('un certificato con un problema non entra: l’errore dice quale, il campo e perché', () => {
    const e = fileError(() =>
      buildWorkInjuryXml(
        [minimalInjury(), minimalInjury({ identifier: '7', diagnosis: '  ' })],
        ctx,
      ),
    );
    expect(e.issues).toEqual([
      { position: 2, identifier: '7', field: 'Diagnosi', message: 'Manca la diagnosi' },
    ]);
    expect(e.message).toBe('Certificato 2: Manca la diagnosi');
  });

  it('lo schema rifiuta la versione 2.0 e un elemento fuori posto, con la riga', async () => {
    const xml = buildWorkInjuryXml([minimalInjury()], ctx);
    // Le specifiche dicono ancora «2.0» nella riga della versione: lo schema vuole «2.1».
    const old = await validateWorkInjuryXml(xml.replace('Versione="2.1"', 'Versione="2.0"'));
    expect(old.valid).toBe(false);
    expect(old.errors[0]!.message).toMatch(/Versione/);
    const tipo = /\s*<TipoCertificato>P<\/TipoCertificato>/.exec(xml)![0];
    const moved = xml
      .replace(tipo, '')
      .replace('<MalattiaInfettiva>', `${tipo.trim()}\n<MalattiaInfettiva>`);
    const r = await validateWorkInjuryXml(moved);
    expect(r.valid).toBe(false);
    expect(r.errors[0]!.message).toMatch(/TipoCertificato/);
    expect(r.errors[0]!.line).toBeGreaterThan(0);
  });
});
