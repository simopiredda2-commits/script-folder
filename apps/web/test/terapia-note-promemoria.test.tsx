import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';

/**
 * La scheda della terapia (D376, D389): le note del medico solo a chi legge il diario, il
 * promemoria, fin quando bastano le confezioni già prescritte (dal contatore, senza suggerire
 * niente) e gli allegati della terapia. Pazienti e farmaci inventati.
 */

const THERAPY = {
  id: 't1',
  drugName: 'Farmaco di prova 5 mg',
  drugAic: '900000017',
  activeIngredient: null,
  kind: 'chronic',
  status: 'active',
  dose: '1',
  doseUnit: 'compressa',
  frequency: 'una volta al giorno',
  timeOfDay: null,
  aifaNote: null,
  reserved: false,
  important: false,
  shortage: null,
  atc: null,
  drugClass: null,
  equivalenceGroup: null,
  dpc: false,
  route: null,
  unitsPerDay: '1',
  startOn: '2026-01-01',
  endOn: null,
  packsPerPrescription: 1,
  indicationEntryId: null,
  habitualExemptionCode: null,
  suggestedByName: null,
  suggestedByFacility: null,
  suggestedOn: null,
  patientInstructions: null,
  notReimbursable: false,
  byActiveIngredient: false,
  notSubstitutable: false,
  notSubstitutableReason: null,
  notSubstitutableCode: null,
  multiPrescription: false,
  suggestedS: false,
  hospitalH: false,
  suspendedReason: null,
  aifaChanges: [],
};

const COVERAGE = {
  ultimaIl: '2027-10-01',
  confezioni: 2,
  finoAl: '2027-11-25',
  altroProgramma: true,
};

/** Le richieste che scrivono, con il corpo. */
const sent: { method: string; url: string; body: unknown }[] = [];

function stub(role: string, therapy: object, puoLeggereNote: boolean) {
  const paths: string[] = [];
  sent.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      paths.push(url);
      if (init?.method && init.method !== 'GET')
        sent.push({ method: init.method, url, body: JSON.parse((init.body as string) ?? 'null') });
      const path = url.split('?')[0]!;
      let body: unknown = {};
      if (path === '/api/io')
        body = {
          id: 'u1',
          nome: 'Utente inventato',
          ruoli: [{ codice: role, nome: role }],
          postazione: null,
        };
      else if (path === '/api/pazienti/p1')
        body = {
          paziente: {
            id: 'p1',
            firstName: 'Lina',
            lastName: 'Rota',
            sex: 'F',
            birthDate: '1950-01-01',
            birthPlaceName: null,
            fiscalCode: 'RTOLNI50A41X000A',
            phone: null,
            email: null,
            asl: null,
            status: 'active',
            deceasedOn: null,
          },
          riepilogo: null,
        };
      else if (path === '/api/pazienti/p1/terapie')
        body = { terapie: [{ ...THERAPY, ...therapy }], puoLeggereNote };
      else if (path === '/api/pazienti/p1/allegati-voce')
        body = { allegati: [], puoAllegare: true, puoAprire: role !== 'secretary' };
      else if (path === '/api/oggi')
        body = { data: '2026-11-20', appuntamenti: [], code: { daFirmare: 0 } };
      else if (path === '/api/pazienti/p1/storico-prescrizioni')
        body = { ultimi12Mesi: 0, annullateUltimi12Mesi: 0, voci: [] };
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }),
  );
  return paths;
}

/** Il valore di una voce dei dati della scheda, dal suo nome. */
const value = (name: string) =>
  screen.getByText(name, { selector: 'dt' }).nextElementSibling!.textContent;

describe('scheda della terapia: note, promemoria, confezioni, allegati (D376, D389)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.history.pushState({}, '', '/');
  });

  it('il medico vede le note, il promemoria, fin quando bastano le confezioni e gli allegati', async () => {
    const paths = stub(
      'owner_doctor',
      {
        doctorNotes: 'Ricordare il controllo della pressione',
        reminderOn: '2026-12-15',
        reminderDoneAt: null,
        confezioni: COVERAGE,
      },
      true,
    );
    window.history.pushState({}, '', '/pazienti/p1/terapie/t1');
    render(<App />);
    await screen.findByText('Note del medico', { selector: 'dt' });
    expect(value('Note del medico')).toBe('Ricordare il controllo della pressione');
    expect(value('Promemoria il')).toBe('15/12/2026');
    expect(value('Confezioni prescritte')).toBe(
      'Bastano fino al 25/11/2027 compreso: 2 confezioni con la ricetta del 01/10/2027, fatta con un altro programma',
    );
    const attachments = screen.getByRole('heading', { name: 'Allegati' }).closest('section')!;
    expect(await within(attachments).findByText('Nessun allegato.')).toBeTruthy();
    expect(paths).toContain('/api/pazienti/p1/allegati-voce?terapia=t1');
  });

  it('a chi non legge il diario niente note; il promemoria fatto lo dice; senza conto «Non si sa»', async () => {
    stub(
      'secretary',
      {
        reminderOn: '2026-11-10',
        reminderDoneAt: '2026-11-11T08:00:00.000Z',
        confezioni: null,
      },
      false,
    );
    window.history.pushState({}, '', '/pazienti/p1/terapie/t1');
    render(<App />);
    await screen.findByText('Promemoria il', { selector: 'dt' });
    expect(screen.queryByText('Note del medico')).toBeNull();
    expect(value('Promemoria il')).toBe('10/11/2026 · segnato come fatto');
    expect(value('Confezioni prescritte')).toMatch(/^Non si sa: servono le unità al giorno/);
  });

  it('nel modulo: le note e il promemoria vanno al servizio; chi non legge le note non le manda', async () => {
    stub('owner_doctor', { doctorNotes: 'Nota di prova', reminderOn: null }, true);
    window.history.pushState({}, '', '/pazienti/p1/terapie/t1/modifica');
    const first = render(<App />);
    const notes = await screen.findByLabelText<HTMLTextAreaElement>(/Note del medico/);
    await waitFor(() => expect(notes.value).toBe('Nota di prova'));
    fireEvent.change(notes, { target: { value: 'Nota cambiata di prova' } });
    fireEvent.change(screen.getByLabelText(/Promemoria il/), { target: { value: '2026-12-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salva la scheda' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      method: 'PUT',
      url: '/api/pazienti/p1/terapie/t1',
      body: { doctorNotes: 'Nota cambiata di prova', reminderOn: '2026-12-20' },
    });
    first.unmount();
    vi.unstubAllGlobals();

    stub('owner_doctor', { doctorNotes: null, reminderOn: '2026-12-20' }, false);
    window.history.pushState({}, '', '/pazienti/p1/terapie/t1/modifica');
    render(<App />);
    const reminder = await screen.findByLabelText<HTMLInputElement>(/Promemoria il/);
    await waitFor(() => expect(reminder.value).toBe('2026-12-20'));
    expect(screen.queryByLabelText(/Note del medico/)).toBeNull();
    fireEvent.change(reminder, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salva la scheda' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.body).toMatchObject({ reminderOn: null });
    expect(sent[0]!.body).not.toHaveProperty('doctorNotes');
  });
});
