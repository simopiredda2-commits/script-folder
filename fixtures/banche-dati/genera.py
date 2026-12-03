"""Genera i file d'esempio delle banche dati pubbliche (sito finto e trascrizioni).

Si lancia a mano dalla radice del repository, solo quando gli esempi vanno cambiati:

    python3 -I fixtures/banche-dati/genera.py

Serve openpyxl, solo per scrivere l'XLSX: è un produttore di file Excel diverso dal lettore del
servizio, così la prova non legge file scritti dallo stesso codice che li legge.

Che cosa è vero e che cosa è inventato (docs/provenienze.md):
- AIFA: intestazioni e righe copiate senza cambiare un byte dai file AIFA letti il 18/11/2026
  (anagrafica delle confezioni e liste di classe A e H del 30/6/2026), il 19/11/2026 (lista di
  trasparenza del 16 novembre 2026, farmaci carenti aggiornati al 17/11/2026) e il 20/11/2026 (due
  confezioni dell'anagrafica e l'elenco dei registri e piani terapeutici attivi del 19/11/2026). Fonte: AIFA, dati aperti con licenza CC BY 4.0
  (https://www.aifa.gov.it/open-data). Le pagine HTML sono nostre.
- ISTAT: le intestazioni e le prime due righe del file dei comuni, lette il 18/11/2026 dal file
  ISTAT aggiornato al 21/02/2026 (istat-comuni-esempio.json).
- ICD-10-IM: le intestazioni dei file del Ministero della Salute della versione gamma 2.2, lette
  l'1/12/2026; le righe sono inventate (codici dell'OMS, titoli nostri), perché i file veri hanno la
  licenza CC BY-NC-ND 4.0 (D311).
- INAIL: nomi dei fogli, intestazioni e alcune righe copiate senza cambiarle dalle tabelle di
  decodifica del certificato di infortunio lette il 2/12/2026 (comuni V4.0 del 22/05/2026, nazioni
  V1.0 dell'11/06/2021), con le date di Excel dove le ha il file vero; i fogli d'introduzione e la
  pagina sono nostri (D318).
- Esenzioni del DPCM LEA (D338): le righe di 013 (diabete mellito) e 0A31 (ipertensione arteriosa
  senza danno d'organo), con le loro prestazioni, copiate senza cambiarle dalle trascrizioni
  dell'allegato 8 del repository (packages/reference/data/trascrizioni/lea). Le altre esenzioni
  (DEMO, T01, T02) sono inventate.

I dati d'esempio di una regione stanno nel suo pacchetto, in regions/<chiave>/ con il loro genera.py
(sito d'esempio in sito/regions/<chiave>/): questo script li genera dopo quelli nazionali (D303).
"""

import hashlib
import importlib.util
import json
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

from openpyxl import Workbook

QUI = Path(__file__).resolve().parent
RADICE = QUI.parent.parent
SITO = QUI / "sito"
TRASCRIZIONI = QUI / "trascrizioni"


def scrivi(percorso: Path, dati: bytes) -> None:
    percorso.parent.mkdir(parents=True, exist_ok=True)
    percorso.write_bytes(dati)


def pdf_di_prova(titolo: str, *righe: str) -> bytes:
    """Un PDF di una pagina con un titolo e qualche riga; i riferimenti incrociati sono calcolati."""
    comandi = [f"BT /F1 14 Tf 72 760 Td ({titolo}) Tj ET"]
    comandi += [f"BT /F1 10 Tf 72 {730 - 16 * i} Td ({r}) Tj ET" for i, r in enumerate(righe)]
    testo = "\n".join(comandi).encode("latin-1")
    oggetti = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(testo)).encode() + b" >>\nstream\n" + testo + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    posizioni = []
    for i, corpo in enumerate(oggetti, start=1):
        posizioni.append(len(out))
        out += f"{i} 0 obj\n".encode() + corpo + b"\nendobj\n"
    inizio_xref = len(out)
    out += f"xref\n0 {len(oggetti) + 1}\n0000000000 65535 f \n".encode()
    for p in posizioni:
        out += f"{p:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(oggetti) + 1} /Root 1 0 R >>\nstartxref\n{inizio_xref}\n%%EOF\n".encode()
    return bytes(out)


# --------------------------------------------------------------------------- ISTAT

# Le righe vere del file ISTAT: la regione dei comuni è un dato del file nazionale.
ISTAT = json.loads((QUI / "istat-comuni-esempio.json").read_text("utf-8"))


def genera_istat() -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = ISTAT["foglio"]
    ws.append(ISTAT["intestazione"])
    for riga in ISTAT["righe"]:
        ws.append(riga)
    percorso = SITO / "istat" / "Elenco-comuni-italiani.xlsx"
    percorso.parent.mkdir(parents=True, exist_ok=True)
    wb.save(percorso)


# --------------------------------------------------------------------------- AIFA (estratti veri)

