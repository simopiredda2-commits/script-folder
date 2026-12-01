/**
 * Controllo di un CDA2 con lo XSD del Gateway del Fascicolo (accreditamento, fase 1; D305).
 *
 * Il Gateway controlla prima la sintassi con lo XSD, poi le regole con lo schematron e i dizionari.
 * Lo schematron c'è già (schematron.ts); qui c'è lo XSD: gli schemi `POCD_MT000040UV02` di
 * `ministero-salute/it-fse-catalogs`, copiati senza modifiche in `fse-ufficiale/xsd/`, con
 * `CDA.xsd` sopra e gli altri in `coreschemas/`, come `CDA.xsd` li cerca. Il controllo lo fa
 * libxml2, nella versione WebAssembly di `xmllint-wasm`: gira uguale qui e sui server delle prove,
 * senza programmi di sistema.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { validateXML } from 'xmllint-wasm';

const XSD_DIR = new URL('../../fse-ufficiale/xsd/', import.meta.url);

export interface XsdFinding {
  message: string;
  /** Riga del documento, se libxml2 la dice. */
  line: number | null;
}

export interface XsdResult {
  valid: boolean;
  errors: XsdFinding[];
}

interface SchemaFile {
  readonly fileName: string;
  readonly contents: string;
}

let cached: { root: SchemaFile; included: SchemaFile[] } | null = null;

function schemaFiles() {
  if (cached) return cached;
  const read = (name: string): SchemaFile => ({
    fileName: name,
    contents: readFileSync(new URL(name, XSD_DIR), 'utf8'),
  });
  const included = readdirSync(new URL('coreschemas/', XSD_DIR))
    .filter((n) => n.endsWith('.xsd'))
    .sort()
    .map((n) => read(`coreschemas/${n}`));
  cached = { root: read('CDA.xsd'), included };
  return cached;
}

/** Controlla il documento con lo XSD del Gateway: valido o no, con gli errori di libxml2. */
export async function validateCdaSchema(xml: string): Promise<XsdResult> {
  const { root, included } = schemaFiles();
  const result = await validateXML({
    xml: { fileName: 'documento.xml', contents: xml },
    schema: root,
    preload: included,
  });
  return {
    valid: result.valid,
    // Gli avvisi di libxml2 sugli schemi (un `import` dello stesso namespace saltato) non dicono
    // niente del documento: restano solo gli errori del documento.
    errors: result.errors
      .filter((e) => e.loc === null || e.loc.fileName === 'documento.xml')
      .map((e) => ({
        message: e.message.trim(),
        line: e.loc?.fileName === 'documento.xml' ? e.loc.lineNumber : null,
      })),
  };
}
