import { describe, expect, it } from 'vitest';
import { hasEmphasis, parseEmphasis, parseInline, plainText } from '../src/emphasis';

const t = (text: string) => ({ kind: 'text', text });

describe('Evidenza nel testo (D315)', () => {
  it('grassetto ed evidenziato su una riga', () => {
    expect(parseInline('PA **140/90**, da ==ricontrollare== fra un mese')).toEqual([
      t('PA '),
      { kind: 'bold', children: [t('140/90')] },
      t(', da '),
      { kind: 'mark', children: [t('ricontrollare')] },
      t(' fra un mese'),
    ]);
  });

  it('i segni che non si chiudono, o con uno spazio dentro, restano scritti', () => {
    for (const line of [
      'PA ==> stabile ==> bene',
      '2 ** 3 fa 8',
      '**aperto e mai chiuso',
      '== spazio dopo l’apertura==',
      '==spazio prima della chiusura ==',
      '====',
      '****',
    ])
      expect(parseInline(line)).toEqual([t(line)]);
  });

  it('un segno dentro l’altro, una volta sola', () => {
    expect(parseInline('==dose **raddoppiata**==')).toEqual([
      {
        kind: 'mark',
        children: [t('dose '), { kind: 'bold', children: [t('raddoppiata')] }],
      },
    ]);
    // La chiusura è la prima che vale: lo stesso segno non sta dentro sé stesso.
    expect(parseInline('**a ==b **c** b== a**')).toEqual([
      { kind: 'bold', children: [t('a ==b **c')] },
      t(' b== a**'),
    ]);
  });

  it('paragrafi, righe che vanno a capo ed elenchi', () => {
    expect(parseEmphasis('Riferisce:\n- tosse\n- **febbre**\n\nNulla altro.\nSta bene.')).toEqual([
      { kind: 'paragraph', lines: [[t('Riferisce:')]] },
      { kind: 'list', items: [[t('tosse')], [{ kind: 'bold', children: [t('febbre')] }]] },
      { kind: 'paragraph', lines: [[t('Nulla altro.')], [t('Sta bene.')]] },
    ]);
    // Le righe della fine di Windows contano come le altre.
    expect(parseEmphasis('a\r\nb')).toEqual([{ kind: 'paragraph', lines: [[t('a')], [t('b')]] }]);
  });

  it('il testo senza i segni, per il Profilo', () => {
    expect(plainText('Reazione ==grave== a **penicillina**\n- orticaria')).toBe(
      'Reazione grave a penicillina\n- orticaria',
    );
    expect(plainText('PA ==> stabile')).toBe('PA ==> stabile');
    expect(hasEmphasis('PA ==> stabile')).toBe(false);
    expect(hasEmphasis('PA ==stabile==')).toBe(true);
  });
});
