import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REGIONAL_PACKAGES } from '@mmg/regions';
import { describe, expect, it } from 'vitest';
import {
  governanceAreaTitle,
  governanceDeclaration,
  governancePeriod,
  governancePoints,
  governanceScoreBand,
  governanceScoreStatus,
  governanceStatus,
  loadGovernanceCatalog,
  type GovernanceComputation,
} from '../../../src/governance';
import { TRANSCRIPTIONS_DIR } from '../../../src/index';

const piemonte = REGIONAL_PACKAGES.find((p) => p.key === 'piemonte')!;

describe('governo clinico nel Piemonte: AIR 2024, artt. 16, 17 e 37 (D361)', () => {
  const c = loadGovernanceCatalog(piemonte);
  const ind = (id: string) => c.indicatori.find((i) => i.id === id)!;
  const area = (id: string) => c.aree.find((a) => a.id === id)!;

  it('le aree nell’ordine della bozza scelta, con le fonti della regione', () => {
    expect(c.versione).toBe('2026-12-05.1 + 2026-12-05.1 + 2026-12-08.2');
    expect(c.aree.map((a) => a.id)).toEqual([
      'aft',
      'gestione-integrata-diabete',
      'screening',
      'antinfluenzale',
      'malattie-croniche',
      'completezza',
    ]);
    expect(governanceAreaTitle(c.aree[0]!, 2026, '2026-2027')).toBe(
      "Obiettivi dell'AFT per il 2026",
    );
    expect(c.aree[0]!.nota).toMatch(/2,82 € per assistito l'anno, 1,98 € .* 0,84 €/);
    expect(area('antinfluenzale').fonte).toBe(
      'Circolare del Ministero della Salute per la stagione {stagione}; accordo integrativo regionale 2024, art. 37, c. 7',
    );
    expect(area('malattie-croniche').nota).toMatch(/1,90 € per assistito/);
  });

  it('gli obiettivi dell’AFT e lo screening aspettano l’ASL; le fasce e i compensi sono dell’accordo', () => {
    for (const id of ['aft-processo', 'aft-risultato', 'screening-eleggibili-inviati'])
      expect(ind(id)).toMatchObject({ calcolo: null, da_completare: expect.any(String) });
    const s = ind('screening-eleggibili-inviati');
    expect(s.fasce.map((f) => [f.fino_a, f.compenso])).toEqual([
      [40, '2,10 € per caso'],
      [60, '2,30 € per caso'],
      [100, '2,50 € per caso'],
    ]);
    expect(s.soglie.map((x) => x.valore)).toEqual([25, 40, 60]);
    expect(governanceStatus(s, 53)!.testo).toBe(
      'Fascia oltre il 40 % fino al 60 %: 2,30 € per caso.',
    );
  });

  it('la categoria dei vaccinati sotto i 65 anni è un obbligo: senza, un errore', () => {
    const f = ind('antinfluenzale-categoria');
    expect(f).toMatchObject({ calcolo: { tipo: 'categoria_vaccinati' }, confronto_aft: false });
    expect(governanceStatus(f, 96.5, 3)).toEqual({
      tipo: 'err',
      testo: "3 senza categoria: l'elenco per il portale la chiede.",
    });
    expect(governanceStatus(f, 100)).toEqual({ tipo: 'ok', testo: 'Tutte con la categoria.' });
  });

  it('malattie croniche: i codici vengono dalla tabella di corrispondenza dell’allegato 8', () => {
    const table = readFileSync(
      join(TRANSCRIPTIONS_DIR, 'lea', 'allegato-8-malattie-croniche.csv'),
      'utf8',
    );
    for (const [id, row] of [
      ['cronici-diabete', '013.250;DIABETE MELLITO'],
      ['cronici-scompenso', '021.428;INSUFFICIENZA CARDIACA'],
    ] as const) {
      expect(table).toContain(row);
      const code = row.split(';')[0]!.split('.')[1]!;
      expect(ind(id).calcolo).toEqual({
        tipo: 'quota',
        popolazione: {},
        criterio: { tipo: 'problema_icd9', codici: [code] },
      });
      expect(ind(id).fonte).toContain(row.split(';')[0]);
    }
    // La BPCO (057) è nell'elenco, ma la tabella non le dà codici; l'osteoporosi non c'è.
    expect(table).toMatch(/^057;/m);
    expect(table).not.toMatch(/^057\./m);
    expect(table).not.toMatch(/OSTEOPOROSI/i);
    expect(ind('cronici-bpco').calcolo).toBeNull();
    expect(ind('cronici-osteoporosi').calcolo).toBeNull();
  });
});

describe('gestione integrata del diabete: i LAP dell’allegato D dell’accordo del 2008 (D365)', () => {
  const c = loadGovernanceCatalog(piemonte);
  const ind = (id: string) => c.indicatori.find((i) => i.id === id)!;
  const gid = c.aree.find((a) => a.id === 'gestione-integrata-diabete')!;
  const lap = c.indicatori.filter((i) => i.area === gid.id && i.punteggio);
  const quota = (id: string) =>
    ind(id).calcolo as Extract<GovernanceComputation, { tipo: 'quota' }>;

  it('le soglie, gli standard nazionali e i punti come nella tabella dell’allegato D', () => {
    // [indicatore, LAP, standard nazionale (null dove la tabella dice «n.r.»), punti]
    const table: [string, number, number | null, number][] = [
      ['gid-1-1-prevalenza', 3, 6, 150],
      ['gid-2-1-hba1c', 70, 98, 100],
      ['gid-2-2-profilo-lipidico', 60, 89, 100],
      ['gid-2-3-pressione', 90, 97, 100],
      ['gid-2-4-bmi', 70, null, 50],
      ['gid-2-5-circonferenza-vita', 50, null, 50],
      ['gid-2-6-microalbuminuria', 50, 86, 100],
      ['gid-2-7-creatininemia', 60, 86, 50],
      ['gid-3-1-hba1c-7-5', 25, 43.1, 100],
      ['gid-3-2-ldl-130', 20, 36.4, 100],
      ['gid-3-3-pressione-130-80', 20, 36.6, 100],
    ];
    expect(lap.map((i) => i.id)).toEqual(table.map((r) => r[0]));
    for (const [id, soglia, nazionale, punti] of table) {
      expect(ind(id).punteggio, id).toEqual({ punti, soglia });
      expect(
        ind(id).soglie.map((s) => s.valore),
        id,
      ).toEqual(nazionale === null ? [soglia] : [soglia, nazionale]);
    }
    // Obiettivo 1 (prevalenza) 150 punti, obiettivo 2 (processo) 550, obiettivo 3 (esito) 300.
    const sum = (prefix: string) =>
      lap.filter((i) => i.id.startsWith(prefix)).reduce((s, i) => s + i.punteggio!.punti, 0);
    expect([sum('gid-1-'), sum('gid-2-'), sum('gid-3-')]).toEqual([150, 550, 300]);
    expect(gid.punteggio).toEqual({
      massimo: 1000,
      fasce: [
        { da: 300, a: 599, individuali: '13,55 €', gruppo: '18,78 €' },
        { da: 600, a: 799, individuali: '23,55 €', gruppo: '28,78 €' },
        { da: 800, a: 1000, individuali: '33,55 €', gruppo: '38,78 €' },
      ],
    });
    // La quota di qualità non dà punti e non si confronta con l'AFT.
    expect(ind('gid-registrata').punteggio).toBeUndefined();
    expect(ind('gid-registrata').confronto_aft).toBe(false);
  });

  it('i punti a soglia raggiunta, la fascia sul totale; una media a metà resta nella fascia sotto', () => {
    const h = ind('gid-2-1-hba1c');
    expect(governanceStatus(h, 70)).toEqual({
      tipo: 'ok',
      testo: 'Soglia LAP 70 % raggiunta: 100 punti.',
    });
    expect(governanceStatus(h, 69.9)).toEqual({
      tipo: 'warn',
      testo: 'Sotto la soglia LAP 70 %: 0 punti su 100.',
    });
    // 7 su 10 con la virgola mobile: 70,00000000000001 o 69,99999999999999 sono 70.
    expect(governancePoints(h, (7 / 10) * 100)).toBe(100);
    expect(governancePoints(h, 69.99999999999999)).toBe(100);
    expect(governancePoints(ind('gid-1-1-prevalenza'), 2.99)).toBe(0);
    expect(governancePoints(h, null)).toBe(0);
    expect(governanceScoreStatus(gid, 650)).toEqual({
      tipo: 'info',
      testo: 'Fascia da 600 a 799 punti.',
    });
    expect(governanceScoreStatus(gid, 250)).toEqual({
      tipo: 'warn',
      testo: 'Nessuna fascia: la prima comincia da 300 punti.',
    });
    expect(governanceScoreBand(gid, 599.5)).toEqual({ da: 300, a: 599 });
    expect(governanceScoreBand(gid, 1000)).toEqual({ da: 800, a: 1000 });
  });

  it('i periodi: équipe fino al 31/7/2026, poi l’AFT un anno dal 1° agosto; la dichiarazione entro il 30/9', () => {
    expect(governancePeriod(gid, '2024-07-31')).toBeNull();
    expect(governancePeriod(gid, '2026-07-31')).toMatchObject({
      dal: '2024-08-01',
      al: '2026-07-31',
      gruppo: 'équipe',
      media_aft: false,
    });
    expect(governancePeriod(gid, '2026-08-01')).toMatchObject({
      dal: '2026-08-01',
      al: '2027-07-31',
      gruppo: 'AFT',
      media_aft: true,
    });
    expect(governancePeriod(gid, '2028-02-29')).toMatchObject({
      dal: '2027-08-01',
      al: '2028-07-31',
    });
    // Fino al 30 settembre la dichiarazione è quella del periodo appena finito.
    expect(governanceDeclaration(gid, '2026-09-15')).toMatchObject({
      periodo: { dal: '2024-08-01', al: '2026-07-31' },
      entroIl: '2026-09-30',
    });
    expect(governanceDeclaration(gid, '2026-12-05')).toMatchObject({
      periodo: { dal: '2026-08-01', al: '2027-07-31' },
      entroIl: '2027-09-30',
    });
  });

  it('i diabetici di tipo 2: i codici ICD-9-CM 2007 «tipo II o non specificato»; fuori la gravidanza', () => {
    const rows = new Map(
      readFileSync(join(TRANSCRIPTIONS_DIR, 'icd9cm', 'icd9cm-2007-elenco-sistematico.csv'), 'utf8')
        .split(/\r?\n/)
        .slice(1)
        .map((l) => l.split(';'))
        .map(([code, text]) => [code!, text ?? ''] as const),
    );
    const pop = quota('gid-2-1-hba1c').popolazione;
    expect(pop).toMatchObject({ eta_min: 18, escludi_problema_icd9: ['648.0', '648.8'] });
    expect(pop.problema_icd9).toHaveLength(20);
    for (const code of pop.problema_icd9!) {
      expect(code).toMatch(/^250\.[0-9][02]$/);
      expect(rows.get(code), code).toMatch(/^Diabete\b.*\btipo II o non specificato\b/);
    }
    // Il tipo I ha la quinta cifra 1 o 3; nel 2007 il diabete secondario non ha un codice suo.
    expect(rows.get('250.01')).toMatch(/tipo I \(diabete giovanile\)/);
    expect(rows.get('249')).toBeUndefined();
    expect(rows.get('648.0')).toBe('Diabete mellito');
    expect(rows.get('648.8')).toBe('Alterata tolleranza al glucosio');
    // Gli ipertesi dell'indicatore 3.3: le categorie da 401 a 405.
    const hyp = quota('gid-3-3-pressione-130-80').popolazione;
    expect(hyp.anche_problema_icd9).toEqual(['401', '402', '403', '404', '405']);
    for (const code of hyp.anche_problema_icd9!)
      expect(rows.get(code), code).toMatch(/[Ii]pertensi/);
    expect(quota('gid-2-1-hba1c').popolazione.rete_di_patologia!.nomi).toContain(
      'Gestione integrata del diabete',
    );
  });

  it('gli esami: codici del dizionario LOINC del Ministero, con la descrizione che serve', () => {
    const loinc = new Map(
      readFileSync(
        join(
          import.meta.dirname,
          ...['..', '..', '..', '..', 'integrations', 'fse-ufficiale', 'loinc'],
          '2.16.840.1.113883.6.1.csv',
        ),
        'utf8',
      )
        .split(/\r?\n/)
        .slice(1)
        .map((l) => /^[^,]*,([^,]+),(.*),[0-9-]+$/.exec(l))
        .filter((m) => m !== null)
        .map((m) => [m[1]!, m[2]!] as const),
    );
    const expected: Record<string, RegExp> = {
      hba1c: /^HbA1c /,
      colesterolo_ldl: /^Cholesterol in LDL /,
      colesterolo_totale: /^Cholesterol \[Mass\/Vol\]$/,
      colesterolo_hdl: /^Cholesterol in HDL \[Mass\/Vol\]$/,
      trigliceridi: /^Triglyceride \[Mass\/Vol\]$/,
      microalbuminuria: /^Albumin.*\((24H )?U\)/,
      creatininemia: /^Creatinine (\(Bld\) )?\[(Mass|Moles)\/Vol\]$/,
      // Gli esami della scheda di ECWMED (D416): siero o plasma, o sangue, mai il glucometro.
      glicemia: /^Glucose( post fast)? (\(Bld\) )?\[(Mass|Moles)\/Vol\]$/,
      uricemia: /^Urate \[(Mass|Moles)\/Vol\]$/,
      ast: /^AST( With P-5'-P)? \[Catalytic activity\/Vol\]$/,
      alt: /^ALT( With P-5'-P| No additional P-5'-P)? \[Catalytic activity\/Vol\]$/,
      ggt: /^Gamma glutamyl transferase \[Catalytic activity\/Vol\]$/,
    };
    const sheet = gid.scheda!;
    const exams = new Map(
      [
        ...lap
          .map((i) => quota(i.id).criterio)
          .flatMap((k) =>
            k.tipo === 'esami' ? k.uno_fra.flat() : k.tipo === 'ultimo_esame' ? [k.esame] : [],
          ),
        ...sheet.campi.flatMap((f) => (f.tipo === 'esame' ? [f.esame] : [])),
      ].map((e) => [e.chiave, e] as const),
    );
    // Il glucometro (sangue capillare) e il 6777-7, che nel dizionario non dice il materiale, no.
    expect(exams.get('glicemia')!.loinc).not.toContain('6777-7');
    expect([...exams.keys()].sort()).toEqual(Object.keys(expected).sort());
    for (const [key, exam] of exams)
      for (const code of exam.loinc)
        expect(loinc.get(code), `${key} ${code}`).toMatch(expected[key]!);
    // Le soglie dell'emoglobina glicata: 7,5 % NGSP e, in mmol/mol IFCC, 58,4 (= 7,49 %; 58,5 = 7,50 %).
    const last = quota('gid-3-1-hba1c-7-5').criterio;
    expect(last).toMatchObject({
      tipo: 'ultimo_esame',
      mesi: 12,
      fino_a: [
        { loinc: ['4548-4', '17856-6', '4549-2'], unita: '%', valore: 7.5 },
        { loinc: ['59261-8'], unita: 'mmol/mol', valore: 58.4 },
      ],
    });
    const ngsp = (ifcc: number) => 0.09148 * ifcc + 2.152;
    expect(ngsp(58.4)).toBeLessThanOrEqual(7.5);
    expect(ngsp(58.5)).toBeGreaterThan(7.5);
  });

  it('la scheda dei pazienti in gestione integrata: i campi dell’allegato A1 e di ECWMED, entro il 31 luglio (D410, D416)', () => {
    const sheet = gid.scheda!;
    expect(sheet.fonte).toMatch(/allegato A1, p\. 43/);
    expect(sheet.fonte).toMatch(/ECWMED/);
    expect(sheet.entro_il).toBe('07-31');
    expect(sheet.testata.map((h) => [h.id, h.tipo])).toEqual([
      ['distretto', 'a_mano'],
      ['gruppo', 'a_mano'],
      ['medico', 'medico'],
      ['assistiti', 'assistiti'],
    ]);
    // I campi dell'allegato A1 ci sono tutti, con il loro tipo.
    const kind = (f: (typeof sheet.campi)[number]) => (f.tipo === 'a_mano' ? f.formato : f.tipo);
    const byId = new Map(sheet.campi.map((f) => [f.id, f]));
    expect(
      ['arruolato_il', 'hba1c', 'colesterolo_ldl', 'pressione', 'bmi']
        .concat(['circonferenza_vita', 'albuminuria', 'creatininemia', 'cad'])
        .map((id) => [id, byId.get(id) && kind(byId.get(id)!)]),
    ).toEqual([
      ['arruolato_il', 'ingresso_rete'],
      ['hba1c', 'esame'],
      ['colesterolo_ldl', 'esame'],
      ['pressione', 'misure'],
      ['bmi', 'misure'],
      ['circonferenza_vita', 'misure'],
      ['albuminuria', 'esame'],
      ['creatininemia', 'esame'],
      ['cad', 'testo'],
    ]);
    // Mancano solo i campi dell'allegato A1: gli altri del portale sono facoltativi.
    expect(sheet.campi.filter((f) => !f.facoltativo).map((f) => f.id)).toEqual([
      'arruolato_il',
      'cad',
      'hba1c',
      'pressione',
      'bmi',
      'circonferenza_vita',
      'albuminuria',
      'creatininemia',
      'colesterolo_ldl',
    ]);
    // La testata della scheda del portale, poi gli esami, nell'ordine delle pagine dell'8/12/2026.
    const section = (s: string) =>
      sheet.campi.filter((f) => f.sezione === s).map((f) => `${f.id}:${kind(f)}`);
    expect(section('paziente')).toEqual([
      'arruolato_il:ingresso_rete',
      'inizio_diabete:inizio_problema',
      'ultima_visita_diabetologia:data',
      'chiusa_il:data',
      'cad:testo',
      'terapia_in_corso:terapia_in_corso',
      'altri_esami:testo',
      'problemi_aperti:problemi_aperti',
      'fumo:fumo',
      'consenso_informato:si_no',
      'consenso_dati:si_no',
    ]);
    expect(section('esami')).toEqual([
      ...['glicemia:esame', 'hba1c:esame', 'esame_urine:scelta', 'esame_urine_note:testo'],
      ...['pressione:misure', 'autocontrollo:testo', 'rinforzo_educativo:testo'],
      ...['peso:misure', 'altezza:misure', 'bmi:misure', 'circonferenza_vita:misure'],
      ...['albuminuria:esame', 'creatininemia:esame', 'uricemia:esame'],
      ...['colesterolo_totale:esame', 'colesterolo_hdl:esame', 'trigliceridi:esame'],
      ...['colesterolo_ldl:esame', 'ast:esame', 'alt:esame', 'ggt:esame'],
      ...['emocromo:testo', 'rischio_cv:testo', 'ecg:testo', 'fondo_oculare:testo'],
      ...['obiettivo_neurologico:scelta', 'obiettivo_neurologico_note:testo'],
      ...['obiettivo_cardiovascolare:scelta', 'obiettivo_cardiovascolare_note:testo'],
      ...['piede:scelta', 'piede_note:testo', 'diario:testo', 'terapia:testo'],
    ]);
    // Le unità del portale (D411): mg/dl; l'HbA1c in mmol/mol o in %; AST, ALT e GGT sono testi.
    expect(
      Object.fromEntries(
        sheet.campi.flatMap((f) =>
          (f.tipo === 'esame' || f.tipo === 'misure') && f.unita_portale
            ? [[f.id, f.unita_portale.join(' o ')]]
            : [],
        ),
      ),
    ).toEqual({
      glicemia: 'mg/dl',
      hba1c: 'mmol/mol o %',
      pressione: 'mmHg',
      peso: 'kg',
      altezza: 'cm',
      bmi: 'kg/m²',
      circonferenza_vita: 'cm',
      albuminuria: 'mg/dl',
      creatininemia: 'mg/dl',
      uricemia: 'mg/dl',
      colesterolo_totale: 'mg/dl',
      colesterolo_hdl: 'mg/dl',
      trigliceridi: 'mg/dl',
      colesterolo_ldl: 'mg/dl',
    });
    // Le quattro tendine: vuota, «NORMALE», «PATOLOGICO»; ogni esame scritto a mano ha la data,
    // tranne il testo accanto alla tendina.
    for (const f of sheet.campi) {
      if (f.tipo !== 'a_mano') continue;
      if (f.formato === 'scelta') expect(f.scelte, f.id).toEqual(['NORMALE', 'PATOLOGICO']);
      expect(f.con_data, f.id).toBe(f.sezione === 'esami' && !f.id.endsWith('_note'));
    }
    // La popolazione e gli esami sono quelli dei LAP, risolti per nome.
    const lap = c.indicatori.find((i) => i.id === 'gid-2-1-hba1c')!.calcolo;
    expect(lap?.tipo === 'quota' && lap.popolazione).toEqual(sheet.popolazione);
    const albuminuria = sheet.campi.find((f) => f.id === 'albuminuria')!;
    expect(albuminuria.tipo === 'esame' && albuminuria.esame.chiave).toBe('microalbuminuria');
  });
});
