import { PAPER_CERTIFICATE_PUBLIC_SECTOR, PAPER_CERTIFICATE_STEPS } from '@mmg/domain/sick-leave';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../src/lib/session';
import type { Certificate } from '../src/lib/certificates';
import { CertificatesPage } from '../src/pages/CertificatesPage';

/**
 * Certificato di malattia su carta (D325): si rilascia solo dopo un invio non riuscito per la
 * trasmissione; dopo una risposta mancata, solo se l'INPS dice che non è arrivato. Su carta si
 * stampano certificato e attestato, si consegnano su carta e si dice al lavoratore che cosa fare.
 * Servizio finto, dati inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const me = {
  id: 'u1',
  nome: 'Medico inventato',
  ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
  postazione: 'Studio',
  archivio: null,
};

const certificate = (over: Partial<Certificate>): Certificate => ({
  id: 'c1',
  stato: 'error',
  etichettaStato: 'Errore',
  tipo: 'I',
  etichettaTipo: 'Inizio',
  visita: 'A',
  etichettaVisita: 'Ambulatoriale',
  ruolo: 'S',
  dataRilascio: '2026-12-03',
  dataInizio: '2026-12-03',
  dataFine: '2026-12-05',
  giorni: 3,
  codiceDiagnosi: '487.1',
  noteDiagnosi: 'Sindrome influenzale di prova',
  giornataLavorata: false,
  trauma: false,
  agevolazioni: null,
  residenza: null,
  reperibilita: null,
  protocollo: null,
  ricevutoIl: null,
  rettificaDi: null,
  rettificaDelCartaceoDel: null,
  cartaceo: null,
  suCarta: false,
  suCartaDopoRispostaMancata: false,
  annullamento: null,
  errore: null,
  annullabile: false,
  rettificabile: false,
  rettificabileSuCarta: false,
  continuabile: false,
  invioInterrotto: false,
  inviatoIl: null,
  ...over,
});

/**
 * Il servizio finto: un certificato come la prova chiede; le richieste mandate si contano. Con
 * `after`, dopo la prima richiesta mandata l'elenco dà quel certificato.
 */
function service(c: Certificate, after?: Certificate) {
  const posts: { path: string; body: unknown }[] = [];
  let current = c;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(init.body as string) as unknown });
        if (after) current = after;
        return Promise.resolve(json(200, { ...c, stato: 'paper' }));
      }
      if (path === '/api/io') return Promise.resolve(json(200, me));
      if (path === '/api/stampa/preferenze')
        return Promise.resolve(json(200, { postazione: null, preferenze: [] }));
      if (path === '/api/pazienti/p1')
        return Promise.resolve(
          json(200, { paziente: { firstName: 'Paola', lastName: 'Inventata' } }),
        );
      if (path === '/api/pazienti/p1/certificati')
        return Promise.resolve(
          json(200, {
            certificati: [current],
            residenza: null,
            recapiti: { email: true, telefono: true, emailDatore: true },
          }),
        );
      return Promise.resolve(json(200, {}));
    }),
  );
  return posts;
}

