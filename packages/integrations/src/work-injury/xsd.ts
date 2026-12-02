/**
 * Controllo del file dei certificati di infortunio con lo schema ufficiale dell'INAIL (D318): la
 * copia identica di `CertificatiInfortunioOffLineV2_1` in `inail-ufficiale/` (il file della pagina
 * dell'INAIL si chiama `.xml`, ma è lo schema). Il controllo lo fa libxml2 in WebAssembly, come per
 * lo XSD del Fascicolo (fse/xsd.ts). Legge lo schema dal disco: gira dove gira il servizio, non
 * nella dimostrazione nel browser.
 */

import { readFileSync } from 'node:fs';
import { validateXML } from 'xmllint-wasm';
import type { XsdResult } from '../fse/xsd';

const SCHEMA_FILE = new URL(
  '../../inail-ufficiale/CertificatiInfortunioOffLineV2_1.xml',
  import.meta.url,
);

let schema: { fileName: string; contents: string } | null = null;

/** Controlla il file con lo schema 2.1: valido o no, con gli errori di libxml2 e la riga. */
export async function validateWorkInjuryXml(xml: string): Promise<XsdResult> {
  schema ??= {
    fileName: 'CertificatiInfortunioOffLineV2_1.xsd',
    contents: readFileSync(SCHEMA_FILE, 'utf8'),
  };
  const result = await validateXML({
    xml: { fileName: 'certificati.xml', contents: xml },
    schema,
  });
  return {
    valid: result.valid,
    errors: result.errors.map((e) => ({
      message: e.message.trim(),
      line: e.loc?.fileName === 'certificati.xml' ? e.loc.lineNumber : null,
    })),
  };
}
