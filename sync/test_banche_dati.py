#!/usr/bin/env python3
"""Prove di banche_dati su un server finto in locale. Uso: python3 -m unittest -v test_banche_dati"""
import datetime as dt
import html
import http.server
import io
import json
import shutil
import tempfile
import threading
import unittest
import urllib.parse
import zipfile
from pathlib import Path

import banche_dati as ps

PERCORSI: dict[str, dict] = {}


class Finto(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        # prima l'indirizzo con la query (le pagine che danno un file diverso per ogni query), poi il percorso
        r = (PERCORSI.get(f"{u.path}?{u.query}") if u.query else None) or PERCORSI.get(u.path)
        if r is None:
            self.send_response(404)
            self.end_headers()
            self.wfile.write(b"non trovato")
            return
        etag = r.get("etag")
        if etag and self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.end_headers()
            return
        corpo = r["corpo"]
        self.send_response(r.get("stato", 200))
        for k, v in r.get("intestazioni", {}).items():
            self.send_header(k, v)
        if etag:
            self.send_header("ETag", etag)
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def log_message(self, *args):
        pass


def csv_righe(n, data="15/6/2026"):
    righe = [f"Principio attivo;AIC;X=in lista di trasparenza Aifa {data}"]
    righe += [f"Farmaco {i};{100000000 + i:09d};X" for i in range(n)]
    return ("\n".join(righe) + "\n").encode("cp1252")


def xlsx_finto():
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("xl/workbook.xml", "<workbook/>")
    return b.getvalue()


def pagina(*link):
    return ("<html><body>" + "".join(f'<a href="{h}">{t}</a>' for h, t in link) + "</body></html>").encode()


def sezione_bur(numero, *atti):
    """Una sezione o un supplemento del numero corrente del Bollettino della regione, come sul suo sito il
    3/12/2026: in Windows-1252 senza dichiararlo, le direzioni come ancore senza chiusura, l'atto come
    link con il codice e il numero, il titolo dopo il link."""
    righe = [f"<HTML>\n<HEAD>\n<TITLE>BU n. {numero}</TITLE>\n</HEAD>\n<BODY BGCOLOR=\"#ffffff\">",
             "<P><a href=\"../index.htm\">Torna all'indice del numero corrente</a></P>",
             f"<CENTER><div class=\"titolone\"> Bollettino Ufficiale n. {numero}<br><br>Indice Sistematico</div></CENTER>",
             "<a name=\"A1400B_-_SANITA'\"><b>A1400B - SANITA'</b><br><br>"]
    righe += [f"<A HREF =\"{href}\">{codice}</A>\n<P>{titolo}</P>\n" for href, codice, titolo in atti]
    return ("\n".join(righe) + "\n</BODY>\n</HTML>\n").encode("cp1252")


class ProvaChiavi(unittest.TestCase):
    def test_date_tolte(self):
        casi = {
            "Classe-A_per_principio-attivo_30-6-2026.csv": "Classe-A_per_principio-attivo.csv",
            "lista_farmaci_valutati_inserimento_classe_Cnn_06.11.2026.csv": "lista_farmaci_valutati_inserimento_classe_Cnn.csv",
            "Strutture_registri_regioni_2026-06-26.csv": "Strutture_registri_regioni.csv",
            "Liste_sostanze_attive_settembre_2022.csv": "Liste_sostanze_attive.csv",
            "Lista-farmaci-orfani-2025.csv": "Lista-farmaci-orfani.csv",
            # la data dopo «l648» (legge 648/1996): si toglie la data, non le cifre della legge (D326)
            "elenco-farmaci-MR-l648_25.11.2026.csv": "elenco-farmaci-MR-l648.csv",
            "Farmaci_PHT_DPC_9_luglio_2026.pdf": "Farmaci_PHT_DPC.pdf",
            "3.ELENCO_SISTEMATICO_ICD-10-IM_V.GAMMA_2.1_VALIDITA_DA_16022026.xlsx":
                "3.ELENCO_SISTEMATICO_ICD-10-IM_V.GAMMA_2.1_VALIDITA_DA.xlsx",
            "confezioni_fornitura.csv": "confezioni_fornitura.csv",
        }
        for nome, atteso in casi.items():
            self.assertEqual(ps.chiave_dataset(nome), atteso, nome)

    def test_cartella_numerica(self):
        nome, cartella = ps.nome_da_url("https://x.it/documents/20142/825643/Lista_farmaci_equivalenti.csv/ab-12?t=1")
        self.assertEqual((nome, cartella), ("Lista_farmaci_equivalenti.csv", "825643"))
        self.assertEqual(ps.nome_da_url("https://x.it/web/media/57684/download"), (None, None))

    def test_intestazione_con_data_non_cambia(self):
        a = {"intestazione": ["AIC", "X=in lista di trasparenza Aifa 15/6/2026"], "righe": 100}
        b = {"intestazione": ["AIC", "X=in lista di trasparenza Aifa 15/7/2026"], "righe": 104, "righe_irregolari": 0}
        self.assertEqual(ps.confronta(a, b, 0.2, ".csv"), ([], False))


class ProvaGiri(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Finto)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def setUp(self):
        self.cartella = Path(tempfile.mkdtemp())
        self.dest = self.cartella / "dati"
        self.fonti = self.cartella / "fonti.json"
        self.fonti.write_text(json.dumps({"fonti": [
            {"id": "t_pagina", "ente": "Prova", "titolo": "Pagina", "tipo": "pagina",
             "url": self.base + "/lista.html", "filtro": r"\.csv(?:$|[/?#])|/media/\d+/download"},
            {"id": "t_file", "ente": "Prova", "titolo": "File", "tipo": "file",
             "url": self.base + "/istat/Elenco-comuni-italiani.xlsx"},
            {"id": "t_osserva", "ente": "Prova", "titolo": "Bollettino", "tipo": "osserva",
             "url": self.base + "/bur.html", "parole": ["catalogo regionale", "esenzion"]},
        ]}), "utf-8")
        PERCORSI.clear()

    def tearDown(self):
        shutil.rmtree(self.cartella)

    def giro(self, *extra):
        return ps.main(["--dest", str(self.dest), "--fonti", str(self.fonti), "--pausa", "0", "--timeout", "5", *extra])

    def corrente(self, chiave):
        return (self.dest / "correnti" / "t_pagina" / chiave).read_bytes()

    def test_ciclo_completo(self):
        PERCORSI.update({
            "/lista.html": {"corpo": pagina(
                ("files/Classe-A_30-6-2026.csv", "Download"),
                ("/documents/20142/825643/Lista_farmaci_equivalenti.csv/ab-12?t=1", "Download"),
                ("/web/media/57684/download", "Farmaci PHT DPC"),
                ("/files/rotto.csv", "Download"),
                ("/files/manca.csv", "Download"),
                ("/info.html", "Chi siamo"))},
            "/files/Classe-A_30-6-2026.csv": {"corpo": csv_righe(100), "etag": '"a1"'},
            "/documents/20142/825643/Lista_farmaci_equivalenti.csv/ab-12": {"corpo": csv_righe(100)},
            "/web/media/57684/download": {"corpo": b"%PDF-1.7 finto",
                                          "intestazioni": {"Content-Disposition": 'attachment; filename="Farmaci_PHT_DPC_9_luglio_2026.pdf"'}},
            "/files/rotto.csv": {"corpo": b"<!DOCTYPE html><html>errore</html>"},
            "/istat/Elenco-comuni-italiani.xlsx": {"corpo": xlsx_finto()},
            "/bur.html": {"corpo": pagina(("/a1.pdf", "D.D. 710 Catalogo regionale delle prestazioni"))},
        })
        # 1) primo giro: tutto nuovo, due errori (pagina web al posto del CSV, 404)
        self.assertEqual(self.giro(), 1)
        stato = json.loads((self.dest / "stato.json").read_text())["file"]
        self.assertIn("t_pagina/Classe-A.csv", stato)
        self.assertIn("t_pagina/825643_Lista_farmaci_equivalenti.csv", stato)
        self.assertIn("t_pagina/Farmaci_PHT_DPC.pdf", stato)
        self.assertIn("t_file/Elenco-comuni-italiani.xlsx", stato)
        self.assertEqual(stato["t_pagina/Classe-A.csv"]["righe"], 100)
        self.assertTrue((self.dest / "ultimo-rapporto.md").exists())
        # lo stesso rapporto in JSON, per il programma che importa
        rj = json.loads((self.dest / "ultimo-rapporto.json").read_text())
        self.assertEqual(rj["fonti"], ["t_pagina", "t_file", "t_osserva"])
        self.assertLessEqual(rj["iniziato_il"], rj["finito_il"])
        esiti = {(r["fonte"], r["nome"]): r["esito"] for r in rj["righe"]}
        self.assertEqual(esiti[("t_pagina", "Classe-A.csv")], "nuovo")
        self.assertEqual(esiti[("t_pagina", "rotto.csv")], "errore")
        self.assertEqual(len(list((self.dest / "rapporti").glob("*.json"))), 1)
        registro = (self.dest / "registro.jsonl").read_text().splitlines()
        self.assertTrue(any('"esito": "errore"' in r and "pagina web" in r for r in registro))

        # 2) secondo giro senza cambiamenti (tolti i link rotti): tutto invariato, niente archiviato di nuovo
        PERCORSI["/lista.html"]["corpo"] = pagina(
            ("files/Classe-A_30-6-2026.csv", "Download"),
            ("/documents/20142/825643/Lista_farmaci_equivalenti.csv/ab-12?t=1", "Download"),
            ("/web/media/57684/download", "Farmaci PHT DPC"))
        prima = sorted(p.name for p in (self.dest / "archivio").rglob("*") if p.is_file())
        self.assertEqual(self.giro(), 0)
        dopo = sorted(p.name for p in (self.dest / "archivio").rglob("*") if p.is_file())
        self.assertEqual(prima, dopo)
        rj = json.loads((self.dest / "ultimo-rapporto.json").read_text())
        self.assertTrue(all(r["esito"] in ("invariato", "registrato") for r in rj["righe"]), rj["righe"])
        # ogni file controllato in questo giro, anche quelli fermi (304 compreso), ha l'ora del controllo
        stato = json.loads((self.dest / "stato.json").read_text())["file"]
        for k in ("t_pagina/Classe-A.csv", "t_pagina/825643_Lista_farmaci_equivalenti.csv", "t_file/Elenco-comuni-italiani.xlsx"):
            self.assertGreaterEqual(stato[k]["controllato_il"], rj["iniziato_il"], k)

        # 3) nuova pubblicazione: Classe A con nuovo nome e +5% righe (va in uso);
        #    lista equivalenti +70% righe (resta da verificare, in uso la vecchia)
        PERCORSI["/lista.html"]["corpo"] = pagina(
            ("files/Classe-A_31-12-2026.csv", "Download"),
            ("/documents/20142/825643/Lista_farmaci_equivalenti.csv/ab-12?t=2", "Download"),
            ("/web/media/57684/download", "Farmaci PHT DPC"))
        PERCORSI["/files/Classe-A_31-12-2026.csv"] = {"corpo": csv_righe(105, "15/12/2026")}
        PERCORSI["/documents/20142/825643/Lista_farmaci_equivalenti.csv/ab-12"] = {"corpo": csv_righe(170)}
        giro_prima = json.loads((self.dest / "ultimo-rapporto.json").read_text())["giro"]
        self.assertEqual(self.giro(), 2)
        self.assertEqual(self.corrente("Classe-A.csv"), csv_righe(105, "15/12/2026"))
        self.assertEqual(self.corrente("825643_Lista_farmaci_equivalenti.csv"), csv_righe(100))
        stato = json.loads((self.dest / "stato.json").read_text())["file"]
        self.assertIsNotNone(stato["t_pagina/825643_Lista_farmaci_equivalenti.csv"].get("in_attesa"))
        # la fonte è stata controllata anche se la versione nuova aspetta la verifica
        rj = json.loads((self.dest / "ultimo-rapporto.json").read_text())
        self.assertGreaterEqual(stato["t_pagina/825643_Lista_farmaci_equivalenti.csv"]["controllato_il"], rj["iniziato_il"])
        self.assertNotEqual(rj["giro"], giro_prima)
        rapporto = (self.dest / "ultimo-rapporto.md").read_text()
        self.assertIn("oltre la soglia", rapporto)

        # 4) dopo il controllo a mano, si accetta la nuova lista
        self.assertEqual(self.giro("--accetta", "t_pagina/825643_Lista_farmaci_equivalenti.csv"), 0)
        self.assertEqual(self.corrente("825643_Lista_farmaci_equivalenti.csv"), csv_righe(170))

        # 5) il PDF sparisce dalla pagina: segnalato, la versione in uso resta
        PERCORSI["/lista.html"]["corpo"] = pagina(
            ("files/Classe-A_31-12-2026.csv", "Download"),
            ("/documents/20142/825643/Lista_farmaci_equivalenti.csv/ab-12?t=2", "Download"))
        PERCORSI["/bur.html"]["corpo"] = pagina(
            ("/a1.pdf", "D.D. 710 Catalogo regionale delle prestazioni"),
            ("/a2.pdf", "Nuove esenzioni per patologia"))
        self.assertEqual(self.giro(), 2)
        rapporto = (self.dest / "ultimo-rapporto.md").read_text()
        self.assertIn("non è più nella pagina", rapporto)
        self.assertIn("Nuove esenzioni per patologia", rapporto)
        self.assertTrue((self.dest / "correnti" / "t_pagina" / "Farmaci_PHT_DPC.pdf").exists())

    def test_pagina_senza_file(self):
        PERCORSI.update({
            "/lista.html": {"corpo": pagina(("/info.html", "Chi siamo"))},
            "/istat/Elenco-comuni-italiani.xlsx": {"corpo": b"PK\x03\x04 non e' un vero zip"},
            "/bur.html": {"corpo": pagina()},
        })
        self.assertEqual(self.giro(), 1)
        rapporto = (self.dest / "ultimo-rapporto.md").read_text()
        self.assertIn("nessun file trovato", rapporto)
        self.assertIn("non è un archivio ZIP/XLSX valido", rapporto)
        # il primo atto che compare dopo un primo giro vuoto va segnalato, non assorbito come punto di partenza
        PERCORSI["/bur.html"]["corpo"] = pagina(("/a3.pdf", "Aggiornamento del catalogo regionale"))
        self.giro()
        self.assertIn("nuovo: Aggiornamento del catalogo regionale", (self.dest / "ultimo-rapporto.md").read_text())

    def test_osserva_titoli_cambiati_e_link_spariti(self):
        # un elenco (le note AIFA) segnala anche i titoli cambiati e i link usciti dalla pagina;
        # un bollettino segnala i titoli cambiati ma non gli atti che escono (escono ogni giorno)
        self.fonti.write_text(json.dumps({"fonti": [
            {"id": "t_elenco", "ente": "Prova", "titolo": "Elenco", "tipo": "osserva",
             "url": self.base + "/elenco.html", "parole": ["/nota-"], "segnala_spariti": True},
            {"id": "t_bollettino", "ente": "Prova", "titolo": "Bollettino", "tipo": "osserva",
             "url": self.base + "/bur.html", "parole": ["catalogo"]},
        ]}), "utf-8")

        def note(*voci):
            return pagina(("/chi-siamo", "Chi siamo"), *voci)

        def rapporto():
            rj = json.loads((self.dest / "ultimo-rapporto.json").read_text())
            return {r["fonte"]: (r["esito"], r["note"]) for r in rj["righe"]}

        PERCORSI.update({
            "/elenco.html": {"corpo": note(("/nota-01", "Nota 01"), ("/nota-13", "Nota 13"))},
            "/bur.html": {"corpo": pagina(("/a1.pdf", "Catalogo regionale"), ("/a2.pdf", "Catalogo: rettifica"))},
        })
        self.assertEqual(self.giro(), 0)
        self.assertEqual(rapporto()["t_elenco"], ("registrato", ["2 atti registrati come punto di partenza"]))
        self.assertEqual(self.giro(), 0)
        self.assertEqual(rapporto()["t_elenco"][0], "invariato")

        # una nota diventa «abolita», un'altra esce dall'elenco, una è nuova; nel bollettino un atto esce
        PERCORSI["/elenco.html"]["corpo"] = note(("/nota-01", "Nota 01 - abolita"), ("/nota-n01", "Nota N01"))
        PERCORSI["/bur.html"]["corpo"] = pagina(("/a1.pdf", "Catalogo regionale (testo coordinato)"))
        self.assertEqual(self.giro(), 2)
        esiti = rapporto()
        base = self.base
        self.assertEqual(esiti["t_elenco"], ("da_verificare", [
            f"nuovo: Nota N01 — {base}/nota-n01",
            f"cambiato: «Nota 01» → «Nota 01 - abolita» — {base}/nota-01",
            f"non è più nella pagina: Nota 13 — {base}/nota-13",
        ]))
        self.assertEqual(esiti["t_bollettino"], ("da_verificare", [
            f"cambiato: «Catalogo regionale» → «Catalogo regionale (testo coordinato)» — {base}/a1.pdf",
        ]))
        osservati = json.loads((self.dest / "osservati.json").read_text())
        self.assertEqual(osservati["t_elenco"]["link"][f"{base}/nota-01"]["titolo"], "Nota 01 - abolita")
        self.assertIn("cambiato_il", osservati["t_elenco"]["link"][f"{base}/nota-01"])
        self.assertIn("sparito_il", osservati["t_elenco"]["link"][f"{base}/nota-13"])

        # ogni cambiamento si segnala una volta sola
        self.assertEqual(self.giro(), 0)
        self.assertEqual({k: v[0] for k, v in rapporto().items()},
                         {"t_elenco": "invariato", "t_bollettino": "invariato"})

        # la nota uscita torna nell'elenco
        PERCORSI["/elenco.html"]["corpo"] = note(
            ("/nota-01", "Nota 01 - abolita"), ("/nota-13", "Nota 13"), ("/nota-n01", "Nota N01"))
        self.assertEqual(self.giro(), 2)
        self.assertEqual(rapporto()["t_elenco"], ("da_verificare", [f"di nuovo nella pagina: Nota 13 — {base}/nota-13"]))
        osservati = json.loads((self.dest / "osservati.json").read_text())
        self.assertNotIn("sparito_il", osservati["t_elenco"]["link"][f"{base}/nota-13"])

    def test_bollettino_regionale(self):
        # La fonte vera del pacchetto della regione che legge il suo Bollettino con il titolo dopo il link,
        # con il sito finto al posto di quello della Regione: l'indice del numero corrente porta alla sezione
        # degli atti e ai supplementi (le delibere della Giunta escono nel supplemento 2). Due atti veri del
        # n. 44 del 5/11/2026 e atti inventati senza le parole cercate.
        fonti = [f for f in ps.carica_fonti(ps.fonti_predefinite()) if f.get("titolo_dopo_il_link")]
        self.assertEqual(len(fonti), 1, "una fonte sola in questo formato: con un'altra la prova va estesa")
        fonte = fonti[0]
        sito = fonte["url"][: fonte["url"].index("/", fonte["url"].index("//") + 2)]  # schema e host
        fonte = {**fonte, "url": self.base + fonte["url"][len(sito):]}
        self.fonti.write_text(json.dumps({"fonti": [fonte]}), "utf-8")
        # l'anno di oggi e quello dopo: la prova non dipende dalla mezzanotte del 31 dicembre
        anni = [dt.date.today().year + i for i in (0, 1)]

        def numero(siste, suppo1, suppo2):
            for anno in anni:
                cartella = f"/governo/bollettino/abbonati/{anno}/corrente"
                PERCORSI[f"{cartella}/index.htm"] = {"corpo": pagina(
                    ("/governo/bollettino/index.htm", "Bollettino corrente"),
                    ("/governo/bollettino/archivio/2025.htm", "2025"),
                    ("siste/index.htm", "Indice sistematico"),
                    ("suppo1/index.htm", "Supplemento ordinario n. 1"),
                    ("suppo2/index.htm", "Supplemento ordinario n. 2"))}
                for nome, corpo in (("siste", siste), ("suppo1", suppo1), ("suppo2", suppo2)):
                    PERCORSI[f"{cartella}/{nome}/index.htm"] = {"corpo": corpo}

        def indirizzi(sezione, file):
            return {f"{self.base}/governo/bollettino/abbonati/{a}/corrente/{sezione}/{file}" for a in anni}

        def righe():
            rj = json.loads((self.dest / "ultimo-rapporto.json").read_text())
            return [(r["nome"], r["esito"], r["note"]) for r in rj["righe"] if r["fonte"] == fonte["id"]]

        dd710 = ("Codice XST036 D.D. 30 Ottobre 2026, n. 710",
                 "Decreto del Ministro della salute 7 agosto 2026 sulle tariffe di assistenza specialistica "
                 "ambulatoriale. Decreto del Ministro della salute 3 agosto 2026. DPCM 7 agosto 2026 di "
                 "aggiornamento dei livelli essenziali di assistenza. Aggiornamento del nomenclatore tariffario "
                 "regionale, delle esenzioni e delle condizioni di erogabilità.")
        dgr = ("D.G.R. 2 Novembre 2026, n. 40-3255",
               "Recepimento del Decreto del Ministro della salute 7 agosto 2026 sulle tariffe di assistenza "
               "specialistica ambulatoriale, del Decreto del Ministro della salute 3 agosto 2026 e del DPCM 7 "
               "agosto 2026 di aggiornamento dei livelli essenziali di assistenza. Aggiornamento del nomenclatore "
               "tariffario regionale, delle esenzioni e delle condizioni di erogabilità. Modifica ed integrazione "
               "della D.G.R. 12..")
        numero(
            sezione_bur(44, ("00000074.htm", dd710[0].replace(" D.D.", "<BR>D.D."), dd710[1]),
                        ("00000075.htm", "Codice XST900<BR>D.D. 2 Novembre 2026, n. 900",
                         "Atto inventato: graduatoria di un bando per la formazione.")),
            sezione_bur(44, ("00000001.htm", "Deliberazione del Consiglio regionale 28 Ottobre 2026, n. 900",
                             "Atto inventato: rendiconto dell'esercizio.")),
            sezione_bur(44, ("00000038.htm", "D.G.R. 2 Novembre 2026, n. 39-9000",
                             "Atto inventato: contributi alle manifestazioni sportive."),
                        ("00000039.htm", dgr[0], dgr[1])))
        self.assertEqual(self.giro(), 0)
        self.assertEqual([r[1:] for r in righe()], [("registrato", ["2 atti registrati come punto di partenza"])])
        # un atto si riconosce dal titolo, compreso il testo dopo il link; la pagina senza la codifica
        # dichiarata si legge in Windows-1252 («erogabilità», non un carattere sostituito)
        link = json.loads((self.dest / "osservati.json").read_text())[fonte["id"]]["link"]
        self.assertEqual(sorted(link), sorted(" ".join(a) for a in (dd710, dgr)))
        self.assertIn(link[" ".join(dd710)]["indirizzo"], indirizzi("siste", "00000074.htm"))
        self.assertIn(link[" ".join(dgr)]["indirizzo"], indirizzi("suppo2", "00000039.htm"))

        # Il numero dopo: gli stessi indirizzi passano ad altri atti. Un atto nuovo con le parole cercate allo
        # stesso indirizzo della D.D. 710 è nuovo, non un titolo cambiato; gli atti del numero prima non si
        # segnalano come usciti.
        nuovo = ("Codice XST901 D.D. 1 Dicembre 2026, n. 901",
                 "Atto inventato: rettifica del catalogo regionale delle prestazioni di specialistica ambulatoriale.")
        numero(
            sezione_bur(45, ("00000074.htm", nuovo[0].replace(" D.D.", "<BR>D.D."), nuovo[1]),
                        ("00000075.htm", "Codice XST902<BR>D.D. 1 Dicembre 2026, n. 902",
                         "Atto inventato: graduatoria di un bando per la formazione.")),
            sezione_bur(45),
            sezione_bur(45, ("00000039.htm", "D.G.R. 30 Novembre 2026, n. 1-9001",
                             "Atto inventato: contributi alle manifestazioni sportive.")))
        self.assertEqual(self.giro(), 2)
        (nome, esito, note), = righe()
        self.assertEqual(esito, "da_verificare")
        self.assertEqual(len(note), 1)
        self.assertIn(note[0], {f"nuovo: {' '.join(nuovo)} — {u}" for u in indirizzi("siste", "00000074.htm")})
        self.assertEqual(self.giro(), 0)
        self.assertEqual([r[1:] for r in righe()], [("invariato", [])])

        # un supplemento che non si legge è un errore, gli altri si leggono lo stesso
        for anno in anni:
            del PERCORSI[f"/governo/bollettino/abbonati/{anno}/corrente/suppo2/index.htm"]
        self.assertEqual(self.giro(), 1)
        (mancato, esito, note), (_, esito_indice, _) = righe()
        self.assertIn(mancato, indirizzi("suppo2", "index.htm"))
        self.assertEqual((esito, note), ("errore", ["pagina non raggiungibile: il server ha risposto 404 (Not Found)"]))
        self.assertEqual(esito_indice, "invariato")

    def test_bollettino_a_gennaio_legge_il_numero_corrente_dell_anno_prima(self):
        rete = ps.Rete("prova", 5, 0)
        PERCORSI["/bur/2026/corrente/index.htm"] = {"corpo": pagina(("siste/index.htm", "Indice sistematico"))}
        fonte = {"id": "t_bur", "tipo": "osserva", "url": self.base + "/bur/{anno}/corrente/index.htm", "parole": ["x"]}
        _, finale, url, nota = ps.leggi_pagina_fonte(rete, fonte, "2026-12-03")
        self.assertEqual((url, nota), (self.base + "/bur/2026/corrente/index.htm", None))
        # il primo numero dell'anno non è ancora uscito: si legge il numero corrente dell'anno prima, con la nota
        _, finale, url, nota = ps.leggi_pagina_fonte(rete, fonte, "2027-01-04")
        self.assertEqual((url, finale), (self.base + "/bur/2026/corrente/index.htm",) * 2)
        self.assertEqual(nota, "il numero corrente del 2027 non c'è ancora (il server ha risposto 404 (Not Found)): "
                               "letto quello del 2026")
        # da febbraio la mancanza è un errore; così una pagina che non è osservata o non ha l'anno nell'indirizzo
        for f, oggi in ((fonte, "2027-02-01"),
                        ({**fonte, "tipo": "pagina", "filtro": "x"}, "2027-01-04"),
                        ({**fonte, "url": self.base + "/bur/2027/corrente/index.htm"}, "2027-01-04")):
            with self.assertRaises(ps.ErroreFonte, msg=(f, oggi)):
                ps.leggi_pagina_fonte(rete, f, oggi)

    def test_allegati_dei_lea(self):
        # La fonte vera di fonti.json sulla pagina «Il DPCM e gli allegati» del Ministero, con i link
        # come erano il 3/12/2026: il filtro prende i 19 PDF (il testo aggiornato e 13 allegati del
        # Ministero, 5 allegati della Gazzetta del 2017 su trovanorme, con il nome del file nella
        # risposta) e non le immagini. Il primo giro registra i file; dopo, un allegato cambiato allo
        # stesso indirizzo o nuovo aspetta una persona, e uno tolto dalla pagina si segnala (D327).
        fonte = next(f for f in ps.carica_fonti(ps.fonti_predefinite()) if f["id"] == "salute_lea_allegati")
        self.assertTrue(fonte["verifica_sempre"])
        indirizzo = urllib.parse.urlparse(fonte["url"]).path
        self.fonti.write_text(json.dumps({"fonti": [{**fonte, "url": self.base + indirizzo}]}), "utf-8")
        cartella = "/new/sites/default/files/"
        # i nomi come sono scritti nei link della pagina: alcune lettere accentate sono una lettera e
        # un accento a parte (%CC%80), altre una lettera sola (%C3%A0)
        ministero = [
            "Testo%20del%20DPCM%2012%20gennaio%202017%20aggiornato.pdf",
            "Allegato%201%20Prevenzione%20collettiva%20e%20sanit%C3%A0%20pubblica.pdf",
            "Allegato%202%20Ausili%20monouso.pdf",
            "Allegato%204%20Nomenclatore%20prestazioni%20di%20assistenza%20specialistica%20ambulatoriale.pdf",
            "Allegato%204%20D%20Elenco%20note%20e%20corrispondenti%20condizioni%20di%20erogabilit%C3%A0"
            "-indicazioni%20appropriatezza%20prescrittiva.pdf",
            "Allegato%204%20RAD%20Composizione%20dei%20pacchetti%20di%20radioterapia.pdf",
            "Allegato%205%20Ausili%20su%20misura%20e%20ausili%20di%20serie%20(elenchi%201%2C%202A%20e%202B).pdf",
            "Allegato%206A%20DRG%20ad%20alto%20rischio%20di%20non%20appropriatezza%20in%20regime%20di%20degenza"
            "%20ordinaria.pdf",
            "Allegato%207%20Elenco%20malattie%20rare%20esentate%20dalla%20partecipazione%20al%20costo.pdf",
            "Allegato%208%20Elenco%20malattie%20e%20condizioni%20croniche%20ed%20invalidanti.pdf",
            "Allegato%209%20Assistenza%20termale.pdf",
            "Allegato%2010%20Prestazioni%20specialistiche%20per%20la%20tutela%20della%20maternita%CC%80.pdf",
            "Allegato%2011%20Modalita%CC%80%20di%20erogazione%20dei%20dispositivi%20medici%20monouso.pdf",
            "Allegato%2012%20Modalita%CC%80%20di%20erogazione%20delle%20prestazioni%20di%20assistenza%20protesica.pdf",
        ]
        gazzetta = [3, 5, 6, 7, 11]  # allegati 3, 4A, 4B, 4C e 6B: «artp» dell'atto della Gazzetta

        def su_trovanorme(artp):
            return ("/norme/renderPdf.spring?seriegu=SG&datagu=18/03/2017&redaz=17A02015"
                    f"&artp={artp}&art=1&subart=1&subart1=10&vers=1&prog=001")

        def pdf(nome):
            return cartella + nome

        def la_pagina(senza=()):
            link = [(pdf(n), "Allegato") for n in ministero if n not in senza]
            link += [(html.escape(su_trovanorme(a)), f"Allegato {a}") for a in gazzetta]
            link += [(cartella + "styles/xxl/public/2024-11/IMG_LEA_01_1_0.jpg", "immagine"),
                     ("/new/it/tema/livelli-essenziali-di-assistenza/assistenza-specialistica-ambulatoriale/",
                      "Assistenza specialistica ambulatoriale"),
                     ("https://www.trovanorme.salute.gov.it/", "Trova norme e concorsi")]
            return pagina(*link)

        PERCORSI.update({indirizzo: {"corpo": la_pagina()}})
        for n in ministero:
            PERCORSI[pdf(n)] = {"corpo": b"%PDF-1.7 " + n.encode()}
        for a in gazzetta:
            PERCORSI[su_trovanorme(a)] = {
                "corpo": b"%PDF-1.4 allegato " + str(a).encode(),
                "intestazioni": {"Content-Disposition": f'inline; filename="17A02015{a:03d}00010110001.pdf"'}}

        def righe():
            rj = json.loads((self.dest / "ultimo-rapporto.json").read_text())
            return {r["nome"]: (r["esito"], r["note"]) for r in rj["righe"] if r["fonte"] == "salute_lea_allegati"}

        sette = "Allegato_7_Elenco_malattie_rare_esentate_dalla_partecipazione_al_costo.pdf"
        dodici = "Allegato_12_Modalita_di_erogazione_delle_prestazioni_di_assistenza_protesica.pdf"
        self.assertEqual(self.giro(), 0)
        primo = righe()
        self.assertEqual(len(primo), 19)
        self.assertEqual({e for e, _ in primo.values()}, {"nuovo"})
        self.assertEqual(sorted(n for n in primo if n.startswith("17A02015")),
                         [f"17A02015{a:03d}00010110001.pdf" for a in gazzetta])
        self.assertIn("Testo_del_DPCM_aggiornato.pdf", primo)  # la data esce dal nome, come per gli altri file
        self.assertIn(sette, primo)
        self.assertFalse(any(n.endswith(".jpg") for n in primo))
        # Le chiavi che usano le schede dei LEA e l'elenco dei documenti letti senza dati sono quelle
        # che sync dà ai file: se un nome cambiasse, l'importazione non troverebbe più l'origine (D327).
        lea = Path(__file__).resolve().parent.parent / "packages/reference/data/trascrizioni/lea"
        usate = set()
        senza_origine = []
        for scheda in lea.glob("*.json"):
            dati = json.loads(scheda.read_text("utf-8"))
            if scheda.name != "letti-senza-dati.json" and dati["fonte"] is None:
                # un atto che sync non scarica: l'allegato F del DM 3/8/2026, che dal 30/10/2026
                # sostituisce l'allegato 9 (D415)
                senza_origine.append(scheda.name)
                continue
            voci = dati["documenti"] if scheda.name == "letti-senza-dati.json" else [dati, *dati.get("altre_origini", [])]
            usate |= {(v["fonte"], v["chiave"]) for v in voci}
        self.assertEqual(senza_origine, ["allegato-9-assistenza-termale-2026.json"])
        self.assertEqual({f for f, _ in usate}, {"salute_lea_allegati"})
        self.assertEqual({c for _, c in usate} - set(primo), set())
        self.assertEqual(len(usate), 19)  # 9 trascritti (con 4A, 9 e 10, D350) e 10 letti senza dati: tutti

        self.assertEqual(self.giro(), 0)
        self.assertEqual({e for e, _ in righe().values()}, {"invariato"})

        # l'allegato 7 cambia allo stesso indirizzo, il 12 esce dalla pagina, un allegato nuovo entra
        PERCORSI[pdf(ministero[8])]["corpo"] = b"%PDF-1.7 allegato 7, versione nuova"
        nuovo = "Allegato%204%20Nomenclatore%20(testo%20coordinato).pdf"
        ministero.append(nuovo)
        PERCORSI[pdf(nuovo)] = {"corpo": b"%PDF-1.7 testo coordinato"}
        PERCORSI[indirizzo]["corpo"] = la_pagina(senza=(ministero[13],))
        self.assertEqual(self.giro(), 2)
        terzo = righe()
        attesa = "i dati di questo file entrano da una trascrizione fatta a mano: resta da verificare finché una persona non lo accetta"
        self.assertEqual(terzo[sette][0], "da_verificare")
        self.assertIn(attesa, terzo[sette][1])
        nome_nuovo = "Allegato_4_Nomenclatore_testo_coordinato_.pdf"
        self.assertEqual(terzo[nome_nuovo][0], "da_verificare")
        self.assertEqual(terzo[dodici], ("da_verificare", [
            "non è più nella pagina: resta in uso l'ultima versione, controllare se è stato ritirato"]))
        self.assertEqual(sum(e == "invariato" for e, _ in terzo.values()), 17)
        # la versione in uso dell'allegato 7 resta quella di prima, finché nessuno la accetta
        corrente = self.dest / "correnti" / "salute_lea_allegati" / sette
        self.assertEqual(corrente.read_bytes(), b"%PDF-1.7 " + ministero[8].encode())
        self.assertEqual(self.giro(), 2)
        self.assertIn("ancora in attesa di verifica", righe()[sette][1])
        self.assertEqual(self.giro("--accetta", f"salute_lea_allegati/{sette}"), 0)
        self.assertEqual(corrente.read_bytes(), b"%PDF-1.7 allegato 7, versione nuova")



class FontiDeiPacchetti(unittest.TestCase):
    """Le fonti nazionali e quelle dei pacchetti regionali, in regions/<chiave>/fonti.json (D292)."""

    def setUp(self):
        self.cartella = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.cartella)

    def scrivi(self, rel, ids):
        p = self.cartella / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps({"fonti": [
            {"id": i, "ente": "Prova", "titolo": i, "tipo": "file", "url": "http://127.0.0.1/" + i}
            for i in ids
        ]}), "utf-8")
        return p

    def test_nazionali_poi_quelle_dei_pacchetti(self):
        self.scrivi("fonti.json", ["n_uno"])
        self.scrivi("regions/b_regione/fonti.json", ["b_uno"])
        self.scrivi("regions/a_regione/fonti.json", ["a_uno", "a_due"])
        self.scrivi("altro/fonti.json", ["fuori"])
        percorsi = ps.fonti_predefinite(self.cartella)
        self.assertEqual(
            [p.relative_to(self.cartella).as_posix() for p in percorsi],
            ["fonti.json", "regions/a_regione/fonti.json", "regions/b_regione/fonti.json"],
        )
        self.assertEqual([f["id"] for f in ps.carica_fonti(percorsi)], ["n_uno", "a_uno", "a_due", "b_uno"])

    def test_verifica_sempre_vale_true_o_false_e_non_in_una_pagina_osservata(self):
        base = {"ente": "Prova", "titolo": "x", "url": "http://127.0.0.1/x"}
        for fonte in ({"id": "a", "tipo": "pagina", "filtro": "x", "verifica_sempre": "sì"},
                      {"id": "b", "tipo": "osserva", "parole": ["x"], "verifica_sempre": True}):
            p = self.cartella / f"{fonte['id']}.json"
            p.write_text(json.dumps({"fonti": [{**base, **fonte}]}), "utf-8")
            with self.assertRaises(SystemExit):
                ps.carica_fonti([p])
        p = self.cartella / "giusta.json"
        p.write_text(json.dumps({"fonti": [{**base, "id": "c", "tipo": "file", "verifica_sempre": True}]}), "utf-8")
        self.assertEqual([f["id"] for f in ps.carica_fonti([p])], ["c"])

    def test_le_opzioni_delle_pagine_osservate(self):
        base = {"ente": "Prova", "titolo": "x", "url": "http://127.0.0.1/x"}
        osserva = {**base, "tipo": "osserva", "parole": ["x"]}
        for i, fonte in enumerate((
            {**base, "tipo": "pagina", "filtro": "x", "segui": "x"},
            {**base, "tipo": "file", "titolo_dopo_il_link": True},
            {**osserva, "titolo_dopo_il_link": "sì"},
            {**osserva, "riconosci_dal_titolo": 1},
            {**osserva, "segui": "("},
            {**osserva, "segui": ""},
            {**osserva, "segui": ["x"]},
            {**osserva, "riconosci_dal_titolo": True, "segnala_spariti": True},
        )):
            p = self.cartella / f"f{i}.json"
            p.write_text(json.dumps({"fonti": [{"id": f"f{i}", **fonte}]}), "utf-8")
            with self.assertRaises(SystemExit, msg=fonte):
                ps.carica_fonti([p])
        p = self.cartella / "giusta.json"
        p.write_text(json.dumps({"fonti": [{"id": "g", **osserva, "segui": r"/x/index\.htm$",
                                             "titolo_dopo_il_link": True, "riconosci_dal_titolo": True}]}), "utf-8")
        self.assertEqual([f["id"] for f in ps.carica_fonti([p])], ["g"])

    def test_un_id_vale_una_volta_in_tutti_i_file(self):
        a = self.scrivi("fonti.json", ["stessa"])
        b = self.scrivi("regions/x/fonti.json", ["stessa"])
        with self.assertRaises(SystemExit):
            ps.carica_fonti([a, b])

    def test_le_fonti_del_repository(self):
        percorsi = ps.fonti_predefinite()
        self.assertEqual(percorsi[0].name, "fonti.json")
        self.assertGreater(len(percorsi), 1)
        self.assertTrue(all(p.parent.parent.name == "regions" for p in percorsi[1:]))
        fonti = ps.carica_fonti(percorsi)
        self.assertEqual(len(fonti), sum(len(json.loads(p.read_text("utf-8"))["fonti"]) for p in percorsi))

if __name__ == "__main__":
    unittest.main(verbosity=2)