# Righe copiate dai file AIFA letti il 18/11/2026, nell'ordine e con la codifica dei file veri:
# anagrafica in utf-8 (tutta ASCII) con fine riga \n; liste di classe in cp1252 con \r\n, e
# nella classe H l'intestazione «Codice AIC» va a capo dentro le virgolette. Scelte: amlodipina,
# metformina e atorvastatina con un equivalente di marca; dulaglutide (in DPC, nota 100, piano);
# ceftriaxone in classe H; paracetamolo, che non è nelle liste di classe A e H; nella classe H due
# prezzi che non sono numeri («-» e il prezzo dell'ossigeno a metro cubo). Le ultime due righe
# vengono dal file scaricato il 20/11/2026: una confezione di ranitidina «Sospesa» (D205) e una di
# ENTRESTO (sacubitril/valsartan), che ha i piani terapeutici AIFA dell'elenco dei registri (D206).
ANAGRAFICA = [
    '"CODICE_AIC";"COD_FARMACO";"COD_CONFEZIONE";"DENOMINAZIONE";"DESCRIZIONE";"CODICE_DITTA";"RAGIONE_SOCIALE";"STATO_AMMINISTRATIVO";"TIPO_PROCEDURA";"FORMA";"CODICE_ATC";"PA_ASSOCIATI";"FORNITURA";"LINK_FI";"LINK_RCP"',
    '"038092019";"038092";"019";"AMLODIPINA DOC GENERICI";"5 MG COMPRESSE- 28 COMPRESSE IN BLISTER AL/PVC/PVDC";898;"DOC GENERICI SRL";"Autorizzata";"Procedura Mutuo riconoscimento o Decentrata";"Compressa";"C08CA01";"AMLODIPINA BESILATO";"Medicinali soggetti a prescrizione medica";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/898/farmaci/38092/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/898/farmaci/38092/stampati?ts=RCP"',
    '"037479060";"037479";"060";"AMLODIPINA EG";"5 MG COMPRESSE- 28 COMPRESSE IN BLISTER AL/PVC/PE/PVDC";1561;"EG S.P.A.";"Autorizzata";"Procedura Mutuo riconoscimento o Decentrata";"Compressa";"C08CA01";"AMLODIPINA BESILATO";"Medicinali soggetti a prescrizione medica";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/1561/farmaci/37479/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/1561/farmaci/37479/stampati?ts=RCP"',
    '"038548032";"038548";"032";"AMLODIPINA TEVA ITALIA";"5 MG COMPRESSE- 28 COMPRESSE IN BLISTER PVC/PVDC/AL";813;"TEVA ITALIA S.R.L.";"Autorizzata";"Procedura Mutuo riconoscimento o Decentrata";"Compressa";"C08CA01";"AMLODIPINA BESILATO";"Medicinali soggetti a prescrizione medica";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/813/farmaci/38548/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/813/farmaci/38548/stampati?ts=RCP"',
    '"027428010";"027428";"010";"NORVASC";"5 MG COMPRESSE- 28 COMPRESSE";4995;"VIATRIS PHARMA S.R.L.";"Autorizzata";"Procedura Nazionale";"Compressa";"C08CA01";"AMLODIPINA";"Medicinali soggetti a prescrizione medica";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/4995/farmaci/27428/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/4995/farmaci/27428/stampati?ts=RCP"',
    '"040592103";"040592";"103";"METFORMINA AUROBINDO";"500 MG COMPRESSE RIVESTITE CON FILM- 30 COMPRESSE IN BLISTER PVC/AL";3199;"AUROBINDO PHARMA (ITALIA) S.R.L.";"Autorizzata";"Procedura Mutuo riconoscimento o Decentrata";"Compressa rivestita con film";"A10BA02";"METFORMINA CLORIDRATO";"Medicinali soggetti a prescrizione medica";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/3199/farmaci/40592/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/3199/farmaci/40592/stampati?ts=RCP"',
    '"017758018";"017758";"018";"GLUCOPHAGE";"500 MG COMPRESSE RIVESTITE- 30 COMPRESSE";794;"BRUNO FARMACEUTICI S.P.A.";"Autorizzata";"Procedura Mutuo riconoscimento o Decentrata";"Compressa rivestita";"A10BA02";"METFORMINA CLORIDRATO";"Medicinali soggetti a prescrizione medica";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/794/farmaci/17758/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/794/farmaci/17758/stampati?ts=RCP"',
    '"048247023";"048247";"023";"ATORVASTATINA DOC GENERICS";"20 MG COMPRESSE RIVESTITE CON FILM- 30 COMPRESSE IN BLISTER PVC-PE-PVDC/AL";898;"DOC GENERICI SRL";"Autorizzata";"Procedura Mutuo riconoscimento o Decentrata";"Compressa rivestita con film";"C10AA05";"ATORVASTATINA";"Medicinali soggetti a prescrizione medica";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/898/farmaci/48247/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/898/farmaci/48247/stampati?ts=RCP"',
    '"033007042";"033007";"042";"TORVAST";"20- 30 COMPRESSE 20 MG";4995;"VIATRIS PHARMA S.R.L.";"Autorizzata";"Procedura Nazionale";"Compressa";"C10AA05";"ATORVASTATINA CALCIO TRIIDRATO";"Medicinali soggetti a prescrizione medica";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/4995/farmaci/33007/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/4995/farmaci/33007/stampati?ts=RCP"',
    '"043783075";"043783";"075";"TRULICITY";"1,5 MG  SOLUZIONE INIETTABILE - USO SOTTOCUTANEO - SIRINGA DI VETRO IN PENNA PRERIEMPITA - 4 PENNE";1230;"ELI LILLY NEDERLAND B.V.";"Autorizzata";"Procedura Centralizzata";"Soluzione iniettabile";"A10BJ05";"DULAGLUTIDE";"Medicinali soggetti a prescrizione medica";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/1230/farmaci/43783/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/1230/farmaci/43783/stampati?ts=RCP"',
    '"025202096";"025202";"096";"ROCEFIN";"1 G/10 ML POLVERE E SOLVENTE PER SOLUZIONE INIETTABILE PER USO ENDOVENOSO- 1 FLACONCINO POLVERE + 1 FIALA SOLVENTE DA 10 ML";108;"ROCHE S.P.A.";"Autorizzata";"Procedura Nazionale";"Polvere e solvente per soluzione iniettabile";"J01DD04";"CEFTRIAXONE SODICO";"Medicinali soggetti a prescrizione medica limitativa, da rinnovare volta per volta, vendibili al pubblico su prescrizione di centri ospedalieri o di specialisti";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/108/farmaci/25202/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/108/farmaci/25202/stampati?ts=RCP"',
    '"012745093";"012745";"093";"TACHIPIRINA";"500 MG COMPRESSE-20 COMPRESSE";219;"AZIENDE CHIMICHE RIUNITE ANGELINI FRANCESCO A.C.R.A.F. S.P.A.";"Autorizzata";"Procedura Nazionale";"Compressa";"N02BE01";"PARACETAMOLO";"Medicinali non soggetti a prescrizione medica ma non da banco";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/219/farmaci/12745/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/219/farmaci/12745/stampati?ts=RCP"',
    '"034471021";"034471";"021";"RANITIDINA DOC GENERICI";"300 MG COMPRESSE RIVESTITE CON FILM- 20 COMPRESSE";898;"DOC GENERICI SRL";"Sospesa";"Procedura Nazionale";"Compressa rivestita con film";"A02BA02";"RANITIDINA CLORIDRATO";"Medicinali soggetti a prescrizione medica";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/898/farmaci/34471/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/898/farmaci/34471/stampati?ts=RCP"',
    '"044558031";"044558";"031";"ENTRESTO";"49 MG/51 MG - COMPRESSA RIVESTITA CON FILM - USO ORALE - BLISTER (PVC/PVDC) - 56 COMPRESSE";4789;"NOVARTIS EUROPHARM LIMITED";"Autorizzata";"Procedura Centralizzata";"Compressa rivestita con film";"C09DX04";"VALSARTAN/SACUBITRIL";"Medicinali soggetti a prescrizione medica limitativa, vendibili al pubblico su prescrizione di centri ospedalieri o di specialisti";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/4789/farmaci/44558/stampati?ts=FI";"https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/organizzazione/4789/farmaci/44558/stampati?ts=RCP"',
]

