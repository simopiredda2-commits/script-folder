import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INAIL_ITALY } from '@mmg/domain';
import { describe, expect, it } from 'vitest';
import {
  cmiDate,
  cmiDateToIso,
  cmiRequestOf,
  cmiResponseOf,
  decodeInailMessage,
  type CmiCertificateRequest,
} from '../src/work-injury/cmi-gest';
import { completeInjury, minimalInjury } from './helpers/infortunio-esempio';

/**
 * Il messaggio del servizio dei gestionali dell'INAIL (D319), confrontato con il descrittore
 * OpenAPI ufficiale in `inail-ufficiale/`: ogni campo che il programma manda esiste nel
 * descrittore, con il suo tipo; i campi obbligatori delle specifiche IRest_Gest_v1.1 ci sono.
 */
type Schema = { type?: string; $ref?: string; properties?: Record<string, Schema> };
const descriptor = JSON.parse(
  readFileSync(
    join(
      import.meta.dirname,
      '..',
      'inail-ufficiale',
      'CMI-CertificatoMedicoInfortunioGest-descrittore-1.0',
    ),
    'utf8',
  ),
) as {
  servers: { url: string }[];
  paths: Record<string, { post: { parameters: { in: string; name: string }[] } }>;
  components: { schemas: Record<string, Schema>; securitySchemes: Record<string, unknown> };
};
const schemas = descriptor.components.schemas;
const resolve = (s: Schema): Schema => (s.$ref ? schemas[s.$ref.split('/').pop()!]! : s);

/** I problemi di un valore rispetto a uno schema del descrittore, con il percorso. */
function against(value: unknown, schema: Schema, path: string): string[] {
  const s = resolve(schema);
  if (s.type === 'object' || s.properties) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return [`${path}: non è un oggetto`];
    return Object.entries(value).flatMap(([k, v]) => {
      const prop = s.properties?.[k];
      return prop ? against(v, prop, `${path}.${k}`) : [`${path}.${k}: non c'è nel descrittore`];
    });
  }
  if (s.type === 'string') return typeof value === 'string' ? [] : [`${path}: non è un testo`];
  if (s.type === 'boolean') return typeof value === 'boolean' ? [] : [`${path}: non è un sì/no`];
  return [`${path}: tipo ${s.type} non previsto`];
}

const request = (r: CmiCertificateRequest) =>
  against(r, { $ref: '#/components/schemas/CertificatoRequestWrapper' }, 'richiesta');

