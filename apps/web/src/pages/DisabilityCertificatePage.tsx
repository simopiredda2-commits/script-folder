import {
  DISABILITY_ASSESSMENT_LABELS,
  DISABILITY_ASSESSMENTS,
  DISABILITY_ASSOCIATIONS,
  DISABILITY_CERTIFICATE_KIND_LABELS,
  DISABILITY_CERTIFICATE_KINDS,
  DISABILITY_DECLARATION_LABELS,
  DISABILITY_DECLARATIONS,
  DISABILITY_DOMICILE_KIND_LABELS,
  DISABILITY_DOMICILE_KINDS,
  DISABILITY_ICD9_MAX,
  DISABILITY_REPRESENTATIVE_ROLE_LABELS,
  DISABILITY_REPRESENTATIVE_ROLES,
  DISABILITY_SENDING_DOCUMENT_ROLE_LABELS,
  DISABILITY_SENDING_DOCUMENT_ROLES,
  DISABILITY_SENDING_DOCUMENT_TYPES,
  DISABILITY_TEXT_MAX,
  emptyPreReform,
  INPS_DISABILITY_SERVICE_URL,
  isElderly,
  isMinor,
  oldProcedure,
  PRE_REFORM_DECLARATIONS,
  type DisabilityAssociation,
  type DisabilityCertificateInput,
  type DisabilityProcedure,
  type DisabilityRepresentativeRole,
  type DisabilitySendingDocumentRole,
} from '@mmg/domain/disability-certificate';
import { instantOfRomeInput, romeInput } from '@mmg/domain/infectious-disease';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { readAttachment } from '../components/Attachments';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { Icd9Codes } from '../components/Icd9Codes';
import { Icon } from '../components/Icon';
import { IssueList, Section, Text, YesNo } from '../components/InailForm';
import { useBand } from '../components/PatientLayout';
import { api, ApiError } from '../lib/api';
import {
  bodyOf,
  emptyAddress,
  emptyRepresentative,
  isPdf,
  problemsOf,
  type DisabilityCertificate,
  type DisabilityCertificateList,
  type DocumentationGroup,
  type PatientAttachment,
  type ProblemCode,
} from '../lib/disability-certificate';
import { date, dateTime, studioToday } from '../lib/format';
import { useSession } from '../lib/session';
import { usePersistentState } from '../lib/storage';
import { useApi } from '../lib/useApi';
import { PreReformSections } from './DisabilityCertificatePreReform';
import type { WorkInjuryIssue } from '../lib/work-injury';
import type { Patient, Summary } from './RecordPage';

const LONG = DISABILITY_TEXT_MAX;
const unreachable = () => new ApiError(0, 'Servizio non raggiungibile');
const kB = (bytes: number) => `${Math.ceil(bytes / 1024)} kB`;

/** Le voci di una scelta multipla, nell'ordine del servizio dell'INPS. */
function toggled<T extends string>(chosen: readonly T[], v: T, on: boolean, order: readonly T[]) {
  return order.filter((x) => (x === v ? on : chosen.includes(x)));
}

/**
 * Certificati medici introduttivi del paziente per l'INPS (D427; D.Lgs. 62/2024, art. 8): il
 * medico scrive il certificato con i dati proposti dalla cartella, il programma lo controlla con i
 * campi del servizio dell'INPS e dice la documentazione del DM 94/2025; il medico lo invia dal
 * servizio dell'INPS e qui registra il numero.
 */
