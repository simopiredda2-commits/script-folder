import { buildFiscalCode } from '@mmg/domain';
import { describe, expect, it } from 'vitest';
import {
  classifyMaternityCode,
  loadRulesets,
  maternityExemptions,
  maternityPeriodStart,
  type LineContext,
  type MaternityServiceEntry,
} from '../../../src';
import { ctx, line, of, run } from '../../helpers/contesto';

/**
 * R32, l'esenzione per la tutela della maternità sulla ricetta specialistica (D425): i codici del
 * Piemonte (M00, M con la settimana, M50, M99) e le voci dell'allegato 10 del DPCM LEA come le
 * scrive la trascrizione (`packages/reference/data/trascrizioni/lea/allegato-10-maternita.csv`).
 * Pazienti inventati (regola 1).
 */
const PIEMONTE = 'piemonte';
const DAY = '2026-12-09';
const A10A =
  'PRESTAZIONI SPECIALISTICHE PER LA TUTELA DELLA MATERNITA’ RESPONSABILE, ESCLUSE DALLA PARTECIPAZIONE AL COSTO IN FUNZIONE PRECONCEZIONALE';
const A10B =
  'PRESTAZIONI SPECIALISTICHE PER IL CONTROLLO DELLA GRAVIDANZA FISIOLOGICA, ESCLUSE DALLA PARTECIPAZIONE AL COSTO';
const WOMAN = '1. Prestazioni specialistiche per la donna';
const MAN = '2. Prestazioni specialistiche per l’uomo';
const HB = 'In caso di donna (partner) eterozigote per emoglobinopatie';
const COUPLE = '3. Prestazioni specialistiche per la coppia';
const ABORTIONS =
  '4. Dopo due aborti consecutivi o pregresse patologie della gravidanza con morte perinatale, o anamnesi familiare positiva per patologie ereditarie, su prescrizione dello specialista ginecologo o genetista medico:';
const FIRST =
  'All’inizio della gravidanza, possibilmente nel PRIMO TRIMESTRE (entro 13 settimane+6 gg.), e comunque al primo controllo:';
const PAP =
  '(1) Se non effettuato nei tre anni precedenti nella fascia d’età dello screening (>25 anni)';
const NT = 'Da eseguire esclusivamente tra 11 settimane + 0 gg e 13 settimane +6 gg';
const MORPHO = 'da eseguire tra 19 settimane + 0 e 21 settimane + 0';

const entry = (
  annex: '10A' | '10B',
  subsection: string | null,
  group: string | null,
  code: string,
  extra: Partial<MaternityServiceEntry> = {},
): MaternityServiceEntry => ({
  annex,
  section: annex === '10A' ? A10A : A10B,
  subsection,
  group,
  entryType: 'prestazione',
  code,
  description: code,
  condition: null,
  note: null,
  ...extra,
});

const ENTRIES: MaternityServiceEntry[] = [
  entry('10A', WOMAN, null, '89.26.1'),
  entry('10A', WOMAN, null, '90.62.2'),
  entry('10A', WOMAN, null, '90.66.7'),
  entry('10A', WOMAN, null, '91.38.5', { note: PAP }),
  entry('10A', MAN, HB, '90.62.2'),
  entry('10A', MAN, HB, '90.66.7'),
  entry('10A', COUPLE, null, '91.23.F'),
  entry('10A', ABORTIONS, 'Alla coppia', '89.7B.1'),
  entry('10B', FIRST, null, '89.26.3'),
  entry('10B', FIRST, null, '90.62.2'),
  entry('10B', FIRST, null, '88.78', {
    condition: 'Da eseguire nel primo trimestre, per determinare l’età gestazionale',
  }),
  entry('10B', FIRST, null, '88.78.4', { condition: NT }),
  entry(
    '10B',
    'Nel SECONDO TRIMESTRE:',
    'da 19 settimane + 0gg a 23 settimane + 6gg :',
    '88.78.3',
    {
      condition: MORPHO,
    },
  ),
  entry('10B', 'Nel TERZO TRIMESTRE:', 'da 28 settimane + 0gg. a 32 settimane + 6gg.:', '90.62.2'),
  entry('10B', 'Nel TERZO TRIMESTRE:', 'da 28 settimane + 0gg. a 32 settimane + 6gg.:', '88.78', {
    condition: 'Solo in caso di sospetta patologia fetale e/o annessiale o materna',
  }),
  entry(
    '10B',
    'Nel TERZO TRIMESTRE:',
    'da 33 settimane + 0 gg. a 37 settimane + 6gg.:',
    '91.08.4',
    {
      condition: 'Raccomandato a 36-37 settimane',
    },
  ),
  entry('10B', 'Nel TERZO TRIMESTRE:', 'da 41 settimane + 0gg.:', '88.78', {
    condition: 'per valutazione quantitativa del liquido amniotico',
  }),
  {
    ...entry('10B', null, null, ''),
    entryType: 'testo',
    code: null,
    description:
      'Per le donne che si presentano dopo la 13ª settimana sono escluse dalla partecipazione al costo sia le prestazioni specialistiche relative alle precedenti fasi di gestazione, quando appropriate, sia quelle relative alla settimana di gestazione in corso.',
  },
];

