import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Banche dati pubbliche importate dall'output di sync/ (tappa 5). Ogni importazione è una
 * versione: non si modifica e non si cancella. Le regole usano la versione in vigore alla data
 * della ricetta (A5); le schermate mostrano la data della versione in uso (A6).
 */
export const referenceDataset = pgTable(
  'reference_dataset',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Tipo di banca dati (packages/reference, KINDS). */
    kind: text().notNull(),
    /** Serie di versioni successive: l'id della mappatura, o la serie dichiarata nella trascrizione. */
    series: text().notNull(),
    /** Titolo della serie, per le schermate. */
    title: text().notNull(),
    mappingVersion: text().notNull(),
    /** «sync» o «trascrizione». */
    origin: text().notNull(),
    /** Fonte e chiave del file in sync (per le trascrizioni: del PDF trascritto, se c'è). */
    source: text(),
    fileKey: text(),
    originalName: text(),
    url: text(),
    /** Impronta del file importato (il CSV o l'XLSX, oppure il CSV della trascrizione). */
    sha256: text().notNull(),
    bytes: integer().notNull(),
    /** Per le trascrizioni: impronta del PDF d'origine, controllata con lo stato di sync. */
    originSha256: text(),
    downloadedAt: timestamp({ withTimezone: true }),
    /** Da quando valgono i dati. */
    validFrom: date().notNull(),
    /**
     * «scaricamento» (il giorno del download), «atto» (la data dichiarata nella trascrizione) o
     * «periodo» (il primo giorno di validità delle righe, per i file che lo dicono riga per riga:
     * ICD-10-IM, D311).
     */
    validFromBasis: text().notNull(),
    /**
     * Dove vale la versione, se non in tutta Italia (D232): la regione dello studio e l'ASL del
     * titolare dell'archivio, come le dice la scheda della trascrizione («ambito»).
     */
    scopeRegion: text(),
    scopeAsl: text(),
    act: text(),
    transcribedBy: text(),
    transcribedOn: date(),
    checkedBy: text(),
    rows: integer().notNull(),
    /** Righe scartate perché non valide, solo se chi importa le ha accettate. */
    discardedRows: integer().notNull().default(0),
    importedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Chi ha lanciato l'importazione (utente del sistema o del servizio). */
    importedBy: text().notNull(),
  },
  // La stessa tabella una volta per serie e ambito: con un ambito diverso è la correzione di una
  // versione importata con l'ambito sbagliato (D239).
  (t) => [
    unique().on(t.series, t.sha256, t.scopeRegion, t.scopeAsl).nullsNotDistinct(),
    index().on(t.kind, t.validFrom),
  ],
);

const datasetId = () =>
  uuid()
    .notNull()
    .references(() => referenceDataset.id);
const rowId = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();

export const refDrug = pgTable(
  'ref_drug',
  {
    id: rowId(),
    datasetId: datasetId(),
    aic: text().notNull(),
    name: text(),
    pack: text(),
    activeIngredient: text(),
    atc: text(),
    form: text(),
    supplyRegime: text(),
    /** Ditta titolare dell'AIC (D151). */
    holder: text(),
    /** Stato amministrativo della confezione, come lo scrive AIFA («Autorizzata», «Sospesa»; D205). */
    adminState: text(),
    /** Scheda tecnica (RCP) nella Banca Dati Farmaci dell'AIFA: il collegamento dell'anagrafica (D391). */
    rcpLink: text(),
    /** Foglio illustrativo (FI) nella Banca Dati Farmaci dell'AIFA, come sopra. */
    fiLink: text(),
  },
  (t) => [index().on(t.datasetId, t.aic)],
);

export const refDrugClass = pgTable(
  'ref_drug_class',
  {
    id: rowId(),
    datasetId: datasetId(),
    aic: text().notNull(),
    drugClass: text().notNull(),
    activeIngredient: text(),
    price: numeric({ precision: 12, scale: 2 }),
    equivalenceGroup: text(),
    aifaNote: text(),
  },
  (t) => [index().on(t.datasetId, t.aic), index().on(t.datasetId, t.equivalenceGroup)],
);

