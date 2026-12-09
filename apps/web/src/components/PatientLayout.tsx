import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useParams } from 'react-router';
import { MODULE_PAGES } from '../lib/recordModules';
import { useSession } from '../lib/session';
import { useMoreBelow } from '../lib/useMoreBelow';
import type { Patient, Summary } from '../pages/RecordPage';
import { Icon, type IconName } from './Icon';
import { PatientFacts } from './PatientFacts';

/** I dati della testata, come li ha caricati la pagina aperta. */
export interface BandData {
  patient: Patient;
  summary?: Summary | null;
}

const BandContext = createContext<((band: BandData) => void) | null>(null);

/**
 * Dentro la cartella (D244) la pagina non mostra la testata: la passa alla fascia fissa del
 * contenitore. Fuori dalla cartella (le prove dei singoli componenti) non c'è chi la riceve.
 */
export function useBandPublisher() {
  return useContext(BandContext);
}

/**
 * Per le pagine della cartella che non mostrano la testata (certificati di malattia, schema
 * orario): passano alla fascia il paziente che hanno già caricato.
 */
export function useBand(patient: Patient | undefined, summary?: Summary | null) {
  const publish = useBandPublisher();
  useEffect(() => {
    if (patient) publish?.({ patient, summary });
  }, [publish, patient, summary]);
}

interface Section {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
  doctorOnly?: boolean;
  /** Le scorciatoie per prescrivere, in testa al menu; la prima è il pulsante principale. */
  prescribe?: 'primary' | true;
  /** Altre pagine della cartella in cui la voce resta evidenziata. */
  also?: readonly string[];
}

/** Un gruppo del menu (D434): il titolo e le sue voci; senza titolo le scorciatoie in testa. */
interface SectionGroup {
  title?: string;
  sections: readonly Section[];
}

/**
 * Il menu della cartella: prima le scorciatoie per prescrivere (erano nel riepilogo) e il
 * riepilogo, poi le voci in sei gruppi con il titolo (D434). I nomi dicono che cosa si fa: i
 * risultati da una parte, le visite e gli esami da prescrivere dall'altra (D282). I certificati
 * e i moduli hanno una voce sola, con la loro pagina divisa per ente.
 */
export const RECORD_GROUPS: readonly SectionGroup[] = [
  {
    sections: [
      // I farmaci prescritti stanno nella ricetta (D246): la loro pagina completa resta sotto questa voce.
      {
        to: 'ricetta',
        label: 'Nuova ricetta',
        icon: 'ricette',
        prescribe: 'primary',
        also: ['farmaci'],
      },
      {
        to: 'specialistica',
        label: 'Visite ed esami da prescrivere',
        icon: 'specialistica',
        prescribe: true,
      },
      { to: 'certificati', label: 'Certificati', icon: 'firma', prescribe: true, doctorOnly: true },
      { to: '', label: 'Riepilogo', icon: 'info', end: true },
    ],
  },
  {
    title: 'Clinica',
    sections: [
      { to: 'voci', label: 'Voci cliniche', icon: 'storico' },
      { to: 'scale', label: 'Scale e punteggi', icon: 'esami' },
    ],
  },
  {
    title: 'Misure ed esami',
    sections: [
      { to: 'parametri', label: 'Parametri', icon: 'esami' },
      // I valori del glucometro del paziente (D424).
      { to: 'glicemie', label: 'Glicemie del paziente', icon: 'esami' },
      { to: 'esami', label: 'Risultati degli esami', icon: 'esami' },
    ],
  },
  {
    title: 'Terapie',
    sections: [
      { to: 'piani', label: 'Piani terapeutici', icon: 'terapia' },
      // Il diario della terapia anticoagulante orale (D422).
      { to: 'tao', label: 'Terapia anticoagulante (TAO)', icon: 'terapia' },
      { to: 'presidi', label: 'Presidi', icon: 'terapia' },
    ],
  },
  {
    title: 'Prestazioni',
    sections: [
      { to: 'visite-ed-esami', label: 'Visite ed esami prescritti', icon: 'specialistica' },
      { to: 'seguito', label: 'Seguito delle prestazioni', icon: 'specialistica' },
      { to: 'prestazioni-aggiuntive', label: 'Prestazioni aggiuntive', icon: 'firma' },
    ],
  },
  {
    title: 'Documenti',
    sections: [
      // Una voce sola per i certificati e i moduli, evidenziata anche nelle loro pagine (D434).
      {
        to: 'certificati-e-moduli',
        label: 'Certificati e moduli',
        icon: 'elenco',
        also: MODULE_PAGES,
      },
      { to: 'profilo-sanitario', label: 'Profilo sanitario sintetico', icon: 'archivio' },
      {
        to: 'fascicolo-regionale',
        label: 'Fascicolo regionale',
        icon: 'archivio',
        doctorOnly: true,
      },
    ],
  },
  {
    title: 'Paziente',
    sections: [
      { to: 'amministrazione', label: 'Dati amministrativi', icon: 'pazienti' },
      { to: 'privacy', label: 'Privacy', icon: 'lucchetto' },
      // Lo legge il titolare dell'archivio (audit D259); agli altri la pagina lo dice.
      { to: 'registro', label: 'Registro degli accessi', icon: 'lucchetto', doctorOnly: true },
    ],
  },
];

