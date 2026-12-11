/**
 * Ruoli e permessi, dalla tabella «Utenti e ruoli» di docs/requisiti.md.
 *
 * Il principio: la segreteria prepara, il medico firma e invia. Ogni archivio è di un medico
 * titolare; altri medici ci lavorano solo con un'autorizzazione attiva (sostituzione o
 * medicina di gruppo). L'amministratore gestisce lo studio ma non ha accesso clinico, se non è
 * anche medico.
 */

/** Ruoli di un utente. Un utente può averne più d'uno (es. titolare e amministratore). */
export const ROLES = ['owner_doctor', 'secretary', 'substitute_doctor', 'administrator'] as const;
export type Role = (typeof ROLES)[number];

/** Nome dei ruoli nell'interfaccia. */
export const ROLE_LABELS: Record<Role, string> = {
  owner_doctor: 'Medico titolare',
  secretary: 'Segreteria',
  substitute_doctor: 'Medico sostituto',
  administrator: 'Amministratore dello studio',
};

/** Azioni controllate. */
export const ACTIONS = [
  /** Anagrafica, dati SSN, recapiti, scelte, esenzioni, consensi e deleghe. */
  'registry.read',
  'registry.write',
  'agenda.manage',
  'patient_request.manage',
  /** Riepilogo clinico: allergie, problemi, scadenze, ultimi eventi. */
  'clinical.summary.read',
  /** Diario clinico e voci cliniche complete. */
  'clinical.diary.read',
  'clinical.write',
  /**
   * Preparare la lettura di un referto di laboratorio per il medico (D366, punto 3; D371): valori e
   * file in attesa, che entrano in cartella solo con la conferma del medico (clinical.write).
   */
  'lab_report.prepare',
  /**
   * Allegare un documento a un farmaco, a una visita o a un esame (D376): il medico, e la
   * segreteria per i documenti che riceve. Aprirlo, cambiarne il nome e toglierlo è del medico.
   */
  'attachment.add',
  /** Terapie non riservate. */
  'therapy.read',
  /** Terapie e voci riservate (opzione «Riservata» della scheda della terapia). */
  'reserved.read',
  'therapy.write',
  /** Bozza di qualsiasi ricetta. */
  'prescription.draft',
  /** Bozza di ripetizione di una terapia cronica non riservata. */
  'prescription.draft_repeat',
  'prescription.sign_send',
  'certificate.sign_send',
  /** Profilo Sanitario Sintetico: validarlo, firmarlo e pubblicarlo nel Fascicolo (tappa 11). */
  'fse.publish',
  /**
   * Aprire il Fascicolo regionale del paziente dalla cartella, con il modulo di accesso della
   * regione (D220, D297): il Fascicolo controlla poi il consenso del paziente alla consultazione.
   */
  'fse.consult',
  'reminder.print',
  /** Registro degli accessi dell'archivio. */
  'access_log.read',
  /** Esportazione completa dei dati dell'archivio. */
  'data.export',
  /** Importazione da altri programmi nell'archivio, con lo smistamento verso i menu (tappa 15). */
  'data.import',
  /** Riepiloghi dell'archivio per periodo, con l'esportazione (requisiti, «Riepiloghi»). */
  'reports.read',
  /** Prestazioni aggiuntive (PPIP) del paziente, nella sua cartella (D212). */
  'ppip.read',
  /**
   * Distinta del mese delle prestazioni aggiuntive dell'archivio, con il CSV: come i riepiloghi,
   * al titolare e alla segreteria confermata (D204, D232).
   */
  'ppip.report',
  /** Registrare e annullare le prestazioni aggiuntive: le prepara anche la segreteria (D212). */
  'ppip.write',
  /** Inviare all'ASL la distinta del mese: la firma e la manda il titolare (regola 5, D212). */
  'ppip.send',
  /**
   * Riepilogo del mese degli accessi a domicilio dell'archivio, con il CSV (D353): come la distinta
   * delle prestazioni aggiuntive, al titolare e alla segreteria confermata. Gli accessi li scrive
   * il medico nel diario (clinical.write).
   */
  'home_visits.report',
  'flu_vaccinations.report',
  /**
   * Il cruscotto del governo clinico dell'archivio (D361): solo conteggi, con il CSV per l'ASL. Lo
   * leggono il titolare e la segreteria, come i riepiloghi; non chi ha solo l'accesso concesso.
   */
  'clinical_governance.read',
  /**
   * La scheda per paziente della gestione integrata dell'archivio (D410): i dati da mandare al
   * portale della regione, con i nomi; si scrivono a mano i campi che la cartella non ha. La
   * prepara anche la segreteria confermata, come la distinta delle prestazioni aggiuntive.
   */
  'integrated_care.prepare',
  /** Mandare la scheda al portale della regione: la manda il titolare (regola 5, D410). */
  'integrated_care.send',
  /**
   * La ricerca dei pazienti con i criteri scritti dal medico, anche salvata (D294, D383, D392): un
   * elenco con i nomi, sui dati clinici di tutto l'archivio. Solo il titolare, che legge anche le
   * voci riservate; non chi ha l'accesso concesso, non la segreteria.
   */
  'patient_search.run',
  /**
   * L'elenco degli assistiti in carico per l'app dello studio (Ready!, scambio 1, D449, D451):
   * codice fiscale, cognome, nome, posta elettronica e cellulare di tutto l'archivio. Solo il
   * titolare, come ogni esportazione dei dati (D21); non il sostituto, non la segreteria.
   */
  'patient_app_list.export',
  /**
   * Contatti del SIAP (D291): vederli, confermarli, cambiarli e scartarli, per gli atti propri. Solo
   * i medici, anche il sostituto per i contatti suoi; la segreteria no (regola 5).
   */
  'siap.contacts',
  /** Impostazioni dell'archivio: che cosa vede la segreteria. */
  'archive.settings',
  /** Autorizzazioni sull'archivio: sostituto e colleghi di medicina di gruppo (tappa 14). */
  'archive.grants',
  /**
   * Spostare un paziente nell'archivio del medico dello studio che ha scelto nell'anagrafe regionale (D200): lo
   * decide il titolare dell'archivio dove il paziente sta.
   */
  'archive.transfer',
  /** Dati e impostazioni dello studio: dati, postazioni, sicurezza, invii, avvisi (tappa 14). */
  'admin.studio',
  'admin.users',
  'admin.printers',
  /**
   * Abbinare allo studio il programma per lo scanner di un PC e togliere l'abbinamento (D432,
   * D433): come le stampanti, lo fa l'amministratore.
   */
  'admin.scanners',
  'admin.headers',
  'admin.templates',
  /** Avviare subito l'aggiornamento delle banche dati, senza aspettare la notte (D156). */
  'admin.reference_data',
  /**
   * Elenchi dello studio: medici suggeritori, posologie, pacchetti di prestazioni, contatti utili
   * (tappa 14). Azione sullo studio, non su un archivio.
   */
  'studio.lists',
  /**
   * Informative per i pazienti (D317): i testi dello studio che il paziente firma. Le scrivono i
   * titolari, che dei dati dei loro pazienti sono titolari, e l'amministratore per loro.
   */
  'studio.notices',
  /**
   * Scale dello studio (D468): le scale che lo studio ha il diritto di usare e che il produttore
   * del programma non distribuisce. Le aggiunge e le ritira un titolare, che dichiara il diritto.
   */
  'studio.scales',
  /**
   * Frasi del refertante (D473, D476): le parole che lo studio cerca nei referti, scritte da un
   * titolare. Il programma non ne ha di sue: le frasi si mostrano accanto alla scelta di D472.
   */
  'studio.report_words',
  /**
   * Chat interna dello studio (D479): medici titolari e segreteria; il sostituto mentre sostituisce.
   * Azione sullo studio, non su un archivio: un paziente collegato a un messaggio si apre con i
   * permessi di sempre.
   */
  'studio.chat',
  /** Registro delle azioni di amministrazione (utenti, ruoli, impostazioni), in sola lettura. */
  'studio.admin_log',
  /**
   * Confermare (o rifiutare) gli utenti con un ruolo che apre dati dei pazienti, creati
   * dall'amministratore o a cui l'amministratore ha dato quel ruolo (tappa 14).
   */
  'studio.confirm_users',
] as const;
export type Action = (typeof ACTIONS)[number];

