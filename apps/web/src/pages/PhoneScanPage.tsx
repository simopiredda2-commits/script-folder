import { jpegPdf, type JpegPage } from '@mmg/domain/jpeg-pdf';
import { useEffect, useId, useRef, useState } from 'react';
import { ErrorMessage, Loading, Notice } from '../components/common';
import { Logo } from '../components/Logo';
import { Signature } from '../components/Signature';
import { api, ApiError, asApiError } from '../lib/api';
import { time } from '../lib/format';
import { photoPage, toBase64 } from '../lib/phone-scan';

/** Il codice del QR, nel frammento dell'indirizzo: il frammento non arriva al servizio. */
const CODE = /^[A-Za-z0-9_-]{43}$/;

/** Che cosa dice il servizio del codice: fino a quando vale e i limiti dell'invio. */
interface CodeInfo {
  scade: string;
  pagineMassime: number;
  megabyteMassimi: number;
}

/** Una pagina fotografata, con l'immagine da mostrare. */
interface Page extends JpegPage {
  key: number;
  url: string;
}

const pagesText = (n: number) => (n === 1 ? '1 pagina' : `${n} pagine`);

/**
 * La pagina del telefono (D377, D418), aperta dal codice QR del computer, senza accesso: si
 * fotografano le pagine del documento, una per volta, o si scelgono fra le foto; si mettono in
 * ordine e si mandano. Il PDF si fa qui, nel browser; il servizio lo riceve una volta sola, prima che
 * il codice scada, e il documento aspetta sul computer chi l'ha chiesto. Qui non si vede niente
 * della cartella.
 */
