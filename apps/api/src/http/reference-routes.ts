import type { DatasetKind } from '@mmg/reference';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { studioDate } from '../prescriptions/rules-check';
import { LEA_LIST_ANNEXES, SEARCH_LIMIT, type ReferenceData } from '../reference/lookup';

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const dateQuery = z.object({
  /** Data a cui consultare le banche dati (A5); per difetto oggi nello studio. */
  data: isoDay.optional(),
});
const searchQuery = dateQuery.extend({ q: z.string().trim().min(1).max(100) });

/** Le quattro tabelle di decodifica dell'INAIL (D318): i controlli vogliono tutte e quattro. */
const INAIL_KINDS: DatasetKind[] = ['inail_comuni', 'inail_asl', 'inail_cap', 'inail_nazioni'];

/** Le banche dati che i dati di un farmaco usano: tutte nelle versioni in uso (A6), anche le liste di D202. */
const DRUG_KINDS: DatasetKind[] = [
  'farmaci',
  'farmaci_classe',
  'farmaci_dpc',
  'farmaci_trasparenza',
  'farmaci_carenti',
  'registri_aifa',
];

/**
 * Banche dati pubbliche: non sono dati dei pazienti, servono una sessione ma non la guardia sulla
 * cartella. Ogni risposta riporta le versioni usate, con la loro data (A6).
 */