/**
 * Lista di trasparenza AIFA (D202): prezzo di riferimento del SSN, prezzo al pubblico e
 * differenza per confezione. `remark` è la colonna «Nota» del file: un'annotazione in parole.
 */
export const refDrugTransparency = pgTable(
  'ref_drug_transparency',
  {
    id: rowId(),
    datasetId: datasetId(),
    aic: text().notNull(),
    activeIngredient: text(),
    referencePack: text(),
    atc: text(),
    name: text(),
    pack: text(),
    holder: text(),
    referencePrice: numeric({ precision: 12, scale: 2 }),
    publicPrice: numeric({ precision: 12, scale: 2 }),
    priceDifference: numeric({ precision: 12, scale: 2 }),
    remark: text(),
    equivalenceGroup: text(),
  },
  (t) => [index().on(t.datasetId, t.aic), index().on(t.datasetId, t.equivalenceGroup)],
);

/** Farmaci carenti (AIFA, D202): da quando, fine presunta, motivazione e indicazioni dell'AIFA. */
export const refDrugShortage = pgTable(
  'ref_drug_shortage',
  {
    id: rowId(),
    datasetId: datasetId(),
    aic: text().notNull(),
    name: text(),
    activeIngredient: text(),
    formStrength: text(),
    holder: text(),
    startOn: date(),
    expectedEndOn: date(),
    equivalentAvailable: boolean(),
    reason: text(),
    aifaAdvice: text(),
    aifaNote: text(),
    reimbursementClass: text(),
    atc: text(),
  },
  (t) => [index().on(t.datasetId, t.aic)],
);

/**
 * Registri di monitoraggio e piani terapeutici AIFA attivi (D206): una riga per farmaco e
 * indicazione, senza AIC. Si collegano ai farmaci per ATC.
 */
export const refDrugRegistry = pgTable(
  'ref_drug_registry',
  {
    id: rowId(),
    datasetId: datasetId(),
    name: text().notNull(),
    activeIngredient: text(),
    atc: text(),
    reimbursedIndication: text(),
    condition: text(),
    monitoringType: text(),
    monitoringState: text(),
    therapeuticArea: text(),
    monitoringStart: date(),
    sheetUrl: text(),
  },
  (t) => [index().on(t.datasetId, t.atc)],
);

export const refDpcDrug = pgTable(
  'ref_dpc_drug',
  {
    id: rowId(),
    datasetId: datasetId(),
    activeIngredient: text().notNull(),
    atc: text(),
    aifaNote: text(),
    planRequired: boolean(),
  },
  (t) => [index().on(t.datasetId)],
);

export const refMunicipality = pgTable(
  'ref_municipality',
  {
    id: rowId(),
    datasetId: datasetId(),
    istatCode: text().notNull(),
    name: text().notNull(),
    region: text(),
    provinceAbbr: text(),
    cadastralCode: text().notNull(),
  },
  (t) => [index().on(t.datasetId, t.cadastralCode)],
);

export const refService = pgTable(
  'ref_service',
  {
    id: rowId(),
    datasetId: datasetId(),
    regionalCode: text().notNull(),
    nationalCode: text(),
    description: text().notNull(),
    branch: text(),
    fee: numeric({ precision: 12, scale: 2 }),
    notes: text(),
    /** Prestazione a ciclo di sedute («Prestazione Ciclo» del catalogo; D276). */
    cycle: boolean(),
    /** Le sedute al più del ciclo («Numero Sedute» del catalogo; D276). */
    sessions: integer(),
  },
  (t) => [index().on(t.datasetId, t.regionalCode)],
);

/**
 * Note del nomenclatore della specialistica (DPCM LEA, allegati 4 e 4D; D276): per codice del
 * nomenclatore, il numero della nota, il tipo (condizione di erogabilità o indicazione di
 * appropriatezza prescrittiva) e il testo.
 */
