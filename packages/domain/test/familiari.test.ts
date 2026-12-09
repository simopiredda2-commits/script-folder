import { describe, expect, it } from 'vitest';
import {
  AGE_OF_MAJORITY,
  INFORMATION_DELEGATE_REASON,
  relativeIssues,
  relativeLabel,
  relativeSchema,
  representationOn,
  type RelativeFacts,
} from '../src';

/** Un familiare senza periodo e non tolto: si cambia solo quello che serve alla prova. */
const facts = (over: Partial<RelativeFacts>): RelativeFacts => ({
  role: 'mother',
  healthRepresentation: false,
  validFrom: null,
  validTo: null,
  removed: false,
  ...over,
});

/**
 * Chi rappresenta il paziente per il consenso (D316): legge 219/2017, art. 3, e codice civile,
 * art. 2 (maggiore età a diciotto anni), letti su Normattiva l'1/12/2026.
 */
describe('Rappresentanza per il consenso (D316)', () => {
  const born = '2008-12-01';

  it('la maggiore età è diciotto anni (codice civile, art. 2)', () => {
    expect(AGE_OF_MAJORITY).toBe(18);
  });

  it('i genitori rappresentano fino al giorno prima dei diciotto anni, non il giorno stesso', () => {
    for (const role of ['mother', 'father', 'parent'] as const) {
      expect(representationOn(facts({ role }), born, '2026-11-30').represents).toBe(true);
      const adult = representationOn(facts({ role }), born, '2026-12-01');
      expect(adult.represents).toBe(false);
      expect(adult.reason).toContain('maggiorenne');
    }
  });

  it('il tutore sì; il curatore no, perché l’inabilitato esprime il consenso da sé', () => {
    expect(representationOn(facts({ role: 'guardian' }), '1950-01-01', '2026-12-01')).toEqual({
      represents: true,
      reason: 'Tutore (L. 219/2017, art. 3, c. 2 e 3)',
    });
    const curator = representationOn(facts({ role: 'curator' }), '1950-01-01', '2026-12-01');
    expect(curator.represents).toBe(false);
    expect(curator.reason).toContain('c. 4');
  });

  it('l’amministratore di sostegno solo con l’assistenza o la rappresentanza in ambito sanitario', () => {
    const at = (healthRepresentation: boolean) =>
      representationOn(
        facts({ role: 'support_administrator', healthRepresentation }),
        '1950-01-01',
        '2026-12-01',
      );
    expect(at(true).represents).toBe(true);
    expect(at(false).represents).toBe(false);
    expect(at(false).reason).toContain('il consenso lo esprime il paziente');
  });

  it('un familiare qualunque è solo un recapito', () => {
    expect(representationOn(facts({ role: 'relative' }), born, '2026-01-01').represents).toBe(
      false,
    );
  });

  it('il periodo conta, estremi compresi; un familiare tolto non rappresenta', () => {
    const period = facts({ role: 'guardian', validFrom: '2026-02-01', validTo: '2026-03-31' });
    const on = (day: string) => representationOn(period, '1950-01-01', day).represents;
    expect([on('2026-01-31'), on('2026-02-01'), on('2026-03-31'), on('2026-04-01')]).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(
      representationOn(facts({ role: 'guardian', removed: true }), '1950-01-01', '2026-02-01'),
    ).toEqual({ represents: false, reason: 'Tolto dai familiari' });
  });
});

describe('Controlli del familiare (D316)', () => {
  const base = { ruolo: 'madre' as const, cognome: 'Esempio', nome: 'Maria' };

  it('codice fiscale, periodo, rappresentanza sanitaria fuori ruolo', () => {
    expect(relativeIssues(base)).toEqual([]);
    expect(relativeIssues({ ...base, codiceFiscale: 'XXXXXX00A00X000X' })).toEqual([
      'Codice fiscale del familiare: non è valido',
    ]);
    expect(relativeIssues({ ...base, dal: '2026-05-01', al: '2026-04-30' })).toEqual([
      'La fine del periodo viene prima dell’inizio',
    ]);
    expect(relativeIssues({ ...base, rappresentanzaSanitaria: true })).toHaveLength(1);
    expect(
      relativeIssues({ ...base, ruolo: 'amministratore_sostegno', rappresentanzaSanitaria: true }),
    ).toEqual([]);
  });

  it('lo schema: ruoli noti, campi stretti, codice fiscale in maiuscolo', () => {
    expect(relativeSchema.safeParse({ ...base, ruolo: 'zio' }).success).toBe(false);
    expect(relativeSchema.safeParse({ ...base, altro: 1 }).success).toBe(false);
    expect(relativeSchema.parse({ ...base, codiceFiscale: ' abc ' }).codiceFiscale).toBe('ABC');
  });

  it('il nome con il ruolo, o con la relazione per gli altri familiari', () => {
    const who = { firstName: 'Ada', lastName: 'Anziana', relationship: null };
    expect(relativeLabel({ ...who, role: 'support_administrator' })).toBe(
      'Ada Anziana (amministratore di sostegno)',
    );
    expect(relativeLabel({ ...who, role: 'relative', relationship: 'nonna' })).toBe(
      'Ada Anziana (nonna)',
    );
    expect(relativeLabel({ ...who, role: 'relative' })).toBe(
      'Ada Anziana (familiare o persona di riferimento)',
    );
  });
});

describe('Incaricato dal paziente (D421)', () => {
  // L. 219/2017, art. 1, c. 3, letto su Normattiva il 9/12/2026.
  const born = '2008-12-01';
  it('da maggiorenne il paziente incarica un familiare, che lo rappresenta', () => {
    expect(
      representationOn(facts({ role: 'relative', informationDelegate: true }), born, '2026-12-01'),
    ).toEqual({ represents: true, reason: INFORMATION_DELEGATE_REASON });
  });

  it('per un minorenne l’incarico non vale: restano i genitori', () => {
    const minor = representationOn(
      facts({ role: 'relative', informationDelegate: true }),
      born,
      '2026-11-30',
    );
    expect(minor.represents).toBe(false);
    expect(minor.reason).toMatch(/minorenne.*genitori o il tutore/);
    // Il genitore incaricato rappresenta il figlio minorenne per il ruolo.
    const parent = representationOn(facts({ informationDelegate: true }), born, '2026-11-30');
    expect(parent.represents).toBe(true);
    expect(parent.reason).toMatch(/^Genitore/);
  });

  it('il ruolo viene prima; il periodo e il familiare tolto valgono anche per l’incaricato', () => {
    const guardian = representationOn(
      facts({ role: 'guardian', informationDelegate: true }),
      '1950-01-01',
      '2026-12-01',
    );
    expect(guardian.represents).toBe(true);
    expect(guardian.reason).not.toBe(INFORMATION_DELEGATE_REASON);
    const period = facts({
      role: 'relative',
      informationDelegate: true,
      validFrom: '2026-01-01',
      validTo: '2026-06-30',
    });
    expect(representationOn(period, '1950-01-01', '2025-12-31').represents).toBe(false);
    expect(representationOn(period, '1950-01-01', '2026-03-01').represents).toBe(true);
    expect(representationOn(period, '1950-01-01', '2026-07-01').represents).toBe(false);
    expect(
      representationOn(
        facts({ role: 'relative', informationDelegate: true, removed: true }),
        '1950-01-01',
        '2026-03-01',
      ),
    ).toEqual({ represents: false, reason: 'Tolto dai familiari' });
  });
});