/** Nome delle azioni nell'interfaccia e nella documentazione. */
export const ACTION_LABELS: Record<Action, string> = {
  'registry.read': 'Leggere anagrafica, dati SSN, esenzioni, consensi e deleghe',
  'registry.write': 'Modificare anagrafica, recapiti, esenzioni, consensi e deleghe',
  'agenda.manage': 'Gestire l’agenda',
  'patient_request.manage': 'Gestire le richieste dei pazienti',
  'clinical.summary.read': 'Leggere il riepilogo clinico (allergie, problemi, scadenze)',
  'clinical.diary.read': 'Leggere il diario clinico',
  'clinical.write': 'Scrivere voci cliniche',
  'lab_report.prepare': 'Preparare la lettura di un referto di laboratorio, che conferma il medico',
  'attachment.add': 'Allegare documenti a farmaci, visite ed esami',
  'therapy.read': 'Leggere le terapie non riservate',
  'reserved.read': 'Leggere terapie e voci riservate',
  'therapy.write': 'Modificare le terapie',
  'prescription.draft': 'Preparare una ricetta nuova',
  'prescription.draft_repeat': 'Preparare la bozza di una ricetta ripetuta',
  'prescription.sign_send': 'Firmare e inviare le ricette',
  'certificate.sign_send': 'Firmare e inviare i certificati',
  'fse.publish': 'Firmare e pubblicare il Profilo Sanitario Sintetico nel Fascicolo',
  'fse.consult': 'Aprire il Fascicolo regionale del paziente dalla cartella',
  'reminder.print': 'Stampare i promemoria',
  'access_log.read': 'Leggere il registro degli accessi',
  'data.export': 'Esportare tutti i dati dell’archivio',
  'data.import': 'Importare dati da altri programmi nell’archivio',
  'reports.read': 'Leggere ed esportare i riepiloghi dell’archivio per periodo',
  'ppip.read': 'Leggere le prestazioni aggiuntive (PPIP) del paziente',
  'ppip.report': 'Leggere e scaricare la distinta mensile delle prestazioni aggiuntive',
  'ppip.write': 'Registrare e annullare le prestazioni aggiuntive (PPIP)',
  'ppip.send': 'Inviare all’ASL la distinta mensile delle prestazioni aggiuntive',
  'home_visits.report': 'Leggere e scaricare il riepilogo del mese degli accessi a domicilio',
  'flu_vaccinations.report':
    'Leggere e scaricare l’elenco dei vaccinati contro l’influenza della stagione',
  'clinical_governance.read':
    'Leggere e scaricare i conteggi del governo clinico dell’archivio, senza nomi di pazienti',
  'integrated_care.prepare':
    'Leggere e preparare la scheda dei pazienti in gestione integrata, con i campi scritti a mano',
  'integrated_care.send':
    'Mandare al portale della regione la scheda dei pazienti in gestione integrata',
  'patient_search.run':
    'Cercare i pazienti dell’archivio con criteri scritti dal medico e salvare le ricerche',
  'patient_app_list.export':
    'Scaricare l’elenco degli assistiti in carico per l’app dello studio, con i recapiti',
  'siap.contacts': 'Confermare, cambiare e scartare i propri contatti per il SIAP',
  'archive.settings':
    'Decidere che cosa vede la segreteria dell’archivio e quali sono le medicazioni avanzate',
  'archive.grants': 'Autorizzare un sostituto o un collega di gruppo sull’archivio',
  'archive.transfer':
    'Spostare un paziente nell’archivio del medico scelto nell’anagrafe regionale',
  'admin.studio': 'Modificare i dati e le impostazioni dello studio',
  'admin.users': 'Gestire gli utenti dello studio',
  'admin.printers': 'Gestire le stampanti',
  'admin.scanners': 'Abbinare gli scanner dei PC dello studio e togliere l’abbinamento',
  'admin.headers': 'Gestire le intestazioni',
  'admin.templates': 'Gestire i modelli',
  'admin.reference_data': 'Avviare subito l’aggiornamento delle banche dati',
  'studio.lists':
    'Modificare gli elenchi dello studio (suggeritori, posologie, pacchetti, contatti)',
  'studio.notices': 'Scrivere le informative per i pazienti',
  'studio.scales': 'Aggiungere e ritirare le scale dello studio',
  'studio.report_words': 'Scrivere le parole delle frasi del refertante',
  'studio.chat': 'Scrivere nella chat dello studio',
  'studio.admin_log': 'Leggere il registro delle azioni di amministrazione',
  'studio.confirm_users':
    'Confermare gli utenti con i dati dei pazienti creati o cambiati dall’amministratore',
};

