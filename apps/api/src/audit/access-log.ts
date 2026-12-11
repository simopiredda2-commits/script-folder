import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { accessLog } from '../db/schema';
import type { Tx } from '../db/tx';
import type { HttpError } from '../http/errors';

/** Azioni registrate. Le parole sono in italiano: il registro lo legge il medico. */
export type AccessAction =
  | 'accesso'
  | 'accesso_fallito'
  | 'secondo_fattore_fallito'
  | 'secondo_fattore_attivato'
  | 'uscita'
  | 'sessione_bloccata'
  | 'sessione_sbloccata'
  | 'apertura_cartella'
  | 'lettura_diario'
  | 'lettura_terapie'
  | 'modifica_anagrafica'
  | 'esportazione'
  | 'impostazioni_archivio'
  | 'ricetta_bozza'
  | 'ricetta_ripetizione'
  | 'ricetta_rinnovo_prestazioni'
  | 'ricetta_da_firmare'
  | 'ricetta_modifica'
  | 'ricetta_firma_invio'
  /** Esito di un invio rimasto senza risposta, segnato a mano (D233). */
  | 'ricetta_esito_invio'
  | 'ricetta_annullamento'
  | 'ricetta_cartacea'
  /** PDF della ricetta rossa sul modulo del Poligrafico (D270). */
  | 'stampa_ricetta_rossa'
  | 'lettura_ricette'
  | 'ricetta_controllo'
  | 'lettura_registro'
  | 'lettura_storico_prescrizioni'
  | 'lettura_farmaci_prescritti'
  /** Farmaci prescritti in un giorno, nella pagina «Ricette» (D356). */
  | 'lettura_ricette_del_giorno'
  | 'lettura_prestazioni_prescritte'
  | 'lettura_cronologia'
  | 'lettura_esami'
  | 'ricetta_stato'
  | 'nuova_terapia'
  | 'modifica_terapia'
  | 'sospensione_terapia'
  | 'stampa_promemoria'
  | 'consegna_promemoria_carta'
  /** Registro degli accessi alle cartelle di un archivio (D259). */
  | 'lettura_registro_archivio'
  /** Anteprima del promemoria prima della firma (D253). */
  | 'anteprima_promemoria'
  | 'invio_promemoria'
  | 'lettura_consegne_promemoria'
  | 'lettura_recapiti_promemoria'
  | 'lettura_certificati'
  | 'certificato_bozza'
  | 'certificato_modifica'
  | 'certificato_controllo'
  | 'certificato_invio'
  /** Esito di un invio all'INPS rimasto senza risposta, segnato a mano (D233). */
  | 'certificato_esito_invio'
  | 'certificato_rettifica'
  | 'certificato_annullamento'
  /** Rilascio su carta e rettifica su carta del certificato di malattia (D325). */
  | 'certificato_cartaceo'
  | 'certificato_rettifica_cartacea'
  | 'stampa_certificato'
  | 'consegna_certificato'
  | 'lettura_consegne_certificato'
  | 'lettura_voci'
  | 'nuova_voce'
  | 'modifica_voce'
  | 'annullamento_voce'
  /** La nota del paziente (D315). */
  | 'lettura_nota'
  | 'modifica_nota'
  | 'nuovi_parametri'
  | 'lettura_parametri'
  | 'lettura_privacy'
  | 'nuovo_consenso'
  | 'revoca_consenso'
  | 'nuova_delega'
  | 'revoca_delega'
  /** Genitori, tutori e familiari di riferimento (D316). */
  | 'nuovo_familiare'
  | 'modifica_familiare'
  | 'rimozione_familiare'
  // Informative per i pazienti e modulo del consenso (D317).
  | 'stampa_informativa'
  | 'stampa_modulo_consenso'
  // Il diario della terapia anticoagulante e la scheda per il paziente (D422).
  | 'lettura_tao'
  | 'stampa_scheda_tao'
  // Il file del glucometro del paziente, letto per le glicemie (D424).
  | 'lettura_file_glicemie'
  | 'lettura_piani'
  | 'nuovo_piano'
  | 'modifica_piano'
  | 'annullamento_piano'
  | 'lettura_seguito'
  | 'nuova_esecuzione'
  | 'annullamento_esecuzione'
  | 'lettura_allegato'
  // Allegati sulla singola voce (D376, D389).
  | 'lettura_allegati_voce'
  | 'nuovo_allegato'
  | 'nome_allegato'
  | 'allegato_tolto'
  // I documenti delle DAT e dei consensi (D421).
  | 'documento_voce'
  | 'documento_tolto'
  | 'promemoria_terapia'
  /** L'elenco di tutti i promemoria del medico, anche futuri (D391): una riga per paziente. */
  | 'elenco_promemoria'
  /** Appuntamento prenotato, cambiato o con lo stato cambiato nell'agenda (D440). */
  | 'agenda_prenotazione'
  | 'agenda_modifica'
  | 'agenda_stato'
  /** Richieste dei pazienti (D440): l'elenco, una riga per paziente; registrazione e stato. */
  | 'elenco_richieste'
  | 'richiesta_registrazione'
  | 'richiesta_stato'
  /** La ricerca dei pazienti con i criteri del medico (D392): una riga per paziente trovato. */
  | 'ricerca_pazienti'
  /** La stampa dell'elenco dei trovati (D394, punto 13): una riga per paziente trovato. */
  | 'stampa_ricerca_pazienti'
  /** «Sposta in un'altra cartella» (D397): una riga per cartella, con l'allegato e la traccia. */
  | 'allegato_spostato'
  /**
   * Scansione dal telefono (D418): il codice del QR per una voce, la lettura del documento
   * arrivato prima della conferma, la conferma che lo fa allegato e lo scarto.
   */
  | 'scansione_telefono'
  | 'lettura_scansione_telefono'
  | 'scansione_confermata'
  | 'scansione_scartata'
  /**
   * Scansione con lo scanner di un PC dello studio (D433): la richiesta per una voce e la lettura
   * del documento arrivato; la conferma e lo scarto sono quelli del telefono.
   */
  | 'scansione_scanner'
  | 'lettura_scansione_scanner'
  /** La segreteria segnala che un allegato è di un altro paziente (D397). */
  | 'allegato_segnalato'
  /** Il medico chiude la segnalazione: l'allegato è di questo paziente (D397). */
  | 'segnalazione_allegato_chiusa'
  /**
   * La scelta sul documento (D472), della segreteria o del medico: da analizzare dal medico, o
   * chiuso con i dati in cartella; per un allegato di una voce o di una richiesta dall'app.
   */
  | 'documento_da_analizzare'
  | 'documento_chiuso_in_cartella'
  /** Il medico toglie il segno «da analizzare»: dati in cartella, oppure analizzato (D472). */
  | 'documento_analizzato'
  /** Il CSV dell'elenco dei trovati (D394, punto 13): una riga per paziente trovato. */
  | 'esportazione_ricerca_pazienti'
  /**
   * L'app dello studio (Ready!, D449, D451): il file degli assistiti in carico (una riga, con
   * l'archivio e quante righe) e i soli codici fiscali dei trovati (una riga per paziente).
   */
  | 'esportazione_elenco_app'
  | 'esportazione_codici_fiscali_app'
  | 'messaggio_gruppo_app'
  /**
   * L'elenco mandato all'app dello studio (scambio 5): perché, quanti archivi e righe, quante
   * l'app ne ha ricevute; e il titolare che accende o spegne l'invio del suo archivio.
   */
  | 'invio_elenco_app'
  | 'elenco_app_automatico'
  /**
   * Le richieste lette dall'app (scambio 3): quante, nuove, cambiate e non abbinate; la risposta
   * al paziente (l'esito, senza il testo); un allegato aperto o tenuto in cartella dal medico.
   */
  | 'lettura_richieste_app'
  /** Il calendario dell'app riletto (scambio 4): i giorni e quanti appuntamenti. */
  | 'lettura_calendario_app'
  | 'risposta_app'
  | 'lettura_allegato_app'
  | 'allegato_app_in_cartella'
  | 'lettura_presidi'
  | 'nuovo_presidio'
  | 'rinnovo_presidio'
  | 'annullamento_presidio'
  | 'lettura_ppip'
  | 'nuova_ppip'
  | 'annullamento_ppip'
  | 'distinta_ppip'
  | 'esportazione_distinta_ppip'
  | 'moduli_ppip_autorizzate'
  | 'invio_distinta_ppip'
  | 'consegna_distinta_ppip'
  | 'esito_distinta_ppip'
  | 'riepilogo_accessi_domiciliari'
  | 'esportazione_accessi_domiciliari'
  | 'elenco_vaccinazioni_antinfluenzali'
  | 'esportazione_vaccinazioni_antinfluenzali'
  | 'governo_clinico'
  | 'esportazione_governo_clinico'
  | 'scheda_gestione_integrata'
  | 'dato_scheda_gestione_integrata'
  | 'esportazione_scheda_gestione_integrata'
  | 'invio_scheda_gestione_integrata'
  | 'lettura_profilo_sanitario'
  | 'bozza_profilo_sanitario'
  | 'validazione_profilo_sanitario'
  | 'pubblicazione_profilo_sanitario'
  | 'stato_profilo_sanitario'
  | 'lettura_certificati_modelli'
  | 'anteprima_certificato_modello'
  | 'rilascio_certificato_modello'
  | 'stampa_certificato_modello'
  | 'annullamento_certificato_modello'
  | 'scarto_profilo_sanitario'
  | 'pdf_profilo_sanitario'
  /** Fascicolo regionale (D280): oscuramento e cancellazione del Profilo pubblicato. */
  | 'oscuramento_profilo_sanitario'
  | 'cancellazione_profilo_sanitario'
  /** Apertura del Fascicolo regionale del paziente dalla cartella (D220). */
  | 'apertura_fascicolo_regionale'
  | 'impostazioni_aft'
  | 'consultazione_aft'
  | 'attivita_aft'
  /**
   * D408: i dati di uno studio cancellati alla fine del contratto, dal server; la riga dichiara
   * quante righe del registro sono rimaste senza i dati e la loro impronta.
   */
  | 'cancellazione_studio'
  /** Tappa 14: azioni di amministrazione (dati in `details.area` e `details.azione`, mai segreti). */
  | 'amministrazione'
  | 'cambio_password'
  | 'autorizzazione_archivio'
  | 'revoca_autorizzazione'
  | 'lettura_registro_amministrazione'
  | 'lettura_avvisi_accessi'
  /** Tappa 15: pannello amministrativo del paziente, ricette passate, importazione. */
  | 'nuovo_paziente'
  | 'modifica_dati_amministrativi'
  | 'correzione_identita'
  | 'lettura_dati_amministrativi'
  | 'nuova_esenzione'
  | 'modifica_esenzione'
  | 'nuova_scelta'
  | 'modifica_scelta'
  | 'nuova_ricetta_passata'
  | 'annullamento_ricetta_passata'
  | 'prova_importazione'
  | 'importazione'
  | 'lettura_importazioni'
  /** Tappa 16: blocco del conto dopo i tentativi sbagliati e lettura dei suoi avvisi (D188). */
  | 'conto_bloccato'
  | 'lettura_blocchi'
  /** Tappa 16: ripristino delle credenziali con SPID o CIE (D189). */
  | 'ripristino_avviato'
  | 'ripristino_rifiutato'
  | 'ripristino_riconosciuto'
  | 'ripristino_credenziali'
  /**
   * Esenzioni e scelte lette dall'anagrafe regionale, e lettura delle variazioni (D197). Dal D302
   * i nomi sono nazionali; le righe scritte prima tengono quelli di allora (il registro non si
   * modifica).
   */
  | 'aggiornamento_anagrafe_regionale'
  | 'lettura_variazioni_anagrafe_regionale'
  | 'lettura_nuovi_assistiti_anagrafe_regionale'
  | 'nuovo_assistito_non_registrato'
  | 'lettura_cambi_medico'
  | 'spostamento_archivio'
  | 'cambio_medico_non_spostato'
  | 'lettura_riepiloghi'
  | 'esportazione_riepiloghi'
  /** Contatti del SIAP del medico (D291): lettura del periodo, conferma, modifica, scarto. */
  | 'lettura_contatti_siap'
  | 'conferma_contatto_siap'
  | 'modifica_contatto_siap'
  | 'scarto_contatto_siap'
  /**
   * Certificato di infortunio all'INAIL (D318): lettura, bozza, modifica, controllo, file per
   * l'invio dal sito dell'INAIL (preparato e scaricato), protocollo, riapertura e scarto.
   */
  | 'lettura_certificati_infortunio'
  | 'bozza_certificato_infortunio'
  | 'modifica_certificato_infortunio'
  | 'controllo_certificato_infortunio'
  | 'file_certificati_infortunio'
  | 'scaricamento_file_infortunio'
  | 'protocollo_certificato_infortunio'
  | 'riapertura_certificato_infortunio'
  | 'scarto_certificato_infortunio'
  /** Copia per il lavoratore e foglio per il datore di lavoro, senza la diagnosi (D318). */
  | 'stampa_certificato_infortunio'
  | 'stampa_dati_infortunio_datore'
  /**
   * Invio dal programma con il servizio dei gestionali dell'INAIL (D319): sessione del medico
   * (codice chiesto, aperta, chiusa), invio di un certificato, esito segnato dopo un invio rimasto
   * senza risposta.
   */
  | 'sessione_inail'
  | 'invio_certificato_infortunio'
  | 'esito_invio_infortunio'
  /**
   * Certificato di malattia professionale all'INAIL (D320): lettura, bozza, modifica, controllo,
   * scheda per il servizio online dell'INAIL, numero dell'INAIL, scarto, denuncia dell'art. 139.
   */
  | 'lettura_certificati_malattia_professionale'
  | 'bozza_certificato_malattia_professionale'
  | 'modifica_certificato_malattia_professionale'
  | 'controllo_certificato_malattia_professionale'
  | 'scheda_certificato_malattia_professionale'
  | 'protocollo_certificato_malattia_professionale'
  | 'scarto_certificato_malattia_professionale'
  | 'denuncia_art139_malattia_professionale'
  | 'lettura_segnalazioni_malattia_infettiva'
  | 'bozza_segnalazione_malattia_infettiva'
  | 'modifica_segnalazione_malattia_infettiva'
  | 'controllo_segnalazione_malattia_infettiva'
  | 'scheda_segnalazione_malattia_infettiva'
  | 'informativa_segnalazione_malattia_infettiva'
  | 'invio_segnalazione_malattia_infettiva'
  | 'scarto_segnalazione_malattia_infettiva'
  /**
   * Certificato medico introduttivo per l'INPS (D427): lettura, bozza, modifica, controllo, scheda
   * per il servizio dell'INPS, numero dell'INPS, scarto.
   */
  | 'lettura_certificati_introduttivi'
  | 'bozza_certificato_introduttivo'
  | 'modifica_certificato_introduttivo'
  | 'controllo_certificato_introduttivo'
  | 'scheda_certificato_introduttivo'
  | 'invio_certificato_introduttivo'
  | 'scarto_certificato_introduttivo'
  | 'integrativo_certificato_introduttivo'
  | 'documento_certificato_introduttivo'
  | 'lettura_documento_certificato_introduttivo'
  | 'togli_documento_certificato_introduttivo'
  | 'pdf_da_immagine_certificato_introduttivo'
  /**
   * Certificato medico mod. SS3 per l'INPS (D428): lettura, bozza, modifica, controllo, scheda
   * per il servizio dell'INPS, numero dell'INPS, scarto.
   */
  | 'lettura_certificati_ss3'
  | 'bozza_certificato_ss3'
  | 'modifica_certificato_ss3'
  | 'controllo_certificato_ss3'
  | 'scheda_certificato_ss3'
  | 'invio_certificato_ss3'
  | 'scarto_certificato_ss3'
  /**
   * Scheda di morte dell'ISTAT (D430): lettura, bozza, modifica, controllo, stampa dei dati della
   * parte A, consegna, comunicazione all'ASL dopo la consegna, scarto.
   */
  | 'lettura_schede_morte'
  | 'bozza_scheda_morte'
  | 'modifica_scheda_morte'
  | 'controllo_scheda_morte'
  | 'stampa_scheda_morte'
  | 'consegna_scheda_morte'
  | 'comunicazione_asl_scheda_morte'
  | 'scarto_scheda_morte'
  | 'lettura_referto_preparata'
  | 'lettura_letture_referti'
  | 'lettura_referto_confermata'
  | 'lettura_referto_scartata'
  /** Il limite di una scheda delle linee guida scelto o tolto dal medico (D445). */
  | 'limite_esame_scelto'
  | 'limite_esame_tolto'
  /** I codici ICD-9-CM proposti dalle parole del medico (D446): con il catalogo e la versione. */
  | 'codici_proposti'
  /** «Cerca nelle fonti» (D460): senza paziente e senza la domanda, con le fonti e le versioni. */
  | 'ricerca_fonti'
  /** Il pulsante dell'IA su una richiesta (D462): la proposta e le ricette preparate. */
  | 'richiesta_ia'
  /** Un paziente collegato a un messaggio della chat interna (D479): l'ambito e la conversazione. */
  | 'chat_collegamento';

