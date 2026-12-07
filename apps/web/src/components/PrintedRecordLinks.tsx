import { Icon } from './Icon';

/** I formati della cartella stampata (D388), come li chiede il servizio. */
const FORMATS = [
  ['pdf', 'PDF'],
  ['word', 'Word (DOCX)'],
  ['html', 'HTML'],
  ['testo', 'Testo'],
] as const;

export type PrintedRecordFormat = (typeof FORMATS)[number][0];

/** I collegamenti per scaricare la cartella stampata, o le cartelle in uno ZIP, in ogni formato. */
export function PrintedRecordLinks({
  href,
  zip = false,
}: {
  href: (formato: PrintedRecordFormat) => string;
  zip?: boolean;
}) {
  return (
    <ul className="elenco-azioni">
      {FORMATS.map(([formato, label]) => (
        <li key={formato}>
          <a className="pulsante pulsante-piatto" href={href(formato)} download>
            <Icon name="stampa" />{' '}
            <span>{zip ? `Scarica in ${label}, in ZIP` : `Scarica in ${label}`}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
