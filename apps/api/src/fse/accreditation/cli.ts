/**
 * Fase 1 dell'accreditamento FSE 2.0 in locale (D305):
 *
 *   pnpm --filter @mmg/api accreditamento:prova -- --uscita DIR [--versione X.Y.Z] [--fornitore NOME]
 *
 * Esegue i casi del Profilo con il simulatore del Gateway e scrive in DIR (fuori dal repository):
 * `report-checklist.xlsx`, `data.json`, `riepilogo.md` e, in `documenti/`, CDA e PDF di ogni caso.
 * I PDF non vanno consegnati (README del Ministero): servono a guardare che cosa si è provato.
 * Il Gateway di prova non si chiama (regola 7).
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMPANY_BRAND, PRODUCT_NAME } from '@mmg/brand';
import { PROGRAM_VERSION, VERSION_PATTERN } from '@mmg/domain';
import { SIMULATED_FSE_AUDIENCE, SIMULATED_FSE_ORGANIZATIONS } from '@mmg/integrations';
import { accreditationCases, runPssAccreditation } from '@mmg/integrations/accreditamento';
import { accreditationInput } from './dataset';
import { dataJson, reportChecklist, summaryMarkdown, type ReportIdentity } from './report';

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

const out = arg('--uscita');
if (!out) {
  console.error('Uso: accreditamento:prova -- --uscita DIR [--versione X.Y.Z] [--fornitore NOME]');
  process.exit(2);
}
// Per difetto la versione del programma (D306); con --versione, quella del rilascio da provare.
const version = arg('--versione') ?? PROGRAM_VERSION;
if (!VERSION_PATTERN.test(version)) {
  // Numerazione dei rilasci (D306).
  console.error(`Versione «${version}»: servono tre numeri, X.Y.Z.`);
  process.exit(2);
}

const data = accreditationCases();
// Codici fiscali fittizi della lista del Ministero: il primo per l'assistito, il sesto per il medico.
const patientCf = data.fiscalCodes[0]!;
const doctorCf = data.fiscalCodes[5]!;
const at = new Date();
const [organizationId, organizationName] = Object.entries(SIMULATED_FSE_ORGANIZATIONS)[0]!;
const who: ReportIdentity = {
  vendorName: arg('--fornitore') ?? COMPANY_BRAND,
  applicationId: PRODUCT_NAME.toUpperCase(),
  vendor: COMPANY_BRAND,
  version,
};
const runs = await runPssAccreditation({
  cases: data.cases,
  requiredSections: data.requiredSections,
  input: accreditationInput(patientCf, doctorCf, at),
  caller: {
    audience: SIMULATED_FSE_AUDIENCE,
    fiscalCode: doctorCf,
    role: 'APR',
    organizationId,
    organizationName,
    locality: 'STUDIO DI PROVA^^^^^&2.999.3&ISO^^^^000001',
    application: { id: who.applicationId, vendor: who.vendor, version: who.version },
  },
});

mkdirSync(join(out, 'documenti'), { recursive: true });
writeFileSync(join(out, 'report-checklist.xlsx'), reportChecklist(data, who));
writeFileSync(join(out, 'data.json'), `${JSON.stringify(dataJson(data, who), null, 2)}\n`);
writeFileSync(join(out, 'riepilogo.md'), summaryMarkdown(data, runs, who, at));
for (const r of runs) {
  if (r.xml) writeFileSync(join(out, 'documenti', `${r.id}-${r.name}.xml`), r.xml);
  if (r.pdf) writeFileSync(join(out, 'documenti', `${r.id}-${r.name}.pdf`), r.pdf);
}
const expected = runs.filter((r) => r.passed).length;
console.log(
  `Casi del Profilo: ${runs.length}; come atteso in locale: ${expected}. File in ${out}.`,
);
for (const r of runs.filter((x) => !x.passed)) console.log(`  ${r.id} ${r.name}: ${r.summary}`);