/**
 * Ruoli che aprono dati dei pazienti (tappa 14). Se li dà l'amministratore, l'utente aspetta la
 * conferma di un medico titolare; password e secondo fattore di chi li ha non li ripristina
 * l'amministratore, che altrimenti entrerebbe al suo posto.
 */
export const PATIENT_DATA_ROLES: readonly Role[] = [
  'owner_doctor',
  'secretary',
  'substitute_doctor',
];

export const opensPatientData = (roles: readonly Role[]): boolean =>
  roles.some((r) => PATIENT_DATA_ROLES.includes(r));

const DOCTOR_ON_OWN_ARCHIVE: Action[] = [
  'registry.read',
  'registry.write',
  'agenda.manage',
  'patient_request.manage',
  'clinical.summary.read',
  'clinical.diary.read',
  'clinical.write',
  'lab_report.prepare',
  'attachment.add',
  'therapy.read',
  'reserved.read',
  'therapy.write',
  'prescription.draft',
  'prescription.draft_repeat',
  'prescription.sign_send',
  'certificate.sign_send',
  'fse.publish',
  'fse.consult',
  'reminder.print',
  'access_log.read',
  'data.export',
  'data.import',
  'reports.read',
  'ppip.read',
  'ppip.report',
  'ppip.write',
  'ppip.send',
  'home_visits.report',
  'flu_vaccinations.report',
  'clinical_governance.read',
  'integrated_care.prepare',
  'integrated_care.send',
  'patient_search.run',
  'patient_app_list.export',
  'siap.contacts',
  'archive.settings',
  'archive.grants',
  'archive.transfer',
];

