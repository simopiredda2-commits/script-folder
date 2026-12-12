import { ATTACHMENT_NAME_MAX } from '@mmg/domain/supplies';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api, apiFile, asApiError, type ApiError } from '../lib/api';
import { fileSize, time } from '../lib/format';
import { ErrorMessage, Notice } from './common';
import { Icon } from './Icon';
import { QrCode } from './QrCode';
import { ReporterPhrases } from './ReporterPhrases';
import { ReviewChoiceButtons, type ReviewChoice } from './ReviewChoice';

/** Una scansione dal telefono come la vede chi l'ha chiesta: mai il codice, mai il documento. */
export interface ScanView {
  id: string;
  stato: 'attesa' | 'scaduta' | 'arrivata' | 'confermata' | 'scartata';
  scade: string;
  arrivataIl: string | null;
  pagine: number | null;
  dimensione: number | null;
}

/** L'ordine degli stati di una scansione dal telefono: dopo uno stato non si torna a uno di prima. */
const PHONE_SCAN_STEP: Record<ScanView['stato'], number> = {
  attesa: 0,
  arrivata: 1,
  scaduta: 1,
  confermata: 2,
  scartata: 2,
};

/** Vero se la risposta dell'attesa è più vecchia dello stato già mostrato (D482). */
export function phoneStepsBack(current: ScanView, next: ScanView): boolean {
  return PHONE_SCAN_STEP[next.stato] < PHONE_SCAN_STEP[current.stato];
}

/** Ogni quanto il computer chiede se il documento è arrivato. */
export const POLL_MS = 2000;

const pagesText = (n: number | null) => (n === 1 ? '1 pagina' : `${n ?? 0} pagine`);

/**
 * «Scansiona con il telefono» (D377, D418), negli allegati della voce, sul computer: un codice QR
 * che vale per chi lo chiede, per un invio e per pochi minuti; il telefono lo inquadra, fotografa le
 * pagine e manda il PDF. Il documento arrivato aspetta qui: si apre, si allega alla voce con un nome,
 * o si scarta. Le scansioni ancora aperte di chi guarda arrivano con l'elenco degli allegati.
 */
export function PhoneScan({
  base,
  owner,
  scans,
  canCreate,
  onDone,
  pollMs = POLL_MS,
}: {
  /** L'indirizzo degli allegati della voce del paziente. */
  base: string;
  /** La voce, come per gli allegati: la terapia, la riga, o il tipo e la chiave con il nome. */
  owner: object;
  scans: readonly ScanView[];
  /** Il pulsante si offre sul computer; sul tablet c'è già la fotocamera. */
  canCreate: boolean;
  /** Dopo una conferma o uno scarto: il messaggio, e l'elenco si rilegge. */
  onDone: (message: string) => void;
  pollMs?: number;
}) {
  const ids = useId();
  // Il codice appena chiesto: si mostra nel QR finché la pagina resta aperta.
  const [fresh, setFresh] = useState<{ codice: string; view: ScanView } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ id: string; codice: string; scade: string }>(`${base}/telefono`, {
        method: 'POST',
        body: owner,
      });
      setFresh({
        codice: r.codice,
        view: {
          id: r.id,
          stato: 'attesa',
          scade: r.scade,
          arrivataIl: null,
          pagine: null,
          dimensione: null,
        },
      });
    } catch (e) {
      setError(asApiError(e));
    } finally {
      setBusy(false);
    }
  }

  const all = [...scans.filter((s) => s.id !== fresh?.view.id), ...(fresh ? [fresh.view] : [])];
  const done = (id: string, message: string) => {
    if (fresh?.view.id === id) setFresh(null);
    onDone(message);
  };

  return (
    <div className="scansioni-telefono">
      {all.map((s) => (
        <ScanCard
          key={s.id}
          base={base}
          scan={s}
          codice={fresh?.view.id === s.id ? fresh.codice : null}
          pollMs={pollMs}
          onDone={(message) => done(s.id, message)}
          onNew={canCreate ? () => void create() : null}
        />
      ))}
      {canCreate && !(fresh && fresh.view.stato === 'attesa') && (
        <div className="campo">
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            aria-describedby={`${ids}-aiuto`}
            onClick={() => void create()}
          >
            Scansiona con il telefono
          </button>
          <p className="aiuto" id={`${ids}-aiuto`}>
            Un codice QR da inquadrare con il telefono: le pagine fotografate arrivano qui in un
            PDF, da guardare prima di allegarlo.
          </p>
        </div>
      )}
      <ErrorMessage error={error} />
    </div>
  );
}

