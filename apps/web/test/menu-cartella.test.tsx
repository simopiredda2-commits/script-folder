import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { MODULE_PAGES } from '../src/lib/recordModules';

type Handler = () => { status: number; body: unknown };

/** Servizio simulato: per ogni indirizzo una risposta; gli altri rispondono 404. */
function stubFetch(routes: Record<string, Handler>) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const [path = ''] = url.split('?');
      calls.push(path);
      const handler = routes[path];
      const r = handler ? handler() : { status: 404, body: { errore: 'Non trovato' } };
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

type Role = 'owner_doctor' | 'secretary';

const me = (role: Role, schedaDiMorte: boolean) => ({
  id: 'u1',
  nome: role === 'owner_doctor' ? 'Dott.ssa Titolare Inventata' : 'Segreteria Inventata',
  ruoli: [{ codice: role, nome: role }],
  postazione: 'Studio',
  archivio: role === 'owner_doctor' ? { id: 'a1', nome: 'Archivio di prova' } : null,
  schedaDiMorte,
});

const PATIENT = {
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

/** Apre una pagina della cartella del paziente inventato, con il ruolo e l'impostazione dati. */
function open(path: string, role: Role, schedaDiMorte = false) {
  const calls = stubFetch({
    '/api/io': ok(me(role, schedaDiMorte)),
    '/api/pazienti/p1': ok(PATIENT),
    '/api/pazienti/p1/terapie': ok({ terapie: [] }),
    '/api/pazienti/p1/prestazioni-prescritte': ok({ prestazioni: [] }),
    '/api/pazienti/p1/cronologia': ok({ cronologia: [] }),
  });
  window.history.pushState({}, '', path);
  render(<App />);
  return calls;
}

const texts = (links: HTMLElement[]) => links.map((a) => a.textContent?.trim());

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

const MODULE_LABELS = [
  'Altri certificati',
  'Infortunio sul lavoro',
  'Malattia professionale',
  'Malattia infettiva',
  'Certificato introduttivo',
  'Certificato SS3',
  'Scheda di morte',
];

describe('menu della cartella con i titoli di gruppo (D434)', () => {
  it('per il medico: scorciatoie e riepilogo in testa, poi sei gruppi con il loro nome', async () => {
    open('/pazienti/p1', 'owner_doctor');
    const nav = await screen.findByRole('navigation', { name: 'Sezioni della cartella' });
    expect(texts(within(nav).getAllByRole('link')).slice(0, 4)).toEqual([
      'Nuova ricetta',
      'Visite ed esami da prescrivere',
      'Certificati',
      'Riepilogo',
    ]);
    const groups: Record<string, string[]> = {
      Clinica: ['Voci cliniche', 'Scale e punteggi'],
      'Misure ed esami': ['Parametri', 'Glicemie del paziente', 'Risultati degli esami'],
      Terapie: ['Piani terapeutici', 'Terapia anticoagulante (TAO)', 'Presidi'],
      Prestazioni: [
        'Visite ed esami prescritti',
        'Seguito delle prestazioni',
        'Prestazioni aggiuntive',
      ],
      Documenti: ['Certificati e moduli', 'Profilo sanitario sintetico', 'Fascicolo regionale'],
      Paziente: ['Dati amministrativi', 'Privacy', 'Registro degli accessi'],
    };
    for (const [title, labels] of Object.entries(groups)) {
      const list = within(nav).getByRole('list', { name: title });
      expect(texts(within(list).getAllByRole('link')), title).toEqual(labels);
    }
    // Le pagine dei moduli non hanno più una voce loro: si aprono da «Certificati e moduli».
    const all = texts(within(nav).getAllByRole('link'));
    expect(all).toHaveLength(4 + Object.values(groups).flat().length);
    for (const label of MODULE_LABELS) expect(all).not.toContain(label);
  });

  it('per la segreteria: niente voci con la diagnosi, e niente gruppi vuoti', async () => {
    open('/pazienti/p1', 'secretary');
    const nav = await screen.findByRole('navigation', { name: 'Sezioni della cartella' });
    expect(texts(within(nav).getAllByRole('link')).slice(0, 3)).toEqual([
      'Nuova ricetta',
      'Visite ed esami da prescrivere',
      'Riepilogo',
    ]);
    expect(
      texts(within(within(nav).getByRole('list', { name: 'Documenti' })).getAllByRole('link')),
    ).toEqual(['Certificati e moduli', 'Profilo sanitario sintetico']);
    expect(
      texts(within(within(nav).getByRole('list', { name: 'Paziente' })).getAllByRole('link')),
    ).toEqual(['Dati amministrativi', 'Privacy']);
  });

  it('la voce «Certificati e moduli» resta evidenziata nelle pagine dei moduli', async () => {
    // I certificati di malattia hanno la loro scorciatoia; gli altri sette moduli no.
    expect([...MODULE_PAGES].sort()).toEqual(
      [
        'certificati-modelli',
        'infortuni',
        'malattie-professionali',
        'malattie-infettive',
        'certificati-introduttivi',
        'certificati-ss3',
        'schede-morte',
      ].sort(),
    );
    for (const [path, current] of [
      ['certificati-e-moduli', 'Certificati e moduli'],
      ['infortuni', 'Certificati e moduli'],
      ['certificati', 'Certificati'],
    ] as const) {
      open(`/pazienti/p1/${path}`, 'owner_doctor', true);
      const nav = await screen.findByRole('navigation', { name: 'Sezioni della cartella' });
      const marked = nav.querySelectorAll('[aria-current="page"]');
      expect(texts([...marked] as HTMLElement[]), path).toEqual([current]);
      cleanup();
      vi.unstubAllGlobals();
    }
  });
});

describe('pagina «Certificati e moduli» (D434)', () => {
  const sections = async () => {
    await screen.findByRole('heading', { level: 1, name: 'Certificati e moduli' });
    const main = screen.getByRole('region', { name: 'Contenuto della cartella' });
    return within(main)
      .getAllByRole('heading', { level: 2 })
      .map((h) => ({
        title: h.textContent,
        links: texts(
          within(h.closest('section') as HTMLElement).getAllByRole('link') as HTMLElement[],
        ),
      }));
  };

  it('divisa per ente; senza la scheda di morte se lo studio non la compila', async () => {
    open('/pazienti/p1/certificati-e-moduli', 'owner_doctor');
    expect(await sections()).toEqual([
      {
        title: 'INPS',
        links: ['Certificato di malattia', 'Certificato introduttivo', 'Certificato SS3'],
      },
      { title: 'INAIL', links: ['Infortunio sul lavoro', 'Malattia professionale'] },
      { title: 'ASL', links: ['Malattia infettiva'] },
      { title: 'Modelli', links: ['Altri certificati'] },
    ]);
    expect(screen.queryByText(/scheda di morte/i)).toBeNull();
    // Ogni voce dice a che cosa serve, e porta alla sua pagina.
    const ss3 = screen.getByRole('link', {
      name: 'Certificato SS3',
      description: /invalidità o di inabilità previdenziale/,
    });
    expect(ss3.getAttribute('href')).toBe('/pazienti/p1/certificati-ss3');
  });

  it('con la scheda di morte attivata dallo studio, il comune', async () => {
    open('/pazienti/p1/certificati-e-moduli', 'owner_doctor', true);
    const shown = await sections();
    expect(shown.map((s) => s.title)).toEqual(['INPS', 'INAIL', 'ASL', 'Comune', 'Modelli']);
    expect(shown.find((s) => s.title === 'Comune')?.links).toEqual(['Scheda di morte']);
    expect(screen.getByRole('link', { name: 'Scheda di morte' }).getAttribute('href')).toBe(
      '/pazienti/p1/schede-morte',
    );
  });

  it('la scheda di morte, se lo studio non la compila, dice dove si accende e non legge le schede', async () => {
    const calls = open('/pazienti/p1/schede-morte', 'owner_doctor');
    await screen.findByText(
      /Lo studio non compila la scheda di morte: la accende l’amministratore/,
    );
    expect(calls).toContain('/api/pazienti/p1');
    expect(calls).not.toContain('/api/pazienti/p1/schede-morte');
  });

  it('la segreteria vede solo «Altri certificati», anche con la scheda di morte attivata', async () => {
    open('/pazienti/p1/certificati-e-moduli', 'secretary', true);
    expect(await sections()).toEqual([{ title: 'Modelli', links: ['Altri certificati'] }]);
    expect(screen.getByText(/contengono dati sanitari: li prepara il medico/)).toBeTruthy();
  });
});