export function registerReferenceRoutes(
  app: FastifyInstance,
  reference: ReferenceData,
  now: () => Date,
) {
  const dateOf = (q: { data?: string | undefined }) => q.data ?? studioDate(now());

  app.get('/api/banche-dati', async (req) => {
    const date = dateOf(dateQuery.parse(req.query));
    return { data: date, versioni: await reference.versions(date) };
  });

  app.get('/api/farmaci', async (req) => {
    const q = searchQuery.parse(req.query);
    const date = dateOf(q);
    // Uno in più del limite: se c'è, la pagina lo dice e chiede di precisare (audit, D259).
    const found = await reference.searchDrugs(q.q, date, SEARCH_LIMIT + 1);
    return {
      data: date,
      farmaci: found.slice(0, SEARCH_LIMIT),
      altri: found.length > SEARCH_LIMIT,
      versioni: await reference.versions(date, DRUG_KINDS),
    };
  });

  app.get('/api/farmaci/:aic', async (req) => {
    const { aic } = z.object({ aic: z.string().regex(/^\d{9}$/) }).parse(req.params);
    const date = dateOf(dateQuery.parse(req.query));
    const drug = (await reference.drugs([aic], date)).get(aic) ?? null;
    return {
      data: date,
      farmaco: drug,
      equivalenti: drug ? await reference.equivalents(aic, date) : [],
      versioni: await reference.versions(date, DRUG_KINDS),
    };
  });

  // Scheda tecnica e foglio illustrativo sul sito dell'AIFA per i farmaci di una ricetta (D391):
  // solo i collegamenti dell'anagrafica, fino a 50 AIC per volta.
  app.get('/api/farmaci-documenti', async (req) => {
    const q = dateQuery
      .extend({ aic: z.string().regex(/^\d{9}(?:,\d{9}){0,49}$/) })
      .parse(req.query);
    const date = dateOf(q);
    const found = await reference.documents(q.aic.split(','), date);
    return { data: date, documenti: Object.fromEntries(found) };
  });

  app.get('/api/prestazioni', async (req) => {
    const q = searchQuery.parse(req.query);
    const date = dateOf(q);
    return {
      data: date,
      prestazioni: await reference.searchServices(q.q, date),
      versioni: await reference.versions(date, ['prestazioni']),
    };
  });

  app.get('/api/esenzioni', async (req) => {
    const q = searchQuery.parse(req.query);
    const date = dateOf(q);
    return {
      data: date,
      esenzioni: await reference.searchExemptions(q.q, date),
      versioni: await reference.versions(date, ['esenzioni']),
    };
  });

  // Diagnosi ICD-9-CM (D186): ricerca per descrizione o codice, e la voce di un codice scritto a mano.
  app.get('/api/diagnosi', async (req) => {
    const q = searchQuery.parse(req.query);
    const date = dateOf(q);
    const found = await reference.searchDiagnoses(q.q, date);
    return {
      data: date,
      diagnosi: found.hits,
      totale: found.total,
      versioni: await reference.versions(date, ['diagnosi']),
    };
  });

  app.get('/api/diagnosi/:codice', async (req) => {
    const { codice } = z.object({ codice: z.string().trim().min(1).max(10) }).parse(req.params);
    const date = dateOf(dateQuery.parse(req.query));
    const found = await reference.diagnosis(codice, date);
    return {
      data: date,
      // null: catalogo in uso ma codice assente; disponibile false: nessun catalogo in uso.
      diagnosi: found ?? null,
      disponibile: found !== undefined,
      versioni: await reference.versions(date, ['diagnosi']),
    };
  });

  // Diagnosi ICD-10-IM (D311): ricerca fra le righe valide alla data, e la voce di un codice con i
  // codici ICD-9-CM della tabella di transcodifica, fra cui il medico sceglie quello per le uscite.
  app.get('/api/diagnosi-icd10im', async (req) => {
    const q = searchQuery.parse(req.query);
    const date = dateOf(q);
    const found = await reference.searchIcd10im(q.q, date);
    return {
      data: date,
      diagnosi: found.hits,
      totale: found.total,
      versioni: await reference.versions(date, ['diagnosi_icd10im']),
    };
  });

  app.get('/api/diagnosi-icd10im/:codice', async (req) => {
    const { codice } = z.object({ codice: z.string().trim().min(1).max(10) }).parse(req.params);
    const date = dateOf(dateQuery.parse(req.query));
    const found = await reference.icd10im(codice, date);
    const icd9 = await reference.icd9For(codice, date);
    return {
      data: date,
      // null: elenco in uso ma codice assente; disponibile false: nessun elenco in uso.
      diagnosi: found ?? null,
      disponibile: found !== undefined,
      // null: nessuna tabella di transcodifica in uso.
      icd9: icd9 ?? null,
      versioni: await reference.versions(date, ['diagnosi_icd10im', 'transcodifica_icd10im']),
    };
  });

  // Allegati 4A, 9 e 10 del DPCM LEA (D350), come stampati, nella versione in uso alla data:
  // l'allegato 4A sotto la nota 29 della ricetta, tutti e tre fra le banche dati da consultare.
  app.get('/api/lea/allegati/:allegato', async (req) => {
    const { allegato } = z.object({ allegato: z.enum(LEA_LIST_ANNEXES) }).parse(req.params);
    const date = dateOf(dateQuery.parse(req.query));
    const found = await reference.leaList(allegato, date);
    return {
      data: date,
      allegato,
      voci: found.entries.map((e) => ({
        allegato: e.annex,
        sezione: e.section,
        sottosezione: e.subsection,
        gruppo: e.group,
        tipo: e.entryType,
        simbolo: e.marker,
        codice: e.code,
        descrizione: e.description,
        condizione: e.condition,
        nota: e.note,
      })),
      disponibile: found.available,
      atto: found.act,
      controllatoDa: found.checkedBy,
      versioni: await reference.versions(date, ['lea_elenchi']),
    };
  });

  // Elenco delle malattie dell'art. 139 (D320), per il certificato di malattia professionale: per
  // parole, codice identificativo o ICD-10, nella versione in uso alla data. Disponibile false:
  // l'elenco non è importato (la trascrizione entra in uso quando una persona l'ha controllata).
  app.get('/api/malattie-professionali', async (req) => {
    const q = searchQuery.extend({ lista: z.enum(['I', 'II', 'III']).optional() }).parse(req.query);
    const date = dateOf(q);
    const found = await reference.searchOccupationalDiseases(q.q, date, q.lista);
    return {
      data: date,
      malattie: found.hits.map((r) => ({
        lista: r.list,
        gruppo: r.group,
        titoloGruppo: r.groupTitle,
        numeroAgente: r.agentNumber,
        agente: r.agent,
        lavorazione: r.work,
        sezione: r.section,
        titolo: r.heading,
        malattia: r.disease,
        codice: r.code,
        codiceStampato: r.printedCode,
        icd10: r.icd10,
        notaTrascrizione: r.transcriptionNote,
        notaDecreto: r.decreeNote,
      })),
      totale: found.total,
      disponibile: found.available,
      atto: found.act,
      controllatoDa: found.checkedBy,
      versioni: await reference.versions(date, ['malattie_professionali']),
    };
  });

  // Elenco delle malattie infettive dell'allegato A del DM 7 marzo 2022 (D426), per la segnalazione
  // all'ASL: per parole, codice ICD-9-CM o codice PREMAL; senza parole tutto l'elenco, nell'ordine
  // del decreto. Disponibile false: l'elenco non è importato (la trascrizione entra in uso quando
  // una persona l'ha controllata).
  app.get('/api/malattie-infettive', async (req) => {
    const q = dateQuery.extend({ q: z.string().trim().max(100).optional() }).parse(req.query);
    const date = dateOf(q);
    const found = await reference.searchInfectiousDiseases(q.q ?? '', date);
    return {
      data: date,
      malattie: found.hits.map((r) => ({
        codice: r.code,
        malattia: r.disease,
        testoStampato: r.printedText,
        codicePremal: r.premalCode,
        malattiaPremal: r.premalDisease,
        allerta: r.alert,
        notaTrascrizione: r.transcriptionNote,
        notaDecreto: r.decreeNote,
      })),
      totale: found.total,
      disponibile: found.available,
      atto: found.act,
      controllatoDa: found.checkedBy,
      versioni: await reference.versions(date, ['malattie_infettive']),
    };
  });

  // Tabelle di decodifica dell'INAIL (D318), per il modulo del certificato di infortunio: i comuni
  // validi alla data `al` (la data di nascita per il luogo di nascita, oggi per gli indirizzi), le
  // nazioni con le cittadinanze, e di un comune i nomi nei suoi periodi, le ASL e i CAP con la sede
  // dell'INAIL. Disponibile false: le quattro tabelle non sono tutte importate.
  const inailVersions = async (date: string) => ({
    versioni: await reference.versions(date, INAIL_KINDS),
    disponibile: await reference.inailAvailable(date),
  });

  app.get('/api/inail/comuni', async (req) => {
    const q = searchQuery.extend({ al: isoDay.optional() }).parse(req.query);
    const date = dateOf(q);
    const at = q.al ?? date;
    return {
      data: date,
      al: at,
      comuni: await reference.searchInailMunicipalities(q.q, at, date),
      ...(await inailVersions(date)),
    };
  });

  app.get('/api/inail/comuni/:istat', async (req) => {
    const { istat } = z.object({ istat: z.string().regex(/^\d{6}$/) }).parse(req.params);
    const date = dateOf(dateQuery.parse(req.query));
    const tables = await reference.inailTables({ istat: [istat], nations: [] }, date);
    const codes = tables ? await reference.inailMunicipalityCodes(istat, date) : undefined;
    return {
      data: date,
      // Dal periodo più recente: un comune può avere avuto altri nomi o un'altra provincia.
      periodi: tables
        ? [...tables.municipalities(istat)].sort((a, b) => b.validFrom.localeCompare(a.validFrom))
        : [],
      asl: codes?.asl ?? [],
      cap: codes?.cap ?? [],
      ...(await inailVersions(date)),
    };
  });

  app.get('/api/inail/nazioni', async (req) => {
    const q = searchQuery.parse(req.query);
    const date = dateOf(q);
    return {
      data: date,
      nazioni: await reference.searchInailNations(q.q, date),
      ...(await inailVersions(date)),
    };
  });

  app.get('/api/comuni/:codice', async (req) => {
    const { codice } = z.object({ codice: z.string().regex(/^[A-Za-z]\d{3}$/) }).parse(req.params);
    const date = dateOf(dateQuery.parse(req.query));
    return {
      data: date,
      // null: banca dati presente ma codice sconosciuto; undefined (assente): banca dati mancante.
      comune: (await reference.municipality(codice, date)) ?? null,
      disponibile: (await reference.versions(date, ['comuni'])).length > 0,
      versioni: await reference.versions(date, ['comuni']),
    };
  });
}
