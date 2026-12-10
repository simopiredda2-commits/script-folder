import { useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icon } from '../components/Icon';
import { PrintedRecordLinks } from '../components/PrintedRecordLinks';
import { api, ApiError, asApiError } from '../lib/api';
import { date, dateTime, studioToday, time } from '../lib/format';
import { useSession } from '../lib/session';
import { useApi } from '../lib/useApi';
import { AccessLogTable, type AccessRow } from './AccessLogPage';

interface Settings {
  segreteriaLeggeDiario: boolean;
  segreteriaLeggeRiepilogo: boolean;
  /** Le voci dell'allegato 2 che il titolare considera medicazioni avanzate (D237). */
  medicazioniAvanzate: string[];
}
type Flag = 'segreteriaLeggeDiario' | 'segreteriaLeggeRiepilogo';

/** Una voce del nomenclatore dei presidi del DPCM LEA (D218, D236). */
interface CatalogItem {
  codice: string;
  descrizione: string;
  allegato: string;
}

const SETTINGS: { key: Flag; name: string; explanation: string }[] = [
  {
    key: 'segreteriaLeggeRiepilogo',
    name: 'La segreteria legge il riepilogo clinico',
    explanation:
      'Problemi, allergie, esenzioni, piani terapeutici e parametri. Spento per difetto.',
  },
  {
    key: 'segreteriaLeggeDiario',
    name: 'La segreteria legge il diario clinico',
    explanation: 'Note di visita e cronologia clinica. Spento per difetto.',
  },
];

type GrantKind = 'substitution' | 'group_colleague';
interface Grant {
  id: string;
  medico: { id: string; nome: string };
  tipo: { codice: GrantKind; nome: string };
  /** Giorni dello studio, compresi. */
  dal: string;
  al: string;
  motivo: string;
  stato: { codice: 'attiva' | 'futura' | 'scaduta' | 'revocata'; nome: string };
  concessaDa: string;
  concessaIl: string;
  revocataIl: string | null;
  revocabile: boolean;
}
interface GrantableKind {
  codice: GrantKind;
  nome: string;
  spiegazione: string;
  medici: { id: string; nome: string; codiceRegionale: string | null }[];
  /** Perché non c'è nessuno da autorizzare, se è così. */
  nota: string | null;
}
interface Alert {
  tipo: string;
  nome: string;
  utente: { id: string; nome: string; studio: string | null; io: boolean };
  giorno: string;
  conteggio: number;
  cartelle: number;
  primo: string;
  ultimo: string;
  descrizione: string;
}
interface Alerts {
  periodo: { giorni: number; dal: string; al: string };
  regole: {
    codice: string;
    nome: string;
    stato: 'attiva' | 'da_completare' | 'non_valida';
    soglia: string | null;
  }[];
  daCompletare: string[];
  nonValide: string[];
  fonte: string;
  avvisi: Alert[];
}

const failure = (e: unknown) =>
  e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile');

/**
 * Le sezioni dell'Archivio, una alla volta come in Strumenti (D244): la sezione aperta sta
 * nell'indirizzo («?sezione=esportazione»).
 */
const SECTIONS = [
  { key: 'segreteria', label: 'Che cosa vede la segreteria' },
  { key: 'medicazioni', label: 'Medicazioni avanzate' },
  { key: 'esportazione', label: 'Esportazione completa' },
  { key: 'riepiloghi', label: 'Riepiloghi' },
  { key: 'prestazioni', label: 'Prestazioni aggiuntive' },
  { key: 'domicili', label: 'Accessi a domicilio' },
  { key: 'antinfluenzale', label: 'Vaccinazioni antinfluenzali' },
  { key: 'governo', label: 'Governo clinico' },
  { key: 'ricerche', label: 'Ricerca dei pazienti' },
  { key: 'siap', label: 'Contatti per il SIAP' },
  { key: 'infortuni', label: 'Certificati di infortunio' },
  { key: 'autorizzazioni', label: 'Autorizzazioni' },
  { key: 'avvisi', label: 'Avvisi sugli accessi' },
  { key: 'registro', label: 'Registro degli accessi' },
] as const;

/**
 * L'archivio del medico titolare (D84): che cosa vede la segreteria (D30), esportazione completa
 * in formato aperto (regola 4), autorizzazioni a sostituti e colleghi di gruppo e avvisi sugli
 * accessi anomali (tappa 14). Solo per chi è titolare di un archivio; ogni azione è registrata.
 */
