import type { HomeCareCatalog } from '@mmg/reference';
import type { HomeVisitItem } from '../db/schema';
import { HttpError } from '../http/errors';

/** L'accesso a domicilio come lo scrive il medico nella nota del diario (D353). */
export interface HomeVisitInput {
  inizio: string;
  fine: string;
  /** Codice del tipo di assistenza; vuoto per una visita fuori dai programmi. */
  assistenza?: string | null;
  /** Codici delle voci da rendicontare, del tipo di assistenza scelto. */
  voci?: readonly string[];
}

/** L'accesso pronto da scrivere: voci e compensi presi dal catalogo in uso. */
export interface ResolvedHomeVisit {
  startTime: string;
  endTime: string;
  careType: string | null;
  careName: string | null;
  items: HomeVisitItem[];
  catalogVersion: string;
}

const PREFIX = 'Accesso a domicilio';

/**
 * Controlli formali dell'accesso e voci dal catalogo dello studio (D353). Il catalogo dice che cosa
 * si rendiconta e con quale compenso; il programma non sceglie per il medico (regola 3).
 */
export function resolveHomeVisit(
  catalog: HomeCareCatalog,
  input: HomeVisitInput,
): ResolvedHomeVisit {
  if (input.fine <= input.inizio)
    throw new HttpError(400, `${PREFIX}: l’ora di fine viene dopo l’ora di inizio`);
  const codes = input.voci ?? [];
  if (new Set(codes).size !== codes.length)
    throw new HttpError(400, `${PREFIX}: ogni voce si sceglie una volta sola`);
  const base = {
    startTime: input.inizio,
    endTime: input.fine,
    catalogVersion: catalog.versione,
  };
  if (!input.assistenza) {
    if (codes.length)
      throw new HttpError(
        400,
        `${PREFIX}: le voci da rendicontare vanno con il tipo di assistenza`,
      );
    return { ...base, careType: null, careName: null, items: [] };
  }
  const care = catalog.assistenze.find((a) => a.codice === input.assistenza);
  if (!care)
    throw new HttpError(
      400,
      `${PREFIX}: il tipo di assistenza «${input.assistenza}» non c’è nel catalogo delle cure domiciliari dello studio`,
    );
  const items = codes.map((code): HomeVisitItem => {
    const item = catalog.voci.find((v) => v.codice === code);
    if (!item)
      throw new HttpError(
        400,
        `${PREFIX}: la voce «${code}» non c’è nel catalogo delle cure domiciliari dello studio`,
      );
    if (item.assistenza !== care.codice)
      throw new HttpError(400, `${PREFIX}: la voce «${code}» non è dell’assistenza ${care.codice}`);
    return {
      codice: item.codice,
      descrizione: item.descrizione,
      compenso: item.compenso,
      fonte: item.fonte,
    };
  });
  return { ...base, careType: care.codice, careName: care.nome, items };
}

/** L'accesso come si legge nella cartella e nel riepilogo. */
export interface HomeVisitView {
  inizio: string;
  fine: string;
  assistenza: { codice: string; nome: string } | null;
  voci: HomeVisitItem[];
  catalogo: string;
}

export function homeVisitView(r: {
  startTime: string;
  endTime: string;
  careType: string | null;
  careName: string | null;
  items: HomeVisitItem[];
  catalogVersion: string;
}): HomeVisitView {
  return {
    inizio: r.startTime,
    fine: r.endTime,
    assistenza: r.careType ? { codice: r.careType, nome: r.careName ?? r.careType } : null,
    voci: r.items,
    catalogo: r.catalogVersion,
  };
}