export const refServiceNote = pgTable(
  'ref_service_note',
  {
    id: rowId(),
    datasetId: datasetId(),
    nationalCode: text().notNull(),
    note: text().notNull(),
    noteKind: text().notNull(),
    noteText: text().notNull(),
  },
  (t) => [index().on(t.datasetId, t.nationalCode)],
);

export const refExemption = pgTable(
  'ref_exemption',
  {
    id: rowId(),
    datasetId: datasetId(),
    code: text().notNull(),
    description: text().notNull(),
  },
  (t) => [index().on(t.datasetId, t.code)],
);

/**
 * Prestazioni aggiuntive (PPIP) con il compenso, per livello di accordo: allegato 6 dell'ACN,
 * accordo integrativo regionale e, quando l'ASL lo dirà, accordo aziendale (D212).
 */
export const refAdditionalService = pgTable(
  'ref_additional_service',
  {
    id: rowId(),
    datasetId: datasetId(),
    code: text().notNull(),
    section: text().notNull(),
    description: text().notNull(),
    authorization: boolean().notNull(),
    compensation: numeric({ precision: 12, scale: 2 }),
    notes: text(),
  },
  (t) => [index().on(t.datasetId, t.code)],
);

/**
 * Nomenclatore dei presidi del DPCM LEA (D218): i presidi con il loro codice e le malattie rare che
 * danno diritto a quelli dell'allegato 3. Un codice può valere per più presidi.
 */
export const refSupply = pgTable(
  'ref_supply',
  {
    id: rowId(),
    datasetId: datasetId(),
    /** «presidio» o «malattia_rara». */
    entryType: text().notNull(),
    code: text().notNull(),
    description: text().notNull(),
    group: text().notNull(),
    annex: text().notNull(),
    /** La quantità come la stampa l'allegato, se c'è; si mostra accanto alla voce (D237). */
    quantity: text(),
    /** L'intestazione stampata della colonna delle quantità (D237). */
    quantityHeading: text(),
  },
  (t) => [index().on(t.datasetId, t.entryType)],
);

/**
 * Prestazioni delle esenzioni (D338): per le malattie croniche la terza parte dell'allegato 8 del
 * DPCM LEA, con le voci senza codice (visita di controllo, testi) e le condizioni. Le righe di prima
 * erano tutte prestazioni con il codice.
 */
export const refExemptionService = pgTable(
  'ref_exemption_service',
  {
    id: rowId(),
    datasetId: datasetId(),
    exemptionCode: text().notNull(),
    /** «prestazione», «visita_controllo» o «testo». */
    entryType: text().notNull().default('prestazione'),
    /** Il codice del nomenclatore; null per le voci senza codice. */
    serviceCode: text(),
    description: text(),
    marker: text(),
    note: text(),
    frequency: text(),
    alternative: text(),
    condition: text(),
  },
  (t) => [index().on(t.datasetId, t.exemptionCode)],
);

/**
 * Diagnosi ICD-9-CM (D186): codice, titolo, padre (la gerarchia), termini inclusi, note di inclusione
 * ed esclusione, capitolo e sezione. Un codice con sottocodici è una categoria.
 */
export const refDiagnosis = pgTable(
  'ref_diagnosis',
  {
    id: rowId(),
    datasetId: datasetId(),
    code: text().notNull(),
    description: text().notNull(),
    parentCode: text(),
    includedTerms: text(),
    notes: text(),
    chapter: text(),
    section: text(),
  },
  (t) => [index().on(t.datasetId, t.code)],
);

/**
 * Indice alfabetico delle malattie e dei traumatismi del manuale ICD-9-CM 2007 (D455): una riga per
 * voce stampata, con il livello e la voce sopra; i codici come stampati.
 */
