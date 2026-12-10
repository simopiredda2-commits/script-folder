/**
 * Tutto ciò che le regole guardano. Il servizio applicativo lo costruisce dal database; le prove
 * lo scrivono a mano. Le date sono AAAA-MM-GG.
 */

/** Fatti del farmaco dalla banca dati (tappa 5). Assenti = non noti: la regola lo dice. */
export interface DrugFacts {
  /** Il farmaco richiede un piano terapeutico (R5). */
  requiresPlan?: boolean;
  /** Nota AIFA collegata al farmaco (R7). */
  aifaNote?: string | null;
  /** A carico del SSN (classe A o H dispensabile) (R8). */
  reimbursableSsn?: boolean;
  /** Prescrivibile dal medico di medicina generale (R8). */
  mmgPrescribable?: boolean;
  /**
   * La classe negli elenchi AIFA di classe A e H in vigore (R8, D261): `null` se gli elenchi in
   * vigore non hanno la confezione; assente se nessun elenco è in vigore. `null` non vuol dire «non
   * a carico del SSN» (D59): la R8 informa, non blocca.
   */
  listedClass?: string | null;
  /** Codice ATC dell'anagrafica AIFA delle confezioni (R3, D401). */
  atc?: string;
  /** Forma farmaceutica come la scrive l'anagrafica AIFA, per esempio «Soluzione per infusione» (R3, R23; D401). */
  form?: string;
  /**
   * Flaconcini, flaconi, fiale, siringhe, sacche, cartucce o penne della confezione, dalla
   * descrizione dell'anagrafica AIFA (R3, D401): 1 è la confezione monodose. Assente se non si legge.
   */
  containersPerPack?: number;
  /** Regime di fornitura come lo scrive l'anagrafica AIFA (R8, D401). */
  supplyRegime?: string;
  /** Unità posologiche per confezione (R4, R11). */
  unitsPerPack?: number;
  /**
   * L'unità di `unitsPerPack` quando viene dalla descrizione AIFA della confezione (D252), per
   * esempio «compressa»: conta solo con una posologia nella stessa unità.
   */
  packUnit?: string;
  /** Carenza secondo l'elenco AIFA dei farmaci carenti in vigore (R21); assente se non c'è. */
  shortage?: ShortageFacts;
  /**
   * Confezione «Sospesa» secondo l'anagrafica AIFA delle confezioni in vigore (R22, D210). Assente
   * se l'anagrafica non lo dice: la confezione «Autorizzata» o non trovata non è «sospesa».
   */
  suspended?: boolean;
  /**
   * Regime di fornitura AIFA «prescrizione medica speciale con Ricetta Ministeriale a Ricalco»:
   * stupefacente della sezione A della tabella dei medicinali (R23, D272). Assente se l'anagrafica
   * non lo dice.
   */
  ministerialPad?: boolean;
}

/** Una carenza come la dice l'elenco AIFA dei farmaci carenti (D202). */
export interface ShortageFacts {
  /** Data di inizio della carenza; può essere dopo la data della ricetta (carenza prevista). */
  since: string | null;
  /** «Fine presunta» dell'elenco. */
  expectedEnd: string | null;
  /** Colonna «Equivalente» dell'elenco: sì, no, o non detto. */
  equivalentAvailable: boolean | null;
  /** «Motivazioni» dell'elenco. */
  reason: string | null;
}

export interface TherapyContext {
  id: string;
  kind: 'chronic' | 'as_needed' | 'cycle';
  startOn: string;
  /** Unità al giorno della posologia, se scritte come numero. */
  unitsPerDay: number | null;
  /** Opzione «Multiprescrizione» della scheda della terapia. */
  multiPrescription: boolean;
  therapeuticPlanId: string | null;
}

