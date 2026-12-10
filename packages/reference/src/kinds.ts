/**
 * Tipi di banca dati che il servizio sa importare, con i loro campi. I nomi dei campi sono quelli
 * del database; le colonne dei file d'origine si collegano ai campi nelle mappature (data/).
 */

/**
 * `period`: un periodo di validità scritto «GG/MM/AAAA - GG/MM/AAAA», come lo scrivono i file
 * ICD-10-IM del Ministero per ogni riga (D311). Diventa «AAAA-MM-GG/AAAA-MM-GG» (la forma degli
 * intervalli della ISO 8601), che l'importazione salva in due date.
 */
export type FieldType = 'text' | 'number' | 'boolean' | 'date' | 'period';

export interface FieldSpec {
  type: FieldType;
  required?: boolean;
  /** Forma del valore, se il formato è noto (AIC, ATC, codice catastale…). */
  pattern?: RegExp;
  /** Che cosa dice la forma, per i messaggi. */
  patternLabel?: string;
}

// Forme ricavate dai file e dai documenti letti: le fonti sono in docs/banche-dati.md.
const AIC: FieldSpec = { type: 'text', pattern: /^\d{9}$/, patternLabel: '9 cifre' };
/**
 * Il collegamento a un documento della Banca Dati Farmaci dell'AIFA (D391), come lo scrive
 * l'anagrafica delle confezioni: il servizio dell'AIFA con il codice della ditta titolare, il codice
 * del farmaco (le prime sei cifre dell'AIC, senza gli zeri davanti) e il tipo del documento,
 * «RCP» per la scheda tecnica e «FI» per il foglio illustrativo. Forma letta il 7/12/2026 su tutte
 * le 160.075 righe del file di quel giorno.
 */
const aifaDocument = (kind: 'RCP' | 'FI'): FieldSpec => ({
  type: 'text',
  pattern: new RegExp(
    `^https://api\\.aifa\\.gov\\.it/aifa-bdf-eif-be/1\\.0\\.0/organizzazione/[0-9]+/farmaci/[0-9]+/stampati\\?ts=${kind}$`,
  ),
  patternLabel: `collegamento della Banca Dati Farmaci dell'AIFA, «…/stampati?ts=${kind}»`,
});
const ATC: FieldSpec = {
  type: 'text',
  pattern: /^[A-Z](?:\d{2}(?:[A-Z](?:[A-Z](?:\d{2})?)?)?)?$/,
  patternLabel: 'codice ATC (per esempio N02BE01)',
};
/**
 * Codice ICD-9-CM delle diagnosi come lo scrive l'elenco sistematico: categorie di tre cifre (001–999),
 * codici V di due cifre (V01–V91) ed E di tre (E800–E999), con al più due decimali (uno per i codici
 * E). Più stretto dello schema del certificato (sick-leave), che accetta anche forme che la
 * classificazione non usa.
 */
const ICD9: FieldSpec = {
  type: 'text',
  pattern: /^(?:\d{3}(?:\.\d{1,2})?|V\d{2}(?:\.\d{1,2})?|E\d{3}(?:\.\d)?)$/,
  patternLabel: 'codice ICD-9-CM (per esempio 401.9, 250.00, V17.3, E880.0)',
};

/**
 * I codici come li stampa l'indice alfabetico ICD-9-CM (D455): uno o più, quello della
 * manifestazione fra quadre («250.8 [731.8]»), «-» per una colonna vuota delle tabelle.
 */
const ICD9_CODE = String.raw`(?:\d{3}(?:\.\d{1,2})?|V\d{2}(?:\.\d{1,2})?|E\d{3}(?:\.\d)?)`;
const ICD9_PRINTED: FieldSpec = {
  type: 'text',
  pattern: new RegExp(
    `^(?:${ICD9_CODE}|-)(?: \\[${ICD9_CODE}\\])?(?: (?:${ICD9_CODE}|-)(?: \\[${ICD9_CODE}\\])?)*$`,
  ),
  patternLabel: 'codici ICD-9-CM come stampati (per esempio 250.8 [731.8]; 401.0 401.1 401.9)',
};

/**
 * Le righe dell'elenco sistematico ICD-10-IM, come le scrive il file del Ministero (versione gamma
 * 2.2, letto l'1/12/2026, D311): i capitoli in numeri romani (I, II…), i blocchi come intervallo
 * (A00-A09) e i codici, una lettera e due cifre con al più quattro caratteri dopo il punto (A00,
 * A00.0, M01.30). Capitoli e blocchi non si usano per codificare: danno la gerarchia.
 */
const ICD10IM_ENTRY: FieldSpec = {
  type: 'text',
  pattern: /^(?:[IVX]{1,5}|[A-Z]\d{2}-[A-Z]\d{2}|[A-Z]\d{2}(?:\.[0-9A-Z]{1,4})?)$/,
  patternLabel: 'capitolo, blocco o codice ICD-10-IM (per esempio IX, I10-I15, I10, E11.9)',
};

/**
 * Il codice ICD-10-IM nella tabella di transcodifica: con il segno della doppia classificazione
 * quando c'è, la croce per l'eziologia e l'asterisco per la manifestazione (A18.11†, H13.8*).
 */
