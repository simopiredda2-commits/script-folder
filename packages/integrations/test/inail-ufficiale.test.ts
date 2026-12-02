import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOMParser, type Element } from '@xmldom/xmldom';
import {
  WORK_INJURY_FILE_MAX,
  WORK_INJURY_LIMITS,
  WORK_INJURY_PATTERNS,
  WORK_INJURY_SCHEMA_VERSION,
  WORK_INJURY_TYPES,
} from '@mmg/domain';
import { describe, expect, it } from 'vitest';

/**
 * Lo schema dei certificati di infortunio dell'INAIL (D318): copia identica a quella della pagina
 * ufficiale, e le costanti del dominio uguali a quelle dello schema, così uno schema nuovo che
 * cambia una lunghezza o un formato fa diventare rossa questa prova.
 */
const dir = join(import.meta.dirname, '..', 'inail-ufficiale');
const SCHEMA = 'CertificatiInfortunioOffLineV2_1.xml';
/** Descrittore OpenAPI e codifica degli errori del servizio dei gestionali (D319). */
const DESCRIPTOR = 'CMI-CertificatoMedicoInfortunioGest-descrittore-1.0';
const ERROR_CODES = '20260513-CMI-CodificaErrori_v1.5.xlsx';
const OFFICIAL = [SCHEMA, DESCRIPTOR, ERROR_CODES];
const XS = 'http://www.w3.org/2001/XMLSchema';

function readSums(): Map<string, string> {
  const sums = new Map<string, string>();
  for (const line of readFileSync(join(dir, 'SHA256SUMS'), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(line);
    if (!m) throw new Error(`Riga di SHA256SUMS non valida: ${line}`);
    sums.set(m[2]!, m[1]!);
  }
  return sums;
}

const schema = new DOMParser().parseFromString(readFileSync(join(dir, SCHEMA), 'utf8'), 'text/xml');

function byName(tag: string, name: string): Element {
  const all = schema.getElementsByTagNameNS(XS, tag);
  for (let i = 0; i < all.length; i++) if (all[i]!.getAttribute('name') === name) return all[i]!;
  throw new Error(`Nello schema manca ${tag} ${name}`);
}

/** Il valore di un facet (maxLength, pattern, enumeration…) di un tipo semplice. */
function facets(type: string, facet: string): string[] {
  const found = byName('simpleType', type).getElementsByTagNameNS(XS, facet);
  return Array.from({ length: found.length }, (_, i) => found[i]!.getAttribute('value')!);
}

describe('schema ufficiale dei certificati di infortunio (D318)', () => {
  const sums = readSums();

  it.each([...sums.entries()])('%s è identico alla copia letta', (file, expected) => {
    const actual = createHash('sha256')
      .update(readFileSync(join(dir, file)))
      .digest('hex');
    expect(actual).toBe(expected);
  });

  it('nella cartella ci sono solo i file ufficiali, le impronte e la nota', () => {
    expect(readdirSync(dir).sort()).toEqual([...OFFICIAL, 'README.md', 'SHA256SUMS'].sort());
    expect([...sums.keys()].sort()).toEqual([...OFFICIAL].sort());
  });

  it('versione, numero di certificati per file e tipi come nello schema', () => {
    expect(facets('VersioneType', 'pattern')).toEqual([WORK_INJURY_SCHEMA_VERSION]);
    const list = byName('complexType', 'ElencoCertificatiType').getElementsByTagNameNS(
      XS,
      'element',
    );
    expect(list[0]!.getAttribute('ref')).toBe('Certificato_Medico');
    expect(Number(list[0]!.getAttribute('maxOccurs'))).toBe(WORK_INJURY_FILE_MAX);
    expect(facets('PCDType', 'enumeration')).toEqual([...WORK_INJURY_TYPES]);
    expect(facets('SINOType', 'enumeration')).toEqual(['S', 'N']);
  });

  it('le lunghezze massime del dominio sono quelle dello schema', () => {
    const types: Record<keyof typeof WORK_INJURY_LIMITS, string[]> = {
      identifier: ['IdentificativoCertificatoType'],
      name: ['Stringa30Type', 'Stringa30TypeNoBlank'],
      citizenship: ['Stringa80Type'],
      careOf: ['Stringa80Type'],
      street: ['IndirizzoType', 'IndirizzoDatoreType'],
      foreignTown: ['Stringa70Type'],
      task: ['Stringa70Type'],
      employer: ['RagioneSocialeType'],
      eventPlace: ['Stringa130Type'],
      diagnosis: ['Stringa400Type'],
      prescriptions: ['Stringa400Type'],
      doctorNotes: ['Stringa400Type'],
      priorInjuries: ['Stringa400Type'],
      disabilities: ['Stringa400Type'],
      hospital: ['Stringa400Type'],
      objectiveExam: ['Stringa600Type'],
      causes: ['Stringa600Type'],
      examsDone: ['Stringa600Type'],
      email: ['EmailType'],
      nation: ['NazioneType'],
    };
    for (const [key, names] of Object.entries(types))
      for (const name of names)
        expect(Number(facets(name, 'maxLength')[0]), `${key} (${name})`).toBe(
          WORK_INJURY_LIMITS[key as keyof typeof WORK_INJURY_LIMITS],
        );
  });

  it('i formati del dominio sono quelli dello schema', () => {
    const types: [keyof typeof WORK_INJURY_PATTERNS, string][] = [
      ['istat', 'IstatType'],
      ['postalCode', 'CapType'],
      ['asl', 'AslType'],
      ['houseNumber', 'CivicoType'],
      ['phonePrefix', 'PrefInternazionaleType'],
      ['phoneNumber', 'NumTelefonoType'],
      ['email', 'EmailType'],
    ];
    for (const [key, name] of types) {
      // Lo schema scrive il punto nella classe come «\.», il dominio come «.»: è lo stesso.
      const xsd = facets(name, 'pattern')[0]!.replace('[^\\.]', '[^.]');
      expect(WORK_INJURY_PATTERNS[key].source, `${key} (${name})`).toBe(`^${xsd}$`);
    }
  });
});
