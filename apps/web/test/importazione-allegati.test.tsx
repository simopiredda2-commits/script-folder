import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  exportPieces,
  sendPieces,
  type PieceFiles,
  type PiecesProgress,
  zipExportPieces,
} from '../src/pages/import/export-pieces';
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
    expect(atob((await pieces!.files('a1'))!)).toBe('%PDF-1.4 piano');
    expect(atob((await pieces!.files('a2'))!)).toBe('%PDF-1.4 referto');
    // Solo gli allegati delle voci: le letture e i Profili non si importano.
    expect(await pieces!.files('r1')).toBeNull();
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
    const files = onUploaded.mock.calls[0]![1] as PieceFiles;
    expect(atob((await files('a2'))!)).toBe('%PDF-1.4 referto');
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
  const contents = new Map([
    ['a1', 'QQ=='],
    ['a2', 'Qg=='],
  ]);
  const files = (id: string) => Promise.resolve(contents.get(id) ?? null);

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

/** Uno ZIP con le voci così come sono, come quello dell'esportazione (D441). */
function storedZip(files: [string, Uint8Array][]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const n = encoder.encode(name);
    const local = new Uint8Array(30 + n.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, 0x0800, true);
    l.setUint32(18, data.length, true);
    l.setUint32(22, data.length, true);
    l.setUint16(26, n.length, true);
    local.set(n, 30);
    const c = new Uint8Array(46 + n.length);
    const v = new DataView(c.buffer);
    v.setUint32(0, 0x02014b50, true);
    v.setUint16(6, 20, true);
    v.setUint16(8, 0x0800, true);
    v.setUint32(20, data.length, true);
    v.setUint32(24, data.length, true);
    v.setUint16(28, n.length, true);
    v.setUint32(42, offset, true);
    c.set(n, 46);
    parts.push(local, data);
    central.push(c);
    offset += local.length + data.length;
  }
  const size = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, size, true);
  e.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

describe('l’esportazione in ZIP, di qualsiasi dimensione (D441)', () => {
  const ID = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
  const encode = (text: string) => new TextEncoder().encode(text);
  const zipDoc = () => ({
    ...exportDoc(),
    allegati: [{ id: ID, nome: 'Piano.pdf', contenuto_base64: null }],
    letture_referti: [],
    documenti_profilo: [],
    storico_modifiche: [{ id: 's1' }],
    registro_accessi: [{ id: 'l1' }, { id: 'l2' }],
  });
  const zipFile = (entries: [string, Uint8Array][]) =>
    new File([storedZip(entries)], 'esportazione-2026-12-10-csv.zip', {
      type: 'application/zip',
    });
  const ours = () =>
    zipFile([
      ['patient.csv', encode('id;fiscal_code\r\n')],
      ['esportazione.json', encode(JSON.stringify(zipDoc()))],
      [`allegati/${ID}-Piano.pdf`, encode('%PDF-1.4 piano')],
      ['manifest.json', encode('{}')],
    ]);

  it('i dati da esportazione.json, senza storico e registro; i file letti dallo ZIP', async () => {
    const pieces = (await zipExportPieces(ours()))!;
    const data = JSON.parse(await pieces.data.text()) as ReturnType<typeof zipDoc>;
    expect(data.tabelle).toEqual(exportDoc().tabelle);
    expect(data.storico_modifiche).toEqual([]);
    expect(data.registro_accessi).toEqual([]);
    expect(atob((await pieces.files(ID))!)).toBe('%PDF-1.4 piano');
    expect(await pieces.files('a1')).toBeNull();
  });

  it('un’esportazione in ZIP di prima, senza i dati in JSON, non si importa', async () => {
    const old = zipFile([
      ['patient.csv', encode('id\r\n')],
      ['allegati.csv', encode('id\r\n')],
      ['LEGGIMI.txt', encode('x')],
      ['manifest.json', encode('{}')],
    ]);
    await expect(zipExportPieces(old)).rejects.toThrow(/versione precedente/);
  });

  it('un altro ZIP, o un file che non è uno ZIP, resta al servizio', async () => {
    expect(await zipExportPieces(zipFile([['profilo.xml', encode('<x/>')]]))).toBeNull();
    expect(await zipExportPieces(asFile(JSON.stringify(exportDoc())))).toBeNull();
  });

  it('dal passo del file: vanno i dati, anche sotto il tetto; i file dopo', async () => {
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
    const onUploaded = vi.fn();
    render(
      <MemoryRouter>
        <FileStep
          catalog={{
            destinazioni: [],
            formatiData: [],
            estrazioni: [],
            regolaNumeri: '',
            valoriSi: [],
            valoriNo: [],
            limiti: { dimensione: 16 * 1024 * 1024, righe: 100_000, colonne: 200 },
          }}
          upload={null}
          onUploaded={onUploaded}
        />
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText('File da importare'), ours());
    await user.click(screen.getByRole('button', { name: 'Carica e leggi il file' }));
    await vi.waitFor(() => expect(onUploaded).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
    expect(posts[0]!.nome).toBe('esportazione-2026-12-10-csv.zip');
    const sent = JSON.parse(atob(posts[0]!.contenuto as string)) as ReturnType<typeof zipDoc>;
    expect(sent.formato).toBe('mmg-esportazione');
    expect(sent.registro_accessi).toEqual([]);
    const files = onUploaded.mock.calls[0]![1] as PieceFiles;
    expect(atob((await files(ID))!)).toBe('%PDF-1.4 piano');
  });
});
