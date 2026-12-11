import {
  APPOINTMENT_DURATIONS,
  APPOINTMENT_STATUS_LABEL,
  DEFAULT_APPOINTMENT_DURATION,
} from '@mmg/domain/agenda';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  ConfirmQuestion,
  ErrorMessage,
  Loading,
  PageHeader,
  ResultNotice,
} from '../components/common';
import { Icon } from '../components/Icon';
import { PatientPicker, type PickedPatient } from '../components/PatientPicker';
import { api, ApiError, asApiError, query } from '../lib/api';
import { ageText, APPOINTMENT_KIND, longDate, time } from '../lib/format';
import { useApi } from '../lib/useApi';

type Kind = 'office' | 'home' | 'televisit';
type Status = keyof typeof APPOINTMENT_STATUS_LABEL;

interface Appointment {
  id: string;
  inizio: string;
  fine: string;
  tipo: Kind;
  stato: Status;
  note: string | null;
  motivoAnnullamento: string | null;
  paziente: { id: string; nome: string; cognome: string; dataNascita: string } | null;
  altroArchivio: boolean;
  /** Vuoto se l'ha prenotato il paziente nell'app dello studio (D451). */
  prenotatoDa: string | null;
  prenotatoIl: string;
  cambiatoDa: string | null;
  cambiatoIl: string | null;
  richiestaId: string | null;
  /** Nel calendario dell'app dello studio (D451). */
  app?: boolean;
}

interface AgendaDay {
  giorno: string;
  oggi: string;
  medico: { id: string; nome: string } | null;
  medici: { id: string; nome: string }[];
  appuntamenti: Appointment[];
  /** Il calendario dell'app, con il collegamento acceso: se non si è riletto, perché. */
  app?: { errore: string | null } | null;
}

interface Overlap {
  id: string;
  inizio: string;
  fine: string;
  paziente: string | null;
}

/** La prenotazione che arriva da una richiesta del paziente (D440), senza nomi nell'indirizzo. */
export interface BookingHandoff {
  paziente: PickedPatient;
  richiestaId: string;
}

const plusDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const minutesBetween = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 60_000);

/** Gli appuntamenti con cui l'orario si sovrappone, dai dettagli della risposta 409. */
function overlapsOf(e: unknown): Overlap[] | null {
  if (!(e instanceof ApiError) || e.status !== 409) return null;
  const d = e.details as { sovrapposti?: Overlap[] } | undefined;
  return d?.sovrapposti?.length ? d.sovrapposti : null;
}

function OverlapList({ overlaps }: { overlaps: Overlap[] }) {
  return (
    <ul>
      {overlaps.map((o) => (
        <li key={o.id}>
          {time(o.inizio)}–{time(o.fine)} {o.paziente ?? 'impegno o paziente di un altro archivio'}
        </li>
      ))}
    </ul>
  );
}

function DurationField({
  id,
  value,
  onChange,
  extra,
}: {
  id: string;
  value: number;
  onChange: (n: number) => void;
  /** Una durata che non è fra quelle proposte, come quella di un appuntamento importato. */
  extra?: number;
}) {
  const options = [...APPOINTMENT_DURATIONS] as number[];
  if (extra && !options.includes(extra)) options.push(extra);
  return (
    <div className="campo">
      <label htmlFor={id}>Durata</label>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options
          .sort((a, b) => a - b)
          .map((n) => (
            <option key={n} value={n}>
              {n} minuti
            </option>
          ))}
      </select>
    </div>
  );
}

