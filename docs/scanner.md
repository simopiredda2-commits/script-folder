# Programma per lo scanner

Il programma che si installa sul PC dello studio, per Windows e per Mac, e comanda lo scanner (D378). Come è fatto, le scelte e che cosa resta sono in D419. Alla fermata del 9/12/2026 è scelto il canale (D432): il programma si abbina allo studio una volta con un codice, come il telefono (D377, D418), e le scansioni passano dal nostro servizio, con ogni browser. Il collegamento dal menu «Allegati», con l'abbinamento, è in D433.

## Che cosa fa

- Comanda gli scanner con NAPS2 SDK: su Windows con WIA, TWAIN e la rete (eSCL), sul Mac con la rete (eSCL). Lo scanner USB sul Mac vuole il driver di Apple, che si aggiunge se serve (D419).
- Ascolta solo sul PC stesso (`http://127.0.0.1:53790/`) e apre nel browser la sua pagina, con:
  - gli scanner trovati;
  - una scansione di prova, con il lato (vetro, alimentatore, fronte e retro), i colori (a colori, in grigi, in bianco e nero) e la risoluzione (150, 200, 300 o 600 dpi; 300 per difetto);
  - l'avvio insieme al computer;
  - i componenti e le loro licenze;
  - l'abbinamento allo studio (D433), con lo stato del collegamento e l'ultima richiesta;
  - la chiusura del programma.