/**
 * Medico che lavora su un archivio non suo con un'autorizzazione attiva. Le ricette e i
 * certificati restano a nome suo. Non esporta i dati e non legge il registro degli accessi:
 * i dati sono del titolare (decisione D21).
 */
const DOCTOR_ON_GRANTED_ARCHIVE: Action[] = DOCTOR_ON_OWN_ARCHIVE.filter(
  (a) =>
    a !== 'data.export' &&
    a !== 'data.import' &&
    a !== 'reports.read' &&
    // La distinta delle prestazioni aggiuntive la legge e la manda il titolare: il sostituto le
    // registra (D212). La distinta è un riepilogo dell'archivio, come i riepiloghi (D232).
    a !== 'ppip.report' &&
    a !== 'ppip.send' &&
    // Anche il riepilogo degli accessi a domicilio è dell'archivio (D353).
    a !== 'home_visits.report' &&
    a !== 'flu_vaccinations.report' &&
    // Anche il governo clinico è un riepilogo dell'archivio (D361).
    a !== 'clinical_governance.read' &&
    // Anche la scheda della gestione integrata è dell'archivio: la manda il titolare (D410).
    a !== 'integrated_care.prepare' &&
    a !== 'integrated_care.send' &&
    // La ricerca elenca i pazienti dell'archivio per i loro dati clinici: solo il titolare (D392).
    a !== 'patient_search.run' &&
    // L'elenco per l'app è un'esportazione dell'archivio: solo il titolare (D21, D451).
    a !== 'patient_app_list.export' &&
    a !== 'access_log.read' &&
    a !== 'archive.settings' &&
    a !== 'archive.grants' &&
    a !== 'archive.transfer',
);

/** Segreteria condivisa dello studio: lavora su tutti gli archivi dello studio. */
const SECRETARY: Action[] = [
  'registry.read',
  'registry.write',
  'agenda.manage',
  'patient_request.manage',
  'therapy.read',
  'prescription.draft_repeat',
  // La lettura dei referti di laboratorio: la prepara, il medico la conferma (D366, D371).
  'lab_report.prepare',
  // I documenti che riceve, sui farmaci e sulle prestazioni che vede; li apre il medico (D376).
  'attachment.add',
  'reminder.print',
  // Riepiloghi per periodo, anche in CSV, sugli archivi che l'hanno confermata (D204).
  'reports.read',
  // Prestazioni aggiuntive: la segreteria le registra e prepara la distinta; la manda il medico (D212).
  'ppip.read',
  'ppip.report',
  'ppip.write',
  // Il riepilogo del mese degli accessi a domicilio, come la distinta (D353).
  'home_visits.report',
  'flu_vaccinations.report',
  // Il cruscotto del governo clinico, con il CSV: solo numeri (D361).
  'clinical_governance.read',
  // La scheda della gestione integrata: la segreteria la prepara, la manda il medico (D410).
  'integrated_care.prepare',
];

