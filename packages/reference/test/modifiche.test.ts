import { describe, expect, it } from 'vitest';
import { loadMappings, mappingForTranscription, parseChanges } from '../src';

/**
 * Lettura del CSV «solo modifiche» di un atto che modifica un catalogo (D157): righe nella forma
 * delle trascrizioni degli atti regionali. Gli atti veri di una regione, applicati al suo catalogo,
 * si provano nel suo pacchetto.
 */
describe('lettura del CSV «solo modifiche»', () => {
  const mapping = mappingForTranscription(loadMappings(), 'prestazioni')!;
  const HEADER = [
    'operazione',
    'codice_regionale',
    'codice_nomenclatore',
    'descrizione',
    'branca',
    'tariffa',
    'note',
    'ciclo',
    'sedute',
  ];

  it('toglie e aggiunge, con le righe del file', () => {
    const out = parseChanges(mapping, [
      HEADER,
      ['toglie', '45.30.1', '', '', 'Gastroenterologia', '', '', '', ''],
      [
        'aggiunge',
        '45.30.1A',
        '45.30.1',
        'ASPORTAZIONE O DEMOLIZIONE DI LESIONE DEL DUODENO IN CORSO DI EGDS POLIPECTOMIA',
        'Gastroenterologia',
        '220,10',
        '',
        '',
        '',
      ],
    ]);
    expect(out.problems).toEqual([]);
    expect(out.changes.removals).toEqual([
      { line: 2, key: { regionalCode: '45.30.1', branch: 'Gastroenterologia' } },
    ]);
    expect(out.changes.additions[0]).toMatchObject({
      line: 3,
      record: { regionalCode: '45.30.1A', nationalCode: '45.30.1', fee: 220.1 },
    });
  });

  it('operazione sconosciuta, codice mancante, campo obbligatorio vuoto: problemi con la riga', () => {
    const out = parseChanges(mapping, [
      HEADER,
      ['cambia', '45.30.1', '', '', '', '', '', '', ''],
      ['toglie', '', '', '', 'Gastroenterologia', '', '', '', ''],
      ['aggiunge', '45.30.1A', '45.30.1', '', 'Gastroenterologia', '', '', '', ''],
    ]);
    expect(out.problems.map((p) => [p.line, p.field])).toEqual([
      [2, 'operazione'],
      [3, 'regionalCode'],
      [4, 'description'],
    ]);
    expect(out.changes.additions).toEqual([]);
  });

  it('senza la colonna dell’operazione il file non si legge', () => {
    const out = parseChanges(mapping, [HEADER.slice(1)]);
    expect(out.missingColumns).toEqual(['operazione']);
  });
});
