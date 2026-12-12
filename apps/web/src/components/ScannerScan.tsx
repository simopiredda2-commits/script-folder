import {
  SCANNER_COLORS,
  SCANNER_DEFAULT_DPI,
  SCANNER_DPI,
  SCANNER_SIDES,
  type ScannerColors,
  type ScannerSide,
} from '@mmg/domain/supplies';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api, asApiError, type ApiError } from '../lib/api';
import { time } from '../lib/format';
import { ErrorMessage, Notice } from './common';
import { Icon } from './Icon';
import { ArrivedScan, POLL_MS } from './PhoneScan';

/** Una scansione con lo scanner di un PC, come la vede chi l'ha chiesta (D433). */
export interface DesktopScanView {
  id: string;
  stato:
    'attesa' | 'in_corso' | 'arrivata' | 'non_riuscita' | 'scaduta' | 'confermata' | 'scartata';
  dispositivo: string;
  scanner: string;
  scade: string;
  presaIl: string | null;
  arrivataIl: string | null;
  pagine: number | null;
  dimensione: number | null;
  errore: { codice: string; messaggio: string } | null;
}

/** Uno scanner trovato dal programma, con le scelte che offre quando il driver le dice. */
interface ScannerEntry {
  id: string;
  nome: string;
  lati: ScannerSide[];
  colori: ScannerColors[];
  dpi: number[];
  note: boolean;
}

/** Un PC dello studio con il programma per lo scanner abbinato. */
interface Device {
  id: string;
  nome: string;
  collegato: boolean;
  ultimoContatto: string | null;
  scanner: ScannerEntry[];
}

interface Choice {
  dispositivo: string;
  scanner: string;
  lato: ScannerSide;
  colori: ScannerColors;
  dpi: number;
}

/** Le parole delle scelte, come nella pagina del programma per lo scanner (D419). */
export const SIDE_LABELS: Record<ScannerSide, string> = {
  vetro: 'Vetro',
  alimentatore: 'Alimentatore, un lato',
  'fronte-retro': 'Alimentatore, fronte e retro',
};
export const COLOR_LABELS: Record<ScannerColors, string> = {
  colori: 'A colori',
  grigi: 'Grigi',
  'bianco-e-nero': 'Bianco e nero',
};

/** L'ultima scelta, ricordata in questo browser: il PC, lo scanner e le scelte, niente della cartella. */
const REMEMBER = 'scanner-scelta';

