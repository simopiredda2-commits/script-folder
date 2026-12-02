/**
 * Impronta dei moduli del CDA2 e del colloquio con il Gateway FSE 2.0 (D305).
 *
 * Il README di `ministero-salute/it-fse-accreditamento-v2` («Gestione equivalenza versione
 * software») permette di dichiarare equivalente a una versione già accreditata un rilascio che
 * non ha cambiato il codice dei moduli che trattano i CDA2 e parlano con il Gateway, con la
 * stessa gestione degli errori. Qui c'è l'elenco di quei moduli e l'impronta del loro contenuto,
 * registrata in `accreditamento/impronta-moduli.json`: una prova la ricalcola. Se cambia, il
 * rilascio non è equivalente e la fase 1 va rifatta; l'impronta si aggiorna con
 *
 *   pnpm --filter @mmg/integrations accreditamento:impronta
 *
 * e il cambiamento si annota in `docs/avanzamento.md`.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Radice del repository. */
export const REPO_ROOT = join(import.meta.dirname, '..', '..', '..', '..');

export const FINGERPRINT_FILE = join(
  REPO_ROOT,
  'packages',
  'integrations',
  'accreditamento',
  'impronta-moduli.json',
);

/** I moduli che fanno il documento, i controlli prima dell'invio, le chiamate e gli errori. */
export const ACCREDITED_MODULES: readonly string[] = [
  // Il documento CDA2 e i suoi codici.
  'packages/integrations/src/fse/cda.ts',
  'packages/integrations/src/fse/dictionaries.ts',
  // Il PDF con il CDA allegato e la firma PAdES; certificati e DER.
  'packages/integrations/src/fse/pdf.ts',
  'packages/integrations/src/fse/signer.ts',
  'packages/integrations/src/fse/x509.ts',
  'packages/integrations/src/fse/der.ts',
  // Il colloquio con il Gateway: token e chiamate.
  'packages/integrations/src/fse/jwt.ts',
  'packages/integrations/src/fse/gateway.ts',
  // I controlli prima dell'invio, con i file ufficiali (impronte in SHA256SUMS).
  'packages/integrations/src/fse/schematron.ts',
  'packages/integrations/src/fse/xsd.ts',
  'packages/integrations/fse-ufficiale/SHA256SUMS',
  // Nel servizio: il Profilo dai dati della cartella, il PDF leggibile, le chiamate, la gestione
  // degli errori e i messaggi al medico, il collegamento al Gateway.
  'apps/api/src/fse/compose.ts',
  'apps/api/src/fse/pdf.ts',
  'apps/api/src/fse/service.ts',
  'apps/api/src/fse/gateways.ts',
];

/** I file (o le cartelle, con la barra finale) del Fascicolo fuori dall'impronta, con il motivo. */
export const EXCLUDED_MODULES: Readonly<Record<string, string>> = {
  'packages/integrations/src/fse/gateway-simulator.ts': 'simulatore: non va in produzione',
  'packages/integrations/src/fse/accreditation.ts': 'strumento delle prove di accreditamento',
  'packages/integrations/src/fse/accreditation-cases.ts': 'strumento delle prove di accreditamento',
  'packages/integrations/src/fse/module-fingerprint.ts': 'questa impronta',
  'packages/integrations/src/fse/regional-publication.ts':
    'servizi regionali del Fascicolo, non il Gateway nazionale',
  'apps/api/src/fse/regional-queue.ts': 'coda verso i servizi regionali, non il Gateway nazionale',
  // Una cartella intera, con la barra finale.
  'apps/api/src/fse/accreditation/': 'strumenti delle prove di accreditamento',
};

export interface RecordedFingerprint {
  description: string;
  modules: string[];
  sha256: string;
}

/** Impronta dei moduli: per ogni file, nell'ordine dell'elenco, il percorso e l'impronta. */
export function moduleFingerprint(modules: readonly string[] = ACCREDITED_MODULES): string {
  const lines = modules.map((m) => {
    const file = createHash('sha256')
      .update(readFileSync(join(REPO_ROOT, m)))
      .digest('hex');
    return `${file}  ${m}`;
  });
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

export function recordedFingerprint(): RecordedFingerprint {
  return JSON.parse(readFileSync(FINGERPRINT_FILE, 'utf8')) as RecordedFingerprint;
}

if (process.argv[1]?.endsWith('module-fingerprint.ts') && process.argv.includes('--aggiorna')) {
  // D305: la descrizione scritta nel file dell'impronta.
  const recorded: RecordedFingerprint = {
    description:
      'Impronta dei moduli del CDA2 e del colloquio con il Gateway FSE 2.0: se cambia, un rilascio non è equivalente a quello accreditato.',
    modules: [...ACCREDITED_MODULES],
    sha256: moduleFingerprint(),
  };
  writeFileSync(FINGERPRINT_FILE, `${JSON.stringify(recorded, null, 2)}\n`);
  console.log(`Impronta dei moduli aggiornata: ${recorded.sha256}`);
}