describe('messaggio del servizio dei gestionali dell’INAIL (D319)', () => {
  it('il descrittore è quello del servizio: indirizzo, operazione, intestazioni, token', () => {
    expect(descriptor.servers[0]!.url).toBe(
      'https://spc.test.inail.it/pdd/api/CMI-CertificatoMedicoInfortunioGest',
    );
    const op = descriptor.paths['/PDD_InviaCertificato']!.post;
    expect(op.parameters.map((p) => `${p.in}:${p.name}`)).toEqual([
      'header:client_id',
      'header:INAIL- API-KEY',
      'header:AGID-JWT-TrackingEvidence',
    ]);
    expect(Object.keys(descriptor.components.securitySchemes)).toEqual(['JWTBearer']);
  });

  it('un certificato con tutti i campi: solo campi del descrittore, con i loro tipi', () => {
    const r = cmiRequestOf(completeInjury());
    expect(request(r)).toEqual([]);
    expect(r.idEsterno).toBe('1');
    expect(r.anagrafica).toMatchObject({
      cognome: 'Prova',
      nome: 'Lavoratore',
      sesso: 'M',
      dataNascita: '09/07/1985',
      nazione: INAIL_ITALY,
      comuneNascita: '000001',
      cittadinanza: INAIL_ITALY,
      prefissoInternazionale: '39',
      telefono: '0000000000',
      prefissoInternazionaleCell: '39',
      cellulare: '0000000001',
      nazioneResidenza: INAIL_ITALY,
      comuneResidenza: '000001',
      capResidenza: '00000',
      aslResidenza: 'XX001',
      nazioneDomicilio: INAIL_ITALY,
      comuneDomicilio: '000002',
      nazioneDomCure: INAIL_ITALY,
      comuneDomCure: '000003',
      pressoDomCure: 'Citofono Prova',
    });
    expect(r.infortunio).toMatchObject({
      dataEvento: '01/12/2026',
      oraEvento: '10',
      minutiEvento: '30',
      dataAbbandonoLavoro: '01/12/2026',
      oraAbbandonoLavoro: '11',
      minutiAbbandonoLavoro: '05',
      indirizzoEvento: 'Via del Magazzino',
      civicoEvento: '2/A',
    });
    expect(r.datiSanitari).toMatchObject({
      dataVisita: '02/12/2026',
      tipoCertificato: 'C',
      malattiaInfettiva: 'NO',
      prognosiDal: '02/12/2026',
      prognosiAl: '09/12/2026',
      assenzaPrognosi: false,
      prognosiRiservata: false,
      riscontroDiagnostico: false,
      autopsiaGiudiziaria: false,
      ricoveroOspedaliero: 'SI',
      esitiDiAltreLesioni: 'SI',
      invaliditaRiconosciute: 'NO',
      // Gli accertamenti sono nell'evento del file XML, nei dati sanitari del servizio.
      accertamenti: 'Radiografia della caviglia',
      comuneInvio: '000001',
    });
    expect(r.lavoro).toEqual({
      denominazioneDatLav: 'Azienda di prova',
      comuneDatLav: '000001',
      indirizzoDatLav: 'Via dell’Azienda',
      civicoDatLav: '3',
      capDatLav: '00000',
      aslDatLav: 'XX001',
      mansione: 'Magazziniere',
    });
  });

  it('i campi obbligatori delle specifiche ci sono anche nel certificato più corto', () => {
    const r = cmiRequestOf(minimalInjury());
    expect(request(r)).toEqual([]);
    for (const k of [
      'codiceFiscale',
      'cognome',
      'nome',
      'sesso',
      'dataNascita',
      'nazione',
      'cittadinanza',
      'nazioneResidenza',
      'indirizzoResidenza',
      'civicoResidenza',
    ])
      expect(r.anagrafica, k).toHaveProperty(k);
    for (const k of ['dataEvento', 'luogoEvento', 'nazioneEvento', 'causeEvento'])
      expect(r.infortunio, k).toHaveProperty(k);
    for (const k of [
      'dataVisita',
      'tipoCertificato',
      'diagnosi',
      'malattiaInfettiva',
      'comuneInvio',
    ])
      expect(r.datiSanitari, k).toHaveProperty(k);
    expect(Object.keys(r.medico)).toEqual([
      'cognomeMedCert',
      'nomeMedCert',
      'codiceFiscaleMedCert',
    ]);
    // I testi facoltativi senza valore non partono.
    expect(r.lavoro).toEqual({});
    expect(r.anagrafica).not.toHaveProperty('telefono');
    expect(r.anagrafica).not.toHaveProperty('nazioneDomicilio');
    expect(r.infortunio).not.toHaveProperty('oraEvento');
  });

  it('all’estero il nome del comune, senza CAP e ASL', () => {
    const c = minimalInjury();
    c.worker.residence = {
      street: 'Rue Imaginaire',
      number: '3',
      postalCode: '00000',
      asl: 'XX001',
      place: { nation: 'z999', foreignTown: 'Città immaginaria' },
    };
    c.worker.domicile = {
      street: 'Via del Domicilio',
      number: '4',
      postalCode: '00000',
      asl: 'XX002',
      place: { nation: INAIL_ITALY, istatCode: '000002' },
    };
    c.event.location = { nation: 'Z999', foreignTown: 'Porto immaginario' };
    const r = cmiRequestOf(c);
    expect(request(r)).toEqual([]);
    expect(r.anagrafica).toMatchObject({
      nazioneResidenza: 'Z999',
      comuneEsteroResidenza: 'Città immaginaria',
      nazioneDomicilio: INAIL_ITALY,
      comuneDomicilio: '000002',
      capDomicilio: '00000',
      aslDomicilio: 'XX002',
    });
    expect(r.anagrafica).not.toHaveProperty('capResidenza');
    expect(r.anagrafica).not.toHaveProperty('aslResidenza');
    expect(r.anagrafica).not.toHaveProperty('comuneResidenza');
    expect(r.infortunio).toMatchObject({
      nazioneEvento: 'Z999',
      comuneEsteroEvento: 'Porto immaginario',
    });
    expect(r.infortunio).not.toHaveProperty('comuneEvento');
  });

  it('la prognosi: periodo, assente, riservata, nessuna; il decesso con autopsia e riscontro', () => {
    const of = (over: Parameters<typeof minimalInjury>[0]) =>
      cmiRequestOf(minimalInjury(over)).datiSanitari;
    expect(of({ prognosis: { kind: 'absent' } })).toMatchObject({
      assenzaPrognosi: true,
      prognosiRiservata: false,
    });
    expect(of({ prognosis: { kind: 'absent' } })).not.toHaveProperty('prognosiDal');
    const reserved = of({ prognosis: { kind: 'reserved', start: '2026-12-02' } });
    expect(reserved).toMatchObject({
      prognosiRiservata: true,
      assenzaPrognosi: false,
      prognosiDal: '02/12/2026',
    });
    expect(reserved).not.toHaveProperty('prognosiAl');
    const infectious = of({ infectiousDisease: true, prognosis: { kind: 'none' } });
    expect(infectious).toMatchObject({
      malattiaInfettiva: 'SI',
      assenzaPrognosi: false,
      prognosiRiservata: false,
    });
    const dead = of({
      deathDate: '2026-12-02',
      judicialAutopsy: true,
      diagnosticFinding: false,
      prognosis: { kind: 'normal', start: '2026-12-01', end: '2026-12-02' },
    });
    expect(dead).toMatchObject({
      dataDecesso: '02/12/2026',
      autopsiaGiudiziaria: true,
      riscontroDiagnostico: false,
    });
    // Senza la data del decesso autopsia e riscontro non valgono, come nel file XML.
    expect(of({ judicialAutopsy: true, diagnosticFinding: true })).toMatchObject({
      autopsiaGiudiziaria: false,
      riscontroDiagnostico: false,
    });
  });

  it('date nel formato gg/mm/aaaa, nei due versi', () => {
    expect(cmiDate('2026-05-13')).toBe('13/05/2026');
    expect(() => cmiDate('13/05/2026')).toThrow();
    expect(cmiDateToIso('13/05/2026')).toBe('2026-05-13');
    expect(cmiDateToIso('2026-05-13')).toBeNull();
    expect(cmiDateToIso(null)).toBeNull();
  });

  it('la risposta, con la sede letta anche come la scrive il foglio delle specifiche', () => {
    const ok = cmiResponseOf({
      idCertificato: '1000001',
      idEsterno: '7',
      protocollo: 'E.INAIL.00000.02/12/2026.0000001',
      sedeInail: '00000-SEDE DI PROVA',
      codFis: 'NVNLRT85L09X001Z',
      dataEvento: '01/12/2026',
      dataInvio: '02/12/2026',
      warnings: [],
      errors: [],
    });
    expect(ok).toMatchObject({
      protocollo: 'E.INAIL.00000.02/12/2026.0000001',
      sedeInail: '00000-SEDE DI PROVA',
      errors: [],
    });
    expect(cmiResponseOf({ sedeinail: '00000-SEDE DI PROVA' }).sedeInail).toBe(
      '00000-SEDE DI PROVA',
    );
    const ko = cmiResponseOf({
      idCertificato: null,
      protocollo: null,
      warnings: [],
      errors: ['E0100071002', ' ', 7],
    });
    expect(ko).toMatchObject({ idCertificato: null, protocollo: null, errors: ['E0100071002'] });
    expect(cmiResponseOf('non è JSON')).toMatchObject({
      protocollo: null,
      errors: [],
      warnings: [],
    });
  });
});

describe('codifica degli errori dell’INAIL, versione 1.5 (D319)', () => {
  it('l’esempio del foglio «Struttura messaggio»', () => {
    expect(decodeInailMessage('E0100071002')).toEqual({
      code: 'E0100071002',
      kind: 'E',
      subject: 'ANAGRAFICA LAVORATORE',
      field: 'CODICE ISTAT COMUNE DI NASCITA',
      message: 'errato e/o contenente caratteri non validi',
      text: 'ANAGRAFICA LAVORATORE, CODICE ISTAT COMUNE DI NASCITA: errato e/o contenente caratteri non validi',
    });
  });

  it('il campo 0000 è il certificato intero; le parti sconosciute restano codici', () => {
    expect(decodeInailMessage('e0000000039').text).toBe('GENERALE: Certificato duplicato');
    expect(decodeInailMessage('W0600000140')).toMatchObject({
      kind: 'W',
      subject: 'DATI SANITARI',
    });
    expect(decodeInailMessage('E9990001999').text).toBe('soggetto 999, campo 0001: messaggio 999');
    expect(decodeInailMessage('ERRORE')).toMatchObject({ kind: null, text: 'ERRORE' });
  });
});
