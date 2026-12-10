import { useState, type FormEvent, type ReactNode } from 'react';
import { ErrorMessage, Loading, Notice } from '../../components/common';
import { Icon } from '../../components/Icon';
import { api, ApiError } from '../../lib/api';
import { useApi } from '../../lib/useApi';

interface Range {
  min: number;
  max: number;
}
interface StudioView {
  dati: {
    nome: string;
    tipo: string;
    regione: string | null;
    indirizzo: string | null;
    cap: string | null;
    comune: string | null;
    provincia: string | null;
    telefono: string | null;
    email: string | null;
    pec: string | null;
  };
  tipi: { codice: string; nome: string }[];
  indirizzoCompleto: string | null;
  /** Codice e tipo della struttura per il SIAP (D289), con i tipi dalle specifiche del Ministero. */
  struttura: {
    codice: string | null;
    tipo: string;
    tipi: { codice: string; nome: string; codiceMinistero: number }[];
  };
  /**
   * Il pacchetto della regione dello studio (D292): che cosa dà e dove sta, e le parti che mancano,
   * per le quali valgono solo le parti nazionali.
   */
  pacchettoRegionale?: {
    regione: { codice: string; nome: string } | null;
    pacchetto: { chiave: string; nome: string } | null;
    parti: { parte: string; nome: string; cosa: string; nelPacchetto: boolean }[];
    mancano: { parte: string; nome: string }[];
  };
  intestazione: string[];
  sicurezza: {
    minutiInattivita: number | null;
    /** Password sbagliate prima del blocco del conto: la soglia alta (D188). */
    tentativiFalliti: number | null;
    codiciSbagliati: number | null;
    minutiBlocco: number | null;
  };
  invii: { secondiAttesa: number; avviso: string | null; indicazione?: string | null };
  avvisi: {
    cartelleAlGiorno: number | null;
    fasciaDalle: number | null;
    fasciaAlle: number | null;
    consultazioniAftAlGiorno: number | null;
    daCompletare: string[];
    fonte: string;
  };
  /** I giorni di preavviso delle scadenze in Oggi (D314); assente da un servizio di prima. */
  scadenze?: {
    giorniPresidi: number | null;
    giorniEsenzioni: number | null;
    daCompletare: string[];
  };
  /** I moduli che lo studio compila (D434); assente da un servizio di prima. */
  moduli?: {
    schedaDiMorte: boolean;
    /** La proposta dei codici ICD-9-CM (D446); assente da un servizio di prima. */
    propostaCodici?: boolean;
    /** «Cerca nelle fonti» (D460); assente da un servizio di prima. */
    ricercaFonti?: boolean;
    schede: { daConsegnare: number; consegnate: number };
  };
  daCompletare: string[];
  limiti: {
    idleLockMinutes: Range;
    maxFailedLogins: Range;
    maxFailedCodes: Range;
    failedLoginLockMinutes: Range;
    sendTimeoutSeconds: Range;
    alertDailyRecords: Range;
    alertAftDaily: Range;
    warningDays?: Range;
    headerLines: number;
    headerLineLength: number;
  };
  puoModificare: boolean;
  puoModificareIntestazione: boolean;
}

type Fields = {
  nome: string;
  tipo: string;
  regione: string;
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
  telefono: string;
  email: string;
  pec: string;
  codiceStruttura: string;
  tipoStruttura: string;
  intestazione: string;
  minutiInattivita: string;
  tentativiFalliti: string;
  codiciSbagliati: string;
  minutiBlocco: string;
  secondiAttesa: string;
  cartelleAlGiorno: string;
  fasciaDalle: string;
  fasciaAlle: string;
  consultazioniAftAlGiorno: string;
  giorniPresidi: string;
  giorniEsenzioni: string;
  schedaDiMorte: boolean;
  propostaCodici: boolean;
  ricercaFonti: boolean;
};

/** I campi scritti: tutti tranne le caselle. */
type TextField = Exclude<keyof Fields, 'schedaDiMorte' | 'propostaCodici' | 'ricercaFonti'>;

const str = (v: string | number | null) => (v == null ? '' : String(v));

