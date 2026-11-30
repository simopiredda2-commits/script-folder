import { describe, expect, it } from 'vitest';
import {
  ADVANCED_DRESSING_CODE,
  advancedDressingIssues,
  SUPPLY_CATEGORIES,
  sniffAttachmentType,
  supplyCategoriesFor,
  supplyEndOn,
  supplyIssues,
  supplyState,
  type RegionalSupplyRules,
} from '../src/supplies';

/** Le regole di una regione inventata per i presidi (D303): fonti sue e un limite di 4 mesi. */
const INVENTED: RegionalSupplyRules = {
  sources: {
    diabetici: 'Delibera inventata, piano glicemico',
    medicazione_avanzata: 'Delibera inventata, medicazioni',
  },
  advancedDressing: { maxMonthsForGp: 4 },
};

describe('presidi e assistenza integrativa', () => {
  it('le categorie del decreto hanno la fonte nazionale; le medicazioni e «altro» no (D303)', () => {
    const national = SUPPLY_CATEGORIES.filter((x) => x.source !== null).map((x) => x.key);
    expect(national).toEqual(['monouso', 'diabetici', 'dietetici']);
    for (const k of national)
      expect(SUPPLY_CATEGORIES.find((c) => c.key === k)!.source, k).toMatch(/^DPCM 12\/1\/2017/);
  });

  it('le fonti della regione vengono dopo quella nazionale, o da sole (D303)', () => {
    const of = (key: string, rules?: RegionalSupplyRules) =>
      supplyCategoriesFor(rules).find((c) => c.key === key)!.source;
    expect(of('diabetici', INVENTED)).toBe(
      'DPCM 12/1/2017 (LEA), art. 13 e allegato 3; Delibera inventata, piano glicemico',
    );
    expect(of('medicazione_avanzata', INVENTED)).toBe('Delibera inventata, medicazioni');
    expect(of('medicazione_avanzata')).toBeNull();
    expect(of('altro', INVENTED)).toBeNull();
    // Le categorie restano le stesse, nello stesso ordine.
    expect(supplyCategoriesFor(INVENTED).map((c) => c.key)).toEqual(
      SUPPLY_CATEGORIES.map((c) => c.key),
    );
  });

  it('fine della prescrizione: il giorno prima dello stesso giorno di N mesi dopo', () => {
    expect(supplyEndOn('2026-11-18', 6)).toBe('2027-05-17');
    expect(supplyEndOn('2026-01-01', 1)).toBe('2026-01-31');
    expect(supplyEndOn('2026-01-31', 1)).toBe('2026-02-27');
    expect(supplyEndOn('2028-01-31', 1)).toBe('2028-02-28');
    expect(supplyEndOn('2026-12-15', 3)).toBe('2027-03-14');
  });

  it('medicazioni avanzate del medico di famiglia: specialista prima e i mesi della regione (D303)', () => {
    const base = {
      category: 'medicazione_avanzata' as const,
      prescriber: 'mmg' as const,
      startOn: '2026-11-18',
    };
    expect(supplyIssues({ ...base, months: 3 }, INVENTED)).toEqual([
      'Medicazioni avanzate: la prima prescrizione è dello specialista; indica chi e quando',
    ]);
    const withSpecialist = { ...base, firstSpecialist: 'X', firstSpecialistOn: '2026-10-01' };
    expect(supplyIssues({ ...withSpecialist, months: 4 }, INVENTED)).toEqual([]);
    expect(supplyIssues({ ...withSpecialist, months: 5 }, INVENTED)).toEqual([
      'Medicazioni avanzate: il medico di famiglia le prescrive per al massimo 4 mesi',
    ]);
    expect(supplyIssues({ ...base, prescriber: 'specialista', months: 12 }, INVENTED)).toEqual([]);
    expect(
      supplyIssues({ ...withSpecialist, firstSpecialistOn: '2026-12-01', months: 1 }, INVENTED),
    ).toEqual(['La prima prescrizione dello specialista non può venire dopo l’inizio']);
    expect(supplyIssues({ ...base, category: 'diabetici', months: 12 }, INVENTED)).toEqual([]);
    // Senza le regole della regione: niente limite di mesi né specialista obbligatorio; la data
    // della prima prescrizione si controlla sempre.
    expect(supplyIssues({ ...base, months: 12 })).toEqual([]);
    expect(supplyIssues({ ...base, months: 12 }, { sources: {} })).toEqual([]);
    expect(supplyIssues({ ...withSpecialist, firstSpecialistOn: '2026-12-01', months: 1 })).toEqual(
      ['La prima prescrizione dello specialista non può venire dopo l’inizio'],
    );
  });

  it('stato alla data', () => {
    expect(supplyState({ status: 'active', endOn: '2026-11-18' }, '2026-11-18')).toBe('in_corso');
    expect(supplyState({ status: 'active', endOn: '2026-11-17' }, '2026-11-18')).toBe('scaduta');
    expect(supplyState({ status: 'ended', endOn: '2027-01-01' }, '2026-11-18')).toBe('conclusa');
    expect(supplyState({ status: 'annulled', endOn: '2027-01-01' }, '2026-11-18')).toBe(
      'annullata',
    );
  });

  it('il tipo di un allegato dai primi byte', () => {
    expect(sniffAttachmentType(new TextEncoder().encode('%PDF-1.7'))).toBe('application/pdf');
    expect(sniffAttachmentType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(
      sniffAttachmentType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe('image/png');
    expect(sniffAttachmentType(new TextEncoder().encode('<html>'))).toBeNull();
    expect(sniffAttachmentType(new Uint8Array([]))).toBeNull();
  });

  it('medicazioni avanzate scelte dal titolare: solo fra le medicazioni avanzate (D237)', () => {
    const chosen = ['04.49.03.103', '04.49.06.203'];
    expect(advancedDressingIssues({ category: 'monouso', code: '04.49.03.103' }, chosen)).toEqual([
      'La voce 04.49.03.103 è fra le medicazioni avanzate scelte dal titolare dell’archivio: si prescrive nella categoria «Medicazioni avanzate»',
    ]);
    // Anche con spazi intorno al codice, come può arrivare da una prescrizione di prima.
    expect(
      advancedDressingIssues({ category: 'monouso', code: ' 04.49.06.203 ' }, chosen),
    ).toHaveLength(1);
    expect(
      advancedDressingIssues({ category: 'medicazione_avanzata', code: '04.49.03.103' }, chosen),
    ).toEqual([]);
    expect(advancedDressingIssues({ category: 'monouso', code: '04.49.09.303' }, chosen)).toEqual(
      [],
    );
    expect(advancedDressingIssues({ category: 'monouso', code: null }, chosen)).toEqual([]);
    // Lo stesso codice in un'altra forma: con uno spazio a larghezza zero copiato da un PDF, con
    // un punto in più o senza punti. Il messaggio dice la voce scelta (D239).
    for (const code of ['04.49.03.103\u200b', '04.49.03.103.', '044903103', '04 49 03 103'])
      expect(advancedDressingIssues({ category: 'monouso', code }, chosen), code).toEqual([
        'La voce 04.49.03.103 è fra le medicazioni avanzate scelte dal titolare dell’archivio: si prescrive nella categoria «Medicazioni avanzate»',
      ]);
    // Un codice diverso resta diverso.
    expect(advancedDressingIssues({ category: 'monouso', code: '04.49.03.1030' }, chosen)).toEqual(
      [],
    );
    expect(advancedDressingIssues({ category: 'monouso', code: '04.49.03' }, chosen)).toEqual([]);
    expect(advancedDressingIssues({ category: 'monouso', code: '04.49.03.103' }, [])).toEqual([]);
    // Le voci fra cui si sceglie: il gruppo 04.49, con il codice intero.
    expect(['04.49.03.103', '04.49.27.903'].every((c) => ADVANCED_DRESSING_CODE.test(c))).toBe(
      true,
    );
    expect(
      ['09.18.04.003', '04.49', '04.49.03.10', '04.49.03.1033'].some((c) =>
        ADVANCED_DRESSING_CODE.test(c),
      ),
    ).toBe(false);
  });
});