export function ArchivePage() {
  const { state } = useSession();
  const [params, setParams] = useSearchParams();
  const open = SECTIONS.find((x) => x.key === params.get('sezione')) ?? SECTIONS[0];
  const own = state.status === 'ready' ? state.me.archivio : null;
  const settings = useApi<Settings>(own ? `/api/archivi/${own.id}/impostazioni` : null);
  const [error, setError] = useState<ApiError | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Con i file degli allegati o solo l'elenco, con le impronte (D380).
  const [files, setFiles] = useState<'con-file' | 'senza-file'>('con-file');
  const filesQuery = files === 'senza-file' ? '&allegati=senza-file' : '';
  // La casella cambia subito; se il servizio rifiuta, torna com'era (D84).
  const [local, setLocal] = useState<Settings | null>(null);
  const current = local ?? settings.data;

  if (!own) return <Navigate to="/" replace />;

  async function change(key: Flag, value: boolean, name: string) {
    setError(null);
    setSaved(null);
    setBusy(true);
    setLocal({ ...current!, [key]: value });
    try {
      await api(`/api/archivi/${own!.id}/impostazioni`, {
        method: 'PATCH',
        body: { [key]: value },
      });
      setSaved(`${name}: ${value ? 'acceso' : 'spento'}.`);
      settings.reload();
    } catch (e) {
      setLocal(null);
      setError(asApiError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Archivio" />
      <p>
        Archivio: <strong>{own.nome}</strong>. I dati sono tuoi: decidi che cosa vede la segreteria
        e puoi scaricarli tutti quando vuoi.
      </p>
      <div className="schede" role="group" aria-label="Sezioni dell’archivio">
        {SECTIONS.map((x) => (
          <button
            key={x.key}
            type="button"
            className="scheda"
            aria-pressed={open.key === x.key}
            onClick={() => setParams({ sezione: x.key }, { replace: true })}
          >
            {x.label}
          </button>
        ))}
      </div>
      {open.key === 'segreteria' && (
        <section className="riquadro" aria-labelledby="titolo-segreteria">
          <h2 id="titolo-segreteria">
            <Icon name="lucchetto" /> Che cosa vede la segreteria
          </h2>
          {settings.loading && !settings.data && <Loading what="impostazioni" />}
          <ErrorMessage error={settings.error ?? error} />
          {current && (
            <fieldset className="scelta" disabled={busy}>
              <legend className="visivamente-nascosto">Impostazioni della segreteria</legend>
              {SETTINGS.map((s) => (
                <div key={s.key} className="casella">
                  <input
                    type="checkbox"
                    id={`impostazione-${s.key}`}
                    checked={current[s.key]}
                    onChange={(e) => void change(s.key, e.target.checked, s.name)}
                  />
                  <label htmlFor={`impostazione-${s.key}`}>
                    <strong>{s.name}</strong> <span className="tenue">{s.explanation}</span>
                  </label>
                </div>
              ))}
            </fieldset>
          )}
          <p className="aiuto">
            I dati riservati restano sempre al medico. La segreteria prepara anagrafiche, agenda e
            bozze di ricette ripetute; firma e invio restano al medico.
          </p>
          {saved && <Notice kind="fatto">{saved}</Notice>}
        </section>
      )}

      {open.key === 'medicazioni' && settings.loading && !settings.data && (
        <Loading what="impostazioni" />
      )}
      {/* Le impostazioni che non si ricaricano si dicono anche qui, non solo nella segreteria. */}
      {open.key === 'medicazioni' && <ErrorMessage error={settings.error} />}
      {open.key === 'medicazioni' && settings.data && (
        <AdvancedDressings
          archiveId={own.id}
          codes={settings.data.medicazioniAvanzate ?? []}
          onSaved={() => settings.reload()}
        />
      )}

      {open.key === 'esportazione' && (
        <section className="riquadro" aria-labelledby="titolo-esportazione">
          <h2 id="titolo-esportazione">
            <Icon name="archivio" /> Esportazione completa
          </h2>
          <p>
            Tutti i dati dell&apos;archivio in formato aperto: pazienti, cartelle, terapie, ricette
            con i controlli, invii agli enti e registro degli accessi.
          </p>
          <fieldset className="scelta-allegati">
            <legend>Allegati</legend>
            <label>
              <input
                type="radio"
                name="allegati-esportazione"
                checked={files === 'con-file'}
                onChange={() => setFiles('con-file')}
              />{' '}
              Con i file degli allegati
            </label>
            <label>
              <input
                type="radio"
                name="allegati-esportazione"
                checked={files === 'senza-file'}
                onChange={() => setFiles('senza-file')}
              />{' '}
              Senza i file: solo l’elenco
            </label>
            <p className="aiuto">
              Senza i file l’esportazione è più leggera: restano l’elenco degli allegati e le loro
              impronte, e il file dice che i documenti non ci sono. Non ci sono nemmeno i file letti
              dai referti; restano i PDF del Profilo Sanitario Sintetico.
            </p>
          </fieldset>
          <ul className="elenco-azioni">
            <li>
              <a className="pulsante" href={`/api/esportazione?formato=json${filesQuery}`} download>
                <Icon name="archivio" /> <span>Scarica in JSON (un file)</span>
              </a>
            </li>
            <li>
              <a className="pulsante" href={`/api/esportazione?formato=csv${filesQuery}`} download>
                <Icon name="archivio" /> <span>Scarica in ZIP (CSV, JSON e file)</span>
              </a>
            </li>
          </ul>
          <p className="aiuto">
            Lo ZIP ha le tabelle in CSV, gli stessi dati in JSON e i file degli allegati nelle loro
            cartelle: è quello da usare per un archivio grande, perché si importa in un altro studio
            a qualsiasi dimensione. Il JSON in un file solo si importa fino a 400 MB.
          </p>
          <p className="aiuto">
            Ogni esportazione è registrata nel registro degli accessi. Ogni sezione del file ha la
            sua impronta SHA-256, per controllare che sia integro.
          </p>
          <h3>Cartelle stampate</h3>
          <p>
            La cartella di ogni paziente come documento, da leggere o da portare in un altro
            programma: un file per paziente, in uno ZIP. L’importazione delle cartelle stampate la
            rilegge. Non ha il registro degli accessi, i controlli delle ricette, gli invii agli
            enti e gli allegati: tutti i dati sono nell’esportazione completa.
          </p>
          <PrintedRecordLinks
            href={(formato) => `/api/esportazione/cartelle?formato=${formato}`}
            zip
          />
        </section>
      )}

      {open.key === 'riepiloghi' && (
        <section className="riquadro" aria-labelledby="titolo-riepiloghi">
          <h2 id="titolo-riepiloghi">
            <Icon name="storico" /> Riepiloghi
          </h2>
          <p>Visite e contatti, ricette e vaccinazioni per periodo, con l’esportazione in CSV.</p>
          <Link className="pulsante" to="/archivio/riepiloghi">
            <Icon name="storico" /> <span>Apri i riepiloghi</span>
          </Link>
        </section>
      )}

      {open.key === 'prestazioni' && (
        <section className="riquadro" aria-labelledby="titolo-ppip-archivio">
          <h2 id="titolo-ppip-archivio">
            <Icon name="firma" /> Prestazioni aggiuntive
          </h2>
          <p>
            La distinta del mese per l’ASL, con il CSV e l’invio (ACN, allegato 6): da mandare entro
            il 15 del mese dopo.
          </p>
          <Link className="pulsante" to="/archivio/prestazioni-aggiuntive">
            <Icon name="firma" /> <span>Apri la distinta</span>
          </Link>
        </section>
      )}
      {open.key === 'domicili' && (
        <section className="riquadro" aria-labelledby="titolo-domicili-archivio">
          <h2 id="titolo-domicili-archivio">
            <Icon name="firma" /> Accessi a domicilio
          </h2>
          <p>
            Gli accessi del mese per assistenza, con il numero degli accessi di ogni assistito e il
            CSV per il riepilogo (ACN, allegati 8 e 9): da mandare al Distretto entro il giorno 10
            del mese dopo.
          </p>
          <Link className="pulsante" to="/archivio/accessi-domiciliari">
            <Icon name="firma" /> <span>Apri il riepilogo</span>
          </Link>
        </section>
      )}
      {open.key === 'antinfluenzale' && (
        <section className="riquadro" aria-labelledby="titolo-antinfluenzale-archivio">
          <h2 id="titolo-antinfluenzale-archivio">
            <Icon name="firma" /> Vaccinazioni antinfluenzali
          </h2>
          <p>
            I vaccinati della stagione, con la data di nascita e la categoria scelta nella voce
            della vaccinazione, e il CSV per l’elenco che chiede l’accordo della regione.
          </p>
          <Link className="pulsante" to="/archivio/vaccinazioni-antinfluenzali">
            <Icon name="firma" /> <span>Apri l’elenco</span>
          </Link>
        </section>
      )}
      {open.key === 'governo' && (
        <section className="riquadro" aria-labelledby="titolo-governo-archivio">
          <h2 id="titolo-governo-archivio">
            <Icon name="elenco" /> Governo clinico
          </h2>
          <p>
            Gli indicatori dell’accordo della regione, della circolare antinfluenzale e della
            completezza della cartella, contati sugli assistiti in carico a una data: solo numeri,
            con il confronto con l’AFT se condividi i conteggi, e il CSV per l’ASL.
          </p>
          <Link className="pulsante" to="/archivio/governo-clinico">
            <Icon name="elenco" /> <span>Apri il governo clinico</span>
          </Link>
        </section>
      )}
      {open.key === 'ricerche' && (
        <section className="riquadro" aria-labelledby="titolo-ricerche-archivio">
          <h2 id="titolo-ricerche-archivio">
            <Icon name="cerca" /> Ricerca dei pazienti
          </h2>
          <p>
            I pazienti in carico che hanno i criteri scritti da te: età, sesso, problemi aperti,
            terapie, esenzioni e misure. Le ricerche si possono salvare; il programma non propone
            criteri già pronti. Ogni ricerca va nel registro degli accessi.
          </p>
          <Link className="pulsante" to="/archivio/ricerche">
            <Icon name="cerca" /> <span>Apri la ricerca dei pazienti</span>
          </Link>
        </section>
      )}
      {open.key === 'siap' && (
        <section className="riquadro" aria-labelledby="titolo-siap-archivio">
          <h2 id="titolo-siap-archivio">
            <Icon name="oggi" /> Contatti per il SIAP
          </h2>
          <p>
            Un contatto per paziente e giorno, proposto dagli atti tuoi: lo confermi, lo cambi o lo
            scarti. Al SIAP del Ministero andranno i contatti confermati.
          </p>
          <Link className="pulsante" to="/archivio/contatti-siap">
            <Icon name="oggi" /> <span>Apri i contatti</span>
          </Link>
        </section>
      )}
      {open.key === 'infortuni' && (
        <section className="riquadro" aria-labelledby="titolo-infortuni-archivio">
          <h2 id="titolo-infortuni-archivio">
            <Icon name="firma" /> Certificati di infortunio
          </h2>
          <p>
            I certificati di infortunio ancora da mandare all’INAIL, i file per l’«Invio tramite
            file» sul sito dell’INAIL e il numero dei certificati.
          </p>
          <Link className="pulsante" to="/archivio/infortuni">
            <Icon name="firma" /> <span>Apri i certificati da inviare</span>
          </Link>
        </section>
      )}
      {open.key === 'autorizzazioni' && <GrantsSection archiveId={own.id} />}
      {open.key === 'avvisi' && <AlertsSection archiveId={own.id} />}
      {open.key === 'registro' && <AccessLogSection archiveId={own.id} />}
    </>
  );
}

/**
 * Registro degli accessi alle cartelle dell'archivio (audit D259): chi ha aperto quale cartella,
 * quando, da dove e perché, consentito o negato. Lo legge il titolare; la lettura resta registrata.
 */
function AccessLogSection({ archiveId }: { archiveId: string }) {
  const log = useApi<{ registro: AccessRow[]; altri: boolean }>(
    `/api/archivi/${archiveId}/registro`,
  );
  return (
    <section className="riquadro" aria-labelledby="titolo-registro-archivio">
      <h2 id="titolo-registro-archivio">Registro degli accessi</h2>
      <p className="tenue">
        Ogni accesso alle cartelle dei pazienti dell’archivio, anche quelli negati. Il registro non
        si modifica; per un paziente solo, apri la sua cartella › Registro degli accessi.
      </p>
      {log.loading && !log.data && <Loading what="registro degli accessi" />}
      <ErrorMessage error={log.error} />
      {log.data && (
        <AccessLogTable
          rows={log.data.registro}
          more={log.data.altri}
          labelledBy="titolo-registro-archivio"
          withPatient
        />
      )}
    </section>
  );
}

/**
 * Autorizzazioni sull'archivio (tappa 14, D18, D21): il sostituto e i colleghi della medicina di
 * gruppo ci lavorano solo con un'autorizzazione del titolare, con periodo e motivo. Non si
 * cancellano: si revocano, e l'accesso si chiude subito.
 */
function GrantsSection({ archiveId }: { archiveId: string }) {
  const grants = useApi<{ autorizzazioni: Grant[] }>(`/api/archivi/${archiveId}/autorizzazioni`);
  const doctors = useApi<{ tipi: GrantableKind[] }>(
    `/api/archivi/${archiveId}/medici-autorizzabili`,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const list = grants.data?.autorizzazioni;

  async function revoke(g: Grant) {
    if (
      !window.confirm(
        `Revocare l’autorizzazione di ${g.medico.nome}? L’accesso all’archivio si chiude subito; l’autorizzazione resta nell’elenco come revocata.`,
      )
    )
      return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await api(`/api/archivi/${archiveId}/autorizzazioni/${g.id}/revoca`, {
        method: 'POST',
        body: {},
      });
      setDone(`Autorizzazione di ${g.medico.nome} revocata: l’accesso all’archivio è chiuso.`);
      grants.reload();
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="riquadro" aria-labelledby="titolo-autorizzazioni">
      <h2 id="titolo-autorizzazioni">
        <Icon name="lucchetto" /> Autorizzazioni sull’archivio
      </h2>
      <p>
        Il sostituto e i colleghi della medicina di gruppo lavorano sui tuoi pazienti solo con una
        tua autorizzazione, per il periodo indicato. Non esportano i dati, non leggono il registro
        degli accessi e non cambiano le impostazioni né le autorizzazioni. Un’autorizzazione non si
        cancella: si revoca, e l’accesso si chiude subito.
      </p>
      {grants.loading && !grants.data && <Loading what="dati delle autorizzazioni" />}
      <ErrorMessage error={grants.error ?? error} />
      {done && <Notice kind="fatto">{done}</Notice>}
      {list && list.length === 0 && <p className="tenue">Nessuna autorizzazione.</p>}
      {list && list.length > 0 && (
        <div className="tabella-scorrevole">
          <table className="tabella">
            <caption>Autorizzazioni date sull’archivio, prima le attive e le future</caption>
            <thead>
              <tr>
                <th scope="col">Medico</th>
                <th scope="col">Tipo</th>
                <th scope="col">Periodo</th>
                <th scope="col">Motivo</th>
                <th scope="col">Stato</th>
                <th scope="col">Azione</th>
              </tr>
            </thead>
            <tbody>
              {list.map((g) => (
                <tr key={g.id} className={g.revocabile ? undefined : 'riga-annullata'}>
                  <td>{g.medico.nome}</td>
                  <td>{g.tipo.nome}</td>
                  <td>
                    dal {date(g.dal)} al {date(g.al)}
                  </td>
                  <td>
                    {g.motivo}
                    <div className="aiuto">
                      Data da {g.concessaDa} il {dateTime(g.concessaIl)}
                    </div>
                  </td>
                  <td>
                    <span className={g.stato.codice === 'attiva' ? 'stato stato-sent' : 'stato'}>
                      {g.stato.nome}
                    </span>
                    {g.revocataIl && <div className="aiuto">il {dateTime(g.revocataIl)}</div>}
                  </td>
                  <td>
                    {g.revocabile ? (
                      <button
                        type="button"
                        className="pulsante"
                        disabled={busy}
                        onClick={() => void revoke(g)}
                      >
                        <Icon name="annulla" /> <span>Revoca</span>
                        <span className="visivamente-nascosto">
                          {` l’autorizzazione di ${g.medico.nome} dal ${date(g.dal)} al ${date(g.al)}`}
                        </span>
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ErrorMessage error={doctors.error} />
      {doctors.data && (
        <GrantForm
          archiveId={archiveId}
          kinds={doctors.data.tipi}
          onStart={() => setDone(null)}
          onDone={(message) => {
            setDone(message);
            grants.reload();
          }}
        />
      )}
    </section>
  );
}

function GrantForm({
  archiveId,
  kinds,
  onStart,
  onDone,
}: {
  archiveId: string;
  kinds: GrantableKind[];
  onStart: () => void;
  onDone: (message: string) => void;
}) {
  const today = studioToday();
  const [kind, setKind] = useState<GrantKind>(
    kinds.find((k) => k.medici.length > 0)?.codice ?? 'substitution',
  );
  const [doctor, setDoctor] = useState('');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const current = kinds.find((k) => k.codice === kind);
  const doctors = current?.medici ?? [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    onStart();
    try {
      const { autorizzazione: g } = await api<{ autorizzazione: Grant }>(
        `/api/archivi/${archiveId}/autorizzazioni`,
        {
          method: 'POST',
          body: { medico: doctor, tipo: kind, dal: from, al: to, motivo: reason },
        },
      );
      setDoctor('');
      setTo('');
      setReason('');
      onDone(
        `${g.tipo.nome}: autorizzazione data a ${g.medico.nome} dal ${date(g.dal)} al ${date(g.al)}, ${g.stato.nome.toLowerCase()}.`,
      );
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="modulo"
      onSubmit={(e) => void submit(e)}
      aria-labelledby="titolo-nuova-autorizzazione"
    >
      <h3 id="titolo-nuova-autorizzazione">Nuova autorizzazione</h3>
      <fieldset className="scelta-in-riga" disabled={busy}>
        <legend>Tipo</legend>
        {kinds.map((k) => (
          <div key={k.codice} className="casella">
            <input
              type="radio"
              id={`autorizzazione-tipo-${k.codice}`}
              name="autorizzazione-tipo"
              checked={kind === k.codice}
              onChange={() => {
                setKind(k.codice);
                setDoctor('');
              }}
            />
            <label htmlFor={`autorizzazione-tipo-${k.codice}`}>{k.nome}</label>
          </div>
        ))}
      </fieldset>
      {current && <p className="aiuto">{current.spiegazione}</p>}
      {current?.nota && <Notice kind="info">{current.nota}</Notice>}
      <fieldset disabled={busy || doctors.length === 0}>
        <legend className="visivamente-nascosto">Medico, periodo e motivo</legend>
        <div className="campo">
          <label htmlFor="autorizzazione-medico">Medico</label>
          <select
            id="autorizzazione-medico"
            required
            value={doctor}
            onChange={(e) => setDoctor(e.target.value)}
          >
            <option value="">Da scegliere</option>
            {doctors.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
                {m.codiceRegionale ? ` · codice regionale ${m.codiceRegionale}` : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="campi-in-riga">
          <div className="campo">
            <label htmlFor="autorizzazione-dal">Dal</label>
            <input
              id="autorizzazione-dal"
              type="date"
              required
              min={today}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              aria-describedby="autorizzazione-periodo-aiuto"
            />
          </div>
          <div className="campo">
            <label htmlFor="autorizzazione-al">Al (compreso)</label>
            <input
              id="autorizzazione-al"
              type="date"
              required
              min={from || today}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              aria-describedby="autorizzazione-periodo-aiuto"
            />
          </div>
        </div>
        <p className="aiuto" id="autorizzazione-periodo-aiuto">
          Giorni interi in ora italiana, dalla mezzanotte del primo alla fine dell’ultimo. Non si
          comincia nel passato.
        </p>
        <div className="campo">
          <label htmlFor="autorizzazione-motivo">Motivo</label>
          <input
            id="autorizzazione-motivo"
            required
            minLength={10}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Per esempio: ferie del titolare"
            aria-describedby="autorizzazione-motivo-aiuto"
          />
          <p className="aiuto" id="autorizzazione-motivo-aiuto">
            Almeno 10 caratteri. Resta con l’autorizzazione; nel registro vanno medico, tipo e
            periodo.
          </p>
        </div>
      </fieldset>
      <ErrorMessage error={error} />
      <div className="azioni">
        <button
          type="submit"
          className="pulsante pulsante-primario"
          disabled={busy || doctors.length === 0}
        >
          <Icon name="fatto" /> <span>Autorizza</span>
        </button>
      </div>
    </form>
  );
}

const PERIODS = [7, 30, 90] as const;

/**
 * Avvisi sugli accessi anomali alle cartelle dell'archivio (Garante, linee guida sul dossier
 * sanitario, par. 7, lett. c), calcolati dal registro degli accessi con le soglie dello studio.
 * Finché una soglia è vuota, quell'avviso è spento e lo si dice.
 */
function AlertsSection({ archiveId }: { archiveId: string }) {
  const [days, setDays] = useState<number>(30);
  const alerts = useApi<Alerts>(`/api/archivi/${archiveId}/avvisi-accessi?giorni=${days}`);
  const a = alerts.data;
  const active = a ? a.regole.filter((r) => r.stato === 'attiva') : [];

  return (
    <section className="riquadro" aria-labelledby="titolo-avvisi-accessi">
      <h2 id="titolo-avvisi-accessi">
        <Icon name="avviso" /> Avvisi sugli accessi anomali
      </h2>
      <p>
        Dal registro degli accessi alle cartelle di questo archivio: chi apre più cartelle diverse
        della soglia in un giorno, chi vi accede nella fascia oraria indicata, i colleghi dell’AFT
        con più consultazioni della soglia in un giorno. Contano anche gli accessi negati. Le soglie
        le imposta l’amministratore dello studio in Strumenti › Dati dello studio.
      </p>
      <div className="campo campo-stretto">
        <label htmlFor="avvisi-periodo">Periodo</label>
        <select id="avvisi-periodo" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {PERIODS.map((d) => (
            <option key={d} value={d}>
              Ultimi {d} giorni
            </option>
          ))}
        </select>
      </div>
      {alerts.loading && !a && <Loading what="dati degli avvisi" />}
      <ErrorMessage error={alerts.error} />
      {a && (
        <>
          {a.daCompletare.length > 0 && (
            <Notice kind="avviso">
              <p>
                <strong>Soglie da completare.</strong> Finché una soglia è vuota, quell’avviso è
                spento e non si calcola:
              </p>
              <ul>
                {a.daCompletare.map((n) => (
                  <li key={n}>{n}.</li>
                ))}
              </ul>
            </Notice>
          )}
          {a.nonValide.length > 0 && (
            <Notice kind="avviso">
              <p>
                <strong>Soglie non valide</strong>, quindi spente: vanno corrette in Strumenti ›
                Dati dello studio.
              </p>
              <ul>
                {a.nonValide.map((n) => (
                  <li key={n}>{n}.</li>
                ))}
              </ul>
            </Notice>
          )}
          {active.length > 0 && (
            <>
              <p>Avvisi accesi:</p>
              <ul>
                {active.map((r) => (
                  <li key={r.codice}>
                    {r.nome}: {r.soglia}.
                  </li>
                ))}
              </ul>
              {a.avvisi.length === 0 ? (
                <Notice kind="fatto">
                  Nessun accesso anomalo dal {date(a.periodo.dal)} al {date(a.periodo.al)}.
                </Notice>
              ) : (
                <div className="tabella-scorrevole">
                  <table className="tabella">
                    <caption>
                      Accessi anomali dal {date(a.periodo.dal)} al {date(a.periodo.al)}, dai giorni
                      più recenti
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Giorno</th>
                        <th scope="col">Utente</th>
                        <th scope="col">Avviso</th>
                        <th scope="col">Che cosa</th>
                        <th scope="col">Ore</th>
                      </tr>
                    </thead>
                    <tbody>
                      {a.avvisi.map((x) => (
                        <tr key={`${x.tipo}-${x.utente.id}-${x.giorno}`}>
                          <td>{date(x.giorno)}</td>
                          <td>
                            {x.utente.nome}
                            {x.utente.io ? ' (tu)' : ''}
                            {x.utente.studio && <div className="aiuto">{x.utente.studio}</div>}
                          </td>
                          <td>
                            <Icon name="avviso" size={18} /> {x.nome}
                          </td>
                          <td>{x.descrizione}</td>
                          <td>
                            {time(x.primo) === time(x.ultimo)
                              ? `alle ${time(x.primo)}`
                              : `dalle ${time(x.primo)} alle ${time(x.ultimo)}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
          <p className="aiuto">Fonte: {a.fonte}.</p>
        </>
      )}
    </section>
  );
}

/**
 * Le medicazioni avanzate le sceglie il medico titolare per il suo archivio (D237), fra le voci del
 * gruppo 04.49 dell'allegato 2 del DPCM LEA. Per quelle vale la regola dello specialista (D123):
 * nella scheda dei presidi stanno nella categoria «Medicazioni avanzate».
 */
function AdvancedDressings({
  archiveId,
  codes,
  onSaved,
}: {
  archiveId: string;
  codes: string[];
  onSaved: () => void;
}) {
  const catalog = useApi<{ presidi: CatalogItem[] }>('/api/presidi/nomenclatore');
  // La scelta in corso: null finché non si tocca una casella; dopo il salvataggio, l'elenco salvato
  // come lo rende il servizio, senza aspettare che le impostazioni si ricarichino.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const current = picked ?? new Set(codes);
  const items = (catalog.data?.presidi ?? []).filter(
    (i) => i.allegato === '2' && i.codice.startsWith('04.49.'),
  );
  // Le voci scelte che il nomenclatore in uso non ha più (una versione nuova le ha tolte o
  // corrette): restano finché il titolare non le toglie, e qui si vedono per poterlo fare (D239).
  const known = new Set(items.map((i) => i.codice));
  const stale = catalog.data
    ? [...new Set([...codes, ...current])].filter((c) => !known.has(c)).sort()
    : [];

  const toggle = (code: string, on: boolean) => {
    const next = new Set(current);
    if (on) next.add(code);
    else next.delete(code);
    setPicked(next);
    setChanged(true);
    setSaved(null);
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const res = await api<{ medicazioniAvanzate: string[] }>(
        `/api/archivi/${archiveId}/impostazioni`,
        { method: 'PATCH', body: { medicazioniAvanzate: [...current] } },
      );
      setPicked(new Set(res.medicazioniAvanzate));
      setChanged(false);
      setSaved(
        res.medicazioniAvanzate.length
          ? `Medicazioni avanzate salvate: ${res.medicazioniAvanzate.length}.`
          : 'Nessuna medicazione avanzata: le voci restano fra i dispositivi monouso.',
      );
      onSaved();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="riquadro" aria-labelledby="titolo-medicazioni-avanzate">
      <h2 id="titolo-medicazioni-avanzate">
        <Icon name="terapia" /> Medicazioni avanzate
      </h2>
      <p>
        Scegli quali medicazioni del nomenclatore (allegato 2 del DPCM LEA, gruppo 04.49) consideri
        avanzate. Per quelle vale la regola dello specialista: la prima prescrizione è sua, poi il
        medico di famiglia le prescrive per al massimo 6 mesi. Nella scheda dei presidi stanno nella
        categoria «Medicazioni avanzate».
      </p>
      {catalog.loading && !catalog.data && <Loading what="nomenclatore dei presidi" />}
      <ErrorMessage error={catalog.error} />
      {catalog.data && items.length === 0 && (
        <p className="tenue">
          Il nomenclatore dell’allegato 2 non è ancora in uso: la sua trascrizione aspetta il
          controllo.
        </p>
      )}
      {(items.length > 0 || stale.length > 0) && (
        <form onSubmit={(e) => void save(e)}>
          <fieldset className="scelta" disabled={busy}>
            <legend className="visivamente-nascosto">Medicazioni avanzate del nomenclatore</legend>
            {items.map((i) => (
              <div key={i.codice} className="casella">
                <input
                  type="checkbox"
                  id={`avanzata-${i.codice}`}
                  checked={current.has(i.codice)}
                  onChange={(e) => toggle(i.codice, e.target.checked)}
                />
                <label htmlFor={`avanzata-${i.codice}`}>
                  {i.descrizione} <span className="codice">{i.codice}</span>
                </label>
              </div>
            ))}
            {stale.map((code) => (
              <div key={code} className="casella">
                <input
                  type="checkbox"
                  id={`avanzata-${code}`}
                  checked={current.has(code)}
                  onChange={(e) => toggle(code, e.target.checked)}
                />
                <label htmlFor={`avanzata-${code}`}>
                  <span className="codice">{code}</span>{' '}
                  <span className="tenue">
                    non è più nel nomenclatore in uso: resta fra le medicazioni avanzate finché non
                    la togli
                  </span>
                </label>
              </div>
            ))}
          </fieldset>
          <button type="submit" className="pulsante" disabled={busy || !changed}>
            <Icon name="fatto" /> <span>Salva le medicazioni avanzate</span>
          </button>
        </form>
      )}
      <ErrorMessage error={error} />
      {saved && <Notice kind="fatto">{saved}</Notice>}
    </section>
  );
}