CLASSE_A = [
    'Principio attivo;Descrizione gruppo;Denominazione e Confezione;Prezzo al pubblico €;Titolare AIC;AIC;Codice Gruppo Equivalenza;X=in lista di trasparenza Aifa 15/6/2026 ;Solo in lista di Regione:;Metri cubi ossigeno ',
    "Amlodipina;AMLODIPINA 5MG 28 UNITA' USO ORALE;AMLODIPINA*28 cpr 5 mg;3,74;DOC GENERICI Srl;038092019;DOB;X;;",
    "Amlodipina;AMLODIPINA 5MG 28 UNITA' USO ORALE;AMLODIPINA*28 cpr 5 mg;3,74;EG SpA;037479060;DOB;X;;",
    "Amlodipina;AMLODIPINA 5MG 28 UNITA' USO ORALE;AMLODIPINA*28 cpr 5 mg;3,74;TEVA ITALIA Srl;038548032;DOB;X;;",
    "Amlodipina;AMLODIPINA 5MG 28 UNITA' USO ORALE;NORVASC*28 cpr 5 mg;5,53;VIATRIS PHARMA Srl;027428010;DOB;X;;",
    "Metformina;METFORMINA 500MG 30 UNITA' USO ORALE;METFORMINA*30 cpr rivestite 500 mg;1,27;AUROBINDO PHARMA ITALIA Srl;040592103;A1A;X;;",
    "Metformina;METFORMINA 500MG 30 UNITA' USO ORALE;GLUCOPHAGE*30 cpr rivestite 500 mg;1,81;BRUNO FARMACEUTICI SpA;017758018;A1A;X;;",
    "Atorvastatina;ATORVASTATINA 20MG 30 UNITA' USO ORALE;ATORVASTATINA*30 cpr rivestite 20 mg;7,96;DOC GENERICI Srl;048247023;FTB;X;;",
    "Atorvastatina;ATORVASTATINA 20MG 30 UNITA' USO ORALE;TORVAST*30 cpr rivestite 20 mg;10,51;VIATRIS PHARMA Srl;033007042;FTB;X;;",
    "Dulaglutide;DULAGLUTIDE 1,5MG 4 UNITA' USO PARENTERALE;TRULICITY*4 penne preriempite SC 1,5 mg 0,5 ml;153,48;ELI LILLY NEDERLAND BV;043783075;BYO;;;",
]

CLASSE_H = [
    'Principio attivo;Descrizione gruppo;Denominazione e Confezione;Prezzo al pubblico €;Prezzo Ex-factory €;Prezzo massimo di cessione €;Titolare AIC;"Codice \nAIC";Codice Gruppo Equivalenza;Metri cubi ossigeno ',
    "Ceftriaxone;CEFTRIAXONE 1.000MG 1 UNITA' USO PARENTERALE EV;ROCEFIN*1 flaconcino EV 1 g + 1 fiala solv 10 ml;9,92;4,51;-;ROCHE SpA;025202096;AHU;",
    'Antitrombina III Umana;ANTITROMBINA III UMANA 1.000UI 20ML USO PARENTERALE;ANBINEX*1 flacone 1.000 UI + 1 siringa;-;-;330,00;INSTITUTO GRIFOLS S.A.;034330047;AEK;',
    'Ossigeno;OSSIGENO GAS CRIOGENICO 1.000 LT METRI CUBI SVOLTI 855,54;OSSIGENO*gas med criogenico contenitore fisso 1.000 litri;6,55/m³;4,20/m³;-;SAPIO PRODUZ.IDROGENO OSSIGENO;038901524;051;855,54',
]


# Lista di trasparenza ed elenco dei farmaci carenti, righe copiate dai file AIFA letti il
# 19/11/2026 (D202), in cp1252 con \r\n come i file veri: l'intestazione e le righe degli otto
# farmaci dimostrativi che hanno un equivalente; dei carenti, l'avvertenza, la data, l'intestazione
# e la riga di AMLODIPINA TEVA ITALIA, con la nota che va a capo dentro le virgolette (\n).
TRASPARENZA = [
    'Principio attivo;Confezione di riferimento;ATC;AIC;Farmaco;Confezione;Ditta;Prezzo riferimento SSN;Prezzo Pubblico 16 novembre 2026;Differenza;Nota;Codice gruppo equivalenza',
    'Amlodipina;28 UNITA\' 5 MG - USO ORALE;C08CA01;38092019;AMLODIPINA DOC GENERICI;"""5 MG COMPRESSE"" 28 COMPRESSE IN BLISTER AL/PVC/PVDC";DOC GENERICI S.R.L.;3,74 €;3,74 €;0,00 €;;DOB',
    'Amlodipina;28 UNITA\' 5 MG - USO ORALE;C08CA01;37479060;AMLODIPINA EG;"""5 MG COMPRESSE"" 28 CPR IN BLISTER AL/PVC//PE/PVCDC";EG S.P.A.;3,74 €;3,74 €;0,00 €;;DOB',
    'Amlodipina;28 UNITA\' 5 MG - USO ORALE;C08CA01;38548032;AMLODIPINA TEVA ITALIA;"""5 MG COMPRESSE"" 28 COMPRESSE";TEVA ITALIA S.R.L.;3,74 €;3,74 €;0,00 €;;DOB',
    'Amlodipina;28 UNITA\' 5 MG - USO ORALE;C08CA01;27428010;NORVASC;"""5 MG COMPRESSE"" 28 COMPRESSE";VIATRIS PHARMA S.R.L.;3,74 €;5,53 €;1,79 €;;DOB',
    'Atorvastatina;30 UNITA\' 20 MG - USO ORALE;C10AA05;48247023;ATORVASTATINA DOC GENERICS;"""20 MG COMPRESSE RIVESTITE CON FILM"" 30 COMPRESSE IN BLISTER PVC-PE-PVDC/AL";DOC GENERICI S.R.L.;7,96 €;7,96 €;0,00 €;;FTB',
    'Atorvastatina;30 UNITA\' 20 MG - USO ORALE;C10AA05;33007042;TORVAST;"""20 MG COMPRESSE RIVESTITE CON FILM"" 30 COMPRESSE";VIATRIS PHARMA S.R.L.;7,96 €;10,51 €;2,55 €;;FTB',
    'Metformina;30 UNITA\' 500 MG - USO ORALE;A10BA02;17758018;GLUCOPHAGE;"""500 MG COMPRESSE RIVESTITE"" 30 COMPRESSE";BRUNO FARMACEUTICI S.P.A.;1,27 €;1,81 €;0,54 €;;A1A',
    'Metformina;30 UNITA\' 500 MG - USO ORALE;A10BA02;40592103;METFORMINA AUROBINDO;"""500 MG COMPRESSE RIVESTITE CON FILM"" 30 COMPRESSE IN BLISTER PVC/AL";AUROBINDO PHARMA ITALIA S.R.L.;1,27 €;1,27 €;0,00 €;;A1A',
]