- Abbinato allo studio, aspetta le richieste dagli «Allegati» della cartella: scansiona con lo scanner e le scelte chieste e manda il PDF, oppure dice perché non è riuscita.
- Le pagine diventano un PDF in formato A4.
- Parametri: `--avvio` (avvio con il computer, senza aprire la pagina), `--porta N`, `--senza-browser`, `--simulatore` (scanner simulato, per le prove), `--dati CARTELLA` (dove sta l'abbinamento, per le prove), `--aiuto`.

## Abbinamento allo studio (D433)

1. In Strumenti, sezione «Scanner dei PC», l'amministratore dello studio scrive il nome del PC e crea il codice. Il codice vale 10 minuti, per un PC solo.
2. Copia il testo («Testo da incollare nel programma»): è l'indirizzo del servizio con `/abbina-scanner` e, dopo il «#», il codice.
3. Sul PC, nella pagina del programma, sezione «Abbinamento allo studio», incolla il testo. Il programma controlla il codice e mostra lo studio, il nome del PC, il servizio e fino a che ora vale il codice; con «Abbina» si abbina.
4. Da lì il programma è «Collegato»: manda al servizio gli scanner trovati e aspetta le richieste. Negli «Allegati» di una voce, «Scansiona con lo scanner» sceglie il PC, lo scanner, il lato, i colori e la risoluzione.

La credenziale sta nella cartella dei dati dell'utente (`abbinamento.json`), leggibile solo dall'utente: `%LOCALAPPDATA%` su Windows, `~/Library/Application Support` sul Mac, `$XDG_DATA_HOME` o `~/.local/share` su Linux, nella cartella `programma-per-lo-scanner`. Se il sistema non dice dov'è, il programma si ferma (codice 4) e chiede `--dati CARTELLA`. L'abbinamento si toglie dalla pagina del programma o da Strumenti; se lo toglie lo studio, il programma lo cancella anche dal PC alla domanda successiva.

Il programma si abbina solo al computer stesso (per le prove) e ai servizi scritti nella costruzione, nella proprietà `ServiziConsentiti` di `scanner/Directory.Build.props`, separati da «;». Oggi è vuota: **da completare** alla messa in produzione con il dominio del servizio (D407), costruendo con `-p:ServiziConsentiti=DOMINIO` o scrivendolo nel file. Un testo che porta a un altro indirizzo si rifiuta. Il servizio si chiama solo con https, tranne il computer stesso.

## Come si costruisce e si prova

Prima volta in una sessione in cloud: `scripts/scanner-locale.sh` installa l'SDK di .NET di `scanner/global.json` in `~/.dotnet`, e SANE per le prove; poi `eval "$(scripts/scanner-locale.sh --env)"` in ogni comando che usa `dotnet`.

1. `pnpm --filter @mmg/brand scanner:marchio`: nome, colori e caratteri del programma in `scanner/App/marchio/`, che non entra nel repository. Senza, la costruzione per la distribuzione (`-c Release`) si ferma.
2. In `scanner/` (lì sta `global.json`; dalla radice del repository si userebbe un altro SDK):
   - `dotnet test Tests`: le prove. Su Windows e sul Mac `dotnet test Tests --filter 'Richiede!=SANE'`, perché SANE c'è solo su Linux.
   - `dotnet run --project App -- --simulatore`: il programma con lo scanner simulato.
   - `dotnet publish App -c Release -r RID -o CARTELLA`: il programma costruito, con RID `win-x64`, `osx-arm64` (Mac con processore Apple), `osx-x64` (Mac con processore Intel) o `linux-x64` (solo per le prove).
3. `scripts/scanner-pubblicato.sh CARTELLA [PORTA]` prova il programma costruito: le licenze nella cartella «LICENZE», le librerie di NAPS2 in file separati, il worker su Windows; poi lo accende con lo scanner simulato e una cartella dei dati vuota, controlla che non sia abbinato, fa una scansione fronte e retro e lo chiude.
4. Con il servizio vero, su Linux: `cd scanner && dotnet build App`, poi dalla radice `pnpm --filter @mmg/api exec tsx test/e2e/scanner-programma.ts [PROGRAMMA]`. Avvia il servizio con un database temporaneo, crea il codice come l'amministratore, accende il programma costruito con lo scanner simulato, lo abbina dalla sua pagina, chiede una scansione dagli allegati di una voce, controlla il PDF arrivato, toglie l'abbinamento da Strumenti e guarda che il programma lo cancelli. Si lancia a mano dopo un cambio del protocollo fra programma e servizio.
5. `scripts/scanner-mac.sh CARTELLA USCITA RID` fa l'applicazione per il Mac, con la firma «ad hoc», e il suo archivio ZIP.

Dopo un cambio dei pacchetti: `scanner/licenze.json` si aggiorna (le prove dicono che cosa manca o non torna), poi `pnpm --filter @mmg/brand inventario:componenti` rigenera anche l'inventario del programma (`docs/procedure/inventario-componenti-scanner.cdx.json`).

Le uscite di .NET: `python3 scripts/scanner-dotnet.py` confronta l'SDK fissato in `scanner/global.json` con le uscite pubblicate da Microsoft e diventa rosso se ce n'è una di sicurezza più nuova. Si aggiorna `global.json`, poi le voci «piattaforma» del registro delle licenze, con le impronte, e l'inventario.

## Controlli su GitHub

`.github/workflows/scanner.yml`, a ogni invio che tocca il programma, il marchio o i suoi script, e ogni lunedì:

- le prove su Linux (con lo scanner di prova di SANE), Windows e Mac;
- il programma costruito per Windows, per i Mac con processore Apple e con processore Intel, e provato acceso con lo scanner simulato; sul Mac anche l'applicazione;
- l'archivio del codice sorgente di NAPS2 alla revisione dei pacchetti, con l'impronta;
- i pacchetti con avvisi di sicurezza e le uscite di sicurezza di .NET.

I programmi costruiti restano fra i file della prova per 30 giorni: `programma-scanner-win-x64`, `programma-scanner-osx-arm64`, `programma-scanner-osx-x64` e `sorgente-naps2`.

## Come si distribuisce

- Il programma va sempre insieme all'archivio del codice sorgente di NAPS2 (`sorgente-naps2-….tar.gz`): lo chiede la licenza LGPL di NAPS2 SDK (D419). Le librerie di NAPS2 restano in file separati, che chi usa il programma può sostituire.
- **Firma.** Un certificato di firma del codice per Windows intestato a SCRIPT, e l'iscrizione di SCRIPT al programma per sviluppatori di Apple per la firma e la notarizzazione su Mac. Sono atti di SCRIPT, dopo la sua costituzione (D378). Con la firma vera sul Mac, il programma vuole il permesso «com.apple.security.cs.allow-jit», come ogni programma .NET non compilato in anticipo (Microsoft, «Publish .NET apps for macOS», https://learn.microsoft.com/dotnet/core/deploying/macos).
- **Senza firma**, per le prove dello studio:
  - Windows: al primo avvio compare «Windows ha protetto il PC»; si apre con «Ulteriori informazioni» e poi «Esegui comunque».
  - Mac: il programma ha la firma «ad hoc», che basta per avviarlo sui processori Apple ma non è controllata da Apple. Al primo avvio macOS lo blocca; si apre da Impostazioni di Sistema › Privacy e sicurezza, sezione Sicurezza, con «Apri comunque» (guida di Apple «Aprire un'app da uno sviluppatore non identificato», https://support.apple.com/guide/mac-help/mh40616/mac). Apple lo sconsiglia per i programmi che non ha controllato: con la firma e la notarizzazione l'avviso non c'è più.

## Licenze

Il registro è `scanner/licenze.json`. Contiene:

- i pacchetti del programma e delle prove;
- i runtime di .NET per ogni sistema;
- il contenuto del worker di NAPS2 a 32 bit (`NAPS2.Worker.exe`), con il suo runtime.

Le prove lo confrontano con i lockfile, con i dati dei pacchetti, con quello che l'SDK scarica e con il file del worker (`scanner/Tests/LicenzeTests.cs`). La prova del registro in `packages/brand` (`packages/brand/test/scanner.test.ts`) controlla tre cose: che le licenze siano permissive, tranne la LGPL per NAPS2; i testi delle licenze; l'inventario.

Il programma ha la cartella «LICENZE» (nell'applicazione per il Mac sta fra le risorse, in `Contents/Resources/LICENZE`: in `Contents/MacOS` la firma la scambierebbe per codice), con:

- i testi delle licenze;
- gli avvisi dei pacchetti e dei runtime, così come sono nei pacchetti;
- `TERZE-PARTI.txt`, con tutti i componenti.

La pagina del programma mostra i componenti del sistema per cui è costruito.

## Non provato

- Scanner veri (WIA, TWAIN, eSCL): li prova lo studio, prima su Windows con il suo scanner, poi sul MacBook.
- La firma vera.
- I PC dello studio. Windows e Mac li prova solo GitHub, con lo scanner simulato.
- L'abbinamento e le richieste dagli «Allegati» con il servizio vero sono provati su Linux (`scanner-programma.ts`); su Windows e sul Mac li prova lo studio, con il programma costruito da GitHub e il dominio scritto in `ServiziConsentiti`.
- I proxy e i firewall degli studi: le domande restano aperte 25 secondi, sotto i tempi soliti dei proxy, e il programma riprova da solo se la connessione cade.
