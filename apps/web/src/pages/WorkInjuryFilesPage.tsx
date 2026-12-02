import {
  WORK_INJURY_FILE_MAX,
  WORK_INJURY_TYPE_LABELS,
  type WorkInjuryType,
} from '@mmg/domain/work-injury';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { api, ApiError } from '../lib/api';
import { date, dateTime } from '../lib/format';
import { useSession } from '../lib/session';
import { useApi } from '../lib/useApi';
import type { WorkInjuryIssue } from '../lib/work-injury';
import { Deadline } from './WorkInjuryPage';

/** Un certificato del medico non ancora arrivato all'INAIL, senza la diagnosi. */
export interface PendingWorkInjury {
  id: string;
  pazienteId: string;
  nome: string;
  cognome: string;
  identificativo: string;
  tipo: WorkInjuryType;
  stato: 'draft' | 'file' | 'error';
  etichettaStato: string;
  dataVisita: string;
  archivio: string;
  termine: string;
  statoTermine: 'in_time' | 'last_day' | 'late';
}

interface FileRow {
  id: string;
  nome: string;
  sha256: string;
  byte: number;
  certificati: number;
  creatoIl: string;
}

/**
 * I certificati di infortunio del medico ancora da mandare all'INAIL e i file per l'«Invio
 * tramite file» (D318): si scelgono i certificati (dello stesso archivio, al più 20), il programma
 * li controlla e scrive il file XML, il medico lo carica sul sito dell'INAIL con le sue credenziali
 * e poi segna il protocollo di ogni certificato nella cartella del paziente. Qui anche il primo
 * numero dei certificati, per chi ne ha già mandati con un altro programma.
 */