CARENTI = [
    'NB: I medicinali carenti, per i quali il Titolare AIC non abbia provveduto a comunicare la data effettiva di fine carenza, continueranno ad essere presenti nella “Lista dei farmaci temporaneamente carenti”, anche oltre la “data di fine presunta” inizialmente comunicata e indicata nella presente lista;;;;;;;;;;;;',
    'Elenco dei farmaci carenti aggiornato al 17/11/2026;;;;;;;;;;;;',
    'Nome medicinale;Codice AIC;Principio attivo;Forma farmaceutica e dosaggio;Titolare AIC;Data inizio;Fine presunta;Equivalente;Motivazioni;Suggerimenti/Indicazioni AIFA;Nota AIFA;Classe di rimborsabilità;Codice ATC',
    'AMLODIPINA TEVA ITALIA;038548032;AMLODIPINA BESILATO;"""5 MG COMPRESSE"" 28 COMPRESSE IN BLISTER PVC/PVDC/AL";TEVA ITALIA S.R.L.;02/11/2026;;Sì;Cessata commercializzazione definitiva;Per trattamento alternativo si consiglia di rivolgersi allo specialista o al M.M.G;"cessata commercializzazione definitiva relativa sia al canale retail che al canale ospedaliero:\n- canale retail: cessata commercializzazione a partire dal 02/11/2026\n- canale ospedaliero: cessata commercializzazione a partire dal 15/03/2027";A TOTALE CARICO DEL SSN.;C08CA01',
]


# Registri di monitoraggio e piani terapeutici AIFA attivi (D206): righe copiate dal file
# Elenco_Registri_PT_attivi_19.11.2026.csv letto il 20/11/2026, in utf-8 con BOM e \r\n come il file
# vero. L'intestazione; i due piani di ENTRESTO (adulti e pediatrico, ATC C09DX04); LEQVIO, con
# l'indicazione che va a capo dentro le virgolette; NEMLUVIO, con l'ATC scritto fra spazi; e tre
# righe della coda del file, vuote o quasi, che l'importazione salta.
REGISTRI = [
    '\ufeffScheda;Farmaco;Principio attivo;Codice ATC;Indicazione autorizzata;Indicazione rimborsata;Patologia;Tipologia di Monitoraggio;Stato del Monitoraggio;Area terapeutica;Data inizio monitoraggio;Tipologia MEA;Stato MEA;Data inizio MEA;Data fine validità MEA',
    'https://www.aifa.gov.it/documents/20142/3041382/PT_Entresto_pediatrico_04.09.2025.zip;ENTRESTO PEDIATRICO;Sacubitril valsartan;C09DX04;Entresto è indicato in bambini ed adolescenti da un anno di età in poi per il trattamento dell’insufficienza cardiaca sintomatica cronica con disfunzione sistolica ventricolare sinistra.;Entresto è indicato in bambini ed adolescenti da un anno di età in poi per il trattamento dell’insufficienza cardiaca sintomatica cronica con disfunzione sistolica ventricolare sinistra.;INSUFFICIENZA CARDIACA CRONICA SINTOMATICA;Piano Terapeutico;Attivo;Malattie del sistema circolatorio;04/09/2025;Nessuno;;;',
    'https://www.aifa.gov.it/documents/20142/2152764/Scheda_ENTRESTO_HF_07.12.2023.zip;ENTRESTO;Sacubitril e Valsartan;C09DX04;Entresto è indicato in pazienti adulti per il trattamento dell’insufficienza cardiaca sintomatica cronica con ridotta frazione di eiezione.;Entresto è indicato in pazienti adulti per il trattamento dell’insufficienza cardiaca sintomatica cronica con ridotta frazione di eiezione.;INSUFFICIENZA CARDIACA CRONICA SINTOMATICA;Piano Terapeutico;Attivo;Malattie del sistema circolatorio;12/03/2017;Nessuno;;;',
    'https://www.aifa.gov.it/documents/20142/3041382/LEQVIO-inclisiran_PTwb_semplificato_04.09.2025.zip;LEQVIO;inclisiran;C10AX16;"Leqvio è indicato in adulti con ipercolesterolemia primaria (eterozigote familiare e non familiare) o dislipidemia mista,\nin aggiunta alla dieta:\n· in associazione ad una statina o una statina con altre terapie ipolipemizzanti in pazienti non in grado di raggiungere gli obiettivi per l\'LDL-C con la dose massima tollerata di una statina, oppure\n- in monoterapia o in associazione ad altre terapie ipolipemizzanti in pazienti intolleranti alle statine o per i quali una statina è controindicata.";"Leqvio è indicato in adulti \n- in prevenzione primaria in pazienti di età ≤80 aa con ipercolesterolemia familiare eterozigote e livelli di LDL-C ≥130 mg/dL nonostante terapia da almeno 6 mesi con statina ad alta potenza alla massima dose tollerata + ezetimibe oppure con dimostrata intolleranza alle statine (vedere successivamente la definizione di intolleranza) e/o all\'ezetimibe;\n- in prevenzione secondaria in pazienti di età ≤80 aa con ipercolesterolemia familiare eterozigote o ipercolesterolemia non familiare o dislipidemia mista e livelli di LDL-C ≥70 mg/dL nonostante terapia da almeno 6 mesi con statina ad alta potenza alla massima dose tollerata + ezetimibe oppure dopo una sola rilevazione di C-LDL in caso di IMA recente (ultimi 12 mesi) o eventi CV multipli oppure con dimostrata intolleranza alle statine (vedere successivamente la definizione di intolleranza) e/o all\'ezetimibe.";IPERCOLESTEROLEMIA;Piano Terapeutico;Attivo;Malattie del sistema endocrino e disordini metabolici e nutrizionali;04/09/2025;Nessuno;;;',
    'https://www.aifa.gov.it/documents/20142/3730605/PT_web_NEMLUVIO_29.05.2026.zip;NEMLUVIO;Nemolizumab; D11AH12 ;Nemluvio è indicato per il trattamento di adulti con prurigo nodulare da moderata a grave eleggibili per la terapia sistemica;Nemluvio è indicato per il trattamento di adulti con prurigo nodulare (PN) grave eleggibili per la terapia sistemica che presentano tutte le seguenti caratteristiche:- valutazione Numerica del Picco di Prurito (Peak pruritus numeric rating scale -PP NRS) ≥ 7- numero di lesioni nodulari superiore o uguale a 20- Investigator’s global assessment (IGA) = 4 (SEVERE);PRURIGO NODULARE;Piano Terapeutico;Attivo;Malattie della pelle e del tessuto subcutaneo;29/05/2026;Nessuno;;;',
    ';;;;;;;;;;;;;;',
    ';;;;;;;;;;;Nessuno;;;',
    ';;quan;;;;;;;;;;;;',
]


