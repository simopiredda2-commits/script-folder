import { Link, useParams } from 'react-router';
import { Notice, PageHeader } from '../components/common';
import { useBand } from '../components/PatientLayout';
import { visibleModuleGroups } from '../lib/recordModules';
import { useSession } from '../lib/session';
import { useApi } from '../lib/useApi';
import type { Patient, Summary } from './RecordPage';

/**
 * Certificati e moduli (D434): i certificati e i moduli della cartella divisi per ente, ognuno con
 * una riga che dice a che cosa serve. La segreteria vede solo «Altri certificati»: gli altri
 * contengono dati sanitari. La scheda di morte c'è solo se lo studio la compila.
 */
export function CertificatesModulesPage() {
  const { id = '' } = useParams();
  const { isDoctor, state } = useSession();
  const deathCertificates = state.status === 'ready' && state.me.schedaDiMorte === true;
  const record = useApi<{ paziente: Patient; riepilogo?: Summary | null }>(`/api/pazienti/${id}`);
  useBand(record.data?.paziente, record.data?.riepilogo);
  const name = record.data
    ? `${record.data.paziente.firstName} ${record.data.paziente.lastName}`
    : 'Paziente';
  const groups = visibleModuleGroups(isDoctor, deathCertificates);

  return (
    <>
      <PageHeader
        title="Certificati e moduli"
        trail={
          <>
            <Link to="/pazienti">Pazienti</Link> <span aria-hidden="true">/</span>{' '}
            <Link to={`/pazienti/${id}`}>{name}</Link> <span aria-hidden="true">/</span>{' '}
            <span>Certificati e moduli</span>
          </>
        }
      />
      {!isDoctor && (
        <Notice kind="info">
          Gli altri certificati e moduli contengono dati sanitari: li prepara il medico.
        </Notice>
      )}
      <div className="moduli-enti">
        {groups.map((g) => {
          const key = g.title.toLowerCase();
          return (
            <section key={key} className="riquadro" aria-labelledby={`moduli-${key}`}>
              <h2 id={`moduli-${key}`}>{g.title}</h2>
              <ul className="moduli-voci">
                {g.entries.map((e) => (
                  <li key={e.to}>
                    <Link to={`/pazienti/${id}/${e.to}`} aria-describedby={`modulo-${e.to}`}>
                      {e.label}
                    </Link>
                    <p id={`modulo-${e.to}`}>{e.description}</p>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