const ICD10IM_MARKED: FieldSpec = {
  type: 'text',
  pattern: /^[A-Z]\d{2}(?:\.[0-9A-Z]{1,4})?[†*]?$/u,
  patternLabel: 'codice ICD-10-IM, con la croce o l’asterisco se c’è (per esempio I10, A18.11†)',
};
export const KINDS = {
  /** Anagrafica dei farmaci (AIFA): una riga per confezione. */
  farmaci: {
    label: 'Anagrafica dei farmaci',
    fields: {
      aic: { ...AIC, required: true },
      name: { type: 'text' },
      pack: { type: 'text' },
      activeIngredient: { type: 'text' },
      atc: ATC,
      form: { type: 'text' },
      supplyRegime: { type: 'text' },
      /** Ditta titolare dell'AIC: per i generici, il nome del fornitore (D151). */
      holder: { type: 'text' },
      /**
       * Stato amministrativo della confezione (D205): nel file del 20/11/2026 «Autorizzata» o
       * «Sospesa». Le confezioni revocate nel file non ci sono.
       */
      adminState: { type: 'text' },
      /**
       * I documenti del farmaco nella Banca Dati Farmaci dell'AIFA (D391): scheda tecnica (RCP) e
       * foglio illustrativo (FI). Il programma non li scarica: il medico li apre sul sito dell'AIFA.
       */
      rcpLink: aifaDocument('RCP'),
      fiLink: aifaDocument('FI'),
    },
  },
  /**
   * Registri di monitoraggio e piani terapeutici AIFA attivi (D206): una riga per farmaco e
   * indicazione. Il file non ha l'AIC: i registri si collegano ai farmaci per ATC.
   */
  registri_aifa: {
    label: 'Registri e piani terapeutici AIFA',
    fields: {
      /** Il farmaco del registro, come lo scrive AIFA. */
      name: { type: 'text', required: true },
      activeIngredient: { type: 'text' },
      atc: ATC,
      /** «Indicazione rimborsata», con le parole dell'elenco. */
      reimbursedIndication: { type: 'text' },
      condition: { type: 'text' },
      /** «Tipologia di Monitoraggio»: Registro, Piano Terapeutico, Registro semplificato… */
      monitoringType: { type: 'text' },
      monitoringState: { type: 'text' },
      therapeuticArea: { type: 'text' },
      monitoringStart: { type: 'date' },
      /** Indirizzo della scheda sul sito di AIFA, come lo scrive l'elenco. */
      sheetUrl: { type: 'text' },
    },
  },
  /** Elenchi AIFA dei farmaci di classe A e H, con prezzo e gruppo di equivalenza. */
  farmaci_classe: {
    label: 'Farmaci per classe (A e H)',
    fields: {
      aic: { ...AIC, required: true },
      drugClass: { type: 'text', required: true, pattern: /^(?:A|H)$/, patternLabel: 'A o H' },
      activeIngredient: { type: 'text' },
      price: { type: 'number' },
      equivalenceGroup: { type: 'text' },
      aifaNote: { type: 'text' },
    },
  },
  /** Farmaci PHT in distribuzione per conto della regione, da una trascrizione controllata. */
  farmaci_dpc: {
    label: 'Farmaci in distribuzione per conto (DPC)',
    /** Campi che identificano una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['activeIngredient', 'atc'],
    fields: {
      activeIngredient: { type: 'text', required: true },
      atc: ATC,
      aifaNote: { type: 'text' },
      planRequired: { type: 'boolean' },
    },
  },
  /** Elenco ISTAT dei comuni. */
  comuni: {
    label: 'Comuni e codici catastali',
    fields: {
      istatCode: { type: 'text', required: true, pattern: /^\d{6}$/, patternLabel: '6 cifre' },
      name: { type: 'text', required: true },
      region: { type: 'text' },
      provinceAbbr: { type: 'text', pattern: /^[A-Z]{2}$/, patternLabel: 'due lettere' },
      cadastralCode: {
        type: 'text',
        required: true,
        pattern: /^[A-Z]\d{3}$/,
        patternLabel: 'una lettera e tre cifre',
      },
    },
  },
  /** Catalogo regionale delle prestazioni di specialistica, da una trascrizione controllata. */
  prestazioni: {
    label: 'Catalogo regionale delle prestazioni',
    /** Campi che identificano una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['regionalCode', 'branch'],
    fields: {
      regionalCode: { type: 'text', required: true },
      nationalCode: { type: 'text' },
      description: { type: 'text', required: true },
      branch: { type: 'text' },
      fee: { type: 'number' },
      notes: { type: 'text' },
      /**
       * «Prestazione Ciclo» del catalogo: prestazione a ciclo di sedute, la sola che porta il numero
       * di sedute in ricetta (numsedute, specifiche del Sistema TS dell'08/07/2026, p. 42; D276).
       */
      cycle: { type: 'boolean' },
      /** «Numero Sedute» del catalogo: le sedute al più del ciclo, come nel DPCM LEA (D276). */
      sessions: { type: 'number' },
    },
  },
  /**
   * Note del nomenclatore della specialistica (D276): l'allegato 4D del DPCM LEA, con l'allegato 4
   * che dice a quali prestazioni si applica ogni nota. Una nota per codice del nomenclatore:
   * condizione di erogabilità o indicazione di appropriatezza prescrittiva.
   */
  note_prestazioni: {
    label: 'Note del nomenclatore (condizioni di erogabilità)',
    /** Campi che identificano una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['nationalCode'],
    fields: {
      nationalCode: { type: 'text', required: true },
      note: {
        type: 'text',
        required: true,
        pattern: /^\d{1,3}[A-Z]?$/,
        patternLabel: 'numero della nota (per esempio 7)',
      },
      noteKind: {
        type: 'text',
        required: true,
        pattern: /^(?:condizione|appropriatezza)$/,
        patternLabel: '«condizione» o «appropriatezza»',
      },
      noteText: { type: 'text', required: true },
    },
  },
  /** Catalogo delle esenzioni, da una trascrizione controllata. */
  esenzioni: {
    label: 'Catalogo delle esenzioni',
    /** Campi che identificano una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['code'],
    fields: {
      code: { type: 'text', required: true },
      description: { type: 'text', required: true },
    },
  },
  /**
   * Diagnosi ICD-9-CM, versione italiana 2007 (elenco sistematico delle malattie e dei
   * traumatismi), da una trascrizione controllata del PDF del Ministero (D186). Il codice del padre
   * dà la gerarchia: un codice con sottocodici è una categoria.
   */
  diagnosi: {
    label: 'Diagnosi ICD-9-CM',
    /** Il codice identifica una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['code'],
    fields: {
      code: { ...ICD9, required: true },
      description: { type: 'text', required: true },
      parentCode: ICD9,
      includedTerms: { type: 'text' },
      notes: { type: 'text' },
      chapter: { type: 'text' },
      section: { type: 'text' },
    },
  },
  /**
   * Indice alfabetico delle malattie e dei traumatismi del manuale ICD-9-CM 2007 (D455), come
   * stampato: una riga per voce, con il livello (0 la voce principale, 1 il primo rientro…) e la
   * voce sopra. Lega sinonimi e forme diverse ai codici: il motore dei codici proposti cerca anche
   * queste voci nelle parole del medico. Nelle tabelle dell'ipertensione e delle neoplasie una riga
   * ha un codice per colonna.
   */
  diagnosi_indice: {
    label: 'Indice alfabetico ICD-9-CM',
    fields: {
      identifier: { type: 'text', required: true, pattern: /^\d{5}$/, patternLabel: '5 cifre' },
      parentIdentifier: { type: 'text', pattern: /^\d{5}$/, patternLabel: '5 cifre' },
      level: { type: 'number', required: true },
      term: { type: 'text', required: true },
      codes: ICD9_PRINTED,
      /** I rimandi: «V. …», «v. anche …», «vedi …». */
      reference: { type: 'text' },
      /** Il riquadro «Nota» sotto la voce. */
      note: { type: 'text' },
      tableName: {
        type: 'text',
        pattern: /^(?:ipertensione|neoplasie)$/,
        patternLabel: '«ipertensione» o «neoplasie»',
      },
      pdfPage: { type: 'number', required: true },
    },
  },
  /**
   * Sigle delle diagnosi (D459): per ogni sigla le parole intere come le scrive una fonte ufficiale,
   * con la pagina e la citazione, e la voce dell'indice alfabetico ICD-9-CM con il suo codice.
   * L'indice non ha le sigle che il medico scrive nelle note (BPCO, IMA, TVP): il motore dei codici
   * proposti le legge da qui, scritte in maiuscolo come nell'elenco. Il codice proposto è terminale:
   * quello stampato nella voce o un suo sottocodice.
   */
  diagnosi_sigle: {
    label: 'Sigle delle diagnosi ICD-9-CM',
    fields: {
      abbreviation: {
        type: 'text',
        required: true,
        pattern: /^[A-Z]{3,6}$/,
        patternLabel: 'da 3 a 6 lettere maiuscole',
      },
      words: { type: 'text', required: true },
      source: { type: 'text', required: true },
      pdfPage: { type: 'number', required: true },
      quote: { type: 'text', required: true },
      indexIdentifier: {
        type: 'text',
        required: true,
        pattern: /^\d{5}$/,
        patternLabel: '5 cifre',
      },
      indexCode: { ...ICD9, required: true },
      code: { ...ICD9, required: true },
    },
  },
  /**
   * Diagnosi ICD-10-IM, l'elenco sistematico del Ministero della Salute (D311): dal 1/1/2027
   * sostituisce ICD-9-CM nei sistemi informativi sanitari (DM 23/10/2025). Ogni riga ha il suo
   * periodo di validità: alla data valgono solo le righe che la comprendono. Un codice si usa per
   * codificare solo se è terminale.
   */
  diagnosi_icd10im: {
    label: 'Diagnosi ICD-10-IM',
    fields: {
      /** «Identificativo» del file: una riga, con la sua versione. */
      identifier: { type: 'text', required: true },
      code: { ...ICD10IM_ENTRY, required: true },
      description: { type: 'text', required: true },
      /** «Tipo»: chapter, block, cat 3, cat 4, cat 5, cat 6. */
      level: {
        type: 'text',
        required: true,
        pattern: /^(?:chapter|block|cat [3-6])$/,
        patternLabel: '«chapter», «block» o «cat 3»…«cat 6»',
      },
      /** «Padre»: il codice sopra; per i capitoli il file vi scrive l'intervallo dei codici. */
      parentCode: { type: 'text' },
      /** «Codice Terminale»: si usa per codificare. */
      terminal: { type: 'boolean', required: true },
      /** «Codice Daga»: la croce della doppia classificazione, esplicita o possibile. */
      dagger: {
        type: 'text',
        required: true,
        pattern: /^(?:no|esplicita|possibile)$/,
        patternLabel: '«no», «esplicita» o «possibile»',
      },
      /** «Codice Asterisco»: la manifestazione della doppia classificazione. */
      asterisk: { type: 'boolean', required: true },
      includedTerms: { type: 'text' },
      excludedTerms: { type: 'text' },
      notes: { type: 'text' },
      validity: { type: 'period', required: true },
    },
  },
  /**
   * Tabella di transcodifica fra ICD-9-CM e ICD-10-IM del Ministero (D311), nei due sensi: una riga
   * per coppia di codici, molti a molti. Serve a proporre al medico il codice ICD-9-CM che Profilo
   * Sanitario Sintetico e certificati vogliono ancora; la scelta resta sua.
   */
  transcodifica_icd10im: {
    label: 'Transcodifica ICD-9-CM e ICD-10-IM',
    fields: {
      /** «Codice Identificativo» del file: i due codici e il giorno d'inizio. */
      identifier: { type: 'text', required: true },
      icd9Code: { ...ICD9, required: true },
      icd9Title: { type: 'text' },
      icd10Code: { ...ICD10IM_MARKED, required: true },
      icd10Title: { type: 'text' },
      validity: { type: 'period', required: true },
    },
  },
  /**
   * Lista di trasparenza AIFA (farmaci equivalenti): per ogni confezione il prezzo di riferimento
   * del SSN, il prezzo al pubblico e la differenza (D202). La colonna «Nota» del file è
   * un'annotazione in parole, non il numero della nota AIFA: si chiama `remark`.
   */
  farmaci_trasparenza: {
    label: 'Lista di trasparenza AIFA',
    fields: {
      aic: { ...AIC, required: true },
      activeIngredient: { type: 'text' },
      referencePack: { type: 'text' },
      atc: ATC,
      name: { type: 'text' },
      pack: { type: 'text' },
      holder: { type: 'text' },
      referencePrice: { type: 'number' },
      publicPrice: { type: 'number' },
      priceDifference: { type: 'number' },
      remark: { type: 'text' },
      equivalenceGroup: { type: 'text' },
    },
  },
  /**
   * Farmaci temporaneamente carenti (AIFA), con la motivazione e le indicazioni dell'AIFA (D202).
   * Un farmaco resta nell'elenco finché il titolare non comunica la fine della carenza, anche
   * oltre la data di fine presunta (avvertenza in testa al file).
   */
  farmaci_carenti: {
    label: 'Farmaci carenti (AIFA)',
    fields: {
      aic: { ...AIC, required: true },
      name: { type: 'text' },
      activeIngredient: { type: 'text' },
      formStrength: { type: 'text' },
      holder: { type: 'text' },
      startOn: { type: 'date' },
      expectedEndOn: { type: 'date' },
      equivalentAvailable: { type: 'boolean' },
      reason: { type: 'text' },
      aifaAdvice: { type: 'text' },
      aifaNote: { type: 'text' },
      reimbursementClass: { type: 'text' },
      atc: ATC,
    },
  },
  /** Esenzioni e prestazioni associate per il controllo R17, da una trascrizione. */
  /**
   * Prestazioni aggiuntive (PPIP) con il loro compenso: l'allegato 6 dell'ACN della medicina
   * generale in vigore, le aggiunte dell'accordo integrativo regionale e, quando l'ASL lo dirà,
   * quelle dell'accordo aziendale. Una serie per livello, ognuna con la sua data di efficacia (D212).
   */
  prestazioni_aggiuntive: {
    label: 'Prestazioni aggiuntive (PPIP)',
    /** Campi che identificano una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['code'],
    fields: {
      /** Lettera e numero del nomenclatore (A1, B4) o riferimento all'accordo regionale. */
      code: { type: 'text', required: true },
      /** Sezione del nomenclatore: A, B, oppure l'accordo che la aggiunge. */
      section: { type: 'text', required: true },
      description: { type: 'text', required: true },
      /** Prestazione soggetta ad autorizzazione (sezione B dell'allegato 6). */
      authorization: { type: 'boolean', required: true },
      /** Compenso in euro come lo dice l'atto. */
      compensation: { type: 'number' },
      notes: { type: 'text' },
    },
  },
  /**
   * Nomenclatore dei presidi dell'assistenza integrativa, dagli allegati del DPCM LEA: l'allegato 3
   * (presidi per persone affette da patologia diabetica e da malattie rare, art. 13, D218) e
   * l'allegato 2 (ausili monouso, art. 11, D236). Ogni voce è un presidio con il suo codice,
   * oppure una delle malattie rare che danno diritto ai presidi dell'allegato 3.
   */
  presidi: {
    label: 'Presidi dell’assistenza integrativa (DPCM LEA)',
    /** Campi che identificano una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['entryType', 'code', 'description'],
    fields: {
      /**
       * «presidio» o «malattia_rara»: un altro valore ferma l'importazione, perché la voce finirebbe
       * fra i presidi da prescrivere (D232).
       */
      entryType: {
        type: 'text',
        required: true,
        pattern: /^(?:presidio|malattia_rara)$/,
        patternLabel: '«presidio» o «malattia_rara»',
      },
      /** Il codice come lo scrive l'allegato; due codici nella stessa cella: «A / B». */
      code: { type: 'text', required: true },
      description: { type: 'text', required: true },
      /** Il titolo del gruppo nell'allegato («Lancette pungidito»), o «Malattie rare». */
      group: { type: 'text', required: true },
      /** Numero dell'allegato del DPCM: «2» o «3». */
      annex: { type: 'text', required: true },
      /** La quantità come la stampa l'allegato («60», «20 + 60», «2/anno»), se c'è (D237). */
      quantity: { type: 'text' },
      /** L'intestazione stampata della colonna delle quantità («quantità erogabile»…) (D237). */
      quantityHeading: { type: 'text' },
    },
  },
  /**
   * Prestazioni di ogni esenzione: per le malattie croniche la terza parte dell'allegato 8 del DPCM
   * LEA (D338). Ogni voce è una prestazione con il codice del nomenclatore, la visita di controllo
   * che l'allegato scrive senza codice, o un testo senza codice («LE PRESTAZIONI SANITARIE
   * APPROPRIATE…»), con quello che l'allegato stampa accanto: simbolo, note, frequenza, gruppo delle
   * alternative («OPPURE») e condizione della colonna di sinistra.
   */
  esenzioni_prestazioni: {
    label: 'Esenzioni e prestazioni associate',
    /** Campi che identificano una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['exemptionCode', 'entryType', 'serviceCode', 'condition', 'description'],
    fields: {
      /** Il codice dell'esenzione; per l'allegato 8 quello della condizione (013, 0A02). */
      exemptionCode: { type: 'text', required: true },
      /**
       * «prestazione», «visita_controllo» o «testo»: un altro valore ferma l'importazione, perché
       * la voce finirebbe fra le prestazioni dell'esenzione (D338).
       */
      entryType: {
        type: 'text',
        required: true,
        pattern: /^(?:prestazione|visita_controllo|testo)$/,
        patternLabel: '«prestazione», «visita_controllo» o «testo»',
      },
      /** Il codice del nomenclatore: c'è per le prestazioni, non per le voci senza codice. */
      serviceCode: { type: 'text' },
      description: { type: 'text' },
      /** Il simbolo stampato accanto al codice (H, R, $, ($), (§)), se c'è. */
      marker: { type: 'text' },
      /** Le note della sezione che riguardano la voce («* NOTA: …», «($) …»). */
      note: { type: 'text' },
      /** La frequenza come la stampa l'allegato («Ogni 6 mesi»). */
      frequency: { type: 'text' },
      /** Il numero del gruppo di voci legate da «OPPURE» nella sezione. */
      alternative: { type: 'text' },
      /** La condizione della colonna di sinistra («In trattamento con farmaci biologici…»). */
      condition: { type: 'text' },
    },
  },
  /**
   * Comuni nelle tabelle dell'INAIL per i certificati di infortunio (D318), anche quelli cessati,
   * ognuno con il suo periodo di validità: il comune di nascita deve essere valido alla data di
   * nascita (specifiche dello schema 2.1). Una riga per nome e periodo; senza fine se è attivo.
   */
  inail_comuni: {
    label: 'Comuni dell’INAIL, con i periodi di validità',
    fields: {
      provinceAbbr: { type: 'text', pattern: /^[A-Z]{2}$/, patternLabel: 'due lettere' },
      istatCode: { type: 'text', required: true, pattern: /^\d{6}$/, patternLabel: '6 cifre' },
      name: { type: 'text', required: true },
      cadastralCode: {
        type: 'text',
        required: true,
        pattern: /^[A-Z]\d{3}$/,
        patternLabel: 'una lettera e tre cifre',
      },
      validFrom: { type: 'date', required: true },
      validTo: { type: 'date' },
      /** «Stato»: A attivo, I inattivo o cessato. */
      status: { type: 'text', required: true, pattern: /^[AI]$/, patternLabel: '«A» o «I»' },
    },
  },
  /** L'ASL di ogni comune attivo, come la conosce l'INAIL (D318); Roma ne ha più d'una. */
  inail_asl: {
    label: 'ASL dei comuni (INAIL)',
    fields: {
      provinceAbbr: { type: 'text', pattern: /^[A-Z]{2}$/, patternLabel: 'due lettere' },
      istatCode: { type: 'text', required: true, pattern: /^\d{6}$/, patternLabel: '6 cifre' },
      name: { type: 'text', required: true },
      aslCode: {
        type: 'text',
        required: true,
        pattern: /^[A-Z]{2}\d{3}$/,
        patternLabel: 'due lettere e tre cifre',
      },
      aslName: { type: 'text' },
    },
  },
  /**
   * CAP e sede INAIL competente di ogni comune attivo (D318): una riga per coppia di comune e CAP,
   * perché un comune può avere più CAP e un CAP più comuni.
   */
  inail_cap: {
    label: 'CAP e sedi INAIL dei comuni',
    fields: {
      provinceAbbr: { type: 'text', pattern: /^[A-Z]{2}$/, patternLabel: 'due lettere' },
      istatCode: { type: 'text', required: true, pattern: /^\d{6}$/, patternLabel: '6 cifre' },
      name: { type: 'text', required: true },
      postalCode: { type: 'text', required: true, pattern: /^\d{5}$/, patternLabel: '5 cifre' },
      branchCode: { type: 'text', pattern: /^\d+$/, patternLabel: 'cifre' },
      branchName: { type: 'text' },
    },
  },
  /**
   * Nazioni e cittadinanze dell'INAIL (D318): il codice Belfiore vale per la nazione e per la
   * cittadinanza (W001 Italia, italiana; W002 nessuna nazione, apolide).
   */
  inail_nazioni: {
    label: 'Nazioni e cittadinanze (INAIL)',
    fields: {
      code: {
        type: 'text',
        required: true,
        pattern: /^[A-Z]\d{3}$/,
        patternLabel: 'una lettera e tre cifre',
      },
      nation: { type: 'text', required: true },
      citizenship: { type: 'text' },
    },
  },
  /**
   * Elenco delle malattie per le quali è obbligatoria la denuncia ai sensi dell'art. 139 del DPR
   * 1124/1965 (DM 15 novembre 2023, D320): una riga per malattia, con la lista, il gruppo,
   * l'agente o la lavorazione e il codice identificativo stampato nella Gazzetta. Il certificato di
   * malattia professionale ne prende lista, codice e malattia.
   */
  malattie_professionali: {
    label: 'Elenco delle malattie professionali (art. 139)',
    /** Campi che identificano una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['code', 'disease', 'icd10'],
    fields: {
      list: {
        type: 'text',
        required: true,
        pattern: /^(?:I|II|III)$/,
        patternLabel: 'I, II o III',
      },
      group: { type: 'text', required: true, pattern: /^[1-7]$/, patternLabel: 'da 1 a 7' },
      groupTitle: { type: 'text', required: true },
      /** Il numero dell'agente come lo stampa la tabella: «01», o «10.01» per i sottonumeri. */
      agentNumber: {
        type: 'text',
        required: true,
        pattern: /^\d{2}(?:\.\d{2})?$/,
        patternLabel: 'due cifre, o due cifre, punto e due cifre',
      },
      agent: { type: 'text' },
      /** La lavorazione, quando lo stesso agente ne ha più d'una (I.2.04: spalla, gomito…). */
      work: { type: 'text' },
      /** Il sottotitolo della tabella che vale per gli agenti che seguono. */
      section: { type: 'text' },
      /** Il titolo delle malattie che seguono, come lo stampa la tabella (finisce con «:»). */
      heading: { type: 'text' },
      /** Vuota dove la Gazzetta non la stampa (III.6.10.02 e seguenti, III.6.13). */
      disease: { type: 'text' },
      /** Il codice identificativo nella forma regolare: lista, gruppo e agente, col punto finale. */
      code: {
        type: 'text',
        required: true,
        pattern: /^(?:I|II|III)\.[1-7]\.\d{2}\.(?:\d{2}\.)?$/,
        patternLabel: 'lista, gruppo e agente (per esempio I.1.01. o III.6.10.01.)',
      },
      /** Il codice come stampato; vuoto dove la Gazzetta non lo stampa. */
      printedCode: { type: 'text' },
      /** Uno o più codici o intervalli ICD-10 separati da uno spazio (C82-C85 C90). */
      icd10: {
        type: 'text',
        pattern:
          /^[A-Z]\d{2}(?:\.\d{1,2})?(?:-[A-Z]\d{2}(?:\.\d{1,2})?)?(?: [A-Z]\d{2}(?:\.\d{1,2})?(?:-[A-Z]\d{2}(?:\.\d{1,2})?)?)*$/,
        patternLabel: 'codici o intervalli ICD-10 (per esempio J63.8, C82-C96)',
      },
      /** Posizione della riga nella Gazzetta: l'ordine dell'elenco. */
      position: { type: 'number', required: true },
      pdfPage: { type: 'number' },
      /** Che cosa la trascrizione dice della riga (codice non stampato, stampato diverso…). */
      transcriptionNote: { type: 'text' },
      /** Una nota del decreto per la riga, come la (°) del gruppo 7 della lista II. */
      decreeNote: { type: 'text' },
    },
  },
  /**
   * Elenco delle malattie infettive sottoposte a sorveglianza (D426): l'allegato A del DM 7 marzo
   * 2022 (sistema PREMAL) nella versione in vigore, con il codice e l'allerta delle specifiche
   * PREMAL del Ministero. La segnalazione del medico all'ASL ne prende malattia e allerta, da cui il
   * termine di 12 o 48 ore (art. 5, c. 1, del DM 7/3/2022).
   */
  malattie_infettive: {
    label: 'Malattie infettive sottoposte a sorveglianza (PREMAL)',
    /** Campi che identificano una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['premalCode', 'disease'],
    fields: {
      /**
       * Uno o più codici ICD-9-CM come stampati, con virgole e trattini («070.51 – 070.54»,
       * «011, 012-012.8»); 000.0 per le infezioni correlate all'assistenza, provvisorio.
       */
      code: {
        type: 'text',
        required: true,
        pattern: /^\d{3}(?:\.\d{1,2})?(?:(?:, ?| ?[–-] ?)\d{3}(?:\.\d{1,2})?)*$/,
        patternLabel:
          'codici ICD-9-CM separati da virgole o trattini (per esempio 070.1 o 084.0 – 084.6)',
      },
      disease: { type: 'text', required: true },
      /** La cella della Gazzetta com'è: codici e malattia in una colonna sola. */
      printedText: { type: 'text', required: true },
      /** Il codice della malattia nel sistema PREMAL: le cifre ICD-9-CM, con CH, ZI e ZC per il 066.3. */
      premalCode: {
        type: 'text',
        required: true,
        pattern: /^\d{3,5}(?:CH|ZI|ZC)?$/,
        patternLabel: 'da tre a cinque cifre, con CH, ZI o ZC per chikungunya e zika',
      },
      /** Il nome nelle specifiche PREMAL, a volte diverso da quello del decreto. */
      premalDisease: { type: 'text', required: true },
      /** «Allerta sanitaria» nelle specifiche: la segnalazione entro 12 ore invece di 48. */
      alert: { type: 'boolean', required: true },
      /** Posizione della riga nella Gazzetta: l'ordine dell'elenco. */
      position: { type: 'number', required: true },
      pdfPage: { type: 'number' },
      /** La pagina delle specifiche PREMAL con la riga. */
      specsPage: { type: 'number' },
      /** Che cosa la trascrizione dice della riga (cella stampata in modo irregolare…). */
      transcriptionNote: { type: 'text' },
      /** Una nota del decreto per la riga, come quella del codice provvisorio 000.0. */
      decreeNote: { type: 'text' },
    },
  },
  /**
   * Documentazione da allegare al certificato medico introduttivo per le patologie del DM 10
   * aprile 2025, n. 94 (D427): diabete mellito di tipo 2, disturbo dello spettro autistico,
   * sclerosi multipla. Una riga per voce, nell'ordine della Gazzetta, con la categoria ICD-9-CM
   * che riconosce la diagnosi del certificato. Il programma la mostra come stampata: non decide.
   */
  documentazione_disabilita: {
    label: 'Documentazione del certificato introduttivo (DM 94/2025)',
    /** Campi che identificano una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['pathology', 'part', 'item'],
    fields: {
      /** Il titolo della parte dell'allegato. */
      pathology: { type: 'text', required: true },
      /** La categoria ICD-9-CM della patologia: non è del decreto, che chiede l'ICD vigente. */
      category: {
        type: 'text',
        required: true,
        pattern: /^\d{3}$/,
        patternLabel: 'tre cifre (per esempio 250)',
      },
      /** Le quinte cifre che escludono un codice dalla patologia, separate da spazi. */
      excludedFifthDigits: {
        type: 'text',
        pattern: /^\d(?: \d)*$/,
        patternLabel: 'cifre separate da spazi (per esempio 1 3)',
      },
      /** Il punto dell'allegato: 2.1 da allegare, 2.2 da allegare se disponibile. */
      part: {
        type: 'text',
        required: true,
        pattern: /^2\.[12]$/,
        patternLabel: '2.1 o 2.2',
      },
      /** 0 paragrafo, 1 voce, 2 voce sotto la precedente, 3 voce numerata sotto la precedente. */
      level: { type: 'number', required: true },
      item: { type: 'text', required: true },
      /** Posizione della riga nella Gazzetta: l'ordine delle voci. */
      position: { type: 'number', required: true },
      gazettePage: { type: 'number' },
      pdfPage: { type: 'number' },
      /** Che cosa la trascrizione dice della riga (corsivo, grassetto, refusi…). */
      transcriptionNote: { type: 'text' },
    },
  },
  /**
   * Elenchi degli allegati 4A, 9 e 10 del DPCM LEA (D350): i fattori di rischio per la
   * densitometria ossea, a cui rimanda la nota 29 del nomenclatore; le patologie con il codice
   * ICD-9-CM e le prestazioni dell'assistenza termale; le prestazioni per la tutela della maternità
   * e le condizioni della diagnosi prenatale invasiva. Una riga per voce, nell'ordine del PDF, con i
   * titoli che valgono per le voci che seguono. Il programma li mostra come stampati: non decide.
   */
  lea_elenchi: {
    label: 'Allegati 4A, 9 e 10 del DPCM LEA',
    /** Campi che identificano una voce negli atti che aggiungono e tolgono voci (D157). */
    changeKey: ['annex', 'entryType', 'code', 'description', 'condition'],
    fields: {
      annex: {
        type: 'text',
        required: true,
        pattern: /^(?:4A|9|10A|10B|10C)$/,
        patternLabel: '4A, 9, 10A, 10B o 10C',
      },
      section: { type: 'text', required: true },
      subsection: { type: 'text' },
      group: { type: 'text' },
      /**
       * «testo», «criterio», «diagnosi» (codice ICD-9-CM), «forma_clinica» (codice dell'allegato,
       * come 654.6A) o «prestazione» (codice del nomenclatore o dell'allegato).
       */
      entryType: {
        type: 'text',
        required: true,
        pattern: /^(?:testo|criterio|diagnosi|forma_clinica|prestazione)$/,
        patternLabel: '«testo», «criterio», «diagnosi», «forma_clinica» o «prestazione»',
      },
      marker: { type: 'text' },
      code: { type: 'text' },
      description: { type: 'text', required: true },
      condition: { type: 'text' },
      note: { type: 'text' },
      /** Posizione della voce nel PDF: l'ordine dell'elenco. */
      position: { type: 'number', required: true },
    },
  },
} as const satisfies Record<
  string,
  { label: string; changeKey?: readonly string[]; fields: Record<string, FieldSpec> }