def genera_aifa() -> None:
    pagina = """<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Liste dei farmaci (esempio)</title></head>
<body><h1>Liste dei farmaci (pagina d'esempio)</h1><ul>
<li><a href="/aifa/farmaci/confezioni_fornitura.csv">Anagrafica delle confezioni (estratto)</a></li>
<li><a href="/aifa/documents/20142/3815901/Classe-A_per_principio-attivo_30-6-2026.csv">Classe A (estratto)</a></li>
<li><a href="/aifa/documents/20142/3815901/Classe-H_per_principio-attivo_30-6-2026.csv">Classe H (estratto)</a></li>
<li><a href="/aifa/documents/20142/825643/Lista_farmaci_equivalenti.csv">Lista di trasparenza (estratto)</a></li>
<li><a href="/aifa/documents/20142/847339/elenco_medicinali_carenti.csv">Farmaci carenti (estratto)</a></li>
<li><a href="/aifa/documents/20142/3258518/Elenco_Registri_PT_attivi_19.11.2026.csv">Registri e piani terapeutici attivi (estratto)</a></li>
</ul></body></html>
"""
    scrivi(SITO / "aifa" / "liste-dei-farmaci.html", pagina.encode("utf-8"))
    scrivi(SITO / "aifa" / "farmaci" / "confezioni_fornitura.csv", ("\n".join(ANAGRAFICA) + "\n").encode("utf-8"))
    cartella = SITO / "aifa" / "documents" / "20142" / "3815901"
    scrivi(cartella / "Classe-A_per_principio-attivo_30-6-2026.csv", ("\r\n".join(CLASSE_A) + "\r\n").encode("cp1252"))
    scrivi(cartella / "Classe-H_per_principio-attivo_30-6-2026.csv", ("\r\n".join(CLASSE_H) + "\r\n").encode("cp1252"))
    documenti = SITO / "aifa" / "documents" / "20142"
    scrivi(documenti / "825643" / "Lista_farmaci_equivalenti.csv", ("\r\n".join(TRASPARENZA) + "\r\n").encode("cp1252"))
    scrivi(documenti / "847339" / "elenco_medicinali_carenti.csv", ("\r\n".join(CARENTI) + "\r\n").encode("cp1252"))
    scrivi(documenti / "3258518" / "Elenco_Registri_PT_attivi_19.11.2026.csv", ("\r\n".join(REGISTRI) + "\r\n").encode("utf-8"))


# --------------------------------------------------------------------------- ICD-10-IM (inventato)

# I file ICD-10-IM del Ministero hanno la licenza CC BY-NC-ND 4.0 (D311): nessuna riga loro entra
# nel repository. Questi due file hanno le intestazioni che i file veri della versione gamma 2.2
# avevano l'1/12/2026 (docs/icd10im.md) e righe inventate: i codici sono quelli della classificazione
# dell'OMS, i titoli li abbiamo scritti noi, le coppie della transcodifica sono di prova. I titoli
# ICD-9-CM sono quelli della trascrizione del repository (packages/reference/data/trascrizioni).
ICD10IM_TITOLO = ("File d'esempio inventato, nel formato dell'elenco sistematico ICD-10-IM del "
                  "Ministero della Salute: non contiene righe del Ministero.")
