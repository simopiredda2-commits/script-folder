import { helpChapter, helpChapterFor, type HelpChapter } from '@mmg/domain/help';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';

/**
 * Le istruzioni del programma nelle pagine (D465): il «?» accanto al titolo apre il capitolo della
 * pagina; la visita guidata mostra i passi sulla pagina vera. La visita evidenzia e scrive nei
 * campi di ricerca: non preme pulsanti, non firma e non invia.
 */

/** Dove si torna dalle istruzioni: la pagina da cui si è premuto il «?». */
export interface HelpState {
  da?: string;
}

export function HelpLink() {
  const location = useLocation();
  const chapter = helpChapterFor(location.pathname);
  if (!chapter || location.pathname.startsWith('/aiuto')) return null;
  return (
    <Link
      to={`/aiuto/${chapter.id}`}
      state={{ da: `${location.pathname}${location.search}` } satisfies HelpState}
      className="aiuto-pagina"
      aria-label={`Aiuto: ${chapter.title}`}
      title={`Aiuto: ${chapter.title}`}
    >
      {/* Il cerchio resta piccolo accanto al titolo; il bersaglio è di 44 px, come gli altri. */}
      <span className="aiuto-cerchio" aria-hidden="true">
        ?
      </span>
    </Link>
  );
}

/** Il movimento si riduce se lo chiede il sistema: niente lampeggio, niente scrittura lenta. */
function reducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Scrive come una persona: il valore passa dal setter nativo, così la pagina se ne accorge. */
function setFieldValue(el: HTMLInputElement, value: string) {
  Reflect.set(HTMLInputElement.prototype, 'value', value, el);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function writable(el: Element | null): el is HTMLInputElement {
  return (
    el instanceof HTMLInputElement &&
    ['text', 'search', ''].includes(el.type) &&
    !el.disabled &&
    !el.readOnly
  );
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * La visita guidata della pagina: parte quando si arriva con `state.visita` (da «Mostrami come si
 * fa» nelle istruzioni) e resta finché non si chiude.
 */
export function GuidedTour() {
  const location = useLocation();
  const navigate = useNavigate();
  const requested = (location.state as { visita?: string } | null)?.visita;
  const [chapter, setChapter] = useState<HelpChapter | undefined>();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [missing, setMissing] = useState(false);
  const reduced = useRef(reducedMotion());
  const next = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const c = requested ? helpChapter(requested) : undefined;
    if (c?.tour?.length) {
      setChapter(c);
      setIndex(0);
      setPaused(false);
    }
  }, [requested, location.key]);

  const close = useCallback(() => {
    setChapter(undefined);
    setBox(null);
    void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [navigate, location.pathname, location.search]);

  const step = chapter?.tour?.[index];

  // L'elemento del passo può arrivare dopo i dati: si cerca per un po', poi si dice che non c'è.
  useEffect(() => {
    if (!step) return;
    setBox(null);
    setMissing(false);
    let frame = 0;
    let found: Element | null = null;
    const started = performance.now();
    const follow = () => {
      if (!found) {
        found = document.querySelector(`[data-guida="${step.target}"]`);
        // Il browser vero l'ha sempre; jsdom, nelle prove, no.
        found?.scrollIntoView?.({ block: 'center', behavior: reduced.current ? 'auto' : 'smooth' });
      }
      if (found) {
        const r = found.getBoundingClientRect();
        setBox((b) =>
          b && b.top === r.top && b.left === r.left && b.width === r.width && b.height === r.height
            ? b
            : { top: r.top, left: r.left, width: r.width, height: r.height },
        );
      } else if (performance.now() - started > 3000) {
        setMissing(true);
        return;
      }
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    next.current?.focus();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  // Il testo si scrive una lettera alla volta, solo nei campi di ricerca; con «Pausa» si ferma.
  useEffect(() => {
    if (!step?.write || paused) return;
    const el = document.querySelector(`[data-guida="${step.target}"]`);
    const field = writable(el) ? el : el?.querySelector('input');
    if (!writable(field ?? null)) return;
    const input = field as HTMLInputElement;
    const text = step.write;
    if (reduced.current) {
      setFieldValue(input, text);
      return;
    }
    let typed = text.startsWith(input.value) ? input.value.length : 0;
    if (typed === 0) setFieldValue(input, '');
    const timer = window.setInterval(() => {
      if (typed >= text.length) {
        window.clearInterval(timer);
        return;
      }
      typed++;
      setFieldValue(input, text.slice(0, typed));
    }, 110);
    return () => window.clearInterval(timer);
  }, [step, paused]);

  useEffect(() => {
    if (!chapter) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chapter, close]);

  if (!chapter?.tour || !step) return null;
  const last = index === chapter.tour.length - 1;
  const still = paused || reduced.current;
  return (
    <>
      {box && (
        <>
          <div
            className={still ? 'guida-cornice' : 'guida-cornice guida-lampeggia'}
            aria-hidden="true"
            style={{
              top: box.top - 6,
              left: box.left - 6,
              width: box.width + 12,
              height: box.height + 12,
            }}
          />
          <svg
            className={still ? 'guida-puntatore guida-ferma' : 'guida-puntatore'}
            aria-hidden="true"
            width="28"
            height="28"
            viewBox="0 0 28 28"
            style={{
              transform: `translate(${box.left + Math.min(box.width, 220) - 10}px, ${box.top + box.height - 6}px)`,
            }}
          >
            <path d="M3 2 L3 22 L9 16 L13 25 L17 23 L13 14 L21 14 Z" />
          </svg>
        </>
      )}
      <div className="guida-pannello" role="dialog" aria-label={`Visita guidata: ${chapter.title}`}>
        <p className="guida-passo">
          Passo {index + 1} di {chapter.tour.length}
          {paused && ' · in pausa'}
        </p>
        <p aria-live="polite">{step.text}</p>
        {missing && (
          <p className="guida-manca">
            Questa parte non è nella pagina in questo momento: dipende dal ruolo o dai dati del
            paziente.
          </p>
        )}
        <div className="guida-pulsanti">
          <button
            type="button"
            className="pulsante pulsante-piatto"
            disabled={index === 0}
            onClick={() => setIndex(index - 1)}
          >
            Indietro
          </button>
          <button
            type="button"
            className="pulsante pulsante-piatto"
            onClick={() => setPaused(!paused)}
          >
            {paused ? 'Riprendi' : 'Pausa'}
          </button>
          <button
            type="button"
            className="pulsante"
            ref={next}
            onClick={() => (last ? close() : setIndex(index + 1))}
          >
            {last ? 'Fine' : 'Avanti'}
          </button>
          <button type="button" className="pulsante pulsante-piatto" onClick={close}>
            Chiudi la visita
          </button>
        </div>
      </div>
    </>
  );
}
