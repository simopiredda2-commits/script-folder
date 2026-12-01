import { describe, expect, it } from 'vitest';
import { buildPssCda } from '../src/fse/cda';
import { validateCdaSchema } from '../src/fse/xsd';
import { sampleInput } from './helpers/pss-esempio';

/**
 * Lo XSD del Gateway (D305): prima delle regole dello schematron, il Gateway controlla la sintassi
 * del CDA2 con gli schemi `POCD_MT000040UV02` di `it-fse-catalogs`.
 */
describe('CDA2 del Profilo e XSD del Gateway (D305)', () => {
  it('il Profilo con tutte le sezioni rispetta lo XSD', async () => {
    const r = await validateCdaSchema(buildPssCda(sampleInput()));
    expect(r.errors).toEqual([]);
    expect(r.valid).toBe(true);
  });

  it('anche senza dati nelle sezioni, con l’assenza scritta con i codici ufficiali', async () => {
    const xml = buildPssCda(
      sampleInput({
        allergies: { absent: 'no-known-allergies' },
        therapies: { absent: 'no-medication-info' },
        problems: { absent: 'no-known-problems' },
        familyHistory: { absent: 'no-problem-info' },
        vitals: [],
        lifestyle: [],
        motorCapacity: null,
      }),
    );
    const r = await validateCdaSchema(xml);
    expect(r.errors).toEqual([]);
  });

  it('un elemento fuori posto non passa: l’errore dice quale e dove', async () => {
    // Il titolo prima del codice del documento: lo XSD vuole l'ordine id, code, title.
    const xml = buildPssCda(sampleInput());
    const title = /<title>[^<]*<\/title>/.exec(xml)![0];
    const broken = xml.replace(title, '').replace(/<code /, `${title}<code `);
    const r = await validateCdaSchema(broken);
    expect(r.valid).toBe(false);
    expect(r.errors[0]!.message).toMatch(/title/);
    expect(r.errors[0]!.line).toBeGreaterThan(0);
  });
});