export const refDiagnosisAlphabetic = pgTable(
  'ref_diagnosis_alphabetic',
  {
    id: rowId(),
    datasetId: datasetId(),
    identifier: text().notNull(),
    parentIdentifier: text(),
    level: integer().notNull(),
    term: text().notNull(),
    codes: text(),
    reference: text(),
    note: text(),
    /** «ipertensione» o «neoplasie»: le righe delle due tabelle, un codice per colonna. */
    tableName: text(),
    pdfPage: integer().notNull(),
  },
  (t) => [index().on(t.datasetId, t.identifier)],
);

/**
 * Sigle delle diagnosi (D459): la sigla, le parole intere da una fonte ufficiale con la pagina e la
 * citazione, e la voce dell'indice alfabetico con il codice stampato e quello terminale.
 */
export const refDiagnosisAbbreviation = pgTable(
  'ref_diagnosis_abbreviation',
  {
    id: rowId(),
    datasetId: datasetId(),
    abbreviation: text().notNull(),
    words: text().notNull(),
    source: text().notNull(),
    pdfPage: integer().notNull(),
    quote: text().notNull(),
    indexIdentifier: text().notNull(),
    indexCode: text().notNull(),
    code: text().notNull(),
  },
  (t) => [index().on(t.datasetId, t.abbreviation)],
);

/**
 * Diagnosi ICD-10-IM, l'elenco sistematico del Ministero (D311): una riga per codice e periodo di
 * validità, con capitoli e blocchi per la gerarchia. Alla data valgono le righe del periodo.
 */
export const refDiagnosisIcd10im = pgTable(
  'ref_diagnosis_icd10im',
  {
    id: rowId(),
    datasetId: datasetId(),
    identifier: text().notNull(),
    code: text().notNull(),
    description: text().notNull(),
    /** chapter, block, cat 3…cat 6. */
    level: text().notNull(),
    parentCode: text(),
    terminal: boolean().notNull(),
    /** La croce della doppia classificazione: «no», «esplicita» o «possibile». */
    dagger: text().notNull(),
    asterisk: boolean().notNull(),
    includedTerms: text(),
    excludedTerms: text(),
    notes: text(),
    validityFrom: date().notNull(),
    validityTo: date().notNull(),
  },
  (t) => [index().on(t.datasetId, t.code)],
);

/** La tabella di transcodifica fra ICD-9-CM e ICD-10-IM (D311), una riga per coppia e periodo. */
export const refIcd10imTranscoding = pgTable(
  'ref_icd10im_transcoding',
  {
    id: rowId(),
    datasetId: datasetId(),
    identifier: text().notNull(),
    icd9Code: text().notNull(),
    icd9Title: text(),
    /** Come lo scrive la tabella, con la croce o l'asterisco se c'è. */
    icd10Code: text().notNull(),
    icd10Title: text(),
    validityFrom: date().notNull(),
    validityTo: date().notNull(),
  },
  (t) => [index().on(t.datasetId)],
);

/**
 * Le tabelle dell'INAIL per i certificati di infortunio (D318): i comuni con i periodi di validità,
 * anche cessati, l'ASL e i CAP con la sede di ogni comune attivo, le nazioni con la cittadinanza.
 * Il certificato usa solo questi codici: l'INAIL scarta quelli che le sue tabelle non hanno.
 */
export const refInailMunicipality = pgTable(
  'ref_inail_municipality',
  {
    id: rowId(),
    datasetId: datasetId(),
    provinceAbbr: text(),
    istatCode: text().notNull(),
    name: text().notNull(),
    cadastralCode: text().notNull(),
    validFrom: date().notNull(),
    /** Vuota per i comuni attivi. */
    validTo: date(),
    /** A attivo, I inattivo o cessato. */
    status: text().notNull(),
  },
  (t) => [index().on(t.datasetId, t.istatCode)],
);

export const refInailAsl = pgTable(
  'ref_inail_asl',
  {
    id: rowId(),
    datasetId: datasetId(),
    provinceAbbr: text(),
    istatCode: text().notNull(),
    name: text().notNull(),
    aslCode: text().notNull(),
    aslName: text(),
  },
  (t) => [index().on(t.datasetId, t.istatCode)],
);