const MAN_CF = buildFiscalCode({
  surname: 'Bassi',
  name: 'Ugo',
  birthDate: '1980-05-02',
  sex: 'M',
  placeCode: 'X101',
});
const man = { ...ctx().patient, fiscalCode: MAN_CF };

const svc = (code: string, id = code): LineContext =>
  line({ id, drugAic: null, drugName: null, activeIngredient: null, serviceCode: code });

const at = (
  code: string,
  codes: string[],
  extra: Parameters<typeof ctx>[0] = {},
): ReturnType<typeof ctx> =>
  ctx({
    date: DAY,
    region: PIEMONTE,
    maternityServices: ENTRIES,
    ...extra,
    prescription: { kind: 'specialist_ssn', exemptionCode: code, lines: codes.map((c) => svc(c)) },
  });

const r32 = (c: ReturnType<typeof ctx>) => of(c, 'R32');
const severities = (c: ReturnType<typeof ctx>) => r32(c).map((i) => i.severity);

describe('R32 · codici della tutela della maternità (D425)', () => {
  it('nel Piemonte dal 9/12/2026: M00, M con la settimana, M50 e M99; senza la regione nessun codice', () => {
    const now = maternityExemptions(DAY, PIEMONTE);
    expect(now.preconception.map((i) => i.code)).toEqual(['M00']);
    expect(now.pregnancyWeek.map((i) => i.code)).toEqual(['M']);
    expect(now.risk.map((i) => i.code)).toEqual(['M50']);
    expect(now.partner.map((i) => i.code)).toEqual(['M99']);
    for (const none of [
      maternityExemptions('2026-12-08', PIEMONTE),
      maternityExemptions(DAY, null),
    ])
      expect(Object.values(none).flat()).toEqual([]);
  });

  it('riconosce i codici: la settimana in due cifre, da 01 in su', () => {
    const e = maternityExemptions(DAY, PIEMONTE);
    expect(classifyMaternityCode(e, ' m08 ')).toMatchObject({ kind: 'week', week: 8, prefix: 'M' });
    expect(classifyMaternityCode(e, 'M41')).toMatchObject({ kind: 'week', week: 41 });
    for (const bad of ['M8', 'M', 'M123', 'M0'])
      expect(classifyMaternityCode(e, bad), bad).toMatchObject({ kind: 'week', week: null });
    expect(classifyMaternityCode(e, 'M00')).toMatchObject({ kind: 'preconception' });
    expect(classifyMaternityCode(e, 'M50')).toMatchObject({ kind: 'risk' });
    expect(classifyMaternityCode(e, 'M99')).toMatchObject({ kind: 'partner' });
    for (const other of ['MX1', '013', 'TDL01', ''])
      expect(classifyMaternityCode(e, other), other).toBeNull();
  });

  it('legge l’inizio delle fasi dell’allegato 10B', () => {
    expect(ENTRIES.filter((x) => x.annex === '10B').map(maternityPeriodStart)).toEqual([
      1,
      1,
      1,
      1,
      19,
      28,
      28,
      33,
      41,
      null,
    ]);
    expect(maternityPeriodStart(ENTRIES[0]!)).toBeNull();
  });

  it('versione 2026-12-09.1: R32 in più, le altre regole come nella 2026-12-08.1', () => {
    const all = loadRulesets();
    const before = all.find((r) => r.version === '2026-12-08.1')!;
    const now = all.find((r) => r.version === '2026-12-09.1')!;
    expect(now.rules.filter((r) => r.id !== 'R32')).toEqual(before.rules);
    expect(now.valuesSource).toMatch(
      /dalla 2026-12-09\.1 R32.*\(D425\); le altre regole come nella 2026-12-08\.1\.$/,
    );
    const rule = now.rules.find((r) => r.id === 'R32')!;
    expect(rule.lists!.alwaysExemptServices!.map((x) => x.split('=')[0])).toEqual([
      '89.26.2',
      '89.26.4',
      '93.37',
    ]);
  });
});

