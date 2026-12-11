import { cardMatchesExam } from '@mmg/domain/lab-cards';
import type { MeasureKey } from '@mmg/domain/clinical';
import {
  GUIDELINE_CARDS_URL,
  LAB_METHOD_NOTE,
  type ExamGuidelineCard,
  type GuidelineCard,
  type LabLimit,
} from '../lib/guidelines';
import type { SourceTableFile } from '../lib/scales';
import { useApi } from '../lib/useApi';
import { labRange } from '../pages/ClinicalEntriesPage';
import { ErrorMessage } from './common';
import { GuidelineCardView } from './GuidelineCard';
import { SourceProvenance, SourceTableView } from './SourceTable';

/** Le schede delle linee guida che vanno con l'esame scritto nei campi: stesso nome o codice, stessa unità. */
export function cardsForExam(
  cards: GuidelineCard[],
  exam: { esame: string; unita?: string | null; codiceLoinc?: string | null },
): ExamGuidelineCard[] {
  if (!exam.esame.trim()) return [];
  return cards.filter(
    (c): c is ExamGuidelineCard => c.forma !== 'pressione' && cardMatchesExam(c.esami, exam),
  );
}

/**
 * L'intervallo previsto sotto i campi di un esame del referto (D470): quello che stampa il
 * laboratorio, dai campi qui sopra, e le schede delle linee guida che vanno con l'esame, uguali per
 * ogni paziente. Sono riportati, non confrontati: il valore scritto non va sulla banda e il
 * programma non sceglie la fascia (D368, punto 3); in giallo solo il limite scelto dal medico.
 */
export function ExamExpectedRange({
  id,
  row,
  cards,
  limits = [],
  female = false,
}: {
  id: string;
  row: {
    esame: string;
    unita?: string | null;
    codiceLoinc?: string | null;
    minimo?: string | null;
    massimo?: string | null;
    intervallo?: string | null;
  };
  /** Le schede del servizio; null finché non arrivano. */
  cards: GuidelineCard[] | null;
  limits?: LabLimit[];
  female?: boolean;
}) {
  if (!row.esame.trim()) return null;
  const range = labRange(row);
  const matching = cards ? cardsForExam(cards, row) : [];
  return (
    <div className="intervallo-previsto" id={id}>
      <h4 className="intervallo-previsto-titolo">Intervallo previsto</h4>
      <p>
        <span className="intervallo-previsto-voce">Dal referto del laboratorio</span>{' '}
        {range ? (
          <b className="intervallo-previsto-valore">{range}</b>
        ) : (
          <span className="tenue">
            non ancora scritto: si copia dal referto in «Min.» e «Max.», o com’è scritto.
          </span>
        )}
      </p>
      {cards && matching.length === 0 && (
        <p className="aiuto">
          Per questo esame non c’è una scheda di una linea guida: vale l’intervallo del referto.
        </p>
      )}
      {matching.length > 0 && <p className="aiuto">{LAB_METHOD_NOTE}</p>}
      {matching.map((c) => {
        const limit = limits.find((l) => l.scheda === c.chiave && l.versione === c.versione);
        return (
          <GuidelineCardView
            key={c.chiave}
            card={c}
            chosen={limit?.fascia ?? null}
            female={female}
          />
        );
      })}
    </div>
  );
}

/** I parametri che hanno una tabella o una scheda delle fonti, con l'id del riquadro sotto i campi. */
export const MEASURE_RANGE_IDS: Partial<Record<MeasureKey, string>> = {
  pressione_sistolica: 'intervallo-previsto-pressione',
  pressione_diastolica: 'intervallo-previsto-pressione',
  bmi: 'intervallo-previsto-bmi',
};

/**
 * Sotto i campi dei Parametri (D470), aperte: le classi della pressione dell'ESH 2023 (D445) e le
 * classi del BMI dell'OMS (D383), uguali per ogni paziente, senza la classe del valore scritto.
 * Solo per i parametri che lo studio mostra.
 */
export function MeasureExpectedRanges({ keys }: { keys: string[] }) {
  const pressure = keys.includes('pressione_sistolica') || keys.includes('pressione_diastolica');
  const bmi = keys.includes('bmi');
  const cards = useApi<{ schede: GuidelineCard[] }>(pressure ? GUIDELINE_CARDS_URL : null);
  const table = useApi<{ tabella: SourceTableFile }>(bmi ? '/api/tabelle-fonti/bmi-oms' : null);
  if (!pressure && !bmi) return null;
  const card = cards.data?.schede.find((c) => c.chiave === 'pressione-esh-2023');
  const file = table.data?.tabella;
  return (
    <section className="intervalli-parametri" aria-labelledby="titolo-intervalli-parametri">
      <h3 id="titolo-intervalli-parametri">Intervalli previsti, dalle fonti</h3>
      <p className="aiuto">
        Le tabelle delle fonti, uguali per ogni paziente: il programma non colloca il valore scritto
        in una classe.
      </p>
      {pressure && (
        <div className="intervallo-previsto" id={MEASURE_RANGE_IDS.pressione_sistolica}>
          {card ? <GuidelineCardView card={card} /> : <ErrorMessage error={cards.error} />}
        </div>
      )}
      {bmi && (
        <div className="intervallo-previsto" id={MEASURE_RANGE_IDS.bmi}>
          {file ? (
            <>
              <SourceTableView table={file.tabella_fonte} />
              <details className="fonte-tabella">
                <summary>La fonte</summary>
                <SourceProvenance p={file} level={4} />
              </details>
            </>
          ) : (
            <ErrorMessage error={table.error} />
          )}
        </div>
      )}
    </section>
  );
}