const ADMINISTRATOR: Action[] = [
  'admin.studio',
  'admin.users',
  'admin.printers',
  'admin.scanners',
  'admin.headers',
  'admin.templates',
  'admin.reference_data',
];

export const ADMIN_ACTIONS: readonly Action[] = ADMINISTRATOR;

/**
 * Azioni sullo studio, non su un archivio, che non sono solo dell'amministratore: chi le fa dipende
 * dal ruolo (tappa 14). Gli elenchi dello studio li curano i medici e l'amministratore, e la
 * segreteria li usa; il registro delle azioni di amministrazione lo leggono l'amministratore e i
 * titolari, perché un ruolo dato da un amministratore apre le cartelle (D163). Per la stessa
 * ragione gli utenti con i dati dei pazienti creati o cambiati dall'amministratore li conferma un
 * titolare, mai l'amministratore, la segreteria o il sostituto.
 */
export const STUDIO_ACTION_ROLES: Partial<Record<Action, readonly Role[]>> = {
  'studio.lists': ['owner_doctor', 'substitute_doctor', 'administrator'],
  'studio.notices': ['owner_doctor', 'administrator'],
  'studio.scales': ['owner_doctor'],
  'studio.report_words': ['owner_doctor'],
  'studio.chat': ['owner_doctor', 'secretary', 'substitute_doctor'],
  'studio.admin_log': ['owner_doctor', 'administrator'],
  'studio.confirm_users': ['owner_doctor'],
};

/**
 * Ruoli che per un'azione sullo studio vogliono anche un'autorizzazione attiva su un archivio
 * dello studio (D181): il sostituto scrive gli elenchi dello studio solo mentre sostituisce un
 * titolare. Le autorizzazioni da guardare le passa chi chiama, tutte e solo dello studio.
 */
export const STUDIO_ACTION_GRANT_ROLES: Partial<Record<Action, readonly Role[]>> = {
  'studio.lists': ['substitute_doctor'],
  'studio.chat': ['substitute_doctor'],
};

export type GrantKind = 'substitution' | 'group_colleague';

/** Autorizzazione di un medico su un archivio non suo. */
export interface ArchiveGrant {
  archiveId: string;
  granteeUserId: string;
  kind: GrantKind;
  validFrom: Date;
  validTo: Date;
  revokedAt?: Date | null;
}

export interface Actor {
  userId: string;
  studioId: string;
  roles: readonly Role[];
}

export interface AccessContext {
  /** Archivio su cui si agisce; assente per le azioni di amministrazione dello studio. */
  archive?: { id: string; studioId: string; ownerUserId: string };
  grants?: readonly ArchiveGrant[];
  /** Impostazioni dell'archivio decise dal titolare (D30). Assenti = spente. */
  settings?: { secretaryCanReadDiary: boolean; secretaryCanReadSummary?: boolean };
  /**
   * Segreterie confermate dal titolare per questo archivio (D181): in medicina di gruppo ogni
   * titolare conferma la segreteria per il suo. Assenti = nessuna.
   */
  secretaries?: readonly string[];
  /** Risorsa toccata, quando conta. */
  resource?: { reserved?: boolean; therapyKind?: 'chronic' | 'as_needed' | 'cycle' };
  now?: Date;
}

export interface Decision {
  allowed: boolean;
  /** Motivo in chiaro, per l'interfaccia e per il registro degli accessi. */
  reason: string;
}

const allow = (reason: string): Decision => ({ allowed: true, reason });
const deny = (reason: string): Decision => ({ allowed: false, reason });

const isDoctor = (roles: readonly Role[]) =>
  roles.includes('owner_doctor') || roles.includes('substitute_doctor');

function activeGrant(actor: Actor, ctx: AccessContext): ArchiveGrant | undefined {
  const now = ctx.now ?? new Date();
  return ctx.grants?.find(
    (g) =>
      g.archiveId === ctx.archive?.id &&
      g.granteeUserId === actor.userId &&
      !g.revokedAt &&
      g.validFrom <= now &&
      now <= g.validTo,
  );
}