export const refInailPostalCode = pgTable(
  'ref_inail_postal_code',
  {
    id: rowId(),
    datasetId: datasetId(),
    provinceAbbr: text(),
    istatCode: text().notNull(),
    name: text().notNull(),
    postalCode: text().notNull(),
    branchCode: text(),
    branchName: text(),
  },
  (t) => [index().on(t.datasetId, t.istatCode)],
);

export const refInailNation = pgTable(
  'ref_inail_nation',
  {
    id: rowId(),
    datasetId: datasetId(),
    /** Codice Belfiore: vale per la nazione e per la cittadinanza. */
    code: text().notNull(),
    nation: text().notNull(),
    citizenship: text(),
  },
  (t) => [index().on(t.datasetId, t.code)],
);

/**
 * Elenco delle malattie dell'art. 139 del DPR 1124/1965 (DM 15 novembre 2023, D320): una riga per
 * malattia, con lista, gruppo, agente o lavorazione, codice identificativo e ICD-10 come stampati.
 */
export const refOccupationalDisease = pgTable(
  'ref_occupational_disease',
  {
    id: rowId(),
    datasetId: datasetId(),
    list: text().notNull(),
    group: text().notNull(),
    groupTitle: text().notNull(),
    agentNumber: text().notNull(),
    agent: text(),
    /** La lavorazione, quando lo stesso agente ne ha più d'una. */
    work: text(),
    section: text(),
    heading: text(),
    /** Vuota dove la Gazzetta non la stampa. */
    disease: text(),
    code: text().notNull(),
    printedCode: text(),
    icd10: text(),
    /** L'ordine della Gazzetta. */
    position: integer().notNull(),
    pdfPage: integer(),
    transcriptionNote: text(),
    decreeNote: text(),
  },
  (t) => [index().on(t.datasetId, t.code), index().on(t.datasetId, t.position)],
);

/**
 * Elenco delle malattie infettive sottoposte a sorveglianza (D426): l'allegato A del DM 7 marzo
 * 2022 nella versione in vigore, con il codice e l'allerta delle specifiche PREMAL. Una riga per
 * malattia, nell'ordine della Gazzetta.
 */
export const refInfectiousDisease = pgTable(
  'ref_infectious_disease',
  {
    id: rowId(),
    datasetId: datasetId(),
    /** Uno o più codici ICD-9-CM come stampati. */
    code: text().notNull(),
    disease: text().notNull(),
    printedText: text().notNull(),
    /** Il codice PREMAL, unico nella versione. */
    premalCode: text().notNull(),
    premalDisease: text().notNull(),
    /** «Allerta sanitaria» delle specifiche: segnalazione entro 12 ore invece di 48. */
    alert: boolean().notNull(),
    /** L'ordine della Gazzetta. */
    position: integer().notNull(),
    pdfPage: integer(),
    specsPage: integer(),
    transcriptionNote: text(),
    decreeNote: text(),
  },
  (t) => [index().on(t.datasetId, t.premalCode), index().on(t.datasetId, t.position)],
);

/**
 * Documentazione da allegare al certificato medico introduttivo (D427): i punti 2.1 e 2.2
 * dell'allegato del DM 10 aprile 2025, n. 94, per diabete di tipo 2, disturbo dello spettro
 * autistico e sclerosi multipla. Una riga per voce, nell'ordine della Gazzetta, con la categoria
 * ICD-9-CM che lega la patologia ai codici del certificato.
 */
export const refDisabilityDocumentation = pgTable(
  'ref_disability_documentation',
  {
    id: rowId(),
    datasetId: datasetId(),
    pathology: text().notNull(),
    /** Categoria ICD-9-CM a tre cifre. */
    category: text().notNull(),
    /** Quinte cifre escluse, separate da spazi (il diabete di tipo 1 nella categoria 250). */
    excludedFifthDigits: text(),
    /** «2.1» da allegare, «2.2» se disponibile. */
    part: text().notNull(),
    /** 0 paragrafo, 1 voce, 2 sottovoce, 3 voce numerata. */
    level: integer().notNull(),
    item: text().notNull(),
    position: integer().notNull(),
    gazettePage: integer(),
    pdfPage: integer(),
    transcriptionNote: text(),
  },
  (t) => [index().on(t.datasetId, t.category), index().on(t.datasetId, t.position)],
);

