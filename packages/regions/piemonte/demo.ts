import type { RegionalDemoData } from '../src/types';

/**
 * Gli esempi del Piemonte per i dati dimostrativi (D279, D303). Il pacchetto di esami di prova, con
 * i codici del catalogo regionale della D.D. 590/2026: prelievo di sangue venoso, emocromo,
 * glucosio, creatinina, colesterolo totale e HDL, trigliceridi. Una comodità dello studio da
 * provare, non un'indicazione clinica.
 */
export const PIEMONTE_DEMO: RegionalDemoData = {
  bloodTests: ['91.49.2', '90622N.0', '90271.0', '90163.0', '90.14.3', '90.14.1', '90.43.2'],
};