/** Decide se `actor` può fare `action` nel contesto dato. Per difetto: no. */
export function can(actor: Actor, action: Action, ctx: AccessContext = {}): Decision {
  const studioRoles = STUDIO_ACTION_ROLES[action];
  if (studioRoles) {
    if (ctx.archive) return deny('Azione sullo studio, non su un archivio');
    const roles = actor.roles.filter((r) => studioRoles.includes(r));
    if (roles.length === 0) return deny('Azione non prevista per il tuo ruolo');
    const grantRoles = STUDIO_ACTION_GRANT_ROLES[action] ?? [];
    if (roles.some((r) => !grantRoles.includes(r)))
      return allow('Ruolo previsto per questa azione dello studio');
    const now = ctx.now ?? new Date();
    const active = ctx.grants?.some(
      (g) =>
        g.granteeUserId === actor.userId && !g.revokedAt && g.validFrom <= now && now <= g.validTo,
    );
    return active
      ? allow('Autorizzazione attiva su un archivio dello studio')
      : deny('Serve un’autorizzazione attiva su un archivio dello studio');
  }
  if (ADMINISTRATOR.includes(action)) {
    if (ctx.archive) return deny('Le azioni di amministrazione non riguardano un archivio');
    return actor.roles.includes('administrator')
      ? allow('Amministratore dello studio')
      : deny('Serve il ruolo di amministratore dello studio');
  }

  const archive = ctx.archive;
  if (!archive) return deny('Azione su un archivio senza archivio indicato');
  if (archive.studioId !== actor.studioId) return deny('Archivio di un altro studio');

  const reserved = ctx.resource?.reserved === true;
  const candidates: Decision[] = [];

  if (isDoctor(actor.roles)) {
    if (archive.ownerUserId === actor.userId && actor.roles.includes('owner_doctor')) {
      candidates.push(
        DOCTOR_ON_OWN_ARCHIVE.includes(action)
          ? allow('Medico titolare del proprio archivio')
          : deny('Azione non prevista per il medico titolare'),
      );
    } else {
      const grant = activeGrant(actor, ctx);
      if (grant) {
        const label = grant.kind === 'substitution' ? 'Sostituzione' : 'Medicina di gruppo';
        // Il Profilo Sanitario Sintetico lo scrive il medico di famiglia del paziente (DM 7/9/2023,
        // art. 4): il titolare, o il sostituto durante la sostituzione; non il collega di gruppo.
        if (action === 'fse.publish' && grant.kind !== 'substitution')
          candidates.push(
            deny('Il Profilo lo firma il medico di famiglia del paziente o il suo sostituto'),
          );
        else
          candidates.push(
            DOCTOR_ON_GRANTED_ARCHIVE.includes(action)
              ? allow(`${label} attiva su questo archivio`)
              : deny(`${label}: azione riservata al titolare`),
          );
      } else {
        candidates.push(deny('Nessuna autorizzazione attiva su questo archivio'));
      }
    }
  }

  if (actor.roles.includes('secretary')) {
    if (!ctx.secretaries?.includes(actor.userId)) {
      candidates.push(
        deny('La segreteria lavora su questo archivio dopo la conferma del suo titolare'),
      );
    } else if (action === 'clinical.diary.read') {
      candidates.push(
        ctx.settings?.secretaryCanReadDiary
          ? allow('Il titolare consente alla segreteria di leggere il diario')
          : deny('La segreteria non legge il diario clinico (impostazione del titolare)'),
      );
    } else if (reserved) {
      candidates.push(deny('Dato riservato: visibile solo al medico'));
    } else if (action === 'clinical.summary.read') {
      candidates.push(
        ctx.settings?.secretaryCanReadSummary
          ? allow('Il titolare consente alla segreteria il riepilogo clinico')
          : deny('La segreteria non legge il riepilogo clinico (impostazione del titolare)'),
      );
    } else if (action === 'prescription.draft_repeat' && ctx.resource?.therapyKind !== 'chronic') {
      candidates.push(deny('La segreteria prepara solo ripetizioni di terapie croniche'));
    } else {
      candidates.push(
        SECRETARY.includes(action)
          ? allow('Segreteria dello studio')
          : deny('Azione riservata al medico'),
      );
    }
  }

  if (candidates.length === 0) {
    return deny(
      actor.roles.includes('administrator')
        ? 'Nessun accesso clinico: l’amministratore non è anche medico'
        : 'Nessun ruolo con accesso a questo archivio',
    );
  }
  return candidates.find((d) => d.allowed) ?? candidates[0]!;
}
