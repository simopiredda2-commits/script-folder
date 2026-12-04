import { describe, expect, it } from 'vitest';
import {
  buildPssCda,
  derivedUuid,
  hl7Date,
  hl7Time,
  itDate,
  unitLabel,
  type CdaFamilyCondition,
  type CdaProblem,
  type PssCdaInput,
} from '../src/fse/cda';
import { sampleInput } from './helpers/pss-esempio';
import { pssSchematron } from '../src/fse/schematron';

const check = (input: PssCdaInput) => pssSchematron().validate(buildPssCda(input));

describe('documento CDA2 del Profilo Sanitario Sintetico', () => {
  it('con tutte le sezioni rispetta lo schematron ufficiale: nessun errore, nessun avviso', () => {
    const r = check(sampleInput());
    expect(r.errors.map((e) => e.message)).toEqual([]);
    expect(r.warnings.map((w) => w.message)).toEqual([]);
  });

  it('stati del problema (D313): ricorrente attivo, non attivo aperto, risolto chiuso', () => {
    const problems: CdaProblem[] = [
      {
        id: '00000000-0000-4000-8000-000000000041',
        code: { code: '493.90', system: 'ICD9CM', display: 'Asma, tipo non specificato' },
        text: 'Asma',
        state: 'active',
        stateLabel: 'Ricorrente',
        chronic: true,
        onsetOn: '2015-03-01',
      },
      {
        id: '00000000-0000-4000-8000-000000000042',
        code: { code: '401.9', system: 'ICD9CM', display: 'Ipertensione essenziale' },
        text: 'Ipertensione',
        state: 'inactive',
        stateLabel: 'Non attivo',
        chronic: true,
        onsetOn: '2010-05-01',
      },
      {
        id: '00000000-0000-4000-8000-000000000043',
        code: { code: '250.00', system: 'ICD9CM', display: 'Diabete mellito tipo II' },
        text: 'Diabete',
        state: 'resolved',
        stateLabel: 'Risolto',
        chronic: false,
        onsetOn: '2019-06-01',
        resolvedOn: '2020-06-01',
      },
    ];
    const input = sampleInput({ problems });
    const r = check(input);
    expect(r.errors.map((e) => e.message)).toEqual([]);
    const xml = buildPssCda(input);
    const entryOf = (id: string) => {
      const at = xml.indexOf(id);
      return xml.slice(xml.lastIndexOf('<entry>', at), xml.indexOf('</entry>', at));
    };
    // Ricorrente: stato clinico attivo (LA16666-2), problema aperto, senza fine.
    const recurrent = entryOf('00000000-0000-4000-8000-000000000041');
    expect(recurrent).toContain('code="LA16666-2"');
    expect(recurrent).toMatch(/<statusCode code="active"\/>/);
    expect(recurrent).not.toContain('<high');
    // Non attivo: stato clinico non attivo (LA18632-2), ma il problema resta aperto, senza fine.
    const inactive = entryOf('00000000-0000-4000-8000-000000000042');
    expect(inactive).toContain('code="LA18632-2"');
    expect(inactive).toMatch(
      /<act classCode="ACT" moodCode="EVN">[\s\S]*?<statusCode code="active"\/>/,
    );
    expect(inactive).not.toContain('<high');
    // Risolto: non attivo, chiuso con la data di risoluzione.
    const resolved = entryOf('00000000-0000-4000-8000-000000000043');
    expect(resolved).toContain('code="LA18632-2"');
    expect(resolved).toContain('<statusCode code="completed"/>');
    expect(resolved).toContain('<high value="20200601"/>');
    // Nella tabella leggibile, la parola dello stato in cartella.
    for (const word of ['Ricorrente', 'Non attivo', 'Risolto'])
      expect(xml).toContain(`<td>${word}</td>`);
  });

  it('senza dati nelle sezioni obbligatorie: l’assenza scritta con i codici ufficiali', () => {
    const r = check(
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
    expect(r.errors.map((e) => e.message)).toEqual([]);
  });

  it('una versione nuova sostituisce la precedente (relatedDocument RPLC)', () => {
    const v2 = sampleInput();
    v2.document = {
      ...v2.document,
      id: { root: '2.999.1.1', extension: 'PSS.2' },
      version: 2,
      replaces: { root: '2.999.1.1', extension: 'PSS.1' },
    };
    expect(check(v2).errors).toEqual([]);
    // Senza il riferimento alla precedente lo schematron la rifiuta.
    expect(
      check({ ...v2, document: { ...v2.document, replaces: null } }).errors.map((e) => e.code),
    ).toContain('ERRORE-9');
  });

  it('il testo del medico non rompe il documento', () => {
    const xml = buildPssCda(sampleInput());
    expect(xml).toContain('Orticaria diffusa &amp; prurito &lt;grave&gt;');
    expect(xml).not.toContain('<grave>');
  });

  it('il testo leggibile è in italiano; i codici restano quelli ufficiali', () => {
    const xml = buildPssCda(sampleInput());
    // Per chi legge: via in italiano, mmHg, date come le scrive un medico italiano.
    expect(xml).toContain('<td>per bocca</td>');
    expect(xml).toMatch(/<td>\d+ mmHg<\/td>/);
    expect(xml).toContain('<td>01/11/2026</td>');
    expect(xml).toContain('<td>dal 01/03/2020</td>');
    expect(xml).not.toMatch(/<td>[^<]*mm\[Hg\][^<]*<\/td>/);
    expect(xml).not.toMatch(/<td>[^<]*\d{4}-\d{2}-\d{2}[^<]*<\/td>/);
    // Per la macchina: codici, nomi e unità dei dizionari ufficiali.
    expect(xml).toContain('displayName="Swallow, oral"');
    expect(xml).toContain('unit="mm[Hg]"');
    expect(itDate('2026-11-18')).toBe('18/11/2026');
    expect(unitLabel('mm[Hg]')).toBe('mmHg');
  });

  it('date e ore nel formato HL7, nel fuso di Roma', () => {
    expect(hl7Time(new Date('2026-11-18T09:30:00Z'))).toBe('20261118103000+0100');
    expect(hl7Time(new Date('2026-07-01T09:30:00Z'))).toBe('20260701113000+0200');
    expect(hl7Date('2026-11-18')).toBe('20261118');
  });
});

/** Guida HL7 Italia v1.5, dove non contrasta con lo schematron del Ministero (D281). */
describe('Profilo secondo la guida HL7 Italia v1.5', () => {
  const OID = /^[0-2](\.(0|[1-9]\d*))*$/;
  const UUID = /^[A-Fa-f\d]{8}-[A-Fa-f\d]{4}-[A-Fa-f\d]{4}-[A-Fa-f\d]{4}-[A-Fa-f\d]{12}$/;
  const ABSENT = {
    allergies: { absent: 'no-known-allergies' },
    therapies: { absent: 'no-medication-info' },
    problems: { absent: 'no-known-problems' },
    familyHistory: { absent: 'no-problem-info' },
  } as const;
  /** Le radici di tutti gli `id`, e quelle senza extension (le voci e le loro osservazioni). */
  const ids = (xml: string) => {
    const all = [...xml.matchAll(/<id root="([^"]*)"( extension="[^"]*")?/g)];
    return {
      roots: all.map((m) => m[1]!),
      entries: all.filter((m) => !m[2]).map((m) => m[1]!),
    };
  };

  it('il modello del documento dichiara la versione 1.5', () => {
    expect(buildPssCda(sampleInput())).toContain(
      '<templateId root="2.16.840.1.113883.2.9.10.1.4.1.1" extension="1.5"',
    );
  });

  it('procedura senza codice e visita senza struttura: solo gli avvisi dello schematron (D309)', () => {
    const r = check(
      sampleInput({
        procedures: [{ ...sampleInput().procedures![1]!, code: null }],
        encounters: [{ ...sampleInput().encounters![1]!, facility: null }],
      }),
    );
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.message.split('|')[0])).toEqual(['WA001', 'W002']);
  });

  it('l’assenza di allergie usa il sistema di codici della guida, che il Ministero accetta', () => {
    const xml = buildPssCda(sampleInput(ABSENT));
    expect(xml).toContain('code="OINT" codeSystem="2.16.840.1.113883.1.11.19700"');
    expect(check(sampleInput(ABSENT)).errors).toEqual([]);
  });

  it('l’indirizzo del custode dice l’uso, come vuole la guida', () => {
    const xml = buildPssCda(sampleInput());
    const custodian = /<custodian>.*<\/custodian>/s.exec(xml)![0];
    expect(custodian).toContain('<addr use="WP">');
  });

  it('l’id del documento dice chi assegna la radice, quando si sa (D351)', () => {
    const base = sampleInput();
    const named = sampleInput({ document: { ...base.document, idAuthority: 'Ente di prova' } });
    const docId = (i: PssCdaInput) =>
      /<ClinicalDocument[\s\S]*?(<id [^>]*>)/.exec(buildPssCda(i))![1];
    expect(docId(named)).toContain('assigningAuthorityName="Ente di prova"');
    expect(docId(base)).not.toContain('assigningAuthorityName');
    expect(check(named).errors).toEqual([]);
  });

  it('chi firma ha un solo recapito: la PEC, poi la posta, poi il telefono (D351)', () => {
    const legal = (i: PssCdaInput) =>
      /<legalAuthenticator>.*<\/legalAuthenticator>/s.exec(buildPssCda(i))![0];
    const base = sampleInput();
    const t = base.author.telecoms;
    expect(legal(base).match(/<telecom /g)).toHaveLength(1);
    expect(legal(base)).toContain('mailto:medico@pec.invalid');
    const noPec = sampleInput({ author: { ...base.author, telecoms: { ...t, pec: null } } });
    expect(legal(noPec)).toContain('mailto:studio@esempio.invalid');
    const phone = sampleInput({ author: { ...base.author, telecoms: { phone: t.phone } } });
    expect(legal(phone)).toContain('tel:0000000000');
    expect(/<author>.*<\/author>/s.exec(buildPssCda(base))![0].match(/<telecom /g)).toHaveLength(3);
  });

  it('l’anamnesi familiare ha la data in cui è stata rilevata, se c’è (D351)', () => {
    const [f] = sampleInput().familyHistory as CdaFamilyCondition[];
    const dated = sampleInput({ familyHistory: [{ ...f!, recordedOn: '2026-09-01' }] });
    const obs = (i: PssCdaInput) =>
      /4\.3\.16\.2"\/>(?:(?!<\/observation>).)*/s.exec(buildPssCda(i))![0];
    expect(obs(dated)).toContain('<effectiveTime value="20260901"/>');
    expect(obs(sampleInput())).toContain('<effectiveTime nullFlavor="UNK"/>');
    expect(check(dated).errors).toEqual([]);
  });

  it('esenzioni, dispositivi, ricoveri e reti come nei modelli chiusi della guida (D351)', () => {
    const xml = buildPssCda(sampleInput());
    // Esenzione: dopo il codice lo stato, senza testo.
    expect(xml).toMatch(/4\.3\.17\.1"\/><id [^>]*\/><code [^>]*\/><statusCode /);
    expect(xml).not.toMatch(/4\.3\.17\.1"\/><id [^>]*\/><code [^>]*\/><text>/);
    // Dispositivo: modello, codice e data.
    expect(xml).toMatch(
      /4\.3\.9\.1"\/><code [^>]*><originalText><reference value="#dsp-1"\/><\/originalText><\/code><effectiveTime /,
    );
    expect(xml).not.toMatch(/4\.3\.9\.1"\/><id /);
    // Struttura del ricovero con classCode.
    const body = xml.slice(xml.indexOf('<structuredBody>'));
    expect(body).toContain('<representedOrganization classCode="ORG"><name>');
    expect(body).not.toContain('<representedOrganization>');
    // Rete con il codice: niente testo; senza codice il testo resta il legame con la tabella.
    expect(xml).toMatch(/displayName="Rete IMA"\/><statusCode /);
    expect(xml).toContain(
      '<code nullFlavor="OTH"><originalText><reference value="#ret-2"/></originalText></code><text><reference value="#ret-2"/></text>',
    );
  });

  it('ogni identificativo è un OID o un UUID, anche nelle voci di assenza', () => {
    for (const xml of [buildPssCda(sampleInput()), buildPssCda(sampleInput(ABSENT))]) {
      const bad = ids(xml).roots.filter((r) => !OID.test(r) && !UUID.test(r));
      expect(bad).toEqual([]);
    }
  });

  it('gli identificativi delle voci sono unici nel documento e sempre gli stessi', () => {
    for (const input of [sampleInput(), sampleInput(ABSENT)]) {
      const { entries } = ids(buildPssCda(input));
      expect(entries.length).toBeGreaterThan(3);
      expect(new Set(entries).size).toBe(entries.length);
      expect(ids(buildPssCda(input)).entries).toEqual(entries);
    }
    // Le voci di assenza di un altro documento hanno identificativi loro (le voci della cartella,
    // come i parametri, restano quelle della cartella).
    const onlyAbsent = {
      ...ABSENT,
      vitals: [],
      lifestyle: [],
      motorCapacity: null,
      exemptions: [],
      vaccinations: [],
      pregnancies: [],
      labResults: [],
      devices: [],
      carePlan: [],
      procedures: [],
      encounters: [],
      organDonation: null,
      diseaseNetworks: [],
    };
    const other = sampleInput(onlyAbsent);
    other.document = { ...other.document, id: { root: '2.999.1.1', extension: 'PSS.9' } };
    const a = ids(buildPssCda(sampleInput(onlyAbsent))).entries;
    const b = ids(buildPssCda(other)).entries;
    expect(a).toHaveLength(6);
    expect(a.filter((x) => b.includes(x))).toEqual([]);
  });

  it('ogni rimando porta a un testo della sua sezione, e proprio a quello della voce (D322)', () => {
    const xml = buildPssCda(sampleInput());
    // I testi con l'ID, tolti i segni dei caratteri speciali.
    const unescape = (t: string) =>
      t
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&');
    for (const sec of xml.split('<section').slice(1)) {
      const body = sec.slice(0, sec.indexOf('</section>'));
      const [narrative = '', entries = ''] = body.split('</text>');
      const ids = new Set([...narrative.matchAll(/ ID="([^"]+)"/g)].map((m) => m[1]));
      const refs = [...entries.matchAll(/<reference value="#([^"]+)"\/>/g)].map((m) => m[1]!);
      expect(refs.filter((r) => !ids.has(r))).toEqual([]);
    }
    const texts = new Map(
      [...xml.matchAll(/<content ID="([^"]+)">([^<]*)<\/content>/g)].map((m) => [
        m[1]!,
        unescape(m[2]!),
      ]),
    );
    const entry = (template: string, n = 0) => {
      const parts = xml.split(`<templateId root="${template}"/>`);
      return parts[n + 1]!;
    };
    const firstRef = (part: string, before: string) =>
      /#([^"]+)"/.exec(part.slice(part.indexOf(before)))![1]!;
    // La reazione dell'allergia: il commento rimanda alla sua cella, non al nome dell'agente.
    const allergyComment = entry('2.16.840.1.113883.2.9.10.1.4.3.1.7');
    expect(texts.get(firstRef(allergyComment, '<text>'))).toBe(
      'Orticaria diffusa & prurito <grave>',
    );
    // La terapia: la descrizione è come si prende; il farmaco ha il suo rimando nel codice.
    const therapy = entry('2.16.840.1.113883.2.9.10.1.4.3.2.1');
    expect(texts.get(firstRef(therapy, '<text>'))).toBe('1 compressa al mattino');
    const therapies = sampleInput().therapies;
    expect(Array.isArray(therapies)).toBe(true);
    expect(texts.get(firstRef(therapy, '<originalText>'))).toBe(
      Array.isArray(therapies) ? therapies[0]!.drug.name : null,
    );
    // Lo stile di vita: il valore rimanda a che cosa, non al fattore.
    const lifestyle = xml.slice(xml.indexOf('29762-2'));
    expect(
      texts.get(firstRef(lifestyle.slice(lifestyle.indexOf('<value')), '<originalText>')),
    ).toBe('Ex fumatrice dal 2015');
    // Il ricovero: la descrizione è il motivo, quando c'è; senza motivo, il tipo.
    const encounters = xml.slice(xml.indexOf('46240-8'));
    const encounterTexts = [
      ...encounters.matchAll(/<encounter[^>]*>[\s\S]*?<text><reference value="#([^"]+)"/g),
    ].map((m) => texts.get(m[1]!));
    const input = sampleInput();
    expect(encounterTexts).toEqual(input.encounters!.map((e) => e.reason ?? e.type.display));
  });

  it('l’identificativo ricavato è un UUID della versione 5', () => {
    const u = derivedUuid('prova');
    expect(u).toMatch(/^[\da-f]{8}-[\da-f]{4}-5[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    expect(derivedUuid('prova')).toBe(u);
    expect(derivedUuid('prova2')).not.toBe(u);
  });
});
