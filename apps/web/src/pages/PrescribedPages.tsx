import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ErrorMessage, Loading, Notice, PageHeader } from '../components/common';
import { ColourLegend } from '../components/DrugColours';
import { Icon } from '../components/Icon';
import { PastPrescriptionsSection } from '../components/PastPrescriptions';
import { AddDrugButton, drugGroup, PrescribedDrugList } from '../components/PrescribedDrugs';
import {
  countsText,
  historyHref,
  SERVICE_GROUPS,
  type PastPrescription,
  type PrescribedDrug,
  type PrescribedService,
} from '../components/Prescribed';
import { asApiError, type ApiError } from '../lib/api';
import { useSession } from '../lib/session';
import { useApi } from '../lib/useApi';
import {
  addToCurrentPrescription,
  currentPrescriptionLocked,
  lineFromPrescribed,
  renewServicesIntoCurrentPrescription,
  ServiceRenewalNotice,
  type ServiceRenewalOutcome,
} from './PrescriptionEditor';
import { PatientBanner, type Patient, type Summary, type TherapyRow } from './RecordPage';

/** Le ricette fatte con un altro programma che i due elenchi restituiscono (tappa 15). */
interface WithPast {
  ricettePassate?: PastPrescription[];
  /** Il medico registra e annulla le ricette passate, come le voci cliniche. */
  puoRegistrare?: boolean;
}

/** Il segno delle voci con ricette fatte con un altro programma: la parola, non solo il conto. */
function PastTag({ c }: { c: PrescribedDrug | PrescribedService }) {
  if (!c.altroProgramma?.ricette) return null;
  return (
    <span className="etichetta">
      <Icon name="archivio" size={16} />{' '}
      {c.ricette > 0 ? 'Anche con un altro programma' : 'Con un altro programma'}
    </span>
  );
}

function DrugGroup({
  title,
  id,
  drugs,
  patientId,
  empty,
  action,
}: {
  title: string;
  id: string;
  drugs: PrescribedDrug[];
  patientId: string;
  empty: string;
  action?: (d: PrescribedDrug) => ReactNode;
}) {
  return (
    <section className="riquadro" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {drugs.length === 0 ? (
        <p className="tenue">{empty}</p>
      ) : (
        <PrescribedDrugList drugs={drugs} patientId={patientId} label={id} action={action} />
      )}
    </section>
  );
}

/**
 * Tutti i farmaci prescritti al paziente (D152): in corso, sospesi o conclusi, e quelli
 * prescritti senza una terapia in cartella. Ognuno apre il suo storico (D65). Dalla tappa 15 anche
 * le ricette fatte con un altro programma, contate a parte e in un riquadro loro. In ogni gruppo
 * dall'ultima ricetta più recente, con giorno e confezioni in vista (D245).
 */