export interface AccessEntry {
  studioId?: string | null;
  userId?: string | null;
  patientId?: string | null;
  action: AccessAction;
  outcome: 'consentito' | 'negato' | 'riuscito' | 'fallito';
  workstation?: string | null;
  details?: Record<string, unknown>;
}

/** Scrive una riga del registro. Numero e impronte li assegna il database. */
export async function logAccess(db: Database | Tx, entry: AccessEntry): Promise<void> {
  await db.insert(accessLog).values({
    studioId: entry.studioId ?? null,
    userId: entry.userId ?? null,
    patientId: entry.patientId ?? null,
    action: entry.action,
    outcome: entry.outcome,
    workstation: entry.workstation ?? null,
    details: entry.details ?? {},
  });
}

/**
 * Un rifiuto con la sua riga del registro (D226). Dentro una transazione la riga non si scrive:
 * tornerebbe indietro con la transazione, e su un'altra connessione aspetterebbe la fine della
 * transazione, se questa ha già scritto nel registro (la catena delle righe si blocca fino alla fine,
 * migrazione 0002). Chi ha aperto la transazione, dopo il ritorno indietro, la scrive con
 * `settleRefusal` e risponde con l'errore.
 */
export class Refusal extends Error {
  constructor(
    readonly error: HttpError,
    readonly entry: AccessEntry,
  ) {
    super(error.message);
  }
}

