/** Errore con codice HTTP e messaggio in chiaro per l'interfaccia, con dettagli facoltativi. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/**
 * Un errore di chi chiede che Fastify solleva prima della rotta (corpo che non è JSON, troppo
 * grande, di un tipo non ammesso): ha un codice di stato fra 400 e 499.
 */
export function isClientError(err: unknown): err is Error & { statusCode: number } {
  const status = (err as { statusCode?: unknown } | null)?.statusCode;
  return err instanceof Error && typeof status === 'number' && status >= 400 && status < 500;
}