function initial(d: StudioView): Fields {
  return {
    nome: d.dati.nome,
    tipo: d.dati.tipo,
    regione: str(d.dati.regione),
    indirizzo: str(d.dati.indirizzo),
    cap: str(d.dati.cap),
    comune: str(d.dati.comune),
    provincia: str(d.dati.provincia),
    telefono: str(d.dati.telefono),
    email: str(d.dati.email),
    pec: str(d.dati.pec),
    codiceStruttura: str(d.struttura.codice),
    tipoStruttura: d.struttura.tipo,
    intestazione: d.intestazione.join('\n'),
    minutiInattivita: str(d.sicurezza.minutiInattivita),
    tentativiFalliti: str(d.sicurezza.tentativiFalliti),
    codiciSbagliati: str(d.sicurezza.codiciSbagliati),
    minutiBlocco: str(d.sicurezza.minutiBlocco),
    secondiAttesa: str(d.invii.secondiAttesa),
    cartelleAlGiorno: str(d.avvisi.cartelleAlGiorno),
    fasciaDalle: str(d.avvisi.fasciaDalle),
    fasciaAlle: str(d.avvisi.fasciaAlle),
    consultazioniAftAlGiorno: str(d.avvisi.consultazioniAftAlGiorno),
    giorniPresidi: str(d.scadenze?.giorniPresidi ?? null),
    giorniEsenzioni: str(d.scadenze?.giorniEsenzioni ?? null),
    schedaDiMorte: d.moduli?.schedaDiMorte ?? false,
    propostaCodici: d.moduli?.propostaCodici ?? false,
    ricercaFonti: d.moduli?.ricercaFonti ?? false,
  };
}

/** Vuoto vuol dire «nessun valore». */
const number = (v: string) => (v.trim() === '' ? null : Number(v));
const text = (v: string) => (v.trim() === '' ? null : v.trim());

const HOURS = Array.from({ length: 24 }, (_, h) => h);

const failure = (e: unknown) =>
  e instanceof ApiError ? e : new ApiError(0, 'Servizio non raggiungibile');

