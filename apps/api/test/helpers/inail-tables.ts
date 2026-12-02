import {
  referenceDataset,
  refInailAsl,
  refInailMunicipality,
  refInailNation,
  refInailPostalCode,
} from '../../src/db/schema';
import type { Database } from '../../src/db/client';

/**
 * Le quattro tabelle dell'INAIL con le righe vere che servono alle prove (le stesse dei dati
 * d'esempio delle banche dati, D318): Torino, Roma, Assemini nei due periodi; nazioni Italia e
 * Stati Uniti. Per le prove del certificato di malattia professionale (D320).
 */
export async function insertInailTestTables(db: Database) {
  const dataset = async (kind: string, series: string, rows: number) =>
    (
      await db
        .insert(referenceDataset)
        .values({
          kind,
          series,
          title: `Tabella INAIL di prova (${kind})`,
          mappingVersion: '1',
          origin: 'sync',
          sha256: `prova-${series}`,
          bytes: 1,
          validFrom: '2026-05-22',
          validFromBasis: 'scaricamento',
          rows,
          importedBy: 'prova',
        })
        .returning()
    )[0]!.id;
  const comuni = await dataset('inail_comuni', 'inail-comuni', 4);
  await db.insert(refInailMunicipality).values(
    [
      ['TO', '001272', 'TORINO', 'L219', '1889-08-12', null, 'A'],
      ['RM', '058091', 'ROMA', 'H501', '1884-09-11', null, 'A'],
      ['CA', '092003', 'ASSEMINI', 'A474', '1974-08-20', '2025-12-31', 'I'],
      ['CA', '118002', 'ASSEMINI', 'A474', '2026-01-01', null, 'A'],
    ].map(([provinceAbbr, istatCode, name, cadastralCode, validFrom, validTo, status]) => ({
      datasetId: comuni,
      provinceAbbr,
      istatCode: istatCode!,
      name: name!,
      cadastralCode: cadastralCode!,
      validFrom: validFrom!,
      validTo,
      status: status!,
    })),
  );
  const asl = await dataset('inail_asl', 'inail-asl', 5);
  await db.insert(refInailAsl).values(
    [
      ['TO', '001272', 'TORINO', 'TO301', "ASL CITTA' DI TORINO"],
      ['RM', '058091', 'ROMA', 'RM203', 'ROMA 3'],
      ['RM', '058091', 'ROMA', 'RM201', 'ROMA 1'],
      ['RM', '058091', 'ROMA', 'RM202', 'ROMA 2'],
      ['CA', '118002', 'ASSEMINI', 'CA308', 'ASL8 DI CAGLIARI'],
    ].map(([provinceAbbr, istatCode, name, aslCode, aslName]) => ({
      datasetId: asl,
      provinceAbbr,
      istatCode: istatCode!,
      name: name!,
      aslCode: aslCode!,
      aslName,
    })),
  );
  const cap = await dataset('inail_cap', 'inail-cap', 3);
  await db.insert(refInailPostalCode).values(
    [
      ['TO', '001272', 'TORINO', '10121', '11500', 'TORINO CENTRO'],
      ['TO', '001272', 'TORINO', '10156', '11580', 'TORINO NORD'],
      ['RM', '058091', 'ROMA', '00120', '24400', 'ROMA CENTRO'],
    ].map(([provinceAbbr, istatCode, name, postalCode, branchCode, branchName]) => ({
      datasetId: cap,
      provinceAbbr,
      istatCode: istatCode!,
      name: name!,
      postalCode: postalCode!,
      branchCode,
      branchName,
    })),
  );
  const nazioni = await dataset('inail_nazioni', 'inail-nazioni', 2);
  await db.insert(refInailNation).values([
    { datasetId: nazioni, code: 'W001', nation: 'ITALIA', citizenship: 'ITALIANA' },
    {
      datasetId: nazioni,
      code: 'Z404',
      nation: "STATI UNITI D'AMERICA",
      citizenship: 'STATUNITENSE',
    },
  ]);
}