export function PhoneScanPage() {
  const ids = useId();
  const [codice] = useState(() => window.location.hash.slice(1));
  const valid = CODE.test(codice);
  const [info, setInfo] = useState<CodeInfo | null>(null);
  const [error, setError] = useState<ApiError | null>(
    valid
      ? null
      : new ApiError(400, 'Il collegamento non è completo: inquadra di nuovo il codice QR'),
  );
  const [pages, setPages] = useState<Page[]>([]);
  const [busy, setBusy] = useState<'foto' | 'invio' | null>(null);
  const [sent, setSent] = useState<number | null>(null);
  const nextKey = useRef(0);
  const shown = useRef<Page[]>([]);
  shown.current = pages;

  useEffect(() => {
    if (!valid) return;
    api<CodeInfo>('/api/telefono/scansione/stato', { method: 'POST', body: { codice } })
      .then(setInfo)
      .catch((e: unknown) => setError(asApiError(e)));
  }, [codice, valid]);
  // Le immagini delle pagine si liberano quando la pagina si chiude.
  useEffect(() => () => shown.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const drop = (gone: readonly Page[]) => gone.forEach((p) => URL.revokeObjectURL(p.url));
  const full = info !== null && pages.length >= info.pagineMassime;

  async function add(files: readonly File[]) {
    if (!info || files.length === 0) return;
    const room = Math.max(0, info.pagineMassime - pages.length);
    setBusy('foto');
    setError(null);
    const added: Page[] = [];
    try {
      for (const f of files.slice(0, room)) {
        const p = await photoPage(f);
        const url = URL.createObjectURL(new Blob([p.jpeg.slice()], { type: 'image/jpeg' }));
        added.push({ ...p, key: nextKey.current++, url });
      }
      if (files.length > room)
        setError(
          new ApiError(
            400,
            `Al più ${info.pagineMassime} pagine per volta: le altre foto non sono state aggiunte`,
          ),
        );
    } catch (e) {
      setError(e instanceof Error ? new ApiError(0, e.message) : asApiError(e));
    } finally {
      setPages((ps) => [...ps, ...added]);
      setBusy(null);
    }
  }

  function move(i: number, by: -1 | 1) {
    const next = [...pages];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    setPages(next);
  }

  function remove(i: number) {
    drop(pages.slice(i, i + 1));
    setPages(pages.filter((_, j) => j !== i));
  }

  async function send() {
    if (!info || pages.length === 0) return;
    setBusy('invio');
    setError(null);
    try {
      const pdf = jpegPdf(pages);
      if (pdf.length > info.megabyteMassimi * 1024 * 1024)
        throw new ApiError(
          400,
          `Il documento supera ${info.megabyteMassimi} MB: manda meno pagine per volta`,
        );
      const r = await api<{ pagine: number }>('/api/telefono/scansione', {
        method: 'POST',
        body: { codice, contenuto: toBase64(pdf) },
      });
      drop(pages);
      setPages([]);
      setSent(r.pagine);
    } catch (e) {
      const err = asApiError(e);
      setError(err);
      // Il codice non vale più (scaduto o già usato): si ricomincia dal computer.
      if (err.status === 410) {
        drop(pages);
        setPages([]);
        setInfo(null);
      }
    } finally {
      setBusy(null);
    }
  }

  const fromFiles = (input: HTMLInputElement) => {
    const files = Array.from(input.files ?? []);
    input.value = '';
    void add(files);
  };

  return (
    <div className="accesso">
      <main className="accesso-scheda" id="contenuto">
        <div className="accesso-marchio">
          <Logo size={40} />
          <Signature />
        </div>
        <h1>Scansione dal telefono</h1>
        <ErrorMessage error={error} />
        {sent !== null && (
          <Notice kind="fatto">
            Documento mandato al computer: {pagesText(sent)}. Sul computer si guarda e si allega
            alla voce; questa pagina si può chiudere.
          </Notice>
        )}
        {valid && info === null && error === null && sent === null && (
          <Loading what="dati del codice" />
        )}
        {info && sent === null && (
          <div className="scansione-telefono">
            <p>
              Fotografa le pagine del documento, una per volta e in ordine, poi mandale al computer.
              Il codice vale fino alle {time(info.scade)}, per un invio solo.
            </p>
            <div className="campo">
              <label htmlFor={`${ids}-foto`}>Fotografa una pagina</label>
              <input
                id={`${ids}-foto`}
                type="file"
                accept="image/jpeg,image/png"
                capture="environment"
                disabled={busy !== null || full}
                onChange={(e) => fromFiles(e.currentTarget)}
              />
            </div>
            <div className="campo">
              <label htmlFor={`${ids}-scegli`}>Scegli dalle foto</label>
              <input
                id={`${ids}-scegli`}
                type="file"
                accept="image/jpeg,image/png"
                multiple
                disabled={busy !== null || full}
                aria-describedby={`${ids}-aiuto`}
                onChange={(e) => fromFiles(e.currentTarget)}
              />
            </div>
            <p className="aiuto" id={`${ids}-aiuto`}>
              Al più {info.pagineMassime} pagine e {info.megabyteMassimi} MB per volta. La foto
              resta intera: inquadra il foglio dritto, con un po’ di margine.
            </p>
            {busy === 'foto' && <Loading what="dati della pagina" />}
            {pages.length > 0 && (
              <ol className="pagine-scansione" aria-label="Pagine del documento">
                {pages.map((p, i) => (
                  <li key={p.key}>
                    <img src={p.url} alt={`Pagina ${i + 1}`} />
                    <span>Pagina {i + 1}</span>
                    <div className="azioni">
                      <button
                        type="button"
                        className="pulsante"
                        disabled={busy !== null || i === 0}
                        onClick={() => move(i, -1)}
                      >
                        Sposta su <span className="visivamente-nascosto">la pagina {i + 1}</span>
                      </button>
                      <button
                        type="button"
                        className="pulsante"
                        disabled={busy !== null || i === pages.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        Sposta giù <span className="visivamente-nascosto">la pagina {i + 1}</span>
                      </button>
                      <button
                        type="button"
                        className="pulsante"
                        disabled={busy !== null}
                        onClick={() => remove(i)}
                      >
                        Togli <span className="visivamente-nascosto">la pagina {i + 1}</span>
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            <button
              type="button"
              className="pulsante pulsante-primario"
              disabled={busy !== null || pages.length === 0}
              onClick={() => void send()}
            >
              Manda al computer{pages.length > 0 ? ` (${pagesText(pages.length)})` : ''}
            </button>
            {busy === 'invio' && <Loading what="dati del documento" />}
          </div>
        )}
      </main>
    </div>
  );
}
