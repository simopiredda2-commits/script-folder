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

type Column = Sheet['campi'][number];
const column = (id: string, titolo: string, over: Partial<Column> = {}): Column => ({
  id,
  tipo: 'esame',
  titolo,
  colonna: titolo,
  nota: null,
  sezione: 'esami',
  facoltativo: false,
  aMano: false,
  formato: null,
  lunghezza: null,
  scelte: null,
  conData: false,
  unitaPortale: null,
  ...over,
});
const manual = (id: string, titolo: string, over: Partial<Column> = {}) =>
  column(id, titolo, { tipo: 'a_mano', aMano: true, formato: 'testo', lunghezza: 80, ...over });
const empty = { valore: null, unita: null, data: null };

const SHEET = (puoInviare: boolean): Sheet => ({
  area: 'gestione-integrata-diabete',
  titolo: 'Scheda dei pazienti in gestione integrata (allegato A1)',
  fonte: 'Fonte inventata',
  nota: null,
  catalogo: '2026-12-08.2',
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
    { ...manual('distretto', 'Distretto', { sezione: null }), valore: 'Distretto inventato' },
    {
      ...manual('gruppo', 'Équipe territoriale o AFT', { sezione: null }),
      valore: 'AFT inventata',
    },
    {
      ...column('medico', 'Medico', { sezione: null, tipo: 'medico' }),
      valore: 'Dott.ssa Titolare Inventata',
    },
  ],
  campi: [
    manual('cad', 'CAD di riferimento', { sezione: 'paziente' }),
    manual('consenso_informato', 'Consenso informato', {
      sezione: 'paziente',
      formato: 'si_no',
      lunghezza: null,
      facoltativo: true,
    }),
    column('hba1c', 'Emoglobina glicata', { unitaPortale: ['mmol/mol', '%'] }),
    manual('esame_urine', 'Esame delle urine', {
      formato: 'scelta',
      lunghezza: null,
      scelte: ['NORMALE', 'PATOLOGICO'],
      conData: true,
      facoltativo: true,
    }),
    column('albuminuria', 'Albuminuria', { unitaPortale: ['mg/dl'] }),
    column('uricemia', 'Uricemia', { unitaPortale: ['mg/dl'], facoltativo: true }),
  ],
  pazienti: [
    {
      paziente: 'p1',
      cognome: 'Rota',
      nome: 'Lina',
      codiceFiscale: 'RTOLNI50A41X000A',
      nascita: '1950-01-01',
      valori: {
        cad: empty,
        consenso_informato: empty,
        hba1c: { valore: '7,2', unita: '%', data: '2026-10-01' },
        esame_urine: empty,
        albuminuria: { valore: '15', unita: 'mg/g', data: '2026-10-01' },
        uricemia: empty,
      },
      mancanti: ['cad'],
      segnalazioni: [{ campo: 'albuminuria', testo: 'in mg/g: il portale vuole mg/dl' }],
      inviato: null,
    },
    {
      paziente: 'p2',
      cognome: 'Neri',
      nome: 'Aldo',
      codiceFiscale: 'NRELDA60A01X000B',
      nascita: '1960-01-01',
      valori: {
        cad: { valore: 'CAD inventato', unita: null, data: null },
        consenso_informato: { valore: 'Sì', unita: null, data: null },
        hba1c: empty,
        esame_urine: empty,
        albuminuria: empty,
        uricemia: empty,
      },
      mancanti: ['hba1c', 'albuminuria'],
      segnalazioni: [],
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
 * La scheda della gestione integrata del diabete nell'interfaccia (D410, D416): per paziente quello
 * che manca e i valori da guardare, con il simbolo e la parola; la scheda del paziente in due parti,
 * con il valore, l'unità, il giorno e le unità del portale; i campi a mano secondo la forma, che si
 * salvano; la scelta dei pazienti e l'invio con la conferma, anche dei valori da guardare; la
 * segreteria prepara e non manda.
 */
describe('scheda della gestione integrata (D410, D416)', () => {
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
    expect(rota.textContent).toMatch(/manca CAD di riferimento/);
    expect(rota.textContent).toMatch(/1 valore/);
    const neri = within(table).getByRole('row', { name: /Neri Aldo/ }).textContent;
    // Mancano solo i campi che l'atto chiede: l'uricemia è facoltativa.
    expect(neri).toMatch(/manca Emoglobina glicata, Albuminuria/);
    expect(neri).toMatch(/Nessuno/);
    expect(screen.getByText(/Si manda entro il 31\/07\/2027/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Distretto'), { target: { value: 'Distretto nuovo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Scegli i non inviati (1)' }));
    expect(screen.getByLabelText<HTMLInputElement>('Scegli Rota Lina').checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Scegli Neri Aldo').checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Manda la scheda' }));
    expect(
      screen.getByRole('group', { name: 'Conferma dell’invio della scheda' }).textContent,
    ).toMatch(/Per 1 paziente ci sono valori da guardare: partono come sono\./);
    fireEvent.click(await screen.findByRole('button', { name: 'Sì, manda' }));
    expect(
      await screen.findByText(/Scheda inviata: 1 paziente, protocollo SIM-GI-2027-0002/),
    ).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      periodo: 'corrente',
      pazienti: ['p1'],
      // Anche quello che non si è toccato parte, com'era nella scheda.
      testata: { distretto: 'Distretto nuovo', gruppo: 'AFT inventata' },
      // Il medico ha visto i valori da guardare di Rota Lina e manda lo stesso.
      confermaControlli: true,
    });
    // La scheda si ricarica dopo l'invio: quello scritto nella testata resta.
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'GET' && c.path === PATH)).toHaveLength(2),
    );
    expect(screen.getByLabelText<HTMLInputElement>('Distretto').value).toBe('Distretto nuovo');
  });

  it('la segreteria apre la scheda del paziente, compila i campi a mano e non manda', async () => {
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
    expect(screen.queryByLabelText('CAD di riferimento di Rota Lina')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Apri la scheda di Rota Lina' }));
    const title = await screen.findByRole('heading', { name: 'Scheda di Rota Lina' });
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(
      screen
        .getByRole('button', { name: 'Chiudi la scheda di Rota Lina' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    // Due parti, come nel portale: i dati del paziente e gli esami.
    const exams = screen.getByRole('table', { name: 'Esami' });
    const albuminuria = within(exams).getByRole('row', { name: /Albuminuria/ }).textContent;
    expect(albuminuria).toMatch(/Portale: mg\/dl/);
    expect(albuminuria).toMatch(/15 mg\/g/);
    expect(albuminuria).toMatch(/01\/10\/2026/);
    expect(albuminuria).toMatch(/Da guardare: in mg\/g: il portale vuole mg\/dl/);
    expect(within(exams).getByRole('row', { name: /Emoglobina glicata/ }).textContent).toMatch(
      /Portale: mmol\/mol o %/,
    );
    // Facoltativa e vuota: non manca.
    expect(within(exams).getByRole('row', { name: /Uricemia/ }).textContent).not.toMatch(/manca/);
    const puts = () => calls.filter((c) => c.method === 'PUT').map((c) => c.body);
    const cad = screen.getByLabelText('CAD di riferimento di Rota Lina');
    fireEvent.change(cad, { target: { value: 'CAD di prova' } });
    fireEvent.blur(cad);
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')).toMatchObject({
        path: `${PATH}/pazienti/p1`,
        body: { campo: 'cad', valore: 'CAD di prova' },
      }),
    );
    // «Sì» o «No» e le scelte si salvano subito; il giorno dell'esame uscendo dal campo.
    fireEvent.change(screen.getByLabelText('Consenso informato di Rota Lina'), {
      target: { value: 'Sì' },
    });
    fireEvent.change(screen.getByLabelText('Esame delle urine di Rota Lina'), {
      target: { value: 'PATOLOGICO' },
    });
    const day = screen.getByLabelText('Giorno di Esame delle urine di Rota Lina');
    fireEvent.change(day, { target: { value: '2026-10-15' } });
    fireEvent.blur(day);
    await waitFor(() =>
      expect(puts()).toEqual([
        { campo: 'cad', valore: 'CAD di prova' },
        { campo: 'consenso_informato', valore: 'Sì' },
        { campo: 'esame_urine', valore: 'PATOLOGICO', data: null },
        { campo: 'esame_urine', valore: 'PATOLOGICO', data: '2026-10-15' },
      ]),
    );
  });
});
