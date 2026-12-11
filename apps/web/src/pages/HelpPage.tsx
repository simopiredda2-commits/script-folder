import { HELP_CHAPTERS, HELP_MENUS, helpChapter } from '@mmg/domain/help';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { ErrorMessage, PageHeader } from '../components/common';
import type { HelpState } from '../components/Help';
import { Icon } from '../components/Icon';
import { apiPdf, asApiError, openPdf, type ApiError } from '../lib/api';

/**
 * Il menu «Aiuto» (D465): l'indice dei capitoli diviso come i menu del programma e il capitolo
 * scelto, con i passi, le schermate fatte con i pazienti inventati, la visita guidata sulla pagina
 * da cui si è arrivati e il PDF fatto dagli stessi testi.
 */
export function HelpPage() {
  const { capitolo } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const from = (location.state as HelpState | null)?.da;
  /** Nei capitoli resta la pagina da cui si è partiti, per tornarci e per la visita guidata. */
  const back: HelpState | undefined = from ? { da: from } : undefined;
  const [pdfError, setPdfError] = useState<ApiError | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const chapter = capitolo ? helpChapter(capitolo) : undefined;
  if (capitolo && !chapter) return <Navigate to="/aiuto" replace />;

  async function downloadPdf() {
    setPdfBusy(true);
    setPdfError(null);
    try {
      openPdf(await apiPdf('/api/aiuto/istruzioni.pdf'));
    } catch (e) {
      setPdfError(asApiError(e));
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={chapter ? chapter.title : 'Aiuto'}
        trail={
          chapter ? (
            <>
              <Link to="/aiuto" state={back}>
                Aiuto
              </Link>{' '}
              › {chapter.menu}
            </>
          ) : undefined
        }
        actions={
          <>
            {from && (
              <Link to={from} className="pulsante pulsante-piatto">
                <Icon name="indietro" /> <span>Torna alla pagina</span>
              </Link>
            )}
            <button
              type="button"
              className="pulsante pulsante-piatto"
              disabled={pdfBusy}
              onClick={() => void downloadPdf()}
            >
              <Icon name="stampa" /> <span>Scarica le istruzioni in PDF</span>
            </button>
          </>
        }
      />
      <ErrorMessage error={pdfError} />
      <div className="istruzioni">
        <nav aria-label="Capitoli delle istruzioni" className="aiuto-indice">
          {HELP_MENUS.map((menu) => {
            const chapters = HELP_CHAPTERS.filter((c) => c.menu === menu);
            if (!chapters.length) return null;
            return (
              <section key={menu}>
                <h2>{menu}</h2>
                <ul>
                  {chapters.map((c) => (
                    <li key={c.id}>
                      <Link
                        to={`/aiuto/${c.id}`}
                        state={back}
                        aria-current={c.id === chapter?.id ? 'page' : undefined}
                      >
                        {c.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </nav>
        {chapter ? (
          <article className="aiuto-capitolo" aria-labelledby="titolo-capitolo">
            <h2 id="titolo-capitolo" className="visivamente-nascosto">
              {chapter.title}
            </h2>
            <p className="aiuto-sommario">{chapter.summary}</p>
            {chapter.tour?.length ? (
              from && chapter.paths.some((p) => samePage(p, from)) ? (
                <p>
                  <button
                    type="button"
                    className="pulsante"
                    onClick={() => void navigate(from, { state: { visita: chapter.id } })}
                  >
                    <Icon name="apri" /> <span>Mostrami come si fa</span>
                  </button>
                </p>
              ) : (
                <p className="aiuto-nota">
                  La visita guidata parte dalla pagina: aprila e premi il «?» accanto al titolo, poi
                  «Mostrami come si fa».
                </p>
              )
            ) : null}
            {chapter.tasks.map((t) => (
              <section key={t.title} className="aiuto-compito">
                <h3>{t.title}</h3>
                <ol>
                  {t.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              </section>
            ))}
            {chapter.screenshots?.map((s) => (
              <Screenshot key={s.file} file={s.file} caption={s.caption} />
            ))}
          </article>
        ) : (
          <div className="aiuto-capitolo">
            <p className="aiuto-sommario">
              Le istruzioni sono divise come i menu del programma. In ogni pagina il «?» accanto al
              titolo apre il capitolo di quella pagina; dove c’è, «Mostrami come si fa» mostra i
              passi sulla pagina vera.
            </p>
          </div>
        )}
      </div>
    </>
  );
}

/** La pagina da cui si arriva è una di quelle del capitolo (le rotte hanno :parametri). */
function samePage(pattern: string, path: string): boolean {
  const a = pattern.replace(/\/+$/, '').split('/');
  const b = path.split('?')[0]!.replace(/\/+$/, '').split('/');
  return a.length === b.length && a.every((seg, i) => seg.startsWith(':') || seg === b[i]);
}

/** Una schermata del capitolo; se il servizio non l'ha (come nella dimostrazione), non si mostra. */
function Screenshot({ file, caption }: { file: string; caption: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <figure className="aiuto-schermata">
      <img
        src={`/api/aiuto/schermate/${encodeURIComponent(file)}`}
        alt={`Schermata: ${caption}`}
        loading="lazy"
        onError={() => setFailed(true)}
      />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