export interface LineContext {
  id: string;
  drugAic: string | null;
  drugName: string | null;
  activeIngredient: string | null;
  /** Codice del catalogo regionale (codCatalogoPrescr). */
  serviceCode: string | null;
  /** Codice del nomenclatore («codice DM», codProdPrest), se scritto sulla riga. */
  serviceNationalCode?: string | null;
  /** Numero della nota del nomenclatore scritto sulla riga (numeroNota; R24, D276). */
  serviceNote?: string | null;
  /** Lettera della condizione o dell'indicazione della nota, se scelta (D276). */
  serviceNoteLetter?: string | null;
  /** Sedute del ciclo (numsedute; R10, D276). */
  sessions?: number | null;
  quantity: number;
  aifaNote: string | null;
  notSubstitutable: boolean;
  notSubstitutableReason: string | null;
  /**
   * Codice della motivazione di non sostituibilità (codMotivazione, e Prescrizione1 nella ricetta
   * rossa): uno di quelli delle linee guida del Sistema TS, nei dati di R13 (D273).
   */
  notSubstitutableCode?: string | null;
  /** «Per principio attivo»: in ricetta va il gruppo di equivalenza, non l'AIC (caso A1). */
  byActiveIngredient?: boolean;
  /** Posologia scritta nella riga: per gli stupefacenti va nella ricetta (R23, nota STUP). */
  posologyText?: string | null;
  /** Ricetta bianca: quante volte si ripete la vendita, se il medico lo scrive (numRipetibilita; R33). */
  repeatCount?: number | null;
  /** Ricetta bianca: i mesi di validità, se il medico li scrive (validitaFarm; R33). */
  validityMonths?: number | null;
  therapy: TherapyContext | null;
}

export interface PlanContext {
  id: string;
  drugAic: string | null;
  activeIngredient: string | null;
  grantedOn: string;
  expiresOn: string;
  packsAuthorized: number | null;
}

/**
 * Una voce delle prestazioni di un'esenzione (R17, D338): una prestazione con il codice del
 * nomenclatore, la visita di controllo che l'allegato 8 del DPCM LEA scrive senza codice, o un testo
 * senza codice («LE PRESTAZIONI SANITARIE APPROPRIATE…»), con la condizione se l'allegato la scrive.
 */
export interface ExemptionServiceEntry {
  kind: 'prestazione' | 'visita_controllo' | 'testo';
  /** Il codice del nomenclatore della prestazione; null per le voci senza codice. */
  serviceCode: string | null;
  description: string | null;
  /** La condizione della colonna di sinistra dell'allegato («In trattamento con…»), se c'è. */
  condition: string | null;
}

/**
 * Una voce dell'allegato 10 del DPCM LEA (tutela della maternità, R32, D425), come trascritta: 10A
 * in funzione preconcezionale, 10B per periodo della gravidanza, 10C la diagnosi prenatale.
 */
export interface MaternityServiceEntry {
  annex: string;
  section: string;
  subsection: string | null;
  /** Nel 10B il periodo («da 14 settimane + 0gg. a 18 settimane + 6gg.»); nel 10A per chi è. */
  group: string | null;
  /** «prestazione», «testo» o «criterio». */
  entryType: string;
  code: string | null;
  description: string;
  condition: string | null;
  note: string | null;
}

/** Una voce del catalogo regionale delle prestazioni in uso (R10, R18, R25; D154, D276). */
export interface ServiceCatalogEntry {
  nationalCode: string | null;
  /** La descrizione del catalogo: per le tabelle RAO, dove un codice vale per più discipline (D285). */
  description?: string;
  /** Le branche del codice nel catalogo: una voce può stare in più branche (R25). */
  branches?: readonly string[];
  /** Prestazione a ciclo di sedute (R10). */
  cycle?: boolean;
  /** Le sedute al più del ciclo (R10). */
  sessions?: number | null;
}

/** La nota del nomenclatore di un codice (DPCM LEA, allegati 4 e 4D; R24, D276). */
export interface ServiceNoteFacts {
  note: string;
  kind: 'condizione' | 'appropriatezza';
  text: string;
}

/** Riga di una ricetta già inviata, per il contatore (R11) e i piani (R6). */
export interface SentLineContext {
  therapyId: string | null;
  drugAic: string | null;
  activeIngredient: string | null;
  /** Confezioni. Null solo per una ricetta fatta con un altro programma che non le dice. */
  quantity: number | null;
  sentOn: string;
  /**
   * Ricetta fatta con un altro programma e importata (D176): non è collegata a una terapia.
   * R6 e R11 la contano dalle versioni delle regole che lo dicono (D181).
   */
  otherProgram?: { name: string | null };
}

