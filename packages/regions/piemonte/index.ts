import type { RegionalPackage } from '../src/types';
import { AURA_REGISTRY } from './integrations/aura';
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
  parts: [
    {
      part: 'prescription',
      where: 'core',
      what: 'SAR del CSI Piemonte (SIRPED): ricetta dematerializzata, lotti di NRE, ricetta rossa in DPCM e codice regionale nel promemoria (D300), codice del gestionale, accesso con SPID o CIE e credenziali RUPAR (D301), tempo di attesa della V06 (D303), in `integrations/`; nel nucleo restano le regole di compilazione della ricetta rossa in DPCM della V06 (D264–D270)',
    },
    {
      part: 'registry',
      where: 'package',
      what: 'AURA, anagrafe regionale degli assistiti: esenzioni, scelte, anagrafica, nuovi assistiti e cambi di medico (D197–D200), con il simulatore, in `integrations/aura.ts` (D302); il servizio che allinea la cartella è nazionale',
    },
    {
      part: 'health_record',
      where: 'package',
      what: 'Fascicolo regionale: pubblicazione del Profilo con i servizi della V09 e le politiche di invio (D280) e accesso dalla cartella con il modulo LCCE (D220, D265), in `integrations/` (D297); catalogo delle reti di patologia per il Profilo, da completare con i codici della Regione, in `data/reti/` (D309)',
    },
    {
      part: 'additional_services',
      where: 'package',
      what: "Accordo integrativo regionale 2024, art. 35, comma 4 (AIR35.4, `docs/ppip.md`), con la corrispondenza per il SIAP (D291), in `data/`; la trascrizione d'esempio in `fixtures/banche-dati/regions/piemonte/` (D303)",
    },
    {
      part: 'catalog',
      where: 'package',
      what: "Catalogo regionale delle prestazioni (D.D. 590/2026 e 710/2026, D159, D260), in `data/`, con la fonte di `sync/regions/piemonte/` e i dati d'esempio (D303)",
    },
    {
      part: 'waiting_groups',
      where: 'package',
      what: 'Tabelle RAO della cardiologia e della gastroenterologia (D.D. 973/2019 e 259/2019, D285), in `data/rao`',
    },
    {
      part: 'distribution',
      where: 'package',
      what: "Elenco dei farmaci in distribuzione per conto (PHT e DPC) della Regione, dalla fonte di `sync/regions/piemonte/`, con i dati d'esempio (D303)",
    },
    {
      part: 'deadlines',
      where: 'package',
      what: 'Validità della ricetta specialistica: 60 giorni per il primo accesso, 180 per gli altri (D.D. 710/2026, punto 4; D260), nelle aggiunte alle regole in `data/regole` (D296)',
    },
    {
      part: 'rules',
      where: 'package',
      what: 'Aggiunte alle regole di prescrizione nazionali (D296), in `data/regole`: i termini della specialistica in R1, le fonti della Regione per R5, R9 e R17, il SAR in R18',
    },
    {
      part: 'supplies',
      where: 'package',
      what: 'Vademecum per i malati cronici (2023), cap. 6: fonti delle categorie dei presidi e medicazioni avanzate, la prima volta dallo specialista e poi dal medico di famiglia per al massimo 6 mesi (D2, D238), in `supplies.ts` (D303)',
    },
  ],
  asl: [],
  supplies: PIEMONTE_SUPPLY_RULES,
  demo: PIEMONTE_DEMO,
  integrations: {
    contextCalls: (options) => [new SimulatedRegionalFseAccess(options)],
    fsePublication: (options) => simulatedFsePublication(options),
    prescription: (options) => simulatedSarPrescription(options),
    credentials: RUPAR_CREDENTIALS,
    registry: AURA_REGISTRY,
  },
  terms: [
    /piemont/i,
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
  ],
};