describe('R32 · gravidanza fisiologica, codice con la settimana', () => {
  it('il codice senza la settimana in due cifre ferma la ricetta', () => {
    const [issue] = r32(at('M8', ['89.26.3']));
    expect(issue).toMatchObject({ severity: 'block' });
    expect(issue!.remedy).toMatch(/per esempio M08/);
  });

  it('le prestazioni delle fasi cominciate passano; le visite di controllo e il training sono comunque esenti', () => {
    expect(r32(at('M08', ['89.26.3', '90.62.2', '89.26.4', '89.26.2', '93.37']))).toEqual([]);
  });

  it('una prestazione di una fase che comincia dopo la settimana ferma la ricetta', () => {
    const [issue] = r32(at('M08', ['88.78.3']));
    expect(issue).toMatchObject({ severity: 'block', lineId: '88.78.3' });
    expect(issue!.message).toBe(
      '88.78.3: nell’allegato 10B è prevista da 19 settimane, e il codice M08 dice la settimana 8',
    );
  });

  it('una prestazione fuori dall’allegato 10B ferma la ricetta e indica M50', () => {
    const [issue] = r32(at('M20', ['89.7B.1']));
    expect(issue).toMatchObject({ severity: 'block' });
    expect(issue!.remedy).toMatch(/l’esenzione è M50, con la diagnosi o il sospetto diagnostico/);
  });

  it('la condizione dell’allegato si mostra, senza fermare', () => {
    const issues = r32(at('M12', ['88.78.4']));
    expect(issues.map((i) => i.severity)).toEqual(['info']);
    expect(issues[0]!.message).toContain(`«${NT}»`);
  });

  it('dopo la sua fase la prestazione è esente quando appropriata; nel Piemonte l’Agenda indica M50', () => {
    // Con queste voci la settimana 30 è nella fase che comincia da 28 settimane.
    const [issue] = r32(at('M30', ['88.78.3']));
    expect(issue!.severity).toBe('info');
    expect(issue!.message).toContain('in una fase prima della settimana 30');
    expect(issue!.message).toContain(`«${MORPHO}»`);
    expect(issue!.message).toMatch(
      /Nella regione: il codice M50 per gli esami del primo controllo/,
    );
    // Nella stessa fase niente nota della regione.
    expect(r32(at('M22', ['88.78.3']))[0]!.message).not.toContain('Nella regione');
  });

  it('il colloquio psicologico clinico informa; una settimana oltre l’ultima fase si fa controllare', () => {
    expect(severities(at('M30', ['94.09']))).toEqual(['info']);
    const [late] = r32(at('M42', ['89.26.4']));
    expect(late!.message).toMatch(
      /dopo l’inizio dell’ultima fase dell’allegato 10B \(41 settimane\)/,
    );
    expect(late!.severity).toBe('info');
  });

  it('il codice fiscale di un uomo chiede un motivo; con il motivo resta l’informazione', () => {
    const asked = r32(at('M08', ['89.26.3'], { patient: man }));
    expect(asked).toMatchObject([{ severity: 'warn', needs: 'reason' }]);
    const given = r32(
      at('M08', ['89.26.3'], { patient: man, reasons: { R32: 'Uomo transgender' } }),
    );
    expect(given).toMatchObject([{ severity: 'info' }]);
    expect(given[0]!.message).toContain('motivo registrato: Uomo transgender');
  });

  it('senza l’allegato 10 in uso le prestazioni non si controllano', () => {
    const c = at('M08', ['88.78.3'], { maternityServices: undefined });
    expect(r32(c)).toMatchObject([{ severity: 'info' }]);
    expect(r32(c)[0]!.message).toMatch(/non ha l’allegato 10 del DPCM LEA in uso/);
  });

  it('solo sulla ricetta specialistica', () => {
    const c = at('M08', ['88.78.3']);
    expect(r32({ ...c, prescription: { ...c.prescription, kind: 'pharma_ssn' } })).toEqual([]);
  });
});

