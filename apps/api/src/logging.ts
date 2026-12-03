import type { FastifyRequest, FastifyServerOptions } from 'fastify';

/**
 * Registro tecnico del servizio (D324, procedura per gli incidenti di SCRIPT): le righe che il
 * servizio scrive sull'uscita standard per chi lo gestisce. Non è il registro degli accessi, che
 * sta nel database, e non deve contenere dati dei pazienti:
 *
 * - delle richieste si scrivono il metodo, la rotta (il modello del percorso, «/api/pazienti/:id»)
 *   e l'indirizzo di chi chiede. Non l'indirizzo della richiesta: la ricerca dei pazienti ci
 *   passa il testo cercato (nome, codice fiscale, telefono) e i percorsi hanno gli identificativi
 *   dei pazienti e i codici cercati;
 * - degli errori si scrivono tipo, codici, nomi dello schema e righe del codice. Il messaggio si
 *   scrive solo dove si sa che non ha valori: la query di Drizzle senza i parametri («params: …»)
 *   e il messaggio di PostgreSQL senza il valore che cita quando un dato non è del tipo giusto (il
 *   dettaglio, «Key (…)=(…)» o «Failing row contains …», non si scrive mai). Gli altri messaggi
 *   possono avere valori (JSON.parse cita il testo ricevuto, Node cita l'argomento sbagliato, un
 *   errore del programma può citare un dato) e non si scrivono;
 * - una richiesta senza rotta non scrive niente del suo indirizzo (`app.ts`, «setNotFoundHandler»).
 *
 * I messaggi dei trigger del database sono testi fissi o stati: lo controlla una prova sulle
 * migrazioni (`test/registro-tecnico.test.ts`).
 */

/** Le proprietà di un errore che si scrivono: codici e nomi dello schema, mai valori. */
const ERROR_FIELDS = [
  'code',
  'errno',
  'syscall',
  'statusCode',
  'severity',
  'constraint',
  'schema',
  'table',
  'column',
  'dataType',
  'routine',
] as const;

/** Quanto si scende nelle cause di un errore. */
const MAX_CAUSES = 3;

/** Al posto del valore che PostgreSQL cita fra virgolette. */
export const OMITTED_VALUE = '«valore non scritto»';

export interface LoggedError {
  type: string;
  message: string;
  stack: string;
  [field: string]: unknown;
}

type ErrorRecord = Error & Record<string, unknown>;

/** Un errore di PostgreSQL: severità e codice SQLSTATE di cinque caratteri. */
function isPostgresError(e: ErrorRecord): boolean {
  return (
    typeof e.severity === 'string' && typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)
  );
}

/** Il messaggio, solo dove si sa che non ha valori; negli altri casi niente. */
function safeMessage(e: ErrorRecord): string {
  // Drizzle: la query ha i segnaposto ($1, $2…), i valori sono nei parametri.
  if (typeof e.query === 'string' && Array.isArray(e.params)) return `Failed query: ${e.query}`;
  if (isPostgresError(e)) {
    // Classe 22 (dati non validi): PostgreSQL cita il valore fra virgolette, anche più d'una volta
    // e con le virgolette dentro. Si toglie tutto, dalla prima all'ultima.
    if ((e.code as string).startsWith('22')) return e.message.replace(/"[\s\S]*"/, OMITTED_VALUE);
    return e.message;
  }
  return '';
}

/** Il nome della classe dell'errore: per PostgreSQL «DatabaseError», non il suo «error». */
function errorType(e: ErrorRecord): string {
  const name = (e.constructor as { name?: unknown } | undefined)?.name;
  return typeof name === 'string' && name && name !== 'Object' ? name : e.name || 'Error';
}

/** Un errore per il registro tecnico, con le cause. Qualcosa che non è un errore: solo il tipo. */
export function loggedError(err: unknown, depth = 0): LoggedError {
  if (!(err instanceof Error)) return { type: typeof err, message: '', stack: '' };
  const e = err as ErrorRecord;
  const type = errorType(e);
  const message = safeMessage(e);
  // Del testo dello stack restano le righe del codice: la prima ripete il messaggio intero.
  const frames = (typeof e.stack === 'string' ? e.stack.split('\n') : []).filter((line) =>
    /^\s+at /.test(line),
  );
  const out: LoggedError = {
    type,
    message,
    stack: [message ? `${type}: ${message}` : type, ...frames].join('\n'),
  };
  for (const field of ERROR_FIELDS) {
    const value = e[field];
    if (typeof value === 'string' || typeof value === 'number') out[field] = value;
  }
  if (e.cause !== undefined && depth < MAX_CAUSES) out.cause = loggedError(e.cause, depth + 1);
  return out;
}

/** Le opzioni del registro tecnico per Fastify; le prove gli passano un flusso da leggere. */
export function technicalLogOptions(
  stream?: NodeJS.WritableStream,
): Exclude<FastifyServerOptions['logger'], boolean | undefined> {
  return {
    level: 'info',
    ...(stream ? { stream } : {}),
    serializers: {
      // Fastify passa la sua richiesta, non quella di Node: ha la rotta e l'indirizzo del cliente.
      req: (req: FastifyRequest) => ({
        method: req.method,
        route: req.routeOptions.url ?? null,
        remoteAddress: req.ip,
      }),
      err: (err) => loggedError(err),
    },
  };
}