export function PrescribedDrugsPage() {
  const { id } = useParams<{ id: string }>();
  const record = useApi<{ paziente: Patient; riepilogo: Summary | null }>(`/api/pazienti/${id}`);
  const drugs = useApi<{ farmaci: PrescribedDrug[] } & WithPast>(
    `/api/pazienti/${id}/farmaci-prescritti`,
  );
  // «Aggiungi» anche qui, su ogni farmaco (D249): la riga va nella ricetta in corso del paziente e
  // si apre la ricetta. Le terapie servono per la posologia di quelle in corso.
  const therapies = useApi<{ terapie: TherapyRow[] }>(`/api/pazienti/${id}/terapie`);
  const navigate = useNavigate();
  const locked = currentPrescriptionLocked(id!);
  const addAction = (d: PrescribedDrug) => (
    <AddDrugButton
      name={d.farmaco}
      disabled={locked || therapies.loading}
      onClick={() => {
        if (addToCurrentPrescription(id!, lineFromPrescribed(d, therapies.data?.terapie ?? [])))
          void navigate(`/pazienti/${id}/ricetta`);
      }}
    />
  );
  if (record.loading && !record.data) return <Loading what="dati della cartella" />;
  if (!record.data) return <ErrorMessage error={record.error} />;
  const p = record.data.paziente;
  const list = drugs.data?.farmaci ?? [];
  const active = list.filter((d) => drugGroup(d) === 0);
  const stopped = list.filter((d) => drugGroup(d) === 1);
  const occasional = list.filter((d) => drugGroup(d) === 2);
  return (
    <>
      {/* La legenda piccola, a destra del titolo (D246). */}
      <PageHeader
        title="Farmaci prescritti"
        trail={
          <>
            <Link to={`/pazienti/${id}`}>
              {p.firstName} {p.lastName}
            </Link>{' '}
            <span aria-hidden="true">/</span> <span>Farmaci prescritti</span>
          </>
        }
        actions={<ColourLegend />}
      />
      <PatientBanner patient={p} summary={record.data.riepilogo} />
      {drugs.loading && !drugs.data && <Loading what="farmaci" />}
      {drugs.error?.status === 403 ? (
        <Notice kind="info">I farmaci prescritti non sono visibili con il tuo ruolo.</Notice>
      ) : (
        <ErrorMessage error={drugs.error} />
      )}
      {drugs.data && (
        <>
          {locked && (
            <Notice kind="info">
              La ricetta in corso è già preparata: «Aggiungi» torna attivo con una ricetta nuova.
            </Notice>
          )}
          <DrugGroup
            id="titolo-farmaci-in-corso"
            action={addAction}
            title="Terapie in corso"
            drugs={active}
            patientId={id!}
            empty="Nessuna terapia in corso."
          />
          <DrugGroup
            id="titolo-farmaci-sospesi"
            action={addAction}
            title="Terapie sospese o concluse"
            drugs={stopped}
            patientId={id!}
            empty="Nessuna terapia sospesa o conclusa."
          />
          <DrugGroup
            id="titolo-farmaci-occasionali"
            action={addAction}
            title="Prescritti senza terapia in cartella"
            drugs={occasional}
            patientId={id!}
            empty="Nessun farmaco prescritto senza terapia."
          />
          <PastPrescriptionsSection
            patientId={id!}
            kind="farmaco"
            items={drugs.data.ricettePassate ?? []}
            canWrite={drugs.data.puoRegistrare === true}
            onChanged={drugs.reload}
          />
        </>
      )}
    </>
  );
}

