"""Dati d'esempio del pacchetto del Piemonte (D303): le pagine e i PDF di prova del sito d'esempio
(sito/regions/piemonte/) e le trascrizioni d'esempio (trascrizioni/, qui accanto). Lo lancia
fixtures/banche-dati/genera.py con i suoi strumenti; da solo non fa niente.

Che cosa è vero e che cosa è inventato (docs/provenienze.md):
- DPC: la riga di DULAGLUTIDE è quella dell'elenco «Farmaci PHT - oggetto di DPC» della Regione
  Piemonte aggiornato al 9/7/2026; il PDF del sito d'esempio è un estratto di prova scritto qui.
- AIR: le righe vere della trascrizione del pacchetto (packages/regions/piemonte/data).
- Tutto il resto (catalogo delle prestazioni, esenzioni e prestazioni associate) è inventato.
"""

import hashlib
from pathlib import Path

QUI = Path(__file__).resolve().parent
TRASCRIZIONI = QUI / "trascrizioni"


def genera(s) -> None:
    sito = s.SITO / "regions" / "piemonte"
    pdf = {
        "farmaci_pht_dpc.pdf": s.pdf_di_prova(
            "Farmaci PHT - oggetto di DPC (estratto di prova)",
            "Regione Piemonte, ultimo aggiornamento 9 luglio 2026",
            "PRINCIPIO ATTIVO | ATC | NOTA AIFA | PRESCRIZIONE CON PT/SCHEDA",
            "DULAGLUTIDE (14) | A10BJ05 | 100 | PT elettronico - Sistema TS",
        ),
        "catalogo_prova_allegato_c.pdf": s.pdf_di_prova("Catalogo di prova delle prestazioni"),
        "esenzioni_prestazioni_prova.pdf": s.pdf_di_prova("Esenzioni e prestazioni di prova"),
    }
    s.scrivi(sito / "dpc.html", s.pagina_con_link("DPC di prova", "/regions/piemonte/media/57684/download"))
    s.scrivi(sito / "media" / "57684" / "download.pdf", pdf["farmaci_pht_dpc.pdf"])
    s.scrivi(sito / "catalogo.html", s.pagina_con_link(
        "Catalogo di prova", "/regions/piemonte/attach/catalogo_prova_allegato_c.pdf"))
    s.scrivi(sito / "attach" / "catalogo_prova_allegato_c.pdf", pdf["catalogo_prova_allegato_c.pdf"])
    s.scrivi(sito / "esenzioni_prestazioni_prova.pdf", pdf["esenzioni_prestazioni_prova.pdf"])
    impronte = {k: hashlib.sha256(v).hexdigest() for k, v in pdf.items()}

    s.trascrizione("piemonte_dpc/farmaci_pht_dpc", [
        "principio_attivo;atc;nota_aifa;piano_terapeutico",
        "DULAGLUTIDE;A10BJ05;100;sì",
    ], {"tipo": "farmaci_dpc", "fonte": "piemonte_dpc", "chiave": "farmaci_pht_dpc.pdf",
        "sha256_origine": impronte["farmaci_pht_dpc.pdf"],
        "atto": "Farmaci PHT - oggetto di DPC, aggiornamento del 9/7/2026, estratto di prova",
        "in_vigore_dal": "2026-07-09",
        "nota": ("Riga dell'elenco della Regione Piemonte letto il 18/11/2026 (PDF di 13 pagine, SHA-256 "
                 "8c7d006876a2b953cf09dd4738a1f7198cdc87d7b392eb55a05512c60d9e1fed): «DULAGLUTIDE (14)», "
                 "A10BJ05, nota 100, «PT elettronico - Sistema TS», qui «sì». La nota (14) dell'elenco "
                 "riguarda le associazioni con gli SGLT2i.")}, TRASCRIZIONI)
    s.trascrizione("piemonte_catalogo/catalogo-precedente", [
        "codice_regionale;codice_nomenclatore;descrizione;branca;tariffa;note;ciclo;sedute",
        "89.7;89.7;Visita di prova (catalogo precedente);Branca di prova;;;;",
    ], {"tipo": "prestazioni", "serie": "catalogo-piemonte", "fonte": None, "chiave": None,
        "sha256_origine": None, "atto": "Catalogo di prova precedente", "in_vigore_dal": "2024-12-30"},
        TRASCRIZIONI)
    s.trascrizione("piemonte_catalogo/catalogo_prova_allegato_c", [
        "codice_regionale;codice_nomenclatore;descrizione;branca;tariffa;note;ciclo;sedute",
        "89.7;89.7;Visita di prova;Branca di prova;20,66;;;",
        "PROVA.02;;Esame di prova;Laboratorio di prova;;Nota di prova;;",
    ], {"tipo": "prestazioni", "serie": "catalogo-piemonte", "fonte": "piemonte_catalogo",
        "chiave": "catalogo_prova_allegato_c.pdf", "sha256_origine": impronte["catalogo_prova_allegato_c.pdf"],
        "atto": "Catalogo di prova delle prestazioni", "in_vigore_dal": "2026-10-30"}, TRASCRIZIONI)
    s.trascrizione("piemonte_esenzioni_prestazioni/esenzioni_prestazioni_prova", [
        "esenzione;prestazione",
        "T01;89.7",
    ], {"tipo": "esenzioni_prestazioni", "fonte": "piemonte_esenzioni_prestazioni",
        "chiave": "esenzioni_prestazioni_prova.pdf", "sha256_origine": impronte["esenzioni_prestazioni_prova.pdf"],
        "atto": "Esenzioni e prestazioni di prova", "in_vigore_dal": "2026-01-01"}, TRASCRIZIONI)
    s.trascrizione_ppip("air-piemonte-2024", "piemonte-prestazioni-aggiuntive",
                        s.RADICE / "packages" / "regions" / "piemonte" / "data" / "trascrizioni" / "ppip",
                        TRASCRIZIONI)
