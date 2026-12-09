/** Un certificato o un modulo della cartella, nella pagina «Certificati e moduli» (D434). */
export interface ModuleEntry {
  /** La pagina nella cartella, dopo `/pazienti/:id/`. */
  to: string;
  label: string;
  /** Una riga che dice a che cosa serve. */
  description: string;
  /** Contiene la diagnosi o altri dati sanitari: solo il medico. */
  doctorOnly?: boolean;
  /** C'è solo se lo studio compila la scheda di morte (Strumenti › Studio, D434). */
  deathCertificate?: boolean;
}

export interface ModuleGroup {
  /** L'ente a cui va il modulo, o «Modelli». */
  title: string;
  entries: readonly ModuleEntry[];
}

/**
 * I certificati e i moduli della cartella, divisi per ente (D434). Nel menu c'è una voce sola,
 * «Certificati e moduli»; i certificati di malattia restano anche fra le scorciatoie in testa.
 */
export const MODULE_GROUPS: readonly ModuleGroup[] = [
  {
    title: 'INPS',
    entries: [
      {
        to: 'certificati',
        label: 'Certificato di malattia',
        description: 'Certificato telematico, con la copia e l’attestato per il lavoratore.',
        doctorOnly: true,
      },
      // Il certificato medico introduttivo per l'INPS contiene la diagnosi (D427).
      {
        to: 'certificati-introduttivi',
        label: 'Certificato introduttivo',
        description: 'Certificato medico introduttivo della riforma della disabilità.',
        doctorOnly: true,
      },
      // Il certificato mod. SS3 contiene la diagnosi (D428).
      {
        to: 'certificati-ss3',
        label: 'Certificato SS3',
        description: 'Per la domanda di invalidità o di inabilità previdenziale.',
        doctorOnly: true,
      },
    ],
  },
  {
    title: 'INAIL',
    entries: [
      // Il certificato di infortunio contiene la diagnosi (D318).
      {
        to: 'infortuni',
        label: 'Infortunio sul lavoro',
        description: 'Certificato medico di infortunio, con la copia per il lavoratore.',
        doctorOnly: true,
      },
      // Anche il certificato di malattia professionale contiene la diagnosi (D320).
      {
        to: 'malattie-professionali',
        label: 'Malattia professionale',
        description: 'Certificato di malattia professionale per il servizio online dell’INAIL.',
        doctorOnly: true,
      },
    ],
  },
  {
    title: 'ASL',
    entries: [
      // La segnalazione contiene la diagnosi (D426).
      {
        to: 'malattie-infettive',
        label: 'Malattia infettiva',
        description: 'Segnalazione all’ASL, entro 12 o 48 ore secondo la malattia.',
        doctorOnly: true,
      },
    ],
  },
  {
    title: 'Comune',
    entries: [
      // La compilano solo alcuni medici: c'è se lo studio la compila (D430, D434).
      {
        to: 'schede-morte',
        label: 'Scheda di morte',
        description: 'Scheda dell’ISTAT, da consegnare al comune entro 24 ore dall’accertamento.',
        doctorOnly: true,
        deathCertificate: true,
      },
    ],
  },
  {
    title: 'Modelli',
    entries: [
      {
        to: 'certificati-modelli',
        label: 'Altri certificati',
        description: 'Dai modelli ufficiali, con il testo dell’atto, e da quelli dello studio.',
      },
    ],
  },
];

/**
 * Le pagine in cui resta evidenziata la voce «Certificati e moduli»: tutte tranne i certificati
 * di malattia, che hanno la loro scorciatoia in testa al menu.
 */
export const MODULE_PAGES: readonly string[] = MODULE_GROUPS.flatMap((g) =>
  g.entries.map((e) => e.to),
).filter((to) => to !== 'certificati');

/** I gruppi che vede chi usa la pagina: senza i gruppi rimasti vuoti. */
export function visibleModuleGroups(doctor: boolean, deathCertificates: boolean): ModuleGroup[] {
  return MODULE_GROUPS.map((g) => ({
    ...g,
    entries: g.entries.filter(
      (e) => (doctor || !e.doctorOnly) && (deathCertificates || !e.deathCertificate),
    ),
  })).filter((g) => g.entries.length > 0);
}
