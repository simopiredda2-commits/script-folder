import { beforeAll, describe, expect, it } from 'vitest';
import {
  accreditationCases,
  KO_MUTATIONS,
  missingSections,
  mutatedCda,
  runPssAccreditation,
  type CaseRun,
} from '../src/fse/accreditation';
import { buildPssCda } from '../src/fse/cda';
import type { FseCaller } from '../src/fse/gateway';
import { SIMULATED_FSE_AUDIENCE, SIMULATED_FSE_ORGANIZATIONS } from '../src/fse/gateway-simulator';
import { sampleInput } from './helpers/pss-esempio';

/** Accreditamento al Gateway FSE 2.0, fase 1 in locale (D305). */
const data = accreditationCases();
const [organizationId, organizationName] = Object.entries(SIMULATED_FSE_ORGANIZATIONS)[0]!;
const caller: FseCaller = {
  audience: SIMULATED_FSE_AUDIENCE,
  fiscalCode: 'MDCPRV65B12X001Y',
  role: 'APR',
  organizationId,
  organizationName,
  locality: 'STUDIO DI PROVA^^^^^&2.999.3&ISO^^^^000001',
  application: { id: 'PROGRAMMA-PROVA', vendor: 'FORNITORE DI PROVA', version: '0.0.0' },
};

describe('casi del Profilo nella checklist del Ministero (D305)', () => {
  it('checklist 9.1.1: 22 casi del Profilo, con le sezioni dei casi OK e i codici fiscali ammessi', () => {
    expect(data.source.checklist.version).toBe('9.1.1');
    expect(data.source.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(data.cases.map((c) => c.id)).toEqual([
      30, 38, 46, 175, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 469,
      476, 477, 478,
    ]);
    expect(data.cases.filter((c) => c.expected === 'OK').map((c) => c.id)).toEqual([476, 477, 478]);
    // Il caso 476 vuole quindici sezioni, il 477 anche parametri vitali ed esami.
    expect(data.requiredSections['476']).toHaveLength(15);
    expect(data.requiredSections['477']!.map((s) => s.code)).toEqual(
      expect.arrayContaining([
        '8716-3',
        '30954-2',
        ...data.requiredSections['476']!.map((s) => s.code),
      ]),
    );
    expect(data.fiscalCodes).toHaveLength(10);
  });

  it('ogni caso KO del documento ha il suo guasto', () => {
    const documentKo = data.cases.filter((c) => /_CDA2_PSS_CT\d+_KO$/.test(c.name));
    expect(documentKo).toHaveLength(16);
    for (const c of documentKo) {
      const n = Number(/_CT(\d+)_KO$/.exec(c.name)![1]);
      expect(KO_MUTATIONS[n], c.name).toBeDefined();
    }
  });

  it('il guasto si applica al documento del programma, o si dice che non si può', () => {
    const xml = buildPssCda(sampleInput());
    expect(mutatedCda(xml, 22)).not.toContain('<confidentialityCode');
    expect(mutatedCda(xml, 6)).toContain('extension="prvpzn70a41x001x"');
    // Il programma non scrive i contatti dei familiari: il caso 11 non si produce.
    expect(mutatedCda(xml, 11)).toBeNull();
  });

  it('le sezioni mancanti si riconoscono dal codice', () => {
    const xml = buildPssCda(sampleInput());
    expect(
      missingSections(xml, [
        { label: 'Allergie_Intolleranze', code: '48765-2' },
        { label: 'Vaccinazioni', code: '11369-6' },
        { label: 'Piani_di_cura', code: '18776-5' },
      ]),
    ).toEqual([{ label: 'Piani_di_cura', code: '18776-5' }]);
  });
});

describe('giro locale dei casi del Profilo (D305)', () => {
  let runs: CaseRun[];
  beforeAll(async () => {
    runs = await runPssAccreditation({
      cases: data.cases,
      requiredSections: data.requiredSections,
      input: sampleInput(),
      caller,
      now: () => new Date('2026-11-18T10:00:00Z'),
    });
  }, 120_000);
  const byId = (id: number) => runs.find((r) => r.id === id)!;

  it('token senza purpose_of_use o con action_id «TEST»: il simulatore risponde 403', () => {
    for (const id of [30, 38]) {
      const r = byId(id);
      expect(r.kind).toBe('token-ko');
      expect(r.gateway).toMatchObject({ outcome: 'problem', status: 403 });
      expect(r.passed).toBe(true);
    }
  });

  it('timeout: nessuna risposta in tempo', () => {
    expect(byId(46)).toMatchObject({ kind: 'timeout', passed: true });
    expect(byId(46).gateway).toMatchObject({ outcome: 'timeout' });
  });

  it('i guasti che il programma può avere li trova lo schematron prima del Gateway', () => {
    // 183: la vaccinazione senza stato, da quando il Profilo scrive le vaccinazioni (D307).
    for (const id of [175, 177, 178, 181, 183, 185, 186, 187, 188, 190, 469]) {
      const r = byId(id);
      expect(r.schematronErrors.length, String(id)).toBeGreaterThan(0);
      expect(r.passed, String(id)).toBe(true);
    }
    // Il sesso e lo stato funzionale fuori dizionario li trova il controllo dei dizionari.
    for (const id of [179, 189]) {
      expect(byId(id).gateway, String(id)).toMatchObject({
        outcome: 'problem',
        status: 400,
      });
    }
  });

  it('i casi su elementi che il programma non scrive non si producono', () => {
    for (const id of [180, 184]) {
      const r = byId(id);
      expect(r.produced, String(id)).toBe(false);
      expect(r.summary).toMatch(/^Non si può produrre/);
    }
  });

  it('lo stato funzionale senza dati non lo vede nessun controllo locale (caso 182)', () => {
    const r = byId(182);
    expect(r.produced).toBe(true);
    expect(r.passed).toBe(false);
    expect(r.summary).toMatch(/non trovato dai controlli locali/);
  });

  it('casi 476 e 477: documento valido, ma mancano le sezioni che il programma non scrive', () => {
    const r476 = byId(476);
    expect(r476.xsdErrors).toEqual([]);
    expect(r476.schematronErrors).toEqual([]);
    expect(r476.gateway).toMatchObject({ outcome: 'ok', status: 201 });
    expect(r476.passed).toBe(false);
    // Le sezioni con i dati già in cartella ci sono (D307); mancano le sei nuove.
    const missing = ['18776-5', '42348-3', '46240-8', '46264-8', '47519-4', 'PSSIT99'];
    expect(r476.missingSections.map((s) => s.code).sort()).toEqual(missing);
    expect(
      byId(477)
        .missingSections.map((s) => s.code)
        .sort(),
    ).toEqual(missing);
  });

  it('caso 478, solo sezioni obbligatorie: valido', () => {
    expect(byId(478)).toMatchObject({ passed: true, missingSections: [] });
  });
});
