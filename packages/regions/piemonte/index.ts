import type { RegionalPackage } from '../src/types';
import { AURA_REGISTRY } from './integrations/aura';
import { GESTIONE_INTEGRATA } from './integrations/gestione-integrata';
import { SimulatedRegionalFseAccess } from './integrations/fse-access';
import { simulatedFsePublication } from './integrations/fse-publication-simulator';
import { RUPAR_CREDENTIALS } from './integrations/rupar';
import { simulatedSarPrescription } from './integrations/sar-simulator';
import { PIEMONTE_DEMO } from './demo';
import { PIEMONTE_SUPPLY_RULES } from './supplies';

export * from './integrations/aura';
export * from './integrations/fse-access';
export * from './integrations/fse-publication';
export * from './integrations/fse-publication-simulator';
export * from './integrations/gestionale';
export * from './integrations/rupar';
export * from './integrations/sar';
export * from './integrations/sar-simulator';
export * from './integrations/sirped-access';
export * from './demo';
export * from './supplies';

/**
 * Il pacchetto della Regione Piemonte (D288, D292): il primo. Il manifesto dice che cosa dà la
 * Regione e dove sta nel programma; i dati sono in `data/` (D295). Le parti passano nelle cartelle
 * del pacchetto una alla volta (`packages/regions/piemonte/`, `apps/api/src/regions/piemonte/`,
 * `apps/web/src/regions/piemonte/`, `sync/regions/piemonte/`, `fixtures/banche-dati/regions/piemonte/`
 * e le loro prove), con le prove sempre verdi (D303).
 */
