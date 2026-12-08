/**
 * Le licenze ammesse per le dipendenze che entrano nei programmi (regola 2, NF4.14): solo
 * permissive, e OFL per i caratteri. Le usano la prova delle provenienze per il programma web e
 * quella del programma per lo scanner, che ammette in più la LGPL per le librerie di NAPS2 (D419).
 */
export const ALLOWED_LICENSES: ReadonlySet<string> = new Set([
  'MIT',
  'ISC',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'Zlib',
  'OFL-1.1',
]);

/** Una licenza SPDX, anche composta («(MIT AND Zlib)»): ogni parte dev'essere ammessa. */
export function licenseAllowed(
  expression: string,
  allowed: ReadonlySet<string> = ALLOWED_LICENSES,
): boolean {
  const parts = expression
    .replace(/[()]/g, ' ')
    .split(/\s+(?:AND|OR)\s+|\s+/)
    .filter(Boolean);
  return parts.length > 0 && parts.every((p) => allowed.has(p));
}
