import {
  ADVANCE_DIRECTIVE_ACT_LABELS,
  ADVANCE_DIRECTIVE_ACTS,
  ADVANCE_DIRECTIVE_FORM_LABELS,
  ADVANCE_DIRECTIVE_FORMS,
  INFORMED_CONSENT_MODE_LABELS,
  INFORMED_CONSENT_MODES,
  INFORMED_CONSENT_OUTCOME_LABELS,
  INFORMED_CONSENT_OUTCOMES,
} from '@mmg/domain/clinical';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PatientFacts } from '../src/components/PatientFacts';
import type { Catalog, Entry } from '../src/lib/clinical';
import { date, studioToday } from '../src/lib/format';
import { OpenRecordsProvider } from '../src/lib/openRecords';
import { SessionProvider } from '../src/lib/session';
import { ClinicalEntriesPage, EntryItem } from '../src/pages/ClinicalEntriesPage';
import type { Patient, Summary } from '../src/pages/RecordPage';

/**
 * DAT con il fiduciario, chi assiste e chi è incaricato, consenso informato (D421): i moduli, i
 * documenti sulla voce e la fascia della cartella. Servizio finto, pazienti e persone inventati.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

const named = <K extends string>(keys: readonly K[], labels: Record<K, string>) =>
  keys.map((k) => ({ chiave: k, nome: labels[k] }));

const CATALOG: Catalog = {
  tipi: [
    { chiave: 'dat', nome: 'Disposizioni anticipate di trattamento (DAT)' },
    { chiave: 'consenso_informato', nome: 'Consenso informato' },
  ],
  contatti: [],
  sezioniAnamnesi: [],
  parametri: [],
  fattori: [],
  consensi: [],
  statiProblema: [],
  categorieProblema: [],
  organiMancanti: [],
  nature: [],
  agenti: [],
  criticita: [],
  allergeni: [],
  parenti: [],
  capacitaMotorie: [],
  vieSomministrazione: [],
  limiti: { doseVaccino: 9, risultatiReferto: 50 },
  tipiIncontro: [],
  statiAtto: [{ chiave: 'conclusa', nome: 'Conclusa' }],
  statiProcedura: [],
  attivitaPiano: [],
  scelteDonazione: [],
  conteggiGravidanze: [],
  icd10imDal: '2099-01-01',
  programmiScreening: [],
  esitiScreening: [],
  assicurati: [],
  settoriLavoro: [],
  gruppiSanguigni: [],
  fattoriRh: [],
  attiDat: named(ADVANCE_DIRECTIVE_ACTS, ADVANCE_DIRECTIVE_ACT_LABELS),
  formeDat: named(ADVANCE_DIRECTIVE_FORMS, ADVANCE_DIRECTIVE_FORM_LABELS),
  esitiConsenso: named(INFORMED_CONSENT_OUTCOMES, INFORMED_CONSENT_OUTCOME_LABELS),
  modiConsenso: named(INFORMED_CONSENT_MODES, INFORMED_CONSENT_MODE_LABELS),
  fontiInr: [],
  unitaDoseTao: [],
};

const PATIENT: Patient = {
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
  rappresentanti: [
    {
      id: 'r1',
      etichetta: 'Anna Fida (figlia)',
      ruoloNome: 'Familiare o persona di riferimento',
      nome: 'Anna',
      cognome: 'Fida',
      telefono: '000 0000102',
      email: null,
      perche:
        'Incaricato dal paziente di ricevere le informazioni e di esprimere il consenso in sua vece (L. 219/2017, art. 1, c. 3)',
    },
  ],
};

const PROCEDURE: Entry = {
  id: 'v-proc',
  tipo: 'procedura',
  data: '2026-11-30',
  autore: 'Medico inventato',
  note: null,
  riservata: false,
  oscurata: false,
  promemoria: null,
  stato: 'attiva',
  annullataIl: null,
  motivoAnnullamento: null,
  dettaglio: { descrizione: 'Colonscopia', stato: 'conclusa' },
};

const me = {
  id: 'u1',
  nome: 'Medico inventato',
  ruoli: [{ codice: 'owner_doctor', nome: 'Medico titolare' }],
  postazione: 'Studio',
};

/** Il servizio finto della pagina delle voci: le chiamate restano nell'elenco. */
function service(patient: Patient = PATIENT) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? (JSON.parse(init.body as string) as unknown) : null;
      calls.push({ method, path: url, body });
      const ok = (b: unknown, status = 200) =>
        Promise.resolve(new Response(JSON.stringify(b), { status }));
      if (method === 'POST') return ok({ id: 'v-nuova' }, 201);
      if (url === '/api/io') return ok(me);
      if (url === '/api/pazienti/p1') return ok({ paziente: patient, riepilogo: null });
      if (url === '/api/voci-cliniche/catalogo') return ok(CATALOG);
      if (url === '/api/pazienti/p1/voci?tipo=procedura&annullate=no')
        return ok({ voci: [PROCEDURE], puoScrivere: true });
      if (url.startsWith('/api/pazienti/p1/voci?')) return ok({ voci: [], puoScrivere: true });
      return ok({ errore: 'Non trovato' }, 404);
    }),
  );
  return calls;
}