ICD10IM_INTESTAZIONE = [
    "PATCH", "STATUS", "Identificativo", "Codice", "Titolo", "Tipo", "Padre", "Dettaglio IM",
    "Codice Terminale\n0 = no\n1 = si",
    "Codice Daga\n0 = no daga\n1 = daga esplicita\n2 = daga possibile",
    "Codice Asterisco\n0 = no asterisco\n1 = si asterisco",
    "Definizioni", "Inclusioni", "Esclusioni", "Codici associati", "Note generali", "Suggerimenti",
    "Modificatori", "Transcodifica ICD-9-CM",
    "Periodo di validità\n(Per la SDO: la compilazione richiede l’utilizzo dei codici il cui "
    "intervallo di validità ricomprende la data di dimissione).",
]
ICD10IM_VALIDITA = "01/01/2026 - 31/12/2030"
# codice, titolo, tipo, padre, terminale, daga, asterisco, inclusioni, esclusioni, note
ICD10IM_RIGHE = [
    ("IV", "Malattie endocrine, nutrizionali e del metabolismo", "chapter", "E00-E90", 0, 0, 0, "", "", ""),
    ("E00-E07", "Malattie della tiroide", "block", "IV", 0, 0, 0, "", "", ""),
    ("E03", "Altri ipotiroidismi", "cat 3", "E00-E07", 0, 0, 0, "", "", ""),
    ("E03.9", "Ipotiroidismo senza altra indicazione", "cat 4", "E03", 1, 0, 0, "Mixedema senza altra indicazione", "", ""),
    ("E10-E14", "Diabete mellito", "block", "IV", 0, 0, 0, "", "", ""),
    ("E10", "Diabete mellito di tipo 1", "cat 3", "E10-E14", 0, 0, 0, "Diabete insulino-dipendente", "", ""),
    ("E10.9", "Diabete mellito di tipo 1 senza complicazioni", "cat 4", "E10", 1, 0, 0, "", "", ""),
    ("E11", "Diabete mellito di tipo 2", "cat 3", "E10-E14", 0, 0, 0, "Diabete non insulino-dipendente", "", ""),
    ("E11.3", "Diabete mellito di tipo 2 con complicazioni oculari", "cat 4", "E11", 1, 2, 0, "", "", "Esempio di codice con la croce possibile."),
    ("E11.9", "Diabete mellito di tipo 2 senza complicazioni", "cat 4", "E11", 1, 0, 0, "", "", ""),
    ("E70-E90", "Disturbi del metabolismo", "block", "IV", 0, 0, 0, "", "", ""),
    ("E78", "Disturbi del metabolismo delle lipoproteine", "cat 3", "E70-E90", 0, 0, 0, "", "", ""),
    ("E78.0", "Ipercolesterolemia pura", "cat 4", "E78", 1, 0, 0, "Ipercolesterolemia familiare", "", ""),
    ("VII", "Malattie dell'occhio e degli annessi", "chapter", "H00-H59", 0, 0, 0, "", "", ""),
    ("H30-H36", "Malattie della coroide e della retina", "block", "VII", 0, 0, 0, "", "", ""),
    ("H36", "Malattie della retina in malattie classificate altrove", "cat 3", "H30-H36", 0, 0, 0, "", "", ""),
    ("H36.0", "Retinopatia del diabete", "cat 4", "H36", 1, 0, 1, "", "", "Esempio di codice con l'asterisco: si usa insieme al codice della malattia."),
    ("IX", "Malattie del sistema circolatorio", "chapter", "I00-I99", 0, 0, 0, "", "", ""),
    ("I10-I15", "Ipertensione", "block", "IX", 0, 0, 0, "", "", ""),
    ("I10", "Ipertensione arteriosa essenziale", "cat 3", "I10-I15", 1, 0, 0, "Pressione alta; ipertensione primaria", "Ipertensione polmonare", ""),
]
TRANSCOD_INTESTAZIONE = [
    "PATCH", "Status", "Codice Identificativo", "Codice ICD-9-CM", "Titolo ICD-9-CM",
    "Codice ICD-10-IM, versione Esempio", "Titolo ICD-10-IM, versione Esempio", "Data di validità",
]
# Coppie di prova: I10 ed E11.9 hanno due codici ICD-9-CM, fra cui sceglie il medico; 250.50 va in
# due codici ICD-10-IM, con la croce e con l'asterisco.
TRANSCOD_RIGHE = [
    ("244.9", "Ipotiroidismo non specificato", "E03.9"),
    ("250.00", "Diabete mellito, tipo II o non specificato, non definito se scompensato, senza menzione di complicazioni", "E11.9"),
    ("250.01", "Diabete mellito, tipo I (diabete giovanile), non definito se scompensato, senza menzione di complicazioni", "E10.9"),
    ("250.02", "Diabete mellito, tipo II o non specificato, scompensato, senza menzione di complicazioni", "E11.9"),
    ("250.50", "Diabete tipo II o non specificato, non definito se controllato, con complicazioni oculari", "E11.3†"),
    ("250.50", "Diabete tipo II o non specificato, non definito se controllato, con complicazioni oculari", "H36.0*"),
    ("272.0", "Ipercolesterolemia pura", "E78.0"),
    ("401.1", "Ipertensione essenziale benigna", "I10"),
    ("401.9", "Ipertensione essenziale non specificata", "I10"),
]


def genera_icd10im() -> None:
    titoli = {r[0]: r[1] for r in ICD10IM_RIGHE}
    wb = Workbook()
    ws = wb.active
    ws.title = "Elenco sistematico"
    ws.append([ICD10IM_TITOLO])
    ws.append(ICD10IM_INTESTAZIONE)
    for i, (codice, titolo, tipo, padre, term, daga, aster, incl, escl, note) in enumerate(ICD10IM_RIGHE, 1):
        icd9 = ";".join(r[0] for r in TRANSCOD_RIGHE if r[2].rstrip("†*") == codice) or "ND"
        ws.append([0, "Attivo", f"10IM-ESEMPIO-{i:03d}", codice, titolo, tipo, padre, "Esempio",
                   term, daga, aster, "", incl, escl, "", note, "", "", icd9, ICD10IM_VALIDITA])
    cartella = SITO / "salute" / "files"
    cartella.mkdir(parents=True, exist_ok=True)
    wb.save(cartella / "_ElencoSist_ICD10IM_v.Esempio.xlsx")

    wb = Workbook()
    ws = wb.active
    ws.title = "Transcodifica"
    ws.append([ICD10IM_TITOLO.replace("dell'elenco sistematico", "della tabella di transcodifica")])
    ws.append(TRANSCOD_INTESTAZIONE)
    inizio = ICD10IM_VALIDITA.split(" - ")[0].replace("/", "")
    for icd9, titolo9, icd10 in TRANSCOD_RIGHE:
        nudo = icd10.rstrip("†*")
        ws.append([0, "Attivo", f"{icd9}{nudo}{inizio}", icd9, titolo9, icd10, titoli[nudo], ICD10IM_VALIDITA])
    wb.save(cartella / "_TabellaTranscod_ICD9CM-ICD10IM_v.Esempio.xlsx")

    pagina = """<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Documentazione tecnica (esempio)</title></head>
<body><h1>Documentazione tecnica (pagina d'esempio)</h1><ul>
<li><a href="/salute/files/_ElencoSist_ICD10IM_v.Esempio.xlsx">Elenco sistematico ICD-10-IM (esempio inventato)</a></li>
<li><a href="/salute/files/_TabellaTranscod_ICD9CM-ICD10IM_v.Esempio.xlsx">Tabella di transcodifica ICD-10-IM/ICD-9-CM (esempio inventato)</a></li>
<li><a href="/salute/files/_Patch_ElencoSist_ICD10IM_Esempio.xlsx">Patch dell'elenco (il filtro non la prende)</a></li>
</ul></body></html>
"""
    scrivi(SITO / "salute" / "documentazione-tecnica.html", pagina.encode("utf-8"))


