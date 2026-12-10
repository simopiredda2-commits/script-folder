#!/usr/bin/env python3
"""Trascrizione dell'indice alfabetico delle malattie e dei traumatismi dal manuale ICD-9-CM 2007.

Legge il PDF del manuale del Ministero della salute (versione italiana 2007, pagine 15–418; impronta
in docs/provenienze.md) con pdftotext di Poppler e scrive il CSV della trascrizione, una riga per
voce stampata (D455):

    python3 scripts/icd9cm-indice.py MANUALE.pdf USCITA.csv

Le pagine a tre colonne si leggono con le posizioni delle parole (pdftotext -bbox): il livello è il
numero dei segni «^» davanti alla voce, una riga rientrata senza «^» continua la voce di sopra, una
parola spezzata dal trattino in fondo alla riga si ricompone. Dopo «continua:» la voce ripetuta in
cima alla colonna non è una voce nuova. Le tabelle dell'ipertensione (pagine 220–222) e delle
neoplasie (270–293) sono a tutta pagina, con i puntini fino ai codici: si leggono dall'impaginato
(pdftotext -layout), un codice per colonna, «-» dove la tabella non ne ha. La tabella delle neoplasie
comincia a metà della pagina 270, sotto le colonne; quella dell'ipertensione finisce in cima alla
pagina 222, sopra le colonne.

Nessun valore si scrive a mano: tutto viene dal PDF, tranne i due refusi di CORRECTIONS, voci
stampate con una parola diversa dal titolo del loro codice nell'elenco sistematico (origine
«corretto»). Solo libreria standard.
"""

from __future__ import annotations

import csv
import html
import re
import subprocess
import sys
from dataclasses import dataclass, field

FIRST_PAGE = 15
# La pagina 15 è il titolo della sezione, la 16 è bianca: le voci cominciano a pagina 17.
FIRST_ENTRY_PAGE = 17
LAST_PAGE = 418
HYPERTENSION_PAGES = range(220, 223)
NEOPLASM_PAGES = range(270, 294)
# Refusi del manuale: (pagina, voce stampata) → voce con la parola del titolo del codice
# nell'elenco sistematico (378.31 «Ipertropia», 378.34 con il termine incluso «Microtropia»).
CORRECTIONS = {
    (222, 'Ipertrofia (intermittente) (periodica)'): 'Ipertropia (intermittente) (periodica)',
    (261, 'Microtrofia'): 'Microtropia',
}
TABLE_COLUMNS = {
    'ipertensione': ['maligna', 'benigna', 'non specificata'],
    'neoplasie': [
        'maligno primario',
        'maligno secondario',
        'maligno in situ',
        'benigno',
        'comportamento incerto',
        'natura non specificata',
    ],
}

CODE = r'(?:\d{3}(?:\.\d{1,2})?|V\d{2}(?:\.\d{1,2})?|E\d{3}(?:\.\d)?)'
# I codici in fondo alla voce, con quello della manifestazione fra parentesi quadre: «250.8 [731.8]».
TRAILING_CODES = re.compile(rf'\s+({CODE}(?:\s*\[{CODE}\]?)*(?:\s+{CODE}(?:\s*\[{CODE}\]?)*)*)\s*$')
# Il rimando in fondo alla voce: «Ileo - V. la condizione morbosa», «- V. anche …».
TRAILING_SEE = re.compile(r'\s*(?:-\s*([Vv]\.\s.*|vedi\s.*)|(?<=\w)\s+(V\.\s+(?:anche\s+)?[a-zàèéìòù(].*))$')
# Il rimando fra parentesi: «(v. anche pericardite)».
INNER_SEE = re.compile(r'\s*\((v\.\s?[^()]*(?:\([^()]*\)[^()]*)*)\)')
CONNECTOR_END = re.compile(r'(?:^|\s)(?:e|o|ed|od|a|in|da|di|con|fra|tra)$')
CONTINUED = re.compile(r'\s*\(continua\)\s*$')


@dataclass
class Entry:
    level: int
    text: str
    page: int
    table: str = ''
    repeat: bool = False
    note: str = ''
    in_note: bool = False
    children: list['Entry'] = field(default_factory=list)


