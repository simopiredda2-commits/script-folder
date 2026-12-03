# sync – banche dati pubbliche

Lo script scarica le banche dati pubbliche che servono all'ambiente di test della cartella clinica e le tiene aggiornate. Va lanciato una volta a mano e poi ogni notte in automatico.

È il prototipo del requisito "le banche dati si aggiornano da sole ogni giorno". Usa solo la libreria standard di Python (3.9 o più recente) e non contiene dati di pazienti.

## Cosa scarica

| Fonte | Cosa | Stato al 17/11/2026 |
|---|---|---|
| `aifa_liste` | AIFA: anagrafica dei farmaci, classe A e H, liste di trasparenza, carenze, registri e piani (18 CSV) | verificata, ripassata il 3/12/2026 |
| `aifa_note_pt` | AIFA: piani terapeutici che sostituiscono alcune note (PDF) | verificata, ripassata il 3/12/2026 |
| `aifa_elenco_note` | AIFA: elenco delle note, in vigore e abolite (pagina osservata: nota nuova, titolo cambiato, nota uscita dall'elenco; D326) | verificata il 3/12/2026 |
| `salute_icd9cm` | Ministero della Salute: manuale ICD-9-CM 2007 (PDF) e tabella sintetica dei codici; i dati entrano da una trascrizione controllata (D186) | da confermare al primo giro |
| `salute_lea_allegati` | Ministero della Salute: testo del DPCM 12/1/2017 sui LEA aggiornato e i suoi allegati, dalla pagina «Il DPCM e gli allegati» (19 PDF, compresi i cinque della Gazzetta del 2017 su trovanorme); i dati entrano dalle trascrizioni controllate, che dicono il file da cui vengono (D327) | verificata il 3/12/2026, con un servizio che legge le pagine: il sito blocca questo ambiente |
| `salute_nsis_class` | Ministero della Salute: ICD-10-IM, elenco sistematico e tabella di transcodifica da e verso ICD-9-CM (licenza CC BY-NC-ND 4.0, D311) | verificata l'1/12/2026 |
| `istat_comuni` | ISTAT: elenco dei comuni (link permanente) | verificata |
| `inail_comuni` | INAIL, certificato di infortunio: comuni con i periodi di validità, ASL, CAP e sedi INAIL (un file, tre fogli letti per nome; chiave fissa, D318) | verificata il 2/12/2026 |
| `inail_nazioni` | INAIL, certificato di infortunio: nazioni e cittadinanze (chiave fissa, D318) | verificata il 2/12/2026 |

Le fonti di una regione (DPC, catalogo delle prestazioni, bollettino) stanno nel suo pacchetto, in `regions/<chiave>/fonti.json`, con il suo `LEGGIMI.md` (D292): lo script le legge insieme a `fonti.json`.

"Da confermare" vuol dire che ho trovato la pagina ma non ho potuto controllare i link: dal mio ambiente i siti ufficiali sono bloccati. Se un indirizzo non torna, il rapporto lo segna come errore e lo correggiamo in `fonti.json`.

Restano fuori, perché non sono file da scaricare:
- la banca dati Farmadati, che è a licenza;
- i servizi delle regioni (anagrafe degli assistiti, ricette), SAC, Fascicolo sanitario e INPS, che sono servizi con credenziali;
- le esenzioni, per cui non ho trovato un file strutturato ufficiale (l'ICD-9-CM è nel PDF del manuale: si trascrive, D186).

I dettagli sono in `fonti.json`, alla voce `non_scaricabili`.

## Primo giro

```sh
cd sync
python3 banche_dati.py --prova                                   # elenca i file, non scarica nulla
python3 banche_dati.py --dest ~/dati-pubblici --contatto tua@email.it
```

`--contatto` mette la tua email nello User-Agent, così i gestori dei siti sanno chi scarica. Lo script lascia 1,5 secondi fra una richiesta e l'altra.

Sul Mac, se compare un errore di certificato con il Python scaricato da python.org, esegui una volta *Install Certificates.command* nella cartella Applicazioni › Python 3.x. Non disattivare la verifica.

## Cosa produce

```
dati-pubblici/
  correnti/<fonte>/<file>             la versione in uso, che ha passato i controlli
  archivio/<fonte>/<data>/<file>      ogni versione diversa, mai sovrascritta
  stato.json                          per ogni file: origine, impronta SHA-256, righe, colonne,
                                      ultimo controllo riuscito alla fonte (controllato_il)
  registro.jsonl                      una riga per ogni download: da dove, quando, impronta, esito
  rapporti/<data_ora>.md              il rapporto di ogni giro
  rapporti/<data_ora>.json            lo stesso rapporto per il programma che importa
  ultimo-rapporto.md                  copia dell'ultimo rapporto
  ultimo-rapporto.json                copia dell'ultimo rapporto in JSON
```

Il rapporto in JSON ha l'identificativo del giro (`giro`), l'inizio e la fine, le fonti elaborate e una riga per ogni file con il suo esito: `invariato`, `nuovo`, `aggiornato`, `da_verificare`, `errore`, `registrato`. Le ore hanno i millisecondi, così due giri vicini restano distinguibili. Il programma lo legge dopo ogni giro (`pnpm banche-dati:aggiorna`, D156).

I nomi in `correnti/` non hanno date: `Classe-A_per_principio-attivo_30-6-2026.csv` diventa `3815901_Classe-A_per_principio-attivo.csv`. Il numero davanti è la cartella AIFA di origine, e serve a distinguere file con lo stesso nome. Così l'applicazione legge sempre lo stesso percorso. Una data comincia dove prima non c'è una cifra: `elenco-farmaci-MR-l648_25.11.2026.csv` (legge 648/1996) diventa `4308001_elenco-farmaci-MR-l648.csv`; fino al 3/12/2026 il programma toglieva anche «48» (D326).

## I controlli

Un file nuovo entra in `correnti/` solo se:
- è davvero del tipo atteso, e non per esempio una pagina di errore travestita da CSV;
- è scaricato per intero;
- il numero di righe non cambia più del 20% rispetto alla versione in uso;
- le colonne sono le stesse. Le date dentro i nomi delle colonne vengono ignorate.

Se un controllo non passa, il file resta in `archivio/`, la versione precedente resta in uso e il rapporto lo segna **da verificare**. Dopo averlo guardato, puoi metterlo in uso con:

```sh
python3 banche_dati.py --dest ~/dati-pubblici --accetta aifa_liste/825643_Lista_farmaci_equivalenti.csv
```

Il rapporto segnala anche:
- un file che sparisce dalla pagina ufficiale;
- una pagina che non ha più file da scaricare;
- un atto nuovo sul Bollettino regionale;
- in una pagina osservata, un titolo cambiato (per esempio una nota AIFA che diventa «abolita») e, dove la fonte ha `segnala_spariti`, un link che esce dalla pagina o ci torna. Ogni cambiamento si segnala una volta sola.

Una pagina osservata può avere tre opzioni, pensate per l'indice di un bollettino (D328):
- `segui`: un'espressione sugli indirizzi; i link si leggono nelle pagine collegate alla prima che la rispettano (per esempio la sezione degli atti e i supplementi del numero corrente), al più 20. Una pagina seguita che non si legge è un errore nel rapporto, le altre si leggono lo stesso;
- `titolo_dopo_il_link`: il titolo di un link comprende il testo che lo segue fino al link successivo;
- `riconosci_dal_titolo`: un atto si riconosce dal titolo e non dall'indirizzo, perché nel numero corrente lo stesso indirizzo passa a un altro atto ogni settimana. Non va con `segnala_spariti`: gli atti di un numero escono tutti al numero dopo.

Una pagina che non dichiara la codifica si legge in UTF-8 o, se non lo è, in Windows-1252. Se l'indirizzo di una pagina osservata ha l'anno (`{anno}`), a gennaio, finché la pagina dell'anno nuovo non c'è, si legge quella dell'anno prima e il rapporto lo dice.

I PDF vanno comunque estratti e controllati prima di usarne i dati.

Una fonte con `verifica_sempre` (oggi gli allegati dei LEA) ha un controllo in più, perché i suoi dati si trascrivono a mano. Il primo giro registra i file; dopo, ogni file nuovo o cambiato resta in `archivio/`, la versione in uso non cambia e il rapporto lo segna **da verificare**, anche se passa gli altri controlli, finché una persona non lo accetta con `--accetta`. Accettato il file nuovo, l'importazione segna superata la trascrizione della versione di prima e chiede quella nuova; i dati già importati restano in uso finché non entra la trascrizione nuova (D327).

Codici di uscita: `0` tutto a posto, `1` almeno un errore, `2` file da verificare a mano. Servono per farsi avvisare da cron o dal sistema di monitoraggio.

## Ogni notte

Sul Mac con launchd, salva questo file come `~/Library/LaunchAgents/it.script.banche-dati.plist`, sostituendo `TUO_UTENTE`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>it.script.banche-dati</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/python3</string>
    <string>/Users/TUO_UTENTE/PERCORSO_DEL_REPOSITORY/sync/banche_dati.py</string>
    <string>--dest</string><string>/Users/TUO_UTENTE/dati-pubblici</string>
  </array>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>10</integer></dict>
  <key>StandardOutPath</key><string>/Users/TUO_UTENTE/dati-pubblici/sync.log</string>
  <key>StandardErrorPath</key><string>/Users/TUO_UTENTE/dati-pubblici/sync.log</string>
</dict>
</plist>
```

Poi attivalo con:

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/it.script.banche-dati.plist
```

Se a quell'ora il Mac dorme, il giro parte al risveglio. Tieni le cartelle fuori da Documenti e Scrivania: macOS può negare l'accesso ai processi lanciati in automatico.

Su un server Linux con cron:

```
10 3 * * * /usr/bin/python3 /opt/banche-dati/sync/banche_dati.py --dest /var/lib/dati-pubblici >> /var/log/banche-dati.log 2>&1
```

## Prove

```sh
python3 -m unittest -v test_banche_dati
```

Le prove girano su un server finto in locale e coprono:
- il primo download;
- il giro senza cambiamenti;
- un file con un nome nuovo;
- un file oltre la soglia;
- l'accettazione a mano;
- un file sparito dalla pagina;
- una pagina di errore al posto del CSV;
- un archivio guasto;
- gli atti nuovi sul Bollettino;
- il Bollettino di una regione com'è sul suo sito, con la fonte vera del pacchetto e un sito finto: l'indice del numero corrente con la sezione degli atti e i supplementi, in Windows-1252, con il titolo dopo il link; lo stesso indirizzo che passa a un altro atto; un supplemento che non si legge; a gennaio il numero dell'anno prima;
- le opzioni delle pagine osservate scritte male in `fonti.json`;
- i titoli cambiati e i link usciti dalla pagina o tornati, in una pagina osservata;
- gli allegati dei LEA: link del Ministero e di trovanorme, nome del file dalla risposta, primo giro registrato e file cambiato da verificare (`verifica_sempre`).

## Avvertenze

- **Uso dei dati.** Servono solo per l'ambiente di test. In produzione le regole sui farmaci useranno la banca dati a licenza e i servizi regionali, e il controllo finale delle ricette resta del SAC.
- **Anagrafica AIFA.** AIFA avverte che i dati dell'anagrafica sono provvisori e hanno finalità solo descrittive.
- **Licenza AIFA.** I dati AIFA sono rilasciati con licenza CC BY 4.0, che chiede di citare la fonte.
- **Dati personali.** Non mettere dati di pazienti in queste cartelle.