describe('R32 · altri codici', () => {
  it('M50: un’informazione con le condizioni dell’art. 59 e, nel Piemonte, gli usi dell’Agenda', () => {
    const issues = r32(at('M50', ['88.78', '89.7B.1']));
    expect(issues.map((i) => i.severity)).toEqual(['info']);
    expect(issues[0]!.message).toMatch(/art\. 59, commi 4–7/);
    expect(issues[0]!.message).toMatch(/Nella regione: il codice M50/);
  });

  it('M00 per una donna: le prestazioni dell’allegato 10A, con i loro limiti', () => {
    expect(r32(at('M00', ['89.26.1', '90.62.2']))).toEqual([]);
    const pap = r32(at('M00', ['91.38.5']));
    expect(pap).toMatchObject([{ severity: 'info' }]);
    expect(pap[0]!.message).toContain(`«${PAP}»`);
    const genetics = r32(at('M00', ['89.7B.1']));
    expect(genetics).toMatchObject([{ severity: 'warn', needs: 'reason' }]);
    expect(genetics[0]!.message).toContain(
      '«su prescrizione dello specialista ginecologo o genetista medico»',
    );
    // Fuori dall'allegato 10A, e la visita di controllo: comunque esente solo nella gravidanza.
    expect(severities(at('M00', ['88.78.3']))).toEqual(['warn']);
    expect(severities(at('M00', ['89.26.2']))).toEqual(['warn']);
  });

  it('M00 per un uomo: le prestazioni per l’uomo con la loro condizione; quelle per la donna chiedono un motivo', () => {
    const blood = r32(at('M00', ['90.62.2'], { patient: man }));
    expect(blood).toMatchObject([{ severity: 'info' }]);
    expect(blood[0]!.message).toContain(`«${HB}»`);
    const visit = r32(at('M00', ['89.26.1'], { patient: man }));
    expect(visit).toMatchObject([{ severity: 'warn' }]);
    expect(visit[0]!.message).toMatch(
      /per la donna, e il codice fiscale del paziente è di un uomo/,
    );
    expect(r32(at('M00', ['91.23.F'], { patient: man }))).toEqual([]);
  });

  it('M99 per il padre: le prestazioni dell’Agenda; le altre e il codice fiscale di una donna chiedono un motivo', () => {
    const ok = r32(at('M99', ['91.23.F', '91.49.2'], { patient: man }));
    expect(ok.map((i) => i.severity)).toEqual(['info']);
    expect(ok[0]!.message).toMatch(
      /^Esenzione M99 \(padre biologico\): nella regione comprende 91\.10\.B/,
    );
    expect(severities(at('M99', ['88.78'], { patient: man }))).toEqual(['info', 'warn']);
    expect(severities(at('M99', ['91.23.F']))).toEqual(['warn', 'info']);
  });
});

describe('R9 e R17 con i codici della tutela della maternità (D425)', () => {
  const missing = { exemptionExists: () => false };

  it('nel Piemonte R9 e R17 lasciano i codici a R32', () => {
    const c = at('M08', ['89.26.3'], missing);
    expect(of(c, 'R9')).toEqual([]);
    expect(of(c, 'R17')).toEqual([]);
    expect(run(c).blocking.filter((i) => ['R9', 'R17', 'R32'].includes(i.ruleId))).toEqual([]);
  });

  it('senza le aggiunte della regione, o prima del 9/12/2026, R9 controlla il codice come prima', () => {
    const national = at('M08', ['89.26.3'], { ...missing, region: null });
    expect(of(national, 'R9')).toMatchObject([{ severity: 'block' }]);
    expect(of(national, 'R32')).toEqual([]);
    const before = at('M08', ['89.26.3'], { ...missing, date: '2026-12-08' });
    expect(of(before, 'R9')).toMatchObject([{ severity: 'block' }]);
  });
});