def words_by_page(pdf: str, first: int, last: int) -> dict[int, list[tuple[float, float, float, float, str]]]:
    out = subprocess.run(
        ['pdftotext', '-bbox', '-f', str(first), '-l', str(last), pdf, '-'],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    pages: dict[int, list[tuple[float, float, float, float, str]]] = {}
    for n, body in enumerate(re.findall(r'<page [^>]*>(.*?)</page>', out, flags=re.S), start=first):
        pages[n] = [
            (float(a), float(b), float(c), float(d), html.unescape(w))
            for a, b, c, d, w in re.findall(
                r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>', body
            )
        ]
    return pages


def column_lines(words: list[tuple[float, float, float, float, str]]) -> list[tuple[float, list[tuple[float, str]]]]:
    """Le righe delle tre colonne, una colonna dopo l'altra: (inizio della colonna, parole con la x)."""
    body = [w for w in words if w[1] >= 65 and w[0] < 540]
    # L'inizio delle colonne: le tre x da cui partono più parole, lontane fra loro almeno 100 punti.
    counts: dict[int, int] = {}
    for w in body:
        counts[round(w[0])] = counts.get(round(w[0]), 0) + 1
    picked: list[int] = []
    for x, _ in sorted(counts.items(), key=lambda kv: -kv[1]):
        if all(abs(x - p) >= 100 for p in picked):
            picked.append(x)
        if len(picked) == 3:
            break
    # Il segno «^» sta a sinistra del testo: la colonna comincia dal segno più a sinistra appena
    # prima della x scelta. Solo i segni: le righe lunghe della colonna di sinistra finiscono a
    # volte poco prima della colonna dopo (pagina 184).
    carets: dict[int, int] = {}
    for w in body:
        if w[4].startswith('^'):
            carets[round(w[0])] = carets.get(round(w[0]), 0) + 1
    bases: list[float | None] = []
    for x in sorted(picked):
        near = [k for k, c in carets.items() if c >= 3 and x - 15 < k <= x]
        left = min(near) if near else x
        bases.append(min(w[0] for w in body if abs(w[0] - left) < 1.5))
    result: list[tuple[float, list[tuple[float, str]]]] = []
    for i, base in enumerate(bases):
        if base is None:
            continue
        hi = next((b for b in bases[i + 1 :] if b is not None), 10_000)
        col = [w for w in body if base - 3 <= w[0] < hi - 3]
        col.sort(key=lambda w: ((w[1] + w[3]) / 2, w[0]))
        lines: list[list[tuple[float, float, str]]] = []
        for w in col:
            mid = (w[1] + w[3]) / 2
            if lines and abs(lines[-1][0][0] - mid) <= 2.6:
                lines[-1].append((mid, w[0], w[4]))
            else:
                lines.append([(mid, w[0], w[4])])
        for line in lines:
            line.sort(key=lambda t: t[1])
            result.append((base, [(x, t) for _, x, t in line]))
    return result


def join_text(a: str, b: str) -> str:
    """Una riga che continua: la parola spezzata dal trattino si ricompone."""
    if re.search(r'[A-Za-zàèéìòù\']-$', a) and re.match(r'[a-zàèéìòù]', b):
        return a[:-1] + b
    # Un codice spezzato in fondo alla riga: «277.3» e «9».
    if re.search(r'\d{3}\.\d$', a) and re.fullmatch(r'\d(?:\s.*)?', b):
        return a + b
    return f'{a} {b}'


def read_columns(pdf: str) -> list[Entry]:
    pages = words_by_page(pdf, FIRST_PAGE, LAST_PAGE)
    entries: list[Entry] = []
    after_continua = False
    for page in range(FIRST_ENTRY_PAGE, LAST_PAGE + 1):
        words = pages[page]
        if (page in HYPERTENSION_PAGES and page != HYPERTENSION_PAGES[-1]) or (
            page in NEOPLASM_PAGES and page != NEOPLASM_PAGES[0]
        ):
            continue
        if page == HYPERTENSION_PAGES[-1]:
            # La tabella dell'ipertensione finisce in cima alla pagina: sotto i suoi puntini, le colonne.
            bottom = max(w[3] for w in words if w[4] == '.')
            words = [w for w in words if w[1] > bottom]
        if page == NEOPLASM_PAGES[0]:
            # La tabella delle neoplasie comincia a metà pagina, con l'intestazione «MALIGNO».
            top = min(w[1] for w in words if w[4] == 'MALIGNO')
            words = [w for w in words if w[3] < top]
        for base, tokens in column_lines(words):
            texts = [t for _, t in tokens]
            if texts == ['continua:']:
                after_continua = True
                continue
            # Un «+» nel margine, davanti ai segni (a pagina 65, «Congiuntivite» sotto «Attinico»):
            # non è del testo della voce.
            if len(texts) > 1 and texts[0] == '+' and texts[1].startswith('^'):
                texts = texts[1:]
            # Il livello: i segni «^» davanti, anche attaccati («^^»); a metà riga «^» è un trattino.
            marks = 0
            while marks < len(texts) and set(texts[marks]) == {'^'}:
                marks += 1
            level = sum(len(t) for t in texts[:marks])
            rest = ' '.join('-' if t == '^' else t for t in texts[marks:]).strip()
            if not rest:
                continue
            # La lettera che apre una sezione dell'indice («C», «D»): non è una voce.
            if level == 0 and re.fullmatch(r'[A-Z]', rest):
                continue
            first_x = tokens[0][0]
            if level == 0 and first_x > base + 2.0 and entries:
                last = entries[-1]
                # Il riquadro «Nota …» sotto la voce: la nota, non la voce.
                # Il riquadro della nota: «Nota», «Nota-» o, a pagina 136, «La seguente
                # sottoclassificazione …» senza la parola.
                if re.match(r'Nota\b', texts[0]) or texts[:2] == ['La', 'seguente'] or last.in_note:
                    last.in_note = True
                    last.note = join_text(last.note, rest) if last.note else rest
                else:
                    last.text = join_text(last.text, rest)
                continue
            entries.append(Entry(level=level, text=rest, page=page, repeat=after_continua))
            # Dopo «continua:» si ripetono la voce principale e i livelli con «(continua)».
            if after_continua and not (level == 0 or CONTINUED.search(rest)):
                entries[-1].repeat = False
                after_continua = False
    return entries


def code_tokens(line: str) -> tuple[str, list[tuple[int, str]]]:
    """La voce e i codici in fondo alla riga di una tabella, con la loro posizione nella riga."""
    m = re.search(r'(?:\s*(?:\.\s?){2,}|\s{3,})((?:\s*(?:' + CODE + r'|-))+)\s*$', line)
    if not m:
        return line, []
    tokens = [(t.start(1) + m.start(1), t.group(1)) for t in re.finditer(r'(' + CODE + r'|-)', m.group(1))]
    return line[: m.start()], tokens


def read_tables(pdf: str) -> list[Entry]:
    entries: list[Entry] = []
    for table, pages in (('ipertensione', HYPERTENSION_PAGES), ('neoplasie', NEOPLASM_PAGES)):
        width = len(TABLE_COLUMNS[table])
        after_continua = False
        for page in pages:
            text = subprocess.run(
                ['pdftotext', '-layout', '-f', str(page), '-l', str(page), pdf, '-'],
                check=True,
                capture_output=True,
                text=True,
            ).stdout
            lines = [
                raw.rstrip()
                for raw in text.split('\n')
                if raw.strip() and 'INDICE ALFABETICO DELLE MALATTIE' not in raw
            ]
            if page == NEOPLASM_PAGES[0]:
                lines = lines[next(i for i, line in enumerate(lines) if 'MALIGNO' in line) :]
            if page == HYPERTENSION_PAGES[-1]:
                lines = lines[: max(i for i, line in enumerate(lines) if '. . .' in line) + 1]
            # Dove stanno le colonne: dalle righe con tutti i codici.
            full = [code_tokens(line)[1] for line in lines]
            full = [t for t in full if len(t) == width]
            assert full, (table, page)
            offsets = [sorted(t[i][0] for t in full)[len(full) // 2] for i in range(width)]
            pending: Entry | None = None
            in_note = False
            for line in lines:
                stripped = line.strip()
                # Le note sotto la voce principale della tabella, fino al primo livello «^».
                if stripped.startswith('Note') and not stripped.startswith('^') or (
                    in_note and not stripped.startswith('^')
                ):
                    in_note = True
                    last = entries[-1]
                    last.note = join_text(last.note, stripped) if last.note else stripped
                    continue
                in_note = False
                if re.fullmatch(r'[A-Z\-/ ]+', stripped):  # intestazioni delle colonne
                    continue
                if stripped == 'continua:':
                    after_continua = True
                    continue
                head, tokens = code_tokens(line)
                m = re.match(r'^(\s*)((?:\^\s)*)(.*)$', head)
                assert m
                indent, marks, body = m.group(1), m.group(2), m.group(3)
                level = marks.count('^')
                term = re.sub(r'[\s.]+$', '', body).strip()
                codes = ''
                if tokens:
                    slots = ['-'] * width
                    for off, tok in tokens:
                        i = min(range(width), key=lambda k: abs(offsets[k] - off))
                        assert slots[i] == '-' or tok == '-', (page, line)
                        if tok != '-':
                            slots[i] = tok
                    codes = ' '.join(slots)
                # Continua la voce di sopra una riga rientrata o, dopo «continua:», una riga senza
                # rientro che non comincia con la maiuscola: «(essenziale) (fluttuante) …» a pagina
                # 222, «ghiandolare) (parti molli)» a pagina 281.
                if level == 0 and (len(indent) >= 2 or not body[:1].isupper()) and pending is not None:
                    pending.text = join_text(pending.text, term)
                    if codes:
                        pending.text = f'{pending.text} {codes}'
                        pending = None
                    continue
                entry = Entry(level=level, text=term, page=page, table=table, repeat=after_continua)
                if after_continua and not (level == 0 or CONTINUED.search(term)):
                    entry.repeat = False
                    after_continua = False
                if codes:
                    entry.text = f'{term} {codes}'
                    pending = None
                else:
                    pending = entry
                entries.append(entry)
    return entries


def split_entry(text: str, table: str) -> tuple[str, str, str]:
    """Voce, codici e rimando di una voce stampata."""
    text = re.sub(r'\s+', ' ', text).strip()
    # A metà riga il segno «^» è un trattino: «Plica ^ V. neoplasia, ariepiglottica».
    text = re.sub(r'(?<=\s)\^(?=\s)', '-', text)
    text = re.sub(r'\s?\^', '-', text)  # attaccato: «SARS ^associato»
    codes = ''
    if table:
        width = len(TABLE_COLUMNS[table])
        m = re.search(r'((?:\s+(?:' + CODE + r'|-)){' + str(width) + r'})\s*$', text)
        if m:
            codes = m.group(1).strip()
            text = text[: m.start()].strip()
    else:
        m = TRAILING_CODES.search(text)
        if m:
            codes = re.sub(r'\[(\S+?)\]?(?=\s|$)', r'[\1]', re.sub(r'\s*\[\s*', ' [', m.group(1))).strip()
            text = text[: m.start()].strip()
            # Dopo «e», «o», «in» il primo codice è del testo: «classificabile in 132.0 e 132.1 132.3».
            parts = codes.split(' ')
            if CONNECTOR_END.search(text) and len(parts) > 1 and not parts[1].startswith('['):
                text = f'{text} {parts[0]}'
                codes = ' '.join(parts[1:])
    see = ''
    m = TRAILING_SEE.search(text)
    if m:
        see = (m.group(1) or m.group(2)).strip()
        text = text[: m.start()].strip()
    inner = INNER_SEE.findall(text)
    if inner:
        see = '; '.join([*(s.strip() for s in inner), *([see] if see else [])])
        text = INNER_SEE.sub('', text).strip()
    text = re.sub(r'\s*\.$', '', text) if table else text
    return text, codes, see


def build_rows(entries: list[Entry]) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    stack: list[dict[str, str]] = []
    for e in entries:
        term, codes, see = split_entry(CONTINUED.sub('', e.text), e.table)
        printed = term
        term = CORRECTIONS.get((e.page, term), term)
        level = min(e.level, len(stack))
        if e.repeat and level < len(stack):
            current = stack[level]
            if current['voce'] == term or term.startswith(current['voce']):
                continue
        del stack[level:]
        row = {
            'identificativo': f'{len(rows) + 1:05d}',
            'padre': stack[-1]['identificativo'] if stack else '',
            'livello': str(level),
            'voce': term,
            'codici': codes,
            'rimando': see,
            'nota': re.sub(r'\s+', ' ', e.note).strip(),
            'tabella': e.table,
            'pagina_pdf': str(e.page),
            'origine': 'corretto' if term != printed else 'come stampato',
        }
        rows.append(row)
        stack.append(row)
    return rows


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__.strip().split('\n\n')[1], file=sys.stderr)
        return 2
    pdf, out = argv[1], argv[2]
    entries = read_columns(pdf)
    # Le tabelle vanno al loro posto nell'ordine delle pagine.
    tables = read_tables(pdf)
    # Nella pagina 270 la tabella sta sotto le colonne, nella 222 sopra.
    merged = sorted(
        [*entries, *tables],
        key=lambda e: (e.page, bool(e.table) != (e.page == HYPERTENSION_PAGES[-1])),
    )
    rows = build_rows(merged)
    with open(out, 'w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), delimiter=';', lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
    print(f'{len(rows)} voci', file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