/** Fuori da ogni transazione: la riga del rifiuto nel registro, poi il suo errore. Gli altri errori come sono. */
export async function settleRefusal(db: Database, err: unknown): Promise<unknown> {
  if (!(err instanceof Refusal)) return err;
  await logAccess(db, err.entry);
  return err.error;
}

/**
 * La stessa riga per molti pazienti, in un solo comando (importazione). La catena del registro
 * (migrazione 0002) mette in fila tutte le righe di tutto il servizio fino al commit: con una
 * richiesta al database per paziente restava presa per secondi, e intanto ogni accesso aspettava
 * (terza revisione dei poteri dell'amministratore). Il trigger della catena è VOLATILE: ogni riga
 * vede le precedenti dello stesso comando, e la catena resta senza buchi.
 */
export async function logAccessForPatients(
  db: Database | Tx,
  patientIds: readonly string[],
  entry: Omit<AccessEntry, 'patientId'>,
): Promise<void> {
  if (patientIds.length === 0) return;
  // Un solo parametro per tutti gli identificativi (uuid letti dal database): nessun limite sul
  // numero dei parametri di un comando.
  const ids = `{${patientIds.join(',')}}`;
  await db.execute(sql`
    insert into access_log (studio_id, user_id, patient_id, action, outcome, workstation, details)
    select ${entry.studioId ?? null}::uuid, ${entry.userId ?? null}::uuid, x.p, ${entry.action},
      ${entry.outcome}, ${entry.workstation ?? null}, ${JSON.stringify(entry.details ?? {})}::jsonb
    from unnest(${ids}::uuid[]) with ordinality as x(p, n)
    order by x.n`);
}

/** Verifica la catena del registro: null se integra, altrimenti il primo numero rotto. */
export async function verifyAccessLog(db: Database): Promise<number | null> {
  const res = await db.execute<{ broken: string | null }>(
    sql`select mmg_access_log_verify()::text as broken`,
  );
  const broken = res.rows[0]?.broken;
  return broken == null ? null : Number(broken);
}
