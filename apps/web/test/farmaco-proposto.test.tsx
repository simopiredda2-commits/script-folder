import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';

/**
 * Il farmaco scritto senza codice AIC (D379, punto 6; D387): nella scheda della terapia la proposta
 * dalla lista dell'AIFA e i farmaci vicini; il medico conferma, la segreteria non vede il riquadro.
 * Farmaci e codici inventati.
 */

const THERAPY = {
  id: 't1',
  drugName: 'PROVAFARM*28 cpr 5 mg',
  drugAic: null,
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

const drug = (aic: string, pack: string) => ({
  aic,
  name: 'PROVAFARM',
  pack,
  activeIngredient: 'PROVAFARMINA',
  atc: 'X09AA01',
  drugClass: 'A',
  price: null,
  aifaNote: null,
  dpc: false,
  planRequired: null,
  holder: null,
  adminState: 'Autorizzata',
});

function stub(role: string) {
  let confirmed = false;
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.split('?')[0]!;
      calls.push(
        `${init?.method ?? 'GET'} ${path}${typeof init?.body === 'string' ? ` ${init.body}` : ''}`,
      );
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
        body = {
          terapie: [
            confirmed
              ? {
                  ...THERAPY,
                  drugAic: '090100018',
                  drugName: 'PROVAFARM 5 MG COMPRESSE- 28 COMPRESSE',
                }
              : THERAPY,
          ],
        };
      else if (path === '/api/pazienti/p1/terapie/t1/proposte-farmaco')
        body = {
          scritto: THERAPY.drugName,
          proposta: drug('090100018', '5 MG COMPRESSE- 28 COMPRESSE'),
          altre: [drug('090100020', '10 MG COMPRESSE- 28 COMPRESSE')],
        };
      else if (path === '/api/pazienti/p1/terapie/t1/conferma-farmaco') {
        confirmed = true;
        body = { id: 't1', drugAic: '090100018' };
      } else if (path === '/api/oggi')
        body = { data: '2026-11-20', appuntamenti: [], code: { daFirmare: 0 } };
      else if (path === '/api/pazienti/p1/allegati-voce')
        body = { allegati: [], puoAllegare: true, puoAprire: true };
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
  return calls;
}

describe('scheda della terapia: farmaco da confermare (D387)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.history.pushState({}, '', '/');
  });

  it('il medico vede la proposta e i vicini, e conferma con un clic', async () => {
    const calls = stub('owner_doctor');
    window.history.pushState({}, '', '/pazienti/p1/terapie/t1');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Farmaco da confermare' })).toBeTruthy();
    const confirm = await screen.findByRole('button', { name: 'Conferma questo farmaco' });
    expect(screen.getByText(/^Proposta, con il nome e tutti i numeri/).textContent).toBe(
      'Proposta, con il nome e tutti i numeri della confezione scritta: PROVAFARM 5 MG COMPRESSE- 28 COMPRESSE · AIC 090100018 · principio attivo PROVAFARMINA · classe A',
    );
    expect(
      screen.getByRole('button', {
        name: 'Conferma PROVAFARM 10 MG COMPRESSE- 28 COMPRESSE, AIC 090100020',
      }),
    ).toBeTruthy();
    confirm.click();
    expect(
      await screen.findByText(
        'Farmaco confermato dalla lista dell’AIFA: PROVAFARM 5 MG COMPRESSE- 28 COMPRESSE (AIC 090100018). Il nome scritto prima resta nello storico delle modifiche.',
      ),
    ).toBeTruthy();
    expect(calls).toContain(
      'POST /api/pazienti/p1/terapie/t1/conferma-farmaco {"aic":"090100018"}',
    );
    // Con il codice AIC il riquadro sparisce.
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Farmaco da confermare' })).toBeNull(),
    );
  });

  it('la segreteria non vede il riquadro e non chiede le proposte', async () => {
    const calls = stub('secretary');
    window.history.pushState({}, '', '/pazienti/p1/terapie/t1');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Come va in ricetta' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Farmaco da confermare' })).toBeNull();
    expect(calls.some((c) => c.includes('proposte-farmaco'))).toBe(false);
  });
});