/** Tutte le visite e tutti gli esami prescritti al paziente (D152), ognuno con il suo storico. */
export function PrescribedServicesPage() {
  const { id } = useParams<{ id: string }>();
  const record = useApi<{ paziente: Patient; riepilogo: Summary | null }>(`/api/pazienti/${id}`);
  const services = useApi<{ prestazioni: PrescribedService[] } & WithPast>(
    `/api/pazienti/${id}/prestazioni-prescritte`,
  );
  // «Prescrivi di nuovo» le voci spuntate (D375): solo il medico, come «Rinnova» (D278).
  const { isDoctor } = useSession();
  const navigate = useNavigate();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ServiceRenewalOutcome | null>(null);
  const [renewError, setRenewError] = useState<ApiError | null>(null);
  if (record.loading && !record.data) return <Loading what="dati della cartella" />;
  if (!record.data) return <ErrorMessage error={record.error} />;
  const p = record.data.paziente;
  const list = services.data?.prestazioni ?? [];
  const canRenew = isDoctor && p.status !== 'deceased';
  const picked = list.filter((x) => x.codice && chosen.has(x.chiave));
  const toggle = (key: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(key);
    else next.delete(key);
    setChosen(next);
  };
  async function renew() {
    setOutcome(null);
    setRenewError(null);
    setBusy(true);
    try {
      const done = await renewServicesIntoCurrentPrescription(
        id!,
        picked.map((x) => ({ codice: x.codice!, descrizione: x.descrizione })),
      );
      if (done.added > 0 || done.queued > 0)
        void navigate(`/pazienti/${id}/specialistica`, { state: { diNuovo: done } });
      else setOutcome(done);
    } catch (e) {
      setRenewError(asApiError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Visite ed esami prescritti"
        trail={
          <>
            <Link to={`/pazienti/${id}`}>
              {p.firstName} {p.lastName}
            </Link>{' '}
            <span aria-hidden="true">/</span> <span>Visite ed esami prescritti</span>
          </>
        }
        actions={
          <Link className="pulsante" to={`/pazienti/${id}/seguito`}>
            <Icon name="specialistica" /> <span>Seguito delle prestazioni</span>
          </Link>
        }
      />
      <PatientBanner patient={p} summary={record.data.riepilogo} />
      {services.loading && !services.data && <Loading what="prestazioni" />}
      {services.error?.status === 403 ? (
        <Notice kind="info">Visite ed esami prescritti non sono visibili con il tuo ruolo.</Notice>
      ) : (
        <ErrorMessage error={services.error} />
      )}
      {services.data &&
        SERVICE_GROUPS.map(([group, label]) => {
          const items = list.filter((x) => x.gruppo === group);
          const titleId = `titolo-gruppo-${group}`;
          return (
            <section key={group} className="riquadro" aria-labelledby={titleId}>
              <h2 id={titleId}>{label}</h2>
              {items.length === 0 ? (
                <p className="tenue">
                  {group === 'visita' ? 'Nessuna visita prescritta.' : 'Nessun esame prescritto.'}
                </p>
              ) : (
                <table className="tabella tabella-prescritte">
                  <thead>
                    <tr>
                      {canRenew && (
                        <th scope="col">
                          <span className="visivamente-nascosto">Scegli</span>
                        </th>
                      )}
                      <th scope="col">Prestazione</th>
                      <th scope="col">Codice</th>
                      <th scope="col">Ricette</th>
                      <th scope="col">Negli ultimi 12 mesi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((x) => (
                      <tr key={x.chiave}>
                        {canRenew && (
                          <td>
                            {x.codice ? (
                              // L'etichetta intorno alla casella porta il bersaglio a 44 px.
                              <label className="bersaglio-casella">
                                <input
                                  type="checkbox"
                                  checked={chosen.has(x.chiave)}
                                  onChange={(e) => toggle(x.chiave, e.target.checked)}
                                  aria-label={`Scegli ${x.descrizione}`}
                                />
                              </label>
                            ) : (
                              <span className="segnaposto-casella" aria-hidden="true" />
                            )}
                          </td>
                        )}
                        <td>
                          <Link to={historyHref(id!, x.storico)}>{x.descrizione}</Link>
                          {!!x.altroProgramma?.ricette && (
                            <div>
                              <PastTag c={x} />
                            </div>
                          )}
                        </td>
                        <td className="codice">{x.codice ?? '—'}</td>
                        <td>{countsText(x)}</td>
                        <td>{x.ultimi12Mesi}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          );
        })}
      {services.data && canRenew && list.some((x) => x.codice) && (
        <div className="riquadro">
          <div className="azioni">
            <button
              type="button"
              className="pulsante pulsante-primario"
              disabled={picked.length === 0 || busy}
              onClick={() => void renew()}
            >
              <Icon name="ripeti" />
              <span>
                Prescrivi di nuovo{' '}
                {picked.length === 0
                  ? 'le voci scelte'
                  : picked.length === 1
                    ? '1 voce'
                    : `${picked.length} voci`}
              </span>
            </button>
          </div>
          <p className="aiuto">
            Le voci scelte vanno nella ricetta specialistica in corso, dal catalogo in vigore oggi,
            da rivedere e firmare. Su ogni ricetta stanno al più otto prestazioni della stessa
            branca, e branche diverse vanno su ricette distinte: le altre ricette si preparano dopo.
            Le voci senza codice del catalogo si cercano nella ricetta.
          </p>
          <ErrorMessage error={renewError} />
          {outcome && <ServiceRenewalNotice outcome={outcome} />}
        </div>
      )}
      {services.data && (
        <PastPrescriptionsSection
          patientId={id!}
          kind="prestazione"
          items={services.data.ricettePassate ?? []}
          canWrite={services.data.puoRegistrare === true}
          onChanged={services.reload}
        />
      )}
      <p className="aiuto">
        Visite: le prestazioni la cui descrizione nel catalogo comincia con «visita», «prima visita»
        o «televisita», o che dopo un trattino nominano la visita. Tutte le altre sono esami e altre
        prestazioni.
      </p>
    </>
  );
}
