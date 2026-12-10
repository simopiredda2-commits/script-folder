#!/usr/bin/env python3
"""Tabella dei dispositivi del modello avanzato per gli ausili per l'assorbenza (D458).

Legge la trascrizione della tabella della pagina 2 del modulo della Regione Piemonte, con i massimi
per classe della tabella 3 della D.G.R. 22-6627/2023
(`packages/regions/piemonte/data/moduli/assorbenza-dispositivi.csv`), misura sul PDF del modulo le
righe della colonna «Pezzi prescritti» e scrive nel modello `ausili-assorbenza-rsa` un campo e un
testo per riga. Il campo si vede solo con i giudizi in cui la tabella 3 ammette il dispositivo: il
medico di medicina generale non può prescrivere «articoli non previsti per la classe di gravità
dell'assistito» (D.G.R. 22-6627/2023, allegato 1, punto 5.2.2).

Uso, dalla radice del repository:

    python3 packages/regions/piemonte/scripts/assorbenza-dispositivi.py
    pnpm exec prettier --write apps/api/modelli/regions/piemonte/ausili-assorbenza-rsa.json

Vuole pdftoppm (poppler), come scripts/icd9cm-indice.py vuole pdftotext. Non scrive valori a mano:
le posizioni vengono dalle linee della tabella, i dispositivi dalla trascrizione.
"""

from __future__ import annotations

import csv
import glob
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
DATA = ROOT / "packages/regions/piemonte/data/moduli"
PDF = DATA / "Modello_prescrizione_ausili_assorbenza_RSA.pdf"
CSV = DATA / "assorbenza-dispositivi.csv"
MODEL = ROOT / "apps/api/modelli/regions/piemonte/ausili-assorbenza-rsa.json"

PAGE = 2
DPI = 288
PX = DPI / 72  # pixel per punto
# Il numero si scrive in Helvetica a 8 punti, perché le righe sono alte poco più di 9 punti; le
# cifre sono alte 0,72 volte la misura, e la linea di base sta a metà riga.
SIZE = 8
DIGITS = 0.72 * SIZE
# I giudizi del modello e la colonna della tabella 3 che li riguarda. I pazienti solo fecali, i
# cateterizzati e gli entero-urostomizzati hanno la «classe di gravità specifica» del modulo, che la
# D.G.R. (punto 4.2) chiama incontinenza solo fecale, «comprendendo anche i pazienti con catetere a
# dimora e gli urostomizzati». La colonna dei mielolesi è dello specialista.
COLUMNS = {
    "Lieve": "lieve",
    "Media": "media",
    "Grave": "grave",
    "Gravissima": "gravissima",
    "Cateterizzato": "fecale",
    "Incontinenza solo fecale": "fecale",
    "Entero-urostomizzato": "fecale",
}
LEVELS = {"Leggera", "Media", "Grave", "Gravissima"}
PREFIX = "pezzi_"


def fail(msg: str) -> None:
    sys.exit(f"assorbenza-dispositivi: {msg}")


def render() -> tuple[int, int, bytes]:
    """La pagina in grigi, come PGM: larghezza, altezza e pixel (0 nero, 255 bianco)."""
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(
            ["pdftoppm", "-f", str(PAGE), "-l", str(PAGE), "-r", str(DPI), "-gray", str(PDF), f"{tmp}/p"],
            check=True,
        )
        [path] = glob.glob(f"{tmp}/p-*.pgm")
        raw = Path(path).read_bytes()
    m = re.match(rb"P5\s+(\d+)\s+(\d+)\s+255\s", raw)
    if not m:
        fail("pdftoppm non ha scritto un PGM")
    w, h = int(m.group(1)), int(m.group(2))
    return w, h, raw[m.end() : m.end() + w * h]


def runs(flags: list[bool]) -> list[tuple[int, int]]:
    """I tratti consecutivi veri: (primo, ultimo)."""
    out: list[tuple[int, int]] = []
    for i, f in enumerate(flags):
        if not f:
            continue
        if out and out[-1][1] == i - 1:
            out[-1] = (out[-1][0], i)
        else:
            out.append((i, i))
    return out