function page() {
  render(
    <SessionProvider>
      <MemoryRouter initialEntries={['/pazienti/p1/certificati']}>
        <Routes>
          <Route path="/pazienti/:id/certificati" element={<CertificatesPage />} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

const PAPER = 'Su carta, se la trasmissione non è possibile';

describe('certificato di malattia su carta (D325)', () => {
  it('servizio non raggiungibile: il motivo parte dall’errore, si rilascia su carta', async () => {
    const posts = service(
      certificate({
        suCarta: true,
        errore: {
          tipo: 'unreachable',
          codice: null,
          messaggio: 'Servizio INPS non raggiungibile (prova)',
        },
      }),
    );
    page();
    const group = within(await screen.findByRole('group', { name: PAPER }));
    // Nessuna casella dell'esito: l'invio non è mai partito.
    expect(group.queryByRole('checkbox')).toBeNull();
    const reason = group.getByLabelText<HTMLInputElement>('Perché su carta');
    expect(reason.value).toBe('Servizio INPS non raggiungibile (prova)');
    // Un motivo troppo corto non basta.
    await userEvent.clear(reason);
    await userEvent.type(reason, 'no');
    const button = group.getByRole<HTMLButtonElement>('button', { name: 'Rilascia su carta' });
    expect(button.disabled).toBe(true);
    await userEvent.type(reason, ' rete dello studio');
    expect(button.disabled).toBe(false);
    await userEvent.click(button);
    await vi.waitFor(() =>
      expect(posts).toEqual([
        { path: '/api/certificati/c1/cartaceo', body: { motivo: 'no rete dello studio' } },
      ]),
    );
  });

  it('invio senza risposta: su carta solo dopo aver segnato che all’INPS non è arrivato', async () => {
    const posts = service(
      certificate({
        suCarta: true,
        suCartaDopoRispostaMancata: true,
        errore: { tipo: 'timeout', codice: null, messaggio: 'Nessuna risposta dall’INPS' },
      }),
    );
    page();
    const group = within(await screen.findByRole('group', { name: PAPER }));
    const button = group.getByRole<HTMLButtonElement>('button', { name: 'Rilascia su carta' });
    expect(button.disabled).toBe(true);
    await userEvent.click(
      group.getByRole('checkbox', { name: 'Ho chiesto all’INPS: il certificato non è arrivato' }),
    );
    expect(button.disabled).toBe(false);
    await userEvent.click(button);
    await vi.waitFor(() =>
      expect(posts).toEqual([
        {
          path: '/api/certificati/c1/cartaceo',
          body: { motivo: 'Nessuna risposta dall’INPS', nonArrivato: true },
        },
      ]),
    );
  });

  it('invio senza risposta segnato «Non è arrivato»: il motivo parte dal nuovo errore', async () => {
    // La scheda resta aperta mentre il certificato passa da «In invio» all'errore: il motivo non
    // resta quello vuoto di prima.
    const notArrived = 'Non arrivato all’INPS, secondo l’INPS: si può rimandare';
    const posts = service(
      certificate({
        stato: 'sending',
        etichettaStato: 'In invio',
        invioInterrotto: true,
        inviatoIl: '2026-12-03T09:00:00Z',
      }),
      certificate({
        suCarta: true,
        errore: { tipo: 'unreachable', codice: null, messaggio: notArrived },
      }),
    );
    page();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Non è arrivato: torna da inviare' }),
    );
    expect(screen.queryByRole('group', { name: PAPER })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Sì, confermo' }));
    const group = within(await screen.findByRole('group', { name: PAPER }));
    expect(group.getByLabelText<HTMLInputElement>('Perché su carta').value).toBe(notArrived);
    // L'esito è già segnato: nessuna casella, il pulsante è attivo.
    expect(group.queryByRole('checkbox')).toBeNull();
    expect(
      group.getByRole<HTMLButtonElement>('button', { name: 'Rilascia su carta' }).disabled,
    ).toBe(false);
    expect(posts).toEqual([
      { path: '/api/certificati/c1/esito-invio', body: { esito: 'non_arrivato' } },
    ]);
  });

  it('scartato dall’INPS per i dati: si corregge e si rimanda, la carta non c’è', async () => {
    service(
      certificate({
        errore: { tipo: 'rejected', codice: 'E01', messaggio: 'Dato non valido (prova)' },
      }),
    );
    page();
    await screen.findByText(/Dato non valido \(prova\)/);
    expect(screen.queryByRole('group', { name: PAPER })).toBeNull();
  });

  it('su carta: stampe, istruzioni per il lavoratore, niente email né SMS, consegna su carta', async () => {
    const posts = service(
      certificate({
        stato: 'paper',
        etichettaStato: 'Cartaceo',
        cartaceo: { il: '2026-12-03T09:30:00Z', motivo: 'Servizio non raggiungibile (prova)' },
        annullabile: true,
        rettificabileSuCarta: true,
        continuabile: true,
      }),
    );
    page();
    await screen.findByText(/Rilasciato su carta il .*: Servizio non raggiungibile \(prova\)/);
    const worker = within(screen.getByRole('group', { name: 'Che cosa fa il lavoratore' }));
    for (const step of [...PAPER_CERTIFICATE_STEPS, PAPER_CERTIFICATE_PUBLIC_SECTOR])
      expect(worker.getByText(step)).toBeTruthy();
    for (const name of [/Email al lavoratore/, /SMS/, /Copia per il lavoratore/])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('link', { name: /Copia per il lavoratore/ })).toBeNull();
    // Rettifica e annullamento con le parole della carta.
    screen.getByRole('group', { name: 'Rettifica su carta: anticipa la fine della prognosi' });
    screen.getByRole('group', { name: 'Annulla il certificato su carta, solo nel programma' });
    expect(screen.queryByRole('group', { name: PAPER })).toBeNull();
    // Certificato per l'INPS: aprirlo non è una consegna; la consegna la segna chi dà il foglio.
    const inps = screen.getByRole('link', { name: /Certificato per l’INPS \(PDF\)/ });
    expect(inps.getAttribute('href')).toBe('/api/certificati/c1/copia');
    const attestato = screen.getByRole('link', {
      name: /Attestato per il datore di lavoro \(PDF\)/,
    });
    expect(attestato.getAttribute('href')).toBe('/api/certificati/c1/attestato');
    inps.addEventListener('click', (e) => e.preventDefault());
    await userEvent.click(inps);
    const delivery = within(await screen.findByRole('group', { name: 'Consegna su carta' }));
    expect(delivery.getByText(/il certificato per l’INPS, l’hai firmato e timbrato/)).toBeTruthy();
    await userEvent.click(delivery.getByRole('button', { name: 'Consegnato su carta' }));
    await screen.findByText('Consegna del certificato su carta registrata.');
    expect(posts).toEqual([
      { path: '/api/certificati/c1/consegna-carta', body: { documento: 'copia' } },
    ]);
  });
});
