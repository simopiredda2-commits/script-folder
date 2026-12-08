import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RELEASE_NOTES,
  releaseNotesUpTo,
  unreadReleaseNotes,
  type ReleaseNotes,
} from '../src/release-notes';
import { compareVersions, PROGRAM_VERSION, VERSION_PATTERN } from '../src/release';

/** Numerazione dei rilasci (D306): la versione del programma è l'ultima del registro. */
const REGISTER = join(import.meta.dirname, '..', '..', '..', 'docs', 'rilasci.md');
/** L'impronta dei moduli del CDA2 e del Gateway (D305), aggiornata da `accreditamento:impronta`. */
const FINGERPRINT = join(
  import.meta.dirname,
  '..',
  '..',
  'integrations',
  'accreditamento',
  'impronta-moduli.json',
);

/** Le righe dei rilasci, divise nelle colonne. */
const releaseRows = () =>
  readFileSync(REGISTER, 'utf8')
    .split('\n')
    .filter((l) => /^\|\s*\d+\.\d+\.\d+\s*\|/.test(l))
    .map((l) => l.split('|').map((c) => c.trim()));

const compare = compareVersions;

/** «8/12/2026» del registro come AAAA-MM-GG. */
const isoDay = (d: string) => {
  const [day, month, year] = d.split('/');
  return `${year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}`;
};

describe('rilasci (D306)', () => {
  it('la versione del programma è X.Y.Z ed è l’ultima del registro, in ordine crescente', () => {
    expect(PROGRAM_VERSION).toMatch(VERSION_PATTERN);
    const versions = releaseRows().map((cells) => cells[1]!);
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.at(-1)).toBe(PROGRAM_VERSION);
    for (let i = 1; i < versions.length; i++)
      expect(compare(versions[i - 1]!, versions[i]!), versions[i]).toBeLessThan(0);
  });

  it('l’ultimo rilascio ha l’impronta dei moduli del Gateway di oggi (D305)', () => {
    // Se i moduli cambiano, il rilascio non è equivalente a quello accreditato: la riga nuova del
    // registro lo deve dire con l'impronta nuova, non con quella del rilascio di prima.
    const { sha256 } = JSON.parse(readFileSync(FINGERPRINT, 'utf8')) as { sha256: string };
    const shown = releaseRows().at(-1)![4]!.replace(/[`…]/g, '');
    expect(shown).toMatch(/^[0-9a-f]{12,64}$/);
    expect(sha256.startsWith(shown), `${shown} contro ${sha256}`).toBe(true);
  });

  it('una versione scritta male non passa', () => {
    for (const bad of ['1.0', '1.0.0.0', '01.0.0', 'v1.0.0', '1.0.0-beta'])
      expect(VERSION_PATTERN.test(bad), bad).toBe(false);
    expect(VERSION_PATTERN.test('0.10.3')).toBe(true);
  });
});

/** Le «Novità» (D406): dal registro dei rilasci, in parole semplici. */
describe('novità dei rilasci (D406)', () => {
  /** La prima versione con le «Novità»: quelle di prima non erano in uso. */
  const FIRST = '0.28.0';

  it('ogni rilascio dalla 0.28.0 ha le sue novità, con la data del registro, e niente di più', () => {
    const rows = releaseRows().filter((cells) => compare(cells[1]!, FIRST) >= 0);
    expect(rows.map((cells) => cells[1])).toEqual(RELEASE_NOTES.map((n) => n.version));
    for (const cells of rows) {
      const notes = RELEASE_NOTES.find((n) => n.version === cells[1])!;
      expect(notes.date, notes.version).toBe(isoDay(cells[2]!));
    }
    expect(RELEASE_NOTES.at(-1)!.version).toBe(PROGRAM_VERSION);
  });

  it('frasi per chi lavora: senza codici delle decisioni, percorsi o comandi (D323)', () => {
    for (const notes of RELEASE_NOTES) {
      expect(notes.version).toMatch(VERSION_PATTERN);
      expect(notes.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const item of notes.items) {
        expect(item, item).not.toMatch(
          /\bD\d{2,3}\b|`|\b(apps|packages|docs|sync)\/|pnpm|\.tsx?\b/,
        );
        expect(item, item).toMatch(/^[A-ZÈ«].*\.$/s);
        expect(item.length, item).toBeLessThanOrEqual(400);
      }
    }
  });

  const notes: ReleaseNotes[] = [
    { version: '0.28.0', date: '2026-12-08', items: ['Prima.'] },
    { version: '0.29.0', date: '2027-01-10', items: ['Seconda.'] },
    { version: '0.30.0', date: '2027-02-01', items: ['Terza.'] },
  ];

  it('da leggere: dopo l’ultima letta, fino alla versione del programma, dalla più nuova', () => {
    const v = (list: ReleaseNotes[]) => list.map((n) => n.version);
    expect(v(unreadReleaseNotes('0.28.0', '2026-01-01', notes, '0.30.0'))).toEqual([
      '0.30.0',
      '0.29.0',
    ]);
    expect(v(unreadReleaseNotes('0.30.0', '2026-01-01', notes, '0.30.0'))).toEqual([]);
    // Una versione del programma più vecchia delle note (le note scritte prima del rilascio).
    expect(v(unreadReleaseNotes('0.28.0', '2026-01-01', notes, '0.29.0'))).toEqual(['0.29.0']);
    // Mai lette: solo i rilasci dal giorno in cui è stato creato l'utente.
    expect(v(unreadReleaseNotes(null, '2027-01-10', notes, '0.30.0'))).toEqual([
      '0.30.0',
      '0.29.0',
    ]);
    expect(v(unreadReleaseNotes(null, '2027-03-01', notes, '0.30.0'))).toEqual([]);
    // Un valore scritto male vale come mai lette.
    expect(v(unreadReleaseNotes('ieri', '2027-02-01', notes, '0.30.0'))).toEqual(['0.30.0']);
    expect(v(releaseNotesUpTo('0.29.0', notes))).toEqual(['0.29.0', '0.28.0']);
  });
});
