import { PAPER_CERTIFICATE_PUBLIC_SECTOR, PAPER_CERTIFICATE_STEPS } from '@mmg/domain';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import {
  PAPER_BENEFIT_ATTESTATION,
  PAPER_FOOTER,
  renderPaperAttestation,
  renderPaperCertificate,
  type PaperPrintData,
} from '../src/certificates/pdf';
import { pdfText } from './helpers/pdf-text';

/**
 * Il certificato su carta (D325) senza il servizio: firma e timbro sulla pagina dei dati quando ci
 * stanno, le istruzioni per il lavoratore tutte insieme, e su ogni pagina di chi è il foglio.
 * Lavoratore e medico inventati.
 */
const norm = (text: string) => text.replace(/\s+/g, ' ');
const pagesOf = async (bytes: Uint8Array) => (await pdfText(bytes)).split('\n').map(norm);

/** L'altezza più bassa a cui c'è testo, pagina per pagina, senza la dicitura in fondo. */
async function lowestText(bytes: Uint8Array): Promise<number[]> {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false });
  const doc = await task.promise;
  const lowest: number[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const items = (await (await doc.getPage(i)).getTextContent()).items;
    const ys = items
      .filter((it) => 'str' in it && it.str.trim() && !it.str.startsWith(PAPER_FOOTER))
      .map((it) => ('transform' in it ? (it.transform as number[])[5]! : 0));
    lowest.push(Math.min(...ys));
  }
  await task.destroy();
  return lowest;
}

const base: PaperPrintData = {
  releaseDate: '2026-12-03',
  issuedAt: '2026-12-03T09:30:00Z',
  reason: 'Servizio del Sistema TS non raggiungibile dallo studio',
  rectifiedPaperDate: null,
  doctor: { name: 'Dott.ssa Elena Marchi', regionCode: '010', aslCode: '301' },
  role: 'S',
  type: 'I',
  visit: 'D',
  startDate: '2026-12-03',
  endDate: '2026-12-05',
  diagnosisCode: '487.1',
  diagnosisNotes: 'Sindrome influenzale di prova',
  diagnosisTitle: 'Descrizione di prova del codice',
  workedDay: true,
  trauma: false,
  benefits: null,
  worker: {
    lastName: 'Prova',
    firstName: 'Mario',
    fiscalCode: 'PRVMRA80E05L219X',
    birthDate: '1980-05-05',
    birthPlace: 'Comune di prova',
    birthProvince: 'TO',
  },
  residence: {
    street: 'Via dei Prova',
    number: '',
    postalCode: '10121',
    town: 'Comune di prova',
    province: 'TO',
  },
  availability: null,
  header: ['Dott.ssa Elena Marchi', 'Medicina generale', 'Via di Prova 1'],
  headerAlign: 'left',
  stamp: ['Dott.ssa Elena Marchi', 'Timbro di prova 0001'],
  place: 'Comune di prova',
};

describe('certificato di malattia su carta: impaginazione (D325)', () => {
  it('firma e timbro sulla pagina dei dati; le istruzioni tutte insieme; la data di Roma', async () => {
    // Rilasciato alle 23:30 UTC del 3: a Roma è già il 4.
    const pages = await pagesOf(
      await renderPaperCertificate({ ...base, issuedAt: '2026-12-03T23:30:00Z' }),
    );
    const first = pages[0]!;
    for (const part of [
      'Originale per l’INPS',
      'Dott.ssa Elena Marchi Medicina generale Via di Prova 1',
      'Data della visita 03/12/2026',
      'Visita: [ ] Ambulatoriale [X] Domiciliare',
      '[X] Il lavoratore dichiara di aver completato la propria attività lavorativa',
      'Descrizione del codice Descrizione di prova del codice',
      'Luogo e data Comune di prova, 04/12/2026',
      'Firma e timbro del medico',
      'Timbro di prova 0001',
    ])
      expect(first, part).toContain(part);
    // Senza agevolazioni, niente attestazione.
    expect(pages.join(' ')).not.toContain(PAPER_BENEFIT_ATTESTATION);
    // Le istruzioni non si spezzano: tutti i passi sulla stessa pagina.
    const withSteps = pages.filter((p) => p.includes('CHE COSA FA IL LAVORATORE'));
    expect(withSteps).toHaveLength(1);
    for (const step of PAPER_CERTIFICATE_STEPS) expect(withSteps[0]).toContain(norm(step));
    pages.forEach((p, i) =>
      expect(p).toContain(
        pages.length > 1 ? `${PAPER_FOOTER} - pagina ${i + 1} di ${pages.length}` : PAPER_FOOTER,
      ),
    );
  });

  it('se i dati sono tanti si gira pagina: in cima, di chi è il foglio', async () => {
    const long = await pagesOf(
      await renderPaperAttestation({
        ...base,
        header: [...base.header, 'Riga quattro', 'Riga cinque', 'Riga sei', 'Riga sette'],
        benefits: 'I',
        availability: {
          name: 'Nominativo di prova',
          address: {
            street: 'Corso Inventato',
            number: '12',
            postalCode: '10100',
            town: 'Comune di prova',
            province: 'TO',
          },
        },
        stamp: ['Riga uno del timbro', 'Riga due', 'Riga tre', 'Riga quattro', 'Riga cinque'],
      }),
    );
    expect(long.length).toBe(2);
    expect(long[1]).toContain(
      'Attestato di malattia su carta di Prova Mario, C.F. PRVMRA80E05L219X (segue)',
    );
    expect(long[0]).toContain(PAPER_BENEFIT_ATTESTATION);
    // L'attestato non ha la diagnosi né il motivo, su nessuna pagina.
    for (const absent of ['487.1', 'Sindrome influenzale', 'Rilasciato su carta perché'])
      expect(long.join(' '), absent).not.toContain(absent);
    // Le istruzioni per il lavoratore anche sull'attestato, tutte sulla stessa pagina.
    const withSteps = long.filter((p) => p.includes('CHE COSA FA IL LAVORATORE'));
    expect(withSteps).toHaveLength(1);
    for (const step of [...PAPER_CERTIFICATE_STEPS, PAPER_CERTIFICATE_PUBLIC_SECTOR])
      expect(withSteps[0]).toContain(norm(step));
    // Firma e timbro restano insieme, sulla stessa pagina.
    const signed = long.filter((p) => p.includes('Firma e timbro del medico'));
    expect(signed).toHaveLength(1);
    expect(signed[0]).toContain('Riga uno del timbro');
    expect(signed[0]).toContain('Riga cinque');
  });

  it('con intestazioni di ogni lunghezza niente finisce sulla dicitura in fondo e il timbro resta con la firma', async () => {
    const stamp = ['Riga uno del timbro', 'Riga due', 'Riga tre', 'Riga quattro', 'Ultima riga'];
    for (let lines = 0; lines <= 16; lines++) {
      const header = Array.from({ length: lines }, (_, i) => `Riga ${i + 1} dell’intestazione`);
      for (const render of [renderPaperCertificate, renderPaperAttestation]) {
        const bytes = await render({ ...base, header, stamp, benefits: 'T' });
        const label = `${render.name}, ${lines} righe`;
        for (const y of await lowestText(bytes)) expect(y, label).toBeGreaterThan(55);
        const signed = (await pagesOf(bytes)).filter((p) =>
          p.includes('Firma e timbro del medico'),
        );
        expect(signed, label).toHaveLength(1);
        expect(signed[0], label).toContain('Ultima riga');
      }
    }
  });
});
