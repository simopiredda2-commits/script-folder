/**
 * Famiglie dei codici di esenzione (D190). Un catalogo delle esenzioni dice che un codice non
 * esiste solo per le famiglie che contiene: con le sole malattie croniche dell'allegato 8 del
 * DPCM LEA, un'esenzione per reddito o per gravidanza non è «inesistente», è non nota, e R9 non
 * la blocca per questo.
 *
 * - codici che cominciano con una cifra: malattie croniche e invalidanti (013, 013.250, 0A31…);
 * - codici che cominciano con R e una lettera: malattie rare (RA0010, RBG010…);
 * - gli altri: le lettere iniziali (E01 → E, M50 → M).
 */
export function exemptionFamily(code: string): string {
  const c = code.trim().toUpperCase();
  if (/^\d/.test(c)) return 'croniche';
  if (/^R[A-Z]/.test(c)) return 'rare';
  return /^[A-Z]+/.exec(c)?.[0] ?? c;
}

/**
 * Voci delle prestazioni di un'esenzione (D338): una prestazione ha il codice del nomenclatore, una
 * voce senza codice (visita di controllo, testo) ha la descrizione. Una voce che non è né l'una né
 * l'altra non dice che cosa l'esenzione comprende: ferma l'importazione.
 */
export function exemptionServiceProblems(
  records: readonly Record<string, unknown>[],
): { index: number; field: string; problem: string }[] {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const problems: { index: number; field: string; problem: string }[] = [];
  records.forEach((r, index) => {
    const exemption = text(r.exemptionCode);
    if (r.entryType === 'prestazione' && !text(r.serviceCode))
      problems.push({
        index,
        field: 'serviceCode',
        problem: `${exemption}: prestazione senza il codice`,
      });
    if (r.entryType !== 'prestazione' && !text(r.description))
      problems.push({
        index,
        field: 'description',
        problem: `${exemption}: voce senza codice e senza descrizione`,
      });
  });
  return problems;
}

/**
 * Voci degli allegati 4A, 9 e 10 del DPCM LEA (D350): una diagnosi ha il codice ICD-9-CM, una forma
 * clinica il codice dell'allegato (la diagnosi con una lettera, come 654.6A), una prestazione il
 * codice; un testo e un criterio non hanno un codice da cercare. Altrimenti la voce non si
 * ritroverebbe dal codice: ferma l'importazione.
 */
export function leaListProblems(
  records: readonly Record<string, unknown>[],
): { index: number; field: string; problem: string }[] {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const FORMS: Record<string, [RegExp, string]> = {
    diagnosi: [/^\d{3}(?:\.\d{1,2})?$/, 'codice ICD-9-CM (per esempio 715.0)'],
    forma_clinica: [
      /^\d{3}\.\d{1,2}[A-Z]$/,
      'codice ICD-9-CM con una lettera (per esempio 654.6A)',
    ],
    prestazione: [
      /^[0-9A-Z]{2}\.[0-9A-Z]{1,2}(?:\.[0-9A-Z]{1,2})?(?:\.A)?$/,
      'codice della prestazione',
    ],
  };
  const problems: { index: number; field: string; problem: string }[] = [];
  records.forEach((r, index) => {
    const form = FORMS[text(r.entryType)];
    const code = text(r.code);
    const where = `allegato ${text(r.annex)}, voce ${String(r.position)}`;
    if (form && !form[0].test(code))
      problems.push({
        index,
        field: 'code',
        problem: code
          ? `${where}: «${code}» non è un ${form[1]}`
          : `${where}: ${text(r.entryType)} senza il codice`,
      });
  });
  return problems;
}
