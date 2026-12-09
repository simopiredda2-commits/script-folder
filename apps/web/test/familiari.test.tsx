import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PatientFacts } from '../src/components/PatientFacts';
import type { Patient } from '../src/pages/RecordPage';
import { RelativesSection, type Relative } from '../src/pages/RelativesSection';

type Handler = (method: string, path: string, body: unknown) => { status?: number; body: unknown };

/** Il servizio finto: ogni richiesta passa dal gestore e resta nell'elenco delle chiamate. */
function stub(handler: Handler) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? (JSON.parse(init.body as string) as unknown) : null;
      calls.push({ method, path: url, body });
      const r = handler(method, url, body);
      return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status ?? 200 }));
    }),
  );
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PID = 'p1';
const MOTHER: Relative = {
  id: 'r1',
  ruolo: 'madre',
  ruoloNome: 'Madre',
  relazione: null,
  cognome: 'Esempio',
  nome: 'Maria',
  codiceFiscale: null,
  telefono: '000 0000101',
  email: 'maria.esempio@example.org',
  rappresentanzaSanitaria: false,
  assiste: false,
  incaricato: false,
  provvedimento: null,
  dal: null,
  al: null,
  note: null,
  etichetta: 'Maria Esempio (madre)',
  rappresenta: true,
  perche: 'Genitore di un paziente minorenne (L. 219/2017, art. 3, c. 2)',
};
const GRANNY: Relative = {
  ...MOTHER,
  id: 'r2',
  ruolo: 'familiare',
  ruoloNome: 'Familiare o persona di riferimento',
  relazione: 'nonna',
  nome: 'Ada',
  cognome: 'Anziana',
  telefono: null,
  email: null,
  etichetta: 'Ada Anziana (nonna)',
  rappresenta: false,
  perche: 'Familiare o persona di riferimento: solo un recapito',
};

function section(canWrite = true, onSaved = vi.fn()) {
  render(
    <RelativesSection
      patientId={PID}
      relatives={[MOTHER, GRANNY]}
      canWrite={canWrite}
      onSaved={onSaved}
    />,
  );
  return onSaved;
}