# --------------------------------------------------------------------------- INAIL (righe vere)

# Tabelle di decodifica del certificato di infortunio (D318). Le righe sono copiate dai file
# dell'INAIL letti il 2/12/2026; nel foglio COMUNI le date dei comuni della Sardegna passati alle
# province nuove sono, come nel file vero, celle data di Excel e non testi.
INAIL_COMUNI_INTESTAZIONE = ["Prov.", "ISTAT", "Comune", "Codice Belfiore", "Data inizio validità",
                             "Data fine validità", "Stato"]
INAIL_COMUNI = [
    ("AG", "084001", "AGRIGENTO", "A089", "27/07/1927", None, "A"),
    ("AG", "084001", "GIRGENTI", "A089", "17/03/1861", "26/07/1927", "I"),
    ("CA", "092003", "ASSEMINI", "A474", "20/08/1974", datetime(2025, 12, 31), "I"),
    ("CA", "118001", "ARMUNGIA", "A419", datetime(2026, 1, 1), None, "A"),
    ("CA", "118002", "ASSEMINI", "A474", datetime(2026, 1, 1), None, "A"),
    ("RM", "058091", "ROMA", "H501", "11/09/1884", None, "A"),
    ("TO", "001001", "AGLIE'", "A074", "17/03/1861", "11/01/1927", "I"),
    ("TO", "001001", "AGLIE'", "A074", "05/10/1945", None, "A"),
    ("TO", "001272", "TORINO", "L219", "12/08/1889", None, "A"),
]
# L'intestazione dell'ultima colonna ha uno spazio in fondo, come nel file vero.
INAIL_ASL_INTESTAZIONE = ["Prov.", "ISTAT", "Comune", "Codice ASL", "Denominazione ASL "]
INAIL_ASL = [
    ("AG", "084001", "AGRIGENTO", "AG201", "ASP AGRIGENTO"),
    ("CA", "118001", "ARMUNGIA", "CA308", "ASL8 DI CAGLIARI"),
    ("CA", "118002", "ASSEMINI", "CA308", "ASL8 DI CAGLIARI"),
    ("RM", "058091", "ROMA", "RM203", "ROMA 3"),
    ("RM", "058091", "ROMA", "RM201", "ROMA 1"),
    ("RM", "058091", "ROMA", "RM202", "ROMA 2"),
    ("TO", "001001", "AGLIE'", "TO204", "TO4"),
    ("TO", "001272", "TORINO", "TO301", "ASL CITTA' DI TORINO"),
]
INAIL_CAP_INTESTAZIONE = ["Prov.", "ISTAT", "Comune", "CAP", "Codice Sede INAIL", "Sede INAIL"]
INAIL_CAP = [
    ("AG", "084001", "AGRIGENTO", "92100", "41100", "AGRIGENTO"),
    ("CA", "118001", "ARMUNGIA", "09040", "42100", "CAGLIARI"),
    ("CA", "118002", "ASSEMINI", "09032", "42100", "CAGLIARI"),
    ("RM", "058091", "ROMA", "00118", "24441", "ROMA TUSCOLANO"),
    ("RM", "058091", "ROMA", "00120", "24400", "ROMA CENTRO"),
    ("TO", "001001", "AGLIE'", "10011", "11520", "IVREA"),
    ("TO", "001272", "TORINO", "10121", "11500", "TORINO CENTRO"),
    ("TO", "001272", "TORINO", "10122", "11500", "TORINO CENTRO"),
    ("TO", "001272", "TORINO", "10156", "11580", "TORINO NORD"),
]
# Nel file vero il titolo sta nella seconda colonna della prima riga, l'intestazione nella seconda.
INAIL_NAZIONI_TITOLO = "Nazioni e cittadinanze\nIn colore giallo sono evidenziati gli aggiornamenti"
INAIL_NAZIONI_INTESTAZIONE = ["Codice Belfiore", "Denominazione nazione", "Denominazione cittadinanza"]
INAIL_NAZIONI = [
    ("W002", "(NESSUNA)", "APOLIDE"),
    ("Z200", "AFGHANISTAN", "AFGANA"),
    ("Z100", "ALBANIA", "ALBANESE"),
    ("Z112", "GERMANIA", "TEDESCA"),
    ("W001", "ITALIA", "ITALIANA"),
    ("Z404", "STATI UNITI D'AMERICA", "STATUNITENSE"),
    ("Z356", "ZANZIBAR", "TANZANIANA (ZANZIBAR)"),
]
INAIL_NOTA = "Foglio d'esempio: nel file vero qui c'è il testo dell'INAIL."


def foglio_inail(wb: Workbook, titolo: str, intestazione: list[str], righe: list[tuple]) -> None:
    ws = wb.create_sheet(titolo)
    ws.append(intestazione)
    for riga in righe:
        ws.append(list(riga))
        for cella in ws[ws.max_row]:
            if isinstance(cella.value, datetime):
                cella.number_format = "mm-dd-yy"  # il formato data 14 di Excel, come nel file vero