export const piemonte: RegionalPackage = {
  key: 'piemonte',
  // Codice della regione nell'elenco delle aziende sanitarie del Ministero (D267).
  regionCode: '010',
  name: 'Piemonte',
  // Il testo di ogni parte («what») è quello che lo studio legge nel riquadro «Pacchetto regionale»
  // dei dati dello studio: atti e servizi, senza codici delle decisioni né percorsi (D239, D323).
  // Le note per chi sviluppa stanno nei commenti.
  parts: [
    // SAR con lotti di NRE, ricetta rossa in DPCM e codice regionale nel promemoria (D300), codice
    // del gestionale, accesso con SPID o CIE e credenziali RUPAR (D301), tempo di attesa della V06
    // (D303), in `integrations/`; nel nucleo restano le regole di compilazione della ricetta rossa
    // in DPCM della V06 (D264–D270).
    {
      part: 'prescription',
      where: 'core',
      what: 'Ricetta dematerializzata con il SAR del CSI Piemonte (SIRPED): lotti di NRE, ricetta rossa in DPCM, codice regionale nel promemoria, codice del gestionale e tempo di attesa delle risposte; accesso con SPID o CIE e credenziali RUPAR. Le regole di compilazione della ricetta rossa in DPCM sono ancora fra le parti nazionali.',
    },
    // AURA (D197–D200), con il simulatore, in `integrations/aura.ts` (D302); il servizio che allinea
    // la cartella è nazionale.
    {
      part: 'registry',
      where: 'package',
      what: 'AURA, l’anagrafe regionale degli assistiti: esenzioni, scelte del medico, anagrafica, nuovi assistiti e cambi di medico. L’allineamento della cartella è nazionale.',
    },
    // Pubblicazione con i servizi della V09 e le politiche di invio (D280), accesso dalla cartella
    // con il modulo LCCE (D220, D265), in `integrations/` (D297); reti di patologia in `data/reti/`
    // (D309).
    {
      part: 'health_record',
      where: 'package',
      what: 'Fascicolo sanitario elettronico regionale: pubblicazione del Profilo Sanitario Sintetico con i servizi della Regione e le sue regole di invio, apertura del Fascicolo dalla cartella. Catalogo delle reti di patologia per il Profilo, da completare con i codici della Regione.',
    },
    // AIR35.4 (`docs/ppip.md`), con la corrispondenza per il SIAP (D291), in `data/`; la
    // trascrizione d'esempio in `fixtures/banche-dati/regions/piemonte/` (D303).
    {
      part: 'additional_services',
      where: 'package',
      what: 'Prestazioni aggiuntive dell’accordo integrativo regionale 2024 (art. 35, comma 4), con la corrispondenza per il SIAP.',
    },
    // Compensi dell'ADI e dell'ADP-PID (D353), in `data/domiciliari/`; le voci dell'accordo
    // nazionale (ADI e ADP) sono nel nucleo. Elenco dei vaccinati antinfluenzali (D354), in
    // `data/antinfluenzale/`; le categorie della circolare del Ministero sono nel nucleo.
    {
      part: 'reporting',
      where: 'package',
      what: 'Accordo integrativo regionale 2024: compensi dell’assistenza domiciliare integrata (art. 35: attivazione, dimissione e accessi) e della presa in carico domiciliare ADP-PID (norma finale 12), per le note del diario e il riepilogo del mese degli accessi a domicilio; elenco dei vaccinati contro l’influenza (art. 37, punto 7: categoria fino a 64 anni, entro il 31 gennaio), con le aggiunte della Regione per la stagione; indicatori del governo clinico (artt. 16, 17 e 37: obiettivi dell’AFT e screening da completare, categoria dei vaccinati, diabete e scompenso). Gli altri punti della rendicontazione sono da completare.',
    },
    // D159, D260, in `data/`, con la fonte di `sync/regions/piemonte/` e i dati d'esempio (D303).
    {
      part: 'catalog',
      where: 'package',
      what: 'Catalogo regionale delle prestazioni specialistiche (D.D. 590/2026 e 710/2026), aggiornato con le banche dati.',
    },
    // D285, in `data/rao`.
    {
      part: 'waiting_groups',
      where: 'package',
      what: 'Tabelle RAO della cardiologia e della gastroenterologia (D.D. 973/2019 e 259/2019).',
    },
    // Dalla fonte di `sync/regions/piemonte/`, con i dati d'esempio (D303).
    {
      part: 'distribution',
      where: 'package',
      what: 'Elenco regionale dei farmaci in distribuzione per conto (PHT e DPC), aggiornato con le banche dati.',
    },
    // D260, nelle aggiunte alle regole in `data/regole` (D296).
    {
      part: 'deadlines',
      where: 'package',
      what: 'Validità della ricetta specialistica: 60 giorni per il primo accesso, 180 per gli altri (D.D. 710/2026, punto 4).',
    },
    // D296, in `data/regole`.
    {
      part: 'rules',
      where: 'package',
      what: 'Aggiunte alle regole di prescrizione nazionali: i termini della ricetta specialistica in R1, le fonti della Regione per R5, R9 e R17, il servizio regionale della ricetta in R18.',
    },
    // Fonti delle categorie dei presidi e medicazioni avanzate (D2, D238), in `supplies.ts` (D303).
    {
      part: 'supplies',
      where: 'package',
      what: 'Vademecum per i malati cronici (2023), cap. 6: categorie dei presidi e delle medicazioni avanzate; la prima prescrizione è dello specialista, poi del medico di famiglia per al massimo 6 mesi.',
    },
    // D426: il destinatario che il programma propone, in `infectiousDiseaseRecipient`.
    {
      part: 'infectious_diseases',
      where: 'package',
      what: 'Le segnalazioni delle malattie infettive del medico vanno al Servizio di Igiene e Sanità Pubblica (SISP) dell’ASL competente per territorio, come indica il Servizio di riferimento regionale di epidemiologia (SeREMI).',
    },
  ],
  asl: [],
  supplies: PIEMONTE_SUPPLY_RULES,
  demo: PIEMONTE_DEMO,
  // Il servizio dell'ASL per le segnalazioni delle malattie infettive (D426), dalla pagina del
  // SeREMI sulla sorveglianza PREMAL.
  infectiousDiseaseRecipient: 'Servizio di Igiene e Sanità Pubblica (SISP)',
  integrations: {
    contextCalls: (options) => [new SimulatedRegionalFseAccess(options)],
    fsePublication: (options) => simulatedFsePublication(options),
    prescription: (options) => simulatedSarPrescription(options),
    credentials: RUPAR_CREDENTIALS,
    registry: AURA_REGISTRY,
    integratedCare: GESTIONE_INTEGRATA,
  },
  terms: [
    /piemont/i,
    // Il Servizio di riferimento regionale di epidemiologia per le malattie infettive (D426).
    /SeREMI/i,
    /\bCSI\b/,
    /SIRPED/i,
    // Il SAR e il suo nome nel codice: sarGateway, SimulatedSar, sar-simulator.ts, /sar.
    /\bSAR\b|\bsar(?=[-_A-Z]|\.ts\b|\/)|\bSar(?=[A-Z])|[a-z]Sar(?![a-z])|\/sar\b/,
    // AURA e il suo nome nel codice: aura_link, auraLink, AuraSection, createAuraService, /aura.
    /\bAURA\b|\baura(?=[-_A-Z]|\.ts\b|\/)|\bAura(?=[A-Z])|[a-z]Aura(?![a-z])|\/aura\b|\baura\b/,
    /RUPAR/i,
    /\bLCCE\b/,
    // Atti della Regione: determinazioni dirigenziali e delibere della Giunta.
    /\bD\.\s?D\.\s?n?\.?\s?\d+\/(?:19|20)\d\d\b|\bDGR\b/,
    // La voce dell'accordo integrativo regionale fra le prestazioni aggiuntive.
    /AIR35\.4/,
    // Il portale dei medici della Regione, e il nome che i medici gli danno per il progetto Diabete.
    /ECWMED/i,
    /Portale Medici e Pediatri/i,
  ],
};
