# Messa in produzione

Bozza (D407) di come si prepara il server per il primo studio, sul Virtual Data Center di Aruba Cloud a Bergamo (D393, D395), e di come lo si tiene in esercizio. I file di configurazione e i comandi sono in `deploy/`; le misure «esercizio» dell'accordo sul trattamento dei dati (`docs/contratti/accordo-trattamento-dati.md`, allegato III) sono in fondo, una per una. Il contratto con Aruba, il suo accordo sul trattamento dei dati e l'acquisto li fa SCRIPT, dopo la partita IVA; le scelte di SCRIPT sono segnate «scelta di SCRIPT».

## Che cosa serve prima

- **Il Virtual Data Center** (D395): un Cloud Server con Ubuntu 24.04 LTS e un Block Storage Performance per i dati, che cresce di volta in volta.
- **Due contenitori dell'Object Storage** in un'altra regione italiana, creati con l'**Object Lock in modalità «Compliance»**: 30 giorni per i salvataggi, 13 mesi per il registro degli amministratori. L'Object Lock si sceglie solo quando si crea il contenitore; in «Compliance» nessuno può togliere o cambiare un file prima della scadenza, neanche il titolare dell'account (guida di Aruba Cloud «S3 Browser - Enabling S3 Object Lock», letta l'8/12/2026). Così chi entrasse nel server con le sue credenziali non potrebbe cancellare i salvataggi ([Malware e ransomware](malware-ransomware.md)).
- **La clausola del terzo beneficiario di Aruba** (clausola 7.7, lettera e, dell'accordo sul trattamento): chiesta ad Aruba per iscritto e concessa prima del primo studio vero. Senza, i dati veri non vanno su Aruba ma su un altro fornitore in Italia che la concede (D450, `docs/avvocato.md`, punto 8).
- **L'assicurazione di SCRIPT** per la responsabilità civile e i rischi informatici, in vigore prima del primo studio vero (D450).
- **Un'altra macchina piccola** per il controllo da fuori, fuori dal Virtual Data Center (un server virtuale in un'altra regione o di un altro fornitore nell'Unione europea): scelta di SCRIPT.
- **Un nome** per il servizio nel dominio di SCRIPT, con il record verso l'indirizzo del server, e **una casella di posta** per gli allarmi.
- **Le chiavi**, fatte su un computer di SCRIPT e mai sul server:
  - la coppia di chiavi dei salvataggi (`age-keygen -o chiave-salvataggi.age`; la pubblica con `age-keygen -y`): sul server va solo la pubblica, la privata serve per ripristinare;
  - la frase del disco cifrato dei dati;
  - `APP_ENCRYPTION_KEY` (`openssl rand -base64 32`), che sta anche sul disco cifrato.

  Di ognuna due copie fuori linea, in due luoghi diversi (dove e chi le custodisce: scelta di SCRIPT). Senza la chiave privata i salvataggi non si aprono; senza `APP_ENCRYPTION_KEY` un ripristino perde i segreti del secondo fattore e le credenziali dei servizi ([Salvataggio e ripristino](salvataggio-ripristino.md)).

- **Gli amministratori designati** (allegato III): ognuno con un utente personale sul server, la sua chiave SSH e un'app per i codici del secondo fattore. Chi sono: scelta di SCRIPT.

## Come è fatto il server

| Dove                              | Che cosa                                                                                                                                            |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/srv/mmg`, disco cifrato (LUKS2) | `postgresql/` (i dati di Postgres), `segreti/` (`servizio.env`, `migrazioni.env`, `rclone.conf`), `banche-dati/`. Si apre a mano dopo ogni riavvio. |
| `/opt/mmg`                        | `node/` (Node 22), `repository/` (clone a specchio, sola lettura), `rilasci/COMMIT/`, `attuale` (il rilascio in servizio).                          |
| `/etc/mmg`                        | `salvataggi.conf`, `allarme.conf`, `allarme.netrc`, `disco.conf`, `chiave-salvataggi.pub`: niente che apra i dati.                                  |
| Porte aperte                      | 22 (SSH, solo amministratori), 80 (rinvio a HTTPS e certificato), 443. Servizio (3001) e database (5432) ascoltano solo sul server.                 |
| Servizi                           | `mmg-servizio` (avviato da `apri-disco`), Postgres, nginx; i timer `mmg-salvataggio` (1:30), `mmg-controllo` (5 minuti), `mmg-registro` (notte).    |

Gli esempi della configurazione sono in `deploy/esempi/`, con proprietario e permessi di ogni file; i valori in maiuscolo sono da sostituire.

## Installazione

1. **Sistema.** Ubuntu 24.04 LTS aggiornato, fuso orario UTC, nessuna area di scambio (swap) sul disco del sistema, che non è cifrato. Pacchetti: `apt-get install nginx certbot postgresql-16 age rclone zstd auditd libpam-google-authenticator cryptsetup nftables python3 git curl unattended-upgrades`. Gli aggiornamenti di sicurezza si installano da soli (`unattended-upgrades`, senza riavvio automatico: il riavvio chiede di aprire il disco).
2. **Amministratori e SSH.** Un utente per persona, nei gruppi `sudo` e `mmg-amministratori`, con la sua chiave in `~/.ssh/authorized_keys`. Ognuno lancia `google-authenticator` nel suo utente (codici a tempo) e registra il codice nell'app. `deploy/ssh/mmg.conf` in `/etc/ssh/sshd_config.d/`; in `/etc/pam.d/sshd` si toglie `@include common-auth` e si aggiunge `auth required pam_google_authenticator.so`. Prima di chiudere la sessione aperta si prova un accesso nuovo: chiave e codice sì; senza codice, con la password o come root no.
3. **Firewall.** `deploy/nftables.conf` in `/etc/nftables.conf`, poi `systemctl enable --now nftables`.
4. **Registri.** `deploy/journald/mmg.conf` in `/etc/systemd/journald.conf.d/`; `deploy/registro-amministratori/mmg.rules` in `/etc/audit/rules.d/`, poi `augenrules --load`. Gli amministratori non scrivono dati dei pazienti nei comandi: auditd registra i comandi con i loro argomenti.
5. **Disco dei dati.** `cryptsetup luksFormat --type luks2 DISCO` con la frase del disco, `cryptsetup open DISCO mmg-dati`, `mkfs.ext4 /dev/mapper/mmg-dati`, `mount /dev/mapper/mmg-dati /srv/mmg`; poi `segreti/` (root, 750, gruppo `mmg`), `banche-dati/` (utente `mmg`), `postgresql/` (utente `postgres`). Il disco non va in `/etc/fstab` né in `/etc/crypttab`: si apre con `apri-disco`.
6. **Postgres.** Il gruppo di database creato dal pacchetto si sostituisce con uno sul disco cifrato, che non parte da solo: `pg_dropcluster 16 main --stop`, `pg_createcluster 16 main -d /srv/mmg/postgresql/16/main --locale C.UTF-8 --start-conf manual`; `deploy/postgres/mmg.conf` in `/etc/postgresql/16/main/conf.d/`; `systemctl start postgresql@16-main`; il ruolo `mmg` con la sua password e il database `mmg` di sua proprietà (`createuser --pwprompt mmg`, `createdb -O mmg mmg`), come in sviluppo; poi il ruolo del servizio, con un'altra password (`createuser --pwprompt mmg_servizio`). `mmg` applica le migrazioni ed è il proprietario delle tabelle; il servizio usa `mmg_servizio`, che legge e scrive i dati ma non può spegnere i trigger che proteggono registro e storico, né cambiare o svuotare le tabelle (D442). I permessi di `mmg_servizio` li dà `pnpm db:migrate`, a ogni rilascio.
7. **Node.** L'ultimo Node 22 da nodejs.org, controllato con `SHASUMS256.txt` e la sua firma, in `/opt/mmg/node`; `corepack enable` per pnpm, nella versione scritta in `package.json`.
8. **Repository.** Una chiave di sola lettura del repository (chiave di deploy su GitHub) per root; `git clone --mirror INDIRIZZO /opt/mmg/repository`.
9. **Configurazione.** Dai file di `deploy/esempi/`: `servizio.env`, `migrazioni.env` (root:root, 600) e `rclone.conf` in `/srv/mmg/segreti/`; `salvataggi.conf`, `allarme.conf`, `allarme.netrc`, `disco.conf` e la chiave pubblica dei salvataggi in `/etc/mmg/`. Utente `mmg` di sistema, senza accesso: `useradd --system --no-create-home --shell /usr/sbin/nologin mmg`.
10. **Primo rilascio.** `sudo deploy/rilascio COMMIT` da una copia del repository (dopo, sempre `/opt/mmg/attuale/deploy/rilascio`): prende il commit, installa le dipendenze bloccate, costruisce l'interfaccia, applica le migrazioni, installa le unità di systemd, accende i timer e avvia il servizio. Poi `pnpm studio:crea` con i dati dello studio ([Strumenti e amministrazione](../amministrazione.md)), con le variabili di `servizio.env` e, sopra, di `migrazioni.env` (`set -a; . /srv/mmg/segreti/servizio.env; . /srv/mmg/segreti/migrazioni.env; set +a`): così si lanciano i comandi dal server che applicano le migrazioni (`studio:crea`, `banche-dati:importa`, `banche-dati:aggiorna`) o spengono i trigger (`studio:cancella`), perché il ruolo del servizio non può (D442).
11. **nginx e certificato.** Con il sito di nginx del pacchetto ancora acceso: `certbot certonly --webroot -w /var/www/html -d NOME_DEL_SERVER`. Poi `deploy/nginx/mmg.conf` in `/etc/nginx/sites-available/`, con il nome al posto di `NOME_DEL_SERVER`, collegato in `sites-enabled`; il sito del pacchetto si toglie; `nginx -t` e `systemctl reload nginx`. Il rinnovo lo fa il timer di certbot, con la stessa cartella.
12. **La macchina del controllo da fuori.** Ubuntu 24.04 con la stessa configurazione di SSH; un utente di sistema `mmg-controllo`; la cartella `deploy` del repository in `/opt/mmg-controllo/deploy` (`git archive COMMIT deploy`); `deploy/esempi/controllo.conf` in `/etc/mmg-controllo/controllo.conf`; le unità di `deploy/controllo-esterno/` in `/etc/systemd/system/`, poi `systemctl enable --now mmg-controllo-esterno.timer`.
13. **Programma per lo scanner.** Si costruisce con il nome del server fra i servizi a cui si abbina: in `scanner/`, `dotnet publish App -c Release -r RID -o CARTELLA -p:ServiziConsentiti=NOME_DEL_SERVER`, per `win-x64`, `osx-arm64` e `osx-x64`, oppure con il nome scritto in `ServiziConsentiti` di `scanner/Directory.Build.props` e costruito da GitHub. Poi la firma e la distribuzione con il codice sorgente di NAPS2 ([Programma per lo scanner](../scanner.md), D433). Senza il nome, il programma si abbina solo al computer su cui gira.

## Prove prima del primo studio

Si fanno sul server vero, si scrivono nel registro in fondo e si rifanno dopo ogni cambiamento della configurazione. Da qui non si possono fare: il server non c'è ancora.

1. **Accesso**: SSH con chiave e codice sì; senza codice, con la password, come root, da un utente fuori da `mmg-amministratori` no. Da fuori, solo le porte 22, 80 e 443 rispondono.
2. **HTTPS**: `http://` rimanda a `https://`; TLS 1.2 e 1.3 soli; in risposta `Strict-Transport-Security`, e sulla pagina le regole di sicurezza (`Content-Security-Policy`, `X-Frame-Options`, `Referrer-Policy`).
3. **Salvataggi**: `systemctl start mmg-salvataggio` mette un salvataggio e il suo riepilogo nel contenitore; `select * from pg_stat_archiver` mostra il giornale archiviato senza errori; togliere un file del contenitore con le credenziali del server non riesce (Object Lock). Poi la prima prova di ripristino, su un'altra macchina ([Salvataggio e ripristino](salvataggio-ripristino.md)). Il caricamento nei contenitori con l'Object Lock non è provato con l'Object Storage vero: la prova lo controlla.
4. **Allarmi**: `systemctl stop mmg-servizio` → dopo due minuti l'allarme del controllo da fuori e, entro cinque, quello del controllo sul server; riavviato il servizio, i due messaggi di ritorno.
5. **Riavvio**: dopo `reboot` servizio e database restano fermi e arriva l'allarme «disco non aperto»; `apri-disco` riporta tutto.
6. **Registro**: il giorno dopo, nel contenitore del registro c'è il giorno prima; `verifica-catena`, sulla macchina con la chiave privata, dice zero errori.
7. **Scanner**: sul PC dello studio, il programma costruito con il nome del server si abbina con il codice di Strumenti, sezione «Scanner dei PC», e una scansione chiesta dagli «Allegati» arriva nella cartella; un testo con un altro indirizzo si rifiuta.

## Esercizio

| Quando            | Che cosa                                                                                                                                                                                                   |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sempre, da solo   | Giornale delle modifiche archiviato almeno ogni 15 minuti; controllo sul server ogni 5 minuti e da fuori ogni minuto, con l'allarme per email; aggiornamenti di sicurezza; rinnovo del certificato.        |
| Ogni notte        | Salvataggio completo alle 1:30 e pulizia di ciò che ha più di 31 giorni; registro degli amministratori del giorno prima; aggiornamento delle banche dati (`BANCHE_DATI_AGGIORNAMENTO`).                    |
| Ogni mese         | Prova di ripristino sui salvataggi veri; `verifica-catena`; disponibilità del mese da `esiti.csv` del controllo da fuori (livelli di servizio); riavvio per gli aggiornamenti in sospeso, in manutenzione. |
| Ogni anno         | Riesame delle misure dell'allegato III e dell'elenco degli amministratori; prova del ripristino da zero su un server nuovo, con questa procedura.                                                          |
| Quando uno lascia | Si toglie l'utente dal gruppo `mmg-amministratori` e si cancella con la sua chiave e il suo secondo fattore; si cambiano le frasi e le chiavi che conosceva.                                               |

Gli aggiornamenti del programma seguono [Aggiornamenti](aggiornamenti.md), con `rilascio`.

## Misure «esercizio» dell'allegato III

| Misura                                                                                             | Dove                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Disco dei dati cifrato                                                                             | LUKS2 su `/srv/mmg`, aperto a mano con `apri-disco`; i segreti del servizio stanno lì. nginx non scrive file temporanei sul disco del sistema (`proxy_request_buffering off`, `proxy_max_temp_file_size 0`).     |
| Salvataggi cifrati sul server prima di uscire, con la chiave di SCRIPT                             | `deploy/salvataggi`: compressi con zstd e cifrati con age per la chiave pubblica; la privata non sta sul server.                                                                                                 |
| Controllo da fuori ogni minuto, con l'allarme                                                      | `deploy/controllo-esterno/controlla` sull'altra macchina; allarme dopo due risposte sbagliate di fila; certificato in scadenza.                                                                                  |
| Aggiornamenti di sicurezza                                                                         | `unattended-upgrades`; il controllo avvisa quando serve un riavvio; [Vulnerabilità](vulnerabilita.md).                                                                                                           |
| Salvataggio completo ogni giorno, giornale almeno ogni ora, 30 giorni in un'altra regione italiana | `mmg-salvataggio.timer`, `archive_timeout = 15min`, Object Lock di 30 giorni e pulizia dopo 31; il controllo dà l'allarme se un file del giornale aspetta più di un'ora o l'ultimo salvataggio ha più di 26 ore. |
| Prova di ripristino ogni mese, con l'esito scritto                                                 | [Salvataggio e ripristino](salvataggio-ripristino.md), con `ripristina` e `ripristino:verifica`.                                                                                                                 |
| Amministratori designati, credenziali personali e secondo fattore                                  | `deploy/ssh/mmg.conf`: utente personale, chiave e codice a tempo; niente password e niente root.                                                                                                                 |
| Solo HTTPS e SSH degli amministratori aperti; database non raggiungibile da fuori                  | `deploy/nftables.conf`, `deploy/nginx/mmg.conf`, `listen_addresses = 'localhost'`.                                                                                                                               |
| Registri degli accessi degli amministratori completi, inalterabili, tenuti 12 mesi                 | journald e auditd; `deploy/registro-amministratori/esporta` ogni notte, con la catena delle impronte, nel contenitore con l'Object Lock di 13 mesi; `verifica-catena`.                                           |
| Postazioni di SCRIPT cifrate; procedure approvate; riesame annuale                                 | Scelta e impegno di SCRIPT: le postazioni con la cifratura del disco del sistema operativo; le procedure di questa cartella approvate e datate ([README](README.md)); il riesame nella tabella sopra.            |

## Registro

| Data | Chi | Che cosa (installazione, prova, cambiamento) | Esito |
| ---- | --- | -------------------------------------------- | ----- |