function remembered(): Partial<Choice> {
  try {
    const v = JSON.parse(localStorage.getItem(REMEMBER) ?? '{}') as unknown;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function remember(c: Choice) {
  try {
    localStorage.setItem(REMEMBER, JSON.stringify(c));
  } catch {
    // Senza la memoria del browser si sceglie ogni volta.
  }
}

/** Le scelte che lo scanner offre; tutte, se il driver non le dice: le controlla il programma. */
function offered(s: ScannerEntry) {
  return {
    lati: s.note && s.lati.length ? s.lati : [...SCANNER_SIDES],
    colori: s.note && s.colori.length ? s.colori : [...SCANNER_COLORS],
    dpi: s.note && s.dpi.length ? s.dpi : [...SCANNER_DPI],
  };
}

/** Una scelta valida per i PC di adesso, partendo da quella voluta: il PC collegato, lo scanner, le scelte. */
function settle(devices: readonly Device[], want: Partial<Choice>): Choice | null {
  const ready = devices.filter((d) => d.collegato && d.scanner.length > 0);
  const device = ready.find((d) => d.id === want.dispositivo) ?? ready[0];
  if (!device) return null;
  const scanner = device.scanner.find((s) => s.id === want.scanner) ?? device.scanner[0]!;
  const o = offered(scanner);
  const dpi =
    want.dpi && o.dpi.includes(want.dpi)
      ? want.dpi
      : o.dpi.includes(SCANNER_DEFAULT_DPI)
        ? SCANNER_DEFAULT_DPI
        : o.dpi[0]!;
  return {
    dispositivo: device.id,
    scanner: scanner.id,
    lato: want.lato && o.lati.includes(want.lato) ? want.lato : o.lati[0]!,
    colori: want.colori && o.colori.includes(want.colori) ? want.colori : o.colori[0]!,
    dpi,
  };
}

/**
 * «Scansiona con lo scanner» (D378, D432, D433), negli allegati della voce: lo scanner di un PC
 * dello studio, abbinato con il programma per lo scanner. Si scelgono il PC, lo scanner, il lato, i
 * colori e la risoluzione; il programma prende la richiesta, scansiona e manda il PDF, che aspetta
 * qui: si apre, si allega alla voce con un nome, o si scarta. Le scansioni ancora aperte di chi
 * guarda arrivano con l'elenco degli allegati.
 */
export function ScannerScan({
  base,
  owner,
  scans,
  onDone,
  pollMs = POLL_MS,
}: {
  /** L'indirizzo degli allegati della voce del paziente. */
  base: string;
  /** La voce, come per gli allegati: la terapia, la riga, o il tipo e la chiave con il nome. */
  owner: object;
  scans: readonly DesktopScanView[];
  /** Dopo una conferma o uno scarto: il messaggio, e l'elenco si rilegge. */
  onDone: (message: string) => void;
  pollMs?: number;
}) {
  const ids = useId();
  const [asking, setAsking] = useState(false);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  // Le scansioni chieste da questa pagina, finché l'elenco non le riporta.
  const [mine, setMine] = useState<DesktopScanView[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function load(want: Partial<Choice>) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ dispositivi: Device[] }>('/api/scanner');
      setDevices(r.dispositivi);
      setChoice(settle(r.dispositivi, want));
    } catch (e) {
      setError(asApiError(e));
    } finally {
      setBusy(false);
    }
  }

  function open() {
    setAsking(true);
    void load(choice ?? remembered());
  }

  async function start(e: FormEvent) {
    e.preventDefault();
    if (!choice) return;
    setBusy(true);
    setError(null);
    try {
      const v = await api<DesktopScanView>(`${base}/scanner`, {
        method: 'POST',
        body: { voce: owner, ...choice },
      });
      remember(choice);
      setMine((m) => [...m, v]);
      setAsking(false);
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  const forget = (id: string) => setMine((m) => m.filter((x) => x.id !== id));
  const all = [...scans.filter((s) => !mine.some((m) => m.id === s.id)), ...mine];
  const device = devices?.find((d) => d.id === choice?.dispositivo);
  const scanner = device?.scanner.find((s) => s.id === choice?.scanner);
  const o = scanner ? offered(scanner) : null;
  const change = (patch: Partial<Choice>) =>
    setChoice((c) => (devices && c ? settle(devices, { ...c, ...patch }) : c));

  return (
    <div className="scansioni-scanner">
      {all.map((s) => (
        <ScannerCard
          key={s.id}
          base={base}
          scan={s}
          pollMs={pollMs}
          onDone={(message) => {
            forget(s.id);
            onDone(message);
          }}
          onRetry={() => {
            forget(s.id);
            open();
          }}
        />
      ))}
      {asking ? (
        <form
          className="scansione"
          onSubmit={(e) => void start(e)}
          aria-labelledby={`${ids}-titolo`}
        >
          <p id={`${ids}-titolo`}>
            <strong>Scansione con lo scanner di un PC dello studio</strong>
          </p>
          {devices === null ? (
            busy && <p role="status">Lettura dei PC dello studio…</p>
          ) : devices.length === 0 ? (
            <Notice kind="info">
              Nessun PC dello studio ha il programma per lo scanner abbinato: lo abbina
              l’amministratore in Strumenti, sezione «Scanner dei PC».
            </Notice>
          ) : !choice || !o ? (
            <Notice kind="avviso">
              Nessun PC con uno scanner è collegato adesso: sul PC il programma per lo scanner
              dev’essere aperto e lo scanner acceso. Poi aggiorna l’elenco.
            </Notice>
          ) : (
            <>
              <div className="campo">
                <label htmlFor={`${ids}-pc`}>PC</label>
                <select
                  id={`${ids}-pc`}
                  value={choice.dispositivo}
                  onChange={(e) => change({ dispositivo: e.target.value, scanner: undefined })}
                >
                  {devices.map((d) => (
                    <option
                      key={d.id}
                      value={d.id}
                      disabled={!d.collegato || d.scanner.length === 0}
                    >
                      {d.nome}
                      {!d.collegato
                        ? ' (non collegato)'
                        : d.scanner.length === 0
                          ? ' (nessuno scanner)'
                          : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo">
                <label htmlFor={`${ids}-scanner`}>Scanner</label>
                <select
                  id={`${ids}-scanner`}
                  value={choice.scanner}
                  onChange={(e) => change({ scanner: e.target.value })}
                >
                  {device!.scanner.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo">
                <label htmlFor={`${ids}-lato`}>Lato</label>
                <select
                  id={`${ids}-lato`}
                  value={choice.lato}
                  onChange={(e) => change({ lato: e.target.value as ScannerSide })}
                >
                  {o.lati.map((x) => (
                    <option key={x} value={x}>
                      {SIDE_LABELS[x]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo">
                <label htmlFor={`${ids}-colori`}>Colori</label>
                <select
                  id={`${ids}-colori`}
                  value={choice.colori}
                  onChange={(e) => change({ colori: e.target.value as ScannerColors })}
                >
                  {o.colori.map((x) => (
                    <option key={x} value={x}>
                      {COLOR_LABELS[x]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="campo">
                <label htmlFor={`${ids}-dpi`}>Risoluzione</label>
                <select
                  id={`${ids}-dpi`}
                  value={choice.dpi}
                  onChange={(e) => change({ dpi: Number(e.target.value) })}
                >
                  {o.dpi.map((x) => (
                    <option key={x} value={x}>
                      {x} punti per pollice
                    </option>
                  ))}
                </select>
              </div>
              <p className="aiuto">
                Metti il documento nello scanner, poi premi «Scansiona»: il programma sul PC lo
                scansiona e lo manda qui in un PDF, da guardare prima di allegarlo.
              </p>
            </>
          )}
          <div className="azioni">
            {choice && o && (
              <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
                Scansiona
              </button>
            )}
            <button
              type="button"
              className="pulsante"
              disabled={busy}
              onClick={() => void load(choice ?? remembered())}
            >
              Aggiorna l’elenco
            </button>
            <button
              type="button"
              className="pulsante pulsante-piatto"
              onClick={() => {
                setAsking(false);
                setError(null);
              }}
            >
              <Icon name="annulla" /> <span>Torna indietro</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="campo">
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            aria-describedby={`${ids}-aiuto`}
            onClick={open}
          >
            Scansiona con lo scanner
          </button>
          <p className="aiuto" id={`${ids}-aiuto`}>
            Lo scanner di un PC dello studio, con il programma per lo scanner: il documento arriva
            qui in un PDF, da guardare prima di allegarlo.
          </p>
        </div>
      )}
      <ErrorMessage error={error} />
    </div>
  );
}

/** L'ordine degli stati di una scansione: dopo uno stato non si torna a uno di prima. */
const SCAN_STEP: Record<DesktopScanView['stato'], number> = {
  attesa: 0,
  in_corso: 1,
  arrivata: 2,
  non_riuscita: 2,
  scaduta: 2,
  confermata: 3,
  scartata: 3,
};

/** Vero se la risposta dell'attesa è più vecchia dello stato già mostrato (D482). */
export function stepsBack(current: DesktopScanView, next: DesktopScanView): boolean {
  return SCAN_STEP[next.stato] < SCAN_STEP[current.stato];
}

/** Una scansione: da prendere, in corso, arrivata, non riuscita o scaduta. */
function ScannerCard({
  base,
  scan,
  pollMs,
  onDone,
  onRetry,
}: {
  base: string;
  scan: DesktopScanView;
  pollMs: number;
  onDone: (message: string) => void;
  onRetry: () => void;
}) {
  const [view, setView] = useState(scan);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  // Durante un'azione, e dopo che l'ha chiusa, le risposte dell'attesa non contano: una domanda
  // partita prima di «Annulla» e arrivata dopo non riporta la scheda in attesa.
  const acting = useRef(false);
  useEffect(() => setView(scan), [scan]);
  const waiting = view.stato === 'attesa' || view.stato === 'in_corso';

  // Mentre il programma prende la richiesta e scansiona, la pagina chiede lo stato ogni pochi
  // secondi: non è un accesso alla cartella. Un errore passeggero della rete non ferma l'attesa.
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    const timer = setInterval(() => {
      api<DesktopScanView>(`/api/scansioni-scanner/${view.id}`)
        .then((v) => {
          // Una domanda partita prima può rispondere dopo una più nuova: la sua risposta non
          // riporta indietro la scheda, e il nome che si sta scrivendo non si perde (D482).
          if (live && !acting.current) setView((current) => (stepsBack(current, v) ? current : v));
        })
        .catch(() => undefined);
    }, pollMs);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [view.id, waiting, pollMs]);

  /** Conferma o scarto; con `then`, al posto del messaggio (per «Riprova»). */
  async function act(
    path: 'conferma' | 'scarta',
    message: string,
    body?: object,
    then?: () => void,
  ) {
    acting.current = true;
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/scanner/${view.id}/${path}`, { method: 'POST', body: body ?? {} });
      setView({ ...view, stato: path === 'conferma' ? 'confermata' : 'scartata' });
      if (then) then();
      else onDone(message);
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
        from="dallo scanner"
        fileUrl={`${base}/scanner/${view.id}`}
        view={view}
        defaultName="Scansione dallo scanner.pdf"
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

  if (view.stato === 'non_riuscita' || view.stato === 'scaduta') {
    const reason = (view.errore?.messaggio ?? 'il programma non ha detto perché').replace(
      /\.$/,
      '',
    );
    const text =
      view.stato === 'non_riuscita'
        ? `La scansione con «${view.scanner}» non è riuscita: ${reason}.`
        : view.presaIl
          ? `Dallo scanner «${view.scanner}» non è arrivato niente in tempo.`
          : `Il programma su «${view.dispositivo}» non ha preso la richiesta: il PC è acceso e il programma aperto?`;
    return (
      <div className="scansione">
        <Notice kind="avviso">{text}</Notice>
        <div className="azioni">
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() => void act('scarta', '', undefined, onRetry)}
          >
            Riprova
          </button>
          <button
            type="button"
            className="pulsante pulsante-piatto"
            disabled={busy}
            onClick={() => void act('scarta', 'Scansione chiusa: non è stato allegato niente')}
          >
            <Icon name="annulla" /> <span>Chiudi</span>
          </button>
        </div>
        <ErrorMessage error={error} />
      </div>
    );
  }

  if (!waiting) return null;
  return (
    <div className="scansione">
      <p>
        {view.stato === 'attesa'
          ? `Richiesta mandata a «${view.dispositivo}», scanner «${view.scanner}»: il programma la prende entro le ${time(view.scade)}.`
          : `Lo scanner «${view.scanner}» di «${view.dispositivo}» sta scansionando: il documento arriva entro le ${time(view.scade)}.`}
      </p>
      <p role="status">
        {view.stato === 'attesa'
          ? 'In attesa del programma per lo scanner…'
          : 'Scansione in corso…'}
      </p>
      <div className="azioni">
        <button
          type="button"
          className="pulsante"
          disabled={busy}
          onClick={() =>
            void act('scarta', 'Scansione annullata: dallo scanner non arriva più niente')
          }
        >
          <Icon name="annulla" /> <span>Annulla</span>
        </button>
      </div>
      <ErrorMessage error={error} />
    </div>
  );
}
