import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportPieces, sendPieces, type PiecesProgress } from '../src/pages/import/export-pieces';
import { FileStep } from '../src/pages/import/FileStep';
import { AttachmentsView } from '../src/pages/import/Results';
import type { Catalog } from '../src/pages/import/types';

/**
 * L'esportazione con i file degli allegati oltre il tetto di un file da importare (D394, punto 6;
 * D398): nel browser si tolgono i file dai dati, i dati vanno al servizio, i file degli allegati
 * dopo l'importazione, uno per volta. Esportazione inventata e piccola: il tetto della prova è
 * abbassato.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const exportDoc = () => ({
  formato: 'mmg-esportazione',
  versione: 3,
  tabelle: { patient: [{ id: 'p1', fiscal_code: 'RSSMRA80A01X000Y' }] },
  impronte: { patient: 'x' },
  allegati_con_i_file: true,
  allegati: [
    { id: 'a1', nome: 'Piano.pdf', contenuto_base64: btoa('%PDF-1.4 piano') },
    { id: 'a2', nome: 'Referto.pdf', contenuto_base64: btoa('%PDF-1.4 referto') },
  ],
  letture_referti: [{ id: 'r1', contenuto_base64: btoa('%PDF-1.4 lettura') }],
  documenti_profilo: [{ id: 'd1', contenuto_base64: btoa('%PDF-1.4 profilo') }],
});

const asFile = (text: string, name = 'esportazione-2026-12-07.json') =>
  new File([new TextEncoder().encode(text)], name, { type: 'application/json' });

describe('l’esportazione con i file separata nel browser (D398)', () => {
  it('i dati senza il contenuto dei file; i file degli allegati da parte', async () => {
    const pieces = await exportPieces(asFile(JSON.stringify(exportDoc())));
    expect([...pieces!.files.keys()]).toEqual(['a1', 'a2']);
    expect(atob(pieces!.files.get('a1')!)).toBe('%PDF-1.4 piano');
    const data = JSON.parse(await pieces!.data.text()) as ReturnType<typeof exportDoc>;
    expect(data.tabelle).toEqual(exportDoc().tabelle);
    expect(data.allegati.map((a) => [a.id, a.nome, a.contenuto_base64])).toEqual([
      ['a1', 'Piano.pdf', null],
      ['a2', 'Referto.pdf', null],
    ]);
    expect(data.letture_referti[0]!.contenuto_base64).toBeNull();
    expect(data.documenti_profilo[0]!.contenuto_base64).toBeNull();
  });

  it('un altro JSON resta com’è; un’esportazione tagliata non si legge', async () => {
    expect(await exportPieces(asFile('[{"a":1}]'))).toBeNull();
    expect(await exportPieces(asFile('{"formato":"altro"}'))).toBeNull();
    await expect(exportPieces(asFile('{"formato":"mmg-esportazione","tabelle":{'))).rejects.toThrow(
      /non si legge/,
    );
  });
});

describe('il passo del file con un’esportazione oltre il tetto (D398)', () => {
  const catalog = (dimensione: number): Catalog => ({
    destinazioni: [],
    formatiData: [],
    estrazioni: [],
    regolaNumeri: '',
    valoriSi: [],
    valoriNo: [],
    limiti: { dimensione, righe: 100_000, colonne: 200 },
  });

  function service() {
    const posts: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        const body = JSON.parse(init!.body as string) as Record<string, unknown>;
        posts.push(body);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 'i1',
              file: { nome: body.nome, dimensione: 10, impronta: 'x' },
              giaImportatoIl: null,
              formato: 'mmg-esportazione',
              codifica: 'utf-8',
              separatore: null,
              note: [],
              tabelle: [],
              mappaturaProposta: null,
            }),
            { status: 201 },
          ),
        );
      }),
    );
    return posts;
  }

  async function choose(dimensione: number, text: string) {
    const onUploaded = vi.fn();
    render(
      <MemoryRouter>
        <FileStep catalog={catalog(dimensione)} upload={null} onUploaded={onUploaded} />
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText('File da importare'), asFile(text));
    await user.click(screen.getByRole('button', { name: 'Carica e leggi il file' }));
    return onUploaded;
  }

  it('vanno i dati; i file restano per dopo l’importazione', async () => {
    const posts = service();
    const text = JSON.stringify(exportDoc());
    // Il file intero supera il tetto; i dati senza i file no.
    const onUploaded = await choose(text.length - 1, text);
    await vi.waitFor(() => expect(onUploaded).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
    expect(posts[0]!.nome).toBe('esportazione-2026-12-07.json');
    const sent = JSON.parse(atob(posts[0]!.contenuto as string)) as ReturnType<typeof exportDoc>;
    expect(sent.allegati.every((a) => a.contenuto_base64 === null)).toBe(true);
    const files = onUploaded.mock.calls[0]![1] as Map<string, string>;
    expect([...files.keys()]).toEqual(['a1', 'a2']);
  });

  it('un altro file oltre il tetto non parte; nemmeno i dati che da soli lo superano', async () => {
    const posts = service();
    await choose(5, '[{"a":1}]');
    expect(await screen.findByText(/Il file supera/)).toBeTruthy();
    cleanup();
    await choose(50, JSON.stringify(exportDoc()));
    expect(await screen.findByText(/Anche senza i file degli allegati/)).toBeTruthy();
    expect(posts).toHaveLength(0);
  });
});

describe('i file degli allegati dopo i dati, uno per volta (D398)', () => {
  function service(answers: Record<string, number>) {
    const calls: { allegato: string; contenuto: string }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        const body = JSON.parse(init!.body as string) as { allegato: string; contenuto: string };
        calls.push(body);
        const status = answers[body.allegato] ?? 200;
        return Promise.resolve(
          new Response(
            JSON.stringify(
              status === 200
                ? { allegato: body.allegato, restano: 0 }
                : { errore: `Il file «${body.allegato}» non entra.` },
            ),
            { status },
          ),
        );
      }),
    );
    return calls;
  }

  const list = [
    { allegato: 'a1', nome: 'Piano.pdf' },
    { allegato: 'a2', nome: 'Referto.pdf' },
    { allegato: 'a3', nome: 'Mancante.pdf' },
  ];
  const files = new Map([
    ['a1', 'QQ=='],
    ['a2', 'Qg=='],
  ]);

  it('un file che non entra non ferma gli altri; l’avanzamento si vede', async () => {
    const calls = service({ a2: 400 });
    const seen: PiecesProgress[] = [];
    const end = await sendPieces('b1', list, files, (p) => seen.push(p));
    expect(calls).toEqual([
      { allegato: 'a1', contenuto: 'QQ==' },
      { allegato: 'a2', contenuto: 'Qg==' },
    ]);
    expect(end).toMatchObject({ fatti: 1, totale: 3, inCorso: false });
    expect(end.errori).toEqual([
      { nome: 'Referto.pdf', errore: 'Il file «a2» non entra.' },
      { nome: 'Mancante.pdf', errore: 'Il file non è nell’esportazione scelta.' },
    ]);
    expect(seen[0]).toMatchObject({ fatti: 0, inCorso: true });
    expect(seen.at(-1)).toMatchObject({ fatti: 1, inCorso: false });
  });

  it('se l’elenco del servizio non c’è più, ci si ferma', async () => {
    const calls = service({ a1: 409 });
    const end = await sendPieces('b1', list, files, () => undefined);
    expect(calls).toHaveLength(1);
    expect(end).toMatchObject({ fatti: 0, inCorso: false });
    expect(end.errori).toHaveLength(1);
  });

  it('l’esito: scritti, caricati dopo, non caricati e non importati', () => {
    render(
      <AttachmentsView
        outcome={{
          scritti: 2,
          giaImportati: 1,
          daCaricare: [],
          scartati: [{ nome: 'Altro.pdf', motivo: 'il paziente non è nell’archivio' }],
        }}
        pieces={{
          fatti: 1,
          totale: 2,
          inCorso: false,
          errori: [{ nome: 'Referto.pdf', errore: 'Il file non entra.' }],
        }}
      />,
    );
    expect(screen.getByText('2 scritti con i dati')).toBeTruthy();
    expect(screen.getByText('1 già importati prima')).toBeTruthy();
    expect(screen.getByText('File degli allegati, dopo i dati: 1 di 2 caricati.')).toBeTruthy();
    expect(screen.getByText(/Non caricati: 1/)).toBeTruthy();
    expect(screen.getByText('Referto.pdf: Il file non entra.')).toBeTruthy();
    expect(screen.getByText('Altro.pdf: il paziente non è nell’archivio')).toBeTruthy();
  });
});