/** Una scansione: in attesa del telefono (con il QR, se il codice è appena stato chiesto), arrivata o scaduta. */
function ScanCard({
  base,
  scan,
  codice,
  pollMs,
  onDone,
  onNew,
}: {
  base: string;
  scan: ScanView;
  codice: string | null;
  pollMs: number;
  onDone: (message: string) => void;
  onNew: (() => void) | null;
}) {
  const [view, setView] = useState(scan);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  // Durante un'azione, e dopo che l'ha chiusa, le risposte dell'attesa non contano: una domanda
  // partita prima di «Annulla il codice» e arrivata dopo non riporta la scheda in attesa.
  const acting = useRef(false);
  useEffect(() => setView(scan), [scan]);

  // In attesa del telefono il computer chiede lo stato ogni pochi secondi: non è un accesso alla
  // cartella. Un errore passeggero della rete non ferma l'attesa: si riprova al giro dopo.
  useEffect(() => {
    if (view.stato !== 'attesa') return;
    let live = true;
    const timer = setInterval(() => {
      api<ScanView>(`/api/scansioni-telefono/${view.id}`)
        .then((v) => {
          // Una domanda partita prima può rispondere dopo una più nuova: la sua risposta non
          // riporta in attesa il documento arrivato, e il nome che si sta scrivendo resta (D482).
          if (live && !acting.current)
            setView((current) => (phoneStepsBack(current, v) ? current : v));
        })
        .catch(() => undefined);
    }, pollMs);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [view.id, view.stato, pollMs]);

  async function act(path: 'conferma' | 'scarta', message: string, body?: object) {
    acting.current = true;
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/telefono/${view.id}/${path}`, { method: 'POST', body: body ?? {} });
      // Chiusa: l'attesa si ferma e la scansione sparisce, anche prima che l'elenco si rilegga.
      setView({ ...view, stato: path === 'conferma' ? 'confermata' : 'scartata' });
      onDone(message);
    } catch (e) {
      acting.current = false;
      setError(asApiError(e));
    } finally {
      setBusy(false);
    }
  }

  if (view.stato === 'arrivata')
    return (
      <ArrivedScan
        from="dal telefono"
        fileUrl={`${base}/telefono/${view.id}`}
        view={view}
        defaultName="Scansione dal telefono.pdf"
        busy={busy}
        error={error}
        onConfirm={(nome, scelta) =>
          void act(
            'conferma',
            `Allegato aggiunto${scelta === 'medico' ? ', da analizzare dal medico' : ', chiuso con i dati in cartella'}: ${nome}`,
            { nome, scelta },
          )
        }
        onDiscard={() => void act('scarta', 'Documento scartato: non è stato allegato')}
      />
    );

  if (view.stato === 'scaduta')
    return (
      <div className="scansione">
        <Notice kind="avviso">Il codice è scaduto: dal telefono non è arrivato niente.</Notice>
        {onNew && (
          <div className="azioni">
            <button
              type="button"
              className="pulsante"
              onClick={() => {
                // Il codice scaduto lascia il posto a quello nuovo.
                setView({ ...view, stato: 'scartata' });
                onNew();
              }}
            >
              Nuovo codice
            </button>
          </div>
        )}
      </div>
    );

  if (view.stato !== 'attesa') return null;
  return (
    <div className="scansione">
      {codice ? (
        <>
          <QrCode
            text={`${window.location.origin}/scansione#${codice}`}
            label="Codice QR per la scansione dal telefono"
          />
          <p>
            Inquadra il codice con la fotocamera del telefono: si apre la pagina per fotografare il
            documento. Il codice vale fino alle {time(view.scade)}, per un invio solo; il documento
            arriva qui.
          </p>
        </>
      ) : (
        <p>Un codice per il telefono è in attesa fino alle {time(view.scade)}.</p>
      )}
      <p role="status">In attesa del telefono…</p>
      <div className="azioni">
        <button
          type="button"
          className="pulsante"
          disabled={busy}
          onClick={() => void act('scarta', 'Codice annullato: dal telefono non arriva più niente')}
        >
          <Icon name="annulla" /> <span>Annulla il codice</span>
        </button>
      </div>
      <ErrorMessage error={error} />
    </div>
  );
}

/**
 * Il documento arrivato, dal telefono (D418) o dallo scanner di un PC (D433): si apre, si allega
 * alla voce con un nome, o si scarta.
 */
export function ArrivedScan({
  from,
  fileUrl,
  view,
  defaultName,
  busy,
  error,
  onConfirm,
  onDiscard,
}: {
  /** Da dove arriva: «dal telefono», «dallo scanner». */
  from: string;
  fileUrl: string;
  view: { arrivataIl: string | null; pagine: number | null; dimensione: number | null };
  defaultName: string;
  busy: boolean;
  error: ApiError | null;
  onConfirm: (nome: string, scelta: ReviewChoice) => void;
  onDiscard: () => void;
}) {
  const ids = useId();
  const [name, setName] = useState(defaultName);
  // La scelta del pulsante che ha inviato il modulo (D472): nessuna preselezione.
  const choice = useRef<ReviewChoice | null>(null);

  function confirm(e: FormEvent) {
    e.preventDefault();
    if (choice.current) onConfirm(name.trim(), choice.current);
  }

  return (
    <form className="scansione scansione-arrivata" onSubmit={confirm}>
      <p>
        <strong>{`Documento arrivato ${from}`}</strong> alle{' '}
        {view.arrivataIl ? time(view.arrivataIl) : ''}: {pagesText(view.pagine)},{' '}
        {fileSize(view.dimensione ?? 0)}. Guardalo, poi allegalo alla voce con la tua scelta, o
        scartalo.
      </p>
      <div className="azioni">
        <button
          type="button"
          className="pulsante"
          onClick={() => window.open(fileUrl, '_blank', 'noopener')}
        >
          <Icon name="apri" /> <span>Apri il documento</span>
        </button>
      </div>
      <div className="campo">
        <label htmlFor={`${ids}-nome`}>Nome dell’allegato</label>
        <input
          id={`${ids}-nome`}
          value={name}
          maxLength={ATTACHMENT_NAME_MAX}
          required
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <ReviewChoiceButtons busy={busy} submit onChoose={(c) => (choice.current = c)}>
        <ReporterPhrases name={name.trim() || defaultName} load={() => apiFile(fileUrl)} />
      </ReviewChoiceButtons>
      <div className="azioni">
        <button type="button" className="pulsante" disabled={busy} onClick={onDiscard}>
          <Icon name="annulla" /> <span>Scarta</span>
        </button>
      </div>
      <ErrorMessage error={error} />
    </form>
  );
}
