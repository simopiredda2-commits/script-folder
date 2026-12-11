import { ATTACHMENT_MAX_BYTES } from '@mmg/domain/supplies';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Attachments, fileSize, LineAttachments } from '../src/components/Attachments';

/** Due allegati inventati, come li restituisce il servizio. */
const ROWS = [
  {
    id: 'a1',
    nome: 'Referto di prova.pdf',
    tipo: 'application/pdf',
    dimensione: 2 * 1024 * 1024 + 300 * 1024,
    aggiuntoIl: '2026-12-01T09:30:00.000Z',
    aggiuntoDa: 'Medico inventato',
  },
  {
    id: 'a2',
    nome: 'Foto del documento.jpg',
    tipo: 'image/jpeg',
    dimensione: 80 * 1024,
    aggiuntoIl: '2026-12-02T15:00:00.000Z',
    aggiuntoDa: 'Segreteria inventata',
  },
];

type Call = { method: string; path: string; search: string; body: unknown };

/** Due pazienti dello studio, per «Sposta in un'altra cartella» (D397): il secondo è questo. */
const PATIENTS = [
  {
    id: 'p2',
    nome: 'Maria',
    cognome: 'Rossi',
    dataNascita: '1960-02-01',
    codiceFiscale: 'RSSMRA60B41X001K',
  },
  {
    id: 'p1',
    nome: 'Anna',
    cognome: 'Rossetti',
    dataNascita: '1970-03-04',
    codiceFiscale: 'RSSNNA70C44X001Z',
  },
];

/**
 * Il servizio finto degli allegati della voce; puoAprire dice se chi guarda è il medico. Con
 * `extra`, le tracce dei documenti tolti e l'allegato segnalato dalla segreteria (D397).
 */
function stub(puoAprire: boolean, extra: { tracce?: object[]; segnalato?: string } = {}) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const [path, search = ''] = url.split('?') as [string, string?];
      const method = init?.method ?? 'GET';
      calls.push({
        method,
        path,
        search,
        body: init?.body ? JSON.parse(init.body as string) : null,
      });
      const rows = ROWS.map((r) => ({
        ...r,
        arrivato: null,
        segnalato:
          r.id === extra.segnalato
            ? { il: '2026-12-03T08:00:00.000Z', da: 'Segreteria inventata' }
            : null,
      }));
      const body =
        method === 'GET'
          ? path === '/api/pazienti'
            ? { pazienti: PATIENTS }
            : {
                allegati: rows,
                tracce: extra.tracce ?? [],
                puoAllegare: true,
                puoAprire,
                puoSegnalare: true,
              }
          : path.endsWith('/nomi') || path.endsWith('/togli')
            ? { allegati: 1 }
            : { id: 'nuovo' };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    }),
  );
  return calls;
}

const pdf = (name: string, size?: number) => {
  const f = new File(['%PDF-1.4 prova'], name, { type: 'application/pdf' });
  if (size !== undefined) Object.defineProperty(f, 'size', { value: size });
  return f;
};