function KindField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: Kind;
  onChange: (k: Kind) => void;
}) {
  return (
    <div className="campo">
      <label htmlFor={id}>Tipo</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as Kind)}>
        {(Object.keys(APPOINTMENT_KIND) as Kind[]).map((k) => (
          <option key={k} value={k}>
            {APPOINTMENT_KIND[k]}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Prenota (D440): un paziente o un impegno del medico; sull'orario occupato chiede conferma. */
function BookingForm({
  day,
  handoff,
  onBooked,
}: {
  day: AgendaDay;
  handoff: BookingHandoff | null;
  onBooked: (text: string) => void;
}) {
  const navigate = useNavigate();
  const [patient, setPatient] = useState<PickedPatient | null>(handoff?.paziente ?? null);
  const [withoutPatient, setWithoutPatient] = useState(false);
  const [date, setDate] = useState(day.giorno);
  const [at, setAt] = useState('');
  const [duration, setDuration] = useState<number>(DEFAULT_APPOINTMENT_DURATION);
  const [kind, setKind] = useState<Kind>('office');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [overlaps, setOverlaps] = useState<Overlap[] | null>(null);
  const doctor = day.medico!;

  async function send(confirmed: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api('/api/agenda', {
        method: 'POST',
        body: {
          medicoId: doctor.id,
          pazienteId: withoutPatient ? null : patient!.id,
          giorno: date,
          ora: at,
          durata: duration,
          tipo: kind,
          note: note.trim() || null,
          ...(confirmed ? { sovrapponi: true } : {}),
          ...(handoff && !withoutPatient && patient?.id === handoff.paziente.id
            ? { richiestaId: handoff.richiestaId }
            : {}),
        },
      });
      const who = withoutPatient ? 'Impegno' : `${patient!.cognome} ${patient!.nome}`;
      setOverlaps(null);
      setPatient(null);
      setAt('');
      setNote('');
      // La richiesta è fatta: la pagina non la ripropone.
      if (handoff)
        void navigate(`/agenda${query({ giorno: date, medico: doctor.id })}`, {
          replace: true,
          state: null,
        });
      onBooked(`${who}: prenotato ${longDate(date).toLowerCase()} alle ${at}.`);
    } catch (e) {
      const found = overlapsOf(e);
      if (found) setOverlaps(found);
      else setError(asApiError(e));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void send(false);
  }

  return (
    <section aria-labelledby="titolo-prenota" className="riquadro">
      <h2 id="titolo-prenota">
        <Icon name="aggiungi" /> Prenota per {doctor.nome}
      </h2>
      {handoff && (
        <p className="aiuto">
          Dalla richiesta del paziente: prenotata, la richiesta diventa «Trattata» con il giorno e
          l’ora.
        </p>
      )}
      <form className="modulo" onSubmit={submit}>
        <div className="casella">
          <input
            id="prenota-senza-paziente"
            type="checkbox"
            checked={withoutPatient}
            onChange={(e) => setWithoutPatient(e.target.checked)}
          />
          <label htmlFor="prenota-senza-paziente">Senza paziente: un impegno del medico</label>
        </div>
        {!withoutPatient && (
          <PatientPicker id="prenota-paziente" value={patient} onChange={setPatient} />
        )}
        <div className="campi-in-riga">
          <div className="campo">
            <label htmlFor="prenota-giorno">Giorno</label>
            <input
              id="prenota-giorno"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="campo">
            <label htmlFor="prenota-ora">Ora</label>
            <input
              id="prenota-ora"
              type="time"
              required
              step={300}
              value={at}
              onChange={(e) => setAt(e.target.value)}
            />
          </div>
          <DurationField id="prenota-durata" value={duration} onChange={setDuration} />
          <KindField id="prenota-tipo" value={kind} onChange={setKind} />
        </div>
        <div className="campo">
          <label htmlFor="prenota-nota">
            {withoutPatient ? 'Nota: l’impegno (obbligatoria)' : 'Nota (facoltativa)'}
          </label>
          <input
            id="prenota-nota"
            value={note}
            maxLength={500}
            required={withoutPatient}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        {overlaps ? (
          <ConfirmQuestion
            label="Orario già occupato"
            yes="Sì, prenota lo stesso"
            busy={busy}
            onYes={() => void send(true)}
            onBack={() => setOverlaps(null)}
          >
            L’orario si sovrappone ad altri appuntamenti di {doctor.nome}:
            <OverlapList overlaps={overlaps} />
          </ConfirmQuestion>
        ) : (
          <div className="azioni">
            <button
              type="submit"
              className="pulsante pulsante-primario"
              disabled={busy || (!withoutPatient && !patient)}
            >
              <Icon name="fatto" /> <span>Prenota</span>
            </button>
          </div>
        )}
        <ErrorMessage error={error} focus />
      </form>
    </section>
  );
}

/** Sposta o cambia un appuntamento prenotato (D440). */
function MoveForm({
  a,
  day,
  onDone,
  onBack,
}: {
  a: Appointment;
  day: AgendaDay;
  onDone: (text: string) => void;
  onBack: () => void;
}) {
  const current = minutesBetween(a.inizio, a.fine);
  const [doctorId, setDoctorId] = useState(day.medico!.id);
  const [date, setDate] = useState(day.giorno);
  const [at, setAt] = useState(time(a.inizio));
  const [duration, setDuration] = useState(current);
  const [kind, setKind] = useState<Kind>(a.tipo);
  const [note, setNote] = useState(a.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [overlaps, setOverlaps] = useState<Overlap[] | null>(null);
  const p = `sposta-${a.id}`;

  async function send(confirmed: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/agenda/${a.id}/modifica`, {
        method: 'POST',
        body: {
          medicoId: doctorId,
          giorno: date,
          ora: at,
          durata: duration,
          tipo: kind,
          note: note.trim() || null,
          ...(confirmed ? { sovrapponi: true } : {}),
        },
      });
      onDone(`Appuntamento spostato: ${longDate(date).toLowerCase()} alle ${at}.`);
    } catch (e) {
      const found = overlapsOf(e);
      if (found) setOverlaps(found);
      else setError(asApiError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="modulo sposta-appuntamento"
      aria-label="Sposta l’appuntamento"
      onSubmit={(e) => {
        e.preventDefault();
        void send(false);
      }}
    >
      <div className="campi-in-riga">
        {day.medici.length > 1 && (
          <div className="campo">
            <label htmlFor={`${p}-medico`}>Medico</label>
            <select
              id={`${p}-medico`}
              value={doctorId}
              onChange={(e) => setDoctorId(e.target.value)}
            >
              {day.medici.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nome}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="campo">
          <label htmlFor={`${p}-giorno`}>Giorno</label>
          <input
            id={`${p}-giorno`}
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="campo">
          <label htmlFor={`${p}-ora`}>Ora</label>
          <input
            id={`${p}-ora`}
            type="time"
            required
            step={300}
            value={at}
            onChange={(e) => setAt(e.target.value)}
          />
        </div>
        <DurationField id={`${p}-durata`} value={duration} onChange={setDuration} extra={current} />
        <KindField id={`${p}-tipo`} value={kind} onChange={setKind} />
      </div>
      <div className="campo">
        <label htmlFor={`${p}-nota`}>{a.paziente ? 'Nota (facoltativa)' : 'Nota: l’impegno'}</label>
        <input
          id={`${p}-nota`}
          value={note}
          maxLength={500}
          required={!a.paziente}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {overlaps ? (
        <ConfirmQuestion
          label="Orario già occupato"
          yes="Sì, sposta lo stesso"
          busy={busy}
          onYes={() => void send(true)}
          onBack={() => setOverlaps(null)}
        >
          L’orario si sovrappone ad altri appuntamenti del medico:
          <OverlapList overlaps={overlaps} />
        </ConfirmQuestion>
      ) : (
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
            <Icon name="fatto" /> <span>Sposta</span>
          </button>
          <button type="button" className="pulsante" disabled={busy} onClick={onBack}>
            <Icon name="annulla" /> <span>Torna indietro</span>
          </button>
        </div>
      )}
      <ErrorMessage error={error} focus />
    </form>
  );
}

/** Una riga della giornata: chi, quando, lo stato e le azioni (D440). */
function AppointmentRow({
  a,
  day,
  onChanged,
}: {
  a: Appointment;
  day: AgendaDay;
  onChanged: (text: string) => void;
}) {
  const [open, setOpen] = useState<'sposta' | 'annulla' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [overlaps, setOverlaps] = useState<Overlap[] | null>(null);
  const who = a.paziente
    ? `${a.paziente.cognome} ${a.paziente.nome}`
    : a.altroArchivio
      ? 'Paziente di un altro archivio'
      : 'Impegno';
  const started = Date.parse(a.inizio) <= Date.now();

  async function setStatus(stato: Status, extra: object = {}, done = '') {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/agenda/${a.id}/stato`, { method: 'POST', body: { stato, ...extra } });
      setOpen(null);
      setOverlaps(null);
      onChanged(
        done || `${who}, ${time(a.inizio)}: ${APPOINTMENT_STATUS_LABEL[stato].toLowerCase()}.`,
      );
    } catch (e) {
      const found = overlapsOf(e);
      if (found) setOverlaps(found);
      else setError(asApiError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={a.stato === 'booked' ? 'agenda-voce' : 'agenda-voce agenda-chiusa'}>
      <span className="agenda-ora">
        {time(a.inizio)}
        <span className="agenda-fine">–{time(a.fine)}</span>
      </span>
      <span className="agenda-chi">
        {a.paziente ? (
          <Link to={`/pazienti/${a.paziente.id}`}>{who}</Link>
        ) : (
          <span className="agenda-impegno">{who}</span>
        )}
        {a.paziente && <span className="tenue"> · {ageText(a.paziente.dataNascita)}</span>}
        {a.note && <span className="agenda-nota">{a.note}</span>}
        {a.stato !== 'booked' && (
          <span className="agenda-nota">
            <strong>{APPOINTMENT_STATUS_LABEL[a.stato]}</strong>
            {a.motivoAnnullamento && `: ${a.motivoAnnullamento}`}
          </span>
        )}
        <span className="agenda-nota">
          {a.prenotatoDa ? `Prenotato da ${a.prenotatoDa}` : 'Prenotato nell’app dello studio'}
          {a.app && a.prenotatoDa && ', anche nell’app'}
          {a.cambiatoDa && `, cambiato da ${a.cambiatoDa}`}
          {a.richiestaId && ', su richiesta del paziente'}
        </span>
      </span>
      <span className="etichetta">{APPOINTMENT_KIND[a.tipo] ?? a.tipo}</span>
      {!a.altroArchivio && (
        <div className="agenda-azioni agenda-azioni-riga">
          {a.stato === 'booked' ? (
            <>
              <button
                type="button"
                className="pulsante"
                aria-expanded={open === 'sposta'}
                onClick={() => setOpen(open === 'sposta' ? null : 'sposta')}
              >
                <Icon name="ripeti" /> <span>Sposta</span>
              </button>
              {started && (
                <button
                  type="button"
                  className="pulsante"
                  disabled={busy}
                  onClick={() => void setStatus('done')}
                >
                  <Icon name="fatto" /> <span>Fatto</span>
                </button>
              )}
              {started && a.paziente && (
                <button
                  type="button"
                  className="pulsante"
                  disabled={busy}
                  onClick={() => void setStatus('no_show')}
                >
                  <Icon name="avviso" /> <span>Non si è presentato</span>
                </button>
              )}
              <button
                type="button"
                className="pulsante"
                aria-expanded={open === 'annulla'}
                onClick={() => setOpen(open === 'annulla' ? null : 'annulla')}
              >
                <Icon name="annulla" /> <span>Annulla l’appuntamento</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              className="pulsante"
              disabled={busy}
              onClick={() =>
                void setStatus('booked', {}, `${who}, ${time(a.inizio)}: di nuovo prenotato.`)
              }
            >
              <Icon name="ripeti" /> <span>Riporta a prenotato</span>
            </button>
          )}
        </div>
      )}
      {open === 'sposta' && (
        <MoveForm
          a={a}
          day={day}
          onBack={() => setOpen(null)}
          onDone={(text) => {
            setOpen(null);
            onChanged(text);
          }}
        />
      )}
      {open === 'annulla' && (
        <form
          className="modulo sposta-appuntamento"
          aria-label="Annulla l’appuntamento"
          onSubmit={(e) => {
            e.preventDefault();
            void setStatus('cancelled', { motivo: reason.trim() || null });
          }}
        >
          <div className="campo">
            <label htmlFor={`motivo-${a.id}`}>Motivo (facoltativo)</label>
            <input
              id={`motivo-${a.id}`}
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="azioni">
            <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
              <Icon name="fatto" /> <span>Sì, annulla l’appuntamento</span>
            </button>
            <button
              type="button"
              className="pulsante"
              disabled={busy}
              onClick={() => setOpen(null)}
            >
              <Icon name="annulla" /> <span>Torna indietro</span>
            </button>
          </div>
        </form>
      )}
      {overlaps && (
        <div className="sposta-appuntamento">
          <ConfirmQuestion
            label="Orario già occupato"
            yes="Sì, riporta a prenotato"
            busy={busy}
            onYes={() =>
              void setStatus(
                'booked',
                { sovrapponi: true },
                `${who}, ${time(a.inizio)}: di nuovo prenotato.`,
              )
            }
            onBack={() => setOverlaps(null)}
          >
            L’orario intanto è stato preso:
            <OverlapList overlaps={overlaps} />
          </ConfirmQuestion>
        </div>
      )}
      {error && (
        <div className="sposta-appuntamento">
          <ErrorMessage error={error} focus />
        </div>
      )}
    </li>
  );
}

/**
 * Agenda (requisiti, «Agenda»; D440): la giornata di un medico, con visite in studio, domicili e
 * televisite. La segreteria prenota per i medici dello studio; il medico vede la sua giornata e
 * apre la cartella dall'appuntamento.
 */
export function AgendaPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const handoff = (location.state as { prenota?: BookingHandoff } | null)?.prenota ?? null;
  const giorno = params.get('giorno') ?? undefined;
  const medico = params.get('medico') ?? undefined;
  const day = useApi<AgendaDay>(`/api/agenda${query({ giorno, medico })}`);
  const [done, setDone] = useState<string | null>(null);

  if (day.error && !day.data)
    return (
      <>
        <PageHeader title="Agenda" />
        <ErrorMessage error={day.error} />
      </>
    );
  if (!day.data) return <Loading what="appuntamenti" />;
  const d = day.data;
  const go = (date: string, doctor = d.medico?.id) => {
    setDone(null);
    // La prenotazione da una richiesta resta anche cambiando giorno o medico.
    setParams(query({ giorno: date, medico: doctor }).replace(/^\?/, ''), {
      state: handoff ? { prenota: handoff } : null,
    });
  };
  const changed = (text: string) => {
    setDone(text);
    day.reload();
  };
  const booked = d.appuntamenti.filter((a) => a.stato === 'booked').length;

  return (
    <>
      <PageHeader
        title="Agenda"
        actions={
          <Link to="/richieste" className="pulsante">
            <Icon name="elenco" /> <span>Richieste dei pazienti</span>
          </Link>
        }
      />
      <p className="sottotitolo">
        {longDate(d.giorno)}
        {d.giorno === d.oggi && ' (oggi)'}
        {d.medico && ` · ${d.medico.nome}`}
      </p>
      {d.app?.errore && (
        <p className="tenue" role="status">
          Calendario dell’app non riletto: {d.app.errore}. Gli appuntamenti sono quelli dell’ultima
          lettura.
        </p>
      )}
      <div className="giorno-agenda" role="group" aria-label="Giorno e medico">
        <button type="button" className="pulsante" onClick={() => go(plusDays(d.giorno, -1))}>
          <Icon name="indietro" /> <span>Giorno prima</span>
        </button>
        <button
          type="button"
          className="pulsante"
          disabled={d.giorno === d.oggi}
          onClick={() => go(d.oggi)}
        >
          <span>Oggi</span>
        </button>
        <button type="button" className="pulsante" onClick={() => go(plusDays(d.giorno, 1))}>
          <span>Giorno dopo</span> <Icon name="apri" />
        </button>
        <div className="campo">
          <label htmlFor="agenda-giorno">Vai al giorno</label>
          <input
            id="agenda-giorno"
            type="date"
            data-guida="agenda-giorno"
            value={d.giorno}
            onChange={(e) => e.target.value && go(e.target.value)}
          />
        </div>
        {d.medici.length > 1 && (
          <div className="campo">
            <label htmlFor="agenda-medico">Medico</label>
            <select
              id="agenda-medico"
              value={d.medico?.id ?? ''}
              onChange={(e) => go(d.giorno, e.target.value)}
            >
              {d.medici.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nome}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {done && <ResultNotice>{done}</ResultNotice>}
      {!d.medico ? (
        <p>Nello studio non c’è un medico attivo con un’agenda.</p>
      ) : (
        <div className="griglia-oggi">
          <section
            aria-labelledby="titolo-giornata"
            className="riquadro"
            data-guida="agenda-appuntamenti"
          >
            <h2 id="titolo-giornata">
              <Icon name="agenda" /> Appuntamenti{' '}
              <span className="tenue">
                ({booked} {booked === 1 ? 'prenotato' : 'prenotati'})
              </span>
            </h2>
            {d.appuntamenti.length === 0 ? (
              <p>Nessun appuntamento in questo giorno.</p>
            ) : (
              <ol className="agenda">
                {d.appuntamenti.map((a) => (
                  <AppointmentRow
                    key={`${a.id}-${a.stato}-${a.inizio}`}
                    a={a}
                    day={d}
                    onChanged={changed}
                  />
                ))}
              </ol>
            )}
          </section>
          <BookingForm
            key={`${d.giorno}-${d.medico.id}-${handoff?.richiestaId ?? ''}`}
            day={d}
            handoff={handoff}
            onBooked={changed}
          />
        </div>
      )}
    </>
  );
}