function page(tipo: string) {
  render(
    <SessionProvider>
      <OpenRecordsProvider>
        <MemoryRouter initialEntries={[`/pazienti/p1/voci?tipo=${tipo}`]}>
          <Routes>
            <Route path="/pazienti/:id/voci" element={<ClinicalEntriesPage />} />
          </Routes>
        </MemoryRouter>
      </OpenRecordsProvider>
    </SessionProvider>,
  );
}

const base64 = (s: string) => btoa(s);

describe('DAT e consenso informato nelle voci cliniche (D421)', () => {
  it('le DAT: atto, forma, fiduciario e copia; con la revoca niente fiduciario', async () => {
    const calls = service();
    page('dat');
    const user = userEvent.setup();
    await screen.findByRole('heading', {
      name: /Disposizioni anticipate di trattamento \(DAT\): nuova voce/,
    });
    expect(screen.getByLabelText('Data delle DAT o della revoca')).toBeTruthy();
    // La revoca verbale si sceglie solo per revocare (art. 4, c. 6), e allora niente fiduciario.
    await user.click(screen.getByLabelText('Revocate'));
    expect(
      within(screen.getByLabelText('Forma')).getByRole('option', { name: /Revoca verbale/ }),
    ).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Fiduciario (facoltativo)' })).toBeNull();
    await user.selectOptions(screen.getByLabelText('Forma'), 'revoca_verbale');
    await user.click(screen.getByLabelText('Espresse, rinnovate o modificate'));
    const form = screen.getByLabelText<HTMLSelectElement>('Forma');
    expect(form.value).toBe('');
    expect(within(form).queryByRole('option', { name: /Revoca verbale/ })).toBeNull();
    await user.selectOptions(form, 'atto_pubblico');
    await user.type(screen.getByLabelText('Dove si trovano'), 'Dal notaio');
    const fiduciary = screen.getByRole('group', { name: 'Fiduciario (facoltativo)' });
    await user.type(within(fiduciary).getByLabelText('Cognome'), 'Fida');
    await user.type(within(fiduciary).getByLabelText('Nome'), 'Anna');
    await user.type(within(fiduciary).getByLabelText('Telefono'), '000 0000102');
    await user.click(within(fiduciary).getByLabelText('Il fiduciario ha accettato la nomina'));
    await user.upload(
      screen.getByLabelText('Copia delle DAT (facoltativa)'),
      new File(['%PDF-1.4 prova'], 'dat.pdf', { type: 'application/pdf' }),
    );
    await user.click(screen.getByRole('button', { name: 'Registra' }));
    await screen.findByText('Voce registrata.');
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.path).toBe('/api/pazienti/p1/voci');
    expect(post.body).toEqual({
      tipo: 'dat',
      data: studioToday(),
      atto: 'espresse',
      forma: 'atto_pubblico',
      reperibili: 'Dal notaio',
      fiduciarioCognome: 'Fida',
      fiduciarioNome: 'Anna',
      fiduciarioTelefono: '000 0000102',
      fiduciarioAccetta: true,
      copia: { nome: 'dat.pdf', tipo: 'application/pdf', contenuto: base64('%PDF-1.4 prova') },
    });
  });

  it('per un paziente minorenne il modulo delle DAT non si apre (D423)', async () => {
    const year = Number(studioToday().slice(0, 4));
    const calls = service({ ...PATIENT, birthDate: `${year - 10}-06-15`, rappresentanti: [] });
    page('dat');
    await screen.findByText(
      'Le DAT le esprime la persona maggiorenne (legge 219/2017, art. 4, comma 1): il paziente è minorenne, e le DAT non si registrano.',
    );
    expect(
      screen.getByRole('heading', {
        name: /Disposizioni anticipate di trattamento \(DAT\): nuova voce/,
      }),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Data delle DAT o della revoca')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Registra' })).toBeNull();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('il consenso: esito, modo, chi lo esprime fra i rappresentanti, procedura e documento', async () => {
    const calls = service();
    page('consenso_informato');
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: /Consenso informato: nuova voce/ });
    expect(screen.getByLabelText('Data del consenso')).toBeTruthy();
    await user.type(
      screen.getByLabelText('Accertamento o trattamento'),
      'Colonscopia con sedazione',
    );
    await user.click(screen.getByLabelText('Accettato'));
    await user.selectOptions(screen.getByLabelText('Come è documentato'), 'scritto');
    // «Espresso da»: chi rappresenta il paziente oggi, anche l'incaricato (art. 1, c. 3).
    const who = screen.getByRole('group', { name: 'Espresso da chi rappresenta il paziente' });
    await user.click(within(who).getByRole('button', { name: 'Anna Fida (figlia)' }));
    expect(screen.getByLabelText<HTMLInputElement>('Espresso da (vuoto: dal paziente)').value).toBe(
      'Anna Fida (figlia)',
    );
    await user.click(screen.getByLabelText(/Il paziente ha rinunciato a ricevere le informazioni/));
    await user.selectOptions(
      await screen.findByLabelText('Intervento o procedura della cartella'),
      'v-proc',
    );
    await user.upload(
      screen.getByLabelText('Consenso firmato (facoltativo)'),
      new File(['png di prova'], 'consenso.png', { type: 'image/png' }),
    );
    await user.click(screen.getByRole('button', { name: 'Registra' }));
    await screen.findByText('Voce registrata.');
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
      tipo: 'consenso_informato',
      data: studioToday(),
      trattamento: 'Colonscopia con sedazione',
      esito: 'accettato',
      modo: 'scritto',
      espressoDa: 'Anna Fida (figlia)',
      rinunciaInformazioni: true,
      procedura: 'v-proc',
      documento: { nome: 'consenso.png', tipo: 'image/png', contenuto: base64('png di prova') },
    });
  });

  it('i documenti della voce: si aprono, se ne aggiungono, si tolgono con il motivo', async () => {
    const calls: { method: string; path: string; body: unknown }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({
          method: init?.method ?? 'GET',
          path: url,
          body: init?.body ? (JSON.parse(init.body as string) as unknown) : null,
        });
        return Promise.resolve(new Response(JSON.stringify({ id: 'a3' }), { status: 201 }));
      }),
    );
    const onChanged = vi.fn();
    const entry: Entry = {
      ...PROCEDURE,
      id: 'v-cons',
      tipo: 'consenso_informato',
      data: '2026-12-01',
      dettaglio: {
        trattamento: 'Colonscopia con sedazione',
        esito: 'accettato',
        modo: 'scritto',
        espressoDa: null,
        rinunciaInformazioni: false,
        procedura: 'v-proc',
        documenti: [
          { id: 'a1', nome: 'consenso.pdf', tipo: 'application/pdf' },
          { id: 'a2', nome: 'pagina due.png', tipo: 'image/png' },
        ],
      } as unknown as Entry['dettaglio'],
    };
    render(
      <MemoryRouter>
        <ul>
          <EntryItem
            entry={entry}
            patientId="p1"
            catalog={CATALOG}
            procedures={[PROCEDURE]}
            canWrite
            onChanged={onChanged}
          />
        </ul>
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    expect(screen.getByText(/Accettato: Colonscopia con sedazione · per iscritto/)).toBeTruthy();
    expect(screen.getByText(`Per: ${date('2026-11-30')}, Colonscopia · Conclusa`)).toBeTruthy();
    expect(screen.getByRole('link', { name: /consenso\.pdf/ }).getAttribute('href')).toBe(
      '/api/pazienti/p1/allegati/a1',
    );
    await user.click(screen.getByRole('button', { name: /Aggiungi un documento/ }));
    // Senza file non si allega niente.
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Allega' }).disabled).toBe(true);
    await user.upload(
      screen.getByLabelText('Documento da allegare (PDF, JPEG o PNG)'),
      new File(['%PDF-1.4 tre'], 'pagina tre.pdf', { type: 'application/pdf' }),
    );
    await user.click(screen.getByRole('button', { name: 'Allega' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(calls[0]).toEqual({
      method: 'POST',
      path: '/api/pazienti/p1/voci/v-cons/documenti',
      body: {
        file: {
          nome: 'pagina tre.pdf',
          tipo: 'application/pdf',
          contenuto: base64('%PDF-1.4 tre'),
        },
      },
    });
    await user.click(screen.getByRole('button', { name: /Togli un documento/ }));
    const remove = screen.getByRole('button', { name: 'Togli i documenti scelti' });
    // Con due documenti nessuno è scelto per difetto.
    expect((remove as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByLabelText('consenso.pdf'));
    await user.type(screen.getByLabelText('Motivo'), 'Documento di un altro trattamento');
    await user.click(remove);
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
    expect(calls[1]).toEqual({
      method: 'POST',
      path: '/api/pazienti/p1/voci/v-cons/documenti/togli',
      body: { allegati: ['a1'], motivo: 'Documento di un altro trattamento' },
    });
  });
});

describe('La fascia della cartella con le DAT e chi assiste (D421)', () => {
  const summary: Summary = {
    allergie: [],
    problemiAttivi: [],
    pianiTerapeutici: [],
    esenzioni: [],
    parametri: [],
    dat: {
      data: '2026-10-01',
      atto: 'espresse',
      reperibili: 'Dal notaio',
      fiduciarioCognome: 'Fida',
      fiduciarioNome: 'Anna',
      fiduciarioTelefono: '000 0000102',
    },
  };
  const patient: Patient = {
    ...PATIENT,
    assistenti: [
      { id: 'r1', etichetta: 'Anna Fida (figlia)', telefono: '000 0000102' },
      { id: 'r2', etichetta: 'Carla Cura (badante)', telefono: '000 0000103' },
    ],
  };

  it('le DAT con il fiduciario e il telefono; chi assiste in una pillola sua o con il rappresentante', () => {
    render(
      <MemoryRouter>
        <PatientFacts patient={patient} summary={summary} />
      </MemoryRouter>,
    );
    const facts = screen.getByRole('list', { name: 'In evidenza' });
    const items = within(facts).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([
      `DAT del ${date('2026-10-01')} · fiduciario Anna Fida · 000 0000102`,
      'Rappresentante: Anna Fida (figlia), assiste il paziente · 000 0000102',
      'Assiste il paziente: Carla Cura (badante) · 000 0000103',
    ]);
    expect(items[0]!.getAttribute('title')).toBe('Si trovano: Dal notaio');
    expect(within(items[0]!).getByRole('link').getAttribute('href')).toBe(
      '/pazienti/p1/voci?tipo=dat',
    );
  });

  it('le DAT revocate, senza fiduciario; chi assiste anche senza il riepilogo clinico', () => {
    const { unmount } = render(
      <MemoryRouter>
        <PatientFacts
          patient={{ ...patient, rappresentanti: [], assistenti: [] }}
          summary={{ ...summary, dat: { ...summary.dat!, atto: 'revocate' } }}
        />
      </MemoryRouter>,
    );
    expect(
      within(screen.getByRole('list', { name: 'In evidenza' })).getByRole('listitem').textContent,
    ).toBe(`DAT revocate il ${date('2026-10-01')}`);
    unmount();
    render(
      <MemoryRouter>
        <PatientFacts patient={{ ...patient, rappresentanti: [] }} summary={null} />
      </MemoryRouter>,
    );
    expect(
      within(screen.getByRole('list', { name: 'In evidenza' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'Assiste il paziente: Anna Fida (figlia) · 000 0000102',
      'Assiste il paziente: Carla Cura (badante) · 000 0000103',
    ]);
  });
});