/**
 * Allegati 4A, 9 e 10 del DPCM LEA (D350): una riga per voce, nell'ordine del PDF, con i titoli
 * che valgono per le voci che seguono.
 */
export const refLeaList = pgTable(
  'ref_lea_list',
  {
    id: rowId(),
    datasetId: datasetId(),
    annex: text().notNull(),
    section: text().notNull(),
    subsection: text(),
    group: text(),
    entryType: text().notNull(),
    marker: text(),
    code: text(),
    description: text().notNull(),
    condition: text(),
    note: text(),
    /** L'ordine del PDF. */
    position: integer().notNull(),
  },
  (t) => [index().on(t.datasetId, t.annex, t.position)],
);

/** Tabella dei dati di ogni tipo di banca dati. */
export const REFERENCE_TABLES = {
  farmaci: refDrug,
  farmaci_classe: refDrugClass,
  farmaci_dpc: refDpcDrug,
  farmaci_trasparenza: refDrugTransparency,
  farmaci_carenti: refDrugShortage,
  registri_aifa: refDrugRegistry,
  comuni: refMunicipality,
  prestazioni: refService,
  note_prestazioni: refServiceNote,
  esenzioni: refExemption,
  esenzioni_prestazioni: refExemptionService,
  diagnosi: refDiagnosis,
  diagnosi_indice: refDiagnosisAlphabetic,
  diagnosi_sigle: refDiagnosisAbbreviation,
  diagnosi_icd10im: refDiagnosisIcd10im,
  transcodifica_icd10im: refIcd10imTranscoding,
  prestazioni_aggiuntive: refAdditionalService,
  presidi: refSupply,
  inail_comuni: refInailMunicipality,
  inail_asl: refInailAsl,
  inail_cap: refInailPostalCode,
  inail_nazioni: refInailNation,
  malattie_professionali: refOccupationalDisease,
  malattie_infettive: refInfectiousDisease,
  documentazione_disabilita: refDisabilityDocumentation,
  lea_elenchi: refLeaList,
} as const;

/**
 * Ogni aggiornamento delle banche dati (D156): sync, poi l'importazione con i suoi controlli. Il
 * registro dice quando, chi l'ha avviato, com'è andata e che cosa va controllato a mano; le
 * schermate ne ricavano se una versione in uso è più vecchia del previsto (A6).
 */
export const referenceUpdateRun = pgTable(
  'reference_update_run',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** «comando» (riga di comando), «automatico» (ogni notte) o «pulsante» (dagli strumenti). */
    trigger: text().notNull(),
    requestedBy: text().notNull(),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    finishedAt: timestamp({ withTimezone: true }),
    /** Vero finché l'aggiornamento è in corso, poi vuoto: ne gira uno solo alla volta. */
    running: boolean(),
    /** «ok», «da_verificare», «errore» o «interrotto». */
    outcome: text(),
    syncExitCode: integer(),
    /** Il rapporto di sync in JSON (ultimo-rapporto.json di quel giro). */
    syncReport: jsonb(),
    /** Il rapporto dell'importazione, file per file. */
    importReport: jsonb(),
    /** Stato di ogni serie in uso alla fine del giro: controllata, in attesa, da trascrivere. */
    seriesStatus: jsonb(),
    /** Che cosa è andato storto prima o fuori dai rapporti (sync che non parte, lucchetto). */
    message: text(),
    /** Ultima parte dell'output di sync, per chi deve capire un errore. */
    output: text(),
  },
  (t) => [unique().on(t.running), index().on(t.startedAt)],
);