export interface RuleContext {
  /** Data di compilazione della ricetta. */
  date: string;
  /**
   * La regione dello studio, con la chiave del suo pacchetto regionale (D288): le regole in vigore
   * portano le aggiunte della regione (D296). Assente o null: solo le regole nazionali.
   */
  region?: string | null;
  prescription: {
    id: string;
    kind: 'pharma_ssn' | 'specialist_ssn' | 'white' | 'devices';
    exemptionCode: string | null;
    priority: string | null;
    accessType: 'first' | 'subsequent' | null;
    diagnosticQuestion: string | null;
    reminderChannel: string | null;
    reminderContact: string | null;
    lines: LineContext[];
  };
  patient: {
    fiscalCode: string;
    email: string | null;
    phone: string | null;
    reminderChannel: string | null;
    reminderContact: string | null;
    reminderChannelChosenOn: string | null;
    /** Stato nella cartella (R19, R20; D199). Assente nelle prove che non lo guardano. */
    status?: 'active' | 'revoked' | 'deceased' | 'temporary';
    /** Data del decesso, se il paziente risulta deceduto. */
    deceasedOn?: string | null;
  };
  /**
   * Scelte del medico del paziente, non annullate, a mano o dall'anagrafe regionale (R20; D199):
   * conta se ce n'è una in corso alla data della ricetta.
   */
  choices?: { chosenOn: string; expiresOn: string | null; endedOn: string | null }[];
  exemptions: { code: string; validFrom: string; validTo: string | null }[];
  delegations: {
    email: string | null;
    phone: string | null;
    validFrom: string;
    validTo: string | null;
    revokedOn: string | null;
  }[];
  plans: PlanContext[];
  sentLines: SentLineContext[];
  /** Banca dati farmaci; restituisce undefined se il farmaco non è noto. */
  drugFacts: (aic: string | null) => DrugFacts | undefined;
  /** Catalogo delle esenzioni (tappa 5); undefined se il catalogo non c'è. */
  exemptionExists?: (code: string) => boolean | undefined;
  /** Le voci delle prestazioni di un'esenzione (R17, D338); undefined se l'elenco non è noto. */
  exemptionServices?: (code: string) => readonly ExemptionServiceEntry[] | undefined;
  /** Le voci dell'allegato 10 del DPCM LEA in uso alla data (R32, D425); assente se non è in uso. */
  maternityServices?: readonly MaternityServiceEntry[];
  /**
   * Catalogo regionale delle prestazioni in uso alla data (R10, R18): la voce del codice, o null se
   * il codice non c'è. Assente se nessun catalogo è importato.
   */
  serviceCatalog?: (code: string) => ServiceCatalogEntry | null;
  /**
   * Note del nomenclatore in vigore alla data (R24): la nota del codice del nomenclatore, o null se
   * non ne ha. Assente se l'elenco delle note non è in uso.
   */
  serviceNotes?: (nationalCode: string) => ServiceNoteFacts | null;
  /** Righe per cui il medico conferma che il paziente rientra nella nota AIFA (R7). */
  confirmedAifaNotes: ReadonlySet<string>;
  /** Motivi dati dal medico per procedere nonostante un avviso, per regola. */
  reasons: Readonly<Record<string, string>>;
  /**
   * Telefono del medico per le note della ricetta degli stupefacenti (R23, nota STUP): quello del
   * medico o, se manca, dello studio. Assente se non si sa: la R23 non lo chiede.
   */
  doctorPhone?: string | null;
  /**
   * Ricetta bianca (R33, D447): che cosa manca dei dati che il Sistema TS vuole dal medico, con le
   * parole per lui, e se c'è la sua specializzazione clinica (per i farmaci a prescrizione
   * limitativa nella versione 2026-12-10.1; dalla 2026-12-10.2 sono bloccati comunque, D448).
   * Assente se non si sa (per esempio controlla la segreteria): la R33 non ne parla.
   */
  whiteDoctor?: { missing: readonly string[]; clinicalSpecialization: boolean };
}