def measure() -> tuple[float, float, list[tuple[float, float]]]:
    """La colonna «Pezzi prescritti» (sinistra e destra) e le righe (alto e basso), in punti PDF."""
    w, h, px = render()
    dark = lambda x, y: px[y * w + x] < 128  # noqa: E731
    # Le linee verticali della tabella: le sole colonne di pixel scure per buona parte della pagina.
    vertical = runs([sum(dark(x, y) for y in range(0, h, 2)) > h * 0.2 for x in range(w)])
    if len(vertical) != 7:
        fail(f"attese 7 linee verticali nella tabella, trovate {len(vertical)}")
    centre = lambda r: (r[0] + r[1]) / 2  # noqa: E731
    left, right = centre(vertical[4]), centre(vertical[5])
    inner = range(int(left) + 6, int(right) - 6)
    # Le linee orizzontali dentro la colonna: l'intestazione è un riquadro pieno, poi una linea sottile
    # sotto ogni riga.
    lines = runs([all(dark(x, y) for x in inner) for y in range(h)])
    thin = [r for r in lines if r[1] - r[0] <= 8]
    header = [r for r in lines if r[1] - r[0] > 8]
    if not header or not thin or header[-1][1] > thin[0][0]:
        fail("non trovo l'intestazione della colonna sopra le righe")
    tops = [header[-1][1]] + [centre(r) for r in thin]
    rows = [((h - a) / PX, (h - b) / PX) for a, b in zip(tops, tops[1:])]
    return left / PX, right / PX, rows


def label(row: dict[str, str]) -> str:
    level = row["livello"]
    parts = [f"livello {level}" if level in LEVELS else level, row["formato"]]
    return f"{', '.join(p for p in parts if p)} ({row['codice_iso']})"


def main() -> None:
    model = json.loads(MODEL.read_text(encoding="utf-8"))
    form = model["officialForm"]
    if hashlib.sha256(PDF.read_bytes()).hexdigest() != form["sha256"]:
        fail("il PDF del modulo non ha l'impronta del modello")
    with CSV.open(encoding="utf-8", newline="") as f:
        table = list(csv.DictReader(f, delimiter=";"))
    left, right, rows = measure()
    if len(rows) != len(table):
        fail(f"{len(rows)} righe nella colonna dei pezzi, {len(table)} nella trascrizione")
    judgements = next(x for x in model["fields"] if x["key"] == "giudizio")["options"]
    if set(COLUMNS) != set(judgements):
        fail("i giudizi del modello non sono quelli della tabella 3")

    fields, texts, noted = [], [], set()
    for row, (top, bottom) in zip(table, rows):
        key = PREFIX + row["codice_iso"].replace(".", "_")
        maxima = {c: row[c] for c in set(COLUMNS.values())}
        if all(v == "" for v in maxima.values()):
            # I prodotti per bambini: la tabella 3 non dà massimi per classe, solo la nota.
            values = list(judgements)
        else:
            values = [j for j in judgements if maxima[COLUMNS[j]] not in ("", "0")]
        field = {
            "key": key,
            "label": label(row),
            "type": "numero",
            "required": False,
            "max": 3,
            "group": f"{row['descrizione']}: pezzi prescritti",
            "onlyWhen": {"field": "giudizio", "values": values},
        }
        if row["nota"] and row["descrizione"] not in noted:
            noted.add(row["descrizione"])
            field["help"] = f"Tabella 3 della D.G.R. 22-6627/2023: «{row['nota']}»."
        fields.append(field)
        baseline = bottom + (top - bottom - DIGITS) / 2
        texts.append(
            {
                "label": f"Pezzi prescritti, {row['codice_iso']}",
                "spots": [
                    {
                        "page": PAGE,
                        "x": round(left + 3, 1),
                        "y": round(baseline, 1),
                        "width": round(right - left - 6, 1),
                        "size": SIZE,
                    }
                ],
                "value": f"{{{{campo.{key}}}}}",
                "optional": True,
            }
        )

    model["fields"] = [x for x in model["fields"] if not x["key"].startswith(PREFIX)] + fields
    form["texts"] = [x for x in form["texts"] if not x["value"].startswith("{{campo." + PREFIX)] + texts
    MODEL.write_text(json.dumps(model, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(fields)} righe: colonna da {left:.1f} a {right:.1f} punti, righe da {rows[0][0]:.1f} a {rows[-1][1]:.1f}")


if __name__ == "__main__":
    main()