describe('Allegati della voce (D376)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('elenco con nome, data e ora, dimensione e autore; il conto va alla voce', async () => {
    const calls = stub(true);
    const counted = vi.fn();
    render(
      <Attachments
        patientId="p1"
        owner={{ tipo: 'farmaco', chiave: 'aic:000000017', nomeVoce: 'Farmaco di prova' }}
        onChange={counted}
      />,
    );
    const group = await screen.findByRole('group', { name: /Allegati/ });
    const rows = within(group).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toMatch(/Referto di prova\.pdf.*2,3 MB.*Medico inventato/);
    expect(rows[1]!.textContent).toContain('80 kB');
    expect(
      within(rows[0]!).getByRole('link', { name: 'Apri Referto di prova.pdf' }),
    ).toHaveProperty('target', '_blank');
    expect(calls[0]!.path).toBe('/api/pazienti/p1/allegati-voce');
    expect(new URLSearchParams(calls[0]!.search).get('chiave')).toBe('aic:000000017');
    await waitFor(() => expect(counted).toHaveBeenCalledWith(2));
    expect(fileSize(1500)).toBe('1 kB');
  });

  it('i file che non si allegano non partono; un PDF parte con la voce', async () => {
    const calls = stub(true);
    render(
      <Attachments
        patientId="p1"
        owner={{ tipo: 'prestazione', chiave: 'codice:89.7', nomeVoce: 'Visita di prova' }}
      />,
    );
    const input = await screen.findByLabelText<HTMLInputElement>('Aggiungi un file');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'nota.txt', { type: 'text/plain' })] },
    });
    expect(await screen.findByText(/«nota\.txt»: si allegano solo PDF, JPEG e PNG/)).toBeTruthy();
    fireEvent.change(input, { target: { files: [pdf('grande.pdf', ATTACHMENT_MAX_BYTES + 1)] } });
    expect(await screen.findByText(/«grande\.pdf» supera 20 MB/)).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    fireEvent.change(input, { target: { files: [pdf('Lettera di prova.pdf')] } });
    // D472: il file aspetta la scelta; nessun pulsante è preselezionato e nulla parte prima.
    const choice = await screen.findByRole('group', { name: 'Che cosa resta da fare' });
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    fireEvent.click(within(choice).getByRole('button', { name: 'Da analizzare dal medico' }));
    expect(
      await screen.findByText(/Allegato aggiunto, da analizzare dal medico: Lettera di prova\.pdf/),
    ).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.path).toBe('/api/pazienti/p1/allegati-voce');
    expect(post.body).toMatchObject({
      tipo: 'prestazione',
      chiave: 'codice:89.7',
      nomeVoce: 'Visita di prova',
      file: { nome: 'Lettera di prova.pdf', tipo: 'application/pdf' },
      scelta: 'medico',
    });
  });

  it('il medico sceglie due allegati: cambia i nomi, poi li toglie con il motivo', async () => {
    const calls = stub(true);
    render(<Attachments patientId="p1" owner={{ terapia: 't1' }} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Referto di prova.pdf' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Foto del documento.jpg' }));
    const chosen = screen.getByRole('group', { name: 'Allegati scelti' });
    expect(chosen.textContent).toContain('2 scelti');

    fireEvent.click(within(chosen).getByRole('button', { name: 'Cambia il nome' }));
    fireEvent.change(screen.getByLabelText('Nome di «Referto di prova.pdf»'), {
      target: { value: 'Referto cardiologico di prova.pdf' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salva i nomi' }));
    expect(
      await screen.findByText(/Nomi cambiati: il nome di prima resta nello storico/),
    ).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/nomi'))!.body).toEqual({
      nomi: [
        { id: 'a1', nome: 'Referto cardiologico di prova.pdf' },
        { id: 'a2', nome: 'Foto del documento.jpg' },
      ],
    });

    // Dopo il salvataggio la scelta riparte da zero.
    await waitFor(() =>
      expect(
        screen.getByRole<HTMLInputElement>('checkbox', { name: 'Referto di prova.pdf' }).checked,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Referto di prova.pdf' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Foto del documento.jpg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Togli' }));
    const reason = screen.getByLabelText(/Perché si tolgono: «Referto di prova\.pdf», «Foto/);
    expect((reason as HTMLTextAreaElement).required).toBe(true);
    fireEvent.change(reason, { target: { value: 'Documento di un altro episodio' } });
    fireEvent.click(screen.getByRole('button', { name: 'Togli 2 allegati' }));
    expect(await screen.findByText(/2 allegati tolti: restano nello storico/)).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/togli'))!.body).toEqual({
      allegati: ['a1', 'a2'],
      motivo: 'Documento di un altro episodio',
    });
  });

  it('la segreteria allega e vede l’elenco, ma non apre, non sceglie e non toglie', async () => {
    stub(false);
    render(<Attachments patientId="p1" owner={{ terapia: 't1' }} />);
    expect(await screen.findByText('Gli allegati li apre il medico.')).toBeTruthy();
    expect(screen.getByText('Referto di prova.pdf')).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('link', { name: /Apri/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Togli' })).toBeNull();
    expect(screen.getByLabelText('Aggiungi un file')).toBeTruthy();
  });

  it('il medico sposta l’allegato scelto nella cartella del paziente giusto, con il motivo; qui resta la traccia (D397)', async () => {
    const calls = stub(true, {
      tracce: [
        {
          id: 't1',
          il: '2026-12-04T10:00:00.000Z',
          da: 'Medico inventato',
          motivo: 'Lettera di un altro paziente',
        },
      ],
    });
    render(<Attachments patientId="p1" owner={{ terapia: 't1' }} />);
    const traces = await screen.findByRole('list', {
      name: 'Documenti tolti perché di un altro paziente',
    });
    expect(traces.textContent).toMatch(
      /^Documento tolto: era di un altro paziente · .* · Medico inventato · motivo: Lettera di un altro paziente$/,
    );
    fireEvent.click(screen.getByLabelText('Referto di prova.pdf'));
    fireEvent.click(screen.getByRole('button', { name: 'Sposta in un’altra cartella' }));
    const move = screen.getByRole<HTMLButtonElement>('button', { name: 'Sposta il documento' });
    expect(move.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Paziente giusto: cognome, nome o codice fiscale'), {
      target: { value: 'Ross' },
    });
    const choice = await screen.findByRole('radio', { name: /Rossi Maria · 01\/02\/1960/ });
    // Il paziente di questa cartella non è fra le scelte.
    expect(screen.queryByRole('radio', { name: /Rossetti/ })).toBeNull();
    expect(calls.find((c) => c.path === '/api/pazienti')!.search).toBe('q=Ross');
    fireEvent.click(choice);
    fireEvent.change(screen.getByLabelText('Perché si sposta'), {
      target: { value: 'Referto di un altro paziente' },
    });
    expect(move.disabled).toBe(false);
    fireEvent.click(move);
    await screen.findByText(
      'Documento spostato nella cartella del paziente giusto: qui resta la traccia, con il motivo',
    );
    expect(calls.find((c) => c.path.endsWith('/sposta'))).toMatchObject({
      method: 'POST',
      path: '/api/pazienti/p1/allegati-voce/sposta',
      body: { allegato: 'a1', motivo: 'Referto di un altro paziente', paziente: 'p2' },
    });
  });

  it('il paziente giusto non è fra gli assistiti dello studio: il file si cancella (D397)', async () => {
    const calls = stub(true);
    render(<Attachments patientId="p1" owner={{ terapia: 't1' }} />);
    fireEvent.click(await screen.findByLabelText('Foto del documento.jpg'));
    fireEvent.click(screen.getByRole('button', { name: 'Sposta in un’altra cartella' }));
    fireEvent.click(
      screen.getByLabelText('Non è fra gli assistiti dello studio: il file si cancella'),
    );
    expect(
      screen.getByLabelText<HTMLInputElement>('Paziente giusto: cognome, nome o codice fiscale')
        .disabled,
    ).toBe(true);
    fireEvent.change(screen.getByLabelText('Perché si sposta'), {
      target: { value: 'Di chi non è assistito' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancella il file' }));
    await screen.findByText('Il file è cancellato: qui resta la traccia, con il motivo');
    expect(calls.find((c) => c.path.endsWith('/sposta'))!.body).toEqual({
      allegato: 'a2',
      motivo: 'Di chi non è assistito',
      fuoriDalloStudio: true,
    });
  });

  it('due allegati scelti: «Sposta» no, uno alla volta (D397)', async () => {
    stub(true);
    render(<Attachments patientId="p1" owner={{ terapia: 't1' }} />);
    fireEvent.click(await screen.findByLabelText('Referto di prova.pdf'));
    fireEvent.click(screen.getByLabelText('Foto del documento.jpg'));
    expect(screen.queryByRole('button', { name: 'Sposta in un’altra cartella' })).toBeNull();
  });

  it('la segreteria segnala che è di un altro paziente; il medico vede la segnalazione e la chiude (D397)', async () => {
    let calls = stub(false);
    render(<Attachments patientId="p1" owner={{ terapia: 't1' }} />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Segnala che «Referto di prova.pdf» è di un altro paziente',
      }),
    );
    await screen.findByText(
      'Segnalato al medico: lo sposta lui nella cartella del paziente giusto',
    );
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      path: '/api/pazienti/p1/allegati-voce/segnala',
      body: { allegato: 'a1' },
    });
    cleanup();
    vi.unstubAllGlobals();
    calls = stub(true, { segnalato: 'a2' });
    render(<Attachments patientId="p1" owner={{ terapia: 't1' }} />);
    const group = await screen.findByRole('group', { name: /Allegati/ });
    const flagged = within(group).getAllByRole('listitem')[1]!;
    expect(flagged.textContent).toContain(
      'Segnalato: è di un altro paziente (03/12/2026 alle 09:00, Segreteria inventata)',
    );
    expect(screen.queryByRole('button', { name: /^Segnala che/ })).toBeNull();
    fireEvent.click(
      within(flagged).getByRole('button', {
        name: '«Foto del documento.jpg» è di questo paziente',
      }),
    );
    await screen.findByText('Segnalazione chiusa: il documento è di questo paziente e resta qui');
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      path: '/api/pazienti/p1/allegati-voce/segnala/chiudi',
      body: { allegato: 'a2' },
    });
  });

  it('gli allegati della riga si leggono solo quando si aprono (ogni lettura è registrata)', async () => {
    const calls = stub(true);
    const { container } = render(
      <LineAttachments patientId="p1" lineId="r1" name="Farmaco di prova" />,
    );
    expect(container.querySelector('summary')!.textContent).toBe('Allegati di Farmaco di prova');
    expect(calls).toHaveLength(0);
    const details = container.querySelector('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    await screen.findByText('Referto di prova.pdf');
    expect(new URLSearchParams(calls[0]!.search).get('riga')).toBe('r1');
  });
});