describe('Genitori, tutori e familiari nei dati amministrativi (D316)', () => {
  it('chi rappresenta il paziente e chi è un recapito, con il perché e i recapiti', () => {
    section();
    const list = screen.getByRole('list', { name: 'Familiari del paziente' });
    const [mother, granny] = within(list)
      .getAllByRole('listitem', { name: undefined })
      .filter((li) => li.classList.contains('familiare'));
    expect(within(mother!).getByText('Rappresenta il paziente')).toBeTruthy();
    expect(within(mother!).getByText(/L\. 219\/2017, art\. 3, c\. 2/)).toBeTruthy();
    expect(within(mother!).getByRole('link', { name: '000 0000101' }).getAttribute('href')).toBe(
      'tel:0000000101',
    );
    expect(within(granny!).getByText('Recapito')).toBeTruthy();
    expect(within(granny!).getByText('Nessun recapito.')).toBeTruthy();
  });

  it('senza il permesso di scrivere: niente pulsanti', () => {
    section(false);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('amministratore di sostegno: la casella e il provvedimento compaiono; il corpo li porta', async () => {
    const calls = stub(() => ({ status: 201, body: { id: 'r3' } }));
    const onSaved = section();
    fireEvent.click(screen.getByRole('button', { name: /Aggiungi un familiare/ }));
    expect(screen.queryByLabelText(/rappresentanza in ambito sanitario/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Ruolo'), {
      target: { value: 'amministratore_sostegno' },
    });
    fireEvent.change(screen.getByLabelText('Cognome'), { target: { value: 'Prova' } });
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Bruna' } });
    fireEvent.click(screen.getByLabelText(/rappresentanza in ambito sanitario/));
    fireEvent.change(screen.getByLabelText('Provvedimento di nomina'), {
      target: { value: 'Decreto di prova' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Salva il familiare/ }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls).toEqual([
      {
        method: 'POST',
        path: `/api/pazienti/${PID}/familiari`,
        body: {
          ruolo: 'amministratore_sostegno',
          relazione: null,
          cognome: 'Prova',
          nome: 'Bruna',
          codiceFiscale: null,
          telefono: null,
          email: null,
          rappresentanzaSanitaria: true,
          assiste: false,
          incaricato: false,
          provvedimento: 'Decreto di prova',
          dal: null,
          al: null,
          note: null,
        },
      },
    ]);
    expect(screen.getByText('Familiare aggiunto.')).toBeTruthy();
  });

  it('per i genitori niente rappresentanza sanitaria né provvedimento nel corpo', async () => {
    const calls = stub(() => ({ status: 201, body: { id: 'r3' } }));
    section();
    fireEvent.click(screen.getByRole('button', { name: /Aggiungi un familiare/ }));
    expect(screen.queryByLabelText('Provvedimento di nomina')).toBeNull();
    fireEvent.change(screen.getByLabelText('Cognome'), { target: { value: 'Esempio' } });
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Paolo' } });
    fireEvent.change(screen.getByLabelText('Ruolo'), { target: { value: 'padre' } });
    fireEvent.click(screen.getByRole('button', { name: /Salva il familiare/ }));
    await waitFor(() => expect(calls).toHaveLength(1));
    const body = calls[0]!.body as Record<string, unknown>;
    expect(body.ruolo).toBe('padre');
    expect(body).not.toHaveProperty('rappresentanzaSanitaria');
    expect(body.provvedimento).toBeNull();
  });

  it('chi assiste e chi è incaricato dal paziente: le caselle, il corpo e le etichette (D421)', async () => {
    const calls = stub(() => ({ status: 201, body: { id: 'r3' } }));
    const onSaved = vi.fn();
    render(
      <RelativesSection
        patientId={PID}
        relatives={[{ ...GRANNY, assiste: true, incaricato: true }]}
        canWrite
        onSaved={onSaved}
      />,
    );
    const granny = screen
      .getAllByRole('listitem')
      .find((li) => li.classList.contains('familiare'))!;
    expect(within(granny).getByText('Incaricato dal paziente')).toBeTruthy();
    expect(within(granny).getByText('Assiste il paziente')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Aggiungi un familiare/ }));
    fireEvent.change(screen.getByLabelText('Ruolo'), { target: { value: 'familiare' } });
    fireEvent.change(screen.getByLabelText('Cognome'), { target: { value: 'Fida' } });
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Anna' } });
    fireEvent.click(screen.getByLabelText('Assiste il paziente'));
    fireEvent.click(screen.getByLabelText(/Incaricato dal paziente di ricevere le informazioni/));
    fireEvent.click(screen.getByRole('button', { name: /Salva il familiare/ }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls[0]!.body).toMatchObject({
      ruolo: 'familiare',
      cognome: 'Fida',
      nome: 'Anna',
      assiste: true,
      incaricato: true,
    });
  });

  it('«Modifica» apre il modulo con i dati e manda la versione nuova per intero', async () => {
    const calls = stub(() => ({ body: { id: MOTHER.id } }));
    section();
    fireEvent.click(screen.getByRole('button', { name: /Modifica Maria Esempio/ }));
    const phone = screen.getByLabelText<HTMLInputElement>('Telefono');
    expect(phone.value).toBe('000 0000101');
    fireEvent.change(phone, { target: { value: '000 0000199' } });
    fireEvent.click(screen.getByRole('button', { name: /Salva il familiare/ }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({
      method: 'PUT',
      path: `/api/pazienti/${PID}/familiari/${MOTHER.id}`,
      body: { ruolo: 'madre', telefono: '000 0000199', email: 'maria.esempio@example.org' },
    });
  });

  it('«Togli» chiede conferma, poi toglie; «Lascia com’era» annulla', async () => {
    const calls = stub(() => ({ body: { id: GRANNY.id, tolto: true } }));
    section();
    fireEvent.click(screen.getByRole('button', { name: /Togli Ada Anziana/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lascia com’era' }));
    expect(calls).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Togli Ada Anziana/ }));
    fireEvent.click(screen.getByRole('button', { name: /Conferma: togli Ada Anziana/ }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: `/api/pazienti/${PID}/familiari/${GRANNY.id}/rimozione`,
    });
    expect(screen.getByText(/Ada Anziana tolto dai familiari: resta nello storico/)).toBeTruthy();
  });

  it('un rifiuto del servizio resta nel modulo, campo per campo', async () => {
    stub(() => ({
      status: 400,
      body: {
        errore: 'Dati da correggere',
        dettagli: { problemi: ['Codice fiscale del familiare: non è valido'] },
      },
    }));
    section();
    fireEvent.click(screen.getByRole('button', { name: /Aggiungi un familiare/ }));
    fireEvent.change(screen.getByLabelText('Cognome'), { target: { value: 'Errata' } });
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Prova' } });
    fireEvent.change(screen.getByLabelText('Codice fiscale'), {
      target: { value: 'xxxxxx00a00x000x' },
    });
    expect(screen.getByLabelText<HTMLInputElement>('Codice fiscale').value).toBe(
      'XXXXXX00A00X000X',
    );
    fireEvent.click(screen.getByRole('button', { name: /Salva il familiare/ }));
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('Non salvato.');
    // Il modulo resta aperto con quello che si è scritto.
    expect(screen.getByLabelText<HTMLInputElement>('Cognome').value).toBe('Errata');
  });
});

describe('La fascia del paziente con chi lo rappresenta (D316)', () => {
  const patient: Patient = {
    id: PID,
    firstName: 'Luca',
    lastName: 'Esempio',
    sex: 'M',
    birthDate: '2011-03-01',
    birthPlaceName: null,
    fiscalCode: 'XXXXXX00X00X000X',
    phone: null,
    email: null,
    asl: null,
    status: 'active',
    rappresentanti: [
      {
        id: MOTHER.id,
        etichetta: MOTHER.etichetta,
        ruoloNome: 'Madre',
        nome: 'Maria',
        cognome: 'Esempio',
        telefono: '000 0000101',
        email: null,
        perche: MOTHER.perche,
      },
    ],
  };

  it('anche senza il riepilogo clinico: il rappresentante con il telefono e il perché nel titolo', () => {
    render(
      <MemoryRouter>
        <PatientFacts patient={patient} summary={null} />
      </MemoryRouter>,
    );
    const pill = screen.getByText(/Rappresentante: Maria Esempio \(madre\)/);
    expect(pill.textContent).toBe('Rappresentante: Maria Esempio (madre) · 000 0000101');
    expect(pill.getAttribute('title')).toBe(MOTHER.perche);
    expect(
      within(screen.getByRole('list', { name: 'In evidenza' })).getAllByRole('listitem'),
    ).toHaveLength(1);
  });

  it('senza rappresentanti né riepilogo, niente elenco «In evidenza»', () => {
    render(
      <MemoryRouter>
        <PatientFacts patient={{ ...patient, rappresentanti: [] }} summary={null} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('list', { name: 'In evidenza' })).toBeNull();
  });
});
