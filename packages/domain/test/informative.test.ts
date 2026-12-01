import { describe, expect, it } from 'vitest';
import {
  CONSENT_KINDS,
  NOTICE_KEYS,
  NOTICE_LIMITS,
  noticeBody,
  noticeIssues,
  noticeKind,
  noticeParagraphs,
} from '../src';

/** Informative per i pazienti (D317): testi dello studio, a versioni, con il loro consenso. */
describe('Informative per i pazienti (D317)', () => {
  it('tre informative: dello studio, sul Fascicolo, sulla condivisione nell’AFT', () => {
    expect(NOTICE_KEYS).toEqual(['studio', 'fascicolo', 'aft']);
    expect(noticeKind('aft')?.label).toBe('Informativa sulla condivisione con i medici dell’AFT');
    expect(noticeKind('nessuna')).toBeUndefined();
  });

  it('ogni consenso ha la sua informativa: Fascicolo, AFT, e quella dello studio per gli altri', () => {
    const byKind = Object.fromEntries(CONSENT_KINDS.map((k) => [k.key, k.notice]));
    expect(byKind).toEqual({
      fse_cura: 'fascicolo',
      fse_prevenzione_curanti: 'fascicolo',
      fse_prevenzione_enti: 'fascicolo',
      fse_profilassi: 'fascicolo',
      aft_condivisione: 'aft',
      aft_condivisione_pregressi: 'aft',
      altro: 'studio',
    });
  });

  it('il titolo serve se c’è il testo; un testo vuoto toglie l’informativa', () => {
    expect(noticeIssues({ titolo: '', testo: 'Testo dello studio', versione: null })).toEqual([
      'Titolo: manca',
    ]);
    expect(noticeIssues({ titolo: 'Informativa', testo: 'Testo', versione: null })).toEqual([]);
    expect(noticeIssues({ titolo: '', testo: '  \n ', versione: null })).toEqual([]);
  });

  it('lo schema: campi stretti, limiti, la versione di partenza o nessuna', () => {
    const ok = { titolo: ' Informativa ', testo: 'Testo', versione: null };
    expect(noticeBody.parse(ok).titolo).toBe('Informativa');
    expect(noticeBody.safeParse({ ...ok, altro: 1 }).success).toBe(false);
    expect(noticeBody.safeParse({ ...ok, versione: 'non-una-versione' }).success).toBe(false);
    expect(
      noticeBody.safeParse({ ...ok, titolo: 'x'.repeat(NOTICE_LIMITS.title + 1) }).success,
    ).toBe(false);
    expect(
      noticeBody.safeParse({ ...ok, testo: 'x'.repeat(NOTICE_LIMITS.text + 1) }).success,
    ).toBe(false);
  });

  it('i paragrafi da stampare: la riga vuota li separa, gli a capo dentro restano', () => {
    const text = 'Primo paragrafo,\nsu due righe.  \r\n\r\n- voce uno\n- voce due\n \n\n\nUltimo.';
    expect(noticeParagraphs(text)).toEqual([
      'Primo paragrafo,\nsu due righe.',
      '- voce uno\n- voce due',
      'Ultimo.',
    ]);
    expect(noticeParagraphs('  \n\n ')).toEqual([]);
  });
});
