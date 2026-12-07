import { describe, expect, it } from 'vitest';
import {
  ANAMNESIS_SECTIONS,
  CONTACT_TYPES,
  IMPORT_DESTINATION_KEYS,
  IMPORT_DESTINATIONS,
  MEASURE_KEYS,
  MOTOR_CAPACITY_KEYS,
  normalizeHeaderName,
  PATIENT_STATUS_KEYS,
  PRINTED_SECTIONS_WITHOUT_DESTINATION,
  PROBLEM_CATEGORIES,
  RELATIVE_KEYS,
  REMINDER_CHANNEL_KEYS,
  suggestColumns,
  suggestDestination,
  importDestination,
} from '../src';

/** Catalogo delle destinazioni dell'importazione (tappa 15). */
describe('destinazioni dell’importazione', () => {
  it('una definizione per ogni destinazione, prima i pazienti, ordini diversi', () => {
    expect(IMPORT_DESTINATIONS.map((d) => d.key).sort()).toEqual(
      [...IMPORT_DESTINATION_KEYS].sort(),
    );
    const orders = IMPORT_DESTINATIONS.map((d) => d.order);
    expect(new Set(orders).size).toBe(orders.length);
    expect([...IMPORT_DESTINATIONS].sort((a, b) => a.order - b.order)[0]!.key).toBe('pazienti');
  });

  it('ogni destinazione abbina il paziente per codice fiscale, obbligatorio', () => {
    for (const d of IMPORT_DESTINATIONS) {
      const cf = d.fields.find((f) => f.key === 'codiceFiscale');
      expect(cf, d.key).toMatchObject({ kind: 'fiscalCode', required: true });
    }
  });

  it('campi senza doppioni; chiave naturale fatta di campi della destinazione; sinonimi già normalizzati', () => {
    for (const d of IMPORT_DESTINATIONS) {
      const keys = d.fields.map((f) => f.key);
      expect(new Set(keys).size, d.key).toBe(keys.length);
      for (const k of d.naturalKey) expect(keys, `${d.key}.${k}`).toContain(k);
      for (const f of d.fields) {
        if (f.kind === 'choice') expect(f.choices?.length, `${d.key}.${f.key}`).toBeGreaterThan(0);
        for (const s of f.synonyms) expect(normalizeHeaderName(s), `${d.key}.${f.key}`).toBe(s);
      }
    }
  });

  it('i valori ammessi sono quelli dei moduli della cartella', () => {
    const choices = (dest: string, field: string) =>
      importDestination(dest)!
        .fields.find((f) => f.key === field)!
        .choices!.map((c) => c.key);
    expect(choices('diario', 'contatto')).toEqual([...CONTACT_TYPES]);
    expect(choices('anamnesi', 'sezione')).toEqual([...ANAMNESIS_SECTIONS]);
    expect(choices('anamnesi', 'parente')).toEqual([...RELATIVE_KEYS]);
    expect(choices('problemi', 'categoria')).toEqual([...PROBLEM_CATEGORIES]);
    expect(choices('parametri', 'parametro')).toEqual([...MEASURE_KEYS]);
    expect(choices('capacita_motoria', 'capacita')).toEqual([...MOTOR_CAPACITY_KEYS]);
    expect(choices('pazienti', 'stato')).toEqual([...PATIENT_STATUS_KEYS]);
    expect(choices('pazienti', 'canalePromemoria')).toEqual([...REMINDER_CHANNEL_KEYS]);
    expect(choices('pazienti', 'sesso')).toEqual(['M', 'F']);
  });

  it('suggerimenti: il nome uguale vale più del nome che contiene; una colonna per campo', () => {
    const d = importDestination('pazienti')!;
    const s = suggestColumns(d, [
      'Codice Fiscale',
      'Cognome',
      'Nome',
      'Data di nascita',
      'Nome del medico',
    ]);
    expect(s).toMatchObject({ codiceFiscale: 0, cognome: 1, nome: 2, nascita: 3 });
    expect(Object.values(s).filter((c) => c === 4)).toHaveLength(0);
  });

  it('destinazione suggerita da almeno due campi obbligatori riconosciuti; altrimenti nessuna', () => {
    expect(suggestDestination(['CF', 'Cognome', 'Nome', 'Sesso', 'Data di nascita'])?.key).toBe(
      'pazienti',
    );
    expect(suggestDestination(['Codice fiscale', 'Data', 'Tipo contatto', 'Nota'])?.key).toBe(
      'diario',
    );
    expect(suggestDestination(['Colonna senza nome', 'Altro'])).toBeNull();
  });

  // Un foglio di una cartella stampata (D379, D388): le colonne del paziente, «Voce», «Testo»,
  // le parti e le etichette.
  const sheet = (...labels: string[]) => [
    'Paziente: nominativo',
    'Paziente: data di nascita',
    'Paziente: codice fiscale',
    'Voce',
    'Testo',
    'Parte 1',
    ...labels,
  ];

  it('cartella stampata: il nome del foglio sceglie la destinazione, con due campi obbligatori', () => {
    // Senza il nome, «Tipo» e «Quantità» portano ai farmaci in terapia; con «Ricette», allo storico.
    const ricette = sheet('Tipo', 'Farmaco', 'Quantità', 'Inizio');
    expect(suggestDestination(ricette)?.key).toBe('terapie');
    expect(suggestDestination(ricette, 'Ricette')?.key).toBe('ricette_passate');
    expect(suggestDestination(sheet('Data', 'Codice'), 'Problemi e diagnosi')?.key).toBe(
      'problemi',
    );
    expect(suggestDestination(sheet('Data'), 'Capacità motoria')?.key).toBe('capacita_motoria');
    expect(
      suggestDestination(sheet('Codice fiscale', 'Cognome', 'Nome'), 'Intestazione')?.key,
    ).toBe('pazienti');
    // Il nome non basta: servono comunque due campi obbligatori riconosciuti dai nomi.
    expect(suggestDestination(['Paziente: codice fiscale', 'Lotto'], 'Vaccinazioni')).toBeNull();
    // Il campo principale non conta per scegliere: «Testo» è il vaccino solo dopo la scelta.
    expect(suggestDestination(['Paziente: codice fiscale', 'Testo'], 'Vaccinazioni')?.key).toBe(
      'diario',
    );
    // Le sezioni della cartella stampata senza un menu non propongono niente.
    for (const t of PRINTED_SECTIONS_WITHOUT_DESTINATION)
      expect(suggestDestination(sheet('Registrata il'), t)).toBeNull();
    expect(suggestDestination(sheet('Registrata il'), 'Sezione sconosciuta')?.key).toBe('diario');
  });

  it('cartella stampata: «Testo» al campo principale, se nessun sinonimo l’ha preso (D388)', () => {
    const h = sheet('Data', 'Stato', 'Cronico');
    expect(suggestColumns(importDestination('problemi')!, h)).toMatchObject({
      codiceFiscale: 2,
      data: 6,
      descrizione: 4,
      stato: 7,
      cronico: 8,
    });
    expect(suggestColumns(importDestination('ricette_passate')!, sheet('Tipo'))).toMatchObject({
      data: 4,
      tipo: 6,
    });
    // Un sinonimo vale di più: «Testo» resta libero se il campo principale ha già la sua colonna.
    expect(suggestColumns(importDestination('problemi')!, sheet('Descrizione')).descrizione).toBe(
      6,
    );
    // Senza campo principale, «Testo» non va da nessuna parte.
    expect(Object.values(suggestColumns(importDestination('scelte')!, sheet()))).not.toContain(4);
    // Le etichette dell'esportazione che prima non avevano un sinonimo esatto.
    expect(
      suggestColumns(importDestination('problemi')!, ['Codice per il Profilo']).codiceIcd9,
    ).toBe(0);
    expect(
      suggestColumns(importDestination('anamnesi')!, ['Nati ancora in vita', 'Gravidanze']),
    ).toMatchObject({ numero_11638_4: 0, numero_11996_6: 1 });
  });

  it('cartella stampata: la colonna con il nome del campo vale più di quella del paziente (D388)', () => {
    const patients = importDestination('pazienti')!;
    const identity = [
      'Paziente: nominativo',
      'Paziente: data di nascita',
      'Paziente: luogo di nascita',
      'Paziente: codice fiscale',
    ];
    const labelled = [
      'Cognome',
      'Nome',
      'Sesso',
      'Data di nascita',
      'Luogo di nascita',
      'Codice fiscale',
    ];
    expect(suggestColumns(patients, [...identity, 'Titolo 1', ...labelled])).toMatchObject({
      pazienteNominativo: 0,
      cognome: 5,
      nome: 6,
      sesso: 7,
      nascita: 8,
      luogoNascita: 9,
      codiceFiscale: 10,
    });
    // Senza le colonne con il nome del campo, quelle del paziente ricavate dal lettore.
    expect(suggestColumns(patients, [...identity, 'Titolo 1'])).toMatchObject({
      nascita: 1,
      luogoNascita: 2,
      codiceFiscale: 3,
    });
  });
});