export function WorkInjuryFilesPage() {
  const { isDoctor } = useSession();
  const pending = useApi<{ certificati: PendingWorkInjury[] }>(
    isDoctor ? '/api/infortuni-da-inviare' : null,
  );
  const files = useApi<{ file: FileRow[] }>(isDoctor ? '/api/infortuni-file' : null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [problems, setProblems] = useState<
    { certificatoId: string; identificativo: string; problemi: WorkInjuryIssue[] }[]
  >([]);
  const [done, setDone] = useState<ReactNode>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  const header = (
    <PageHeader
      title="Certificati di infortunio da inviare"
      trail={
        <>
          <Link to="/archivio">Archivio</Link> <span aria-hidden="true">/</span>{' '}
          <span>Certificati di infortunio</span>
        </>
      }
    />
  );
  if (!isDoctor)
    return (
      <>
        {header}
        <Notice kind="info">I certificati di infortunio li scrive e li manda il medico.</Notice>
      </>
    );
  if (pending.loading && !pending.data) return <Loading what="certificati da inviare" />;
  if (!pending.data) return <ErrorMessage error={pending.error} />;
  const rows = pending.data.certificati;
  const selectable = (r: PendingWorkInjury) => r.stato === 'draft' || r.stato === 'file';
  const picked = rows.filter((r) => chosen.includes(r.id));
  const archives = new Set(picked.map((r) => r.archivio));
  const tooMany = picked.length > WORK_INJURY_FILE_MAX;

  const prepare = async () => {
    setBusy(true);
    setError(null);
    setProblems([]);
    setDone(null);
    try {
      const f = await api<FileRow>('/api/infortuni-file', {
        method: 'POST',
        body: { certificati: picked.map((r) => r.id) },
      });
      setChosen([]);
      setDone(
        <>
          File pronto con {f.certificati} {f.certificati === 1 ? 'certificato' : 'certificati'}:{' '}
          <a href={`/api/infortuni-file/${f.id}`}>scarica {f.nome}</a>. Caricalo sul sito dell’INAIL
          («Invio tramite file») e poi segna il protocollo di ogni certificato nella cartella del
          paziente.
        </>,
      );
      pending.reload();
      files.reload();
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile');
      const listed = (err.details as { certificati?: typeof problems } | undefined)?.certificati;
      if (listed?.length) setProblems(listed);
      else setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {header}
      <p className="aiuto">
        Il certificato va all’INAIL entro le 24 del giorno dopo la visita. Scegli i certificati,
        prepara il file e caricalo sul sito dell’INAIL con le tue credenziali («Invio tramite
        file»); il sito dà a ogni certificato il suo protocollo, che si segna nella cartella del
        paziente. Un file porta al più {WORK_INJURY_FILE_MAX} certificati di un solo archivio.
      </p>
      <section className="riquadro" aria-labelledby="titolo-da-inviare">
        <h2 id="titolo-da-inviare">Da inviare</h2>
        {rows.length === 0 ? (
          <p className="tenue">Nessun certificato da inviare.</p>
        ) : (
          <>
            <div className="tabella-scorrevole">
              <table className="tabella tabella-infortuni">
                <caption>Certificati di infortunio non ancora arrivati all’INAIL</caption>
                <thead>
                  <tr>
                    <th scope="col">Nel file</th>
                    <th scope="col">Paziente</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Stato</th>
                    <th scope="col">Termine</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {selectable(r) ? (
                          <div className="casella">
                            <input
                              type="checkbox"
                              id={`scegli-${r.id}`}
                              checked={chosen.includes(r.id)}
                              onChange={(e) =>
                                setChosen((c) =>
                                  e.target.checked ? [...c, r.id] : c.filter((x) => x !== r.id),
                                )
                              }
                            />
                            <label htmlFor={`scegli-${r.id}`}>
                              certificato <span className="codice">{r.identificativo}</span>
                            </label>
                          </div>
                        ) : (
                          <>
                            certificato <span className="codice">{r.identificativo}</span>
                          </>
                        )}
                      </td>
                      <td>
                        <Link to={`/pazienti/${r.pazienteId}/infortuni`}>
                          {r.cognome} {r.nome}
                        </Link>
                      </td>
                      <td>
                        {WORK_INJURY_TYPE_LABELS[r.tipo]}, visita del {date(r.dataVisita)}
                      </td>
                      <td>
                        <span className={`stato stato-${r.stato}`}>{r.etichettaStato}</span>
                      </td>
                      <td>
                        <Deadline on={r.termine} state={r.statoTermine} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {archives.size > 1 && (
              <Notice kind="avviso">
                Hai scelto certificati di archivi diversi: un file porta i certificati di un
                archivio solo, fai un file per ogni archivio.
              </Notice>
            )}
            {tooMany && (
              <Notice kind="avviso">
                Un file porta al più {WORK_INJURY_FILE_MAX} certificati: dividili in più file.
              </Notice>
            )}
            <div className="azioni">
              <button
                type="button"
                className="pulsante pulsante-primario"
                disabled={busy || picked.length === 0 || archives.size > 1 || tooMany}
                onClick={() => void prepare()}
              >
                <Icon name="archivio" />{' '}
                <span>
                  Prepara il file
                  {picked.length > 0
                    ? ` con ${picked.length} ${picked.length === 1 ? 'certificato' : 'certificati'}`
                    : ''}
                </span>
              </button>
            </div>
          </>
        )}
        {problems.length > 0 && (
          <div className="messaggio messaggio-errore" role="alert">
            <Icon name="blocco" />
            <div>
              <p>Da correggere prima del file: il file non è stato scritto.</p>
              <ul>
                {problems.map((p) => (
                  <li key={p.certificatoId}>
                    Certificato {p.identificativo}:
                    <ul>
                      {p.problemi.map((x) => (
                        <li key={`${x.field}-${x.message}`}>{x.message}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        <ErrorMessage error={error} focus />
        {done && (
          <div ref={doneRef} tabIndex={-1}>
            <Notice kind="fatto">{done}</Notice>
          </div>
        )}
      </section>

      <section className="riquadro" aria-labelledby="titolo-file-fatti">
        <h2 id="titolo-file-fatti">File preparati</h2>
        <p className="aiuto">
          Ogni file resta com’è stato scritto, con la sua impronta: si scarica di nuovo identico.
        </p>
        {files.data && files.data.file.length === 0 && <p className="tenue">Nessun file.</p>}
        {files.data && files.data.file.length > 0 && (
          <ul className="elenco-semplice">
            {files.data.file.map((f) => (
              <li key={f.id}>
                <a href={`/api/infortuni-file/${f.id}`}>{f.nome}</a> · {dateTime(f.creatoIl)} ·{' '}
                {f.certificati} {f.certificati === 1 ? 'certificato' : 'certificati'} · impronta{' '}
                <span className="codice">{f.sha256.slice(0, 12)}</span>
              </li>
            ))}
          </ul>
        )}
        <ErrorMessage error={files.error} />
      </section>

      <FirstNumber />
    </>
  );
}

/**
 * Il primo numero dei certificati: l'identificativo è un progressivo del medico che l'INAIL non
 * accetta due volte, e chi ne ha già mandati con un altro programma riparte dal numero dopo.
 */
function FirstNumber() {
  const settings = useApi<{ primoNumero: number | null; prossimoNumero: number }>(
    '/api/infortuni-impostazioni',
  );
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (settings.data) setValue(settings.data.primoNumero?.toString() ?? '');
  }, [settings.data]);
  const save = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const r = await api<{ primoNumero: number | null; prossimoNumero: number }>(
        '/api/infortuni-impostazioni',
        { method: 'PUT', body: { primoNumero: value.trim() ? Number(value) : null } },
      );
      setDone(`Salvato: il prossimo certificato avrà il numero ${r.prossimoNumero}.`);
      settings.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="riquadro" aria-labelledby="titolo-primo-numero">
      <h2 id="titolo-primo-numero">Numero dei certificati</h2>
      <p className="aiuto">
        Ogni certificato ha un numero progressivo del medico, che non si azzera e che l’INAIL non
        accetta due volte. Se hai già mandato certificati con un altro programma, scrivi qui il
        numero dopo l’ultimo usato.
      </p>
      {settings.data && (
        <p>
          Il prossimo certificato avrà il numero <strong>{settings.data.prossimoNumero}</strong>.
        </p>
      )}
      <div className="campo campo-stretto">
        <label htmlFor="primo-numero">Primo numero</label>
        <div className="campo-con-pulsante">
          <input
            id="primo-numero"
            inputMode="numeric"
            value={value}
            aria-describedby="primo-numero-aiuto"
            onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
          />
          <button type="button" className="pulsante" disabled={busy} onClick={() => void save()}>
            <Icon name="fatto" /> <span>Salva</span>
          </button>
        </div>
        <p className="aiuto" id="primo-numero-aiuto">
          Vuoto: si parte da 1. Il programma non dà mai un numero già usato da te nel programma.
        </p>
      </div>
      <ErrorMessage error={error ?? settings.error} />
      {done && <Notice kind="fatto">{done}</Notice>}
    </section>
  );
}