/** L'errore del servizio con l'elenco dei problemi da correggere, se c'è. */
function Problems({ error }: { error: ApiError | null }) {
  if (!error) return null;
  const list = (error.details as { problemi?: unknown } | undefined)?.problemi;
  if (!Array.isArray(list) || list.length < 2) return <ErrorMessage error={error} />;
  return (
    <div className="messaggio messaggio-errore" role="alert">
      <Icon name="avviso" />
      <div>
        <p>Da correggere:</p>
        <ul>
          {list.map((p) => (
            <li key={String(p)}>{String(p)}.</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * Dati e impostazioni dello studio (tappa 14): dati, intestazione dei documenti, sicurezza
 * dell'accesso, tempo di attesa degli invii, soglie degli avvisi sugli accessi anomali. Li vede ogni
 * utente dello studio; li cambia l'amministratore. Senza la regione nessuna ricetta SSN parte
 * (D95): l'avviso sta in cima, ben visibile.
 */
export function StudioSection() {
  const current = useApi<StudioView>('/api/studio');
  // Il messaggio sta fuori dal modulo, che si rifà con i dati salvati.
  const [saved, setSaved] = useState(false);
  if (current.loading && !current.data) return <Loading what="dati dello studio" />;
  if (!current.data) return <ErrorMessage error={current.error} />;
  return (
    <>
      <StudioForm
        key={JSON.stringify(current.data)}
        data={current.data}
        onSaving={() => setSaved(false)}
        onSaved={() => {
          setSaved(true);
          current.reload();
        }}
      />
      {saved && <Notice kind="fatto">Dati e impostazioni dello studio salvati.</Notice>}
    </>
  );
}

function StudioForm({
  data,
  onSaving,
  onSaved,
}: {
  data: StudioView;
  onSaving: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState(() => initial(data));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const readOnly = !data.puoModificare;
  const headerReadOnly = !data.puoModificareIntestazione;
  const canSave = data.puoModificare || data.puoModificareIntestazione;
  const set = (k: TextField, v: string) => setF((x) => ({ ...x, [k]: v }));
  const l = data.limiti;
  const otherGaps = data.daCompletare.filter((g) => !g.startsWith('Regione'));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    onSaving();
    try {
      await api('/api/studio', {
        method: 'PUT',
        body: {
          ...(data.puoModificare
            ? {
                dati: {
                  nome: f.nome.trim(),
                  tipo: f.tipo,
                  regione: text(f.regione),
                  indirizzo: text(f.indirizzo),
                  cap: text(f.cap),
                  comune: text(f.comune),
                  provincia: text(f.provincia),
                  telefono: text(f.telefono),
                  email: text(f.email),
                  pec: text(f.pec),
                },
                struttura: {
                  codice: text(f.codiceStruttura),
                  tipo: f.tipoStruttura,
                },
                sicurezza: {
                  minutiInattivita: number(f.minutiInattivita),
                  tentativiFalliti: number(f.tentativiFalliti),
                  codiciSbagliati: number(f.codiciSbagliati),
                  minutiBlocco: number(f.minutiBlocco),
                },
                invii: { secondiAttesa: number(f.secondiAttesa) },
                avvisi: {
                  cartelleAlGiorno: number(f.cartelleAlGiorno),
                  fasciaDalle: number(f.fasciaDalle),
                  fasciaAlle: number(f.fasciaAlle),
                  consultazioniAftAlGiorno: number(f.consultazioniAftAlGiorno),
                },
                ...(data.scadenze
                  ? {
                      scadenze: {
                        giorniPresidi: number(f.giorniPresidi),
                        giorniEsenzioni: number(f.giorniEsenzioni),
                      },
                    }
                  : {}),
                ...(data.moduli
                  ? {
                      moduli: {
                        schedaDiMorte: f.schedaDiMorte,
                        ...(data.moduli.propostaCodici === undefined
                          ? {}
                          : { propostaCodici: f.propostaCodici }),
                        ...(data.moduli.ricercaFonti === undefined
                          ? {}
                          : { ricercaFonti: f.ricercaFonti }),
                      },
                    }
                  : {}),
              }
            : {}),
          ...(data.puoModificareIntestazione
            ? {
                intestazione: f.intestazione
                  .split('\n')
                  .map((r) => r.trim())
                  .filter(Boolean),
              }
            : {}),
        },
      });
      onSaved();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }

  /** Un campo di testo con etichetta e, se serve, l'aiuto collegato. */
  const input = (
    k: TextField,
    label: string,
    props: {
      help?: ReactNode;
      type?: 'text' | 'tel' | 'email' | 'number';
      required?: boolean;
      maxLength?: number;
      pattern?: string;
      inputMode?: 'numeric' | 'text';
      range?: Range;
      narrow?: boolean;
      code?: boolean;
      autoComplete?: string;
    } = {},
  ) => (
    <div className={props.narrow ? 'campo campo-stretto' : 'campo'}>
      <label htmlFor={`studio-${k}`}>{label}</label>
      <input
        id={`studio-${k}`}
        type={props.type ?? 'text'}
        className={props.code ? 'codice' : undefined}
        readOnly={readOnly}
        required={props.required}
        maxLength={props.maxLength}
        pattern={props.pattern}
        inputMode={props.inputMode}
        min={props.range?.min}
        max={props.range?.max}
        step={props.range ? 1 : undefined}
        autoComplete={props.autoComplete ?? 'off'}
        aria-describedby={props.help ? `studio-${k}-aiuto` : undefined}
        value={f[k]}
        onChange={(e) => set(k, e.target.value)}
      />
      {props.help && (
        <p className="aiuto" id={`studio-${k}-aiuto`}>
          {props.help}
        </p>
      )}
    </div>
  );
  const hour = (k: 'fasciaDalle' | 'fasciaAlle', label: string) => (
    <div className="campo campo-stretto">
      <label htmlFor={`studio-${k}`}>{label}</label>
      <select
        id={`studio-${k}`}
        disabled={readOnly}
        aria-describedby="studio-fascia-aiuto"
        value={f[k]}
        onChange={(e) => set(k, e.target.value)}
      >
        <option value="">Nessuna</option>
        {HOURS.map((h) => (
          <option key={h} value={String(h)}>
            {String(h).padStart(2, '0')}:00
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <form className="riquadro" onSubmit={(e) => void submit(e)} aria-labelledby="titolo-studio">
      <h2 id="titolo-studio">
        <Icon name="strumenti" /> Dati e impostazioni dello studio
      </h2>
      {!data.dati.regione && (
        <Notice kind="errore">
          <p>
            <strong>Manca la regione dello studio: nessuna ricetta SSN si può inviare.</strong> Va
            nell’intestazione del promemoria della ricetta (DM 2/11/2011, allegato 2, campo 1).
          </p>
          <p>
            {readOnly
              ? 'La inserisce l’amministratore dello studio.'
              : 'Scrivila qui sotto, in «Dati dello studio», e salva.'}
          </p>
        </Notice>
      )}
      {otherGaps.length > 0 && (
        <Notice kind="avviso">
          <p>Da completare:</p>
          <ul>
            {otherGaps.map((g) => (
              <li key={g}>{g}.</li>
            ))}
          </ul>
        </Notice>
      )}
      {readOnly && (
        <Notice kind="info">
          I dati e le impostazioni dello studio li cambia l’amministratore dello studio.
        </Notice>
      )}

      <fieldset disabled={busy}>
        <legend>Dati dello studio</legend>
        <div className="campi-in-riga">
          {input('nome', 'Nome dello studio', { required: true, maxLength: 200 })}
          <div className="campo">
            <label htmlFor="studio-tipo">Tipo di studio</label>
            <select
              id="studio-tipo"
              disabled={readOnly}
              value={f.tipo}
              onChange={(e) => set('tipo', e.target.value)}
            >
              {data.tipi.map((t) => (
                <option key={t.codice} value={t.codice}>
                  {t.nome}
                </option>
              ))}
            </select>
          </div>
          {input('regione', 'Regione', {
            required: true,
            maxLength: 60,
            help: 'Solo il nome della regione: sul promemoria della ricetta SSN va dopo «REGIONE».',
          })}
        </div>
        <div className="campi-in-riga">
          {input('indirizzo', 'Indirizzo (via e numero civico)', {
            maxLength: 100,
            autoComplete: 'street-address',
          })}
          {input('cap', 'CAP', {
            narrow: true,
            maxLength: 5,
            pattern: '[0-9]{5}',
            inputMode: 'numeric',
            code: true,
          })}
          {input('comune', 'Comune', { maxLength: 100 })}
          {input('provincia', 'Provincia', {
            narrow: true,
            maxLength: 2,
            pattern: '[A-Za-z]{2}',
            code: true,
            help: 'La sigla di 2 lettere.',
          })}
        </div>
        {data.indirizzoCompleto && (
          <p className="aiuto">
            Indirizzo completo: <strong>{data.indirizzoCompleto}</strong>.
          </p>
        )}
        <div className="campi-in-riga">
          {input('telefono', 'Telefono', { type: 'tel', maxLength: 30 })}
          {input('email', 'Email', { type: 'email', maxLength: 254 })}
          {input('pec', 'PEC', { type: 'email', maxLength: 254 })}
        </div>
      </fieldset>

      <fieldset disabled={busy}>
        <legend>Struttura per il SIAP</legend>
        <div className="campi-in-riga">
          {input('codiceStruttura', 'Codice della struttura (STS.11)', {
            narrow: true,
            maxLength: 6,
            pattern: '[A-Za-z0-9]{6}',
            code: true,
            help: 'Sei lettere o cifre, come lo dà la Regione o l’ASL. Nel periodo transitorio, per uno studio di medicina generale, «MM» e un numero progressivo (specifiche funzionali del SIAP, allegato 3).',
          })}
          <div className="campo">
            <label htmlFor="studio-tipoStruttura">Tipo di struttura</label>
            <select
              id="studio-tipoStruttura"
              disabled={readOnly}
              aria-describedby="studio-tipoStruttura-aiuto"
              value={f.tipoStruttura}
              onChange={(e) => set('tipoStruttura', e.target.value)}
            >
              {data.struttura.tipi.map((t) => (
                <option key={t.codice} value={t.codice}>
                  {t.nome}
                </option>
              ))}
            </select>
            <p className="aiuto" id="studio-tipoStruttura-aiuto">
              Dove lavora il medico, nel tracciato dell’organizzazione del SIAP: lo studio, oppure
              la sede unica dell’AFT o dell’UCCP, o la Casa della Comunità.
            </p>
          </div>
        </div>
      </fieldset>

      {data.pacchettoRegionale && <RegionalPackageBox p={data.pacchettoRegionale} />}

      <fieldset disabled={busy}>
        <legend>Intestazione dei documenti</legend>
        <div className="campo">
          <label htmlFor="studio-intestazione">Intestazione dello studio</label>
          <textarea
            id="studio-intestazione"
            rows={4}
            readOnly={headerReadOnly}
            aria-describedby="studio-intestazione-aiuto"
            value={f.intestazione}
            onChange={(e) => set('intestazione', e.target.value)}
          />
          <p className="aiuto" id="studio-intestazione-aiuto">
            Al massimo {l.headerLines} righe di {l.headerLineLength} caratteri; la prima si stampa
            in neretto. Vale nei certificati dei medici che non hanno scritto un’intestazione loro
            nell’impaginazione dei modelli.
          </p>
        </div>
      </fieldset>

      <fieldset disabled={busy}>
        <legend>Sicurezza dell’accesso</legend>
        <div className="campi-in-riga">
          {input('minutiInattivita', 'Minuti di inattività prima del blocco', {
            type: 'number',
            required: true,
            range: l.idleLockMinutes,
            help: `Dopo questi minuti senza attività la sessione si blocca. Da ${l.idleLockMinutes.min} a ${l.idleLockMinutes.max}.`,
          })}
          {input('tentativiFalliti', 'Password sbagliate prima del blocco del conto', {
            type: 'number',
            required: true,
            range: l.maxFailedLogins,
            help: `Le sbaglia anche chi conosce solo il nome utente: prima del blocco, dopo le prime password sbagliate, la postazione o l’indirizzo da cui arrivano aspettano. Da ${l.maxFailedLogins.min} a ${l.maxFailedLogins.max}.`,
          })}
          {input('codiciSbagliati', 'Codici sbagliati prima del blocco del conto', {
            type: 'number',
            required: true,
            range: l.maxFailedCodes,
            help: `Codici a 6 cifre sbagliati all’accesso o allo sblocco, e password attuale sbagliata nel cambio: li sbaglia solo chi ha già la password o una sessione. Da ${l.maxFailedCodes.min} a ${l.maxFailedCodes.max}.`,
          })}
          {input('minutiBlocco', 'Durata del blocco (minuti)', {
            type: 'number',
            required: true,
            range: l.failedLoginLockMinutes,
            help: `Da ${l.failedLoginLockMinutes.min} a ${l.failedLoginLockMinutes.max} minuti.`,
          })}
        </div>
      </fieldset>

      <fieldset disabled={busy}>
        <legend>Invii</legend>
        {input('secondiAttesa', 'Tempo massimo di attesa (secondi)', {
          type: 'number',
          required: true,
          range: l.sendTimeoutSeconds,
          help: `Quanto si aspetta la risposta del servizio della regione, del Sistema TS e dell’INPS: oltre, l’esito dell’invio è incerto e va controllato prima di rifarlo.${data.invii.indicazione ? ` ${data.invii.indicazione}.` : ''} Da ${l.sendTimeoutSeconds.min} a ${l.sendTimeoutSeconds.max}.`,
        })}
        {data.invii.avviso && <Notice kind="avviso">{data.invii.avviso}.</Notice>}
      </fieldset>

      <fieldset disabled={busy}>
        <legend>Avvisi sugli accessi anomali</legend>
        {data.avvisi.daCompletare.length > 0 ? (
          <Notice kind="avviso">
            <p>
              <strong>Finché una soglia è vuota, quell’avviso è spento.</strong> Le soglie sono da
              completare:
            </p>
            <ul>
              {data.avvisi.daCompletare.map((g) => (
                <li key={g}>{g}.</li>
              ))}
            </ul>
          </Notice>
        ) : (
          <Notice kind="fatto">Tutte le soglie sono impostate: gli avvisi sono accesi.</Notice>
        )}
        <div className="campi-in-riga">
          {input('cartelleAlGiorno', 'Cartelle diverse aperte da un utente in un giorno', {
            type: 'number',
            range: l.alertDailyRecords,
            help: 'Oltre questo numero parte un avviso. Vuoto: avviso spento.',
          })}
          {input('consultazioniAftAlGiorno', 'Consultazioni dell’AFT di un collega in un giorno', {
            type: 'number',
            range: l.alertAftDaily,
            help: 'Oltre questo numero parte un avviso. Vuoto: avviso spento.',
          })}
        </div>
        <fieldset>
          <legend>Fascia oraria degli accessi</legend>
          <div className="campi-in-riga">
            {hour('fasciaDalle', 'Dalle ore')}
            {hour('fasciaAlle', 'Alle ore')}
          </div>
        </fieldset>
        <p className="aiuto" id="studio-fascia-aiuto">
          Un accesso in questa fascia fa partire un avviso. Se l’ora d’inizio è più grande di quella
          di fine, la fascia comprende la mezzanotte. Vuote tutte e due: avviso spento.
        </p>
        <p className="aiuto">Fonte: {data.avvisi.fonte}.</p>
      </fieldset>

      {data.scadenze && l.warningDays && (
        <fieldset disabled={busy}>
          <legend>Scadenze in Oggi</legend>
          {data.scadenze.daCompletare.length > 0 && (
            <Notice kind="avviso">
              <p>
                <strong>I giorni di preavviso sono da completare.</strong> Finché sono vuoti:
              </p>
              <ul>
                {data.scadenze.daCompletare.map((g) => (
                  <li key={g}>{g}.</li>
                ))}
              </ul>
            </Notice>
          )}
          <div className="campi-in-riga">
            {input('giorniPresidi', 'Giorni di preavviso dei presidi', {
              type: 'number',
              range: l.warningDays,
              help: `In Oggi i presidi in corso che finiscono entro questi giorni, oltre a quelli già finiti da rinnovare. Da ${l.warningDays.min} a ${l.warningDays.max}; vuoto: solo quelli finiti.`,
            })}
            {input('giorniEsenzioni', 'Giorni di preavviso delle esenzioni', {
              type: 'number',
              range: l.warningDays,
              help: `In Oggi le esenzioni che finiscono entro questi giorni, se non sono già rinnovate. Da ${l.warningDays.min} a ${l.warningDays.max}; vuoto: nessuna.`,
            })}
          </div>
        </fieldset>
      )}

      {data.moduli && (
        <fieldset disabled={busy}>
          <legend>Moduli dello studio</legend>
          <div className="casella">
            <input
              id="studio-scheda-di-morte"
              type="checkbox"
              checked={f.schedaDiMorte}
              disabled={readOnly}
              onChange={(e) => setF((x) => ({ ...x, schedaDiMorte: e.target.checked }))}
              aria-describedby="studio-scheda-di-morte-aiuto"
            />
            <label htmlFor="studio-scheda-di-morte">
              Lo studio compila la scheda di morte dell’ISTAT
            </label>
          </div>
          <p className="aiuto" id="studio-scheda-di-morte-aiuto">
            La compilano solo alcuni medici. Accesa, la scheda è fra i «Certificati e moduli» della
            cartella e in Oggi ci sono le schede da consegnare al comune. Spenta, le schede già
            consegnate restano nell’archivio e nell’esportazione; non si spegne finché ci sono
            schede da consegnare.
            {(data.moduli.schede.daConsegnare > 0 || data.moduli.schede.consegnate > 0) &&
              ` Nello studio: ${data.moduli.schede.daConsegnare} da consegnare, ${data.moduli.schede.consegnate} consegnate.`}
          </p>
        </fieldset>
      )}

      {data.moduli?.propostaCodici !== undefined && (
        <fieldset disabled={busy}>
          <legend>Proposte automatiche</legend>
          <div className="casella">
            <input
              id="studio-proposta-codici"
              type="checkbox"
              checked={f.propostaCodici}
              disabled={readOnly}
              onChange={(e) => setF((x) => ({ ...x, propostaCodici: e.target.checked }))}
              aria-describedby="studio-proposta-codici-aiuto"
            />
            <label htmlFor="studio-proposta-codici">
              Proposta dei codici ICD-9-CM dalle parole del medico
            </label>
          </div>
          <p className="aiuto" id="studio-proposta-codici-aiuto">
            Spenta per difetto. Accesa, nel diario e nei problemi il medico può chiedere i codici
            del catalogo ICD-9-CM per le diagnosi che ha scritto, e sceglie lui se usarli: il
            programma non aggiunge niente da solo. Il testo non esce dal programma; ogni richiesta
            resta nel registro degli accessi.
          </p>
        </fieldset>
      )}

      {data.moduli?.ricercaFonti !== undefined && (
        <fieldset disabled={busy}>
          <legend>Ricerca nelle fonti</legend>
          <div className="casella">
            <input
              id="studio-ricerca-fonti"
              type="checkbox"
              checked={f.ricercaFonti}
              disabled={readOnly}
              onChange={(e) => setF((x) => ({ ...x, ricercaFonti: e.target.checked }))}
              aria-describedby="studio-ricerca-fonti-aiuto"
            />
            <label htmlFor="studio-ricerca-fonti">
              «Cerca nelle fonti» in Farmaci e prestazioni
            </label>
          </div>
          <p className="aiuto" id="studio-ricerca-fonti-aiuto">
            Spenta per difetto. Accesa, chi lavora nello studio può cercare le parole di una domanda
            negli atti ufficiali e nelle schede del programma, nelle schede tecniche dell’AIFA e
            nelle linee guida dell’Istituto Superiore di Sanità: il programma mostra i passi e i
            collegamenti, non scrive consigli. La domanda non esce dal programma e non va nel
            registro degli accessi, dove resta ogni ricerca con le fonti e le versioni.
          </p>
        </fieldset>
      )}

      {canSave && (
        <div className="azioni">
          <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
            <Icon name="fatto" /> <span>Salva i dati dello studio</span>
          </button>
        </div>
      )}
      <Problems error={error} />
    </form>
  );
}

/**
 * Il pacchetto regionale della regione dello studio (D292), in sola lettura: la regione viene dal
 * campo «Regione» dei dati dello studio. Per le parti che mancano valgono le parti nazionali.
 */
function RegionalPackageBox({ p }: { p: NonNullable<StudioView['pacchettoRegionale']> }) {
  return (
    <section className="riquadro" aria-labelledby="titolo-pacchetto-regionale">
      <h3 id="titolo-pacchetto-regionale">Pacchetto regionale</h3>
      {!p.regione ? (
        <p>
          La regione dello studio non è scritta, o non è una regione dell’elenco del Ministero: il
          programma usa solo le parti nazionali.
        </p>
      ) : !p.pacchetto ? (
        <p>
          Per la regione {p.regione.nome} non c’è ancora un pacchetto: il programma usa solo le
          parti nazionali. Si scrive quando c’è l’elenco di che cosa serve dalla Regione.
        </p>
      ) : (
        <>
          <p>
            Regione {p.regione.nome}: il programma usa il pacchetto «{p.pacchetto.nome}».
          </p>
          <ul className="elenco-semplice">
            {p.parti.map((x) => (
              <li key={x.parte}>
                <strong>{x.nome}</strong>: {x.cosa}
                {!x.nelPacchetto && <span className="tenue"> (nel programma, da spostare)</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {p.mancano.length > 0 && (
        <>
          <h4>Senza pacchetto regionale: valgono le parti nazionali</h4>
          <ul className="elenco-semplice">
            {p.mancano.map((x) => (
              <li key={x.parte}>{x.nome}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
