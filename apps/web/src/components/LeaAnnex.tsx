import { Fragment } from 'react';
import { useApi } from '../lib/useApi';
import { DataVersions, ErrorMessage, Loading, type DatasetVersion } from './common';

/** Gli allegati del DPCM LEA che il programma mostra (D350); «10» comprende 10A, 10B e 10C. */
export type LeaAnnexId = '4A' | '9' | '10';

export const LEA_ANNEX_TITLES: Record<LeaAnnexId, string> = {
  '4A': 'Allegato 4A · fattori di rischio per la densitometria ossea',
  '9': 'Allegato 9 · assistenza termale',
  '10': 'Allegato 10 · tutela della maternità e gravidanza',
};

interface Entry {
  allegato: string;
  sezione: string;
  sottosezione: string | null;
  gruppo: string | null;
  tipo: 'testo' | 'criterio' | 'diagnosi' | 'forma_clinica' | 'prestazione';
  simbolo: string | null;
  codice: string | null;
  descrizione: string;
  condizione: string | null;
  nota: string | null;
}

/** «4A»: la nota 29 del nomenclatore rimanda all'allegato 4A con «allegato 4 A» (D276, D350). */
export const leaAnnexIn = (noteText: string): LeaAnnexId | null =>
  /\ballegato\s*4\s*A\b/i.test(noteText) ? '4A' : null;

/**
 * Un allegato del DPCM LEA come stampato (D350), nell'ordine del PDF: i titoli quando cambiano, poi
 * le voci con codice, descrizione, condizione e nota. Il programma non sceglie fra le voci: le
 * mostra, e il medico decide se valgono per il paziente.
 */
export function LeaAnnex({ annex, compact = false }: { annex: LeaAnnexId; compact?: boolean }) {
  const r = useApi<{
    voci: Entry[];
    disponibile: boolean;
    atto: string | null;
    controllatoDa: string | null;
    versioni: DatasetVersion[];
  }>(`/api/lea/allegati/${annex}`);
  if (r.loading && !r.data) return <Loading what="allegato" />;
  if (!r.data) return <ErrorMessage error={r.error} />;
  if (!r.data.disponibile)
    return (
      <p className="tenue">
        L’allegato non è ancora in uso: la trascrizione entra quando una persona l’ha controllata.
      </p>
    );
  let last: Partial<Entry> = {};
  return (
    <div className="allegato-lea">
      {!compact && <DataVersions versions={r.data.versioni} label="Allegati dei LEA" compact />}
      {r.data.atto && <p className="tenue">{r.data.atto}</p>}
      {r.data.voci.map((v, i) => {
        const newSection = v.sezione !== last.sezione || v.allegato !== last.allegato;
        const heads = {
          sezione: newSection,
          sottosezione: !!v.sottosezione && (newSection || v.sottosezione !== last.sottosezione),
          // Nel 4A il gruppo è la lettera della voce sopra («c.»): le voci vanno solo rientrate.
          gruppo: !!v.gruppo && v.tipo !== 'criterio' && v.gruppo !== last.gruppo,
        };
        last = v;
        return (
          <Fragment key={i}>
            {heads.sezione && (
              <h3 className="allegato-sezione">
                {v.allegato !== annex ? `${v.allegato} · ` : ''}
                {v.sezione}
              </h3>
            )}
            {heads.sottosezione && <h4 className="allegato-sottosezione">{v.sottosezione}</h4>}
            {heads.gruppo && <p className="allegato-gruppo">{v.gruppo}</p>}
            <div
              className={`allegato-voce${v.gruppo && !v.codice ? ' allegato-voce-rientro' : ''}`}
            >
              {(v.simbolo || v.codice) && (
                <span className="codice">{[v.simbolo, v.codice].filter(Boolean).join(' ')} </span>
              )}
              <span>{v.descrizione}</span>
              {v.condizione && <div className="tenue">{v.condizione}</div>}
              {v.nota && <div className="tenue">Nota: {v.nota}</div>}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
