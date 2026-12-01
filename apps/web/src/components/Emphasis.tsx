import {
  hasEmphasis,
  LIST_MARKER,
  parseEmphasis,
  parseInline,
  type EmphasisSpan,
} from '@mmg/domain/emphasis';
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

/**
 * Evidenza nel testo (D315): il diario, le note delle voci e la nota del paziente con il grassetto
 * (`**parole**`), l'evidenziatore (`==parole==`) e gli elenchi (righe con «- »). Le regole sono
 * nel dominio; qui si mostrano. L'evidenziato è un `mark` giallo con il testo scuro (D69) e una
 * riga sotto, così si vede anche senza i colori; il lettore di schermo sente «evidenziato».
 */
function spans(list: EmphasisSpan[], key = ''): ReactNode[] {
  return list.map((s, i) => {
    const k = `${key}${i}`;
    if (s.kind === 'text') return <Fragment key={k}>{s.text}</Fragment>;
    if (s.kind === 'bold') return <strong key={k}>{spans(s.children, `${k}-`)}</strong>;
    return (
      <mark key={k} className="evidenza">
        <span className="visivamente-nascosto">evidenziato: </span>
        {spans(s.children, `${k}-`)}
      </mark>
    );
  });
}

/** Il testo con l'evidenza, a blocchi (paragrafi ed elenchi) o in una riga sola. */
export function EmphasisText({ text, inline = false }: { text: string; inline?: boolean }) {
  if (inline)
    return (
      <>
        {text
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map((line, i) => (
            <Fragment key={i}>
              {i > 0 && ' '}
              {spans(parseInline(line.startsWith(LIST_MARKER) ? line.slice(2) : line), `${i}-`)}
            </Fragment>
          ))}
      </>
    );
  return (
    <div className="testo-evidenza">
      {parseEmphasis(text).map((b, i) =>
        b.kind === 'list' ? (
          <ul key={i}>
            {b.items.map((item, j) => (
              <li key={j}>{spans(item, `${i}-${j}-`)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>
            {b.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {spans(line, `${i}-${j}-`)}
              </Fragment>
            ))}
          </p>
        ),
      )}
    </div>
  );
}

type Tool = 'bold' | 'mark' | 'list';

const MARK: Record<Exclude<Tool, 'list'>, string> = { bold: '**', mark: '==' };

/**
 * Il cambio del testo per un pulsante: il grassetto e l'evidenziato circondano le parole scelte
 * (senza gli spazi ai lati); senza parole scelte si mettono i segni e il cursore in mezzo.
 * L'elenco mette «- » all'inizio delle righe scelte, o lo toglie se tutte l'hanno già.
 */
export function applyTool(
  value: string,
  start: number,
  end: number,
  tool: Tool,
): { value: string; start: number; end: number } {
  if (tool === 'list') {
    const from = value.lastIndexOf('\n', start - 1) + 1;
    const next = value.indexOf('\n', Math.max(end - 1, start));
    const to = next === -1 ? value.length : next;
    const lines = value.slice(from, to).split('\n');
    const all = lines.every((l) => l.startsWith(LIST_MARKER));
    const changed = lines
      .map((l) =>
        all ? l.slice(LIST_MARKER.length) : l.startsWith(LIST_MARKER) ? l : LIST_MARKER + l,
      )
      .join('\n');
    return {
      value: value.slice(0, from) + changed + value.slice(to),
      start: from,
      end: from + changed.length,
    };
  }
  const m = MARK[tool];
  let a = start;
  let b = end;
  while (a < b && /\s/.test(value[a]!)) a += 1;
  while (b > a && /\s/.test(value[b - 1]!)) b -= 1;
  return {
    value: value.slice(0, a) + m + value.slice(a, b) + m + value.slice(b),
    start: a + m.length,
    end: b + m.length,
  };
}

/**
 * Un campo di testo con i pulsanti dell'evidenza e l'anteprima. I segni restano nel testo, come
 * si scrivono a mano; l'anteprima mostra il risultato quando c'è almeno un segno.
 */
export function EmphasisArea({
  id,
  label,
  value,
  onChange,
  rows = 4,
  required = false,
  maxLength,
  help,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  required?: boolean;
  maxLength?: number;
  help?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // La scelta da rimettere dopo il cambio, quando React ha scritto il testo nuovo.
  const [selection, setSelection] = useState<[number, number] | null>(null);
  useLayoutEffect(() => {
    if (!selection || !ref.current) return;
    ref.current.focus();
    ref.current.setSelectionRange(selection[0], selection[1]);
    setSelection(null);
  }, [selection]);
  const use = (tool: Tool) => {
    const area = ref.current;
    if (!area) return;
    const next = applyTool(value, area.selectionStart, area.selectionEnd, tool);
    if (maxLength !== undefined && next.value.length > maxLength) return;
    onChange(next.value);
    setSelection([next.start, next.end]);
  };
  const helpId = `${id}-aiuto`;
  const button = (tool: Tool, icon: 'grassetto' | 'evidenzia' | 'elenco', text: string) => (
    <button
      type="button"
      className="pulsante pulsante-piatto"
      aria-controls={id}
      onClick={() => use(tool)}
    >
      <Icon name={icon} /> <span>{text}</span>
      <span className="visivamente-nascosto">{` in «${label}»`}</span>
    </button>
  );
  return (
    <div className="campo campo-evidenza">
      <label htmlFor={id}>{label}</label>
      <div className="strumenti-testo" role="group" aria-label={`Evidenza in «${label}»`}>
        {button('bold', 'grassetto', 'Grassetto')}
        {button('mark', 'evidenzia', 'Evidenzia')}
        {button('list', 'elenco', 'Elenco')}
      </div>
      <textarea
        ref={ref}
        id={id}
        rows={rows}
        required={required}
        maxLength={maxLength}
        aria-describedby={helpId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id={helpId} className="aiuto">
        {help ? `${help} ` : ''}Scegli le parole e premi «Grassetto» o «Evidenzia»: nel testo
        restano i segni **…** e ==…==; le righe che cominciano con «- » sono un elenco.
      </p>
      {hasEmphasis(value) || value.split('\n').some((l) => l.startsWith(LIST_MARKER)) ? (
        <div className="anteprima-evidenza">
          <p className="tenue">Anteprima</p>
          <EmphasisText text={value} />
        </div>
      ) : null}
    </div>
  );
}