def genera_inail() -> None:
    wb = Workbook()
    wb.active.title = "Copertina"
    for titolo in ("Introduzione", "Tabella delle versioni"):
        wb.create_sheet(titolo).append([INAIL_NOTA])
    foglio_inail(wb, "COMUNI", INAIL_COMUNI_INTESTAZIONE, INAIL_COMUNI)
    foglio_inail(wb, "ISTAT_ASL", INAIL_ASL_INTESTAZIONE, INAIL_ASL)
    foglio_inail(wb, "SEDI_INAIL_CAP", INAIL_CAP_INTESTAZIONE, INAIL_CAP)
    cartella = SITO / "inail" / "documenti" / "modulistica-assicurazione" / "2026" / "04"
    cartella.mkdir(parents=True, exist_ok=True)
    wb.save(cartella / "20260522-Comuni-ASL-Sedi Inail-CAP.xlsx")

    wb = Workbook()
    wb.active.title = "Copertina"
    wb.create_sheet("Tabella delle versioni").append([INAIL_NOTA])
    ws = wb.create_sheet("Nazioni e cittadinanza")
    ws.append([None, INAIL_NAZIONI_TITOLO])
    ws.append(INAIL_NAZIONI_INTESTAZIONE)
    for riga in INAIL_NAZIONI:
        ws.append(list(riga))
    cartella = SITO / "inail" / "documenti" / "2022" / "02"
    cartella.mkdir(parents=True, exist_ok=True)
    wb.save(cartella / "20210611-Nazioni-Cittadinanze,0.xlsx")

    # I collegamenti come nella pagina vera (letta il 2/12/2026): lo spazio del nome scritto %20 e il
    # file delle variazioni, che i filtri delle fonti non prendono e che qui non c'è.
    base = "/inail/documenti/modulistica-assicurazione/2026/04"
    pagina = f"""<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Tabelle di decodifica (esempio)</title></head>
<body><h1>Tabelle di decodifica dei dati per certificati medici di infortunio (pagina d'esempio)</h1><ul>
<li><a href="{base}/20260522-Comuni-ASL-Sedi%20Inail-CAP.xlsx">Comuni, ASL, sedi INAIL e CAP</a></li>
<li><a href="{base}/20260522-Variazioni%20Comuni%20CAP%20ASL%20Sedi%20Inail.xlsx">Variazioni (i filtri non la prendono)</a></li>
<li><a href="/inail/documenti/2022/02/20210611-Nazioni-Cittadinanze,0.xlsx">Nazioni e cittadinanze</a></li>
</ul></body></html>
"""
    scrivi(SITO / "inail" / "tabelle-di-decodifica.html", pagina.encode("utf-8"))


# --------------------------------------------------------------------------- pagine con un link

def pagina_con_link(titolo: str, href: str) -> bytes:
    return (f'<!doctype html><html lang="it"><head><meta charset="utf-8"><title>{titolo}</title></head>'
            f'<body><h1>{titolo}</h1><p><a href="{href}">Scarica il documento di prova</a></p></body></html>\n').encode("utf-8")


# --------------------------------------------------------------------------- trascrizioni

def trascrizione(nome: str, righe: list[str], scheda: dict, cartella: Path = TRASCRIZIONI) -> None:
    scrivi(cartella / f"{nome}.csv", ("\n".join(righe) + "\n").encode("utf-8"))
    base = {"trascritto_da": "Persona di prova", "trascritto_il": "2026-11-18",
            "controllato_da": "Seconda persona di prova"}
    (cartella / f"{nome}.json").write_text(
        json.dumps({**scheda, **base}, ensure_ascii=False, indent=2) + "\n", "utf-8")


def trascrizione_ppip(nome: str, serie: str, vere: Path, cartella: Path = TRASCRIZIONI) -> None:
    """Prestazioni aggiuntive (D212): le righe vere di una trascrizione del repository, copiate senza
    cambiarle; nell'esempio la scheda dice persone di prova come le altre. Anche l'ambito: senza, un
    accordo regionale varrebbe in tutta Italia (D232, D239)."""
    scheda = json.loads((vere / f"{nome}.json").read_text("utf-8"))
    righe = (vere / f"{nome}.csv").read_text("utf-8").splitlines()
    ambito = {"ambito": scheda["ambito"]} if "ambito" in scheda else {}
    trascrizione(f"ppip/{nome}", righe, {
        "tipo": "prestazioni_aggiuntive", "serie": serie, "fonte": None, "chiave": None,
        "sha256_origine": None, "atto": scheda["atto"], "in_vigore_dal": scheda["in_vigore_dal"],
        **ambito}, cartella)


def trascrizione_lea(nome: str, cartella_esempio: str, codici: set[str]) -> None:
    """Esenzioni del DPCM LEA (D338): l'intestazione e le righe delle esenzioni scelte di una
    trascrizione del repository, copiate senza cambiarle; nell'esempio la scheda dice persone di
    prova come le altre, con l'atto, la serie e la data di quella vera."""
    vere = RADICE / "packages" / "reference" / "data" / "trascrizioni" / "lea"
    scheda = json.loads((vere / f"{nome}.json").read_text("utf-8"))
    intestazione, *righe = (vere / f"{nome}.csv").read_text("utf-8").splitlines()
    scelte = [r for r in righe if r.split(";", 1)[0] in codici]
    trascrizione(f"{cartella_esempio}/{nome}", [intestazione, *scelte], {
        "tipo": scheda["tipo"], "serie": scheda["serie"], "fonte": None, "chiave": None,
        "sha256_origine": None, "atto": scheda["atto"], "in_vigore_dal": scheda["in_vigore_dal"]})


def genera_trascrizioni() -> None:
    trascrizione("esenzioni/catalogo-esenzioni", [
        "codice;descrizione",
        "DEMO;Esenzione dimostrativa",
        "T01;Esenzione di prova per patologia",
        "T02;Altra esenzione di prova",
    ], {"tipo": "esenzioni", "fonte": None, "chiave": None, "sha256_origine": None,
        "atto": "Elenco di prova delle esenzioni", "in_vigore_dal": "2026-01-01"})
    trascrizione_lea("allegato-8-malattie-croniche", "esenzioni", {"013", "013.250", "0A31", "0A31.401"})
    trascrizione_lea("allegato-8-prestazioni", "esenzioni-prestazioni", {"013", "0A31"})
    trascrizione_ppip("acn-2022-2024-allegato-6", "acn-prestazioni-aggiuntive",
                      RADICE / "packages" / "reference" / "data" / "trascrizioni" / "ppip")


# --------------------------------------------------------------------------- pacchetti regionali

def genera_regioni() -> list[Path]:
    """I dati d'esempio dei pacchetti regionali: regions/<chiave>/genera.py, con gli strumenti di qui."""
    strumenti = SimpleNamespace(
        RADICE=RADICE, SITO=SITO, scrivi=scrivi, pdf_di_prova=pdf_di_prova,
        pagina_con_link=pagina_con_link, trascrizione=trascrizione, trascrizione_ppip=trascrizione_ppip)
    fatti = []
    for script in sorted(QUI.glob("regions/*/genera.py")):
        spec = importlib.util.spec_from_file_location(f"esempio_{script.parent.name}", script)
        modulo = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(modulo)
        modulo.genera(strumenti)
        fatti.append(script.parent)
    return fatti


if __name__ == "__main__":
    genera_istat()
    genera_aifa()
    genera_icd10im()
    genera_inail()
    genera_trascrizioni()
    regioni = genera_regioni()
    print(f"File d'esempio scritti in {SITO} e {TRASCRIZIONI}, e per {len(regioni)} pacchetti regionali")