export function DisabilityCertificatePage() {
  const { id = '' } = useParams();
  const { isDoctor, state } = useSession();
  const me = state.status === 'ready' ? state.me.id : null;
  const record = useApi<{ paziente: Patient; riepilogo?: Summary | null }>(`/api/pazienti/${id}`);
  useBand(record.data?.paziente, record.data?.riepilogo);
  const list = useApi<DisabilityCertificateList>(
    isDoctor ? `/api/pazienti/${id}/certificati-introduttivi` : null,
  );
  const [openId, setOpenId] = usePersistentState<string | null>(
    `certificato-introduttivo-aperto-${id}`,
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const name = record.data
    ? `${record.data.paziente.firstName} ${record.data.paziente.lastName}`
    : 'Paziente';
  const header = (
    <PageHeader
      title="Certificati medici introduttivi"
      trail={
        <>
          <Link to="/pazienti">Pazienti</Link> <span aria-hidden="true">/</span>{' '}
          <Link to={`/pazienti/${id}`}>{name}</Link> <span aria-hidden="true">/</span>{' '}
          <span>Certificato introduttivo</span>
        </>
      }
    />
  );
  if (!isDoctor)
    return (
      <>
        {header}
        <Notice kind="info">
          Il certificato medico introduttivo contiene la diagnosi: lo scrive e lo invia all’INPS il
          medico.
        </Notice>
      </>
    );
  if (list.loading && !list.data) return <Loading what="certificati introduttivi" />;
  if (!list.data) return <ErrorMessage error={list.error} />;
  const { certificati, allegati } = list.data;
  const open = certificati.find((c) => c.id === openId && c.modificabile && c.medicoId === me);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const c = await api<DisabilityCertificate>(`/api/pazienti/${id}/certificati-introduttivi`, {
        method: 'POST',
      });
      setOpenId(c.id);
      list.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e : unreachable());
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {header}
      <p className="aiuto">
        Il certificato medico introduttivo avvia il procedimento per il riconoscimento della
        condizione di disabilità (D.Lgs. 3 maggio 2024, n. 62, art. 8). Il medico lo scrive qui, con
        i dati proposti dalla cartella, e lo invia dal servizio online dell’INPS con le sue
        credenziali: il programma non lo manda. La scheda riporta i dati nell’ordine dei passaggi
        del servizio; dopo l’invio, qui si registra il numero che l’INPS dà.
      </p>
      {open ? (
        <DisabilityCertificateForm
          key={open.id}
          certificate={open}
          attachments={allegati}
          problems={list.data.problemi}
          onSaved={list.reload}
          onClose={() => {
            setOpenId(null);
            list.reload();
          }}
        />
      ) : (
        <div className="azioni">
          <button
            type="button"
            className="pulsante pulsante-primario"
            disabled={busy}
            onClick={() => void create()}
          >
            <Icon name="aggiungi" /> <span>Nuovo certificato</span>
          </button>
        </div>
      )}
      <ErrorMessage error={error} focus />
      <section aria-labelledby="titolo-certificati-introduttivi" className="riquadro">
        <h2 id="titolo-certificati-introduttivi">Certificati</h2>
        {certificati.length === 0 ? (
          <p className="tenue">Nessun certificato medico introduttivo.</p>
        ) : (
          <ul className="elenco-certificati">
            {certificati.map((c) => (
              <DisabilityCertificateCard
                key={c.id}
                r={c}
                mine={c.medicoId === me}
                editing={c.id === open?.id}
                onEdit={() => setOpenId(c.id)}
                onOpen={setOpenId}
                onChange={list.reload}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** La documentazione del DM 94/2025 per i codici salvati, divisa fra i punti 2.1 e 2.2. */
function Documentation({ groups }: { groups: DocumentationGroup[] }) {
  return (
    <>
      {groups.map((g) => (
        <div key={g.pathology} className="riquadro-interno">
          <h4>
            {g.pathology} ({g.codes.join(', ')})
          </h4>
          {(
            [
              ['2.1', 'Da allegare (punto 2.1)'],
              ['2.2', 'Da allegare se disponibile (punto 2.2)'],
            ] as const
          ).map(([part, title]) => {
            const entries = g.entries.filter((e) => e.part === part);
            return entries.length ? (
              <div key={part}>
                <p>
                  <strong>{title}</strong>
                </p>
                <ul className="elenco-semplice">
                  {entries.map((e) => (
                    <li key={e.position} style={{ marginInlineStart: `${e.level * 1.25}rem` }}>
                      {e.item}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null;
          })}
        </div>
      ))}
    </>
  );
}

/**
 * Il modulo del certificato, a passaggi come il servizio dell'INPS: anagrafica, rappresentante
 * legale, diagnosi, certificazione del medico, documentazione sanitaria. Le modifiche non salvate
 * restano nella memoria della scheda (come la ricetta, D68).
 */
function DisabilityCertificateForm({
  certificate,
  attachments,
  problems,
  onSaved,
  onClose,
}: {
  certificate: DisabilityCertificate;
  attachments: PatientAttachment[];
  problems: ProblemCode[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [stored, setC, resetC] = usePersistentState<DisabilityCertificateInput>(
    `bozza-introduttivo-${certificate.id}`,
    certificate.certificato,
  );
  // Una bozza tenuta nel browser prima del certificato di prima non ha le sue parti (D436).
  const c: DisabilityCertificateInput = {
    ...stored,
    procedure: stored.procedure ?? 'reform',
    preReform: { ...emptyPreReform(), ...stored.preReform },
  };
  const old = c.procedure === 'pre_reform';
  // L'integrativo preparato dal certificato inviato: anagrafica, rappresentante e procedura sono quelli (D437).
  const linked = c.kind === 'supplementary' && !!c.integrates?.certificateId;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [issues, setIssues] = useState<WorkInjuryIssue[]>([]);
  const [warnings, setWarnings] = useState<WorkInjuryIssue[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const [documentation, setDocumentation] = useState(certificate.documentazione);
  const today = studioToday();
  const minor = isMinor(c, today);
  const elderly = isElderly(c, today);
  const set = (patch: Partial<DisabilityCertificateInput>) => setC({ ...c, ...patch });
  const p = c.patient;
  const setPatient = (patch: Partial<DisabilityCertificateInput['patient']>) =>
    set({ patient: { ...p, ...patch } });
  const setIdDocument = (patch: Partial<DisabilityCertificateInput['patient']['document']>) =>
    setPatient({ document: { ...p.document, ...patch } });
  const setResidence = (patch: Partial<DisabilityCertificateInput['patient']['residence']>) =>
    setPatient({ residence: { ...p.residence, ...patch } });
  const domicile = p.domicile ?? { ...emptyAddress(), facility: null };
  const setDomicile = (patch: Partial<typeof domicile>) =>
    setPatient({ domicile: { ...domicile, ...patch } });
  const r = c.representative;
  const setRepresentative = (patch: Partial<NonNullable<typeof r>>) =>
    set({ representative: { ...(r ?? emptyRepresentative()), ...patch } });
  const e = c.domicileElection;
  const setElection = (patch: Partial<typeof e>) => set({ domicileElection: { ...e, ...patch } });
  const k = (s: string) => `introduttivo-${s}`;
  const pdfs = attachments.filter(isPdf);
  const images = attachments.filter((a) => a.tipo === 'image/jpeg' || a.tipo === 'image/png');
  const [converted, setConverted] = useState<string | null>(null);
  const gone = c.documents.filter((d) => !attachments.some((a) => a.id === d.attachmentId));

  /**
   * Dal certificato della riforma a quello di prima e ritorno (D436): i dati in comune restano;
   * l'attestazione ANFFAS è una casella in uno e un sì o no nell'altro.
   */
  function switchTo(procedure: DisabilityProcedure) {
    setIssues([]);
    setWarnings([]);
    setDone(null);
    if (procedure === 'pre_reform')
      set({
        procedure,
        declarations: c.declarations.filter((d) =>
          (PRE_REFORM_DECLARATIONS as readonly string[]).includes(d),
        ),
        preReform: {
          ...c.preReform,
          anffas: c.declarations.includes('anffas') ? true : c.preReform.anffas,
        },
      });
    else
      set({
        procedure,
        declarations:
          c.preReform.anffas === true
            ? toggled(c.declarations, 'anffas', true, DISABILITY_DECLARATIONS)
            : c.declarations,
      });
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setIssues([]);
    setWarnings([]);
    setDone(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err : unreachable());
    } finally {
      setBusy(false);
    }
  }

  /** Un'immagine fra gli allegati trasformata in PDF e scelta fra i documenti (D437). */
  const toPdf = (a: PatientAttachment) =>
    run(async () => {
      setConverted(null);
      const n = await api<PatientAttachment>(
        `/api/certificati-introduttivi/${certificate.id}/pdf-da-immagine`,
        { method: 'POST', body: { allegatoId: a.id } },
      );
      set({
        documents: [
          ...c.documents,
          { attachmentId: n.id, name: n.nome, size: n.dimensione, mimeType: n.tipo },
        ],
      });
      onSaved();
      setConverted(
        `${n.nome} (${kB(n.dimensione)}): fatto e scelto fra i documenti; si salva con il certificato.`,
      );
    });

  const save = () =>
    api<DisabilityCertificate>(`/api/certificati-introduttivi/${certificate.id}`, {
      method: 'PUT',
      body: bodyOf(c),
    });

  const saveAndCheck = () =>
    run(async () => {
      const saved = await save();
      // I codici tornano con la descrizione del catalogo, i documenti con nome e peso.
      setC(saved.certificato);
      setDocumentation(saved.documentazione);
      onSaved();
      const res = await api<{ problemi: WorkInjuryIssue[]; avvisi: WorkInjuryIssue[] }>(
        `/api/certificati-introduttivi/${certificate.id}/controlla`,
        { method: 'POST' },
      );
      setWarnings(res.avvisi);
      if (res.problemi.length) setIssues(res.problemi);
      else
        setDone(
          'Salvato. Nessun problema nei controlli: il certificato si invia dal servizio dell’INPS, poi qui si registra il numero.',
        );
    });

  const saveAndClose = () =>
    run(async () => {
      await save();
      resetC();
      onClose();
    });

  return (
    <form
      className="riquadro modulo-infortunio"
      aria-labelledby="titolo-modulo-introduttivo"
      onSubmit={(ev) => {
        ev.preventDefault();
        void saveAndCheck();
      }}
    >
      <h2 id="titolo-modulo-introduttivo">
        Certificato medico {c.kind === 'supplementary' ? 'integrativo' : 'introduttivo'}
        {old ? ' di prima della riforma' : ''}
      </h2>
      <p className="tenue">
        Medico certificatore: {c.doctor.firstName} {c.doctor.lastName}
      </p>
      {linked ? (
        <p>
          Integra il certificato n. <span className="codice">{c.integrates?.inpsNumber}</span>:
          anagrafica, rappresentante legale e procedura sono quelli del certificato inviato.
        </p>
      ) : (
        <fieldset disabled={busy} className="senza-bordo">
          <fieldset className="scelta-in-riga">
            <legend>Tipo di certificato</legend>
            {DISABILITY_CERTIFICATE_KINDS.map((kind) => (
              <div className="casella" key={kind}>
                <input
                  type="radio"
                  id={k(`tipo-${kind}`)}
                  name={k('tipo')}
                  checked={c.kind === kind}
                  onChange={() =>
                    set({
                      kind,
                      integrates:
                        kind === 'supplementary'
                          ? { certificateId: null, inpsNumber: c.integrates?.inpsNumber ?? null }
                          : null,
                    })
                  }
                />
                <label htmlFor={k(`tipo-${kind}`)}>
                  {DISABILITY_CERTIFICATE_KIND_LABELS[kind]}
                </label>
              </div>
            ))}
          </fieldset>
          {c.kind === 'supplementary' && (
            <Text
              id={k('integra-numero')}
              label="Numero del certificato che integra"
              help="Il numero che l’INPS ha dato al certificato inviato prima."
              max={60}
              narrow
              value={c.integrates?.inpsNumber}
              onChange={(v) => set({ integrates: { certificateId: null, inpsNumber: v } })}
            />
          )}
        </fieldset>
      )}
      {old && !linked && (
        <div className="azioni">
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() => switchTo('reform')}
          >
            <Icon name="indietro" /> <span>Torna al certificato della riforma</span>
          </button>
        </div>
      )}
      <fieldset disabled={busy} className="senza-bordo">
        {old ? (
          <PreReformSections c={c} set={set} k={k} locked={linked} problems={problems} />
        ) : (
          <>
            <fieldset disabled={linked} className="senza-bordo">
              <Section id={k('anagrafica')} title="Passaggio 1 – Anagrafica">
                <p className="aiuto">
                  Proposti dalla cartella: si correggono qui, la cartella resta com’è.
                </p>
                <div className="campi-in-riga">
                  <Text
                    id={k('cognome')}
                    label="Cognome"
                    max={200}
                    value={p.lastName}
                    onChange={(v) => setPatient({ lastName: v })}
                  />
                  <Text
                    id={k('nome')}
                    label="Nome"
                    max={200}
                    value={p.firstName}
                    onChange={(v) => setPatient({ firstName: v })}
                  />
                </div>
                <div className="campi-in-riga">
                  <Text
                    id={k('codice-fiscale')}
                    label="Codice fiscale"
                    max={16}
                    narrow
                    value={p.fiscalCode}
                    onChange={(v) => setPatient({ fiscalCode: v })}
                  />
                  <Text
                    id={k('nascita')}
                    label="Data di nascita"
                    type="date"
                    narrow
                    value={p.birthDate}
                    onChange={(v) => setPatient({ birthDate: v })}
                  />
                  <Text
                    id={k('luogo-nascita')}
                    label="Luogo di nascita"
                    max={200}
                    value={p.birthPlace}
                    onChange={(v) => setPatient({ birthPlace: v })}
                  />
                </div>
                <div className="campi-in-riga">
                  <Text
                    id={k('cellulare')}
                    label={minor ? 'Cellulare del rappresentante legale' : 'Cellulare'}
                    max={40}
                    narrow
                    value={p.mobile}
                    onChange={(v) => setPatient({ mobile: v })}
                    help="Solo cifre, con il + davanti per un numero estero."
                  />
                  <Text
                    id={k('email')}
                    label={minor ? 'Email del rappresentante legale' : 'Email'}
                    type="email"
                    max={200}
                    value={p.email}
                    onChange={(v) => setPatient({ email: v })}
                  />
                  <Text
                    id={k('pec')}
                    label="PEC"
                    type="email"
                    max={200}
                    value={p.pec}
                    onChange={(v) => setPatient({ pec: v })}
                  />
                </div>
                <Text
                  id={k('tessera')}
                  label="Numero di identificazione della tessera sanitaria"
                  max={40}
                  value={p.healthCardNumber}
                  onChange={(v) => setPatient({ healthCardNumber: v })}
                  help="Sul retro della tessera: di solito 20 cifre."
                />
                <fieldset>
                  <legend>Documento d’identità</legend>
                  <div className="campi-in-riga">
                    <Text
                      id={k('documento-tipo')}
                      label="Tipo di documento"
                      max={100}
                      value={p.document.kind}
                      onChange={(v) => setIdDocument({ kind: v })}
                      help="Per esempio carta d’identità, patente, passaporto."
                    />
                    <Text
                      id={k('documento-numero')}
                      label="Numero del documento"
                      max={60}
                      value={p.document.number}
                      onChange={(v) => setIdDocument({ number: v })}
                    />
                    <Text
                      id={k('documento-ente')}
                      label="Rilasciato da"
                      max={200}
                      value={p.document.issuedBy}
                      onChange={(v) => setIdDocument({ issuedBy: v })}
                    />
                  </div>
                  <div className="campi-in-riga">
                    <Text
                      id={k('documento-emissione')}
                      label="Data di emissione"
                      type="date"
                      narrow
                      value={p.document.issuedOn}
                      onChange={(v) => setIdDocument({ issuedOn: v })}
                    />
                    <Text
                      id={k('documento-scadenza')}
                      label="Data di scadenza"
                      type="date"
                      narrow
                      value={p.document.expiresOn}
                      onChange={(v) => setIdDocument({ expiresOn: v })}
                    />
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Residenza</legend>
                  <div className="campi-in-riga">
                    <Text
                      id={k('residenza-via')}
                      label="Indirizzo"
                      max={200}
                      value={p.residence.street}
                      onChange={(v) => setResidence({ street: v })}
                    />
                    <Text
                      id={k('residenza-civico')}
                      label="Numero civico"
                      max={20}
                      narrow
                      value={p.residence.number}
                      onChange={(v) => setResidence({ number: v })}
                    />
                  </div>
                  <div className="campi-in-riga">
                    <Text
                      id={k('residenza-comune')}
                      label="Comune"
                      max={200}
                      value={p.residence.town}
                      onChange={(v) => setResidence({ town: v })}
                    />
                    <Text
                      id={k('residenza-provincia')}
                      label="Provincia (sigla)"
                      max={60}
                      narrow
                      value={p.residence.province}
                      onChange={(v) => setResidence({ province: v })}
                    />
                    <Text
                      id={k('residenza-cap')}
                      label="CAP"
                      max={20}
                      narrow
                      value={p.residence.postalCode}
                      onChange={(v) => setResidence({ postalCode: v })}
                    />
                  </div>
                </fieldset>
                <div className="casella">
                  <input
                    type="checkbox"
                    id={k('domicilio-diverso')}
                    checked={p.domicile !== null}
                    onChange={(ev) =>
                      setPatient({
                        domicile: ev.target.checked ? { ...emptyAddress(), facility: null } : null,
                      })
                    }
                  />
                  <label htmlFor={k('domicilio-diverso')}>
                    Domicilio diverso dalla residenza, o in una struttura residenziale
                  </label>
                </div>
                {p.domicile && (
                  <fieldset>
                    <legend>Domicilio</legend>
                    <div className="campi-in-riga">
                      <Text
                        id={k('domicilio-via')}
                        label="Indirizzo del domicilio"
                        max={200}
                        value={domicile.street}
                        onChange={(v) => setDomicile({ street: v })}
                      />
                      <Text
                        id={k('domicilio-civico')}
                        label="Numero civico del domicilio"
                        max={20}
                        narrow
                        value={domicile.number}
                        onChange={(v) => setDomicile({ number: v })}
                      />
                    </div>
                    <div className="campi-in-riga">
                      <Text
                        id={k('domicilio-comune')}
                        label="Comune del domicilio"
                        max={200}
                        value={domicile.town}
                        onChange={(v) => setDomicile({ town: v })}
                      />
                      <Text
                        id={k('domicilio-provincia')}
                        label="Provincia del domicilio (sigla)"
                        max={60}
                        narrow
                        value={domicile.province}
                        onChange={(v) => setDomicile({ province: v })}
                      />
                      <Text
                        id={k('domicilio-cap')}
                        label="CAP del domicilio"
                        max={20}
                        narrow
                        value={domicile.postalCode}
                        onChange={(v) => setDomicile({ postalCode: v })}
                      />
                    </div>
                    <Text
                      id={k('domicilio-struttura')}
                      label="Struttura residenziale (facoltativa)"
                      max={200}
                      value={domicile.facility}
                      onChange={(v) => setDomicile({ facility: v })}
                    />
                  </fieldset>
                )}
              </Section>

              <Section id={k('rappresentante')} title="Passaggio 2 – Rappresentante legale">
                {minor && (
                  <p className="aiuto">
                    Paziente minorenne: servono i dati del rappresentante legale; cellulare ed email
                    del passaggio 1 sono i suoi.
                  </p>
                )}
                <div className="casella">
                  <input
                    type="checkbox"
                    id={k('ha-rappresentante')}
                    checked={r !== null}
                    onChange={(ev) =>
                      set({ representative: ev.target.checked ? emptyRepresentative() : null })
                    }
                  />
                  <label htmlFor={k('ha-rappresentante')}>
                    Il paziente ha un rappresentante legale
                  </label>
                </div>
                {r && (
                  <>
                    <div className="campo campo-stretto">
                      <label htmlFor={k('qualita')}>In qualità di</label>
                      <select
                        id={k('qualita')}
                        value={r.role ?? ''}
                        onChange={(ev) =>
                          setRepresentative({
                            role: (ev.target.value || null) as DisabilityRepresentativeRole | null,
                          })
                        }
                      >
                        <option value="">Da scegliere</option>
                        {DISABILITY_REPRESENTATIVE_ROLES.map((role) => (
                          <option key={role} value={role}>
                            {DISABILITY_REPRESENTATIVE_ROLE_LABELS[role]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="campi-in-riga">
                      <Text
                        id={k('rappresentante-cognome')}
                        label="Cognome del rappresentante"
                        max={200}
                        value={r.lastName}
                        onChange={(v) => setRepresentative({ lastName: v })}
                      />
                      <Text
                        id={k('rappresentante-nome')}
                        label="Nome del rappresentante"
                        max={200}
                        value={r.firstName}
                        onChange={(v) => setRepresentative({ firstName: v })}
                      />
                    </div>
                    <div className="campi-in-riga">
                      <Text
                        id={k('rappresentante-cf')}
                        label="Codice fiscale del rappresentante"
                        max={16}
                        narrow
                        value={r.fiscalCode}
                        onChange={(v) => setRepresentative({ fiscalCode: v })}
                      />
                      <Text
                        id={k('rappresentante-nascita')}
                        label="Data di nascita del rappresentante"
                        type="date"
                        narrow
                        value={r.birthDate}
                        onChange={(v) => setRepresentative({ birthDate: v })}
                      />
                      <Text
                        id={k('rappresentante-luogo')}
                        label="Luogo di nascita del rappresentante"
                        max={200}
                        value={r.birthPlace}
                        onChange={(v) => setRepresentative({ birthPlace: v })}
                      />
                    </div>
                  </>
                )}
              </Section>
            </fieldset>

            {elderly && (
              <Section
                id={k('anziano')}
                title="Paziente di almeno 70 anni (legge 20 aprile 2026, n. 50)"
              >
                <p className="aiuto">
                  Con tutte e due le risposte «sì», fino al 31/12/2027, vale il certificato di prima
                  della riforma (messaggio INPS n. 1377/2026): il servizio dell’INPS porta a quello.
                </p>
                <YesNo
                  id={k('cronica')}
                  label="Almeno una patologia cronica"
                  value={c.elderly.chronicDisease}
                  onChange={(v) => set({ elderly: { ...c.elderly, chronicDisease: v } })}
                />
                <YesNo
                  id={k('autonomia')}
                  label="Progressiva riduzione delle funzioni fisiologiche con il rischio di perdere l’autonomia (art. 27, c. 2, del D.Lgs. 29/2024)"
                  value={c.elderly.functionalDecline}
                  onChange={(v) => set({ elderly: { ...c.elderly, functionalDecline: v } })}
                />
                {oldProcedure(c, today) && !linked && (
                  <div className="azioni">
                    <button
                      type="button"
                      className="pulsante pulsante-primario"
                      onClick={() => switchTo('pre_reform')}
                    >
                      <Icon name="apri" /> <span>Passa al certificato di prima della riforma</span>
                    </button>
                  </div>
                )}
              </Section>
            )}

            <Section id={k('diagnosi')} title="Passaggio 3 – Diagnosi">
              <div className="casella">
                <input
                  type="checkbox"
                  id={k('informato')}
                  checked={c.informed}
                  onChange={(ev) => set({ informed: ev.target.checked })}
                />
                <label htmlFor={k('informato')}>
                  Il paziente è stato informato che il certificato avvia il procedimento della
                  valutazione di base
                </label>
              </div>
              <fieldset>
                <legend>Accertamenti richiesti oltre alla valutazione di base (facoltativi)</legend>
                {DISABILITY_ASSESSMENTS.map((a) => (
                  <div className="casella" key={a}>
                    <input
                      type="checkbox"
                      id={k(`accertamento-${a}`)}
                      checked={c.assessments.includes(a)}
                      onChange={(ev) =>
                        set({
                          assessments: toggled(
                            c.assessments,
                            a,
                            ev.target.checked,
                            DISABILITY_ASSESSMENTS,
                          ),
                        })
                      }
                    />
                    <label htmlFor={k(`accertamento-${a}`)}>
                      {DISABILITY_ASSESSMENT_LABELS[a]}
                    </label>
                  </div>
                ))}
              </fieldset>
              <Text
                id={k('gia-invalido')}
                label="Il paziente dichiara di essere già invalido per cause di (facoltativo)"
                max={200}
                value={c.alreadyDisabledFor}
                onChange={(v) => set({ alreadyDisabledFor: v })}
              />
              <Text
                id={k('anamnesi')}
                label="Anamnesi e catamnesi (con gli esiti delle terapie farmacologiche, chirurgiche e riabilitative)"
                area
                max={LONG}
                value={c.history}
                onChange={(v) => set({ history: v })}
              />
              <Text
                id={k('decorso')}
                label="Decorso e prognosi"
                area
                max={LONG}
                value={c.course}
                onChange={(v) => set({ course: v })}
              />
              <Text
                id={k('testo-diagnosi')}
                label="Diagnosi"
                area
                max={LONG}
                value={c.diagnosis}
                onChange={(v) => set({ diagnosis: v })}
              />
              <Icd9Codes
                id={k('codice')}
                legend={`Codici ICD-9-CM (da 1 a ${DISABILITY_ICD9_MAX})`}
                codes={c.icd9}
                fromProblems={problems}
                onChange={(icd9) => set({ icd9 })}
              />
              {documentation.patologie.length > 0 && (
                <div aria-labelledby={k('titolo-documentazione')}>
                  <h3 id={k('titolo-documentazione')}>
                    Documentazione da allegare (DM 10 aprile 2025, n. 94)
                  </h3>
                  <p className="aiuto">
                    Per i codici salvati. Banca dati controllata da: {documentation.controllataDa}.
                  </p>
                  <Documentation groups={documentation.patologie} />
                </div>
              )}
              {!documentation.disponibile && c.icd9.length > 0 && (
                <p className="tenue">
                  La documentazione del DM 94/2025 non è nelle banche dati: il programma non dice
                  che cosa allegare per diabete di tipo 2, disturbi dello spettro autistico e
                  sclerosi multipla.
                </p>
              )}
              <fieldset>
                <legend>Il medico certifica che (facoltativo)</legend>
                {DISABILITY_DECLARATIONS.map((d) => (
                  <div className="casella" key={d}>
                    <input
                      type="checkbox"
                      id={k(`certifica-${d}`)}
                      checked={c.declarations.includes(d)}
                      onChange={(ev) =>
                        set({
                          declarations: toggled(
                            c.declarations,
                            d,
                            ev.target.checked,
                            DISABILITY_DECLARATIONS,
                          ),
                        })
                      }
                    />
                    <label htmlFor={k(`certifica-${d}`)}>{DISABILITY_DECLARATION_LABELS[d]}</label>
                  </div>
                ))}
              </fieldset>
            </Section>

            <Section id={k('medico')} title="Passaggio 4 – Certificazione del medico">
              <div className="casella">
                <input
                  type="checkbox"
                  id={k('agli-atti')}
                  checked={c.recordsOnly}
                  onChange={(ev) => set({ recordsOnly: ev.target.checked })}
                />
                <label htmlFor={k('agli-atti')}>
                  Valutazione agli atti, senza la visita diretta (art. 12, c. 2, lett. m, del D.Lgs.
                  62/2024)
                </label>
              </div>
              {c.recordsOnly && !minor && (
                <p className="aiuto">
                  Il questionario WHODAS 2.0 si compila nel servizio dell’INPS, con le risposte del
                  paziente.
                </p>
              )}
              <div className="casella">
                <input
                  type="checkbox"
                  id={k('proattivi')}
                  checked={c.proactiveServices}
                  onChange={(ev) => set({ proactiveServices: ev.target.checked })}
                />
                <label htmlFor={k('proattivi')}>
                  Il paziente aderisce ai servizi proattivi dell’INPS
                </label>
              </div>
              <fieldset className="scelta-in-riga">
                <legend>Elezione di domicilio (art. 8, c. 4, del D.Lgs. 62/2024)</legend>
                {DISABILITY_DOMICILE_KINDS.map((kind) => (
                  <div className="casella" key={kind}>
                    <input
                      type="radio"
                      id={k(`elezione-${kind}`)}
                      name={k('elezione')}
                      checked={e.kind === kind}
                      onChange={() =>
                        setElection({
                          kind,
                          association: kind === 'associazione' ? e.association : null,
                        })
                      }
                    />
                    <label htmlFor={k(`elezione-${kind}`)}>
                      {DISABILITY_DOMICILE_KIND_LABELS[kind]}
                    </label>
                  </div>
                ))}
              </fieldset>
              {e.kind === 'associazione' && (
                <div className="campo campo-stretto">
                  <label htmlFor={k('associazione')}>Associazione</label>
                  <select
                    id={k('associazione')}
                    value={e.association ?? ''}
                    onChange={(ev) =>
                      setElection({
                        association: (ev.target.value || null) as DisabilityAssociation | null,
                      })
                    }
                  >
                    <option value="">Da scegliere</option>
                    {DISABILITY_ASSOCIATIONS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {e.kind !== 'nessuna' && (
                <div className="campi-in-riga">
                  <Text
                    id={k('elezione-nome')}
                    label={e.kind === 'patronato' ? 'Patronato' : 'Denominazione dell’associazione'}
                    max={200}
                    value={e.name}
                    onChange={(v) => setElection({ name: v })}
                  />
                  <Text
                    id={k('elezione-indirizzo')}
                    label="Indirizzo dell’ufficio"
                    max={200}
                    value={e.address}
                    onChange={(v) => setElection({ address: v })}
                  />
                </div>
              )}
              <div className="campi-in-riga">
                <Text
                  id={k('iscrizione')}
                  label="Numero di iscrizione all’ordine provinciale"
                  max={20}
                  narrow
                  value={c.doctor.orderNumber}
                  onChange={(v) => set({ doctor: { ...c.doctor, orderNumber: v } })}
                  help="Solo le cifre significative, senza zeri davanti."
                />
                <Text
                  id={k('luogo')}
                  label="Luogo"
                  max={200}
                  value={c.doctor.place}
                  onChange={(v) => set({ doctor: { ...c.doctor, place: v } })}
                />
                <Text
                  id={k('data')}
                  label="Data"
                  type="date"
                  narrow
                  value={c.doctor.date}
                  onChange={(v) => set({ doctor: { ...c.doctor, date: v } })}
                />
              </div>
            </Section>

            <Section id={k('documenti')} title="Passaggio 5 – Documentazione sanitaria">
              <p className="aiuto">
                Almeno un documento, scelto fra gli allegati del paziente: il servizio dell’INPS
                accetta solo PDF, al più 2 MB ciascuno. I file si caricano nel servizio dell’INPS.
              </p>
              {pdfs.length === 0 ? (
                <p className="tenue">
                  Nessun PDF fra gli allegati del paziente: si allega nella cartella, poi si sceglie
                  qui.
                </p>
              ) : (
                pdfs.map((a) => (
                  <div className="casella" key={a.id}>
                    <input
                      type="checkbox"
                      id={k(`documento-${a.id}`)}
                      checked={c.documents.some((d) => d.attachmentId === a.id)}
                      onChange={(ev) =>
                        set({
                          documents: ev.target.checked
                            ? [
                                ...c.documents,
                                {
                                  attachmentId: a.id,
                                  name: a.nome,
                                  size: a.dimensione,
                                  mimeType: a.tipo,
                                },
                              ]
                            : c.documents.filter((d) => d.attachmentId !== a.id),
                        })
                      }
                    />
                    <label htmlFor={k(`documento-${a.id}`)}>
                      {a.nome} · {kB(a.dimensione)} · allegato il {date(a.il)}
                    </label>
                  </div>
                ))
              )}
              {images.length > 0 && (
                <div>
                  <p className="aiuto">
                    Le immagini il servizio dell’INPS non le accetta: «Trasforma in PDF» ne fa un
                    PDF di una pagina A4, fra gli allegati della stessa voce, e lo sceglie qui.
                  </p>
                  <ul className="elenco-semplice">
                    {images.map((a) => (
                      <li key={a.id}>
                        {a.nome} · {kB(a.dimensione)} · allegato il {date(a.il)}{' '}
                        <button
                          type="button"
                          className="pulsante pulsante-piatto"
                          disabled={busy}
                          aria-label={`Trasforma in PDF ${a.nome}`}
                          onClick={() => void toPdf(a)}
                        >
                          <Icon name="aggiungi" /> <span>Trasforma in PDF</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p role="status" aria-live="polite">
                {converted}
              </p>
              {gone.map((d) => (
                <p key={d.attachmentId}>
                  <Icon name="avviso" size={18} /> {d.name}: non è più fra gli allegati del
                  paziente.{' '}
                  <button
                    type="button"
                    className="pulsante pulsante-piatto"
                    onClick={() =>
                      set({
                        documents: c.documents.filter((x) => x.attachmentId !== d.attachmentId),
                      })
                    }
                  >
                    <Icon name="annulla" /> <span>Togli</span>
                  </button>
                </p>
              ))}
            </Section>
          </>
        )}
      </fieldset>

      {warnings.map((w) => (
        <Notice kind="avviso" key={`${w.field}-${w.message}`}>
          {w.message}
        </Notice>
      ))}
      <IssueList issues={issues} title="Da completare prima dell’invio:" />
      <ErrorMessage error={error} focus />
      {done && <Notice kind="fatto">{done}</Notice>}
      <div className="azioni">
        <button type="submit" className="pulsante pulsante-primario" disabled={busy}>
          <Icon name="ripeti" /> <span>Salva e controlla</span>
        </button>
        <button
          type="button"
          className="pulsante"
          disabled={busy}
          onClick={() => void saveAndClose()}
        >
          <Icon name="fatto" /> <span>Salva e chiudi</span>
        </button>
        <button
          type="button"
          className="pulsante"
          disabled={busy}
          onClick={() => {
            resetC();
            onClose();
          }}
        >
          <Icon name="annulla" /> <span>Chiudi senza salvare</span>
        </button>
      </div>
    </form>
  );
}

/** Un certificato dell'elenco, con le azioni del suo stato. */
/**
 * I dati da copiare nel servizio dell'INPS (D437): sezione per sezione, come nella scheda, con
 * «Copia» per ogni campo. Si copia negli appunti del computer; nessun dato esce dal browser.
 */
function ServiceFields({
  id,
  groups,
}: {
  id: string;
  groups: DisabilityCertificate['perIlServizio'];
}) {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(key: string, label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(`Copiato: ${label}.`);
    } catch {
      // Senza gli appunti del browser il testo si seleziona e si copia a mano.
      const range = document.createRange();
      const node = document.getElementById(`${id}-${key}`);
      if (!node) return;
      range.selectNodeContents(node);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      setCopied('Gli appunti non si raggiungono: il testo è selezionato, si copia a mano.');
    }
  }
  return (
    <details className="dati-da-copiare">
      <summary>Dati da copiare nel servizio dell’INPS</summary>
      <p className="aiuto">
        Gli stessi della scheda, campo per campo: «Copia» mette il testo negli appunti, da incollare
        nel servizio dell’INPS.
      </p>
      {groups.map((g, i) => (
        <section key={g.titolo} aria-labelledby={`${id}-${i}`}>
          <h4 id={`${id}-${i}`}>{g.titolo}</h4>
          <dl>
            {g.campi.map((f, j) => (
              <div key={`${i}-${j}`} className="dato-da-copiare">
                <dt>{f.etichetta}</dt>
                <dd>
                  <span id={`${id}-${i}-${j}`} className="testo-a-capo">
                    {f.valore}
                  </span>{' '}
                  <button
                    type="button"
                    className="pulsante pulsante-piatto"
                    aria-label={`Copia: ${f.etichetta}`}
                    onClick={() => void copy(`${i}-${j}`, f.etichetta, f.valore)}
                  >
                    <Icon name="copia" /> <span>Copia</span>
                  </button>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <p role="status" aria-live="polite" className="visivamente-nascosto">
        {copied}
      </p>
    </details>
  );
}

function DisabilityCertificateCard({
  r,
  mine,
  editing,
  onEdit,
  onOpen,
  onChange,
}: {
  r: DisabilityCertificate;
  /** Del medico che sta usando il programma: gli altri medici lo leggono, non lo cambiano. */
  mine: boolean;
  editing: boolean;
  onEdit: () => void;
  /** Apre nel modulo il certificato appena preparato (l'integrativo, D437). */
  onOpen: (id: string) => void;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [issues, setIssues] = useState<WorkInjuryIssue[]>([]);
  const [done, setDone] = useState<ReactNode>(null);
  const [sentAt, setSentAt] = useState(() => romeInput(Date.now()));
  const [number, setNumber] = useState('');
  const [reason, setReason] = useState('');
  const [removing, setRemoving] = useState<DisabilitySendingDocumentRole | null>(null);
  const [removeReason, setRemoveReason] = useState('');
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);
  const base = `/api/certificati-introduttivi/${r.id}`;
  const k = (s: string) => `${s}-${r.id}`;
  const c = r.certificato;
  const codes = c.icd9.map((x) => x.code).join(', ');
  const sentInstant = instantOfRomeInput(sentAt);

  async function run(fn: () => Promise<ReactNode>) {
    setBusy(true);
    setError(null);
    setIssues([]);
    setDone(null);
    try {
      setDone(await fn());
      onChange();
    } catch (err) {
      const e = err instanceof ApiError ? err : unreachable();
      // Il rifiuto per i dati da correggere li elenca; gli altri errori si dicono come sono.
      const problems = problemsOf(e.details);
      if (problems.length) setIssues(problems);
      else setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="scheda-certificato" aria-labelledby={k('titolo')}>
      <h3 id={k('titolo')}>
        Certificato {r.tipo === 'supplementary' ? 'integrativo' : 'introduttivo'}
        {r.procedura.previgente ? ' di prima della riforma' : ''} del{' '}
        {date(c.doctor.date ?? r.creatoIl)}
      </h3>
      <p>
        <span className={`stato stato-${r.stato}`}>{r.etichettaStato}</span>
      </p>
      {r.integra && (
        <p>
          Integra il certificato n.{' '}
          <span className="codice">{r.integra.numero ?? 'da indicare'}</span>
        </p>
      )}
      {codes && (
        <p className="tenue">
          ICD-9-CM <span className="codice">{codes}</span>
        </p>
      )}
      {r.procedura.previgente && (
        <p>
          Legge 50/2026:{' '}
          {r.procedura.domandaEntro
            ? `domanda amministrativa entro il ${date(r.procedura.domandaEntro)}; la ricevuta, con il numero del certificato, si consegna al paziente.`
            : 'dopo l’invio, la domanda amministrativa entro 90 giorni.'}
        </p>
      )}
      {r.invio && (
        <p>
          Inviato all’INPS il {dateTime(r.invio.il)} · numero{' '}
          <span className="codice">{r.invio.numero}</span>
        </p>
      )}
      {r.scarto && (
        <p className="tenue">
          Scartato il {dateTime(r.scarto.il)}: {r.scarto.motivo}
        </p>
      )}
      {!mine && (
        <p className="tenue">
          Scritto da {c.doctor.firstName} {c.doctor.lastName}: lo cambia solo chi l’ha scritto.
        </p>
      )}
      <div className="azioni">
        {mine && r.modificabile && !editing && (
          <button type="button" className="pulsante" disabled={busy} onClick={onEdit}>
            <Icon name="firma" /> <span>Modifica</span>
          </button>
        )}
        {r.stato !== 'discarded' && (
          <a className="pulsante" href={`${base}/scheda`} target="_blank" rel="noopener">
            <Icon name="stampa" /> <span>Scheda per il servizio dell’INPS (PDF)</span>
          </a>
        )}
        {mine && r.integrativoPreparabile && !editing && (
          <button
            type="button"
            className="pulsante"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const n = await api<DisabilityCertificate>(`${base}/integrativo`, {
                  method: 'POST',
                });
                onOpen(n.id);
                return 'Preparato il certificato integrativo: si completa nel modulo in alto.';
              })
            }
          >
            <Icon name="aggiungi" /> <span>Prepara il certificato integrativo</span>
          </button>
        )}
      </div>

      {r.perIlServizio.length > 0 && !editing && (
        <ServiceFields id={k('dati')} groups={r.perIlServizio} />
      )}

      {mine && r.inviabile && !editing && (
        <fieldset disabled={busy}>
          <legend>Invio all’INPS</legend>
          <p className="aiuto">
            Il certificato si invia dal servizio online dell’INPS «Certificato medico introduttivo»,
            con le credenziali del medico. Qui si registrano il numero che l’INPS dà e quando: dopo,
            il certificato non si modifica più.
          </p>
          <div className="campi-in-riga">
            <div className="campo campo-stretto">
              <label htmlFor={k('inviato-il')}>Inviato il (data e ora)</label>
              <input
                id={k('inviato-il')}
                type="datetime-local"
                value={sentAt}
                onChange={(ev) => setSentAt(ev.target.value)}
              />
            </div>
            <div className="campo">
              <label htmlFor={k('numero')}>Numero del certificato dato dall’INPS</label>
              <input
                id={k('numero')}
                maxLength={60}
                value={number}
                onChange={(ev) => setNumber(ev.target.value)}
              />
            </div>
          </div>
          <div className="azioni">
            <a
              className="pulsante"
              href={INPS_DISABILITY_SERVICE_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="apri" /> <span>Apri il servizio dell’INPS</span>
            </a>
            <button
              type="button"
              className="pulsante pulsante-primario"
              disabled={busy || !sentInstant || !number.trim()}
              onClick={() =>
                void run(async () => {
                  await api(`${base}/invio`, {
                    method: 'POST',
                    body: { numero: number.trim(), inviatoIl: sentInstant },
                  });
                  return 'Invio registrato: il certificato non si modifica più.';
                })
              }
            >
              <Icon name="fatto" /> <span>Registra l’invio</span>
            </button>
          </div>
        </fieldset>
      )}

      {r.invio && (
        <fieldset disabled={busy}>
          <legend>Documenti dell’invio</legend>
          <p className="aiuto">
            Il certificato scaricato dal servizio dell’INPS, in PDF, e la ricevuta firmata, in PDF,
            JPEG o PNG.
          </p>
          <ul className="elenco-semplice">
            {DISABILITY_SENDING_DOCUMENT_ROLES.map((role) => {
              const d = r.documentiInvio[role];
              const label = DISABILITY_SENDING_DOCUMENT_ROLE_LABELS[role];
              return (
                <li key={role}>
                  <p>
                    {label}:{' '}
                    {d ? (
                      <>
                        <a href={`${base}/documenti/${d.id}`} target="_blank" rel="noopener">
                          {d.nome}
                        </a>{' '}
                        <span className="tenue">
                          ({kB(d.dimensione)}, {dateTime(d.il)})
                        </span>
                      </>
                    ) : (
                      <span className="tenue">non allegato</span>
                    )}
                  </p>
                  {mine && r.documentiAllegabili && (
                    <div className="campo">
                      <label htmlFor={k(`documento-${role}`)}>
                        {d ? 'Sostituisci' : 'Allega'} – {label}
                      </label>
                      <input
                        id={k(`documento-${role}`)}
                        type="file"
                        accept={DISABILITY_SENDING_DOCUMENT_TYPES[role].join(',')}
                        onChange={(ev) => {
                          const file = ev.target.files?.[0];
                          ev.target.value = '';
                          if (file)
                            void run(async () => {
                              await api(`${base}/documenti`, {
                                method: 'POST',
                                body: { ruolo: role, file: await readAttachment(file) },
                              });
                              return `${label}: allegato.`;
                            });
                        }}
                      />
                    </div>
                  )}
                  {mine && r.documentiAllegabili && d && removing !== role && (
                    <div className="azioni">
                      <button
                        type="button"
                        className="pulsante"
                        onClick={() => {
                          setRemoving(role);
                          setRemoveReason('');
                        }}
                      >
                        <Icon name="annulla" /> <span>Togli il documento</span>
                      </button>
                    </div>
                  )}
                  {mine && r.documentiAllegabili && d && removing === role && (
                    <div className="campo">
                      <label htmlFor={k(`togli-${role}`)}>Motivo per togliere il documento</label>
                      <div className="campo-con-pulsante">
                        <input
                          id={k(`togli-${role}`)}
                          maxLength={500}
                          value={removeReason}
                          onChange={(ev) => setRemoveReason(ev.target.value)}
                        />
                        <button
                          type="button"
                          className="pulsante"
                          disabled={busy || removeReason.trim().length < 3}
                          onClick={() =>
                            void run(async () => {
                              await api(`${base}/documenti/${d.id}/togli`, {
                                method: 'POST',
                                body: { motivo: removeReason.trim() },
                              });
                              setRemoving(null);
                              setRemoveReason('');
                              return `${label}: tolto, resta registrato con il motivo.`;
                            })
                          }
                        >
                          <Icon name="annulla" /> <span>Togli</span>
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      {mine && r.scartabile && !editing && (
        <fieldset disabled={busy}>
          <legend>Scarta la bozza</legend>
          <div className="campo">
            <label htmlFor={k('motivo')}>Motivo</label>
            <div className="campo-con-pulsante">
              <input
                id={k('motivo')}
                maxLength={500}
                value={reason}
                onChange={(ev) => setReason(ev.target.value)}
              />
              <button
                type="button"
                className="pulsante"
                disabled={busy || reason.trim().length < 3}
                onClick={() =>
                  void run(async () => {
                    await api(`${base}/scarta`, {
                      method: 'POST',
                      body: { motivo: reason.trim() },
                    });
                    return 'Scartato: resta nella cartella con il motivo.';
                  })
                }
              >
                <Icon name="annulla" /> <span>Scarta</span>
              </button>
            </div>
          </div>
        </fieldset>
      )}
      <IssueList issues={issues} title="Da correggere prima di registrare l’invio:" />
      <ErrorMessage error={error} focus />
      {done && (
        <div ref={doneRef} tabIndex={-1}>
          <Notice kind="fatto">{done}</Notice>
        </div>
      )}
    </li>
  );
}
