import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import type { Sheet } from '../src/pages/IntegratedCareSheetPage';

type Handler = (method: string, body: unknown, search: string) => { status: number; body: unknown };

/** Servizio simulato: per ogni indirizzo una risposta; le chiamate restano per i controlli. */
function stubFetch(routes: Record<string, Handler>) {
  const calls: { method: string; path: string; search: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const [path = '', search = ''] = url.split('?');
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
      calls.push({ method, path, search, body });
      const handler = routes[path];
      const r = handler
        ? handler(method, body, search)
        : { status: 404, body: { errore: 'Non trovato' } };
      return Promise.resolve(
        new Response(JSON.stringify(r.body), {
          status: r.status,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }),
  );
  return calls;
}

const ok = (body: unknown) => () => ({ status: 200, body });

const me = (role: 'owner_doctor' | 'secretary') => ({
  id: 'u1',
  nome: role === 'owner_doctor' ? 'Dott.ssa Titolare Inventata' : 'Segreteria Inventata',
  ruoli: [{ codice: role, nome: role }],
  postazione: 'Studio',
  archivio: role === 'owner_doctor' ? { id: 'a1', nome: 'Archivio di prova' } : null,
});

const column = (id: string, titolo: string, aMano = false) => ({
  id,
  tipo: aMano ? 'a_mano' : 'esame',
  titolo,
  colonna: titolo,
  nota: null,
  aMano,
  lunghezza: aMano ? 80 : null,
});

const SHEET = (puoInviare: boolean): Sheet => ({
  area: 'gestione-integrata-diabete',
  titolo: 'Scheda dei pazienti in gestione integrata (allegato A1)',
  fonte: 'Fonte inventata',
  nota: null,
  catalogo: '2026-12-08.1',
  periodo: {
    dal: '2026-08-01',
    al: '2027-07-31',
    testo: '1/8/2026 – 31/7/2027',
    gruppo: 'AFT',
    quale: 'corrente',
  },
  entroIl: '2027-07-31',
  al: '2026-12-05',
  testata: [
    { ...column('distretto', 'Distretto', true), valore: 'Distretto inventato' },
    { ...column('gruppo', 'Équipe territoriale o AFT', true), valore: 'AFT inventata' },
    { ...column('medico', 'Medico'), tipo: 'medico', valore: 'Dott.ssa Titolare Inventata' },
  ],
  campi: [column('hba1c', 'Emoglobina glicata'), column('cad', 'CAD di riferimento', true)],
  pazienti: [
    {
      paziente: 'p1',
      cognome: 'Rota',
      nome: 'Lina',
      codiceFiscale: 'RTOLNI50A41X000A',
      nascita: '1950-01-01',
      valori: {
        hba1c: { valore: '7,2', unita: '%', data: '2026-10-01' },
        cad: { valore: null, unita: null, data: null },
      },
      mancanti: ['cad'],
      inviato: null,
    },
    {
      paziente: 'p2',
      cognome: 'Neri',
      nome: 'Aldo',
      codiceFiscale: 'NRELDA60A01X000B',
      nascita: '1960-01-01',
      valori: {
        hba1c: { valore: null, unita: null, data: null },
        cad: { valore: 'CAD inventato', unita: null, data: null },
      },
      mancanti: ['hba1c'],
      inviato: { il: '2026-12-01T10:00:00Z', protocollo: 'SIM-GI-2027-0001' },
    },
  ],
  invii: [],
  soloNonRiservate: !puoInviare,
  puoInviare,
  invio: {
    portale: 'Portale inventato (simulato)',
    ambiente: 'simulator',
    attivo: true,
    credenziali: 'progetto-diabete',
  },
});

const PATH = '/api/archivi/a1/governo-clinico/schede/gestione-integrata-diabete';

/**
 * La scheda della gestione integrata del diabete nell'interfaccia (D410): il valore con l'unità e
 * il giorno, quello che manca con il simbolo e la parola, il campo a mano che si salva, la scelta
 * dei pazienti e l'invio con la conferma; la segreteria prepara e non manda.
 */
describe('scheda della gestione integrata (D410)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.history.pushState({}, '', '/');
    window.sessionStorage.clear();
  });

  it('il medico sceglie i non inviati e manda la scheda con la testata, dopo la conferma', async () => {
    const calls = stubFetch({
      '/api/io': ok(me('owner_doctor')),
      '/api/oggi': ok({ data: '2026-12-05', appuntamenti: [], code: { daFirmare: 0 } }),
      '/api/governo-clinico/archivi': ok({ archivi: [{ id: 'a1', nome: 'Archivio di prova' }] }),
      [PATH]: ok(SHEET(true)),
      [`${PATH}/invii`]: ok({
        id: 's1',
        esito: 'accepted',
        protocollo: 'SIM-GI-2027-0002',
        messaggio: null,
        pazienti: 1,
      }),
    });
    window.history.pushState({}, '', '/archivio/governo-clinico/scheda/gestione-integrata-diabete');
    render(<App />);
    const table = await screen.findByRole('table');
    const rota = within(table).getByRole('row', { name: /Rota Lina/ });
    expect(rota.textContent).toMatch(/7,2 %/);
    expect(within(table).getByRole('row', { name: /Neri Aldo/ }).textContent).toMatch(/manca/);
    expect(screen.getByText(/Si manda entro il 31\/07\/2027/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Distretto'), { target: { value: 'Distretto nuovo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Scegli i non inviati (1)' }));
    expect(screen.getByLabelText<HTMLInputElement>('Scegli Rota Lina').checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Scegli Neri Aldo').checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Manda la scheda' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sì, manda' }));
    expect(
      await screen.findByText(/Scheda inviata: 1 paziente, protocollo SIM-GI-2027-0002/),
    ).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      periodo: 'corrente',
      pazienti: ['p1'],
      // Anche quello che non si è toccato parte, com'era nella scheda.
      testata: { distretto: 'Distretto nuovo', gruppo: 'AFT inventata' },
    });
    // La scheda si ricarica dopo l'invio: quello scritto nella testata resta.
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'GET' && c.path === PATH)).toHaveLength(2),
    );
    expect(screen.getByLabelText<HTMLInputElement>('Distretto').value).toBe('Distretto nuovo');
  });

  it('la segreteria compila il campo a mano e non manda; le voci riservate restano fuori', async () => {
    const calls = stubFetch({
      '/api/io': ok(me('secretary')),
      '/api/oggi': ok({ data: '2026-12-05', appuntamenti: [], code: { daFirmare: 0 } }),
      '/api/governo-clinico/archivi': ok({ archivi: [{ id: 'a1', nome: 'Archivio di prova' }] }),
      [PATH]: ok(SHEET(false)),
      [`${PATH}/pazienti/p1`]: ok({ ok: true }),
    });
    window.history.pushState({}, '', '/archivio/governo-clinico/scheda/gestione-integrata-diabete');
    render(<App />);
    await screen.findByRole('table');
    expect(screen.queryByLabelText('Scegli Rota Lina')).toBeNull();
    expect(screen.getByText('La scheda la manda il medico titolare dell’archivio.')).toBeTruthy();
    expect(screen.getByText(/Le voci riservate non si vedono/)).toBeTruthy();
    const cad = screen.getByLabelText('CAD di riferimento di Rota Lina');
    fireEvent.change(cad, { target: { value: 'CAD di prova' } });
    fireEvent.blur(cad);
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')).toMatchObject({
        path: `${PATH}/pazienti/p1`,
        body: { campo: 'cad', valore: 'CAD di prova' },
      }),
    );
  });
});