/**
 * La cartella del paziente (D244): una fascia fissa con nome e dati in una riga, allergie ed
 * esenzioni in corso; il menu sempre in vista, con le scorciatoie per prescrivere in testa e la voce aperta
 * evidenziata; accanto, la pagina scelta. Sul computer e sul tablet in orizzontale la cornice è alta
 * quanto lo schermo e scorre solo il contenuto.
 */
export function PatientLayout() {
  const { id } = useParams<{ id: string }>();
  const { isDoctor } = useSession();
  const [band, setBand] = useState<BandData | null>(null);
  // La testata resta quella dell'ultima pagina del paziente finché la nuova non è pronta: niente
  // fascia che sparisce e ricompare a ogni cambio di pagina (D244).
  const shown = band && band.patient.id === id ? band : null;
  const base = `/pazienti/${id}`;
  const content = useRef<HTMLDivElement>(null);
  const markContent = useMoreBelow();
  const contentRef = useCallback(
    (node: HTMLDivElement | null) => {
      content.current = node;
      markContent(node);
    },
    [markContent],
  );
  const { pathname, hash } = useLocation();

  // Il contenuto scorre nel suo riquadro, che resta lo stesso da una voce all'altra: a ogni voce
  // nuova, e a ogni sezione nuova dei dati amministrativi (#sezione), si riparte dall'alto.
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [pathname, hash]);

  useEffect(() => {
    document.documentElement.classList.add('cartella-aperta');
    return () => document.documentElement.classList.remove('cartella-aperta');
  }, []);

  return (
    <BandContext.Provider value={setBand}>
      <div className="cartella">
        {/* Il nome apre la riga dei dati, piccolo come loro: nessun titolo grande che ripeta il
            nome della linguetta (richieste di Simone del 23/11/2026). */}
        <div
          className="cartella-fascia"
          role="region"
          aria-label={
            shown ? `Paziente: ${shown.patient.firstName} ${shown.patient.lastName}` : 'Paziente'
          }
        >
          {shown && <PatientFacts patient={shown.patient} summary={shown.summary} withName />}
        </div>
        <div className="cartella-corpo">
          <RecordMenu base={base} doctor={isDoctor} />
          {/* Il riquadro scorre da solo (D244): si raggiunge anche da tastiera, per scorrerlo con
              le frecce quando non ha collegamenti o campi (WCAG 2.1.1). */}
          <div
            className="cartella-contenuto ombre-scorrimento"
            ref={contentRef}
            role="region"
            aria-label="Contenuto della cartella"
            tabIndex={0}
          >
            <Outlet />
          </div>
        </div>
      </div>
    </BandContext.Provider>
  );
}

/**
 * Il menu delle voci, sempre in vista; la voce aperta è evidenziata e, nella striscia, in vista.
 * Ogni gruppo è un elenco con il nome del suo titolo (D434).
 */
function RecordMenu({ base, doctor }: { base: string; doctor: boolean }) {
  const list = useRef<HTMLUListElement>(null);
  const markMenu = useMoreBelow();
  const { pathname } = useLocation();
  const ids = useId();
  useEffect(() => {
    // Nella striscia orizzontale (schermi stretti) la voce aperta entra nel riquadro, senza
    // spostare la pagina in verticale.
    const ul = list.current;
    const current = ul?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!ul || !current || ul.scrollWidth <= ul.clientWidth) return;
    const left = current.offsetLeft - ul.offsetLeft;
    if (left < ul.scrollLeft || left + current.offsetWidth > ul.scrollLeft + ul.clientWidth)
      ul.scrollLeft = Math.max(0, left - 16);
  }, [pathname]);
  const item = (s: Section) => {
    const path = s.to ? `${base}/${s.to}` : base;
    // La voce aperta: la sua pagina (e quelle sotto, se non è «end»), o una di `also`.
    const here =
      pathname === path ||
      (!s.end && pathname.startsWith(`${path}/`)) ||
      (s.also ?? []).some(
        (x) => pathname === `${base}/${x}` || pathname.startsWith(`${base}/${x}/`),
      );
    return (
      <li key={s.label} className={s.prescribe ? 'menu-cartella-prescrivi' : undefined}>
        <Link
          to={path}
          aria-current={here ? 'page' : undefined}
          className={
            s.prescribe === 'primary'
              ? 'menu-cartella-voce menu-cartella-primaria'
              : 'menu-cartella-voce'
          }
        >
          <Icon name={s.icon} />
          <span>{s.label}</span>
        </Link>
      </li>
    );
  };
  return (
    <nav
      className="menu-cartella ombre-scorrimento"
      aria-label="Sezioni della cartella"
      ref={markMenu}
    >
      <ul ref={list}>
        {RECORD_GROUPS.map((g, i) => {
          const shown = g.sections.filter((s) => doctor || !s.doctorOnly);
          if (!g.title) return shown.map(item);
          if (shown.length === 0) return null;
          const title = `${ids}-gruppo-${i}`;
          return (
            <li key={g.title} className="menu-cartella-gruppo">
              <span className="menu-cartella-titolo" id={title}>
                {g.title}
              </span>
              <ul aria-labelledby={title}>{shown.map(item)}</ul>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