>;

export type DatasetKind = keyof typeof KINDS;
export const DATASET_KINDS = Object.keys(KINDS) as DatasetKind[];

export type FieldValue = string | number | boolean | null;
export type DataRecord = Record<string, FieldValue>;

/** Converte una cella nel valore del campo; restituisce un problema se non va. */
export function convertCell(
  spec: FieldSpec,
  raw: string,
): { value: FieldValue } | { problem: string } {
  const text = raw.trim();
  if (text === '') {
    return spec.required ? { problem: 'valore mancante' } : { value: null };
  }
  switch (spec.type) {
    case 'text':
      if (spec.pattern && !spec.pattern.test(text)) {
        return { problem: `«${text}» non ha la forma attesa (${spec.patternLabel})` };
      }
      return { value: text };
    case 'number': {
      // Scrittura italiana: 1.234,56; oppure 1234.56. Il simbolo dell'euro in fondo (lista di
      // trasparenza AIFA, «5,63 €») non fa parte del numero.
      const amount = text.replace(/\s*€$/u, '');
      const normalized = amount.includes(',')
        ? amount.replace(/\./g, '').replace(',', '.')
        : amount;
      const n = Number(normalized);
      return Number.isFinite(n) && /^-?\d+(?:\.\d+)?$/.test(normalized)
        ? { value: n }
        : { problem: `«${text}» non è un numero` };
    }
    case 'boolean': {
      const t = text.toLowerCase();
      if (t === 'sì' || t === 'si') return { value: true };
      if (t === 'no') return { value: false };
      return { problem: `«${text}» non è «sì» o «no»` };
    }
    case 'date': {
      // GG/MM/AAAA (elenco dei farmaci carenti) o AAAA-MM-GG; sempre una data vera.
      const it = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
      const iso = it
        ? italianDate(it[1]!, it[2]!, it[3]!)
        : /^\d{4}-\d{2}-\d{2}$/.test(text) && realDay(text)
          ? text
          : null;
      return iso ? { value: iso } : { problem: `«${text}» non è una data (GG/MM/AAAA)` };
    }
    case 'period': {
      // «16/02/2026 - 31/12/2026», due date vere e la prima non dopo la seconda (D311).
      const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
      const from = m ? italianDate(m[1]!, m[2]!, m[3]!) : null;
      const to = m ? italianDate(m[4]!, m[5]!, m[6]!) : null;
      if (!from || !to) return { problem: `«${text}» non è un periodo (GG/MM/AAAA - GG/MM/AAAA)` };
      return from <= to
        ? { value: `${from}/${to}` }
        : { problem: `«${text}»: il periodo finisce prima di cominciare` };
    }
  }
}

/** Il giorno AAAA-MM-GG esiste davvero (niente 31/02). */
function realDay(iso: string): boolean {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/** Giorno, mese e anno scritti all'italiana → AAAA-MM-GG, o null se la data non esiste. */
function italianDate(day: string, month: string, year: string): string | null {
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return realDay(iso) ? iso : null;
}

/** Le due date di un periodo già convertito («AAAA-MM-GG/AAAA-MM-GG»). */
export function periodBounds(value: string): { from: string; to: string } {
  const [from, to] = value.split('/');
  if (!from || !to || !realDay(from) || !realDay(to))
    throw new Error(`periodo non valido: ${value}`);
  return { from, to };
}

/** Il campo del periodo di validità di un tipo, se le sue righe ne hanno uno (D311). */
export function periodField(kind: DatasetKind): string | null {
  const fields = KINDS[kind].fields as Record<string, FieldSpec>;
  return Object.entries(fields).find(([, spec]) => spec.type === 'period')?.[0] ?? null;
}
