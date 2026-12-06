# Decisioni

Le scelte prese senza Simone, ognuna con il motivo e con che cosa toccare per cambiarla.

## Tappa 0 – Preparazione

**D1 · Un branch per blocco.** `tappe-0-2`, `tappe-3-4`, `tappe-5-6`, ognuno con la sua pull request verso `main`. Nomi che dicono cosa contengono. Il branch di sessione assegnato dall'ambiente non aveva commit e non serve.

**D2 · Hook di avvio sincrono.** `scripts/avvio-sessione.sh`, impronte delle dipendenze in `node_modules/.avvio-sessione.sha256`. Sincrono: la sessione parte solo con database e dipendenze pronti, senza corse. Le impronte dentro `node_modules` spariscono con i pacchetti, quindi non si salta mai un'installazione necessaria.

**D3 · Credenziali locali del database.** Utente `mmg`, password `mmg`, con CREATEDB. Solo sviluppo, non un segreto. CREATEDB serve alle prove, che creano e cancellano database temporanei per provare le migrazioni da zero.

**D4 · Prefisso dei pacchetti `@mmg/`.** Il nome del prodotto non può stare fuori da `packages/brand` (regola 6); `mmg` descrive il dominio ed è coerente con utente e database.

## Tappa 1 – Scheletro

**D5 · TypeScript 6.0 e non 7.0.** typescript-eslint 8.73 (l'ultima) dichiara `typescript >=4.8.4 <6.1.0`: con la 7 il lint con controllo dei tipi non è supportato. Si passa alla 7 quando typescript-eslint la supporta.

**D6 · ESLint 10.** La 9 risulta «no longer supported» su npm (verificato il 18/11/2026). typescript-eslint e il plugin di React per gli hook supportano la 10; il plugin jsx-a11y dichiara solo fino alla 9: per l'accessibilità si usano le prove con axe-core (tappa 6).

**D7 · Vitest come test runner.** Diffuso, nativo per TypeScript e per Vite, un solo comando per tutto il monorepo con i progetti (`vitest.config.ts` alla radice).

**D8 · Fastify per il servizio applicativo.** Diffuso, stabile, con prove senza aprire porte (`app.inject`). Validazione degli ingressi con zod.

**D9 · Drizzle per lo schema, esecutore delle migrazioni nostro.** Drizzle ORM dà le query tipizzate; drizzle-kit genera le migrazioni SQL versionate in `apps/api/migrations/`. Le applica `apps/api/src/db/migrate.ts`, che in più rifiuta una migrazione modificata o sparita dopo essere stata applicata. Motivo in più: il migratore di Drizzle vuole un'opzione il cui nome contiene la parola vietata dalla regola 6, e la guardia sul nome l'ha trovata. Per ciò che lo schema non esprime (trigger, permessi) si scrive SQL a mano con `drizzle-kit generate --custom`.

**D10 · React con Vite per l'interfaccia.** Diffusi e stabili. Il titolo della pagina lo inserisce `vite.config.ts` da `brand.ts`, così `index.html` non contiene il nome.

**D11 · Interfaccia solo con tema chiaro.** I requisiti chiedono testo grande e contrasto alto, non un tema scuro. I colori di stato (errore, avviso, esito) e i neutri sono scelti da me e controllati da una prova di contrasto WCAG AA; i colori di marchio sono quelli di SCRIPT. Il tema scuro esiste solo per il logo.

**D12 · Pazienti inventati che non possono essere reali.** Codice fiscale costruito con il DM 23/12/1976 (testo letto su def.finanze.it), con luogo di nascita `X001`–`X999`: la Z è degli Stati esteri e ai comuni sono assegnati codici dalla A alla M (Wikipedia, «Codice catastale»), quindi nessuna persona reale ha la X in dodicesima posizione. Email su `example.org` (dominio riservato, RFC 2606), telefoni con prefisso `000`. Da riverificare sul file ISTAT dei comuni alla tappa 5.

**D13 · Proposte di logo nella tavolozza di SCRIPT.** Segno in luce `#4D6BFE`, nome in testo `#0E1435`; su fondo scuro `#8FA0FF` e bianco. Folder si presenta come prodotto di SCRIPT; il blu `#1F3A9E` dei prototipi era un segnaposto. Contrasti calcolati: 4,33:1 su bianco e 7,38:1 sul fondo scuro (sopra il 3:1 richiesto per gli elementi grafici).

**D14 · Niente CAP nei pazienti inventati.** I CAP che avevo in mente non venivano da una fonte letta. Le sigle di provincia dei capoluoghi piemontesi restano, da riscontrare con il file ISTAT alla tappa 5.

**D15 · «by SCRIPT» come testo, con accanto il simbolo ufficiale.** Il simbolo è il file `script_simbolo.svg` usato identico; è decorativo (testo alternativo vuoto) perché il testo dice già SCRIPT.

**D16 · CI a ogni push e su ogni pull request verso `main`.** Così un errore si vede prima di aprire la pull request. Due lavori: TypeScript (lint, tipi, prove con Postgres 16 come servizio) e Python (prove di `sync/`).

**D17 · Un database temporaneo per ogni file di prova.** `mmg_test_<casuale>`, creato con le migrazioni e cancellato alla fine; quelli rimasti da un giro interrotto si cancellano all'avvio delle prove. Le prove non si disturbano e partono sempre da zero. Senza `DATABASE_URL` le prove del database falliscono, non si saltano.

## Tappa 2 – Modello, ruoli e accesso

**D18 · Medicina di gruppo come autorizzazione, non come ruolo.** Studio di tipo «gruppo», un archivio per titolare, segreteria condivisa. Un collega vede i pazienti di un altro titolare solo con un'autorizzazione (`archive_grant` di tipo `group_colleague`) data dal titolare, con periodo e motivo. I requisiti dicono «condizioni da definire»: è una domanda della fermata. Per cambiarle si tocca `can()` in `packages/domain/src/permissions.ts`.

**D19 · Durate dell'accesso.** Sessione al massimo 12 ore (una giornata di ambulatorio), passaggio fra password e codice 5 minuti. TOTP con HMAC-SHA1, 6 cifre, 30 secondi, tolleranza di un intervallo prima e dopo: è il profilo che leggono tutte le app di autenticazione diffuse. Non sono soglie dei requisiti ma parametri tecnici; si cambiano in `.env` (`SESSION_MAX_HOURS`) e in `apps/api/src/auth/service.ts`.

**D20 · Soglie di sicurezza vuote, «da completare».** Minuti di inattività prima del blocco, tentativi falliti prima del blocco dell'utente, durata del blocco: i requisiti non li fissano. Sono impostazioni dello studio (`studio.idle_lock_minutes`, `max_failed_logins`, `failed_login_lock_minutes`), vuote per difetto; i meccanismi sono provati con valori di prova. Domanda della fermata.

**D21 · Sostituto e colleghi non esportano e non leggono il registro.** I dati sono del titolare; il sostituto lavora sull'archivio, firma a nome suo, ma l'esportazione completa e il registro degli accessi restano al titolare.

**D22 · Segreteria con il minimo indispensabile.** Anagrafiche, agenda, richieste, terapie non riservate (per preparare le ripetizioni), bozze di ripetizione solo di terapie croniche, promemoria. Niente riepilogo clinico (allergie, problemi): i requisiti non lo chiedono e «Cosa deve poter fare la segreteria» è ancora una domanda aperta per Chiara.

**D23 · Registro protetto dal database.** Trigger che rifiutano modifica, cancellazione e svuotamento; numero progressivo e impronta SHA-256 di ogni riga legata alla precedente, verificabili con `mmg_access_log_verify()`. Chi possiede le tabelle può spegnere i trigger: la catena serve a scoprirlo. In produzione il servizio dovrà collegarsi con un utente del database che non possiede le tabelle (annotato in avanzamento: richiede la configurazione del server).

**D24 · Esportazione in un solo JSON con le righe del database.** Nessuna traduzione dei campi, quindi nessuna perdita; impronte per sezione; descrizione in `docs/esportazione.md`. Una prova obbliga a esportare ogni nuova tabella con dati dei pazienti.

**D25 · Dettagli delle voci cliniche in tabelle separate.** Una tabella per tipo invece di un campo JSON: vincoli nel database e revisione più semplice.

**D26 · Dati dimostrativi inventati, medici compresi.** Lo studio e i medici dei dati dimostrativi hanno nomi inventati (non quello della Dr.ssa Rocca). Le password sono casuali e mostrate una sola volta da `pnpm db:seed`.

**D27 · Chiave di cifratura di sviluppo fuori dal repository.** L'hook la crea in `~/.config/mmg/` con permessi 600 e la esporta nella sessione. In produzione arriverà da un archivio di segreti.

**D28 · Ricerca dei pazienti per nome, cognome, codice fiscale, telefono e data di nascita.** Indirizzo e famiglia arriveranno con l'interfaccia (tappa 6).

## Prima fermata – risposte di Simone (18/11/2026)

**D29 · Soglie di sicurezza: 5 minuti, 5 tentativi, 15 minuti.** Scelte da Simone. Sono i valori per difetto delle impostazioni dello studio (migrazione 0003, che li dà anche agli studi esistenti). Sostituisce la D20.

**D30 · Che cosa vede la segreteria lo decide il titolare, per il suo archivio.** Simone ha chiesto di aggiungere il possibile «se la normativa lo consente, altrimenti filtro del medico». Da qui la norma non si può verificare (è la domanda aperta per il consulente privacy dei requisiti), quindi: riepilogo clinico e diario alla segreteria solo se il titolare li abilita (`archive.secretary_can_read_summary`, `archive.secretary_can_read_diary`, rotta `PATCH /api/archivi/:id/impostazioni`), spenti per difetto; i dati riservati mai. L'impostazione del diario passa dallo studio all'archivio. Aggiorna la D22.

**D31 · Sblocco della sessione con il codice a 6 cifre.** Scelta di Simone: dopo l'inattività si sblocca con il codice dell'app di autenticazione, non con la password. Lo stesso codice non vale due volte; i codici sbagliati contano come tentativi falliti.

**D32 · Esportazione anche in CSV.** Richiesta di Simone. ZIP con un CSV per sezione, separatore `;` e UTF-8 con BOM (si aprono in un foglio di calcolo in italiano senza passaggi), virgolette RFC 4180, manifesto con righe e impronte. Libreria ZIP: fflate (diffusa, senza dipendenze).

**D33 · Logo: proposta B, linguetta a picco.** Scelta di Simone. La geometria sta in `packages/brand/logo-proposals.ts`; `productMark` in `mark.ts` la usa; i file definitivi in `packages/brand/assets/logo/`; la favicon in `apps/web/public/`. Tutto generato da `pnpm --filter @mmg/brand logo:proposte`.

**D34 · Confermate:** medicina di gruppo con autorizzazione del titolare (D18), sostituto (D21), dati mai cancellati e storico, registro degli accessi.

## Tappa 3 – Ciclo della ricetta

**D35 · Stato tecnico «in invio».** Fra «da firmare» e «inviata» c'è uno stato di pochi istanti, preso con un aggiornamento atomico: due firme contemporanee non producono due invii. Una prova con una barriera lo verifica davvero.

**D36 · Esito incerto distinto da sistema non raggiungibile.** Se il SAR non risponde in tempo non si sa se la ricetta è arrivata: niente ricetta rossa (rischio di doppione), si riprova l'invio. La ricetta rossa solo quando il sistema è certamente irraggiungibile. Da verificare sulle specifiche del SAR, come chiedono i requisiti. **Cambiata da D270** per la ricetta SSN farmaceutica e specialistica al SAR: senza esito, anche incerto, si stampa la ricetta rossa, che parte in DPCM; la dematerializzata che può essere arrivata si annulla da sé (V06, 4.3.1).

**D37 · Ripetizione: una ricetta per terapia** (superata dalla D49). Semplice e sempre entro i limiti di confezioni per ricetta; la segreteria la mette nella coda «da firmare», il medico la trova in bozza. Raggruppare più farmaci in una ricetta si può aggiungere quando le regole delle confezioni (R2–R4) sono attive.

**D38 · Numeri di ricetta del simulatore riconoscibili.** `SIMR…` (SAR) e `SIMB…` (bianca): il formato vero è nelle specifiche del Sistema TS, da riprendere con l'adattatore vero.

**D39 · Un errore imprevisto dell'adattatore vale come esito incerto.** Se il codice dell'adattatore si guasta non si sa se la ricetta è partita: la scelta prudente. **Cambiata da D270** per la ricetta SSN farmaceutica e specialistica al SAR: senza esito, anche incerto, si stampa la ricetta rossa, che parte in DPCM; la dematerializzata che può essere arrivata si annulla da sé (V06, 4.3.1).

**D40 · Il corpo delle richieste si valida dopo la guardia.** Anche una richiesta sbagliata su un paziente finisce nel registro degli accessi.

## Tappa 4 – Regole di prescrizione

**D41 · Regole come dati JSON versionati, con data di efficacia.** `packages/rules/data/regole-AAAA-MM-GG.json`, validati da uno schema; si usa la versione in vigore alla data della ricetta (A5 dei requisiti). Questa prima versione vale dal 18/11/2026: le prove con date precedenti usano il 2027.

**D42 · Un dato mancante non si indovina.** Senza la banca dati farmaci: R3 e R4 non alzano il limite (resta R2); R5 vale per i piani collegati in cartella; R8 e R17 dicono «non verificabile» senza bloccare; R11 non calcola. Senza catalogo delle esenzioni, R9 controlla solo l'esenzione registrata e la sua validità.

**D43 · Validità di 30 giorni contata includendo il giorno di compilazione** (R1), come l'esempio del contatore nei requisiti. Da confermare.

**D44 · R13 blocca anche la riga senza principio attivo.** I requisiti: «la ricetta riporta sempre il principio attivo».

**D45 · R4 chiede anche l'opzione «Multiprescrizione».** La scheda della terapia dice che la multiprescrizione «consente fino a 6 confezioni, solo se valgono le condizioni di R3 o R4».

**D46 · Ogni controllo prima di un invio è registrato e immutabile** (`prescription_check`): versione, problemi, motivi, note confermate. Il controllo di anteprima (`/controlla`) non si registra, ma l'accesso alla cartella sì.

**D47 · Nessun numero nel codice delle regole.** Regola di lint `no-magic-numbers` su `packages/rules/src` (tranne le date): i valori stanno solo nei dati.

**D48 · Date delle regole nel fuso dello studio.** La data della ricetta e quella delle ricette inviate sono quelle di Europe/Rome; i conti si fanno in giorni interi.

## Seconda fermata – risposte di Simone (18/11/2026)

**D49 · Ripetizioni raggruppate.** Scelta di Simone. Più terapie croniche nella stessa ricetta se hanno lo stesso tipo di ricetta (SSN o bianca) e la stessa esenzione abituale, fino al limite di confezioni di R2 letto dalle regole in vigore (oggi 2). Una terapia che da sola supera il limite va in una ricetta sua e decidono le regole (R4). Sostituisce la D37.

**D50 · Contatore R11 solo informativo, in una versione nuova delle regole.** Scelta di Simone. File `regole-2026-11-18-2.json`, versione 2026-11-18.2, in vigore dallo stesso giorno: a parità di data vale il numero più alto. La .1 (R11 che avvisa) resta per verificare i controlli fatti con lei.

**D51 · Confermate:** ciclo della ricetta (stati, esito incerto senza ricetta rossa), confezioni R1–R4, piani, note, classe ed esenzioni (R5–R9, R17).

**D52 · R15 e R16: blocco con avviso spiegato, non deroga.** Simone ha confermato R15 e R16 chiedendo «comunque un alert con motivazione nel caso bloccasse». Letto come: quando bloccano, l'avviso spiega il perché (con la fonte) e che cosa fare. Fatto per tutte le regole che bloccano: ogni problema porta `source` e, dove serve, `remedy`. Non è una deroga con motivo, perché i requisiti dicono che le regole che discendono da una norma «bloccano l'invio e non hanno deroghe»: se Simone intendeva una deroga, è un conflitto con i requisiti da chiarire alla fermata finale.

**D53 · Confermate R13 e R14** così come sono.

## Tappa 5 – Banche dati pubbliche

**D54 · Mappature come dati.** Le colonne dei file d'origine si collegano ai campi in `packages/reference/data/mappature.json`, versionato: se una fonte cambia le colonne si cambia il file, non il codice. Una colonna `null` è «da completare» e il file non si importa finché manca un campo obbligatorio.

**D55 · Colonne AIFA da completare.** Il 18/11/2026 i file AIFA non si leggono dal cloud: il collegamento diretto è bloccato e la lettura tramite Firecrawl si ferma sulla protezione contro i programmi automatici, che non si aggira. Le intestazioni non si scrivono a memoria: dopo il primo giro di `sync/` dal computer dello studio sono in `stato.json` (campo `intestazione`), e l'importazione le mostra accanto a «mappatura da completare».

**D56 · Intestazioni ISTAT lette dal file vero.** Lette il 18/11/2026 dal file ISTAT aggiornato al 21/02/2026 (estrazione testuale del foglio tramite Firecrawl), compresa «Codice Catastale del Comune». Da confermare sul file scaricato da `sync/`.

**D57 · I PDF entrano solo da una trascrizione controllata (A8).** Accanto al CSV trascritto c'è una scheda JSON: tipo, atto, in vigore dal, chi ha trascritto e quando, chi ha controllato, e fonte, chiave e impronta SHA-256 del PDF scaricato da `sync/`. Se il PDF in uso cambia, la trascrizione risulta superata e non si importa. Un atto che `sync/` non scarica (per esempio gli allegati LEA) si accetta senza impronta, con la nota «origine non verificabile».

**D58 · Ogni importazione è una versione immutabile, valida da una data (A5).** Serie = id della mappatura, o la serie dichiarata nella trascrizione (così due determine sul catalogo sono versioni della stessa tabella). Alla data di una ricetta vale, per ogni serie, la versione con la data d'inizio più recente non successiva; a parità, l'ultima importata. Data d'inizio: per i file di `sync/` il giorno del download; per le trascrizioni la data dell'atto. Le tabelle non si modificano e non si cancellano: si importa una versione nuova.

**D59 · Fatti per le regole solo con una fonte, e mai un «no» per assenza.** Classe A: a carico del SSN (R8). Nota AIFA: dall'elenco di classe o dalla DPC (R7). Piano terapeutico: dalla DPC solo quando dice «sì» (R5). Restano non noti, quindi le regole non bloccano su di essi: prescrivibilità dal medico di medicina generale e regime di fornitura (R8), unità per confezione (R4, R11), antibiotici iniettabili (R3). Servono una fonte strutturata (banca dati a licenza) o una mappatura da completare.

**D60 · Catalogo delle esenzioni separato dall'elenco esenzione → prestazioni.** L'elenco del SAR (D.D. 1167/2022) riguarda le esenzioni per patologia: usato come catalogo farebbe risultare «inesistenti» le altre esenzioni (R9). Il catalogo completo è un tipo a sé, da trascrivere dagli atti.

**D61 · Righe non valide: il file non entra.** Il rapporto elenca riga, campo e motivo. Dopo un controllo umano `--accetta-scarti` importa le righe valide e registra quante ne sono state scartate, come `--accetta` di `sync/`.

**D62 · Soglie di vecchiaia (A6) da completare.** Il meccanismo c'è (`vecchiaDopoGiorni` nelle mappature, campo `stale` nelle versioni in uso); i valori non sono nei requisiti e restano `null`: la versione si mostra sempre con la sua data, ma senza avviso di vecchiaia.

**D63 · La prova usa `sync/` vero.** Un sito d'esempio servito in locale (`fixtures/banche-dati/sito`) e `sync/banche_dati.py` lanciato su di esso: l'importazione legge l'output dello script, non un'imitazione. I file d'esempio sono inventati, tranne le intestazioni ISTAT e le righe di Agliè e Airasca; l'XLSX lo scrive `openpyxl`, un produttore diverso dal lettore.

**D64 · La D12 si controlla all'importazione dei comuni.** Se un codice catastale reale inizia con la lettera riservata ai luoghi di nascita inventati (X), il rapporto lo segnala.

## Tappa 6 – Richieste di Simone (18/11/2026)

**D65 · Storico delle prescrizioni di ogni farmaco.** Richiesta di Simone. Nella scheda delle terapie, toccando un farmaco si apre lo storico delle sue prescrizioni: data, stato, NRE, confezioni, posologia, nota AIFA, «non sostituibile» con il motivo, esenzione, chi ha preparato e chi ha firmato, esito dei controlli con i motivi registrati. Le ricette si legano alla terapia; le righe senza terapia, per AIC o principio attivo. Completa la «Confezioni prescritte negli ultimi 12 mesi» proposta nei requisiti.

**D66 · Lo stesso per le prestazioni.** Richiesta di Simone, esempio «visita chirurgica – primo accesso». Toccando una prestazione si apre lo storico delle sue ricette: data, quantità, tipo di accesso, priorità, quesito diagnostico, esenzione, stato, NRE, autori, controlli. Le righe si raggruppano per codice regionale della prestazione, o per descrizione quando il codice manca.

**D67 · Simboli accanto ai nomi, mai al loro posto.** Domanda di Simone: simboli o solo testo? Nel menu principale, nelle sezioni della cartella e nelle azioni frequenti il simbolo sta davanti al nome; nessun pulsante ha solo il simbolo. Motivi: i requisiti vogliono opzioni «con il loro nome e una riga di spiegazione, non icone da ricordare»; chi usa lo studio di rado (sostituto, segreteria nuova) non deve impararle; per l'accessibilità il nome scritto è il nome del pulsante e il simbolo è decorativo. Stile dei simboli come il logo (tratto continuo, spessore costante, estremi arrotondati, un colore), serviti dal nostro dominio.

**D68 · Fino a 20 cartelle aperte insieme.** Richiesta di Simone. Una barra «Cartelle aperte» sotto il menu: una scheda per paziente, che riporta all'ultima pagina vista per quel paziente; la ricetta in corso resta ricordata per paziente, così si cambia cartella e si torna. Alla ventunesima si chiude quella usata meno di recente, con un avviso. Sulle schede cognome e nome per intero, con la data di nascita per gli omonimi, e il paziente attivo evidenziato: con molte cartelle aperte scambiare due pazienti è il rischio clinico vero, più dell'esposizione dei nomi sullo schermo. Tutto sta nella memoria della scheda del browser (sessionStorage) e si svuota all'uscita e a fine sessione; al blocco per inattività resta, per riprendere dallo stesso punto.

**D69 · Evidenziatore giallo, avvisi in arancio bruciato.** A Simone piaceva la palette dei prototipi. Ripreso l'evidenziatore `#FFE45C`, solo come sfondo con testo scuro `#0E1435` (contrasto circa 14:1): contatori, cartella attiva, filtri scelti. Mai come colore del testo né per gli avvisi: il giallo vuol dire «in evidenza». Gli avvisi passano all'arancio bruciato (`#8A3B00` su `#FFE9D6`); errori rossi, esiti verdi, struttura e informazioni con i blu di SCRIPT. Ogni messaggio porta anche simbolo e parola. Alternative dei prototipi per l'evidenziatore: menta, pesca, azzurro. Da confermare alla fermata finale.

**D70 · Una ricetta già lavorata dall'ente non si annulla; nello storico resta tutto.** Richiesta di Simone. Prima di annullare una ricetta inviata si chiede all'ente lo stato di erogazione: si annulla solo se non è ancora presa in carico, prenotata o erogata, altrimenti il rifiuto è immediato e spiegato. Se lo stato non si sa, decide l'ente come prima. Ogni verifica resta nel registro degli invii; nella ricetta l'ultimo stato noto. Le ricette annullate restano nello storico, con chi, quando e perché, e si contano a parte. Da verificare sulle specifiche del SAR e del Sistema TS: che il servizio di stato esista e quali codici restituisce (i nostri cinque stati vanno mappati; da completare). Nell'editor, la stessa prestazione già prescritta fa comparire un avviso con data, NRE e stato.

**D71 · Esami senza «sopra» o «sotto».** I prototipi confrontavano il valore con l'intervallo del referto e chiedevano di validare la funzione con il consulente regolatorio. Finché non c'è quella validazione si mostrano valore e intervallo stampato sul referto, senza giudizio (regola 3). Cambiata da D369: il valore fuori dall'intervallo del referto si colora.

**D72 · Scheda della terapia in sola lettura.** In questa tappa la scheda mostra le tre parti, le opzioni con nome e spiegazione e lo storico. Nuova terapia, modifica, sospensione e schema orario stampabile non ci sono: mancano le rotte del servizio. Prossimo passo. _Superata da D80–D83._

**D73 · Nel menu solo ciò che funziona.** Oggi, Pazienti, Ricette, Farmaci e prestazioni. Agenda e Riepiloghi dei prototipi non ci sono: non sono nella tappa 6, e per l'agenda è aperta la proposta di Ready! (domanda della fermata finale).

**D74 · La prova dell'interfaccia gira nel browser vero.** Playwright con Chromium, axe-core per WCAG 2.2 A e AA, misura dei bersagli (almeno 44 px, caselle con la loro etichetta), tablet in verticale e in orizzontale senza scorrimento di lato. Sta nelle prove del servizio perché usa il database di prova, `sync/` e le banche dati d'esempio. In CI si installa Chromium.

**D75 · «Oggi».** Il medico vede i suoi appuntamenti, la segreteria quelli dello studio; le code (da firmare, invii non riusciti, richieste aperte, piani in scadenza entro i giorni di R5) sono calcolate, non tabelle.

## Fermata finale – risposte di Simone (18/11/2026)

**D76 · Palette confermata.** Evidenziatore giallo e avvisi in arancio bruciato, come in D69.

**D77 · R15 e R16: blocco spiegato, confermato.** La lettura di D52 resta: nessuna deroga, l'avviso spiega il perché e che cosa fare.

**D78 · Ready! e una versione «Full»: proposta, da decidere.** Simone chiede se tutte le funzioni di Ready! possano entrare nel prodotto, in una versione «Full», e come gestire la palette. Proposta, senza lavori finché non decide:

- **Si può.** Il modello del prodotto ha già appuntamenti e richieste dei pazienti, e i requisiti prevedono la prenotazione online dei pazienti in fase 2.
- **«Full» come integrazione, non come riscrittura.** Il prodotto con Ready! dentro come modulo di prenotazione: un solo accesso per lo studio, l'elenco degli assistiti passato da solo, appuntamenti e richieste che arrivano in «Oggi». Ready! resta vendibile da solo agli studi con altri gestionali. Riscriverlo nel prodotto vorrebbe dire due codici per la stessa cosa (PHP e TypeScript) da tenere allineati, e toccare un prodotto che parte da Chiara l'1/12.
- **Separazione anche nella «Full».** L'app dei pazienti resta un servizio esposto a parte, con i soli dati che le servono; dall'app la cartella non si raggiunge. Una richiesta di ripetizione delle terapie passa subito alla cartella e non resta nell'app.
- **Palette con due pubblici.** Interfaccia dello studio: blu di SCRIPT, evidenziatore giallo e colori di stato (D69). App dei pazienti: lo stile e la palette che lo studio sceglie in Ready!, dalle combinazioni con i contrasti già misurati. In comune, i colori di stato con lo stesso significato ovunque (rosso errore e blocco, arancio attenzione, verde fatto, blu informazione) e i token in un solo posto (`packages/brand`). Il giallo resta un segnale per lo studio: ai pazienti non compare come avviso.
- **Da decidere prima di lavorarci:** integrazione o riscrittura; quando (dopo il lancio di Ready! dall'1/12); prezzi, contratti art. 28 e informative per la versione «Full».

## Terapia completa e collegamenti pronti (dopo la fermata finale, 18/11/2026)

Simone ha visto in `docs/interfaccia.md` che cosa mancava e ha scelto «Terapia + collegamenti pronti»: terapia completa, poi anagrafica, esportazione e impostazioni collegate all'interfaccia.

**D79 · Tipo di accesso con le parole del Sistema TS.** Simone: oltre a «primo accesso» l'altra voce è «altra tipologia di accesso». Verificato sulle [Specifiche tecniche della ricetta dematerializzata – prescrizione](https://sistemats1.sanita.finanze.it/portale/documents/20182/81804/20241205_Specifiche%20tecniche%20ricetta%20dematerializzata%20-%20prescrizione/7cfbbd34-e929-d051-d5b2-629232f3d79e) (Sistema TS, 5/12/2024), campo `tipoAccesso`: «Valori ammessi: 1 = primo accesso, 0 = altra tipologia di accesso». Interfaccia, storico e messaggio di R14 usano queste parole; il codice interno resta `subsequent`, perché la definizione del campo comprende proprio l'accesso successivo (controllo, follow-up). Le specifiche rendono il campo obbligatorio solo con prestazioni del PNGLA; R14 resta «sempre», come nei requisiti. Nella versione viva dei requisiti la riga «primo accesso o accesso successivo» va aggiornata.

**D80 · Scheda della terapia modificabile.** Nuova terapia e modifica salvano la scheda intera (`POST` e `PUT /api/pazienti/:id/terapie`), con le tre parti del prototipo. Il farmaco viene dalla banca dati (AIC, principio attivo, ATC, classe, gruppo di equivalenza, DPC; la nota AIFA è proposta e si conferma a ogni ricetta, R7) oppure si scrive a mano, e allora le regole che leggono la banca dati non lo possono controllare. Unità, frequenza, momento e via usano gli elenchi del prototipo; un valore già salvato fuori elenco resta. «Come la legge il paziente» si compone da sola. Le unità al giorno per il contatore (R11) sono proposte come dose × volte al giorno: a giorni alterni ½, una volta a settimana ⅐, al più tre decimali. Restano vuote per «al bisogno» o quando dose o frequenza non si leggono come numeri, e allora il contatore non conta. Il medico le può correggere e la correzione resta finché non chiede di ricalcolare. I controlli formali (R13, fine del ciclo, date, suggerita S, confezioni) sono gli stessi del servizio, detti prima di salvare vicino al campo; il servizio li ripete. La scheda nuova parte vuota: nessuna dose o unità presunta. Quello che si sta scrivendo è ricordato per paziente, come la ricetta (D68).

**D81 · Sospensione con motivo e reazione avversa.** La sospensione chiede il motivo. Se è una reazione avversa, la reazione entra tra le allergie e reazioni da farmaci (voce clinica con sostanza = principio attivo, o nome del farmaco se manca, e `drugRelated`), riservata se la terapia lo è, e quindi compare subito in testata. Una terapia sospesa si può riprendere: il motivo si toglie dalla scheda, lo storico delle modifiche lo conserva. Nessun controllo automatico tra allergie e prescrizioni (R12 è fuori perimetro: regola 3).

**D82 · Segnalazione di farmacovigilanza: collegamento da completare.** I requisiti chiedono di offrire il collegamento alla segnalazione. L'indirizzo ufficiale non è stato verificato alla fonte: la ricerca non era disponibile in questa sessione. Il meccanismo c'è (`apps/web/src/lib/links.ts`); il valore è vuoto con la nota «da completare», e l'interfaccia lo dice invece di inventarlo.

**D83 · Schema orario stampabile.** Solo le terapie in corso (le sospese no), raggruppate per momento della giornata: mattino, pranzo, sera, in qualsiasi momento, al bisogno. Per ognuna: come si prende, fino a quando, istruzioni. Le terapie riservate restano fuori dal foglio finché chi stampa non le include, perché il foglio va al paziente o a chi lo accompagna. Si stampa dal browser, con un foglio di stile che toglie menu, schede e piede. Non è un modulo conforme: i requisiti non ne indicano uno.

**D84 · Pagina Archivio per il titolare.** È nel menu solo per chi è titolare di un archivio (`/api/io` restituisce `archivio`). Le due impostazioni della segreteria (D30) cambiano subito sullo schermo e tornano com'erano se il servizio rifiuta; ogni cambio è registrato. L'esportazione completa (JSON, oppure CSV in ZIP) parte da due collegamenti alla rotta esistente ed entra nel registro degli accessi. Sostituti, colleghi e segreteria non vedono la pagina (D21).

**D85 · Messaggi di validazione in italiano.** I dettagli dei dati non validi arrivano all'interfaccia. Il servizio usa la traduzione italiana di zod (`z.locales.it`), così un'email sbagliata non mostra più «Invalid email address».

**D86 · Recapiti dalla cartella.** Telefono, email, residenza, domicilio, professione ed email del datore di lavoro (per i certificati INPS) si correggono dalla cartella, con la rotta della tappa 2. Si manda solo ciò che cambia; la sigla della provincia va in maiuscolo; un campo svuotato diventa «non scritto». Possono farlo medico e segreteria (`registry.write`), e la guardia registra ogni modifica. Codice fiscale, nome, nascita, ASL e scelta del medico restano fuori: vanno allineati con AURA quando ci sarà il collegamento.

**D87 · Next²: la sessione non si apre, le schermate servono solo al confronto.** Simone ha autorizzato la consultazione della sua sessione di Next² «non per reverse engineering, ma per capire quali dati ci sono», e ha mandato alcune schermate: procedura diagnostica, procedura terapeutica, presidio, certificato INPS, menu. La sessione non si apre, per tre motivi: da qui non si raggiunge; contiene dati sanitari veri di altri pazienti (regola 1); la regola 2 chiede uno sviluppo indipendente. Le schermate non entrano nel repository e non se ne riprendono impaginazione, campi o elenchi. Sono servite solo a controllare che le funzioni siano già nei requisiti (confronto in `docs/avanzamento.md`). I campi si prendono dalle specifiche pubbliche (Sistema TS, INPS, catalogo regionale). L'unico dato preso dal messaggio di Simone è la dicitura di D79, verificata sulla fonte pubblica. Se Simone vuole usare le schermate anche per i campi, la regola 2 cambia: è una domanda per la fermata.

**D88 · Al datore di lavoro solo il numero di protocollo.** Simone: l'email del datore di lavoro è facoltativa, e al datore di lavoro va solo il numero di protocollo del certificato di malattia, senza dati sensibili. Scelta: nessun dato clinico (diagnosi, codice ICD, note) esce verso il datore di lavoro; il protocollo gli basta per chiedere l'attestato a INPS. L'invio si fa solo se il lavoratore lo chiede. Da confermare con il consulente privacy e sulle specifiche INPS quando si faranno i certificati; la spiegazione è già sotto il campo, nei recapiti.

## Risposte della fermata «terapia e collegamenti» (18/11/2026)

**D89 · Campi suggeriti da chi usa Next².** Risposta di Simone alla domanda su D87: «prendi spunto anche dai campi. Se sono obbligatori o necessari, non c'è violazione di copyright. Io e Chiara, che siamo utenti di Next², possiamo chiederti di implementarli perché, secondo la nostra conoscenza e necessità, riteniamo servano». La regola 2 di `CLAUDE.md` è aggiornata così. Le schermate mandate da Simone o dalla Dr.ssa Rocca possono suggerire campi e funzioni, che diventano richieste loro. I campi obbligatori si verificano sulle specifiche pubbliche, che restano la fonte dei nomi e dei valori ammessi. Gli elenchi di valori vengono dalla fonte pubblica quando c'è, altrimenti si scrivono da noi. Non si copiano impaginazione, testi, codice, documentazione o dati di Next², e le schermate non entrano nel repository (contengono anche dati veri: regola 1). Supera D87 per la parte sui campi.

**D90 · Secondo giro: ordine dei blocchi.** Simone: «fai tutto, nell'ordine che ritieni giusto e opportuno». L'ordine scelto:

1. **Tappa 7 – Promemoria e invio.** Chiude il ciclo della ricetta già fatto, ed è nella versione 1 dei requisiti («stampa dei promemoria»). Serve ogni giorno. Canali e deleghe ci sono già (R15, R16).
2. **Tappa 8 – Certificati INPS.** Sono nella versione 1 e usano dati già in cartella (lavoro, residenza, diagnosi ICD). Terza fermata: promemoria e certificati si guardano con la Dr.ssa Rocca, con i modelli e le fonti.
3. **Tappa 9 – Voci cliniche.** Completano la cartella e non dipendono da nulla di esterno.
4. **Tappa 10 – Presidi e seguito delle prestazioni.** Vengono per ultimi perché prima vanno trovate e verificate le fonti: codici dei presidi, campi del catalogo regionale. Fermata finale del secondo giro.

Branch `tappe-7-8` e `tappe-9-10`, con una pull request ciascuno. Restano dopo: riepiloghi (non sono nella versione 1), agenda (aspetta la decisione su Ready!, D78), AURA e FSE (servono specifiche e accreditamenti), importazione dei dati dal software attuale. L'importazione è nella versione 1, ma serve il formato dell'esportazione di Next² con un file d'esempio senza dati veri.

**D91 · Voci nuove: prima la fonte, poi i requisiti.** «Segmento» delle prestazioni, «giornata lavorata» e «trauma» del certificato INPS, ricetta bianca ripetibile: ognuna si verifica sulla specifica pubblica (catalogo regionale, specifiche INPS e Sistema TS, norma della ricetta bianca). Se c'è, entra nei requisiti con la fonte, nella tappa che la usa; se non si trova, resta annotata come «da verificare» e non si inventa.

## Tappa 7 – Promemoria e invio (18/11/2026)

**D92 · Rete della sessione: ambiente «Folder» con sette siti pubblici.** Su scelta di Simone, la sessione è passata all’ambiente «Folder», che ora raggiunge i registri dei pacchetti e sette siti pubblici, solo in lettura: `sistemats1.sanita.finanze.it`, `www.gazzettaufficiale.it`, `www.inps.it`, `www.aifa.gov.it`, `www.regione.piemonte.it`, `servizi.regione.piemonte.it`, `www.salute.gov.it`. Servono a leggere specifiche e decreti; il prodotto non li chiama (regola 7). I documenti scaricati restano fuori dal repository; nel codice e nei documenti si citano con titolo, data e passaggio.

**D93 · Promemoria dal modello pubblico, fissato all’invio.** Il promemoria della ricetta SSN segue l’allegato 2 del DM 2 novembre 2011, con le aggiunte delle specifiche del Sistema TS (codice di autenticazione, nome del medico dal SAC) e del Piemonte (codice regionale e nominativo sotto il codice fiscale). I dati si fissano all’invio in una tabella che non si modifica, così le ristampe sono identiche. La ricetta bianca consegna solo il PDF del SAC, byte per byte, e non ha il foglio «solo NRE»: il disciplinare vieta le stampe prodotte dai gestionali. La ripetibilità della ricetta bianca (`numRipetibilita`, `validitaFarm`) è verificata sul disciplinare ed entra nei requisiti con questa fonte (D91); i limiti del modulo (0–99 volte, 1–99 mesi) sono solo controlli di formato: le regole di ripetibilità le controlla il SAC.

**D94 · Tempo massimo di attesa dell’invio: 8 secondi.** La Regione Piemonte (SIRPE, 4.4.7) chiede un parametro per l’attesa del codice di autenticazione, «al momento definiti in 6-8 secondi», poi la ricetta cartacea. Valore per difetto 8000 ms (`sendTimeoutMs`), configurabile; oltre, l’esito è incerto e la ricetta rossa resta ferma finché non è chiaro (regola già in uso dalla tappa 3).

**D95 · Prima di inviare, il promemoria si deve poter fare.** Senza la regione dello studio (intestazione, campo 1) o il codice fiscale del medico (campo 20) l’invio di una ricetta SSN si ferma prima di contattare il SAR: meglio che una ricetta valida senza promemoria. Nuovi campi: `studio.region_name`, `doctor_profile.fiscal_code`. Nei dati dimostrativi e nelle prove i codici fiscali dei medici sono inventati, con la X come luogo di nascita (D12).

**D96 · Risposta senza codice di autenticazione = rifiuto.** Le specifiche del Sistema TS dicono che senza codice la ricetta non è valida; il documento piemontese lo tratta come esito negativo. La ricetta va in errore con il codice `SENZA_CODICE_AUTENTICAZIONE` e il promemoria non esce.

**D97 · Che cosa non si è potuto verificare del promemoria.** Il documento «Specifiche tecniche per la stampa del promemoria» (1/3/2016) non è sul portale: posizioni sulla pagina, suddivisione dell’NRE nei codici a barre e dicitura aggiornata restano «da completare». L’NRE in chiaro va in OCR-A (ECMA, tipo 1): oggi è in Courier, da completare con un carattere OCR-A di licenza compatibile. Le descrizioni delle righe (codice della prestazione tra parentesi, «NON SOSTITUIBILE») e il tipo di accesso sulla specialistica sono scelte nostre in attesa di quel documento. Superata: D211 per l'OCR-A, D217 per le specifiche di stampa, trovate nella versione del 28/02/2024.

**D98 · Email e SMS: il minimo, e solo a chi ha diritto.** L’email porta il promemoria allegato e un testo senza dati clinici; l’SMS porta solo il numero di ricetta (e il PIN per la bianca). Destinatari: il recapito del paziente in anagrafica o quello di un delegato con delega valida oggi (stesso criterio di R16). Ogni consegna, riuscita o no, resta in `reminder_delivery`. Fornitore vero da scegliere con le garanzie sul trattamento dei dati.

**D99 · Codice a barre: tabella da una fonte scritta, verificata con un’altra implementazione.** La tabella del Code 39 viene dal file `barcode.ps` di Barcode Writer in Pure PostScript (pacchetto bwip-js 4.11.4, licenza MIT); il disegno usa il rapporto 2,5 del decreto. Una prova confronta le barre di ogni carattere con quelle disegnate da bwip-js (rapporto 3, normalizzato). Le prove leggono il testo dei PDF con pdfjs-dist 6.4.299 (Apache 2.0), solo per le prove.

## Tappa 8 – Certificati INPS (18/11/2026)

Domanda della Dr.ssa Rocca, tramite Simone: in Next² ha configurato, oltre all’accesso al programma, le credenziali del Sistema TS (certificati di malattia) e le credenziali RUPAR. Verificato sulle fonti ufficiali:

- Regione Piemonte, SIRPED: specifiche del SAR per i prescrittori (`servizi.regione.piemonte.it/media/1019`), piano dei test per le cartelle cliniche, V02 (`media/1036`), autenticazione forte, versione 4.0 del 2/3/2026 (`media/3354`).
- Sistema TS: specifiche per i certificati di malattia, versione 3.2; disciplinare tecnico della ricetta bianca, 1/12/2022; autenticazione forte per la ricetta SSN, versione 1.1 del 3/6/2025; autenticazione forte per i web service, versione 1.1 del 12/1/2026.

**D100 · Credenziali dei servizi nel profilo del medico.** Ogni medico, titolare o sostituto, conserva le proprie credenziali per due servizi:

- **Sistema TS**: utente, password e PIN, per i certificati INPS e la ricetta bianca. Fonti: specifiche INPS 4.1 (basic authentication o CNS) e disciplinare della ricetta bianca 2.3 («credenziali di autenticazione rilasciate dal Sistema TS»).
- **RUPAR Piemonte**: utente, password e PIN, per le ricette SSN al SAR. Fonte: specifiche del SAR 3.1.1 («le credenziali Rupar Piemonte (user, password e pin)»).

Le regole:

- Le inserisce e le cambia solo il medico a cui appartengono; la segreteria e l’amministratore no (regola 5). Il sostituto usa le proprie (requisiti, «Medico sostituto»).
- Sono cifrate con una chiave derivata da `APP_ENCRYPTION_KEY` solo per questo uso, e legate al medico e al servizio.
- L’interfaccia non le rilegge mai: mostra solo se ci sono, le ultime tre lettere dell’utente e la data del cambio della password.
- Non entrano nell’esportazione né nello storico delle modifiche, perché nessun segreto vecchio deve restare conservato. Il medico può cancellarle.
- Il campo segnaposto `doctor_profile.external_credentials_enc`, mai usato, lascia il posto alla tabella `service_credential`.

**D101 · Password RUPAR: scadenza trimestrale e avviso.** Il piano dei test SIRPED dice che la password RUPAR «ha scadenza trimestrale, come richiesto dal provvedimento del Garante»: si cambia sul portale SistemaPiemonte e subito dopo nel gestionale.

- Il medico indica la data del cambio. Il programma calcola la scadenza con tre mesi solari (la funzione `addMonths` del certificato).
- L’avviso parte 14 giorni prima. È un parametro dell’interfaccia, non una regola.
- Decide la risposta del SAR («Password scaduta»): il programma non blocca l’invio per la data calcolata.

**D102 · Secondo fattore: l’Id-Sessione.** I decreti dell’8/6/2023 (ricetta bianca) e del 27/2/2025 (ricetta SSN) aggiungono a utente, password e PIN un codice di sessione.

- **Sistema TS**: l’«ID-SESSIONE» va nell’intestazione `Authorization2F: Bearer` e vale «per almeno 8 ore» per la ricetta SSN (3/6/2025, 5). Si ottiene dal portale con SPID, CIE o CNS, oppure con un web service che lo manda all’email certificata (12/1/2026, 5). La tessera TS-CNS ne è esente (3/6/2025, 3).
- **Piemonte**: il SIRPED ha due modalità (V04, 3 e 4):
  - un codice per email certificata, chiesto con le credenziali RUPAR;
  - OAuth2 con SPID, CIE, TS-CNS o CNS tramite GASP-RP Salute, che per il SAR sostituisce utente, password e PIN.
- **Nel prodotto**:
  - Ogni medico ha una sessione per servizio, con la sua scadenza.
  - Se un invio la richiede e manca o è scaduta, si ferma prima di contattare il servizio, come per D95.
  - È costruita la modalità con il codice per email, che vale per tutti e due i servizi. Nel simulatore il codice compare a video, come fa l’ambiente di prova del SIRPED (4.2.1).
- **Da completare o verificare**:
  - La durata della sessione SIRPED è indicata come «tempo predefinito»: valore da completare. Nel simulatore vale 8 ore, come quella del Sistema TS.
  - Per i certificati INPS il secondo fattore non compare nelle fonti lette: da verificare in collaudo.
  - La modalità da usare in Piemonte (email o SPID/CIE) è una domanda della terza fermata.

**D103 · Registrazione del programma presso la Regione.** Per i due fattori la Regione assegna al programma un codice del gestionale all’avvio dell’autocertificazione (SIRPED, autenticazione forte, 4.2.1, campo `infoAggiuntive` «APP»). Il medico deve essere censito nel configuratore regionale con i suoi profili. È una pratica esterna: è annotata tra quelle da avviare con i collaudi, e il codice resta un parametro vuoto, da completare.

**D104 · Net Medica Italia: che cosa si sa, che cosa si propone.** Lo ha chiesto la Dr.ssa Rocca. Il sito non è raggiungibile da questa sessione, quindi le informazioni vengono solo dai risultati di ricerca:

- È la società di innovazione tecnologica della FIMMG.
- Un programma sul PC dello studio, NetDesk, manda i dati della cartella a un cloud con un database unico «standardizzato». I colleghi dell’AFT lo consultano anche se usano programmi diversi.
- Dichiara la compatibilità con molti programmi di cartella (Millewin, Medico 2000, Next, Profim, Perseo, Effepieffe, Iatros e altri), tramite NetDesk o integrazioni dirette con i produttori.
- Ha un canone annuale e credenziali proprie.

Proposta, nel rispetto della regola 2:

- tra chi usa il nostro programma, la condivisione della medicina di gruppo (D18), da estendere all’AFT;
- con chi usa altri programmi, solo formati pubblici (il Profilo Sanitario Sintetico dell’FSE 2.0) o accordi con i produttori.

I requisiti mettono la medicina di gruppo con più archivi in fase 2, quindi è una domanda della terza fermata. Non è stato costruito nulla.

**D105 · Tempo massimo di attesa dell’INPS: lo stesso delle ricette.** Per i certificati le fonti lette non indicano un tempo. Si usa lo stesso parametro delle ricette, 8 secondi (D94), configurabile (`sendTimeoutMs`). Oltre quel tempo l’esito è incerto e il certificato va in errore; si può riprovare.

**D106 · Luogo sulla copia** (superata dalla D325: i fac-simile del DM 18/4/2012 il luogo non l'hanno). I fac-simile del DM 26/2/2010 hanno «Luogo» accanto a protocollo e data, ma lo schema XSD non ha il campo. Si stampava:

- l’indirizzo dello studio per la visita ambulatoriale;
- il comune della casa (reperibilità o residenza) per la domiciliare;
- niente per il pronto soccorso.

**D107 · Esito incerto dei certificati.** Come per le ricette, dopo un tempo scaduto si può riprovare l’invio o annullare il certificato nel programma. Se l’INPS rifiuti un certificato doppio va verificato con l’adattatore vero e con il servizio di ricerca delle specifiche (RicercaMalattia), che oggi non si usa.

## Risposte della terza fermata (18/11/2026)

Simone ha risposto con il pulsante: via alla pull request #4.

**D108 · Al datore di lavoro protocollo con nome e cognome.** Risposta: «se indicare nome e cognome non viola la privacy, ok anche per nome e cognome». Verificato sulla fonte: l’attestato per il datore di lavoro (allegato B del DM 26/2/2010) contiene già cognome, nome e codice fiscale del lavoratore, e l’INPS lo mette a disposizione del datore (3.5). Vale anche con il disciplinare che l'ha sostituito (D325): l'allegato B del DM 18/4/2012 ha gli stessi dati del lavoratore, e l'INPS mette l'attestato a disposizione del datore (3.5 e 3.6). Quindi l’email non gli dice nulla di più di quello che riceve comunque.

- Il testo contiene protocollo, nome e cognome del lavoratore come all’invio; il nome sta solo nel testo, non nell’oggetto.
- Mai la diagnosi né altri dati clinici.
- Si manda sempre e solo se il lavoratore lo chiede.

Sostituisce la parte di D88 sul solo protocollo. Resta da confermare con il consulente privacy.

**D109 · Secondo fattore per le ricette in Piemonte: SPID o CIE dal programma.** Si costruisce la modalità OAuth2 del SIRPED: il medico entra con SPID o CIE dalla pagina di autorizzazione regionale e il programma riceve il codice da solo; per il SAR non servono più password e PIN RUPAR. Si fa con un simulatore, nel branch `tappe-9-10`, prima della tappa 9. La modalità con il codice per email resta come alternativa.

**D110 · Fascicolo Sanitario Elettronico e rete AFT dopo la tappa 10.** Durante le tappe 9 e 10 si prepara `docs/fse.md` dalle fonti ufficiali (Profilo Sanitario Sintetico: contenuto, aggiornamento, firma, invio, accreditamento). Lo si presenta alla fermata finale del secondo giro, poi si fanno con il via:

- tappa 11: Profilo Sanitario Sintetico con un simulatore del Gateway;
- tappa 12: condivisione tra i medici dell’AFT che usano il programma.

Con gli altri programmi solo formati pubblici (D104).

## Dopo la terza fermata (18/11/2026)

**D111 · Come è fatto l’accesso con SPID o CIE (D109).**

- **Dove sta la richiesta**: nel database, legata al medico che la avvia, con l’impronta dello state (mai lo state in chiaro) e il code_verifier cifrato. Vale 10 minuti ed è monouso; la Regione dà al codice «qualche minuto».
- **Identità**: il codice fiscale nel token deve essere quello del medico collegato. Se non lo è, il token si revoca e l’accesso non vale, perché altrimenti si manderebbero ricette a nome di un altro.
- **Profilo**: serve lo scope `prescrizione` concesso dalla Regione (configuratore regionale).
- **Token**: senza rinnovo, come chiede la Regione. Nel simulatore vale 8 ore; la durata vera viene dalla risposta, da verificare in collaudo per l’ambiguità di `expires_in`.
- **Parametri da completare con la Regione**: codice del gestionale (`client_id`) e indirizzo di ritorno registrato (D103). Il simulatore usa `SIMULATORE_000` e un ritorno interno.
- **Pagina simulata**: servita dal programma solo in simulazione. Chi entra lo dice il programma (`login_hint`, solo per il simulatore); il servizio vero lo ricava da SPID o CIE.
- **Codice per email**: resta come alternativa, con le credenziali RUPAR.

## Tappa 9 – Voci cliniche dall'interfaccia (18/11/2026)

**D112 · Chi scrive le voci cliniche e che cosa si modifica.** Problemi, allergie, diario, parametri, anamnesi, stili di vita ed esame obiettivo li scrive il medico (permesso «scrivere voci cliniche»: titolare, sostituto o collega con l'autorizzazione attiva); la segreteria no, come nei requisiti. Che cosa si modifica di una voce:

- riservata, oscurata e promemoria;
- per i problemi: stato attivo o risolto con la data, quesito aperto.

Il testo non si corregge: si annulla la voce con un motivo e se ne scrive una nuova. Così ciò che è stato scritto resta leggibile, oltre che nello storico delle modifiche. I parametri della stessa visita si scrivono insieme, in una sola transazione: un valore sbagliato li ferma tutti.

**D113 · Parametri: unità fisse, solo controlli formali.** Unità di ogni parametro: mmHg, kg, cm, kg/m², mg/dL, %. Si accettano la virgola e il punto, al più due decimali. Controlli: numero maggiore di zero, e la saturazione non oltre 100 (è una percentuale). Nessun intervallo «normale», nessun giudizio sul valore (regola 3, come D71 per gli esami). Il BMI si scrive come valore: calcolarlo dal peso e dall'altezza è un calcolo clinico, che R12 esclude dalla prima versione; è una domanda per la fermata finale. La glicemia solo in mg/dL; altre unità, se servono, con una serie a parte (il grafico non mescola le scale).

**D114 · Codice dei problemi.** ICD-9-CM, facoltativo, nel formato dello schema del Sistema TS già usato per il certificato (D105): stessa regola, un solo controllo. Il programma non ha il catalogo ICD-9-CM, quindi non si cerca per descrizione. Da completare: la tabella ufficiale ICD-9-CM 2007 del Ministero della salute, da importare come le altre banche dati, se Simone e la Dr.ssa Rocca la vogliono.

**D115 · Consensi del Fascicolo come nel DM 7 settembre 2023.** Letto sulla Gazzetta Ufficiale (GU n. 249 del 24/10/2023). Le modifiche dell'11/11/2025 (GU n. 286 del 10/12/2025) toccano gli art. 22 e 27-bis e l'allegato D, non gli art. 8 e 9. Quelle del 30/12/2024 non le ho lette nel testo: secondo il decreto del 2025 hanno inserito l'art. 27-bis. La consultazione da parte di terzi si consente separatamente:

- per cura;
- per prevenzione, da chi ha in cura il paziente e, a parte, da Regione e Ministero (art. 8, c. 1; art. 16, c. 1 e 2);
- per profilassi internazionale.

In cartella: un'espressione per riga (dato o negato, con la data e chi l'ha espresso se non è il paziente), revoca con la data, nuovo consenso come riga nuova; in vigore resta l'ultima. Altri consensi con la loro descrizione. Li registra chi gestisce l'anagrafica, segreteria compresa (requisiti, «Utenti e ruoli»). La Regione è titolare della raccolta dei consensi (art. 8, c. 13) e l'Anagrafe consensi e revoche si alimenta tramite INI (art. 8, c. 10): l'invio è un'interfaccia futura (tappa 11), da verificare sulle specifiche.

**D116 · Oscuramento.** Una voce oscurata su richiesta del paziente resta in cartella e chi può leggerla la vede, segnata. Non va nel Fascicolo né ai colleghi dell'AFT (tappe 11 e 12). Il decreto vuole che l'oscuramento si possa chiedere al momento della prestazione o dopo, e revocare (art. 9). Chi alimenta il Fascicolo segnala anche i dati a maggiore tutela dell'anonimato (art. 6, art. 12, c. 4): si costruisce con la tappa 11. L'oscuramento di nome e indirizzo sulla ricetta SSN (tappa 7, `oscuramDati` delle specifiche del Sistema TS) è un'altra cosa e resta com'è.

**D117 · Piani terapeutici dalla cartella.** Si registrano, si modificano (storico delle modifiche) e si annullano con un motivo; i piani non si cancellano. Un piano annullato non vale più per R5 e R6, né nel riepilogo né nella pagina Oggi. Un piano può essere riservato come le terapie: allora lo vede solo il medico, e la segreteria non lo trova nemmeno tra le scadenze. Le regole riconoscono il piano dal codice AIC o dal principio attivo, come prima; il collegamento esplicito dalla scheda della terapia non è nell'interfaccia (da fare se serve).

**D118 · Grafico dei parametri.** Una scala per grafico, mai due assi: sistolica e diastolica insieme (stessa unità), ogni altro parametro nel suo grafico. Colori nei token del marchio, validati con il controllo dei colori dei grafici sul fondo bianco: luce di SCRIPT per la prima serie, magenta `#D55181` per la seconda. Contrasto almeno 3:1, distinti anche per chi confonde i colori; non sono colori di stato. In più la forma del punto (tondo, quadrato), la legenda e il valore in fondo alla linea. Sotto ogni grafico la tabella con gli stessi valori. Il cursore segue il puntatore e le frecce della tastiera. L'interfaccia non ha un tema scuro, quindi il grafico nemmeno.

**D119 · Dettatura vocale del diario: per ora no.** I requisiti chiedono la «dettatura vocale del browser». In Chrome il riconoscimento vocale delle pagine web passa da un servizio in rete del produttore: l'audio viene mandato fuori per essere riconosciuto (documentazione MDN della Web Speech API). Sarebbe contro le regole 7 e 8, perché la voce del medico che detta dati clinici uscirebbe verso un servizio esterno, forse fuori dall'UE. Non è costruita. È una domanda per la fermata finale. Le alternative:

- lasciarla fuori;
- usare la dettatura del sistema operativo, fuori dal programma e sotto la responsabilità dello studio;
- cercare un riconoscimento vocale che lavori solo nel browser.

**D120 · Database delle prove che non si cancellano.** A volte, alla fine di un file di prova, Postgres è ancora collegato al database temporaneo per la sua manutenzione automatica, e l'utente delle prove non può interromperlo. La cancellazione allora riprova per qualche secondo, invece di far fallire una prova già passata. Una prova su tre falliva così.

## Tappa 10 – Presidi e seguito delle prestazioni (18/11/2026)

**D121 · Allegati nel database, e nell'esportazione.** I referti (PDF, JPEG o PNG, al più 5 MB) si salvano nel database, non in una cartella a parte: così stanno nei salvataggi e nell'esportazione come il resto. Il tipo si controlla dai primi byte del file, non solo dal nome. Il file si serve con `Content-Security-Policy: sandbox`, quindi niente script. Non si modifica e non si cancella; non ha lo storico delle modifiche (il file intero finirebbe nello storico). Nell'esportazione:

- JSON: sezione `allegati` con il contenuto in base64 e l'impronta;
- ZIP: i file nella cartella `allegati/`, con l'indice `allegati.csv` e le impronte nel manifesto.

Il limite di 5 MB è una nostra scelta, da rivedere con la Dr.ssa Rocca se i referti scansionati sono più grandi.

**D122 · Seguito delle prestazioni.** Vale per le prestazioni della ricetta specialistica inviata o stampata. Per ogni prestazione si registrano data di esecuzione, struttura, esito e referto. Per i cicli (quantità maggiore di 1) si registrano le sedute, numerate fino a quelle prescritte, una per numero. Lo scrive il medico e lo legge chi legge il diario: l'esito è un dato clinico. Il referto è anche una voce «referto» della cronologia. Si annulla con un motivo, e con l'esecuzione si annulla il suo referto. Controlli: la data non è nel futuro e non viene prima della prescrizione. L'acquisizione dei referti strutturati dal Fascicolo resta da verificare (requisiti, «Esami di laboratorio»).

**D123 · Presidi e assistenza integrativa.** Fonti lette il 18/11/2026:

- DPCM 12/1/2017 sui LEA, art. 10–14 (GU n. 65 del 18/3/2017, S.O. n. 15): dispositivi medici monouso (allegato 2), presidi per diabetici (allegato 3), prodotti dietetici. Le Regioni decidono modalità e quantità massime.
- Vademecum per i malati cronici sul sito della Regione Piemonte (gennaio 2023, rivisto dalla Direzione Sanità), cap. 6.

Che cosa si registra: categoria, prodotto, codice del nomenclatore (facoltativo), fabbisogno al mese con l'unità, mesi, dal–al; chi prescrive; la prima prescrizione dello specialista; l'indicazione. Il rinnovo riparte dal giorno dopo la fine della precedente, che si conclude; si annulla con un motivo; può essere riservato. Unico controllo di sostanza, dal vademecum: per le medicazioni avanzate la prima prescrizione è dello specialista, e il medico di famiglia le prescrive per al massimo 6 mesi. La fonte è una guida per i cittadini: la regola va verificata sull'atto regionale. I limiti numerici (fabbisogno fino a 9999, fino a 99 mesi) sono solo di formato, come in D93.

Da completare:

- il modulo da consegnare all'ASL: la guida dice che dipende dalle procedure di ciascuna ASL; il decreto parla del ricettario standardizzato del SSN per i monouso;
- i codici del nomenclatore (allegati 2 e 3), da importare come banca dati;
- i percorsi dematerializzati (alimenti senza glutine, dispositivi per diabetici con il piano di automonitoraggio glicemico): non ho trovato specifiche pubbliche.

**D124 · Modifiche del 2026 ai LEA da verificare.** La ricerca ha riportato una nota del Ministero della salute: il DPCM 12/1/2017 sarebbe stato integrato e modificato dal DM 3 agosto 2026 e dal DPCM 7 agosto 2026. La pagina del Ministero non si legge in modo automatico (controllo anti-robot), quindi non l'ho verificato. Gli articoli usati (10–14) sono quelli del testo del 2017: prima dell'uso vero vanno confrontati con il testo vigente. Verificato il 20/11/2026 sulla Gazzetta Ufficiale: D216.

## Risposte della fermata finale del secondo giro (18/11/2026)

Simone ha risposto con il pulsante.

**D125 · Via all'unione della pull request #5** (tappe 9 e 10, SPID o CIE, documento sul Fascicolo).

**D126 · Dettatura vocale del diario: fuori per ora.** Conferma D119. Si riprende quando ci sarà un riconoscimento vocale che non manda l'audio fuori dallo studio.

**D127 · BMI: resta scritto a mano.** Risposta: «Se diventa dispositivo medico no. Se ci sono gli estremi per poterlo fare allora ok. Altrimenti resta da compilare». Ho cercato la fonte: la linea guida europea MDCG 2019-11 (rev. 1 del 2025) e il manuale sui casi di confine. Dalla ricerca risulta che il manuale tratta il calcolo di un punteggio con una formula come un'azione sui dati che va oltre la semplice ricerca (passo 3 della linea guida); gli esempi sono CHA₂DS₂-VASc e Cockcroft-Gault. Non ho trovato un caso sul BMI e non ho letto i testi integrali. Gli estremi non ci sono: il BMI resta da compilare, come oggi. Da riesaminare con il consulente regolatorio sui testi integrali.

**D128 · Via alle tappe 11 e 12.** Prima il Profilo Sanitario Sintetico con un simulatore del Gateway (tappa 11), poi la condivisione tra i medici dell'AFT (tappa 12), con lo stesso metodo: fonti, simulatori, prove e sabotaggi, schermate. Branch `tappe-11-12`, una fermata dopo la tappa 12. Si parte dalle fonti non ancora lette elencate in `docs/fse.md`.

**Medicazioni avanzate (D123)**: resta il blocco oltre i 6 mesi per il medico di famiglia, come deciso; si cambia se Simone lo chiede o se l'atto regionale dice altro.

## Dopo la fermata finale del secondo giro (18/11/2026)

**D129 · Cartelle aperte con molte schede, e quello che si scrive resta per paziente.** Simone ha chiesto se la schermata con più cartelle aperte era provata. Nel browser era provata con due schede. Il limite di 20 era provato solo senza browser, e le pagine delle tappe 9 e 10 non erano provate dentro le schede. La prova nuova, con 21 pazienti inventati, ha trovato due difetti, ora corretti:

- **Scheda attiva fuori vista**: con molte schede la barra scorre, e la scheda del paziente attivo poteva restare fuori dalla parte visibile, soprattutto su tablet. Ora la barra scorre da sola fino alla scheda attiva, anche quando cambia la larghezza dello schermo; la pagina non si sposta.
- **Scritti persi cambiando paziente**: nelle pagine nuove, e nel certificato di malattia, quello che si stava scrivendo si perdeva passando a un altro paziente e tornando. Ora resta ricordato per paziente come la ricetta e la terapia (D68, D80), nella memoria della scheda del browser, che si svuota all'uscita. Vale per voci cliniche, parametri, piani terapeutici, presidi, consensi, deleghe, seguito delle prestazioni e certificato. Si cancella quando si registra; il file del referto no, perché il browser non lo conserva e va scelto di nuovo.

## Tappa 11 – Profilo Sanitario Sintetico (18/11/2026)

**D130 · Fonti della tappa 11.** Prima di costruire ho letto le fonti che `docs/fse.md` dava ancora da leggere:

- le specifiche di integrazione del Gateway (versione 2.26 del 30/10/2026), con i servizi, i due token JWT, gli errori e le tabelle dei valori;
- il modello del nodo regionale e le domande frequenti del Ministero;
- l'esempio di PSS che passa la validazione;
- lo schematron del PSS (versione 4.0) e i dizionari ufficiali;
- la DGR piemontese 19-1912 del 2025: il Piemonte usa il Gateway nazionale centralizzato;
- l'art. 20 del DM 2023 (accesso in emergenza).

Non si raggiungono da qui la guida HL7 Italia e il portale del Fascicolo; al loro posto valgono le regole dello schematron, che sono quelle che il Gateway applica. Che cosa ne è venuto è in `docs/fse.md`.

**D131 · Copie dei file ufficiali nel repository.** Lo schematron del PSS, sedici dizionari e un estratto LOINC sono in `packages/integrations/fse-ufficiale/`. Ogni file ha la sua provenienza (repository e commit del Ministero) e l'impronta SHA-256, e una prova controlla che nessuno li cambi a mano. Motivo: le prove e il simulatore devono girare senza rete, e il documento del programma va controllato con le regole vere. Il repository del Ministero non indica una licenza: è una domanda per la fermata. Per LOINC c'è l'avviso di licenza.

**D132 · Il simulatore del Gateway applica lo schematron ufficiale.** Come il Gateway vero, la validazione del simulatore controlla il documento con lo schematron e risponde con gli stessi tipi di errore (RFC 7807). Lo schematron usa XPath 1.0 più una funzione di XPath 2 (`matches`). Lo esegue un piccolo motore nostro su due librerie con licenza MIT, `@xmldom/xmldom` e `xpath`. Non provato: i controlli sui dizionari (errore «vocabolario») che il Gateway fa oltre allo schematron. Il simulatore controlla solo i codici dei dizionari copiati.

**D133 · Impostazioni del Fascicolo dello studio.** Servono i valori che lo studio riceve con l'accreditamento: radice OID dei documenti, identificativo del repository, radice OID degli invii, custode del documento, struttura del medico nel formato XON. Restano «da completare» finché la Regione non li assegna. Tre valori sono fissi:

- organizzazione 010, Regione Piemonte, che usa il Gateway nazionale (D130);
- tipologia della struttura «Territorio»: la tabella 58 la indica per i documenti di «uno specialista territoriale (ad es. MMG, PLS)»;
- assetto organizzativo AD_PSC130, «Medicina di Base».

Tipo di attività clinica e regime si scelgono tra i valori delle tabelle 57 e 63 della specifica del Gateway; codici e nomi stanno in un solo posto (`FSE_CLINICAL_ACTIVITIES`, `FSE_ADMINISTRATIVE_REQUESTS`), usato dal simulatore, dal servizio e dall'interfaccia. Nelle prove e nei dati dimostrativi si usano OBS («Documento stato di salute») e SSN («Regime SSN»): sono una proposta da confermare alla fermata. Le impostazioni le cambia l'amministratore nella pagina «Strumenti dello studio», che compare solo nel suo menu; chi lavora nello studio le legge.

**D134 · Il programma propone, il medico sceglie e conferma.** Dalla cartella si propongono:

- le patologie croniche, gli organi mancanti, i trapianti e le malformazioni;
- le allergie attive;
- le terapie croniche in corso, se hanno l'AIC o l'ATC e la via (le altre terapie in corso il medico le può aggiungere);
- l'anamnesi familiare, se ha il parente e il codice della patologia;
- gli ultimi parametri, gli stili di vita e la capacità motoria.

Le voci oscurate non entrano mai (art. 4, c. 3). Le riservate non si propongono: la pagina dice quante sono, e per farle entrare si toglie la riservatezza nella cartella. Una voce a cui manca un dato non si può spuntare, e la pagina dice che cosa manca.

Una sezione obbligatoria senza voci dice l'assenza con i codici ufficiali: per difetto «nessuna informazione»; «nessuna allergia nota» e simili solo se li sceglie il medico. Prima della validazione il medico conferma di aver controllato il contenuto voce per voce. Se cambia una scelta, la conferma si ripete. Motivo: il programma prepara, ma il documento è del medico che lo firma (regola 3: nessuna scelta clinica automatica).

**D135 · Campi nuovi nelle voci cliniche, dai dizionari ufficiali.**

- Problema: «patologia cronica»; categoria (diagnosi, organo mancante, trapianto, malformazione). L'organo mancante ha solo il codice del dizionario ICD-10 «Organi mancanti».
- Allergia: allergia o intolleranza; l'agente; il codice, cioè AIC o ATC per i farmaci, oppure l'elenco «Allergeni (No Farmaci)»; la criticità; «non più attiva».
- Anamnesi familiare: parente, patologia in ICD-9-CM, età all'esordio.
- Capacità motoria: un tipo di voce nuovo.

La scheda della terapia offre le dodici vie con il codice HL7. Le prende dal dominio attraverso il catalogo, così una terapia nuova ha sempre una via che il Profilo sa codificare.

**D136 · Validare, firmare, pubblicare, controllare lo stato.** Il medico valida: prima lo schematron nel programma, poi la validazione del Gateway. Poi firma (PAdES) e pubblica, oppure sostituisce la versione precedente. Infine il programma chiede lo stato della transazione.

Il Profilo è «pubblicato» solo quando lo stato dice che i dati sono arrivati a INI (SEND_TO_INI riuscito). Prima è «preso in carico», e la pagina ha «Controlla lo stato»; il simulatore può rispondere in due tempi per provarlo. Il servizio che valida e crea con una sola chiamata non si usa: il medico firma solo quello che il Gateway ha già validato. La specifica fa rifiutare i documenti più vecchi di 5 giorni (errore `max-day-limit-exceed`): la pagina lo ricorda dopo la validazione.

**D137 · Firma del Profilo simulata.** Il PDF si firma PAdES con un certificato di prova per ogni medico (`SimulatedDocumentSigner`). La firma digitale vera ha bisogno di un fornitore di firma qualificata (remota o con dispositivo) da scegliere: è una domanda per la fermata. L'interfaccia `DocumentSigner` è già quella che il fornitore vero dovrà rispettare.

**D138 · Certificati del Gateway.** Il Gateway vuole due certificati che Sogei rilascia con l'accreditamento: uno per il collegamento e uno per firmare i token. Il simulatore ne rilascia di prova e rifiuta quelli che non ha rilasciato. Quelli veri non entrano nel repository (regola 7): andranno tra i segreti del servizio.

**D139 · Versioni del Profilo.** Ogni versione nuova tiene lo stesso `setId`, ha il numero successivo e dichiara che sostituisce la precedente (RPLC). Il Gateway la riceve come sostituzione. La precedente resta consultabile con il suo PDF firmato e resta «pubblicata» finché INI non conferma la nuova. Il codice P81 («Versioni precedenti Profilo Sanitario Sintetico») non si usa ancora: il suo uso va chiarito con la Regione (`docs/fse.md`).

**D140 · Recapiti di studio del medico.** Il Profilo vuole nome e cognome del medico separati e almeno un recapito (schematron, ERRORE-38 ed ERRORE-40). Si inseriscono nella pagina «Recapiti di studio», raggiungibile da «Credenziali dei servizi» e dall'avviso del Profilo quando manca qualcosa. Li cambia solo il medico stesso. Il codice fiscale del medico resta quello del profilo creato con l'account: qui non si cambia.

**D141 · Indirizzo del paziente fuori dal Profilo.** Lo schematron non lo chiede. Se c'è, però, deve avere anche il codice ISTAT del comune (ERRORE-11), che l'anagrafica non ha. Per ora non entra; il programma lo scrive solo se è completo. Da rivedere quando l'anagrafica avrà il codice ISTAT del comune di residenza.

## Provenienza dimostrabile (18/11/2026)

**D142 · Nessun appiglio per pretese di copyright o di reverse engineering.** Richiesta di Simone: «fai in modo che nessuno possa rivendicare violazione del copyright o reverse engineering». La regola c'era dall'inizio: requisiti («Sviluppo indipendente» e licenza di Next²), regola 2, D87 e D89. Ora è anche documentata e controllata:

- `docs/provenienze.md` dice da dove viene ogni contenuto, a quali condizioni e chi lo controlla.
- Una prova su tutto il repository (`packages/brand/test/provenienza.test.ts`) accetta immagini, documenti e archivi solo con una provenienza dichiarata: le schermate fotografate dal programma, i file inventati di `genera.py`, i marchi. Una schermata o un manuale di un altro programma la fa diventare rossa. La stessa prova ammette nelle dipendenze di produzione solo licenze permissive.
- I cataloghi dello studio vengono dalle fonti pubbliche o li inserisce lo studio; nessun elenco si prende da altri programmi.

Nessuno può impedire a un terzo di avanzare una pretesa. Si può fare in modo che sia infondata e che lo si possa dimostrare. Per questo restano due cose:

- la revisione di un avvocato prima del lancio (requisiti);
- una proposta per la fermata: da ora le richieste arrivano a parole vostre, senza schermate di Next². Così la traccia resta pulita anche rispetto all'art. 7 della sua licenza, che vieta ogni analisi finalizzata a riprodurne i contenuti.

## Modelli dei certificati (18/11/2026)

**D143 · I modelli dei certificati entrano nel terzo giro.** Simone li chiede direttamente: certificato per l'attività sportiva non agonistica, porto d'armi, anamnestico per la patente «e via dicendo». Sono modelli fissi in cui cambiano solo i dati del paziente, in un menu «Modelli» degli strumenti, con caratteri, intestazione e dimensioni scelti dal medico, strutturati secondo le linee guida dove ci sono. Sono già nei requisiti («Altri certificati e moduli»).

Ordine: prima si chiude la tappa 11, poi la tappa 13 (modelli), poi la 12 (condivisione nell'AFT). La fermata resta dopo la tappa 12 e copre tutte e tre. Motivo: i modelli poggiano su due pagine appena fatte, «Strumenti dello studio» e i recapiti del medico; e Simone li ha chiesti due volte.

I testi dei modelli vengono solo dagli atti ufficiali (D142): dove un modello ufficiale non c'è, il testo lo scriviamo noi dai requisiti di legge, e lo segniamo da far verificare. Prima di costruire si leggono le fonti.

**D144 · Come sono fatti i modelli.** Ci sono due tipi di modello.

- **Modelli ufficiali.** Il testo è quello dell'atto, copiato parola per parola. Stanno in `apps/api/modelli/`, un file per modello, con fonte e versione; il servizio li controlla all'avvio, e un file sbagliato lo ferma (`apps/api/modelli/LEGGIMI.md`).
- **Modelli dello studio.** Per i certificati che non hanno un modello ufficiale. Li scrivono i medici o l'amministratore (requisiti: «modelli» tra i compiti dell'amministratore). I segnaposto sono controllati.

Al rilascio il programma mette i dati del paziente (dalla cartella) e del medico (dal profilo). Il medico compila i campi che il modello prevede e il luogo; la data è quella del giorno. Il programma non decide niente di clinico: ogni dichiarazione è del medico (regola 3). Rilascia solo il medico, con il permesso «firmare i certificati», come per i certificati INPS; la segreteria no.

Il certificato rilasciato si conserva com'era: testo, campi, fonte e versione del modello, impaginazione. Non si modifica: si annulla una volta, con un motivo (protezione nel database). Il PDF si rifà identico dal certificato conservato.

Se il modello fissa una validità in mesi, «valido fino al» è il giorno prima della stessa data, tanti mesi dopo. È un'interpretazione, da confermare con la Dr.ssa Rocca.

**D145 · Impaginazione scelta dal medico.** Simone: il professionista imposta caratteri, intestazione e dimensione. Si sceglie:

- il carattere, fra quelli standard del PDF: Helvetica, Times o Courier. Non vanno incorporati e non hanno licenze da rispettare (D142);
- la dimensione, da 9 a 14 punti;
- l'intestazione, fino a 6 righe (la prima in neretto), a sinistra o al centro;
- i margini, da 10 a 40 mm;
- il luogo proposto per «luogo e data»;
- il timbro, sotto lo spazio della firma.

C'è la prova di stampa prima di salvare. Vale per i certificati dai modelli; il testo dei modelli non cambia. Un certificato già rilasciato tiene l'impaginazione che aveva.

**D146 · «Strumenti» anche per i medici.** La pagina degli strumenti ha tre schede: modelli dei certificati, impaginazione (solo per i medici) e Fascicolo sanitario. La vedono i medici e l'amministratore, la segreteria no. Le impostazioni del Fascicolo le cambia solo l'amministratore.

**D147 · Il programma usato oggi dallo studio non si nomina nel codice.** Domanda di Simone: «confermi con assoluta certezza che nel codice non c'è traccia né alcun riferimento» a quel programma? Verificato il 18/11/2026:

- **Codice:** nessun riferimento in `apps/`, `packages/`, `sync/`, `fixtures/`, `scripts/` e `.github/`, né oggi né in tutta la storia (66 commit), né nei nomi dei file.
- **Immagini e documenti:** nella storia sono entrati solo le nostre schermate e i file inventati delle prove.
- **Testi:** il nome compare solo nei documenti che fissano la regola e ne tengono traccia (requisiti, `CLAUDE.md`, decisioni D87, D89 e D104, avanzamento, `docs/provenienze.md`), in un messaggio di commit e nella descrizione della pull request #3. Restano, perché sono la traccia del processo pulito: dicono che cosa non si è preso e perché.

Da ora una prova su tutto il codice (`packages/brand/test/provenienza.test.ts`) diventa rossa se il nome o l'indirizzo del programma compaiono nel codice. L'espressione è scritta in modo che il file della prova non li contenga.

**D148 · Farmaci dimostrativi veri, dalle liste AIFA.** Simone, sulle schermate: «"provalina" è davvero orrendo, trova il modo di poter mettere anche solo un principio attivo». Scelte del 18/11/2026:

- **Estratti veri invece di farmaci inventati.** Nel sito d'esempio (`fixtures/banche-dati/`) i file AIFA sono estratti dei file veri: intestazioni e righe copiate senza cambiare un byte dall'anagrafica delle confezioni e dalle liste di classe A e H del 30/6/2026, letti il 18/11/2026. AIFA pubblica i dati aperti con licenza CC BY 4.0 e chiede di citare la fonte (pagina «Open Data», letta lo stesso giorno). La citazione è nel generatore, nel `LEGGIMI.md` degli esempi e in `docs/provenienze.md`; nel programma, l'elenco «Banche dati dei farmaci in uso» dice da dove viene ogni dato.
- **Quali farmaci.** Uno per ogni problema dei pazienti dimostrativi, ognuno con un equivalente di marca: amlodipina per l'ipertensione, metformina per il diabete, atorvastatina per l'ipercolesterolemia. Poi:
  - dulaglutide, per l'esempio di nota AIFA e piano terapeutico. È la riga dell'elenco DPC della Regione Piemonte aggiornato al 9/7/2026: nota 100, «PT elettronico - Sistema TS»;
  - ceftriaxone, in classe H;
  - paracetamolo, che non è nelle liste di classe.
- **Prezzi e classi.** Sono quelli dei file del 30/6/2026. Servono a provare il programma, non a prescrivere, e non si aggiornano. Le prove interne che non producono schermate restano con i loro dati di prova («Farmaco di prova»).
- **Mappature AIFA complete.** Prima erano «da completare», perché dal cloud i file non si leggevano. Ora www.aifa.gov.it si raggiunge (D92), e drive.aifa.gov.it è stato aggiunto il 18/11/2026 con l'approvazione di Simone. Le intestazioni vere sono nelle mappature del repository; quelle di prova sono state tolte.
- **Controllo sui file interi.** Anagrafica: 160.101 righe. Classe A: 10.766. Classe H: 2.487. Tutti gli AIC hanno 9 cifre e tutti gli ATC sono nella forma attesa.
- **Prezzi che non sono numeri.** Nella classe H, 117 prezzi non sono numeri: 31 «-», perché c'è solo il prezzo massimo di cessione, e 86 prezzi dell'ossigeno a metro cubo («6,55/m³»). Senza una regola, l'intero file sarebbe stato rifiutato. Una mappatura ora può dichiarare quali valori, in un campo facoltativo, valgono «nessun valore» (`nessunValore`). Vale solo per i valori visti nei file veri, con il motivo nella nota. Il rapporto d'importazione dice quante celle ha letto così.
- **Nota AIFA.** Le liste di classe non hanno la colonna della nota: le note vengono dall'elenco DPC. La lista di trasparenza (`Lista_farmaci_equivalenti.csv`) ha nota e ATC per ogni AIC, ma scrive l'AIC senza lo zero iniziale, a 8 cifre. Va mappata in un passo dedicato: finché non lo è, il programma non conosce, per esempio, la nota 13 delle statine.
- **Equivalenti.** Si ordinano per prezzo e, a parità di prezzo, per nome e AIC: lo stesso ordine a ogni ricerca.

**D149 · Dati dimostrativi: solo adulti, terapie per principio attivo.** Due richieste del 18/11/2026:

- **Nessun paziente in età pediatrica.** Simone: «non mettere pazienti pediatrici!!». La schermata delle cartelle aperte mostrava pazienti di 4 e di 14 anni, che non hanno senso nello studio di un medico di medicina generale.
  - Il generatore ora ha un'età minima (`minAge`): i pazienti più giovani si saltano, gli altri restano gli stessi e nello stesso ordine.
  - Il seed chiede solo maggiorenni (`apps/api/src/db/demo.ts`). Una prova lo controlla.
  - Le prove interne restano con le età di prima, perché alcune hanno bisogno di minori.
- **Nessun nome di ditta o marchio nelle schermate per il sito di SCRIPT.** La richiesta è arrivata dalla sessione che fa il sito. Riporta le parole di Simone: «se ci sono dubbi, scegli un principio attivo in cui sia indicato "generico"». Il dubbio riguarda la pubblicità al pubblico di medicinali con obbligo di ricetta (d.lgs. 219/2006) e l'uso di marchi altrui.
  - I generici AIFA portano sempre il nome della ditta (per esempio «METFORMINA MYLAN GENERICS»): una confezione senza ditta non c'è.
  - Le terapie dimostrative sono quindi **per principio attivo**, come il programma già consente. Il nome è la descrizione AIFA del gruppo di equivalenza, letta dalla lista di classe A del 30/6/2026, per esempio «METFORMINA 500MG 30 UNITA' USO ORALE».
  - Anche il piano terapeutico dimostrativo è per principio attivo (dulaglutide).
  - La terapia nuova scelta dalla banca dati (schermate 12 e 13) va a un altro paziente, così la cartella del paziente principale resta senza ditte.
  - I nomi delle confezioni restano dove sono il punto della schermata: ricerca ed equivalenti (10), controlli della ricetta (07), terapia dalla banca dati (12 e 13). Quelle schermate servono alla documentazione, non al sito.
- **Difetto messo in luce.** Nel promemoria, una riga per principio attivo stampa solo il principio attivo, senza dosaggio né confezione (schermata 18). La descrizione giusta è quella AIFA del gruppo di equivalenza. È nelle liste di classe (colonna «Descrizione gruppo») ma non è ancora importata: da correggere, con le specifiche del promemoria alla mano.

**D150 · Quadri clinici dimostrativi credibili per l'età.** La Dr.ssa Rocca: un paziente nato nel 1995 difficilmente prende la metformina, è più credibile l'insulina. Simone: «nelle screenshot tieni conto delle condizioni che effettivamente un paziente sia probabile possa avere».

- **Quadri per età e sesso** (`apps/api/src/db/demo.ts`). Il seed sceglie il quadro clinico così:
  - sotto i 40 anni: diabete tipo 1 con insulina glargine e insulina aspart per gli uomini, ipotiroidismo con levotiroxina per le donne;
  - fra 40 e 64 anni: ipertensione con amlodipina, ipercolesterolemia con atorvastatina, oppure diabete tipo 2 con metformina;
  - dai 65 anni: ipertensione insieme al diabete tipo 2 o all'ipercolesterolemia.
- **Prove.** Anche la pressione dimostrativa dipende dall'età. Una prova controlla due cose: sotto i 40 anni non ci sono diabete tipo 2, ipertensione o ipercolesterolemia, e dai 40 anni non c'è il diabete tipo 1.
- **Codici e farmaci.** I codici ICD-9-CM (250.01, 244.9, 401.9, 250.00, 272.0) sono verificati il 18/11/2026 sulle edizioni inglesi dell'ICD-9-CM, che hanno gli stessi codici della versione italiana 2007. Le descrizioni sono quelle che scriverebbe il medico. I farmaci sono per principio attivo, con la descrizione AIFA del gruppo (D149).
- **Schermate.**
  - Dulaglutide, nella ricetta con i controlli e nel piano terapeutico, va a un paziente con diabete tipo 2.
  - L'amlodipina scelta dalla banca dati va a un iperteso.
  - Al paziente principale (30 anni, diabete tipo 1) si aggiunge l'ipotiroidismo, con pressione e peso da trentenne.
  - Le estrazioni casuali sono le stesse di prima, quindi i pazienti delle schermate non cambiano.
- **Che cosa non vale.** Le dosi (per esempio 14 unità di glargine la sera) sono dati inventati di pazienti inventati: non sono indicazioni terapeutiche (regola 3).

**D151 · La ditta dei generici si vede.** Simone: «l'importante è che il nome dei fornitori possa essere mostrato sui farmaci generici». I generici si distinguono per la ditta, e il medico deve poterla vedere quando sceglie una confezione.

- L'anagrafica AIFA ha la ditta titolare dell'AIC nella colonna `RAGIONE_SOCIALE`: la mappatura la importa nel campo `holder` (migrazione 0016).
- La ditta si vede nei risultati della ricerca dei farmaci (pagina «Farmaci e prestazioni», ricetta, terapia) e in una colonna della tabella degli equivalenti.
- Nelle schermate per il sito di SCRIPT le terapie restano per principio attivo, senza ditte (D149). Il programma la ditta la mostra, dove serve al medico.
- Nella scheda di una terapia già salvata la ditta non è un dato a parte: per i generici è già nel nome della confezione (per esempio «AMLODIPINA EG»). Si può aggiungere se servirà.

**D152 · Tutti i farmaci e tutte le prestazioni restano nella cartella, ognuno con il suo storico; i farmaci hanno un colore per tipo.** Richiesta di Simone del 18/11/2026, sopra D65 e D66: ogni farmaco prescritto con il suo storico, i cronici e i suggeriti distinti dal colore, «visite o esami» nei loro menu. Simone: niente formattazione elementare del testo, meglio lo sfondo, con una piccola legenda sempre nello stesso punto, e colori scelti secondo il significato.

- **Farmaci prescritti** (menu della cartella e pagina propria): le terapie in corso, quelle sospese o concluse (la parola è «concluse» dalla D176) e i farmaci prescritti senza una terapia in cartella. Le righe senza terapia si raggruppano per AIC; senza AIC, per principio attivo; senza nessuno dei due (scritte a mano), per nome. Ogni voce apre il suo storico: quello della terapia (D65) o uno nuovo per AIC, principio o nome. La regola di corrispondenza è una sola, per lo storico e per l'elenco: il numero di ricette di una voce è quello che il suo storico mostra, e una prova lo controlla voce per voce. Le terapie riservate, e le loro righe, le vede solo chi può (come nello storico).
- **Colori**, sempre con la parola accanto e mai al suo posto. Lo sfondo tenue della riga, con una barra a sinistra nello stesso colore pieno, dice come si prende il farmaco:
  - **cronica: azzurro**, la continuità; è il blu di SCRIPT, il colore della struttura;
  - **ciclo con data di fine: verde**, un percorso che si chiude;
  - **al bisogno: giallo**, il più leggero, per l'uso saltuario. È più chiaro dell'evidenziatore e non ha mai il bordo scuro delle selezioni (D69).

  La tipologia sulla ricetta ha un'etichetta **viola**: «S · suggerita dallo specialista» o «H · da ricovero». Il viola vuol dire «proposta da un altro medico». Sfondo ed etichetta stanno insieme, senza regole di precedenza: una terapia cronica suggerita dallo specialista ha lo sfondo azzurro e l'etichetta S. **Senza colore**: non in corso (sospesa, conclusa, o prescritta senza terapia). Contrasti provati sui token (testo ≥ 4,5:1 su ogni tinta, barre ≥ 3:1).

- **Legenda**: piccola, uguale per ogni paziente, sempre in testa all'elenco dei farmaci (nella cartella subito sotto «Terapia in corso», nella pagina dei farmaci sotto la testata).
- **Visite ed esami prescritti** (menu della cartella e pagina propria): due gruppi, «Visite» ed «Esami e altre prestazioni». È una visita la prestazione la cui descrizione comincia con «VISITA», «PRIMA VISITA» o «TELEVISITA», oppure nomina la visita dopo un trattino. La regola è verificata il 18/11/2026 su tre elenchi interi, senza eccezioni:
  - catalogo regionale della D.D. 868/2024: 349 visite;
  - catalogo regionale della D.D. 990/2024: 356 visite. Le uniche due che non cominciano con «VISITA» sono le rivalutazioni al centro demenze, 8901.85 e 9412.85;
  - nomenclatore nazionale, allegato 4 del DPCM LEA, PDF del Ministero in 5 parti scaricato da Simone: 61 visite su 2113 prestazioni.

  Cercare la parola in qualunque punto della descrizione non basta: il nomenclatore la usa nelle note. Esempi: «ELETTROCARDIOGRAMMA. Non associabile a Prima visita cardiologica», «Incluso: Visita anestesiologica» negli interventi, e la spiegazione della consulenza genetica. Consulti, colloqui e valutazioni non sono chiamati visite dalle fonti e stanno tra gli esami e le altre prestazioni. A ogni catalogo nuovo il rapporto d'importazione ripete la prova: conta le visite ed elenca le voci che nominano la visita senza esserlo, perché una persona le controlli.

- Il catalogo in vigore dal 30/10/2026 (allegato C della D.D. 710/2026) non è pubblicato con l'atto: la pagina del Bollettino collega solo il testo. Va chiesto o scaricato da Simone (vedi `docs/avanzamento.md`); quando entrerà, il rapporto rifarà la prova.

**D153 · Ricerca delle prestazioni per parole chiave, per tutti gli esami.** Simone: scrivendo «rachide» si devono trovare tutte le prestazioni che lo coinvolgono; lo stesso per gli esami, «potassio, oppure K», «glicemia o glucosio»; le varianti con codici regionali diversi devono comparire; si cerca anche iniziando a scrivere il codice. Regole generali, non un elenco di casi:

- **Parole**: tutte le parole della domanda, in qualunque ordine, ognuna all'inizio di una parola della descrizione. Non contano maiuscole, accenti e segni. Le parole di una o due lettere (K, RX, TC) valgono solo intere. «rachide» non trova «ARACHIDE». «lombo sacrale», «lombo-sacrale» e «lombosacrale» si trovano a vicenda. La branca trova la prestazione, ma conta meno.
- **Codici**: l'inizio del codice del catalogo o del nomenclatore («codice DM»), con o senza punti, anche quando comincia con una lettera (G9.01). Il codice vale più delle parole.
- **Varianti**: le voci con lo stesso codice del nomenclatore restano vicine, per esempio le sei del glucosio, 90.27.1. Prima viene la voce che comincia con la parola cercata («glicemia» dà il glucosio prima delle dialisi «con soluzioni di glucosio»); a parità di punti, il gruppo con la descrizione più corta.
- **Materiali**: la sigla tra quadre in fondo alla descrizione si mostra per esteso e si può cercare («glucosio urine» trova [U] e [DU]):
  - S siero/sangue, P plasma, U urine e DU urine 24 ore vengono da Simone;
  - (SG)ER eritrociti, SG e (SG) sangue, SA saliva e LA liquido amniotico vengono da un elenco regionale campano, letto negli estratti di una ricerca. Simone ha chiesto di non scriverlo nell'interfaccia: la fonte resta nei dati e in `docs/provenienze.md`;
  - [ALB] e [F] restano come sono scritte, senza fonte.

  Il DM 22/7/1996, da cui vengono le sigle, dice solo che la parentesi quadra indica «il materiale nel quale si dosa l'analita» (S.O. n. 150, p. 7).

- **Sinonimi** come dati, in `packages/reference/data/ricerca-prestazioni.json`. Ogni gruppo ha un codice d'esempio verificato sul catalogo intero della D.D. 990/2024 e la fonte.
  - **Simboli chimici** degli elementi che compaiono nel catalogo: K, Na, Cl, Ca, Mg, Fe, Li, Ni, Cu, Zn, Cd, Pb. Sono «sigle»: valgono quando il medico le scrive, ma «potassio» non si allarga a ogni parola «K» (le catene K delle immunoglobuline). Esclusi Cr (per molti è la creatinina), Se e Al (sono parole italiane) e Co.
  - **Nomi d'uso**: glicemia e glicosuria per glucosio, azotemia per urea, uricemia e acido urico per urato, sideremia per ferro, natremia, kaliemia, transaminasi.
  - **Sigle che il catalogo non scrive**: HbA1c, INR, PTT, GGT, PCR, TAC, RMN, EEG, MOC e DEXA.
  - **Regola generale per i nomi in «-emia» e «-uria»**: si cerca anche la radice (colesterolemia → colesterolo, proteinuria → proteine), se ha almeno 5 lettere.
- **Provata sul catalogo intero** (4739 voci della D.D. 990/2024): l'indice si costruisce in circa 60 millisecondi e una ricerca dura da 1 a 25. L'indice sta in memoria per ogni versione del catalogo, che dopo l'importazione non cambia (A2).

**D154 · I due codici della specialistica e il codice scritto a mano.** Simone: i codici regionali vanno aggiornati ogni giorno, perché se un codice cambia alcune strutture rifiutano la ricetta; quando l'aggiornamento non c'è ancora, il medico deve poter scrivere il codice a mano, se è consentito. Le specifiche del Sistema TS (prescrizione, 5/12/2024, pp. 28 e 40–42) dicono quattro cose:

- per la specialistica sono obbligatori il codice del nomenclatore (`codProdPrest`, il «codice DM») e quello del catalogo regionale (`codCatalogoPrescr`), coerenti tra loro, più la descrizione del catalogo, che è ciò che vede la struttura;
- il Sistema TS, e prima di lui il SAR, controlla la coppia sul catalogo che la Regione gli ha trasmesso, non sulla copia del programma;
- un codice nuovo scritto a mano viene quindi accettato, se la Regione lo ha già trasmesso;
- la nota libera (`descrTestoLiberoNote`) non sostituisce il codice.

Scelte:

- **La riga conserva entrambi i codici** (migrazione 0017). Scegliendo dal catalogo, il codice del nomenclatore viene dalla voce del catalogo; se la riga non lo porta, il programma lo ricava dal catalogo in uso, quando la prepara e quando la invia. Al SAR arrivano entrambi.
- **R10**, nella versione 2026-11-18.3 delle regole: blocca se manca il codice del nomenclatore, e se quello scritto non è quello del catalogo in uso. Punti e spazi non contano. Le ricette controllate con le versioni precedenti restano com'erano: la regola lo legge da un valore della versione.
- **R18**, regola nuova: avvisa se il codice non è nel catalogo regionale in uso e chiede un motivo, che resta registrato con il controllo. Il controllo finale è del SAR. Tace se nessun catalogo è importato. La numerazione dei requisiti finisce a R17: R18 c'è dalla versione .3.
- **Modulo «scritta a mano»** nella ricetta specialistica: codice del catalogo, codice del nomenclatore (DM) e descrizione come nel catalogo della Regione, con la spiegazione di quando usarlo.
- **Simulatore del SAR**: può avere il «catalogo della Regione» e allora rifiuta le coppie che non conosce, dicendo quale prestazione.

L'aggiornamento quotidiano del catalogo è nell'aggiornamento automatico (attività a parte). In produzione la fonte giusta è il catalogo strutturato del CSI Piemonte, se esiste per le software house: è una domanda per la fermata.

**D155 · L'interfaccia si prova con i tre motori dei browser.** Domanda di Simone: «sarà dunque un programma indipendente in cloud compatibile sia per windows che per apple, giusto?». I requisiti chiedono «browser su PC e tablet, nessuna installazione». Fino a qui la prova nel browser girava solo con Chromium, il motore di Chrome e di Edge (D74). Ora la stessa prova gira anche con WebKit, il motore di Safari su Mac e iPad, e con Firefox: due lavori di CI in più, che scelgono il motore con `E2E_BROWSER` e scrivono la versione del browser. La prova controlla che il motore avviato sia quello chiesto, e un nome sconosciuto la ferma subito. In locale resta Chromium, l'unico installato nella macchina di sviluppo. Non provato: WebKit in CI gira su Linux, quindi non è Safari su un Mac o su un iPad veri; quella prova va fatta sui dispositivi dello studio.

**D156 · Le banche dati si aggiornano da sole ogni notte, con un comando e con un pulsante; la vecchiaia di una versione si misura sul controllo della notte.** Simone: elenchi, moduli e banche dati devono poter essere aggiornati di continuo, «o con un comando o in automatico secondo una cadenza appropriata e/o prevista»; i codici regionali «ogni giorno». I requisiti dicono già «ogni notte, senza interventi manuali» (A1) e chiedono di avvisare quando una versione è «più vecchia del previsto per quella fonte» (A6). Scelte:

- **Un solo giro per tutto**: `sync/`, poi l'importazione con i suoi controlli, poi il registro (`reference_update_run`, migrazione 0018). Lo stesso giro parte dall'orologio di ogni notte, dal comando `pnpm banche-dati:aggiorna` e dal pulsante «Aggiorna adesso». Il pulsante è solo per l'amministratore dello studio: azione nuova `admin.reference_data`, nella matrice dei permessi.
- **Ogni notte tutte le fonti**, all'ora scelta in configurazione (proposta: 03:30). È fuori dall'intervallo che il cambio dell'ora salta o ripete, e l'orologio regge comunque qualunque ora: un'ora ripetuta vale la prima volta, un'ora saltata si sposta dopo il salto. Nessuna cadenza diversa per fonte: A1 vuole tutte le fonti ogni notte, e le richieste condizionate rendono leggero il controllo di una fonte ferma. La cadenza di pubblicazione di ogni fonte resta scritta in `sync/fonti.json` e serve alla soglia d'età.
- **Giro perso**: se il servizio era spento all'ora prevista, il giro parte un minuto dopo l'avvio. **Uno alla volta**: un vincolo del database sul giro «in corso», che vale anche con più istanze. Un giro fermo da più di 6 ore si chiude come interrotto, la stessa durata del lucchetto di `sync/`.
- **`sync/` scrive anche un rapporto JSON** (`ultimo-rapporto.json`, con l'identificativo del giro) e l'ora di ogni controllo riuscito, anche per i file fermi (`controllato_il`). Le ore hanno ora i millisecondi: con i secondi due giri vicini non si distinguevano, e il sabotaggio lo ha mostrato.
- **«Più vecchia del previsto» (A6)** non si misura più solo sull'età del download. Una fonte ferma è aggiornata se stanotte è stata controllata. L'avviso c'è quando:
  - il controllo dell'ultimo giro è fallito;
  - il giro di stanotte manca;
  - una versione più nuova aspetta: trattenuta dai controlli, non importabile, o un PDF da trascrivere. È il caso del catalogo regionale quando esce una determina nuova.

  Accanto alla data, il motivo in parole e l'ora del controllo della fonte.

- **Soglia d'età (`vecchiaDopoGiorni`)**: solo dove la fonte dichiara una cadenza regolare, cioè l'intervallo più lungo dichiarato più una notte. ISTAT dichiara «almeno ogni sei mesi», quindi 185 giorni. Per l'anagrafica AIFA, pubblicata ogni giorno ma a volte uguale, una soglia d'età darebbe avvisi falsi: vale il controllo di ogni notte. Le altre fonti non hanno una cadenza regolare. Sostituisce il «da completare» di D62.
- **Regola 7**: senza `BANCHE_DATI_DIR` il servizio non aggiorna nulla, ed è il caso dello sviluppo e delle prove. Le prove usano il sito d'esempio in locale. In produzione le fonti sono quelle pubbliche di `sync/fonti.json`, scaricate per leggere dati aperti, come chiedono i requisiti.

Non provato: il giro sulle fonti vere (il primo va fatto da un computer dello studio, come dicono i requisiti) e due istanze del servizio insieme. I moduli dei certificati entreranno tra le fonti controllate con i loro atti, alla tappa 13.

**D157 · Gli atti che modificano il catalogo si trascrivono come modifiche.** Simone ha mandato il PDF della D.D. 710/A1400B/2026 (BUR n. 44 del 5/11/2026): testo e allegati A, B, C e D. L'allegato C non è il catalogo intero, sono 69 righe di 3 pagine. Gli allegati sono tre elenchi di voci:

- A: 27 voci prescrivibili fino al 29/10/2026;
- B: 56 voci di radioterapia prescrivibili fino al 12/01/2027;
- C: 69 voci dal 30/10/2026, nuove o al posto di voci di A.

Il catalogo in vigore è quindi il precedente più queste modifiche. Alcuni codici del catalogo cambiano a parità di prestazione: 45.30.1 diventa 45.30.1A, 42.33.1 diventa 42.33.1A, 90324.1 e 90324.2 diventano 90324. È il caso di cui parlava Simone, delle strutture che rifiutano un codice cambiato. Scelte:

- **Trascrizione «solo modifiche»** (`solo_modifiche` nella scheda, colonna `operazione` con `aggiunge` o `toglie`). La versione intera si ricostruisce dalla versione della serie in vigore il giorno prima e si salva come le altre: immutabile, dalla data dell'atto. La consultazione alla data (A5) non cambia. Trascrivere 69 righe invece di più di 3000 rende possibile tenere il catalogo al passo con ogni atto, anche senza il catalogo strutturato.
- **Un atto per data**: per la D.D. 710, A e C dal 30/10/2026, B dal 13/01/2027. Gli atti si applicano per data, dopo le versioni intere.
- **Chiave**: codice del catalogo e branca. Senza branca valgono tutte le righe del codice, e l'allegato A le elenca tutte. Maiuscole, accenti e spazi non contano: nel PDF le branche vanno a capo dentro le celle.
- **Controlli**: senza una versione prima dell'atto non si applica nulla. Una voce da togliere che la base non ha ferma l'atto, perché la base non è quella su cui l'atto è scritto.
- Il PDF resta fuori dal repository. Nelle prove ci sono righe copiate parola per parola dagli allegati A e C, con le pagine; la provenienza è in `docs/provenienze.md`.

Il catalogo vero non è ancora nel programma. L'ultimo catalogo intero letto è quello della D.D. 990/2024, e mancano gli aggiornamenti della D.D. 444/2025 e della D.D. 590/2026. Applicata alla D.D. 990/2024, la D.D. 710 darebbe un catalogo senza le modifiche del 2025 e del 2026. Serve il catalogo strutturato del CSI Piemonte, già domanda della fermata, oppure i PDF delle due determine. La trascrizione della D.D. 710 si prepara appena c'è la base, e una persona la controlla prima dell'uso (A8).

Nel testo dell'atto c'è un'incoerenza: le premesse dicono che l'allegato B vale «sino al 12 gennaio 2026», la parte che determina «sino al 12 gennaio 2027». Vale la parte che determina, ed è coerente con il resto dell'atto.

**D158 · Struttura comune dei modelli e i primi due modelli ufficiali.** Simone: «la struttura e i font dei modelli deve essere standardizzato. Poi modificabile, ma comunque con una formattazione iniziale standard fra tutti». Scelte:

- **Una struttura per tutti i modelli**, ufficiali e dello studio:
  - intestazione del medico;
  - titolo;
  - riferimento normativo, sotto il titolo. Per i modelli ufficiali, per difetto, è l'atto della fonte con la pubblicazione;
  - testo;
  - luogo e data;
  - firme: il medico a destra con il timbro, le altre firme a sinistra;
  - note in fondo, in corpo più piccolo, come nei moduli cartacei.

  Caratteri e dimensioni restano quelli dell'impaginazione del medico (D145). La riga di luogo e data non si ripete se il testo li scrive già.

- **Pagine**: un paragrafo che sta in una pagina non si spezza. L'ultimo paragrafo, la dichiarazione finale, resta sulla pagina di luogo, data e firme. Le note restano insieme. Una prova stampa testi da 15 a 45 righe e controlla ogni volta che la dichiarazione finale sia con le firme.
- **Caselle**: una scelta con `boxes` si stampa come nel modello cartaceo, «[X] No [ ] Pregressa [ ] In atto». Sullo schermo è una riga di pulsanti. Il testo del modello resta quello dell'atto; cambia solo come si segna la scelta.
- **Le parti restano con il certificato** (migrazione 0019): riferimento, note, luogo e data e altre firme si conservano al rilascio come il testo. La ristampa è identica anche se il modello cambia.
- **Modelli ufficiali**, dal testo degli atti confrontato con le immagini della Gazzetta:
  - sportivo non agonistico: allegato 2 del DM 8/8/2014, valido un anno. La frase dell'atto «Luogo, data, timbro e firma del medico certificatore.» sta sotto la firma;
  - porto d'armi: allegato 1 del DM 28/4/1998, con le firme del dichiarante e del medico e con le note dell'atto. È valido tre mesi, perché l'atto lo vuole «di data non anteriore a tre mesi». Accenti e «Post-operatorie» come nella scansione; il refuso «sostenze» dell'atto resta.

  «Unità sanitaria locale n.», «Regione» e «Numero tesserino assistito» sono voci del 1998. Restano come nell'atto, compilate dal medico; il tesserino è facoltativo, finché non si conferma con l'ASL che cosa scrivere oggi.

- **Anamnestico per la patente**: nessun modello nazionale. L'art. 119, comma 3, del Codice della strada chiede solo che la certificazione tenga conto dei «precedenti morbosi del richiedente dichiarati da un certificato medico rilasciato da un medico di fiducia». Il modello proposto seguirà la struttura dei PDF mandati da Simone, con un testo nostro da far controllare a Chiara. Quei PDF però non sono più in questa sessione: servono di nuovo, oppure il modulo che usa Chiara.

**D159 · Il catalogo regionale in vigore, trascritto dai PDF e da controllare.** Simone ha mandato il PDF della D.D. 590/A1400B/2026 del 20/9/2026 (BU n. 38 del 24/09/2026) in tre parti: testo, allegato A intero (il catalogo, 194 pagine) e allegato B. Il catalogo vale per le ricette prescritte dal 21/09/2026. Scelte:

- **Base e modifiche.** L'allegato A della D.D. 590 è la versione intera dal 21/09/2026. Sopra, la D.D. 710/2026 come modifiche (D157): allegati A e C dal 30/10/2026, allegato B dal 13/01/2027. Il programma ricostruisce le tre versioni: 5107, 5149 e 5093 voci. La D.D. 444/2025 non serve più, perché la D.D. 590 ripubblica il catalogo intero.
- **Estratto in automatico, entra in uso solo dopo il controllo di una persona (A8).** Una scheda con `controllato_da: null` è «da controllare»: non si importa e ogni importazione la segnala tra le cose da guardare a mano. Così il lavoro fatto resta nel programma e si vede, ma non si usa prima del controllo.
- **Le trascrizioni stanno nel programma**, in `packages/reference/data/trascrizioni/`: è la cartella per difetto dell'importazione e dell'aggiornamento di ogni notte. `BANCHE_DATI_TRASCRIZIONI` e `--trascrizioni` la sostituiscono.
- **Differenze dal PDF**, tutte elencate in `docs/catalogo-regionale.md`:
  - le 2 voci non prescrivibili restano fuori (90418.1 e 90418.2, test reflex del TSH);
  - 7 righe ripetute identiche nell'atto, anche nella D.D. 990/2024, ci sono una volta sola;
  - 26 descrizioni e 16 note sono tagliate nel PDF, al bordo della cella. Sono completate con il testo della stessa voce, per codice e branca, nella D.D. 990/2024. È il testo di un altro atto ufficiale, non un testo ricostruito: in tutte le altre voci in comune le descrizioni dei due atti sono uguali;
  - una parola che va a capo dopo il trattino si riunisce come la stessa parola dentro una riga, nei tre atti. Senza nessuna prova, si riunisce senza spazio, come quasi tutti i trattini dentro le righe;
  - nella D.D. 710 le branche spezzate nella cella si scrivono come nel catalogo.
- **Controlli all'importazione.** Il rapporto rifà la prova della regola delle visite (D152): 348 visite su 5107 voci. La voce 11.99.2 nomina le visite di controllo senza essere una visita, e resta da guardare.
- **Fonte strutturata.** Il PDF dell'allegato A è stampato da un file Excel della Regione («Allegato A_Catalogo Ambulatoriale_092026_ALL.xlsx», scritto in testa a ogni pagina). Con quel file, o con il catalogo strutturato del CSI Piemonte, il confronto si fa da programma, riga per riga. È una domanda per la fermata, insieme a chi controlla la trascrizione.

Non provato: il catalogo vero nelle schermate e nelle ricette, perché non è ancora controllato. Le prove usano copie delle schede con un nome di prova in `controllato_da`.

**D160 · Modelli proposti: il certificato anamnestico per la patente.** Per la patente non c'è un modello ufficiale, né nazionale né della Regione Piemonte (art. 119, comma 3, del Codice della strada: il certificato del medico di fiducia, senza modello). Simone: «per l'anamnestico patente prendi comunque spunto dai pdf allegati». Come previsto in D143, il testo lo scriviamo noi dai requisiti di legge e lo segniamo da verificare. Scelte:

- **Un terzo tipo di modello, «proposto».** Sta con gli ufficiali in `apps/api/modelli/`, con `"official": false` e `proposal`, cioè che cosa resta da verificare. Ha la base di legge come fonte. Il catalogo vuole o l'uno o l'altro; il dominio controlla fonte e nota. Nell'interfaccia si vede come «modello proposto, da verificare»; il certificato rilasciato è un «modello proposto».
- **Gruppi di malattie dalla legge**: allegato III del D.Lgs. 59/2011 (vista, cardiovascolari, diabete, epilessia, alcol, sostanze e medicinali, turbe psichiche, malattie neurologiche e apnee nel sonno), artt. 321–323 del DPR 495/1992 (arti, vista, udito). Le «altre malattie» dell'appendice II all'art. 320 (per esempio endocrine, del sangue, renali) sono una voce sola: l'appendice non è stata letta.
- **Struttura dai moduli in uso**: un gruppo per riga con «No/Sì» e le note, da quanto tempo il medico ha in cura la persona, la dichiarazione dell'interessato, le due firme. Il testo è nostro; dei moduli non si copia nulla.
- **Niente giudizio di idoneità.** Uno dei moduli chiede al medico «compatibile/incompatibile con la guida». Il certificato riporta l'anamnesi; il giudizio spetta al medico accertatore o alla Commissione medica locale, e la nota stampata lo dice.
- **Validità tre mesi**, dalla scheda del Ministero della Salute («in data non anteriore ai tre mesi precedenti»), che dice anche che serve solo per il primo rilascio e il primo rinnovo.

Da verificare con la Dr.ssa Rocca prima dell'uso: il testo, i gruppi e le «altre malattie». È una domanda per la fermata, insieme ai moduli che usa oggi.

**D161 · Condivisione del riepilogo tra i medici dell'AFT che usano il programma (tappa 12).** Tra chi usa il nostro programma, la condivisione della medicina di gruppo si estende all'AFT (D104, D110), con le regole del dossier sanitario: il medico curante decide, il paziente consente, si vede il minimo, ogni accesso resta registrato. Scelte:

- **AFT nel programma.** Un medico titolare la crea; i colleghi entrano su invito, con il loro codice regionale, e solo accettando. Un medico sta in una sola AFT alla volta. Chi esce resta nella storia con la data d'uscita: AFT e membri non si cancellano e ogni modifica va nello storico (migrazione 0020).
- **Il titolare decide.** Per difetto non condivide. Attiva la condivisione dei suoi pazienti nell'AFT, e la spegne quando vuole; uscendo dall'AFT la spegne subito.
- **Il paziente decide.** Consenso a parte, specifico, «Condivisione del riepilogo con i medici dell'AFT», registrato in cartella come gli altri; revocabile, con effetto immediato.
- **Il minimo.** Il collega vede solo il riepilogo: allergie e reazioni, problemi, terapie in corso, ultimi parametri, ognuno con il suo stato clinico. Viene dalla composizione del Profilo sanitario (tappa 11), che lascia fuori le voci oscurate e riservate. Nessun conteggio delle voci escluse: chi consulta non deve capire che il paziente ha oscurato qualcosa. Un avviso fisso dice che il riepilogo può non essere completo e non certifica lo stato di salute (Garante, linee guida sul dossier sanitario del 4/6/2015, par. 5.1).
- **Come si consulta.** Con il codice fiscale e il motivo dell'accesso, almeno 10 caratteri; nessun elenco dei pazienti dei colleghi. Se il riepilogo non c'è, la risposta è la stessa in ogni caso; il motivo preciso va nel registro del medico curante.
- **Registro.** Ogni consultazione, consentita o negata, va nel registro degli accessi del medico curante, con il medico, lo studio, il motivo e l'esito. Il titolare la vede in Strumenti › AFT; è anche nell'esportazione completa.
- **Chi consulta.** Solo i medici titolari. Il sostituto no, per ora: è una domanda per la fermata, come chi può creare un'AFT e se il paziente va avvisato di ogni consultazione.
- **Fonti (lette il 19/11/2026).** D.Lgs. 502/1992, art. 8; D.L. 158/2012, art. 1; ACN 2022-2024, artt. 29 e 43; accordo integrativo del Piemonte (D.G.R. 31-8647/2024), art. 22; Garante, linee guida sul dossier sanitario del 4/6/2015, par. 3, 5.1, 5.2, 6 e 7. Che cosa dice ognuna e come la segue il programma: `docs/aft.md`, «Fonti». Hanno confermato le scelte sopra e ne hanno aggiunte quattro, qui sotto.
- **Dati precedenti al consenso.** Si condividono solo con un secondo consenso, «anche dei dati precedenti al consenso» (Garante, par. 3, «consenso per il pregresso»). Senza, il riepilogo contiene solo le voci dal giorno del consenso, e lo dice. La data di una voce è quella in cartella; per le terapie l'inizio, per i parametri la misura.
- **Attività svolta e registro di AFT.** Il collega che visita il paziente registra tipologia (ambulatorio, domicilio, telefono, televisita, altro), esito, note e ora, alle stesse condizioni della consultazione e mai nel futuro. L'attività va nella tabella `aft_activity` (migrazione 0021: storico, nessuna modifica né cancellazione) e nella cronologia del medico curante, «Collega dell'AFT: …» (accordo integrativo, art. 22, c. 2, 3 e 5; ACN, art. 43, c. 7, lett. b). Il collega non scrive nella cartella del collega.
- **Consultazioni per paziente.** Nella cartella, in «Privacy», il titolare vede chi ha consultato o annotato i dati del paziente, quando e da quale studio, per rispondere alla sua richiesta entro 15 giorni (Garante, par. 5.2). La segreteria no.
- **Motivi comuni.** L'interfaccia propone quattro motivi d'accesso; se ne può sempre scrivere un altro.
- **Non fatto.** Avvisi sugli accessi anomali (Garante, par. 7, lett. c): fatti nella tappa 14 (D177), con le soglie «da completare». Scambio con programmi diversi (accordo integrativo, art. 22, c. 1): condividono solo i medici che usano questo programma. Scheda intera invece del riepilogo (ACN, art. 43, c. 5, lett. h) e prescrizione e certificazione del collega (accordo integrativo, art. 22, c. 2): domande per la fermata.

**D162 · Regola degli hook di React in ESLint.** Nella pagina Privacy un hook chiamato dopo un'uscita anticipata faceva cadere la pagina; l'ha trovato solo la prova nel browser. ESLint ora applica `react-hooks/rules-of-hooks` a `apps/web/src` (pacchetto `eslint-plugin-react-hooks` 7.1.1, MIT, solo per lo sviluppo). Solo questa regola: le altre del pacchetto riguardano il compilatore di React, che il programma non usa. Provata con un sabotaggio.

**D163 · Strumenti: tutte le impostazioni in un posto, per ruolo (tappa 14).** Richiesta di Simone del 19/11/2026: «nel pannello admin o strumenti ci devono essere tutte le varie opzioni di configurazione e impostazioni del programma». Strumenti ha una scheda per area e ognuno vede le sue: l'amministratore studio, utenti, postazioni e stampa, elenchi, modelli, Fascicolo, banche dati, registro di amministrazione, stato del servizio; il medico dati dello studio (in lettura), postazioni e stampa, elenchi, modelli, impaginazione, Fascicolo, banche dati; il titolare anche AFT, importazione e registro. Chi può modificare lo decide il servizio, non la scheda. Ogni azione di amministrazione va nel registro degli accessi come «amministrazione», con area, azione e nomi dei campi (mai password o segreti), anche quando è negata; il registro di amministrazione lo leggono l'amministratore e i titolari, perché un ruolo dato da un amministratore apre le cartelle. Azioni nuove nella matrice: `admin.studio`, `archive.grants`, `studio.lists`, `studio.admin_log`. Restano fuori dal pannello, per scelta: le regole di prescrizione (D41, D47), i testi dei modelli ufficiali (D144), le mappature e le soglie di vecchiaia delle banche dati (D156), i valori fissi del Fascicolo (D133), i segreti del servizio (regola 7), le credenziali dei medici (D100) e il registro, che non si modifica (D23).

**D164 · Utenti e ruoli dall'amministratore (tappa 14).** L'amministratore crea gli utenti (nome utente, nome, email, uno o più ruoli, dati del medico) con una password temporanea mostrata una volta e da cambiare al primo accesso; li modifica, li sospende e li riattiva, li sblocca (dalla D179 medici e segreteria li sblocca solo il server, e la loro password la riceve il titolare che li conferma). Regole, ognuna con prova e sabotaggio: permesso `admin.users` controllato nella rotta prima della validazione e di nuovo nel servizio; nessuno cambia i propri ruoli e nessuna azione vale su sé stessi; l'ultimo amministratore attivo non si toglie, anche con due richieste insieme (righe bloccate per la transazione); il ruolo di titolare crea l'archivio «Archivio di Nome Cognome» e la riga del medico; togliere un ruolo non cancella nulla e la risposta dice che cosa resta. Nome utente da 3 a 64 caratteri fra minuscole, cifre, punto, trattino e trattino basso, unico in tutto il programma (indice esistente); codice fiscale e codice regionale del medico unici nello studio. L'amministratore cambia anche nome, cognome e codice fiscale del medico (domanda per la fermata). I limiti dei poteri dell'amministratore sull'accesso clinico sono in D179.

**D165 · Password (tappa 14).** Da 12 a 128 caratteri dopo la normalizzazione NFC, diversa dall'attuale e dal nome utente; nessuna regola di composizione e nessuna scadenza. Sono valori di sicurezza scelti qui, senza una fonte letta (né AgID né NIST né il Garante): domanda per la fermata. Gli errori sulla password attuale contano come tentativi falliti con le soglie dello studio (D29) e un utente bloccato riceve 429; il cambio chiude le altre sessioni dell'utente; il cambio non risponde mai 401, che nell'interfaccia vuol dire «sessione finita». Con la password temporanea, dopo password e secondo fattore si apre solo la pagina del cambio: ogni altra rotta risponde 403. La password temporanea non scade (valore da completare).

**D166 · Dati e impostazioni dello studio dal pannello (tappa 14).** Nome, tipo, regione, indirizzo completo (via e civico, CAP, comune, provincia), telefono, email, PEC, intestazione dello studio (fino a 6 righe), sicurezza dell'accesso (D29), tempo di attesa degli invii (D94), soglie degli avvisi sugli accessi anomali. Si salvano per gruppi interi, ognuno con il suo permesso (`admin.studio`; l'intestazione anche `admin.headers`); nel registro i campi cambiati con prima e dopo, niente se nulla cambia. La regione è obbligatoria (senza, nessuna ricetta SSN parte: D95), in maiuscolo e senza la parola «REGIONE», che il promemoria stampa già. «Medico singolo» solo con al più un titolare attivo. Limiti di buon senso, non da norme, per fermare gli errori di battitura: inattività da 1 a 30 minuti, tentativi da 3 a 10, blocco da 5 a 60 minuti (prima 1440: D179), attesa da 1 a 60 secondi con un avviso fuori dai 6–8 della Regione. Il tempo di attesa si legge dallo studio a ogni chiamata (ricette all'invio; certificati all'invio, alla rettifica e all'annullamento, D105); sulla copia INPS il luogo della visita in studio è l'indirizzo completo, a capo se lungo (D106); nei certificati dai modelli vale l'intestazione dello studio quando il medico non ha la sua (D145). Postazioni con nome unico fra le attive, archiviate e mai cancellate. Stato del servizio in sola lettura: collegamenti simulati con l'ultimo uso, durata della sessione, aggiornamento delle banche dati, e l'avviso che i salvataggi non li fa il programma (domanda per la fermata: i requisiti mettono i backup cifrati nella versione 1).

**D167 · Primo avvio di uno studio vero con un comando (tappa 14).** Fuori dal seed dimostrativo nessuno poteva creare uno studio. `pnpm studio:crea -- --nome … --tipo singolo|gruppo --regione … --amministratore … --nome-amministratore …` applica le migrazioni, crea lo studio e il primo amministratore (solo amministratore, senza accesso clinico) con una password temporanea mostrata una volta; poi l'amministratore crea gli altri utenti dagli Strumenti. Il primo medico titolare resta in attesa e lo conferma il server, con `pnpm utente:ripristina` (D179): nello studio non c'è ancora un titolare che possa farlo. In uno studio con un solo medico servono due utenti, l'amministratore e il medico, perché nessuno cambia i propri ruoli; al medico confermato l'amministratore può poi aggiungere il ruolo di amministratore. Messaggi di controllo in italiano. La regione si chiede sempre: niente valore per difetto.

**D168 · Database di prova: la pulizia non tocca i giri in corso.** Ogni avvio di Vitest cancellava con FORCE tutti i database `mmg_test_` della macchina: con più giri insieme (più sessioni o più agenti sullo stesso Postgres) uno distruggeva i database dell'altro, e due sezioni della tappa 14 lo hanno visto. Ora il nome porta l'istante di creazione (`mmg_test_<istante in base 36>_<8 cifre>`) e si cancellano solo i database di prova vecchi di oltre 6 ore e senza connessioni, senza FORCE.

**D169 · Pannello amministrativo del paziente (tappa 15).** Richiesta di Simone: «pannello amministrazione del paziente», destinazione anche dell'importazione. Nuovo paziente: il titolare nel suo archivio, la segreteria scegliendo l'archivio, il sostituto solo con un'autorizzazione attiva; l'amministratore no. Il codice fiscale si controlla nella struttura e nel carattere di controllo e si spiega il problema; la coerenza con nome, cognome, sesso, data e luogo di nascita è un avviso, non un blocco, perché esiste l'omocodia (decodificata nel confronto). Codice fiscale già nello studio: 409, con il nome solo a chi vede l'altro paziente. Dati amministrativi completi (residenza e recapiti con il CAP, dati SSN, stato e decesso, stranieri, lavoro, canale del promemoria per R15), salvati campo per campo con gli stessi controlli dell'importazione (`packages/domain/src/patient-registry.ts`). Esenzioni (lo stesso codice in periodi sovrapposti: 409; le righe di AURA non si toccano), scelta del medico fra i titolari attivi dello studio, senza periodi sovrapposti, con cessazione datata e motivata; nucleo familiare, di cui chi legge vede solo i componenti che può vedere, senza conteggi (come in D161). L'identità si corregge con un motivo di almeno 10 caratteri, nel registro e nello storico: **supera in parte D86**, che la lasciava fuori dalla cartella in attesa di AURA, perché senza AURA un errore di trascrizione non si poteva correggere. Ogni modifica ha due righe di registro: l'accesso della guardia e, se qualcosa cambia, i campi cambiati.

**D170 · Ambiente dell'installazione: «prova» o «produzione».** Variabile `APP_AMBIENTE`, per difetto «prova»; un valore diverso da «produzione» o «prova» ferma l'avvio invece di essere indovinato. In «prova» il programma accetta solo pazienti inventati dove può controllarlo (regola 1, D12: codice fiscale con la X in dodicesima posizione, per l'importazione) e il seed dimostrativo è ammesso; in «produzione» il seed dimostrativo non parte. Lo stato del servizio mostra l'ambiente. Prova e sabotaggio.

**D171 · Causa del decesso: dato clinico.** Dalla revisione del piano: la causa del decesso, in ICD-9-CM, stava fra i dati amministrativi, che la segreteria legge. È un dato clinico: nei dati amministrativi la vede solo chi legge il riepilogo clinico dell'archivio (il medico, o la segreteria se il titolare glielo consente, D30) e la scrive solo chi scrive voci cliniche; agli altri la risposta dice soltanto che c'è un dato riservato al medico. Stato e data del decesso restano amministrativi. Prove e due sabotaggi.

**D172 · Formule nel CSV dell'esportazione.** Dalla revisione del piano: ora nella cartella entrano anche testi da file di altri programmi, e un testo che comincia con `=`, `+`, `-` o `@` (o con una tabulazione o un ritorno a capo), aperto in un foglio di calcolo, diventa una formula (OWASP, «CSV injection»). Nel CSV quei testi ricevono un apostrofo davanti; i numeri veri restano numeri; nell'esportazione in JSON il testo è com'è, e il LEGGIMI dello ZIP lo dice. Prova e sabotaggio.

**D173 · Importazione da altri programmi (tappa 15).** Richiesta di Simone del 19/11/2026. In Strumenti › Importazione, del solo titolare sul suo archivio (`data.import`, come `data.export`: i dati sono suoi, D21); i profili d'importazione sono condivisi fra i titolari dello studio. Il programma d'origine non si nomina e non si analizza (regola 2, D142, D147): il medico costruisce la mappatura sul suo file. Scelte, con prove e sabotaggi (`docs/importazione.md`):

- **File non fidati.** Tipo dal contenuto; lettori rigorosi accanto a quelli di sync, che restano com'erano (CSV con il separatore contato fuori dalle virgolette, errori per virgolette non chiuse e campi in più; XLSX con l'indice dello ZIP letto da noi e dimensioni e CRC controllati; JSON senza chiavi pericolose); tetti come costanti nominate, scelte d'ingegneria da rivedere con file veri. Il file non si conserva: le tabelle lette restano in memoria un'ora, nel database solo nome, impronta e dimensione.
- **Smistamento.** Per foglio e per valore di una colonna, verso 14 destinazioni (anagrafica e dati amministrativi, esenzioni, problemi, allergie, diario, anamnesi, stili di vita, esame obiettivo, capacità motoria, parametri, vaccinazioni, esami di laboratorio, terapie, ricette fatte con altri programmi), con trasformazioni chiuse e senza espressioni dell'utente.
- **Stessi controlli dell'inserimento a mano.** Una voce senza data non entra e non prende la data dell'importazione (D161). Per ora un campo facoltativo non valido scarta la riga intera (domanda per la fermata).
- **Abbinamento e doppioni.** Per codice fiscale nell'archivio del titolare; un paziente già presente si completa solo nei campi vuoti, con le differenze come avvisi senza valori; un paziente di un altro archivio non si tocca e il tentativo va nel suo registro. Provenienza di ogni riga scritta, con la chiave d'origine come impronta: la seconda importazione dello stesso file non duplica.
- **Prova e scrittura.** Prima la prova senza scrivere, poi la scrittura con la stessa mappatura e lo stesso piano, altrimenti 409; un'importazione alla volta per archivio.
- **Annullamento** con motivo, solo per voci cliniche e ricette passate non modificate dopo; pazienti, esenzioni e terapie non ancora (manca lo stato «annullato»).
- **Regola 1:** in prova solo pazienti inventati (D170).
- **Terapie già in cartella** (dalla revisione del piano): una terapia in corso o sospesa con lo stesso farmaco di una già in cartella non ne crea una seconda; la riga si scarta con il motivo. Lo stesso AIC, o senza AIC lo stesso nome; le concluse entrano, sono storia.
- **Date con l'ora** (dalla revisione del piano): con il fuso indicato (Z o +hh:mm) vale il giorno italiano, perché un orario in UTC vicino alla mezzanotte cade nel giorno dopo; senza fuso vale il giorno scritto e l'ora si lascia, perché le voci hanno il giorno.

**D174 · Importazione della scelta del medico e del nucleo familiare.** Le due voci del pannello amministrativo che mancavano all'importazione (richiesta di Simone: i dati vanno anche al «pannello amministrazione del paziente»). Stessi controlli del pannello: il periodo della scelta e la sua coerenza sono schemi comuni di `@mmg/domain` (`doctorChoicePeriodSchema`, `doctorChoiceIssues`, `choiceValidity`). La scelta importata è sempre del titolare che importa: il programma conosce solo i medici dello studio e l'importazione è sua, sul suo archivio; le scelte di altri medici non si importano. Una scelta in un periodo già coperto da un'altra si scarta con il motivo, senza date nel rapporto (controllo nuovo del motore: una voce si può scartare per quello che c'è già in cartella). Nucleo: le righe con lo stesso valore vanno nello stesso nucleo, anche in importazioni diverse, grazie alla provenienza del nucleo (un'impronta del valore, mai il valore in chiaro); l'etichetta è quella del file o il valore stesso, nessun nome inventato; un paziente già in un altro nucleo resta nel suo. Scelte e nuclei non si annullano ancora da Strumenti, come pazienti, esenzioni e terapie. Prove e quattro sabotaggi.

**D175 · Elenchi dello studio (tappa 14).** Suggeritori, posologie, pacchetti di prestazioni e contatti utili, comuni allo studio (`docs/amministrazione.md`). Li scrivono titolare, sostituto e amministratore (`studio.lists`); li leggono tutti. Aggiornata da D181: il sostituto solo con un'autorizzazione attiva su un archivio dello studio. Scelte: la posologia ha il testo obbligatorio e le parti facoltative (dose, unità, frequenza, momento, via), perché la scheda della terapia ha quelle parti (D80) e il contatore R11 le usa, mentre leggere le parti dal testo libero sarebbe fragile; un pacchetto si compone solo dal catalogo regionale in vigore, con la sua descrizione, e una prestazione uscita resta finché non si toglie ma non entra più in ricetta; doppioni fra le voci attive; limiti di lunghezza come controlli di buon senso, non valori di una norma (al più 30 prestazioni per pacchetto); nessuna cancellazione, solo l'archiviazione. In più, integrando: la segreteria vede in Strumenti la sola scheda degli elenchi, in sola lettura, perché prepara le ricette con pacchetti e posologie e usa i contatti (aggiorna D146); gli elenchi entrano nell'esportazione completa, anche le voci archiviate (regola 4); dati dimostrativi nel seed, controllati come quelli scritti a mano, senza pacchetto (il seed non importa il catalogo). Prove, 36 sabotaggi.

**D176 · Vaccinazioni, esami di laboratorio, ricette fatte con altri programmi, terapie concluse (tappa 15).** I menu che mancavano perché l'importazione avesse dove mettere i dati (richiesta di Simone: «se qualcosa … non era prevista … devi ovviamente prevederla»); si scrivono anche a mano. Scelte:

- **Vaccinazioni:** voce clinica nuova (vaccino, lotto, dose da 1 a 99, campagna; la data è quella della somministrazione, il promemoria per la dose successiva). Il vaccino ha un nome libero: l'elenco ufficiale dei vaccini non è tra le banche dati (fonte da individuare).
- **Esami di laboratorio:** voce clinica nuova (esame, valore come testo, unità, intervallo come minimo e massimo oppure come il testo del referto, codice della prestazione facoltativo); un referto con più esami si scrive in una volta sola, in una transazione. Solo controlli formali sull'intervallo (gli estremi sono numeri, il minimo non supera il massimo); il valore non si confronta mai con l'intervallo (regola 3, D71).
- **Ricette fatte con altri programmi:** storico a sola lettura, in «Farmaci prescritti» e in «Visite ed esami prescritti» con il segno «Con un altro programma», nello storico di ogni voce e nella cronologia (tipo a sé). Contate a parte: i conti delle nostre ricette non cambiano. Non entrano mai nella macchina degli stati delle ricette. Le scrive e le annulla il medico, con un motivo; non si cancellano. Da una ricetta passata con un AIC in vigore oggi si apre «Nuova terapia da questo farmaco», con i dati del farmaco di oggi e senza copiare la posologia. Alla segreteria si nascondono quelle con lo stesso farmaco di una terapia riservata (la tabella non ha la colonna «riservata»: domanda per la fermata).
- **Terapie concluse:** lo stato «conclusa» ora si raggiunge, da una terapia in corso o sospesa con la data di fine (non nel futuro, non prima dell'inizio), oppure registrando una terapia già conclusa. Una conclusa non si sospende, non si riprende e non si ripete. Sospesa e conclusa non si confondono: la sospesa si riprende e tiene il motivo. Nei prescritti la parola è «Conclusa» (prima «Terminata»).
- **Integrando:** l'importazione scrive vaccinazioni, esami e ricette passate con gli stessi inserimenti a mano (`newEntryBody` e `insertEntry`, `newHistoricalBody`, `historicalIssues` e `insertHistorical`), e le terapie concluse con lo stesso controllo della scheda; i suoi controlli propri sono tolti. Il modulo del referto mette il nome dell'esame davanti al motivo: nel rapporto dell'importazione si toglie, perché lì non va nessun valore del file (D173). Una riga di farmaco con i campi di una prestazione, o il contrario, si scarta come errore di smistamento.

Prove, 42 sabotaggi.

**D177 · Autorizzazioni sull'archivio, registro di amministrazione, avvisi sugli accessi anomali, dati dell'AFT (tappa 14).** Scelte (`docs/amministrazione.md`):

- **Autorizzazioni** dal titolare, nell'Archivio: sostituzione a chi ha il ruolo di sostituto, medicina di gruppo agli altri titolari e solo in uno studio di gruppo (D18); mai a sé stessi né a utenti sospesi. Periodo a giorni interi in ora italiana, dal giorno di oggi in avanti (un'autorizzazione retroattiva farebbe sembrare autorizzati accessi già avvenuti), nessuna durata massima (domanda per la fermata); motivo da 10 a 300 caratteri. La revoca chiude subito, solo le attive e le future; nulla si cancella. Nel registro medico, tipo e periodo, mai il motivo (testo libero, e il registro non si cancella); ogni rifiuto con la regola.
- **Avvisi sugli accessi anomali** (Garante, linee guida sul dossier sanitario, par. 7, lett. c), calcolati dal registro con le soglie dello studio: cartelle diverse aperte da un utente in un giorno (anche tentativi negati, non le consultazioni dell'AFT), accessi nella fascia oraria (anche oltre la mezzanotte, per giorno del calendario), consultazioni dell'AFT di un collega in un giorno. Si supera con «più di N». Le righe dell'importazione (una per paziente toccato) non contano né fra le cartelle né nella fascia: sono un'operazione massiva del titolare, già nella storia delle importazioni (dalla revisione del piano). Soglie vuote: avviso spento e «da completare»; non valide: spente e segnalate. Contano anche gli accessi del titolare, segnati «tu» (così si vedrebbe chi usa le sue credenziali): domanda per la fermata. Li legge solo il titolare, e ogni lettura è registrata.
- **Registro di amministrazione** in Strumenti, per i titolari e l'amministratore: le azioni di amministrazione dello studio in parole, a pagine, con i nomi dei campi cambiati e mai i valori, mai dati dei pazienti. Integrando: la consultazione e la modifica di «che cosa vede la segreteria» ora si distinguono, la modifica con i campi; dalla revisione del piano, in medicina di gruppo un titolare vede le azioni sullo studio e sugli utenti e quelle sul suo archivio e sulle sue AFT, non le autorizzazioni e le impostazioni degli archivi dei colleghi (l'amministratore vede tutto lo studio).
- **Dati dell'AFT** (nome, ASL, codice) li cambia un medico titolare che ne fa parte; nel registro i campi, nello storico della tabella i valori di prima.
- **Integrando:** autorizzazioni dimostrative nel seed (in corso, scaduta, revocata); le autorizzazioni dell'archivio, anche scadute e revocate, entrano nell'esportazione completa (regola 5: il titolare porta con sé chi ha potuto lavorare sul suo archivio). Aggiorna D161: gli avvisi non sono più «non fatti».

Prove, 35 sabotaggi.

**D178 · La postazione si ricorda nel browser.** Dalla revisione del piano: la postazione si scriveva a ogni accesso e il campo proponeva sempre «Studio», quindi quasi tutti gli accessi risultavano dalla stessa postazione e le preferenze di stampa per postazione non sarebbero servite. Dopo una password giusta il browser ricorda il nome (memoria persistente del browser, l'unica eccezione alla memoria della scheda che si svuota all'uscita): descrive il computer o il tablet, non una persona né un paziente. Con una password sbagliata non si ricorda nulla. Scegliere la postazione da un elenco prima dell'accesso direbbe a chiunque i nomi delle postazioni dello studio: non si fa. Che cosa debba fare il segno «condivisa» delle postazioni (per esempio il blocco per inattività solo lì) è una domanda per la fermata. Prova e due sabotaggi.

**D179 · L'amministratore non si prende l'accesso clinico (tappa 14).** Requisiti, «Utenti e ruoli»: l'amministratore non ha accesso clinico, a meno che non sia anche medico. Ma chi crea gli utenti e ne gestisce le credenziali potrebbe creare un medico o una segreteria, o ripristinarne la password, ed entrare al suo posto. Scelte di chi coordina, poi corrette in tre giri, ognuno seguito da una revisione avversaria con prove d'attacco (la prima: 13 problemi; la seconda: 3 punti ancora aperti e 3 problemi nuovi; la terza, con due revisori indipendenti, concorrenza e autorizzazioni: 4 problemi medi e 10 bassi). In `docs/amministrazione.md`:

- **Conferma di un titolare.** Chi ha un ruolo che apre dati dei pazienti (titolare, sostituto, segreteria), creato dall'amministratore o a cui l'amministratore aggiunge uno di quei ruoli, resta «in attesa di conferma» e non entra finché un medico titolare attivo e confermato dello studio non lo conferma, in Strumenti › Utenti da confermare (colonna esplicita, falsa per gli utenti di prima, per il seed e per le prove). La password temporanea la riceve il titolare che conferma, una volta sola, da consegnare di persona, e il secondo fattore si azzera: se la conoscesse l'amministratore, dopo la conferma potrebbe fare lui il primo accesso. Chi aveva già ruoli clinici rientra con le sue credenziali. Si conferma solo la richiesta letta (se l'amministratore cambia l'utente nel frattempo, 409 e l'elenco si rilegge); chi conferma si ricontrolla nel database, sotto il blocco della riga dello studio. Il rifiuto sospende l'utente, che resta in attesa; una riattivazione dall'amministratore gli dà una richiesta nuova. Un utente in attesa che resta senza ruoli clinici non è più in attesa.
- **Nessuna eccezione di avvio.** Anche il primo titolare di uno studio nuovo aspetta. Quando nello studio non c'è un titolare attivo e confermato (studio nuovo, titolari tutti sospesi o in attesa), decide chi gestisce il servizio, dal server, in due passi: `pnpm utente:ripristina -- --utente NOME --mostra` stampa la richiesta (ruoli in italiano e con i codici, dati del medico, chi l'ha fatta e la data esatta) senza cambiare nulla, poi `--conferma --richiesta-il DATA` conferma solo quella richiesta, sotto il blocco degli utenti (password temporanea nuova mostrata una volta, secondo fattore azzerato, sessioni chiuse; nel registro «tramite: comando del server»), oppure `--rifiuta`. Con un titolare attivo e confermato il comando rifiuta e rimanda alla conferma dal programma. L'avviso all'amministratore cita i due passi ma non la data: un comando già completo, da lanciare senza leggere, non lo può preparare lui. Dalla prima revisione: l'eccezione per il primo titolare si poteva riaprire e dava all'amministratore la password di un medico (problemi 1, 2 e 13); dalla seconda: la conferma dal server non mostrava che cosa confermava.
- **Testi che il server stampa.** Nomi, dati del medico e testi dello studio non ammettono caratteri di controllo, a capo o invisibili (\p{Cc}, \p{Cf}, separatori di riga): con ESC un nome riscriveva sul terminale la riga dei ruoli di `--mostra`. Quello che fosse già nel database `--mostra` lo stampa visibile come \u{…}. Le note delle postazioni restano libere di andare a capo (terza revisione).
- **Credenziali di medici e segreteria solo dal server**: password temporanea, azzeramento del secondo fattore e sblocco dopo i tentativi falliti (403 con la strada del server); per gli amministratori dal programma. Il comando ha anche `--secondo-fattore`, `--sblocca`, `--sospendi` e `--riattiva`, non sospende l'unico amministratore attivo e non applica migrazioni; una riga di registro per azione. **Chi è sospeso o rifiutato dal server si riattiva solo dal server** (colonna apposita, migrazione 0026), di qualunque ruolo: altrimenti l'amministratore annullava una decisione presa sul server (problema 7). Un medico bloccato aspetta la fine del blocco o il server.
- **Titolari protetti.** L'amministratore non sospende e non toglie il ruolo a un titolare con pazienti (regola 4 e D21: prima l'esportazione, poi chi gestisce il servizio), né all'ultimo titolare attivo e confermato; non aggiunge segreteria o sostituto a un titolare con pazienti, perché l'attesa lo chiuderebbe fuori dal suo archivio; un titolare con pazienti sospeso si riattiva solo dal server. Sospensione, cambio dei ruoli e rifiuto bloccano gli archivi del titolare prima degli utenti dello studio e prima di contarne i pazienti, con un'attesa massima di 2 secondi (poi 409 «scrittura in corso nell'archivio»): così una sospensione dietro un'importazione non ferma gli accessi dello studio (problema 6, problema nuovo 2). Il rifiuto dal programma non sospende un titolare con pazienti: decide il server.
- **Pazienti nuovi solo negli archivi aperti.** Nell'archivio di un titolare sospeso, non più titolare o in attesa di conferma non entrano pazienti, né dal pannello né dall'importazione; si ricontrolla sotto il blocco della riga dell'archivio (FOR KEY SHARE), che aspetta la sospensione o il rifiuto in corso (gara inversa). Quegli archivi non si propongono nel modulo del nuovo paziente, e un titolare in attesa non si sceglie come medico di famiglia (terza revisione).
- **Accesso.** Chi è in attesa è rifiutato solo dopo la password giusta, e le sue sessioni si chiudono. Il codice del secondo fattore si prenota sul passaggio prima di guardarlo, con un solo comando atomico: il passaggio guarda al più tanti codici quanti i tentativi dello studio (5 se lo studio non li fissa), giusti o sbagliati, anche con molte richieste insieme; i tentativi falliti dell'utente si contano in modo atomico e il blocco scatta alla soglia (seconda revisione, punto 5: prima le richieste in parallelo contavano come una). Il passaggio si consuma una volta sola e l'utente si rilegge sotto blocco prima di aprire la sessione; un utente bloccato non entra nemmeno con un passaggio già aperto; lo stesso codice non vale su due passaggi. Un passaggio di attivazione aperto prima non vale dopo l'attivazione, che chiude gli altri (terza revisione). Nel cambio della password l'impronta della password nuova si calcola anche con quella attuale sbagliata: il tempo non dice chi ha indovinato. Il blocco dura al più 60 minuti (prima fino a 1440). Una riga dell'utente occupata oltre 1 secondo dà 503 «servizio occupato», senza contare il tentativo; il gruppo di connessioni aspetta al più 10 secondi, poi 503, invece di fermare anche gli altri studi.
- **Indirizzo nel registro.** Ogni tentativo fallito registra l'indirizzo della richiesta, oltre alla postazione scritta. Dietro un proxy inverso l'indirizzo vero si ha solo indicando il proxy in `APP_PROXY_FIDATI` (indirizzi o reti; vuota per difetto, e allora l'intestazione X-Forwarded-For si ignora); un valore non valido, o una rete /0 che vorrebbe dire fidarsi di tutti, ferma l'avvio con il motivo in italiano.
- **Codici del medico corretti.** Se l'amministratore corregge il codice fiscale o il codice regionale di un medico, si chiudono le sessioni dei servizi legate a quel codice (D111: con il codice fiscale Sistema TS e RUPAR Piemonte, con il codice regionale solo RUPAR), solo nel programma, e la risposta lo dice; le credenziali restano. Una sessione dei servizi aperta con un codice fiscale diverso da quello attuale non vale più e si chiude al primo uso; quelle salvate prima di questa versione si chiudono al primo uso e il medico chiede un codice nuovo (problema 8).
- **Registro.** Conferme, rifiuti (anche i rifiuti 409), letture del server (`--mostra`), richieste ritirate e cambi di nome e cognome del medico vanno nel registro di amministrazione (D177), con etichette in italiano, i nomi dei campi e mai i valori. Le righe di registro di un'importazione, una per paziente, si scrivono in un solo comando: la catena del registro (migrazione 0002), che mette in fila tutte le scritture del servizio fino al commit, resta presa per poco. Il salvataggio delle preferenze di stampa dello studio blocca lo studio senza entrare in conflitto con le righe del registro (FOR NO KEY UPDATE), che con FOR UPDATE andavano in stallo (terza revisione). Gli inviti dell'AFT cercano solo titolari attivi e confermati: un titolare mai confermato di un altro studio, con il codice regionale di un medico, non ne blocca gli inviti e non li riceve.
- **L'interfaccia non ripete la regola:** il servizio dice per ogni utente se le sue credenziali si ripristinano dal server, se è un titolare con pazienti, se è l'ultimo titolare, se l'ha sospeso il server e se lo conferma il server; l'interfaccia nasconde i pulsanti di conseguenza, con il perché, e il servizio controlla comunque.
- **Restano, come note:** i tentativi rifiutati con «servizio occupato» non entrano nel registro (solo nei log del servizio); la conferma è legata alla data della richiesta al millisecondo (un numero di versione la renderebbe indipendente dall'orologio); le sospensioni del server fatte prima della migrazione 0026 non sono segnate (solo ambienti di prova, come il problema 10); `--mostra` non ricorda le decisioni precedenti del server sulla stessa persona; la catena del registro resta una sola per tutto il servizio.
- **Domande per la fermata:** in medicina di gruppo una segreteria confermata da un solo titolare legge gli archivi di tutti (problema 3); codice fiscale del medico corretto dall'amministratore senza la conferma del medico (problema 12); chi conosce il nome utente di un medico lo tiene fuori un'ora alla volta (problema 4, la parte rimasta); come chi gestisce il servizio riconosce il medico prima di confermarlo dal server; `--rifiuta` anche per un utente già confermato; ripristino in autonomia con SPID o CIE; scadenza della password temporanea (da completare); avviso al titolare degli utenti da confermare.

Prove d'attacco delle revisioni rovesciate (l'attacco deve fallire), prove con richieste davvero sovrapposte, prova nel browser della conferma; sabotaggi nel registro.

**D180 · Preferenze di stampa (tappa 14).** Richiesta di Simone: «impostazioni stampanti». Per sei documenti (promemoria SSN, ricetta bianca, certificato INPS, certificati dai modelli, schema orario, Profilo sanitario) stampante consigliata, copie, carta e, per il promemoria, che cosa proporre per primo. Vale la postazione, poi lo studio, poi la predefinita, campo per campo: di solito una postazione cambia solo la stampante. Le imposta l'amministratore; le leggono tutti per la propria postazione, segreteria compresa, perché stampa i promemoria; ogni modifica va nel registro con prima e dopo, niente se nulla cambia; non si cancellano, si svuotano. Il programma è nel browser: stampante e copie sono suggerimenti da confermare nella finestra di stampa, la carta dei certificati dai modelli cambia il PDF (A4 o A5), lo schema orario la suggerisce soltanto. Formati senza valori ricostruiti a memoria: dove l'atto non è stato letto per la carta resta il formato di oggi, e lo dice la fonte. Le copie non impostate si scrivono 0 («come il livello sotto»), perché la colonna non ammette il vuoto. La postazione è quella scritta all'accesso, confrontata senza maiuscole con le postazioni attive (D178). Limiti di buon senso: da 1 a 5 copie, nome della stampante fino a 100 caratteri. Prove e 32 sabotaggi; domande per la fermata in `docs/amministrazione.md`.

**D181 · Risposte della fermata dopo la tappa 15 (19/11/2026).** Domande con il pulsante a Simone, in tre gruppi:

- **Via** all'unione della pull request #7 (tappe 14 e 15), con la CI verde.
- **Poteri dell'amministratore** (D179): restano come sono, e in più medici e segreteria possono ripristinare da soli le proprie credenziali con SPID o CIE (D109), oltre che dal server. Da costruire.
- **Medicina di gruppo**: la segreteria si conferma per archivio, ogni titolare per il suo; finché un titolare non la conferma, il suo archivio non lo vede (D179, problema 3). Da costruire.
- **Blocco dopo i tentativi falliti**: ritardi crescenti per indirizzo e postazione, blocco del conto solo oltre una soglia alta, e un avviso di ogni blocco al medico e ai titolari (problema 4). Da costruire; le soglie sono valori da completare.
- **Codice fiscale del medico corretto dall'amministratore**: la correzione resta in sospeso finché il medico non la conferma, dal programma (problema 12). Da costruire.
- **Primo titolare confermato dal server**: chi gestisce il servizio riconosce il medico di persona, con un documento e il codice regionale, e lo annota fuori dal programma (procedura in `docs/amministrazione.md`).
- **Voci importate**: entrano subito nel Profilo sanitario sintetico e nel riepilogo dell'AFT, come oggi, con il segno della provenienza.
- **Ricette fatte con altri programmi**: contano nelle regole R11 e R6, e il messaggio dice che c'è una ricetta fatta con un altro programma (D176). Da costruire.
- **Catalogo regionale** (D159): lo controlla la Dr.ssa Rocca con il catalogo dell'ASL, dalla lista di `docs/catalogo-regionale.md`.
- **AFT** (D161): il collega vede la scheda intera non riservata (diario, esami, storico), sempre con il consenso del paziente e il motivo, invece del solo riepilogo. Da costruire; niente voci riservate o oscurate, come oggi.
- **Modello proposto della patente** (D160): lo verifica la Dr.ssa Rocca; fino ad allora resta «da verificare».
- **Elenchi dello studio** (D175): risposta «solo i medici e l'amministratore». Interpretata così: scrivono tutti gli elenchi i medici titolari, il sostituto con un'autorizzazione attiva sull'archivio di un titolare dello studio, e l'amministratore; la segreteria li legge. Oggi il sostituto scrive anche senza autorizzazione. Da costruire; da correggere se l'intenzione era un'altra.

Le altre domande annotate nei documenti (stampa diretta, campi facoltativi non validi nell'importazione, soglie degli avvisi, salvataggi cifrati, scadenza della password temporanea e le altre) restano con la scelta di oggi.

**D182 · Quinto blocco: «chiudi tutto ciò che puoi chiudere» (19/11/2026).** Dopo l'elenco di che cosa restava aperto, Simone ha risposto «ok. Chiudi tutto ciò che puoi chiudere». Interpretato come via a tutto quello che non dipende da altri: le sette scelte della fermata dopo la tappa 15 (D181, tappa 16) e i due lavori annotati e mai avviati, il catalogo delle diagnosi ICD-9-CM con la ricerca per descrizione e gli allegati del DPCM LEA (tappa 17). Restano fuori le cose che dipendono da altri: il primo giro di `sync/` dal computer dello studio, le specifiche e le credenziali di collaudo di SAR, Sistema TS e AURA, la decisione su Ready!, le prove con tablet e lettori di schermo veri. La tabella ufficiale ICD-9-CM 2007 è sul sito del Ministero, che blocca questa sessione (403): si costruisce il meccanismo e la si importa quando arriva. Branch `ccr-9780f0fd-iyj18e` (quello della sessione); fermata dopo la tappa 17, con lo stesso giro. Da correggere se l'intenzione era un'altra.

**D183 · R6 e R11 con le ricette fatte con altri programmi (tappa 16, D181).** Versione 2026-11-19.1 delle regole, in vigore dal 19/11/2026: R6 (confezioni del piano terapeutico) e R11 (contatore delle confezioni) contano anche le ricette di farmaci fatte con altri programmi e importate (D176), e il messaggio lo dice («la ricetta del …, fatta con un altro programma (nome), copre fino al …»; «già prescritte 3, di cui 2 con un altro programma»). Scelte: le versioni di prima restano come erano (interruttore `countOtherPrograms` nei dati, come `requireNationalServiceCode` per R10), così i controlli di allora restano verificabili; una ricetta importata non è collegata a una terapia, quindi la si riconosce dal farmaco della riga, per AIC o principio attivo (senza maiuscole né spazi in più, perché i file di altri programmi variano); una ricetta importata senza il numero di confezioni non si conta, e un'informazione lo dice (non si inventa un numero); quelle annullate qui, importate per errore, non contano. Le prove che passano dal servizio leggono la versione in vigore invece di scriverla a mano. Prove e cinque sabotaggi.

**D184 · Codice fiscale del medico corretto dall'amministratore (tappa 16, D181, problema 12).** La correzione del codice fiscale di un medico confermato resta in sospeso: vale il codice di prima, anche per promemoria, SAR e Sistema TS, finché il medico non la conferma dal programma. Il medico vede un avviso nella cornice e decide in «Recapiti di studio»: conferma o rifiuta la correzione che ha davanti (il codice proposto va con la risposta; se nel frattempo è cambiata o è stata ritirata, il servizio rifiuta). Alla conferma si ricontrolla che nessun altro utente dello studio abbia quel codice, in uso o proposto; il codice cambia e le sessioni dei servizi legate al codice di prima si chiudono, come prima succedeva alla correzione. L'amministratore vede la correzione in attesa nell'elenco degli utenti e la può ritirare; un codice proposto per un medico non si dà a un altro. Lo stesso codice di adesso, rimandato con un'altra modifica, non ritira la correzione: il ritiro è un'azione a parte, per non perderla per sbaglio. Scelta: per chi è o va in attesa di conferma la correzione vale subito, perché con quel codice non ha ancora lavorato e chi conferma la vede nella richiesta; una correzione di prima decade. Nel registro: la modifica con «codice fiscale in attesa della conferma del medico», la conferma, il rifiuto e il ritiro, con i nomi dei campi e mai i valori. Non fatto: un avviso al medico fuori dal programma (email) e una scadenza della correzione, perché non c'è un canale né un valore deciso. Prove e sei sabotaggi.

**D185 · Segreteria confermata per archivio (tappa 16, D181, problema 3).** In medicina di gruppo ogni titolare conferma la segreteria per il suo archivio; finché non lo fa, la segreteria non lo vede, nemmeno l'anagrafica. La regola è nel dominio (`can()`: il contesto dell'archivio porta le segreterie confermate dal titolare) e vale per ogni passaggio verso i dati dei pazienti, perché tutti leggono il contesto dell'archivio dallo stesso punto. Il titolare che conferma la segreteria come utente la conferma anche per il suo archivio; gli altri titolari la confermano, o no, in «Utenti da confermare», e la possono togliere dopo. Le decisioni si aggiungono e non si cambiano (tabella `archive_secretary`, con trigger): vale l'ultima. Scelte: il ruolo di segreteria tolto o ridato azzera le conferme (chi riceve di nuovo un ruolo con i dati dei pazienti aspetta, D179); la conferma dal server non dà archivi; un archivio nuovo parte senza segreteria; le segreterie già confermate prima della regola restano su tutti gli archivi dello studio (migrazione 0028), perché nessuna resti fuori di colpo, e ogni titolare le può togliere dal suo. L'amministratore vede lo stato per archivio; le decisioni entrano nel registro e nell'esportazione completa. Prove (dominio, servizio, riporto della migrazione, interfaccia) e sette sabotaggi.

**D186 · Diagnosi ICD-9-CM: il catalogo dal manuale, da controllare (tappa 17).** Simone ha mandato l'estrazione dal PDF del manuale del Ministero (versione italiana 2007, elenco sistematico delle diagnosi), poi rivista con un controllo esterno, e ha chiesto di chiudere la questione. Scelte:

- **Trascrizione da controllare (A8).** Dati estratti da un PDF: entrano come trascrizione (`packages/reference/data/trascrizioni/icd9cm/`) e il programma li usa solo dopo il controllo di una persona. Lo fa la Dr.ssa Rocca (Simone, 19/11/2026), con l'elenco di `docs/icd9cm.md`; fino ad allora la ricerca dice che il catalogo non è in uso e il codice si scrive a mano.
- **Correzioni solo con una prova.** Codici e titoli sbagliati nel PDF si correggono quando lo dicono lo stesso PDF (codici paralleli, legende, note, indice) e il significato del codice nell'elenco ufficiale ICD-9-CM del 2007 (CMS); senza prova la riga resta come stampata. 41 righe corrette (dal controllo esterno, dalla simulazione o da tutti e due), 3 ricostruite dal testo del PDF, E978 fuori (nessun testo italiano).
- **Codici dalle legende.** Il PDF definisce la quinta cifra di 531–535 e la quarta di E800–E841 solo con una legenda: per la codifica servono i codici completi, che si compongono con le parole della legenda stampata (395 codici, segnati come composti).
- **COVID-19.** Il DM 28/10/2020 (GU n. 26 dell'1/2/2021) entra come atto che modifica il catalogo (D157), dal 2/2/2021: 24 codici nuovi, esclusioni e note su 18 codici. V07.0 diventa una categoria.
- **Ricerca e campi.** Ricerca per parole in qualunque ordine o per codice (con o senza punto), con i titoli dei padri, nei problemi, nell'anamnesi familiare, nel certificato di malattia e nella causa del decesso; il codice scritto a mano mostra il titolo, o un avviso se non è nel catalogo o se è una categoria (per la codifica si usa il codice più specifico: nota del DM 28/10/2020). Nessun blocco: è la classificazione, non un suggerimento diagnostico (regola 3).
- **Controlli all'importazione.** Ogni codice una volta; il padre di ogni sottocodice è il codice senza l'ultima cifra e c'è, anche dopo un atto che modifica il catalogo.
- **Aggiornamento.** La pagina del manuale del Ministero entra fra le fonti controllate ogni notte (`salute_icd9cm`); un decreto nuovo si trascrive come atto che modifica il catalogo. ICD-10-IM resta un tipo da fare, quando servirà ai certificati e al Fascicolo.
- **Simulazione del controllo.** Chiesta da Simone («puoi fare una simulazione anche tu»): confronto dei codici con l'elenco della CMS e controlli sui titoli; il confronto titolo per titolo con molti agenti è stato avviato e poi fermato, perché il controllo vero lo fa Chiara. Le procedure (interventi) non entrano: il medico di famiglia non le codifica.

Prove (pacchetto, servizio, interfaccia) e otto sabotaggi.

**D187 · AFT: la scheda intera non riservata (tappa 16, D181).** Il collega dell'AFT, con il consenso del paziente e il motivo dell'accesso, vede oltre al riepilogo la scheda: la cronologia della cartella con le note di visita, gli esami, le ricette, le ricette fatte con altri programmi e le attività dei colleghi. Scelte:

- **Filtri.** Fuori le voci riservate e quelle oscurate dal paziente, come prima; in più le voci annullate (sono errori corretti), le ricette su cui il paziente ha chiesto di oscurare i suoi dati e le righe delle terapie riservate. Senza il consenso per i dati precedenti, la scheda parte dal giorno del consenso, come il riepilogo.
- **Una sola cronologia.** La scheda e la cronologia del medico vengono dalla stessa funzione (`chronology`), con i filtri della condivisione. Trovato in passaggio: nella cronologia la segreteria (quando il titolare le fa leggere il diario) vedeva anche le righe delle ricette di terapie riservate; ora no, come per le terapie.
- **Consenso.** Il testo diventa «Condivisione della scheda sanitaria con i medici dell'AFT (senza le voci riservate)». Nessun consenso vero è stato raccolto con il testo di prima: il programma non è ancora in uso.
- **Niente altro cambia.** Le condizioni dell'accesso, il registro, la risposta uguale quando non c'è nulla da vedere e il divieto di indizi su ciò che è oscurato restano come in D161.

Prove (servizio, browser con accessibilità) e sei sabotaggi.

**D188 · Tentativi sbagliati: attese per provenienza, due soglie, un avviso di ogni blocco (tappa 16, D181).** Risposta di Simone alla fermata dopo la tappa 15 (D179, problema 4: chi conosce il nome utente di un medico lo teneva fuori un'ora alla volta): «attese crescenti per indirizzo e postazione, blocco del conto solo oltre una soglia alta, e un avviso di ogni blocco al medico e ai titolari». Scelte:

- **Attese per provenienza, solo sulle password.** Prima di guardare una password il servizio la conta sulla sua provenienza: l'indirizzo della richiesta e la postazione scritta a quell'indirizzo. Dopo 5 password sbagliate di seguito dalla stessa postazione, o 20 dallo stesso indirizzo (uno studio esce su internet con un indirizzo solo per tutti i computer), ogni password aspetta: 2 secondi, poi il doppio, fino a 15 minuti, la durata del blocco di prima. Intanto da lì nessuna password si guarda: 429 «Troppe password sbagliate da questa postazione: riprova tra …», con l'intestazione Retry-After. Una password giusta, o un giorno senza errori, fanno ricominciare la provenienza da capo, e le righe ferme da un giorno si cancellano con il loro indirizzo. Il medico, da un altro computer, non aspetta.
- **La postazione da sola non conta.** La scrive chi accede: chi scrivesse «Ambulatorio» da fuori farebbe aspettare l'ambulatorio vero. Per questo la postazione vale solo insieme al suo indirizzo, e l'indirizzo da solo, con una soglia più alta, ferma chi cambia nome a ogni tentativo.
- **Contate prima di guardarle.** Ogni password si conta sulla provenienza prima di guardarla, con le righe bloccate sempre nello stesso ordine: con molte richieste insieme se ne guardano al più quante ne ammette la soglia, più una. Le richieste respinte durante l'attesa non vanno nel registro degli accessi, come quelle con il servizio occupato (D179); ci va la password sbagliata che fa partire l'attesa, con i secondi. La tabella è del servizio, non dello studio: un nome utente sconosciuto non ha studio, e lo stesso indirizzo può provare utenti di studi diversi.
- **Due soglie del conto.** Le password sbagliate all'accesso le sbaglia anche chi conosce solo il nome utente: il conto si blocca alla soglia alta, 50 di seguito (l'amministratore la sceglie da 20 a 100). I codici a 6 cifre sbagliati, all'accesso e allo sblocco della sessione, e la password attuale sbagliata nel cambio della password li sbaglia solo chi ha già la password o una sessione aperta: restano con la soglia di prima, 5 (D29; da 3 a 10), che è anche il numero di codici che un passaggio guarda. Alzare la soglia anche per i codici avrebbe dato dieci volte più codici da provare a chi ha rubato una password. La durata del blocco resta una sola (15 minuti, al più 60). La migrazione 0030 porta la soglia di prima di ogni studio ai codici e mette 50 alle password; uno studio senza soglia resta senza.
- **Valori provvisori** (confermati da Simone alla fermata dopo la tappa 17, D191). Attese (5, 20, da 2 secondi a 15 minuti, un giorno) e soglia alta (50) sono di buon senso, non di una norma: da completare. Si scelgono comunque, perché vuoti vorrebbero dire nessuna protezione dell'accesso. Le attese sono valori del servizio, nel codice (`LOGIN_SOURCE_LIMITS`), mostrati nello stato del servizio; la soglia alta e quella dei codici sono dello studio.
- **Un avviso di ogni blocco.** Ogni blocco si registra con gli indirizzi e le postazioni dei tentativi contati (al più 10 ciascuno, dal registro degli accessi), va nel registro come «conto_bloccato» e dà un avviso nella cornice all'utente bloccato e ai medici titolari dello studio, finché ognuno non lo segna come visto nella pagina «Blocchi del conto». Il testo dice che cosa può voler dire: con le password, qualcuno conosce il nome utente; con i codici, qualcuno conosceva la password o aveva una sessione aperta, e va cambiata la password. Un conto già bloccato da un'altra richiesta non si allunga e non dà un avviso nuovo. Blocchi e «visto» non si modificano e non si cancellano; ogni lettura degli avvisi va nel registro, perché dice da dove si è provato a entrare. L'amministratore vede il blocco nell'elenco degli utenti, come prima, e non riceve l'avviso: non era chiesto.
- **Non fatto:** un avviso fuori dal programma (email o SMS: nessun canale deciso, regola 7); lo sblocco da parte del medico stesso, che arriva con SPID o CIE (tappa 16.1); una difesa contro chi prova da molti indirizzi insieme (CAPTCHA, elenchi di indirizzi). Questo è il limite della scelta: con abbastanza indirizzi si arriva comunque alla soglia alta, e allora restano il blocco di 15 minuti, l'avviso e lo sblocco dal server.

Prove (servizio, richieste davvero insieme, migrazione, interfaccia) e sabotaggi.

**D189 · Ripristino delle credenziali con SPID o CIE (tappa 16, D181).** Risposta di Simone alla fermata dopo la tappa 15: i poteri dell'amministratore restano come sono (D179), e in più medici e segreteria possono ripristinare da soli le proprie credenziali con SPID o CIE, oltre che dal server. Scelte:

- **Un accesso con SPID o CIE del programma, non quello del SIRPED.** L'accesso regionale di D109 e D111 rilascia l'Id-Sessione delle ricette solo al medico prescrittore: non serve alla segreteria, e non è fatto per riconoscere chi entra nel programma. Il programma si fa riconoscere la persona da un gestore dell'identità digitale (SPID o CIE): interfaccia `DigitalIdentityGateway` e simulatore, come le altre integrazioni (regola 7). Per farlo davvero il programma va accreditato come fornitore di servizi per SPID e per CIE: protocollo, codice del programma e indirizzi di ritorno sono da completare con l'accreditamento e le specifiche ufficiali. La forma costruita (state casuale, PKCE S256, codice monouso, ritorno al programma) è quella comune ai protocolli con ritorno.
- **Di chi è il codice fiscale.** Per il medico vale il codice fiscale del suo profilo, che l'amministratore non cambia senza la conferma del medico (D184) e che un titolare, o chi gestisce il servizio, ha visto alla conferma. La segreteria non ha un profilo: collega lei stessa la sua identità, a sessione aperta e con il codice a 6 cifre di adesso (chi trova una sessione lasciata aperta non lo ha), entrando con SPID o CIE; il programma tiene il codice fiscale riconosciuto. L'amministratore non lo scrive e non lo vede cambiare senza traccia: collegamento e scollegamento vanno nel registro di amministrazione. Per gli amministratori resta il ripristino da un altro amministratore.
- **Il percorso.** Dalla pagina di accesso: nome utente e postazione, poi SPID o CIE. Se la persona riconosciuta ha il codice fiscale dell'utente, e l'utente è un medico o una segreteria attivo, confermato e non sospeso dal server, sceglie una password nuova (stesse regole del cambio) e, se l'ha persa, azzera il secondo fattore, che riattiva al primo accesso. Il conto si sblocca, i contatori dei tentativi si azzerano, tutte le sessioni e i passaggi aperti si chiudono. Il passaggio per la password vale 10 minuti, una volta, in un cookie riservato alle rotte del ripristino (mai nell'indirizzo); una password che non va non lo consuma.
- **Niente indizi.** L'avvio risponde allo stesso modo per qualunque nome; a nome sconosciuto, utente che non ripristina da sé e identità diversa il ritorno dà lo stesso messaggio. Il motivo vero va nel registro degli accessi. Ogni avvio conta come un tentativo sulla sua provenienza (D188), finché il ripristino non si conclude.
- **Nel registro**: avvio, rifiuto con il motivo, riconoscimento con SPID o CIE, ripristino; nel registro di amministrazione «Ripristino delle credenziali, dall'utente stesso, con SPID o CIE», con i nomi dei campi e mai i valori.
- **In produzione con il simulatore, spento.** Il simulatore riconosce chiunque come chiunque (la sua pagina chiede il codice fiscale di chi «entra»): con `APP_AMBIENTE=produzione` e il simulatore, ripristino e collegamento rispondono «non ancora collegato al servizio vero». In prova chiunque può ripristinare un utente di prova: lì ci sono solo dati inventati.
- **Non fatto:** il collegamento vero con SPID e CIE (accreditamento, da completare); un avviso ai titolari quando una segreteria collega la sua identità o ripristina le credenziali (c'è il registro); la scadenza della password temporanea, che resta una domanda (D179).

Prove (servizio, simulatore, interfaccia, browser con accessibilità) e sabotaggi.

**D190 · Esenzioni del DPCM LEA: l'allegato 8 come catalogo, e un catalogo parziale non rende inesistenti le altre esenzioni (tappa 17, D182).** Dagli allegati 7, 8, 10 e 4D mandati da Simone (versioni del 29/9/2026 della pagina del Ministero):

- **Allegato 8, trascritto** (da controllare): i 66 codici delle condizioni della prima parte e i 181 codici della tabella di corrispondenza con le malattie ICD9-CM, in un catalogo `esenzioni` dal 30/10/2026 (da quella data valgono in Piemonte le esenzioni 068, 069 e 070 di questa versione; data da verificare). Le celle che nel PDF vanno a capo sono ricomposte; HIV-2 è 020.042 con il codice aggiuntivo 079.53, non un codice a parte. Le esenzioni del paziente hanno già un codice e un «codice in ricetta»: nel catalogo entrano sia i codici delle condizioni sia quelli con la malattia, perché sono tutti e due codici dell'atto.
- **Famiglie dei codici.** Fino a oggi, con un catalogo importato, un codice assente era «inesistente» e R9 bloccava. Con le sole malattie croniche avrebbe bloccato le esenzioni per reddito o per gravidanza. Ora un codice assente è inesistente solo se il catalogo contiene la sua famiglia (codici che cominciano con una cifra, codici con R e una lettera, gli altri per le lettere iniziali); altrimenti è non noto, e R9 controlla solo che sia registrato per il paziente e valido alla data.
- **Non trascritti, con il motivo:** le prestazioni di ogni esenzione (per R17 vale l'elenco regionale che il SAR usa, D.D. 1167/2022; nella parte nazionale la visita di controllo non ha un codice, alcune prestazioni valgono solo in certi casi, alcune condizioni non hanno elenco); l'allegato 7 (nomi delle malattie rare mescolati con note ed esempi nel PDF: serve una fonte strutturata o un'estrazione controllata); l'allegato 10 (prestazioni per periodo, senza i codici di esenzione); l'allegato 4D (serve con l'allegato 4, che dice a quali prestazioni si applica ogni nota).

Prove e sabotaggi.

**D191 · Risposte della fermata dopo la tappa 17 (19/11/2026).** Domande con il pulsante a Simone:

- **Via** all'unione della pull request #9 (tappe 16 e 17), con la CI verde: «ok Via: Unisci. Le verifiche le facciamo alla fine». Unita. Le verifiche di Simone e della Dr.ssa Rocca (cataloghi da controllare, prove sui dispositivi veri) si fanno alla fine, tutte insieme; fino ad allora i cataloghi da controllare restano fuori dal database, come proposto.
- **Chi aggiorna banche dati e trascrizioni**: «adottiamo la soluzione più facile e semplice per tutti». Interpretata come la proposta consigliata: il fornitore, una volta per tutti gli studi del servizio, con un medico che controlla le trascrizioni (A8). È la più semplice per gli studi, che non fanno nulla, e tutti lavorano con gli stessi dati. Lo studio vede com'è andato l'ultimo aggiornamento; il pulsante «Aggiorna adesso» non è più dell'amministratore dello studio (D192; poi rimesso al via della #10, D194). Da correggere se l'intenzione era un'altra.
- **Soglie dei tentativi** (D188): «Vanno bene così». Le attese (5 password dalla postazione, 20 dall'indirizzo, da 2 secondi a 15 minuti, una provenienza dimenticata dopo un giorno) e le soglie del conto (50 password, 5 codici) restano queste e non sono più segnate come provvisorie: si riguardano se in studio danno fastidio.
- **Esenzioni** (D190): «Li scarico io». Simone manda il PDF della D.D. 1167/2022 dal Bollettino (elenco regionale esenzioni–prestazioni, per R17) e un'estrazione dell'allegato 7 (malattie rare), come per l'ICD-9-CM; poi la trascrizione, che controlla la Dr.ssa Rocca. Fino ad allora R17 resta «non verificabile» e le malattie rare restano fuori dal catalogo.

Restano annotati: nome e impronta del PDF del manuale ICD-9-CM (poi indicato da Simone e registrato in `docs/provenienze.md`), l'accreditamento del programma per SPID e CIE.

**D192 · Le banche dati le aggiorna chi gestisce il servizio (D191).** Superata in parte da D194: il pulsante dello studio resta. Le banche dati sono comuni a tutti gli studi del servizio (D156): un aggiornamento avviato da uno studio cambiava i dati di tutti. Scelte:

- **Ogni notte e dal server.** Restano l'orologio di ogni notte e il comando `pnpm banche-dati:aggiorna` sul server, di chi gestisce il servizio. Il pulsante «Aggiorna adesso», la rotta che lo avviava e l'azione `admin.reference_data` si tolgono: nessun utente di uno studio avvia un aggiornamento.
- **Lo studio vede lo stato.** Tutti gli utenti continuano a vedere in Strumenti › Banche dati quando parte il prossimo aggiornamento, com'è andato l'ultimo e che cosa aspetta un controllo; la pagina dice che a quei controlli pensa chi gestisce il servizio. Gli aggiornamenti avviati con il pulsante prima di oggi restano nel registro con il loro nome.
- **Non fatto:** una pagina per chi gestisce il servizio. Il comando sul server basta per oggi, come per il ripristino delle credenziali (D179).

Prove e sabotaggi.

**D193 · I ritorni da SPID o CIE e dalla pagina regionale portano un codice, non un testo.** Da una rilettura del codice dopo la fermata. Il ritorno da SPID o CIE (ripristino e collegamento, D189) e quello dalla pagina regionale (D109) mettevano nell'indirizzo il testo del motivo (`?motivo=…`), e la pagina lo mostrava così com'era. Chiunque poteva mandare a uno studio un collegamento al dominio vero con un messaggio falso, per esempio «conto sospeso: chiama questo numero». Scelte:

- **Un codice fra pochi noti.** Il servizio mette nell'indirizzo solo il codice (`non-possibile`, `non-riconosciuta`, `annullato` e gli altri); il testo lo scrive l'interfaccia (`apps/web/src/lib/return-reasons.ts`). Un codice sconosciuto, anche il nome di una proprietà come `toString`, dà un testo generico. Il motivo vero resta nel registro.
- **Le risposte dei gestori non si mostrano più.** I codici d'errore del gestore dell'identità o della Regione entravano nel testo; ora vanno solo nel registro, e chi accede legge che cosa fare.
- **I simulatori rimandano solo ai ritorni registrati.** Accettavano qualunque indirizzo che cominciava con «/», anche «//altro-sito», che il browser legge come un altro sito. Come un gestore vero, ora accettano solo gli indirizzi di ritorno del programma.
- **Non cambia:** lo storico di una prestazione o di un farmaco, quando non trova nulla, ha per titolo la parola cercata. È la ricerca stessa, dentro la cartella e a sessione aperta.

Prove (servizio, simulatori, interfaccia) e sette sabotaggi.

**D194 · Il pulsante «Aggiorna adesso» resta all'amministratore dello studio (supera D192 in parte).** Al via della pull request #10 Simone ha scritto: «il pulsante che aggiorna record e database da parte dello studio lo lascerei». Scelte:

- **Come prima di D192.** Le banche dati le aggiorna chi gestisce il servizio, una volta per tutti gli studi, ogni notte e con il comando sul server (D191). In più l'amministratore dello studio può avviare subito un aggiornamento con «Aggiorna adesso», senza aspettare la notte (D156, azione `admin.reference_data`).
- **Vale per tutti gli studi.** Il giro è lo stesso di ogni notte, e le banche dati sono comuni: la pagina lo dice accanto al pulsante. Ne parte uno alla volta: un secondo avvio trova il primo in corso e non parte.
- **Prove.** Tornano le prove di D156: solo l'amministratore avvia un giro, poi tutti vedono com'è andato. Le due prove e i due sabotaggi di D192 si tolgono con il controllo che provavano.

Prove (servizio, browser con accessibilità) e un sabotaggio.

**D195 · Allegato 7 del DPCM LEA trascritto: malattie rare, da controllare.** Simone doveva mandare un'estrazione dell'allegato 7 (D191); poi ha chiesto di non chiedergli ciò che si può fare da sé (19/11/2026). Il PDF che aveva già mandato si legge cella per cella: la tabella ha quattro colonne (codice, malattia o gruppo, esempi di malattie afferenti al gruppo, sinonimi) e le righe senza codice continuano quella sopra, anche sulla pagina dopo. Dal testo impaginato, invece, nomi ed esempi si mescolavano: 98 nomi su 370 erano sbagliati (per esempio RCG040 prendeva il nome dell'esempio «fenilchetonuria»). Scelte:

- **Una riga per codice**, 370 (116 gruppi e 254 malattie), nella serie `lea-esenzioni-malattie-rare`, dal 30/10/2026 come l'allegato 8 (gli aggiornamenti delle malattie rare del 2026 valgono in Piemonte da quella data, D.D. 710/2026, punto 7; data da verificare).
- **Che cosa entra nelle colonne**: nome della malattia o del gruppo; esempi e sinonimi, separati da « | »; le malattie del gruppo che il PDF elenca con il loro codice («… (codice RN1200)»), in una colonna a parte; sezione e sottosezione; pagina del PDF.
- **Una correzione**: in RNG262 il PDF distanzia le lettere («D I S G E N E S I A G O N A D I C A»); il testo vero si prende dalla stessa pagina letta con pdftotext («DISGENESIA GONADICA»).
- **Da controllare** prima di entrare nel catalogo (A8), come l'allegato 8: lo controlla la Dr.ssa Rocca alla fine (D191).

Prove e quattro sabotaggi.

**D196 · Elenco esenzioni–prestazioni per R17: l'ultimo pubblicato non si importa.** Il PDF della D.D. 1167/2022 si scarica da qui; Simone non doveva farlo. Il suo allegato 1 (le prestazioni di ogni esenzione che il SAR accetta, con il controllo bloccante dal 28/06/2022) è stato sostituito dall'allegato C della D.D. 1452/2023, in vigore dal 20/07/2023: 9871 righe, 48 esenzioni, letto cella per cella. È però precedente al nuovo nomenclatore (dal 30/12/2024: D.D. 868/2024, il diritto all'esenzione segue l'allegato 8 del DPCM e non più l'8-bis). Dei 1170 codici di prestazione distinti, solo 437 (37%) esistono nel catalogo regionale 2026 (78% delle righe, perché restano soprattutto le visite). Gli atti letti dopo il 2023 (D.D. 868/2024, 990/2024, 444/2025, 590/2026, 710/2026) aggiornano il catalogo e le esenzioni nazionali, non l'elenco del SAR; altri non se ne sono trovati. Scelte:

- **Non si importa.** Con questo elenco R17 bloccherebbe ricette giuste fatte con i codici di oggi. R17 resta «non verificabile», come prima; il SAR controlla comunque all'invio.
- **Domanda per la fermata**: chiedere alla Regione o al CSI Piemonte l'elenco in uso nel SAR, cosa che solo Simone può fare.
- **Correzioni**: dove i documenti dicevano che l'elenco della D.D. 1167/2022 era «già importato» c'era solo l'esempio delle prove. La fonte di R17 nei dati delle regole cita ancora la D.D. 1167/2022: si aggiorna con la prossima versione delle regole.
- Nell'estrazione, le lettere «A» ed «E» prima di alcuni codici di prestazione (esenzioni 027 e 057) sono la fine del nome dell'esenzione, tagliato nella cella del PDF: non fanno parte del codice.

**D197 · AURA con un simulatore: esenzioni e scelte dall'anagrafe regionale.** Simone ha chiesto se un'esenzione nuova in AURA aggiorna il programma da sola, come negli altri programmi. Alla fermata dopo l'unione della #10 ha risposto «Sì, costruiscilo ora». Le fonti sono due. I requisiti dicono: AURA per anagrafica, scelte e revoche, esenzioni; web service SOAP/XML; servizi in tempo reale, «si interrogano al momento». Il manuale pubblico dei servizi di cooperazione (AURA--ORG-01-V08) descrive la ricerca dei profili per codice fiscale (FIND), il profilo sanitario completo (GET) e le notifiche delle variazioni a un servizio dell'ente sulla rete RUPAR. Le specifiche di dettaglio (AURA--SER-01) le dà il CSI Piemonte alle software house: Simone le ha chieste con la PEC del 19/11/2026. Scelte (dettagli in `docs/aura.md`):

- **Interfaccia e simulatore** in `packages/integrations` (regola 7): ricerca per codice fiscale, profilo, notifiche, assenza di rete. Nomi dei campi e codici degli eventi da completare con le specifiche.
- **Quando si controlla.** A ogni notifica; ogni notte all'ora di `AURA_AGGIORNAMENTO`, se c'è; dal pannello, con «Aggiorna da AURA», per chi scrive nell'archivio. Anche prima dei controlli di una ricetta con esenzione, se l'ultimo allineamento ha più di dieci minuti: in quel caso si aspetta al massimo tre secondi, poi valgono i dati che ci sono (il SAR controlla comunque all'invio).
- **AURA è la fonte delle sue righe.** Esenzioni (per codice e data d'inizio) e scelte (per medico e data) arrivano con la fonte «AURA» e non si modificano dal pannello. A ogni controllo si allineano: nuove, cambiate, tolte. Le righe inserite a mano non si toccano.
- **Le righe tolte in AURA non si cancellano.** Si annullano con data, autore (vuoto se l'ha fatto il controllo) e motivo «Non c'è più in AURA». Esenzioni e scelte hanno ora l'annullamento, come le voci cliniche (migrazione 0033). Una riga annullata non si modifica più e non vale per le regole, per il pannello e per l'importazione; resta nello storico e nell'esportazione.
- **Scelte solo dei medici dello studio**, riconosciuti dal codice fiscale del profilo medico. Le scelte di altri medici, anche di altri studi dello stesso servizio, non entrano.
- **Risposte che non tornano.** Un profilo con un altro codice fiscale non cambia nulla: il collegamento si azzera e al controllo dopo il paziente si cerca di nuovo per codice fiscale. Con più persone per lo stesso codice fiscale non cambia nulla, e il motivo dice di chiarire con l'ASL.
- **Variazioni in parole** (`aura_change`): non si modificano e non si cancellano. Nel pannello del paziente le ultime venti; nella pagina Oggi quelle degli ultimi sette giorni, dei pazienti che l'utente vede.
- **Registro e storico.** Nel registro degli accessi vanno ogni controllo chiesto da una persona e ogni variazione arrivata. Non ci vanno i controlli di ogni notte e le notifiche senza variazioni: non leggono e non cambiano nulla, e sarebbero una riga per paziente ogni notte. Per la stessa ragione il collegamento ha lo storico quando cambia lo stato, non a ogni controllo.
- **Stato del servizio.** L'amministratore vede il prossimo giro e l'ultimo, con i numeri dei soli pazienti del suo studio (`aura_sync_run_studio`): quelli degli altri studi non si vedono.
- **In produzione con il simulatore AURA è spenta**, come SPID e CIE (D189), perché i dati del simulatore non sono veri. Il pannello lo dice, e esenzioni e scelte si inseriscono a mano.
- **Fuori, per ora: domanda per la fermata.** L'anagrafica (indirizzo, ASL, decesso) e lo stato del paziente quando AURA dice che la scelta è cessata. Il programma non scrive in AURA: scelte e revoche le registra l'ASL.

Prove (servizio, interfaccia, browser con accessibilità) e diciannove sabotaggi.

**D198 · AURA: revoca automatica, anagrafica da confermare, un controllo alla volta.** Alla fermata dopo l'unione della #11 Simone ha dato il via alla #12 e ha risposto alle due domande su AURA. Per la scelta cessata: «Revocato da solo». Per l'anagrafica: «Differenze da confermare, intendi gli aggiornamenti che arrivano da Aura? Allora ok»; la risposta è sì, sono gli aggiornamenti dell'anagrafica che arrivano da AURA. Scelte:

- **Revoca automatica.** Quando AURA dice che la scelta del titolare dell'archivio è cessata, e non ce n'è un'altra in corso, il paziente passa a «revocato» da solo. Con una scelta nuova in corso torna «in carico», sempre da solo: AURA è la fonte delle scelte. Contano solo le scelte del titolare dell'archivio arrivate da AURA. Le scelte di altri medici e quelle scritte a mano non cambiano lo stato, e i pazienti deceduti o temporanei non si toccano. Ogni cambio di stato è una variazione in parole («Paziente revocato: …», «Paziente di nuovo in carico: …»). Il giro di notte comprende anche i revocati già collegati ad AURA, così un ritorno si vede anche senza notifica.
- **Anagrafica da confermare.** AURA manda residenza (via, numero civico, CAP, comune, provincia), domicilio, ASL, distretto e decesso. Il programma li confronta con la cartella e mostra le differenze nel pannello di AURA, che non entrano da sole:
  - **Che cosa conta come differenza.** Maiuscole, minuscole e spazi non contano. Un campo vuoto in AURA non propone di svuotare quello della cartella.
  - **Chi decide.** Medico o segreteria, cioè chi scrive nell'archivio, usano il dato di AURA, con gli stessi controlli del pannello amministrativo e il registro con la fonte «AURA», oppure tengono quello della cartella.
  - **Un dato tenuto non si ripropone**, finché AURA non ne manda un altro.
  - **Risposte su dati superati.** Si risponde solo alle differenze di adesso, con il valore visto: se AURA nel frattempo ha cambiato, il programma chiede di ricaricare (409).
  - **Il decesso** si segnala anche nella pagina Oggi, in evidenza, e si conferma dal pannello con i suoi controlli (per esempio una data nel futuro è rifiutata).
- **Registro.** Quando AURA manda un'anagrafica nuova con differenze, la variazione si registra una volta, in parole. Dopo, va nel registro ogni scelta di usare o tenere un dato.
- **Un controllo alla volta per paziente** (difetto trovato dalle prove nuove, presente dalla #12). Due notifiche vicine per lo stesso paziente si applicavano in parallelo e potevano registrare due volte la stessa variazione. Ora ogni controllo prende un blocco nel database (anche con più processi) e legge AURA dentro il blocco: chi arriva dopo aspetta e legge dopo.
- **Fuori, per ora**: l'identità (cognome, nome, nascita), che si corregge con un motivo e non da AURA; la scadenza di una scelta a tempo determinato, da verificare con le specifiche (oggi conta solo la cessazione); i nuovi assistiti, cioè chi sceglie il medico e non è ancora nell'archivio (domanda per la fermata).

Prove (servizio, interfaccia, browser con accessibilità) e sabotaggi.

**D199 · Nuovi assistiti da AURA, paziente temporaneo in un passo, stato del paziente alla ricetta.** Alla fermata dopo l'unione della #12 Simone ha dato il via alla #13 e, per i nuovi assistiti, ha scelto «Elenco in Oggi, un clic». Poi ha chiesto: «il medico deve poter inserire un paziente in incarico temporaneo e dunque poter prescrivere esami o farmaci. già previsto?». In parte: c'erano lo stato «temporaneo», la scelta con la scadenza e le ricette, ma lo stato si sceglieva solo dopo la registrazione e alla ricetta il programma non guardava lo stato di nessun paziente. Alla proposta ha risposto «ok, procedi così». Scelte:

- **Nuovi assistiti da AURA.**
  - **Quando.** Alla notifica di una scelta, e a ogni notifica di chi è già fra i nuovi, il programma legge il profilo in AURA. Conta la scelta che vale oggi o più avanti (non cessata, non scaduta) con un medico titolare di uno studio del servizio, riconosciuto dal codice fiscale, con il suo archivio. Se nello studio il paziente c'è già (stesso codice fiscale), si collega e si allinea; altrimenti entra fra i nuovi assistiti dell'archivio di quel medico. Un controllo alla volta per assistito, come in D198.
  - **Chi lo vede.** Chi può registrare pazienti in quell'archivio, cioè scrivere l'anagrafica: il titolare, il sostituto autorizzato, la segreteria. Si vede nella pagina Oggi, con il codice fiscale mascherato come nell'elenco dei pazienti; la lettura resta nel registro.
  - **«Registra».** Un clic: i dati di AURA con i controlli di «Nuovo paziente».
    - Sesso e luogo di nascita dal codice fiscale (omocodia compresa); il nome del luogo dal catalogo dei comuni, se c'è.
    - Residenza, domicilio, ASL e distretto di AURA, solo i valori che passano i controlli del pannello: gli altri si vedono dopo come differenze da confermare (D198).
    - Stato «temporaneo» se la scelta ha una scadenza.
    - Poi il collegamento con AURA porta esenzioni e scelte, con la fonte «AURA».
    - Due clic insieme fanno un paziente solo: il primo prende il blocco dell'assistito, il secondo non lo aspetta (terrebbe occupata una connessione al database) e riceve «Registrazione già in corso». Un paziente registrato a mano nel frattempo si dice, con il collegamento alla sua cartella, e l'assistito esce dall'elenco.
  - **«Non registrare».** Esce dall'elenco, e la scelta resta nel registro. Non si ripropone finché AURA non manda una scelta nuova (altro medico o altra data).
  - **Esce dall'elenco da solo** quando la scelta non vale più, o AURA dice il decesso.
  - **Dati.** Tabella `aura_new_patient` (migrazione 0035), con lo storico di ogni modifica e il divieto di cancellazione, nell'esportazione dell'archivio (regola 4).
  - **Fuori, per ora.** Il giro di notte non trova i nuovi assistiti di cui la notifica non è arrivata: servirebbe l'elenco degli assistiti di un medico, se le specifiche AURA--SER-01 lo danno (da completare). Un paziente che c'è già in un altro archivio dello studio si allinea soltanto: non cambia archivio.
- **Il giro di ogni notte comprende anche i temporanei**, che hanno scelte a tempo, anche da AURA.
- **Paziente temporaneo in un passo solo.** In «Nuovo paziente» lo stato si sceglie: in carico o temporaneo. Per il temporaneo servono le date della scelta, dal giorno (per difetto oggi) fino alla scadenza. La scelta è del titolare dell'archivio, inserita a mano, e si registra nella stessa transazione del paziente. Si rifiutano il temporaneo senza scadenza, la scadenza prima della scelta e la scelta senza il temporaneo.
- **Stato del paziente alla ricetta**: due regole nuove nei dati (versione 2026-11-19.2), come R18 (D154). Non sono nei requisiti: la fonte scritta nei dati è questa scelta di Simone, da validare con la Dr.ssa Rocca come le altre (validata: no).
  - **R19, paziente deceduto: blocca.** La bozza e la ripetizione delle terapie si rifiutano subito (409), e la pagina della ricetta lo dice con il rimedio (correggere lo stato nei dati amministrativi, se è sbagliato). Una bozza fatta prima si ferma ai controlli prima dell'invio, e un motivo non basta.
  - **R20, paziente revocato, o temporaneo senza una scelta in corso** (scaduta, cessata, futura o mancante): avviso con un motivo per procedere, come gli altri avvisi (tappa 4), e il motivo resta nel controllo. Il temporaneo con la scelta che vale non dà avvisi, fino al giorno della scadenza compreso. Contano le scelte non annullate, a mano o da AURA.
  - La testata della cartella dice «deceduto il …» con la data.
- **Prove.** Lo scenario delle prove tiene in carico il paziente con la cartella piena: da R19 e R20 lo stato conta alla ricetta, e uno stato dato a caso dal generatore renderebbe instabili le prove delle ricette.

Prove (servizio, interfaccia, browser con accessibilità) e sabotaggi.

**D200 · Cambio di medico dentro lo studio: avviso in Oggi, sposta il titolare di prima.** Fino a D199 un paziente che in AURA sceglieva un altro medico dello stesso studio restava nell'archivio di prima, revocato (D198), e il medico scelto non lo sapeva. Alla fermata dopo l'unione della #13 Simone ha scelto «A. Avviso, decide il titolare»: un avviso nella pagina Oggi ai due medici, e lo spostamento nell'archivio del nuovo medico lo conferma il titolare di prima, con un clic. Scelte (dettagli in `docs/aura.md`):

- **Quando.** A ogni controllo con AURA (notifica, notte, «Aggiorna da AURA», ricetta), dopo l'allineamento dello stato. Conta la scelta di AURA che vale oggi (non cessata, non scaduta), la più recente, di un medico titolare di un altro archivio dello stesso studio. Allora il cambio è «da decidere». Una riga per paziente, `aura_doctor_change` (migrazione 0036), con lo storico e senza cancellazioni; la proposta resta anche fra le variazioni di AURA del paziente.
- **Chi decide.** Solo il titolare dell'archivio dove il paziente sta: permesso nuovo `archive.transfer`, del medico titolare sul suo archivio. Non il sostituto né il collega di gruppo con l'autorizzazione, non la segreteria, non l'amministratore. Un no si registra.
- **Che cosa vede chi.** Il titolare di prima, in Oggi: il paziente, il medico scelto e da quando, con «Sposta» e «Non spostare». Il medico scelto, in Oggi: chi l'ha scelto e da quando, e che decide il titolare di prima; senza collegamento alla cartella, che non è nel suo archivio. Le due letture restano nel registro, paziente per paziente.
- **«Sposta».** Il paziente passa nell'archivio del medico scelto con la cartella intera e lo storico; lo stato si riallinea con la scelta del nuovo titolare (di nuovo in carico, D198). Restano nel registro lo spostamento, chi l'ha deciso, e la variazione fra quelle di AURA del paziente. Non si sposta:
  - con pratiche aperte nell'archivio di prima: ricette in bozza, da firmare, in invio o con errore, e certificati in bozza, in invio o con errore. Il programma le elenca: si chiudono prima, per non lasciarle in una coda che nessuno vede più;
  - mentre un controllo con AURA lavora sullo stesso paziente: chi clicca non aspetta il blocco (terrebbe occupata una connessione al database) e lo si dice;
  - due volte: il secondo clic riceve «Già spostato».
- **«Non spostare».** Il paziente resta nell'archivio di prima, revocato, e il cambio non si ripropone finché AURA non manda una scelta nuova (altro medico o altra data).
- **La proposta decade** quando la scelta non vale più, quando il paziente torna dal titolare di prima, quando è già nell'archivio giusto, o quando è deceduto.
- **Dopo lo spostamento.** Le ricette e i certificati di prima restano con l'archivio dove sono nati, nello storico del paziente. L'esportazione segue il paziente: va con l'archivio dove sta adesso. Un'importazione fatta nell'archivio di prima non si annulla più per intero se ha scritto dati di pazienti spostati: il titolare di prima non tocca più quelle cartelle.
- **Alla fermata dopo l'unione della #14** Simone ha risposto sul titolare assente: «Non penso sia un problema grande da affrontare dal momento che il sostituto avrebbe accesso ai pazienti con l'utenza da sostituto». Lo spostamento resta al titolare.

**D201 · Riepiloghi dell'archivio per periodo.** Alla fermata dopo l'unione della #14 Simone ha scelto «A e B»: A sono i riepiloghi per periodo. I requisiti, «La giornata di lavoro»: «Riepiloghi. Visite, prescrizioni, vaccinazioni, PPIP e fatture per periodo, con esportazione». Scelte:

- **Dove.** Nella pagina «Archivio», sezione «Riepiloghi», con la pagina sua (`/archivio/riepiloghi`). Il periodo resta nell'indirizzo; per difetto, dal primo del mese a oggi. I giorni sono quelli dello studio, in ora italiana.
- **Che cosa conta.**
  - **Visite e contatti**: le note del diario non annullate dei pazienti dell'archivio, per tipo di contatto. Le visite sono quelle in studio, a domicilio e in televisita; i contatti telefonici sono a parte.
  - **Ricette** fatte nell'archivio, come eventi: inviata (il giorno dell'invio), cartacea (il giorno della stampa), annullata (il giorno dell'annullamento, solo se era stata inviata o stampata: una bozza scartata non è una ricetta). Per tipo, con le righe delle ricette inviate e cartacee.
  - **Vaccinazioni** non annullate, per vaccino e campagna.
  - **Per medico**: chi ha scritto le visite e le vaccinazioni, chi ha firmato, stampato o annullato le ricette.
- **Chi.** Solo il medico titolare, sul suo archivio: permesso nuovo `reports.read`, come l'esportazione completa (i dati sono suoi, regola 4). Non il sostituto, la segreteria, il collega di gruppo o l'amministratore; un no resta nel registro. Se la segreteria debba vederli è una domanda per la fermata.
- **Esportazione in CSV.** Una riga per visita o contatto, per evento di una ricetta e per vaccinazione, con nome, cognome e codice fiscale del paziente, e mai testi clinici (né il testo della nota del diario, né i farmaci). Stesso formato dell'esportazione completa (D32). La lettura dei conteggi lascia una riga nel registro; l'esportazione una riga per paziente.
- **Fuori, per ora.** PPIP e fatture: servono le regole del Piemonte per le prestazioni di particolare impegno professionale e la fattura delle prestazioni private (fase 2). La pagina lo dice.

Prove (servizio, interfaccia, browser con accessibilità) e sabotaggi.

**D202 · Liste AIFA: trasparenza e farmaci carenti; carenze sui farmaci in terapia; segnalazione di farmacovigilanza.** Alla fermata dopo l'unione della #14 Simone ha scelto anche B: «Liste AIFA e farmacovigilanza: Lista di trasparenza con le note, carenze dei farmaci; collegamento alla segnalazione di farmacovigilanza (D82)». I requisiti, sezione «Banche dati»: la lista di trasparenza per «Differenza di prezzo, R13»; i farmaci carenti per l'«Avviso di carenza sui farmaci in terapia»; A7, «Un aggiornamento che tocca un farmaco in terapia (carenza, nota, classe, piano, ritiro) arriva in Da fare, con i pazienti interessati». Scelte:

- **Due banche dati nuove**, dai file veri della pagina «Liste dei farmaci» di AIFA, scaricati e letti il 19/11/2026 (impronte in `docs/provenienze.md`). Le mappature sono in `packages/reference/data/mappature.json`; le tabelle nella migrazione 0037, con le stesse protezioni delle altre banche dati (non si modificano, non si cancellano, non si svuotano).
  - **Lista di trasparenza** (`Lista_farmaci_equivalenti.csv`, prezzi del 16/11/2026): 8.598 righe, nessun problema. Ha il prezzo di riferimento del SSN, il prezzo al pubblico, la differenza, un'annotazione e il gruppo di equivalenza. I prezzi hanno l'euro in fondo («5,63 €»): il numero si legge senza.
  - **L'AIC della lista di trasparenza è scritto senza gli zeri davanti** (8.594 righe con 8 cifre, 4 con 7). La mappatura li rimette (`zeriDavanti`), solo ai codici di sole cifre più corti della lunghezza data, e il rapporto d'importazione dice quanti. Con gli zeri, 8.400 AIC sono anche nella lista di classe A del 30/6/2026, tutti con lo stesso gruppo di equivalenza: i codici dei gruppi sono gli stessi.
  - **Farmaci carenti** (`elenco_medicinali_carenti.csv`, aggiornato al 17/11/2026): 2.516 righe, nessun problema. L'intestazione è alla terza riga, sotto l'avvertenza di AIFA e la data. Ha inizio, fine presunta, «Equivalente» (sempre «Sì» o «No»), motivazioni, indicazioni AIFA, un'annotazione che può andare a capo, classe e ATC. Campo nuovo di tipo data (GG/MM/AAAA, solo date vere). Tre AIC compaiono due volte; 367 carenze cominciano dopo il 17/11/2026, e la fine presunta di 32 è già passata (l'avvertenza dice che il farmaco resta nell'elenco finché il titolare non comunica la fine).
  - **Soglia di vecchiaia (D156)**: 32 giorni per la lista di trasparenza, che esce ogni mese il 15; nessuna per i carenti, che AIFA aggiorna senza una cadenza dichiarata.
- **Correzione di D148: la lista di trasparenza non ha le note AIFA.** La colonna «Nota» è un'annotazione in parole (12 valori diversi, per esempio «In distribuzione diretta da parte delle Regioni»), non il numero della nota. Il programma la mostra così com'è, con il nome «annotazione». La nota AIFA del farmaco resta quella dell'elenco DPC e quella scritta nella terapia o nella riga della ricetta (R7). Una fonte delle note per AIC, come la nota 13 delle statine, non c'è fra le liste importate: da completare.
- **Che cosa cambia nei dati del farmaco.**
  - Prezzo di riferimento e differenza dal riferimento, accanto al prezzo; la differenza zero non si scrive. Il prezzo al pubblico della lista di trasparenza, che esce ogni mese, vale prima di quello delle liste di classe.
  - La ricerca trova anche i farmaci che sono solo nella lista di trasparenza.
  - Gli equivalenti vengono dalle liste di classe e dalla lista di trasparenza, con la differenza dal riferimento e la carenza in due colonne.
  - L'elenco «Banche dati dei farmaci in uso» (A6) della ricerca, della terapia e della ricetta nomina anche le due liste, con la data della versione.
- **Carenza alla data.** Per ogni AIC vale la carenza dell'elenco in vigore alla data: la più recente fra quelle cominciate; se nessuna è cominciata, la prima prevista. Il testo è quello dell'elenco: «nell'elenco AIFA dei farmaci carenti dal 02/11/2026 (Cessata commercializzazione definitiva); equivalente secondo l'elenco: sì», oppure «carenza prevista dal …», con la fine presunta se c'è.
- **R21, farmaco carente: solo informazione** (versione 2026-11-19.3 delle regole). Una regola nuova nei dati, come R18–R20: la fonte scritta è l'elenco AIFA e questa scelta di Simone, da validare con la Dr.ssa Rocca (validata: no). Vale per ogni ricetta con il farmaco, anche bianca, perché la carenza non dipende dal SSN. Non ferma l'invio e non chiede un motivo: la ricetta resta valida, il farmacista può avere scorte o un equivalente.
- **Avviso di carenza sui farmaci in terapia.** Le terapie non concluse con l'AIC mostrano «Farmaco carente: …» in cartella; la scheda della terapia aggiunge le indicazioni AIFA e l'annotazione dell'elenco, con le sue parole. Il programma non suggerisce alternative (regola 3).
- **A7 per le carenze: «Farmaci in terapia carenti» in Oggi, fra le cose da fare.** I farmaci delle terapie in corso che sono nell'elenco in vigore oggi, ognuno con i pazienti che lo prendono e il collegamento alla loro cartella. Lo vede chi legge le terapie dell'archivio, anche la segreteria che prepara le ripetizioni; le terapie riservate solo chi le legge. Come i piani in scadenza, è una vista calcolata: compare quando l'elenco nuovo è importato e sparisce quando il farmaco esce dall'elenco o la terapia si conclude. Le terapie sospese non ci sono, ma la loro scheda mostra la carenza. Gli altri casi di A7 (nota, classe, piano, ritiro) restano da progettare.
- **Ditte nelle schermate.** La carenza è di una confezione, quindi ha il nome della ditta (per esempio «AMLODIPINA TEVA ITALIA»). Le schermate che la mostrano servono alla documentazione, non al sito di SCRIPT, come le 07, 10, 12 e 13 (D149). Le terapie dimostrative restano per principio attivo, senza AIC: nei dati dimostrativi nessuna terapia risulta carente.
- **Segnalazione di farmacovigilanza (chiude D82).** Nella sospensione per reazione avversa, due collegamenti, aperti in una scheda nuova e senza l'indirizzo della cartella (`rel="noreferrer"`):
  - «Come segnalare una sospetta reazione avversa (AIFA)»: https://www.aifa.gov.it/content/segnalazioni-reazioni-avverse, letta il 19/11/2026. La pagina dice le due strade: la scheda di segnalazione da mandare via email al responsabile di farmacovigilanza della propria struttura (o al titolare dell'AIC), oppure la segnalazione online sul sito AIFA.
  - «Segnala online (AIFA)»: https://servizionline.aifa.gov.it/schedasegnalazioni/#/, l'indirizzo scritto in quella pagina («Segnala online una reazione avversa a farmaci e/o vaccini»). Il modulo non è stato aperto da qui: la rete di questo ambiente non raggiunge servizionline.aifa.gov.it (rifiuto del proxy). Il programma non chiama nessuno dei due siti (regola 7): sono collegamenti che apre il medico.

Prove (lettura dei file, importazione, regole, servizio, interfaccia, browser con accessibilità) e sabotaggi.

**D203 · Prove indipendenti dalla mezzanotte; il cookie della sessione dice quanto dura.** Il primo giro delle prove su GitHub della #16 è partito alle 23:57 ora di Roma ed è finito dopo la mezzanotte. Sono cadute prove che c'erano già: quattro dell'importazione, e nel browser l'accesso, l'archivio e i blocchi del conto. La causa erano gli orologi diversi, che a mezzanotte non segnano più lo stesso giorno:

- l'orologio vero, con cui le prove scrivono i dati «di oggi» o «di domani»;
- quello dello scenario, che usa il servizio e che avanza di 30 secondi a ogni accesso con il codice;
- quello del browser.

Scelte:

- **Un orologio solo, fermo a mezzogiorno.** Lo scenario delle prove accetta l'ora di partenza (`clockAt`), e `middayOf` dà il mezzogiorno del giorno dello studio. L'importazione e le prove nel browser calcolano le loro date dallo stesso istante. Lontano dalla mezzanotte, i minuti che l'orologio avanza non cambiano la data, anche se l'ora vera passa dalla mezzanotte durante il giro.
- **Nel browser la stessa data.** Ogni contesto del browser ha la data fissata con lo strumento di Playwright (`clock.setFixedTime`); i timer continuano a girare. Così le date proposte dai moduli (per esempio «Dal» di un'autorizzazione) sono quelle del servizio.
- **Il cookie della sessione dice quanto dura (Max-Age), non a che ora scade.** Prima portava l'ora di scadenza calcolata dall'orologio del servizio, e il browser la confronta con il suo. In una prova con l'orologio fermo a mezzogiorno e sessioni di 12 ore, il cookie sarebbe scaduto proprio alla mezzanotte vera. Lo stesso vale per un computer dello studio con l'ora sbagliata: perderebbe la sessione prima del tempo, o la terrebbe dopo. La durata il browser la conta con il suo orologio; la scadenza vera resta quella del servizio, che la controlla a ogni richiesta.
- **Come è provato.**
  - Simulazione nella prova dell'importazione, con la prova caricata un istante prima della mezzanotte di ieri. Col vecchio modo cadono le stesse 4 prove di GitHub; con l'orologio unico passano tutte e 31.
  - Nel browser, 52 prove su 52 con l'orologio a mezzogiorno di oggi.
  - Ancora nel browser, una simulazione più dura: il servizio fermo a mezzogiorno di ieri. Passano accesso, archivio e blocchi del conto. Cadono solo le 12 prove dei farmaci: le banche dati d'esempio sono importate con la data vera di oggi, quindi per il servizio non sono ancora in vigore. In un giro vero non capita, perché l'orologio si ferma dopo l'importazione.
  - Una prova nuova sul cookie (`apps/api/test/cookie-sessione.test.ts`), con il suo sabotaggio.
- **Che cosa non è provato.** Un giro su GitHub che passi davvero dalla mezzanotte. Le altre prove del servizio usano ancora l'orologio vero dove non preparano dati «di oggi» da guardare dopo; se un giro a mezzanotte ne fa cadere altre, si correggono allo stesso modo.

**D204 · Riepiloghi anche alla segreteria, con il CSV.** Alla fermata dopo l'unione della #15 Simone ha scelto «C. Segreteria, anche il CSV»: la segreteria vede i riepiloghi a video e scarica il file con i nomi dei pazienti, e ogni esportazione resta nel registro degli accessi. Corregge la scelta di D201 («solo il titolare»). Scelte:

- **Dove la segreteria li vede.** Sugli archivi i cui titolari l'hanno confermata (D181, D185), come il resto del suo lavoro: permesso `reports.read` alla segreteria (matrice in `docs/ruoli-permessi.md`). Su un archivio che non l'ha confermata, o dopo una conferma tolta, no; il rifiuto resta nel registro. Il sostituto, il collega di gruppo e l'amministratore restano senza.
- **Che cosa vede.** Gli stessi riepiloghi del titolare, compreso il CSV. Nel CSV ci sono, paziente per paziente, il tipo di contatto, il tipo di ricetta, e il vaccino con la campagna. Nessun testo clinico, come per il titolare (D201).
- **Come ci arriva.** La segreteria non ha un archivio suo e la pagina «Archivio» non è sua: «Riepiloghi» è una voce del suo menu. Se gli archivi che l'hanno confermata sono più d'uno, la pagina chiede quale («Archivio»), e lo tiene nell'indirizzo insieme al periodo. Servizio: `GET /api/riepiloghi/archivi` dà gli archivi di cui chi guarda legge i riepiloghi.
- **Il registro** è quello di D201: la lettura dei conteggi una riga, l'esportazione una riga per paziente, a nome della segreteria.

Prove (permessi, servizio, interfaccia, browser con accessibilità anche su tablet) e sabotaggi.

**D205 · Variazioni AIFA sui farmaci in terapia (A7): confezione sospesa o uscita dall'anagrafica, classe, nota, piano.** Alla fermata dopo l'unione della #15 Simone ha scelto «Sia altre variazioni AIFA che registri AIFA». Requisito A7: «Un aggiornamento che tocca un farmaco in terapia (carenza, nota, classe, piano, ritiro) arriva in Da fare, con i pazienti interessati» (avvisa). Le carenze erano fatte (D202). Scelte:

- **Stato amministrativo dall'anagrafica.** Il file AIFA `confezioni_fornitura.csv` ha la colonna «STATO_AMMINISTRATIVO»: nel file scaricato il 20/11/2026, 160.067 confezioni «Autorizzata» e 33 «Sospesa»; le confezioni revocate non ci sono. Campo nuovo `adminState` (mappature 2026-11-20.1, migrazione 0038). Nel sito d'esempio c'è una riga vera di ranitidina «Sospesa», copiata senza cambiare un byte.
- **Che cosa è una variazione**, per le terapie in corso con l'AIC, alla data e con le versioni in vigore:
  - _confezione sospesa_: l'anagrafica in vigore la dà «Sospesa»;
  - _uscita dall'anagrafica_: non c'è nell'anagrafica in vigore e c'era in una versione superata. Il testo dice «non è più nell'anagrafica», mai «revocata»: l'assenza non dice il motivo (D59);
  - _classe_: la scheda della terapia ha la classe A o H; la confezione era in quell'elenco in una versione superata e non c'è più nella versione in vigore della stessa serie. Se è nell'altro elenco, il testo dice la classe nuova;
  - _nota_: la nota della scheda era quella dell'elenco DPC in una versione superata, e l'elenco in vigore ne dice un'altra, o nessuna;
  - _piano_: l'elenco DPC in vigore chiede il piano, la terapia non ne ha uno collegato e una versione superata dell'elenco non lo chiedeva.
- **Perché il confronto con la scheda e con una versione superata.** Quando si sceglie il farmaco, la scheda della terapia registra classe e nota dalla banca dati. Confrontarle con i dati in vigore dice che cosa è cambiato per quella terapia. Chiedere che il dato della scheda si ritrovi in una versione superata evita di chiamare «variazione» una scheda scritta a mano o importata da un altro programma.
- **Quanto resta.** Nessuna soglia di giorni da inventare: la voce resta finché la terapia non è aggiornata o conclusa. Per classe e nota basta scegliere di nuovo il farmaco nella scheda, che riporta i dati in vigore; per il piano, collegarlo; per la confezione sospesa o uscita, passare a un'altra confezione.
- **Dove si vede.** In Oggi, «Variazioni AIFA sui farmaci in terapia»: una voce per farmaco e variazione, con i pazienti e il collegamento alla cartella. Poi nella cartella, sotto la terapia, e nella scheda, con come si chiude. La visibilità è quella delle carenze (D202): chi legge le terapie dell'archivio; le riservate, solo chi le legge.
- **Nella ricerca dei farmaci** la confezione sospesa si dice con simbolo e parola: «Confezione sospesa secondo l'anagrafica AIFA delle confezioni». Nessuna regola nuova alla ricetta: le regole vengono dai requisiti. Se serve un avviso alla ricetta, è una domanda per la fermata.
- **Fonti.** L'anagrafica e le liste di classe di AIFA, già importate; l'elenco DPC della Regione (trascrizione). La nota AIFA non ha ancora una fonte per AIC (D202): le variazioni di nota valgono per i farmaci dell'elenco DPC.

Prove nel servizio con versioni scritte a mano, nell'interfaccia e nel browser, con 17 sabotaggi. Non provato: due versioni vere dell'anagrafica o delle liste, una dopo l'altra (le prove usano versioni scritte a mano); quanto spesso AIFA sospende o toglie le confezioni.

**D206 · Registri di monitoraggio e piani terapeutici AIFA nei dati del farmaco.** È la seconda parte della scelta di Simone alla fermata dopo l'unione della #15 («Sia altre variazioni AIFA che registri AIFA»). La fonte è la pagina AIFA «Liste dei farmaci», che `sync/` già scarica per intero: l'elenco dei registri e dei piani attivi (`Elenco_Registri_PT_attivi_19.11.2026.csv`, letto il 20/11/2026). Scelte:

- **Che cosa si importa.** L'elenco dei registri attivi. Per ogni farmaco e indicazione:
  - il tipo di monitoraggio: «Registro» 327, «Registro semplificato» 23, «Piano Terapeutico» 19, «Registro 648/96» 4, «Registro - Legge 326/2003 (fondo 5%)» 1;
  - lo stato, la patologia, l'indicazione rimborsata, la data d'inizio e l'indirizzo della scheda.

  Non si importano l'indicazione autorizzata e le colonne MEA (gli accordi di rimborso fra AIFA e le ditte): per la prescrizione conta l'indicazione rimborsata. Non si importa nemmeno l'elenco dei registri chiusi.

- **Come si collega ai farmaci: per ATC.** Il file non ha l'AIC. Il principio attivo è scritto in modi diversi da un file all'altro: «Sacubitril e Valsartan» nei registri, «VALSARTAN/SACUBITRIL» nell'anagrafica. L'ATC invece è un codice, uguale nei due file. Così il registro di un farmaco di marca vale anche per gli equivalenti con lo stesso ATC. Il testo dice «per lo stesso ATC» e nomina il farmaco del registro; decide il medico (regola 3).
- **Le righe in fondo al file.** Il file vero finisce con 33 righe vuote o quasi. Due hanno un valore spurio («Nessuno» fra le colonne MEA, «quan» nel principio attivo) e non hanno il farmaco. Una riga senza un campo obbligatorio fermerebbe il file (D61), e l'aggiornamento di ogni notte non entrerebbe mai.
  - Opzione nuova delle mappature, `saltaRigheSenza`: le righe senza il farmaco si saltano, e il rapporto le conta («2 righe saltate perché senza name»).
  - Sul file vero intero: 374 registri, nessun problema, 2 righe saltate.
- **La scheda AIFA.** L'elenco dà l'indirizzo della scheda del registro o del piano (un archivio zip).
  - Il collegamento si mostra solo se l'indirizzo è in https su aifa.gov.it o su un suo sottodominio: un file importato non può mettere nel programma un collegamento verso un altro sito.
  - Nel file vero 361 indirizzi su 374 si collegano. Gli altri 13 sono in http: 12 su www.aifa.gov.it e uno sul vecchio agenziafarmaco.gov.it. Per quelli il collegamento non c'è, ma il resto della voce sì.
  - Il collegamento si apre in una scheda nuova, senza l'indirizzo della cartella.
- **Dove si vede.** Nella ricerca dei farmaci (ricetta, terapia, banche dati), una riga informativa in blu con il simbolo: «Registri e piani AIFA per lo stesso ATC: …». Nei dati del farmaco (Banche dati), ogni registro con tipo, stato, data, patologia, indicazione rimborsata e scheda. Nessuna regola nuova alla ricetta.
- **Sito d'esempio.** Righe vere del file del 19/11/2026: i due piani di ENTRESTO (adulti e pediatrico), LEQVIO (indicazione su più righe), NEMLUVIO (ATC fra spazi) e tre righe della coda. Nell'anagrafica d'esempio c'è anche una confezione vera di ENTRESTO, dal file del 20/11/2026.

Prove: lettura e mappatura, importazione e consultazione, indirizzo della scheda, interfaccia e browser, con 12 sabotaggi. Non provato:

- lo scaricamento con `sync/` dal computer dello studio (la pagina è la stessa delle altre liste AIFA);
- le schede zip, che non sono state aperte;
- gli indirizzi in http, che non sono stati provati né trasformati in https;
- se il collegamento per ATC basta per i farmaci in associazione che hanno un ATC di gruppo.

**D207 · Connessioni inattive chiuse da Postgres: si avvisa, il servizio non si ferma.** Il giro completo delle prove del 20/11/2026, notte, ha superato tutte le 1643 prove ma è uscito con un errore non gestito: «terminating connection due to administrator command», mentre una prova cancellava il suo database.

- **Causa.** Quando il gruppo di connessioni si chiude, pg-pool lo dà per chiuso prima che le connessioni lo siano davvero. Il `DROP DATABASE … WITH (FORCE)` della prova manda allora la chiusura a una connessione ancora aperta, e il gruppo la segnala con un evento «error» che nessuno ascoltava.
- **Lo stesso nel servizio.** Se Postgres si riavvia o la rete si interrompe, le connessioni inattive ricevono lo stesso errore, e un evento «error» senza ascoltatore ferma il processo.
- **Scelta.** Il gruppo ascolta l'evento e scrive un avviso con il messaggio di Postgres, che non contiene dati dei pazienti. Le richieste dopo aprono una connessione nuova.
- **Prova.** Una connessione inattiva chiusa con `pg_terminate_backend`: si avvisa e la richiesta dopo va. Un sabotaggio toglie l'ascoltatore e la prova diventa rossa.

**D208 · Aggiornare la scheda della terapia dalla banca dati.** Con le variazioni AIFA (D205), una variazione di classe o di nota si chiudeva solo scegliendo di nuovo il farmaco nella scheda della terapia. Ora nella scheda, sotto la variazione, il medico ha il pulsante «Aggiorna dalla banca dati».

- **Che cosa fa.** Classe, nota AIFA, DPC e gruppo di equivalenza vengono dalle banche dati in vigore oggi, come quando si sceglie il farmaco. Il resto della scheda (dose, date, opzioni) non cambia, e lo storico delle modifiche conserva i valori di prima.
- **Quando no.** Non per una terapia conclusa, né senza il codice AIC, né per un farmaco che non è nelle banche dati in vigore: il servizio lo dice e non cambia nulla.
- **Chi.** Il pulsante è del medico, come «Modifica»; il servizio chiede lo stesso permesso della modifica della terapia.
- **Non è una scelta della fermata.** Qualunque sia la risposta sulla domanda delle variazioni (fine con la terapia aggiornata, pulsante «Visto» o 30 giorni), il pulsante serve, perché aggiorna la scheda.

Prove: servizio (aggiornamento, rifiuti, archivio di un altro medico), interfaccia (medico e segreteria) e quattro sabotaggi. Non provato nel browser: la prova nel browser ha un solo aggiornamento delle banche dati d'esempio, quindi nessuna variazione di classe.

**D209 · Correzioni dopo una revisione indipendente della #17.** Prima dell'unione, un agente separato ha rivisto il codice della pull request #17 e ha trovato quattro difetti veri. Sono corretti, ciascuno con prove e sabotaggi:

1. **Riepiloghi della segreteria e voci riservate.** I riepiloghi della segreteria (D204) contavano ed esportavano anche le voci che il medico ha segnato «Riservata»: note del diario, vaccinazioni e ricette con la riga di una terapia riservata. Altrove la segreteria non le vede. Ora le voci riservate contano solo per chi le legge; il titolare le ha come prima. È la regola di sempre sulle riservate, non una scelta nuova: corregge «gli stessi riepiloghi del titolare» di D204.
2. **Registri AIFA modificabili.** La tabella dei registri (migrazione 0039) non aveva le due protezioni delle altre banche dati: niente modifiche, cancellazioni o svuotamenti. Ora le ha, e una prova controlla che ogni tabella delle banche dati le abbia, comprese quelle che verranno.
3. **Variazioni AIFA più lente col passare dei mesi.** Il calcolo leggeva una riga per ogni versione superata delle banche dati e la confrontava con ogni terapia. Le versioni non si cancellano e l'anagrafica ne ha una quasi ogni giorno, quindi Oggi sarebbe diventata più lenta ogni giorno. Ora il database riassume le versioni superate in una riga per farmaco, e le righe si cercano per codice: il tempo non cresce con il numero delle versioni. Le prove e gli otto sabotaggi del calcolo sono ripetuti sul codice nuovo.
4. **Connessioni in uso.** D207 copriva solo le connessioni ferme. Una transazione in corso quando Postgres si riavvia avrebbe fermato il processo. Ora ogni connessione ha il suo ascoltatore e scrive un avviso solo.

**D210 · R22: la ricetta informa sulla confezione sospesa.** Scelta di Simone alla fermata del 20/11/2026: «Regola che informa». Prima la confezione sospesa si vedeva nella ricerca dei farmaci, nella terapia e in Oggi (D205), non nella ricetta.

- **Che cosa dice.** Sulla riga del farmaco: «confezione sospesa secondo l'anagrafica AIFA delle confezioni», con la fonte. Le parole sono quelle dell'anagrafica: niente su che cosa fare (regola 3).
- **Quando.** Quando l'anagrafica in vigore alla data della ricetta dà la confezione «Sospesa» (colonna `STATO_AMMINISTRATIVO`). «Autorizzata», nessuno stato o nessuna riga non sono una sospensione. Una confezione uscita dall'anagrafica non è «sospesa»: la regola tace, e lo dicono le variazioni sulla terapia.
- **Come.** Come la R21: informa soltanto, non ferma l'invio e non chiede un motivo. Vale per ogni ricetta con il farmaco, anche bianca, perché lo stato della confezione non dipende dal SSN.
- **Versione.** Versione nuova delle regole, 2026-11-20.1, in vigore dal 20/11/2026. Le ricette controllate con le versioni di prima restano com'erano.

Prove: regole (`packages/rules/test/regole.test.ts`), servizio con la ranitidina «Sospesa» del sito d'esempio accanto all'amlodipina «Autorizzata» (`apps/api/test/banche-dati.test.ts`), interfaccia (`apps/web/test/regole-informative.test.tsx`), con 10 sabotaggi. Non provato: nel browser, perché la ricetta mostra i problemi delle regole tutti allo stesso modo; un'anagrafica vera con una confezione che passa da «Autorizzata» a «Sospesa».

**D211 · OCR-A per l'NRE e il codice fiscale in chiaro del promemoria.** Il DM 2/11/2011, allegato 2, chiede l'OCR-A per il testo in chiaro; da D97 era in Courier, «da completare con un carattere OCR-A di licenza compatibile». Non dipende né dalla Regione né da CSI, quindi si chiude ora («chiudi ciò che puoi chiudere»).

- **Il carattere.** `OCRA.ttf` di John Sauter (progetto «ocr-a-font»), dal pacchetto Debian `fonts-ocr-a` 1.0-10, copiato senza cambiarlo. Secondo le note dell'autore segue ANSI X3.17-1977. Licenza: pubblico dominio, secondo il file `copyright` del pacchetto. Fonte, impronta e condizioni sono in `apps/api/caratteri/ocr-a/` e in `docs/provenienze.md`.
- **Come si usa.** Il servizio lo incorpora nel PDF del promemoria, completo e «solo NRE», solo con i caratteri usati, sotto i due codici a barre (NRE e codice fiscale), a 10 punti come prima. Niente si scarica da fuori (regola 8). Per incorporarlo serve `@pdf-lib/fontkit` (MIT). Le ristampe restano identiche byte per byte.
- **Non verificato.** La corrispondenza con la forma chiesta dal decreto («OCR-A, ECMA, tipo 1») e la lettura con un lettore ottico: servono una stampa vera e la verifica in farmacia. Le posizioni sulla pagina restano quelle di oggi, in attesa delle specifiche di stampa del 1/3/2016 (D97).

Prove: il PDF incorpora l'OCR-A e non più il Courier (`apps/api/test/promemoria.test.ts`); il file ha l'impronta registrata e tutti i caratteri dell'NRE e del codice fiscale (`apps/api/test/carattere-ocr-a.test.ts`); due sabotaggi. Guardato a vista su un promemoria con dati inventati.

**D212 · Risposte della fermata dopo l'unione della #17.** Via alla #18, unita. Per le PPIP Simone ha risposto: «Ok adesso ma predisponiamo il tutto in modo che venga aggiornato dopo che regione e asl ci dicono come procedere». Interpretata così:

- **Elenco delle prestazioni come dato con versione e data di efficacia**, come le altre banche dati: l'allegato 6 dell'ACN in vigore, l'AIR del Piemonte e, quando l'ASL lo dirà, l'accordo aziendale. Un accordo nuovo è un file nuovo da importare, senza cambiare il codice.
- **Riepilogo del mese costruito dai dati registrati**, con un'esportazione il cui formato è anch'esso un dato. Quando Regione e ASL diranno come vogliono il riepilogo, si aggiunge il loro formato.
- **Invio predisposto**: un'interfaccia con un simulatore, come per SAR, Sistema TS e AURA. Il collegamento vero (portale regionale o strumento dell'ASL) si scrive quando arrivano le specifiche.

Allegati 2 e 3 del DPCM LEA: li manda Simone. Dicitura del tipo di accesso: «Lasciamo dicitura sistema ts»; vale quella del Sistema TS, già nel programma (D79), e il documento vivo dei requisiti non si tocca.

**D213 · Prestazioni aggiuntive: come sono costruite (D212).** Le scelte di dettaglio. Dove gli atti tacciono, la scelta è fatta qui e lo dice. Documento: `docs/ppip.md`.

- **Catalogo per giorno.** Vale il catalogo del giorno dell'esecuzione, con tutte le serie in vigore insieme: ACN, AIR e, quando ci sarà, l'accordo aziendale. Se lo stesso codice è in due serie, vale quella con la data di efficacia più recente: un accordo aziendale che cambia un compenso vale dalla sua data, e il passato resta com'era. Ogni prestazione registrata porta voce, compenso e versione della banca dati del suo giorno.
- **Codici scelti qui.** Lettera della sezione più numero della voce dell'allegato (A1–A12, B1–B4); `AIR35.4` per la trasfusione dell'AIR. Al posto degli asterischi c'è il testo delle note.
- **Controlli solo formali (regola 3).** La voce dev'essere nel catalogo di quel giorno; per la sezione B servono gli estremi dell'autorizzazione (comma 5); la data non può essere futura né dopo il decesso; luogo in studio o a domicilio (comma 2). La quantità va da 1 a 99: è un limite di formato, come D93, perché l'allegato non ne pone. Le condizioni di una voce (ADI, frigorifero, impianti fissi, autorizzazione complessiva delle vaccinazioni) non si controllano: le note della voce le ricordano.
- **Chi fa che cosa.** Registrano e annullano i medici con accesso all'archivio e la segreteria confermata (D185). La distinta la manda solo il titolare (`ppip.send`), come la firma. Restano nel registro degli accessi, paziente per paziente, le letture e le registrazioni, gli annullamenti, la distinta, il CSV e gli invii.
- **Niente si cancella.** Una prestazione si annulla con un motivo finché non è partita; dopo, la correzione si chiede all'ASL. Gli invii restano come sono partiti, con il contenuto mandato.
- **Distinta del mese.** Contiene le prestazioni non annullate dei pazienti dell'archivio. Scade il 15 del mese dopo (comma 4) e si manda dal primo giorno del mese dopo. Partono solo le prestazioni non ancora inviate; un invio non accolto, o un'ASL non raggiungibile, le lascia da inviare. L'indirizzo è quello di residenza, come sul promemoria. Il totale resta vuoto se una voce non ha il compenso.
- **CSV.** Il formato è un dato, in `apps/api/distinte/ppip-formati.json`. Oggi c'è il formato con i campi del comma 4, più codice, prestazione, quantità, luogo, autorizzazione e compenso. Il formato dell'ASL si aggiunge lì.
- **Invio.** C'è l'interfaccia `AdditionalServicesPortal` con il simulatore. In produzione, con il simulatore, l'invio è spento e resta il CSV.
- **Trascrizioni vere da controllare.** Hanno `controllato_da` vuoto, quindi non si usano finché una seconda persona non le confronta con gli atti (A8, D159). Chi le controlla è una domanda per la fermata.
- **Testi fedeli agli atti.** Per le prestazioni aggiuntive, l'AIR 2024 nomina il portale regionale solo fra i compiti dei medici ad attività oraria (art. 30, comma 1). Altrove rimanda a uno strumento su supporto digitale dell'ASL, «come previsto per le prestazioni di cui all'Allegato 6» (art. 36, comma 6, sulle visite occasionali). L'interfaccia dice soltanto questo.

Prove:

- servizio, `apps/api/test/ppip.test.ts` (13). Comprende un accordo aziendale inventato che cambia un compenso da una data;
- interfaccia, `apps/web/test/ppip.test.tsx` (4);
- browser, «prestazioni aggiuntive (D212)» in `apps/api/test/e2e/interfaccia.test.ts`.

31 sabotaggi, uno anche nel browser. Non provato: invio vero, formato dell'ASL, modulo regionale delle prestazioni multiple, controllo della trascrizione da parte di una seconda persona.

**D214 · Logo su fondo scuro: icona gialla con il segno blu scuro.** Domanda di Simone del 20/11/2026: il logo giallo si leggerebbe? Il giallo dell'evidenziatore (`#FFE45C`) dà questi contrasti:

- sul bianco, circa 1,3:1, quindi non si legge, e sulla carta sparisce;
- sul blu notte di SCRIPT, circa 14:1;
- come fondo, sotto il blu scuro, circa 10:1.

Proposta: il giallo come fondo di un'icona, con il segno blu scuro sopra; sul chiaro resta il segno blu. Simone: «ok, allora icona gialla col segno blu scuro per le versioni su fondo scuro».

- **Su fondo scuro** il segno è un quadratino giallo `#FFE45C` (angoli arrotondati) con al centro il segno nell'ombra di SCRIPT (`#1B237A`), che occupa tre quarti del lato. È la regola del giallo della palette (D69): solo come fondo, con sopra il blu scuro. Nella versione con il nome, il nome resta bianco.
- **Allineamento** (verifica chiesta da Simone). Il segno era centrato come ingombro (6,6 unità di margine su 32 da ogni lato), ma sembrava basso: il corpo della cartella pesa in basso e la punta è sottile. Il baricentro del tratto stava 1,76 unità sotto il centro, misurato su un disegno a 1024 px; di lato solo 0,3 unità, cioè centrato. Il segno ora sale di 0,9 unità, metà dello scarto (`productMark.onDark.raise`): sembra al centro, e la punta resta lontana dal bordo. Confrontati a vista quattro spostamenti (0; 0,9; 1,3; 1,76) a 16, 32, 64 e 128 px: con tutto lo scarto il segno sembra alto.
- **Su fondo chiaro** non cambia niente: il segno resta nella luce di SCRIPT (`#4D6BFE`), anche nell'interfaccia, che ha solo il tema chiaro (D11).
- **Favicon**: nel tema chiaro del browser resta il segno blu; nel tema scuro diventa l'icona gialla (`prefers-color-scheme` dentro l'SVG). Chrome, Edge e Firefox la seguono; Safari non mostra le favicon SVG nelle schede.
- **File**: `segno-su-scuro.svg`, `con-nome-su-scuro.svg` e la tavola `tavola-su-scuro.svg` in `packages/brand/assets/logo/`, generati da `pnpm --filter @mmg/brand logo:proposte` con i valori di `productMark.onDark` (`packages/brand/mark.ts`). Le proposte della prima fermata restano com'erano, come traccia.

Prove (`packages/brand/test/logo-scelto.test.ts`):

- i file su scuro hanno l'icona gialla e il segno blu scuro;
- il segno sul giallo e il giallo sul fondo scuro superano 7:1;
- nell'icona il segno è centrato di lato e alzato di `raise`, con la punta ad almeno tre quarti del margine di lato;
- la favicon cambia nel tema scuro.

Sei sabotaggi. Guardato a vista nei due temi a 16, 32 e 64 px. Non provato: l'icona su un tablet vero, e le favicon in Safari.

**D215 · Risposte della fermata dopo l'unione della #18.** Via alla #19, unita. Il controllo delle 17 voci trascritte delle PPIP e il modo in cui la Dr.ssa Rocca manda oggi la distinta si fanno alla fine, con le altre verifiche (`docs/avanzamento.md`, «Che cosa resta aperto», B2). Fino al controllo, il catalogo vero delle PPIP resta spento (A8). Il resto aspetta i file di Simone (allegati 2 e 3 dei LEA) e le risposte di Regione, ASL e CSI.

**D216 · Modifiche del 2026 ai LEA, verificate sulla Gazzetta (D124).** I due decreti sono nella GU n. 227 del 30/9/2026, serie generale, che si scarica da gazzettaufficiale.it: il DPCM 7 agosto 2026 alle pagine 20–22, il DM 3 agosto 2026 alle pagine 43–47. Entrambi entrano in vigore il trentesimo giorno dopo la pubblicazione, cioè il 30/10/2026. La Gazzetta pubblica gli articoli; gli allegati sono sulla pagina LEA del Ministero (avvertenza in fondo a ciascun decreto), che da qui risponde con un controllo anti-robot.

Che cosa cambiano, secondo gli articoli dei decreti:

- **DPCM 7/8/2026**: allegato 1 (screening), allegati 4 e 4D (nomenclatore e note), allegato 5 (protesica, elenchi 1 e 2B), allegato 8 (malattie croniche: condizioni nuove, tabella di corrispondenza, prestazioni; allegato D, fogli D–D4) e allegato 10B (gravidanza).
- **DM 3/8/2026**: gli articoli 11, 14, 17, 18, 27, 33, 35 e 38 del DPCM (con il suo allegato 1); l'allegato 2 «Ausili monouso» (allegato M, fogli M1–M4); l'allegato 11 sui dispositivi medici monouso e l'allegato 12 sulla protesica (allegato V); gli allegati 1, 4 e 4D, 5, 7 (malattie rare, allegato R, fogli R1–R6), 8 (allegato D, fogli D1–D4) e 10B; sostituisce gli allegati 6A e 9.

Che cosa vuol dire per il programma:

- **Presidi** (D121–D123): l'art. 11 (dispositivi medici monouso), l'allegato 2 e l'art. 14 (prodotti dietetici) cambiano; l'art. 13 (presidi per diabetici e malattie rare) e l'allegato 3 no. Le categorie restano: citano articoli e allegati, non il loro testo. Quando Simone manda l'allegato 2 aggiornato (o l'allegato M), l'allegato 11 e l'allegato 1 del DM, si trascrivono come gli allegati 7 e 8. L'allegato 3 si trascrive dalla Gazzetta del 2017 (D217).
- **Esenzioni**: le trascrizioni degli allegati 7 e 8 vengono dai PDF della pagina del Ministero (versione del 29/9/2026) e valgono dal 30/10/2026. I fogli R e D dei decreti servono a controllare che quei PDF abbiano già le modifiche.
- **Nomenclatore**: nelle ricette vale il catalogo regionale, che la Regione aggiorna con le sue determinazioni (dal 30/10/2026 la D.D. 710/2026, D159). Qui non cambia niente.

Non verificato: il testo degli allegati dei due decreti.

**D217 · Promemoria secondo le specifiche di stampa del Sistema TS (28/02/2024).** Trovate sul portale del Sistema TS il 20/11/2026: «Specifiche tecniche per la stampa del promemoria della ricetta dematerializzata (D.M. 2 novembre 2011)», versione 28/02/2024, 22 pagine. È il documento che D97 non aveva trovato; la versione del 1/3/2016 è superata. Il modello vale in tutta Italia, sostituisce quello dell'allegato tecnico del DM e i modelli regionali.

Che cosa cambia nel promemoria:

- **Mezzo foglio A4.** La pagina resta A4 e il promemoria ne occupa la metà alta (148,5 mm). Stampato al 100%, i codici a barre restano delle misure giuste; una pagina di mezzo A4 molte stampanti la ingrandirebbero.
- **Campi e diciture del facsimile nr. 0**, con i loro numeri:
  - intestazione e riquadro della Regione (1), NRE (2), assistito (3–9), esenzione e altri dati della ricetta (10–16);
  - area delle prescrizioni (17–20), quesito (21), totale, tipo ricetta, data e medico (22–27);
  - dicitura «Rilasciato ai sensi dell'art.11, comma 16 del DL 31 mag 2010,n.78 e dell'art.1, comma 4 del DM 2 nov 2011», frase regionale (28).
- **NRE in due codici a barre separati**, i primi 5 caratteri (Regione e raggruppamento del lotto) e il resto. Le barre sono alte 8 mm, e sotto c'è il valore tra asterischi in OCR-A (D211); lo stesso vale per il codice fiscale.
- **Modulo del codice a barre di 0,254 mm**, prima 0,339. Il codice fiscale deve stare nello spazio del modello accanto al nome, e così resta sopra il minimo di 0,240 mm del DM.
- **Diciture delle specifiche**: dati oscurati, «SUGG» e «RICOV», priorità in parole, «PRIMO ACCESSO» e «ALTRA TIPOLOGIA DI ACCESSO», «PRESCRIZIONE VALIDA 180 GIORNI AI FINI DELLA PRENOTAZIONE», «---» per la nota non compilata, «Assist. SSN».
- **Area delle prescrizioni fissa.** È grande come nel facsimile nr. 0, si disegnano solo le righe usate e i campi dal 21 non si spostano. Se le righe non ci stanno, il carattere scende fino a 6 punti.
- **Farmaci.** Prima il gruppo di equivalenza, con codice e denominazione: principio attivo e confezione di riferimento della lista di trasparenza AIFA in vigore alla data. Poi l'AIC con il nome. Infine «NON SOSTITUIBILE - motivazione».
- **Specialistica**: «codice nomenclatore (codice catalogo) – descrizione», con i codici proprio come sono partiti (D154).
- **Farmaci in DPC.** La frase arriva con il messaggio 0196 della ricevuta e si stampa sotto l'ultima prescrizione, centrata. L'interfaccia delle integrazioni porta ora i messaggi della ricevuta; il simulatore li dà solo nelle prove.

Scelte, dove le specifiche tacciono o il programma non ha il dato:

- **Tipologia S o H (campo 14)**: una per ricetta, e c'è solo se tutte le prescrizioni la hanno uguale. Prima si stampava per riga.
- **Piemonte** (SIRPE, «Cartelle cliniche MMG e PLS», 4.4.3): nel campo 27 il codice regionale davanti al nome. Da verificare al collaudo, perché le specifiche nazionali vogliono lo stesso modello in tutta Italia.
- **Validità di 180 giorni**: è il valore delle specifiche. Un valore minore comunicato dal Piemonte non è noto (A1).
- **Campi vuoti**, come vogliono le specifiche quando il dato manca:
  - disposizioni regionali (13), «Altro» (15), frase regionale (28);
  - ambulatorio di erogazione, televisita, note e numero di sedute (18A);
  - note del DM 9/12/2015 (20, che stampa «---»);
  - codice ICD-9-CM nel quesito (21): il programma scrive il quesito come testo.
- **Tipo ricetta (23).** Il messaggio di invio porta solo ricette di assistiti del SSN, quindi si stampa «Assist. SSN». Gli altri tipi (UE, EE, ST, NA…) sono da completare con l'adattatore vero. Per gli assicurati esteri il promemoria stampa istituzione e tessera, con le etichette del facsimile nr. 4.
- **Foglio «solo NRE»**: stesse misure e stessi codici a barre, con data, medico, codice di autenticazione e dicitura.

Ristampe: i dati del promemoria hanno una versione. Quelli fissati prima (versione 1) si ristampano con il modello di prima, uguali byte per byte; una prova ne controlla l'impronta. I nuovi sono della versione 2.

Prove (`apps/api/test/promemoria-modello.test.ts`, `apps/api/test/promemoria.test.ts`):

- versione 1 identica;
- NRE in due parti con gli asterischi;
- misure delle barre;
- tutto nella metà alta e campi dal 21 fermi;
- diciture uguali al testo delle specifiche;
- gruppo di equivalenza, AIC, non sostituibile e frase DPC;
- codici e righe della specialistica;
- SUGG.

28 sabotaggi. Guardati a vista quattro promemoria con dati inventati: farmaci, specialistica con otto righe lunghe, dati oscurati con assicurato estero, solo NRE. I tre codici a barre letti con un lettore indipendente (ZXing, solo per la prova, fuori dal repository) a 300 e 600 punti per pollice. Non provato: la stampa vera e la lettura in farmacia.

**D218 · Nomenclatore dei presidi: l'allegato 3 del DPCM LEA come banca dati.** D123 aveva lasciato «da completare» i codici del nomenclatore dei presidi (allegati 2 e 3). Simone doveva mandare i due allegati dalla pagina del Ministero, che da qui non si legge. La Gazzetta del 2026 dice però che i decreti di agosto non toccano né l'art. 13 né l'allegato 3 (D216). Quindi l'allegato 3 si prende dalla Gazzetta del 2017, che da qui si scarica: supplemento ordinario n. 15 alla GU n. 65 del 18/3/2017, pagine 52 e 53.

- **Tipo di banca dati nuovo**, `presidi`, con tabella `ref_supply` (migrazione 0041, non si modifica e non si svuota). Una voce è un presidio con il suo codice, oppure una delle malattie rare che danno diritto ai presidi dell'allegato. Ogni voce ha il titolo del suo gruppo e il numero dell'allegato. L'allegato 2 (ausili monouso, con le modifiche del DM 3/8/2026) entrerà come serie dello stesso tipo.
- **La trascrizione** (`lea/allegato-3-presidi`): 18 presidi in 10 gruppi e 12 malattie rare, in vigore dal 19/3/2017, il giorno dopo la Gazzetta. Testo e codici come stampati. Controllata così:
  - ogni cella si ritrova nel testo del PDF;
  - ogni codice sta sulla riga della sua descrizione;
  - le due pagine sono state guardate come immagine.

  Resta **da controllare** da una persona, e fino ad allora non si usa (A8).

- **Nel programma**: nella prescrizione dei presidi per diabetici si sceglie la voce dal nomenclatore in vigore, e prodotto e codice si riempiono da soli. Si può sempre scrivere a mano, come prima. Sotto la scelta c'è l'elenco delle malattie rare dell'art. 13, solo come informazione: il diritto lo accertano le Regioni (art. 13, comma 2), e il programma non lo controlla.
- **Le categorie dicono il loro allegato**: per diabetici il 3, monouso il 2. Una categoria senza nomenclatore trascritto resta a testo libero.
- **Rotta** `GET /api/presidi/nomenclatore`: dati pubblici, come le categorie. Se una voce è in due serie, vale la più recente.

Prove:

- trascrizione (`packages/reference/test/lea.test.ts`, 4);
- servizio, con tre serie inventate: una vecchia, una più recente e una di domani (`apps/api/test/seguito-presidi.test.ts`);
- interfaccia (`apps/web/test/presidi.test.tsx`, 3).

15 sabotaggi. Non provato: nel browser e nelle schermate, perché i dati dimostrativi non hanno il nomenclatore.

**D219 · Risposte della fermata dopo l'unione della #19.** Via alla #20, unita. Nel campo 27 del promemoria resta il codice regionale davanti al nome (D217), da confermare al collaudo con il CSI. Per aprire il Fascicolo dalla cartella Simone ha risposto: «predisponilo subito ma poi chiediamo al CSI». Si costruisce con un simulatore sul modulo regionale del 2019 (D220); se valga ancora con l'autenticazione forte è una domanda per il CSI (`docs/avanzamento.md`, «Che cosa resta aperto», A4).

**D220 · Aprire il Fascicolo regionale dalla cartella.** Risposta di Simone alla fermata dopo l'unione della #19 (D219): «predisponilo subito ma poi chiediamo al CSI». Fonte: CSI Piemonte, «Modulo regionale di accesso semplificato dalle CCE – Specifiche di integrazione dei servizi di accesso», V03, settembre 2019 (`docs/fse.md`).

- **Come funziona, dalle specifiche.** La cartella chiama il servizio `getAuthentication` con:
  - le credenziali RUPAR del medico;
  - il ruolo (MMG) e l'applicazione (DMAWA);
  - l'IP della postazione e il codice fiscale del paziente.

  Il servizio controlla le credenziali e chiede al Fascicolo se il paziente c'è e se ha dato il consenso alla consultazione. Se va bene dà un token, e la cartella apre la pagina regionale con quel token. Il token vale una volta, e solo dall'IP dichiarato.

- **Nel programma**: nella cartella, per i medici, «Fascicolo regionale». La pagina ha il filtro dei documenti delle specifiche (TIPO_DOCUMENTO, 16 tipi, scritti come una frase) e il pulsante «Apri il Fascicolo». La scheda nuova si prepara al clic, staccata dalla cartella (`opener` nullo), poi riceve l'indirizzo. Se il browser la blocca, resta un collegamento che vale una volta.
- **Chi lo apre**: il medico sul suo archivio e il sostituto su quelli autorizzati (permesso `fse.consult`), ognuno con le sue credenziali RUPAR. Segreteria e amministratore no. Ogni richiesta resta nel registro degli accessi alla cartella (`apertura_fascicolo_regionale`).
- **Errori**: i codici delle specifiche arrivano al medico con le loro parole. Quando la Regione rifiuta le credenziali (AUTH_ER_501), il rifiuto si annota come per gli invii (D102) e la pagina porta a «Credenziali dei servizi».
- **Simulatore** (regola 7). Tiene i token in memoria, monouso e legati all'IP, e mostra una pagina del programma al posto di quella regionale. La pagina della cartella dice che il collegamento è simulato. In produzione, con il simulatore, l'apertura è spenta.
- **Secondo fattore**: il modulo del 2019 chiede utente, password e PIN RUPAR, senza secondo fattore. Con l'autenticazione forte di oggi (D102, D109) è la domanda per il CSI (A4): se il modulo vale ancora, e con quali credenziali.

Prove: `packages/integrations/test/fascicolo-regionale.test.ts` (5), `apps/api/test/fascicolo-regionale.test.ts` (8), `apps/web/test/fascicolo-regionale.test.tsx` (7), e la prova nel browser. Nel browser si controllano accessibilità, bersagli di 44 px e tablet; la scheda nuova con la pagina simulata, staccata dalla cartella; il token già usato, rifiutato. 14 sabotaggi. Non provato: il servizio vero del CSI e la pagina regionale vera.

**D221 · Dimostrazione nel browser.** Richiesta di Simone del 20/11/2026: «per iniziare a testare il programma mi restituisci un artifact?». Un artifact è una pagina su claude.ai, senza servizio e senza database. Per provare il programma vero e non un'imitazione, gira tutto nel browser (pacchetto `apps/demo`):

- **Interfaccia** di `apps/web` senza modifiche; **servizio** di `apps/api` in un Web Worker, con `buildApp` e i simulatori di sempre (regola 7).
- **Database**: PGlite, cioè Postgres compilato in WebAssembly (licenze Apache-2.0 e PostgreSQL, permissive). Le 43 migrazioni e le banche dati d'esempio di `sync/` si preparano in Node durante la costruzione. I dati dimostrativi si creano nel browser all'avvio, con le date di quel giorno: `seedDemo` (`apps/api/src/db/demo-seed.ts`), separato da `pnpm db:seed` senza cambiarlo.
- **Moduli di Node che il browser non ha**: sostituti in `apps/demo/src/worker/shims`. Crypto con @noble/hashes e @noble/ciphers (MIT); RSA dei certificati di prova del Fascicolo con i BigInt e una scorta di chiavi nuove a ogni costruzione; un disco in memoria con i file che il servizio legge; un server HTTP finto che passa le richieste al gestore di Fastify.
- **Limiti della cornice**: dentro un artifact non si aprono schede, non si scarica e non si stampa. PDF e file si aprono in un visore della pagina (pdf.js, Apache-2.0) con la filigrana «DIMOSTRAZIONE – DOCUMENTO NON VALIDO»: i numeri sono inventati ma i moduli somigliano a quelli veri. Le pagine dei simulatori di SPID e CIE si aprono nel visore; il ritorno al programma fa ripartire l'interfaccia, come farebbe il ricaricamento della pagina.
- **Riquadro della dimostrazione**: utenti, password unica `dimostrazione` (non è un segreto: la mostra la pagina), codice del secondo fattore di chi sta entrando, ripartenza da capo.
- Nessun dato esce dal browser; ricaricando la pagina si riparte da capo.

`apps/demo` è uno strumento di prova, non parte del prodotto: le sue dipendenze sono di sviluppo (la prova delle licenze guarda quelle di produzione). Pagina di 1,9 MB e file accanto per circa 25 MB. Quando il programma cambia si ricostruisce (`pnpm --filter @mmg/demo build`) e si ripubblica sullo stesso indirizzo.

**D222 · Promemoria su carta A5 per difetto.** Richiesta di Simone del 20/11/2026: «le ricette dematerializzate (al netto di alcune tipologie) vengono stampate di solito su carta A5 o sbaglio? direi di predisporre pdf di stampa direttamente su A5 per evitare margini di carta bianca inutili». Le specifiche del 28/02/2024 vogliono il promemoria grande metà foglio A4 (D217): è un A5 orizzontale, 210 × 148 mm.

- **Per difetto, A5 orizzontale.** Il promemoria completo e il foglio «solo NRE» escono su una pagina A5 orizzontale. Misure e campi sono quelli di D217, alle stesse distanze dal bordo alto e da quello sinistro.
- **A4 resta una scelta**, per le stampanti senza cassetto A5: in Strumenti › Stampa, per lo studio o per una postazione. Il promemoria sta allora nella metà alta della pagina, come prima.
- **Chi decide la carta**: le preferenze di stampa (D180), nell'ordine postazione, studio, A5. Vale anche per l'email al paziente: l'allegato ha la carta della postazione di chi lo invia.
- **Supera il punto «Mezzo foglio A4» di D217.** Lì la pagina restava A4 perché molte stampanti, con l'A4 nel cassetto, ingrandiscono una pagina più piccola. Il rischio resta per chi stampa l'A5 su carta A4 con «adatta alla pagina»: i codici a barre escono 1,41 volte più grandi delle misure del decreto. Per questo c'è la scelta A4, e il PDF si stampa al 100% («dimensioni effettive»).
- **Margini sull'A5**: 8 mm a sinistra e a destra. La base della prima riga è a 7 mm dal bordo alto, quella della dicitura finale a 141,2 mm, cioè 6,8 mm sopra il bordo basso. La frase regionale (campo 28) avrebbe la base a 144,8 mm, 3,2 mm sopra il bordo basso, dentro la striscia che molte stampanti non stampano. Oggi è sempre vuota (D217): se il Piemonte la chiederà, va guardata su carta.
- **Che cosa non cambia**:
  - i promemoria fissati prima del 20/11/2026 (versione 1) si ristampano su A4, uguali byte per byte;
  - il promemoria della ricetta bianca elettronica è il PDF del Sistema TS, consegnato com'è (D93);
  - il certificato INPS resta A4, sui fac-simile del DM 26/2/2010;
  - i certificati dai modelli avevano già la scelta tra A4 e A5;
  - la ricetta rossa non ha ancora il suo modulo di stampa («da completare»): si stampa sul modulo ufficiale, con la sua misura.
- **Nel pannello del promemoria**, sotto i pulsanti: la carta che vale alla postazione e «Stampa al 100% («dimensioni effettive»), senza adattare alla pagina».
- **Una sola fonte per la carta predefinita**: il tipo di documento `promemoria` in `packages/domain/src/printing.ts`. Il PDF (`apps/api/src/reminders/pdf.ts`) la legge da lì.

Prove:

- `apps/api/test/promemoria-modello.test.ts`: pagina A5 per difetto con tutte le scritte dentro; su A4 le stesse scritte alle stesse distanze dall'alto, nella metà alta; la versione 1 sempre su A4;
- `apps/api/test/promemoria.test.ts`: dal servizio A5, poi A4 quando lo studio sceglie A4, anche per l'allegato dell'email, poi di nuovo A5;
- `packages/domain/test/printing.test.ts` e `apps/api/test/stampa.test.ts`: per il promemoria si sceglie A5 o A4, mai altro;
- `apps/web/test/stampa.test.tsx`: il pannello del promemoria dice la carta che vale alla postazione e di stampare al 100% («dimensioni effettive»).

6 sabotaggi. Non provato: la stampa vera su A5 e su A4 con stampanti diverse, e la lettura dei codici in farmacia.

**D223 · Risposte della fermata dopo l'unione della #20.** Via alla #21, unita con le verifiche su GitHub verdi. Per la conferma del CSI sul modulo di accesso al Fascicolo del 2019 Simone ha risposto «Rimandiamo»: resta in «Che cosa resta aperto» (A4), e il programma usa il simulatore, spento in produzione (D220). Mentre si aspettano i file dei LEA e le risposte di Regione, ASL e CSI: «Dimostrazione completa». Nell'artifact (D221) si rende provabile tutto il programma, compresi certificati, importazione, strumenti e AURA, con prove automatiche della dimostrazione anche su WebKit (Safari) e Firefox.

**D224 · Dimostrazione completa.** Risposta di Simone alla fermata (D223): nella dimostrazione (D221) si prova tutto il programma, con prove automatiche anche su Safari e Firefox.

- **AURA simulata con i pazienti dimostrativi** (`apps/demo/src/worker/aura.ts`):
  - all'avvio i pazienti si iscrivono nel simulatore e si collegano;
  - poi arrivano le variazioni, che si vedono in «Oggi»: un'esenzione 013 per un paziente diabetico, un'ASL diversa e un decesso da confermare, una scelta cessata che fa revocato il paziente, un nuovo assistito da registrare;
  - il riquadro della dimostrazione dice chi sono;
  - non c'è il cambio di medico dentro lo studio (D200): lo studio dimostrativo ha un solo titolare.
- **Conferme e stampa nella cornice** (`apps/demo/src/dialogs.ts`). Nell'artifact il browser non apre le sue finestre: `window.confirm` risponde subito «no» e `window.print` non fa nulla.
  - Nella cornice la domanda compare subito in un riquadro della pagina, senza provare la finestra del browser. Safari, che non la apre, segnala il tentativo come errore della pagina: lo ha trovato la prima prova su WebKit. Con «Conferma» il clic si ripete e passa.
  - Nella cornice la stampa mostra un avviso, senza chiamare la stampa del browser.
  - Fuori dalla cornice le finestre del browser funzionano come sempre. Se una conferma risponde «no» prima che una persona possa leggere la domanda, la finestra era bloccata: la domanda passa nel riquadro.
- **Una sessione sola con il database** (`apps/demo/src/worker/database.ts`). PGlite ha una sola sessione: mentre una transazione è aperta, ogni altra query aspetta che finisca. Il servizio è scritto per Postgres, con più connessioni, e in qualche punto usa `db` dentro una transazione. «Registra» un nuovo assistito da AURA, per esempio, crea il paziente e cerca il comune con `db`: nella dimostrazione tutto si fermava.
  - Ora ciò che arriva mentre una transazione è aperta entra in quella transazione, e le transazioni dentro diventano punti di salvataggio.
  - Perché sia giusto, le richieste dell'interfaccia passano una alla volta.
  - Le variazioni di AURA dell'avvio si applicano con due giri in fila, prima che il servizio ascolti. Il nuovo assistito arriva dopo, con una notifica sola.
- **Prove della dimostrazione costruita** (`apps/demo/prove/dimostrazione.e2e.ts`, `pnpm --filter @mmg/demo test:browser`).
  - La pagina gira dentro un iframe con la sandbox dell'artifact: niente finestre del browser, niente schede nuove, niente download.
  - 15 prove: avvio, accesso con il codice del riquadro, AURA, ricetta con SPID simulato e promemoria su A5, certificato, ricetta dalla banca dati, voci cliniche e Profilo sanitario firmato, specialistica e seguito con il referto, prestazioni aggiuntive, ripetizione della segreteria, Fascicolo regionale, stampa, riepiloghi in CSV, importazione, strumenti con la conferma nella pagina.
  - Accessibilità (axe) e bersagli di 44 px del riquadro, del visore e della conferma. In tutto il giro nessun errore della pagina né del servizio, e nessun messaggio d'errore nella console, nemmeno quelli del browser sulle finestre bloccate.
  - Nella CI c'è una parte apposta, «Dimostrazione con …», che costruisce e prova con Chromium, WebKit e Firefox.
  - Restano fuori da `pnpm test`, perché vogliono la dimostrazione costruita.

Non provati nella dimostrazione: AFT (servono due studi), esportazione completa (un archivio che il visore non apre), «Aggiorna adesso» delle banche dati (nel browser non c'è `sync/`), cambio di medico dentro lo studio. La dimostrazione dentro la cornice vera di claude.ai e sul tablet resta da provare a mano.

**D225 · Risposte della fermata dopo l'unione della #21.** Via alla #22, unita con le verifiche su GitHub verdi. Dopo l'unione Simone ha scelto «Sia punto 1 che 2».

1. **Transazioni del servizio.** «Registra» un nuovo assistito da AURA crea il paziente fuori dalla transazione della registrazione. Lo ha mostrato la dimostrazione, dove PGlite ha una sola sessione (D224). Si porta dentro, e un controllo nelle prove cerca nel servizio gli altri punti che usano il database fuori dalla transazione aperta.
2. **AFT e cambio di medico nella dimostrazione.** Un secondo studio e un secondo medico titolare, per provare la condivisione nell'AFT (D161) e il cambio di medico dentro lo studio (D200).

**D226 · Una transazione sola per «Registra», e il controllo delle transazioni nelle prove.** Primo punto della risposta di Simone alla fermata (D225).

- **«Registra» un nuovo assistito da AURA** (`apps/api/src/http/aura-routes.ts`): il paziente e l'assistito «registrato» entrano insieme o per niente. Prima il paziente nasceva in una transazione sua: se l'ultimo passo non riusciva, il paziente restava e l'assistito risultava ancora «da registrare».
  - La creazione del paziente lavora nella transazione di chi chiama (`createPatientIn`). «Nuovo paziente» apre la sua, come prima.
  - I rifiuti escono con la loro riga del registro (`Refusal`) e si scrivono dopo il ritorno indietro (`settleRefusal`): permesso negato, archivio chiuso, codice fiscale già registrato. Dentro la transazione la riga tornerebbe indietro. Scritta con un'altra connessione, aspetterebbe la fine della transazione se questa ha già scritto nel registro: la catena delle righe tiene un blocco fino alla fine (migrazione 0002).
  - Il comune di nascita si cerca prima della transazione. Se intanto AURA cambia il codice fiscale, la risposta è 409: «AURA ha cambiato il codice fiscale: ricarica la pagina».
- **Controllo delle transazioni** in ogni prova del servizio (`apps/api/test/helpers/transaction-guard.ts`). Se il servizio chiama il database (`db`) mentre una transazione è aperta, la prova fallisce e dice il punto del codice e dove si è aperta la transazione.
  - Le uscite volute vanno in `ALLOWED`, con il motivo: oggi nessuna.
  - Con `CONTROLLO_TRANSAZIONI=annota` le annotazioni si scrivono in un file (`CONTROLLO_TRANSAZIONI_FILE`), senza far fallire.
  - Sulle 807 prove del servizio di allora trovava solo «Registra».
  - Una lettura dei tipi di tutto il servizio (151 file) ha trovato lo stesso punto: `createPatient(db…)` e la ricerca del comune dentro la transazione. Le altre segnalazioni erano l'orologio (`deps.now()`), che non tocca il database.
- Nella dimostrazione resta la sessione sola di `database.ts` (D224), come protezione.

Non provati: i percorsi che le prove non percorrono, guardati solo dalla lettura dei tipi, che non vede un servizio che tiene `db` dentro una funzione; due registrazioni dello stesso codice fiscale nello stesso istante (il 409 «appena stato registrato» non ha una prova, né prima né ora).

**D227 · AFT e cambio di medico nella dimostrazione.** Secondo punto della risposta di Simone alla fermata (D225). Tutto in `apps/demo/src/worker/colleghi.ts` e in AURA simulata (`aura.ts`), con i servizi del programma: i dati dimostrativi di `seedDemo`, che usano anche `pnpm db:seed` e le prove, non cambiano.

- **Una collega titolare nello studio dimostrativo**, la Dott.ssa Sara Galli, con il suo archivio. Con due titolari attivi lo studio è una medicina di gruppo, come vuole Strumenti › Studio.
  - In AURA simulata un paziente della Dott.ssa Marchi sceglie la collega. È il più giovane senza ricette né certificati aperti, perché quelli fermano lo spostamento (D200).
  - In «Oggi», «Cambi di medico nello studio», la Dott.ssa Marchi lo sposta, e la collega lo trova nel suo archivio.
- **Un altro studio nella stessa AFT**, con il Dott. Luca Rinaldi e un suo paziente inventato. Il paziente ha dato il consenso alla condivisione, anche dei dati precedenti.
  - Il Dott. Rinaldi condivide i suoi pazienti. La Dott.ssa Marchi, come per difetto, no: chi prova può accendere la condivisione e registrare il consenso di un suo paziente.
  - In Strumenti › AFT la Dott.ssa Marchi consulta la scheda con il codice fiscale e il motivo. Il Dott. Rinaldi vede la consultazione nel suo registro.
- Il riquadro della dimostrazione elenca i due utenti nuovi, `collega` e `medico.aft`, con la stessa password. Dice anche chi ha scelto la collega e quale codice fiscale consultare.
- In AURA simulata ci sono solo i pazienti dello studio dimostrativo.
- Prove: due nuove nella cornice, 17 in tutto, e quattro sabotaggi.

Non provati nella dimostrazione: «Non spostare»; l'attività svolta registrata da un collega dell'AFT; la consultazione al contrario, del Dott. Rinaldi sui pazienti della Dott.ssa Marchi, che vuole prima la condivisione e un consenso.

**D228 · Risposte della fermata dopo l'unione della #22.** Via alla #23, unita con le verifiche su GitHub verdi. Dopo l'unione Simone ha scelto «Prove che mancano»:

1. la lettura dei tipi del servizio (D226) diventa una prova fissa, per i percorsi che le prove non percorrono;
2. le prove che mancano: «Non spostare» e l'attività svolta nell'AFT nella dimostrazione, due registrazioni dello stesso codice fiscale nello stesso istante;
3. le prove lanciate più volte, per trovare altre prove instabili come le due corrette nella #23.

**D229 · Le prove che mancano.** Risposta di Simone alla fermata (D228), nello stesso branch ripartito da `main`.

1. **La lettura dei tipi è una prova fissa** (`apps/api/test/controllo-transazioni-tipi.test.ts`). Con il compilatore di TypeScript legge tutto `src/` del servizio e cerca, dentro i callback di `withActor` e di `db.transaction`:
   - un valore di tipo `Database`, o `Database | Tx`: per esempio `createPatient(db, …)`;
   - la chiamata a un servizio fatto come classe che tiene un `Database`, come `ReferenceData`;
   - la chiamata a una funzione del servizio che usa un `Database` preso da fuori, anche attraverso altre funzioni, fino a quattro passi: per esempio una funzione dell'ambiente delle rotte.

   Oggi non trova niente. Le uscite volute vanno in `ALLOWED`, con il motivo. Guarda anche i percorsi che le prove non percorrono, e completa il controllo che gira nelle prove (D226). Non segue i servizi fatti di funzioni che tengono `db` dentro di sé, come `createAuraService({ db })`: quelli li vede il controllo nelle prove. Tre sabotaggi.

2. **Due registrazioni dello stesso codice fiscale nello stesso istante.** Tutte e due passano il controllo del doppione, perché nessuna ha ancora finito; l'indice unico dello studio ferma la seconda.
   - Prima la seconda riceveva «Il codice fiscale è appena stato registrato per un altro paziente», e il suo rifiuto non entrava nel registro degli accessi.
   - Adesso, dopo il ritorno indietro, riceve la risposta del doppione di sempre: il paziente, con il collegamento alla cartella, o «in un archivio che non puoi vedere». Il rifiuto entra nel registro di quel paziente, come gli altri (D226). Scelta presa da sé: il registro tiene ogni rifiuto (regola 5), e chi arriva secondo ha bisogno dello stesso aiuto di chi arriva dopo.
   - Vale per «Nuovo paziente», per «Registra» di AURA (l'assistito esce dall'elenco, come con il doppione di sempre) e per la correzione del codice fiscale.
   - Conta come doppione solo l'indice del codice fiscale dello studio (`patient_studio_fiscal_code_key`). Un altro errore di unicità resta un errore del servizio.
   - Le prove usano un cancello (`apps/api/test/helpers/cancello.ts`). Un trigger ferma la scrittura di quel codice fiscale, dopo il controllo, su un blocco che la prova tiene; la prova fa scrivere le richieste una dopo l'altra, nell'ordine scelto, e l'esito è sempre lo stesso.
   - Cinque gare: nello stesso archivio, in due archivi, la correzione dopo un paziente nuovo e il contrario, «Registra» dopo «Nuovo paziente». Sei sabotaggi.

3. **Nella dimostrazione**, 19 prove invece di 17:
   - in AURA simulata due pazienti della Dott.ssa Marchi scelgono la collega. Uno passa a lei con «Sposta»; l'altro resta con «Non spostare» e non si ripropone, né alla Dott.ssa Marchi né alla collega;
   - la Dott.ssa Marchi registra l'attività svolta per il paziente dell'altro studio dell'AFT. Il Dott. Rinaldi la vede in Strumenti › AFT e nella cronologia della cartella, con il nome della collega;
   - quattro sabotaggi.

4. **Le prove lanciate più volte.**
   - Qui tutte verdi:
     - l'interfaccia (`apps/web`), 140 prove: 10 giri di fila e 15 con tre giri insieme;
     - il servizio, 820 prove: 3 giri di fila e 4 con due giri insieme;
     - la prova dell'interfaccia nel browser con Chromium, 55 prove: 6 giri con tre insieme;
     - la dimostrazione, 19 prove: 8 giri.
   - Nelle prove su GitHub delle ultime 40 spinte, due prove instabili nuove, tutte e due in `apps/api/test/e2e/interfaccia.test.ts`. Le altre cadute erano già corrette (D224, #23).
   - **Le venti cartelle aperte** (giri 288 e 298 con Firefox, 324 con WebKit). Due pazienti dello scenario con lo stesso nome, e la prova cercava la scheda per nome.
     - Lo scenario cambia seme a ogni giro: lo 0,6% degli scenari ha due omonimi fra i cinque pazienti del titolare (provato su 20 000 semi).
     - Ora la scheda si cerca dall'indirizzo della cartella. Un omonimo apposta controlla che le due schede si distinguano con la data di nascita (D68).
     - Le schede rimaste dalle prove di prima si chiudono anche quando è una sola: «Chiudi tutte» c'è solo da due in su.
     - Tre sabotaggi.
   - **La ricetta specialistica con WebKit** (giro 325). Dopo «Firma e invia» «Ricetta inviata» non è arrivata, e la prova seguente, che cerca quella ricetta, è caduta con lei. La causa non si è trovata.
     - Qui WebKit non c'è, e con Chromium sotto carico la prova non cade.
     - Delle tre prove che inviano una ricetta, è l'unica che non aspetta la fine dei controlli. Una prova nuova del servizio fa partire insieme il controllo e la firma della stessa ricetta: la ricetta parte una volta e il controllo risponde (un sabotaggio). Il servizio, quindi, regge.
     - La prova non si è cambiata, per non nascondere la causa. Ora, se la ricetta non parte, dice le risposte d'errore del servizio e che cosa mostra il pannello dell'invio (provato a mano, togliendo il quesito: «422 … R14: Manca il quesito diagnostico»).

Non provati: tre richieste o più sullo stesso codice fiscale; due correzioni insieme dello stesso codice fiscale su due pazienti (stessa strada del codice, senza una prova sua); nella dimostrazione, la consultazione al contrario nell'AFT, del Dott. Rinaldi sui pazienti della Dott.ssa Marchi; la causa della ricetta specialistica non partita con WebKit.

**D230 · Risposte della fermata dopo l'unione della #23.** Via alla #24, unita con le verifiche su GitHub verdi. Per il dopo Simone ha scritto a mano «Ciò che resta». Scelta presa da sé: vuol dire tutto quello che restava da fare da qui, cioè i punti B e C della domanda; il punto A era la pausa.

1. «Firma e invia» a controllo finito: il medico vede sempre i controlli prima di firmare.
2. Le prove che restano: tre richieste insieme sullo stesso codice fiscale; due correzioni insieme dello stesso codice fiscale su due pazienti; nella dimostrazione, la consultazione al contrario nell'AFT.

Come si è fatto il punto 1: il controllo prima dell'invio parte da sé quando il pannello si apre; finché non ha finito «Firma e invia», «Manda alla firma del medico» e «Controlla di nuovo» restano spenti, e il pannello dice «Controllo in corso: si firma quando è finito.» (per la segreteria, «si manda alla firma»). Se il controllo non riesce i pulsanti si riaccendono: il servizio controlla di nuovo all'invio, e un errore del controllo non deve fermare il lavoro.

Come si è fatto il punto 2:

- con il cancello (D229), tre «Nuovo paziente» insieme sullo stesso codice fiscale, di tre utenti: la prima entra, le altre due ricevono la risposta del doppione, ognuna con la sua riga nel registro; la collega, che non vede l'archivio del titolare, non sa di chi è;
- due correzioni insieme dello stesso codice fiscale su due pazienti: la prima riesce; la seconda è un doppione del primo paziente, con la sua riga nel registro, e il secondo paziente resta com'era;
- nella dimostrazione, la consultazione al contrario nell'AFT, tutta dall'interfaccia: la Dott.ssa Marchi accende la condivisione e registra il consenso di una sua paziente in «Privacy»; il Dott. Rinaldi consulta la scheda con il codice fiscale e il motivo; lei vede la consultazione nel suo registro.

Sabotaggi: quattro per la firma a controllo finito, due per le gare, due per la dimostrazione.

**D231 · Risposte della fermata dopo l'unione della #24: revisione indipendente dalla #18 alla #25.** Via alla #25, unita con le verifiche su GitHub verdi. Per il dopo Simone ha chiesto se c'erano state altre revisioni. Sì, prima di questo giro: quella della #17 (D209), le tre dei poteri dell'amministratore nella tappa 14, quella del piano delle tappe 14 e 15 e il controllo esterno del catalogo ICD-9-CM (D186). Il codice unito dopo la #17, dalla #18 alla #25 (D210–D230), non ne aveva avute. Scelta di Simone: la revisione di tutto quel codice, come per la #17.

Come si fa:

- quattro revisori separati, uno per area: pazienti, registro degli accessi, transazioni e firma; prestazioni aggiuntive; promemoria, R22, presidi, Fascicolo regionale e logo; dimostrazione nel browser;
- ognuno riceve il codice, le decisioni che dicono il comportamento voluto e che cosa cercare (correttezza, permessi e riservatezza, integrità e gare, tempi che crescono, robustezza, regole di CLAUDE.md), non le conclusioni di chi l'ha scritto. Le prove contano come codice: una prova che resterebbe verde con il difetto è un difetto;
- ogni difetto segnalato si verifica sul codice prima di correggerlo. Quelli veri si correggono con prove e sabotaggi; gli altri si annotano con il motivo. Gli esiti sono nella decisione che segue.

**D232 · Esiti della revisione indipendente dalla #18 alla #25 (D231).** Quattro revisori separati, uno per area, hanno segnalato difetti e sospetti. Ognuno si è verificato sul codice prima di toccarlo. I difetti veri sono corretti, ciascuno con prove e sabotaggi; gli altri sono qui sotto con il motivo.

1. **Prestazioni aggiuntive (D212, D213).** L'area con più difetti; il primo l'hanno trovato due revisori, ognuno per conto suo.
   - **La distinta seguiva l'archivio di oggi del paziente.** Dopo «Sposta» (D200) le prestazioni passavano nella distinta del nuovo medico, anche quelle eseguite dal medico di prima. Ora ogni prestazione porta l'archivio in cui è registrata (migrazione 0042; per le righe già scritte, l'archivio del paziente) e la distinta è di quell'archivio, come le ricette e i certificati. Nella cartella il nuovo medico vede la prestazione con il nome dell'archivio di prima e senza «Annulla»; nella distinta di prima l'assistito resta, senza il collegamento alla cartella e con «(ora assistito di un altro medico)», e da lì si annulla.
   - **Due invii insieme della stessa distinta partivano tutti e due**, e un annullamento poteva cadere a metà di un invio. Ora le prestazioni passano «in invio», bloccate, prima della chiamata al portale. Con un invio in corso non ne parte un altro e non si annullano. Esito, segno sulle prestazioni e registro degli accessi si scrivono insieme; prima il registro dell'invio si scriveva dopo, fuori dalla transazione. Due annullamenti insieme: il secondo aspetta il primo e trova la prestazione già annullata.
   - **«Ho controllato la distinta» non era legato a ciò che si era visto**: una prestazione registrata dopo il controllo partiva senza che il titolare l'avesse vista. Ora la pagina manda le prestazioni controllate e, se la distinta è cambiata, va ricontrollata.
   - **Un catalogo solo per tutto il servizio**: un accordo aziendale sarebbe valso per tutte le ASL d'Italia. Ora una trascrizione può dire il suo ambito, regione o ASL (migrazione 0043), e il catalogo di un paziente è quello del suo archivio: la regione dello studio e l'ASL del titolare. L'AIR del Piemonte ha l'ambito Piemonte.
   - **Con la stessa data di efficacia vinceva la prima riga letta**, in un ordine che il database non garantisce. Ora vince l'atto più vicino (ASL, poi regione, poi Italia), poi l'importazione più recente.
   - **In produzione con il simulatore** la pagina diceva «Invio simulato» e offriva un pulsante che falliva. Ora lo dice e il pulsante non c'è.
   - **Una prova dipendeva dal giorno**: l'autorizzazione del sostituto era valida solo con uno dei due orologi delle prove. Ora vale con tutti e due.
   - **I riepiloghi dicevano ancora che le PPIP mancavano**; il mese scritto a mano, dove il browser non ha il selettore del mese, non si controllava.
   - Tre segnalazioni minori, vere anche loro:
     - il sostituto e il collega di gruppo leggevano distinta e CSV, cioè i compensi del titolare. Ora il permesso nuovo `ppip.report` è solo del titolare e della segreteria, come i riepiloghi (D201, D204);
     - con il solo CSV, che in produzione è l'unica strada, le prestazioni non risultavano mai partite e restavano annullabili. Ora c'è «Consegnata all'ASL fuori dal programma». Un invio rimasto senza risposta si chiude dopo 15 minuti, con l'esito chiesto all'ASL: rimandare da sole quelle prestazioni potrebbe farle arrivare due volte;
     - la distinta non diceva quando mancava l'indirizzo dell'assistito, che il comma 4 chiede. Ora lo dice.
   - Il database stesso tiene fermi i dati di una prestazione registrata, annullata, partita o in invio (vincoli e un trigger, migrazione 0042).
   - Prove: 12 nuove nel servizio (`ppip-invio.test.ts`). Fermano il portale a metà o tengono le righe bloccate da una seconda connessione, così ogni gara si ripete uguale. Una cambiata in `ppip.test.ts`, 5 nuove nell'interfaccia. 28 sabotaggi.

2. **Promemoria, presidi e Fascicolo regionale (D217, D218, D220, D222).**
   - **Campo 22 del promemoria** (numero di confezioni o prestazioni): nello spazio dato, un numero da 10 in su diventava «…». Ora il campo arriva a 50 mm e il tipo di ricetta comincia a 51, come nel facsimile; fino a tre cifre il numero sta intero a 8 punti.
   - **Area delle prescrizioni piena**: le righe in più sparivano senza avviso, e quantità e nota finivano sotto il bordo. Ora il carattere scende fino a 6 punti e, se non basta, si accorciano i testi più lunghi con «…»: ogni prescrizione resta, con il codice, la quantità e la nota.
   - **Farmaco con l'AIC e senza il nome**: la riga usciva vuota. Ora c'è l'AIC.
   - **La carta annunciata**: il pannello diceva A5 anche per un promemoria della versione 1, che esce su A4. Ora la carta la dice il servizio.
   - **Presidi**: tornare a «scrivi a mano» sceglieva il primo presidio dell'elenco. Ora svuota prodotto e codice.
   - **Fascicolo regionale**: il tipo di documento si controllava anche sui nomi che ogni oggetto ha di suo («constructor», «toString»…). Ora valgono solo i tipi delle specifiche, nel servizio e nel simulatore.
   - Due sospetti veri:
     - il tipo delle voci dei presidi non si controllava all'importazione. Ora sì;
     - il simulatore del Fascicolo teneva i token senza limite. Ora ne tiene al più 1000, e il token usato si cancella.
   - Le ristampe della versione 1 «diverse da prima della #18»: vero solo in parte, perché prima non c'erano promemoria veri. Il testo di `docs/ricetta.md` ora lo dice.
   - 10 sabotaggi.

3. **Pazienti, registro degli accessi, transazioni e firma (D226–D230).**
   - **«Registra» e «Non registrare» insieme, per lo stesso nuovo assistito da AURA, riuscivano tutti e due.** Ora «Registra» blocca la riga e la cambia solo se è ancora da decidere; «Non registrare» aspetta e riceve un rifiuto. «Non registrare» scrive il registro nella stessa transazione. La prova ferma «Registra» a metà con un cancello nel database.
   - **Il pannello dell'invio taceva quando il servizio non rispondeva** (rete, pagina d'errore del proxy). Ora lo dice, nel controllo («Controlla di nuovo») e nella firma («non si sa se la ricetta è partita: ricarica la pagina»).
   - **La lettura dei tipi (D228)** non seguiva le funzioni passate come argomento, per esempio a `onUserRow`. Ora le segue, e un guasto messo apposta lo prova.
   - **Una ricetta accettata dal SAR restava «in invio»** se poi i dati del promemoria non si potevano fissare: l'NRE non si scriveva. Lo hanno sospettato due revisori. Ora l'NRE si scrive lo stesso, il promemoria non si stampa e il pannello lo dice. Al paziente bastano il numero di ricetta e il codice fiscale.
   - 6 sabotaggi.

4. **Dimostrazione nel browser (D221, D223–D225).**
   - **«Ricomincia da capo» da una pagina interna** ricaricava quella pagina, dove la dimostrazione non trova il suo servizio, e non ripartiva. Ora torna all'indirizzo d'avvio.
   - **Il codice del secondo fattore spariva** se il nome utente si scriveva con le maiuscole («Medico»). Il servizio lo legge in minuscolo; la dimostrazione ora fa lo stesso.
   - **I tempi d'attesa nel browser**: il servizio staccava i suoi timer con `unref()`, che nel browser non c'è. Il controllo su AURA prima della ricetta, per esempio, non aspettava AURA, e la lettura di AURA andava avanti insieme ai controlli, nella sessione unica del database della dimostrazione. Ora c'è una funzione sola per i timer, che nel browser non fa nulla, e una prova controlla che il servizio non chiami `unref()` altrove.
   - **Tre prove sarebbero rimaste verdi con il difetto**:
     - il referto nel visore non era un PDF vero;
     - la segreteria firmava la prima ricetta della coda, non quella preparata;
     - il compenso della prestazione aggiuntiva non si controllava.
       Ora il referto è un PDF disegnato davvero, la ricetta è quella del paziente, con chi l'ha preparata, e il compenso è quello del catalogo.
   - **Accessibilità**: con Tab il fuoco usciva dal visore e dalla conferma, sui campi nascosti dietro. Ora la pagina dietro non si raggiunge (`inert`) e il fuoco gira dentro il riquadro, come nello schema dei dialoghi modali di WAI-ARIA. Il riquadro del secondo fattore annunciava a ogni secondo il conto alla rovescia: ora annuncia solo il codice.
   - **Un cambio di pagina che non riesce** lasciava un errore non gestito (sospetto vero). Ora lo dice nella console.
   - Trovati durante le correzioni, dello stesso genere:
     - un documento che non arriva lasciava un errore non gestito e nessun riquadro. Ora lo dice il visore;
     - una conferma aperta sopra un'altra lasciava la pagina dietro irraggiungibile. Ora la prima si chiude bene;
     - una prova caduta a metà lasciava aperti visore o conferma, e le prove dopo cadevano tutte per lei. Ora i riquadri rimasti aperti si chiudono dopo ogni prova.
   - 10 sabotaggi. Uno, al primo giro, non è stato rilevato: lanciata da sola, la prova del nome utente con le maiuscole entrava subito come «Medico», e il difetto non si vedeva. Ora entra prima come «medico» e poi come «Medico», e non dipende più dalle prove di prima. Due sabotaggi erano rossi per il motivo sbagliato: lanciate da sole, le prove non avevano l'accesso regionale con SPID e la ricetta non partiva comunque. Si sono ripetuti insieme alle prove che servono.

**Non corretti, con il motivo:**

- **Una ricetta ferma «in invio» dopo un arresto del servizio** fra la chiamata al SAR e la risposta. C'è dalla tappa 3: la ricetta resta «in invio» e dal programma non si chiude. Si potrebbe chiudere come la distinta delle PPIP, con l'esito chiesto al SAR, oppure con un controllo automatico verso il SAR quando l'adattatore vero ci sarà. È una domanda per la fermata.
- **Quesito diagnostico oltre due righe** sul promemoria: si taglia con «…». Le specifiche di stampa danno al campo 21 lo spazio di due righe e non dicono che cosa fare di un testo più lungo. Il limite del SAR, secondo il revisore 1000 caratteri, non è verificato.
- **Codice di autenticazione lungo** (campo 26): si rimpicciolisce fino a 6 punti e poi si taglia. Le specifiche non dicono quanto è lungo il codice del SAC; si vedrà con il primo codice vero.
- **Caratteri fuori dall'alfabeto del carattere del PDF** (per esempio lettere greche) stampati come «?»: c'è da prima di questa revisione, e serve un carattere incorporato con più lettere.
- **Prestazioni aggiuntive**:
  - due prestazioni uguali lo stesso giorno non danno un avviso: la stessa voce può servire più volte;
  - il CSV è la distinta intera del mese, anche con le righe già partite, ognuna con il suo stato;
  - i numeri del simulatore ripartono a ogni avvio, ma valgono solo nelle prove;
  - il revisore non ha riverificato la trascrizione dell'AIR sull'atto: resta da controllare da una seconda persona, come scritto in `docs/ppip.md`.
- **Dimostrazione**:
  - gli errori del servizio nel browser arrivati dopo l'avvio si ignorano. Non c'è un caso concreto, e fermare tutto a ogni errore farebbe fallire anche le richieste buone;
  - un doppio clic su un documento lo apre due volte, come nel programma vero, che apre due schede;
  - se la lettura di AURA prima della ricetta supera i 3 secondi di attesa, nella sessione unica della dimostrazione andrebbe ancora avanti insieme ai controlli. AURA simulata risponde da dentro la pagina; quanto ci mette non si è misurato.
- **Il collega di gruppo che apre il Fascicolo regionale** del paziente: è giusto. D220 lo dà al medico sugli archivi dove ha un'autorizzazione, come al sostituto, ognuno con le sue credenziali RUPAR.
- **La lettura dei tipi**: ora i passi già visti si contano per profondità, e questa parte non ha una prova sua.

Prove: 34 nuove e una cambiata. In tutto 54 sabotaggi, ognuno rosso con il guasto e verde dopo il ripristino.

**D233 · Risposte della fermata dopo l'unione della #25: ricetta e certificato fermi «in invio».** Via alla #26, unita con le verifiche su GitHub verdi. Per la ricetta che resta «in invio» se il servizio si ferma mentre aspetta il SAR, Simone ha scelto «Come le PPIP, ora»; per il dopo, «Ricetta, poi pausa». **Cambiata da D270** per la ricetta SSN farmaceutica e specialistica al SAR: senza esito, anche incerto, si stampa la ricetta rossa, che parte in DPCM; la dematerializzata che può essere arrivata si annulla da sé (V06, 4.3.1).

Scelte prese qui, con il motivo:

- **Anche il certificato di malattia.** Ha lo stesso ciclo: passa «in invio» prima della chiamata all'INPS, e se il servizio si ferma in quel momento ci resta. È lo stesso difetto, e una pratica ferma «in invio» impedisce anche «Sposta» (D200). Si chiude allo stesso modo, con il protocollo dell'INPS al posto dell'NRE.
- **Dopo 15 minuti**, come la distinta delle PPIP (D232). Un invio aspetta la risposta al più per il tempo dello studio (8 secondi per difetto, D94): dopo 15 minuti non è più in corso.
- **Chi segna l'esito**: chi può firmare e inviare per quel paziente, come per l'invio; non la segreteria.
- **«Non è arrivata»**: il medico l'ha chiesto all'ente, quindi l'esito è certo. La ricetta torna in errore come quando il SAR non risponde: si rimanda, o si stampa la ricetta rossa. Il certificato torna da inviare.
- **«È arrivata»**: il medico scrive il numero che l'ente gli ha dato, l'NRE della ricetta o il protocollo del certificato. Il formato dell'NRE non è ancora nelle specifiche che abbiamo (A1): si accettano lettere e cifre. Il codice di autenticazione è facoltativo: con il codice il promemoria si stampa come sempre; senza, il promemoria non si stampa e lo si dice, e al paziente bastano il numero di ricetta e il codice fiscale.
- **Un esito tardivo dell'invio di prima** non cambia più la pratica. Succede se il servizio, rimasto fermo più di 15 minuti, poi risponde. La risposta resta nel registro degli invii e chi aspettava riceve «l'esito è stato segnato nel frattempo».
- **Tracce**: l'esito segnato a mano entra nel registro degli invii con l'ambiente «manuale», insieme al cambio di stato; il registro degli accessi ha la richiesta, come per l'invio.
- **Anche nella dimostrazione**, perché lì si prova tutto il programma (D224). Il servizio della dimostrazione non si ferma: all'avvio una ricetta e un certificato di malattia di un paziente inventato sono già «in invio» da 20 minuti, firmati dalla Dott.ssa Marchi. Il riquadro della dimostrazione dice di chi sono e dove si chiudono. Il paziente è il più giovane senza pratiche aperte, senza diabete e con una terapia cronica; si sceglie prima di AURA simulata, così non è uno dei pazienti che AURA cambia (esenzione, decesso, revoca, anagrafica, cambio di medico).

Come si è fatto:

- **Ricetta**: la coda «Invii senza risposta» nella pagina Ricette, con il conto in Oggi. Per ogni ricetta: quando era partito l'invio e chi l'aveva firmato, «Non è arrivata: torna da inviare» e il modulo «È arrivata», con l'NRE e il codice di autenticazione facoltativo.
- **Certificato**: nella sua scheda, dopo 15 minuti, gli stessi due esiti, con il protocollo. Prima dei 15 minuti la scheda dice «Invio all'INPS in corso: aspetta la risposta».
- **Tutti e due**: l'esito si scrive con la pratica bloccata e riletta, quindi due esiti insieme non passano tutti e due. L'invio scrive la sua risposta solo se la pratica è ancora «in invio» da quella firma.
- **Una soglia sola**: i 15 minuti stanno nel dominio e valgono anche per le PPIP (D232).
- **Dimostrazione**: `apps/demo/src/worker/invii.ts` scrive le due pratiche nel database prima dell'avvio, come fanno le prove del servizio. Una prova della dimostrazione segna «È arrivata» con l'NRE e il codice, apre il promemoria nel visore, poi segna il certificato «Non è arrivato» e lo rimanda all'INPS.

Prove: 13 del servizio, 7 dell'interfaccia, 2 del dominio, 1 della dimostrazione; 31 sabotaggi. Al primo giro un sabotaggio del permesso non è stato rilevato: il permesso messo al posto giusto era uno che la segreteria non ha senza le terapie croniche, quindi la segreteria riceveva il rifiuto lo stesso. Rifatto con un permesso che la segreteria ha davvero, è diventato rosso. Non provati: un arresto vero del servizio, il SAR e l'INPS veri. Nella dimostrazione le due pratiche sono scritte «in invio» all'avvio: il servizio non si ferma davvero. La prova nuova della dimostrazione gira qui con Chromium; con WebKit e Firefox solo nella CI.

**D234 · Prove instabili con WebKit: le venti cartelle aperte e «Ricomincia da capo».** Sulla pull request #27 la prova dell'interfaccia con WebKit è caduta una volta (giro 363). Lo stesso commit era verde nell'altro giro (362), e la prova caduta non tocca il codice della #27.

Che cosa è successo:

- Nella prova delle venti cartelle aperte (D68), uno dei venti caricamenti di pagina di fila si è fermato con «WebKit encountered an internal error». WebKit dà questo errore ai caricamenti in corso quando si ferma il suo processo di rete.
- Con quel processo il browser della prova ha perso i cookie e la memoria della scheda: la sessione e le cartelle aperte. Le dieci prove dopo sono cadute per questo. È passata solo quella che parte senza sessione (ripristino con SPID o CIE), e «dopo l'inattività» ha trovato zero cartelle aperte.
- Perché il processo di rete di WebKit si sia fermato non si sa: è un difetto del browser, e qui WebKit non c'è. Il programma non ricarica la pagina per aprire una cartella: lo fa solo la prova.

Che cosa si è cambiato:

- **Le venti cartelle si aprono dentro l'interfaccia**, come con un collegamento e senza ricaricare la pagina, cioè come nell'uso vero. Che le cartelle aperte restino dopo un ricaricamento lo prova ancora «dopo l'inattività». La prova aspetta che ogni cartella sia la scheda attiva prima di aprire la successiva.
- **La prova nuova vede di più.** Con la cartella registrata solo alla prima apertura della pagina, la prova di prima restava verde; quella nuova diventa rossa. Due sabotaggi.
- **«Ricomincia da capo» con WebKit** è caduto una volta su main dopo l'unione della #26 (giro 353). In 90 secondi il modulo d'accesso non è comparso, e la prova non diceva che cosa mostrava la pagina. Ora, se non riparte, l'errore riporta il testo della pagina, i problemi raccolti e, per confronto, il tempo del primo avvio. Provato con un guasto (la ripartenza dalla pagina interna, il difetto di D232): l'errore riporta «La dimostrazione non è partita in questo browser» con il motivo.

Non provati: WebKit, che qui non c'è; la causa della ripartenza mancata su main, che si vedrà dal testo della pagina se succede di nuovo. Le prove dell'interfaccia usano una sola sessione del browser: se WebKit perde di nuovo il processo di rete in un'altra prova, quelle dopo cadono ancora a catena.

**D235 · Risposte della fermata dopo l'unione della #26.** Via alla #27, unita con le verifiche su GitHub verdi: la ricetta e il certificato di malattia fermi «in invio» (D233), anche nella dimostrazione, e le due prove instabili con WebKit (D234). Dopo l'unione la pausa che Simone aveva già scelto («Ricetta, poi pausa»): si aspettano i file dei LEA (C2) e le risposte di Regione, ASL e CSI (A). Le verifiche di Simone e della Dr.ssa Rocca si fanno alla fine (B).

**D236 · I file dei LEA del 2026: allegato 2 trascritto, allegati 7 e 8 confrontati con i decreti.** Il 21/11/2026 Simone ha mandato il DPCM 7/8/2026 con gli allegati e il DM 3/8/2026 in tre parti (`docs/provenienze.md`). Con questi file, come diceva C2:

- **Allegati 7 e 8**: confrontati con i fogli R1–R6 e D1 del DM e con l'allegato D del DPCM. I PDF del Ministero del 29/9/2026, da cui vengono le trascrizioni, hanno già tutte le modifiche. Due differenze di scrittura con lo stesso senso (condizione 051, esempio di RFG102): si tiene il PDF, e sono fra le cose da controllare (`docs/banche-dati.md`). Le prove fissano alcune modifiche dei fogli.
- **Allegato 2, ausili monouso**: trascritto dal PDF del Ministero mandato il 18/11/2026, che ha già le modifiche dell'allegato M del DM; il foglio M è servito da controllo. 87 voci in 21 gruppi, in vigore dal 30/10/2026, **da controllare** (A8). Ogni riga è stata guardata sulle 10 pagine come immagine.
- **Allegato 11 e allegato 1 del DM**: testo (modalità di erogazione; modifiche degli articoli 11, 14, 17, 18, 27, 33, 35 e 38), non elenchi: non si trascrivono. Il PDF dell'allegato 11 del Ministero ha già la modifica dell'allegato V.

Scelte prese da me:

1. **Descrizione delle voci che dicono solo una misura**: davanti l'etichetta stampata sopra di loro, con «: » («medicazioni in alginato (classe M040402 - Cnd): cm 15 x 15 …»). Motivo: la descrizione diventa il prodotto della prescrizione, e «cm 15 x 15» da solo non dice che cosa si prescrive. Dei paragrafi che fanno da etichetta si prende il nome del dispositivo fino alla prima parentesi chiusa; per la seconda serie dei 09.30.21 anche le parole in grassetto che la distinguono, dopo «[…]». Sono tutte parole del PDF.
2. **Gruppo del lubrificante per cateterismo**: il suo nome, perché l'allegato non gli dà un titolo (né nel 2017 né nel 2026). Un titolo ricostruito a memoria dal codice no.
3. **Quantità**: nel CSV, come stampate, ma non importate. Il tipo di banca dati non le ha, e un controllo del fabbisogno contro le quantità massime è una scelta per la fermata.
4. **Il prodotto della prescrizione di presidi arriva a 500 caratteri** (prima 300): la voce più lunga dell'allegato 2 ne ha 401. La colonna del database è già un testo senza limite.
5. **Le medicazioni del gruppo 04.49** restano nella categoria «Dispositivi medici monouso», che ha l'allegato 2. Se debbano stare anche in «Medicazioni avanzate», con la regola dello specialista (D123), è una domanda per la fermata.
6. **Dimostrazione** (D224): i nomenclatori degli allegati 2 e 3 si vedono prima del controllo. Così Simone e la Dr.ssa Rocca li guardano dove servono, nella scheda Presidi. La copia della dimostrazione scrive, al posto di chi li ha controllati, «nessuno: copia della dimostrazione, ancora da controllare (A8)», e il riquadro lo dice. Nel programma vero restano fuori fino al controllo.

Prove: trascrizione (`packages/reference/test/lea.test.ts`), importazione nel database con il servizio e la registrazione della voce più lunga (`apps/api/test/nomenclatore-presidi.test.ts`), scheda dei presidi (`apps/web/test/presidi.test.tsx`), dimostrazione nel browser. 14 sabotaggi, nel registro di `docs/avanzamento.md`.

Non provato: il controllo di una persona sulle 87 righe e sul confronto con i decreti; le quantità massime nella prescrizione; WebKit e Firefox solo nella CI.

**D237 · Risposte della fermata dopo l'unione della #27.** Via alla #28, unita con le verifiche su GitHub verdi (D236). Le altre risposte di Simone:

- **Quantità dell'allegato 2**: «Mostrarla accanto alla voce». Quando si sceglie una voce dal nomenclatore, il programma scrive la quantità stampata nell'allegato, con l'intestazione della sua colonna, senza controlli sul fabbisogno.
- **Medicazioni del gruppo 04.49**: Simone ha scritto «decide il medico (che nel ns caso sarà la Dr.ssa Rocca, in altri sarà il titolare dell'ambulatorio)». Quindi quali voci sono medicazioni avanzate lo sceglie il medico titolare, per il suo archivio. Per quelle vale la regola dello specialista (D123): prima prescrizione dello specialista, poi il medico di famiglia per al massimo 6 mesi.
- **Dopo l'unione**: «Revisione dalla #26 alla #28». Una revisione indipendente del codice unito dalla #26 alla #28, come quella della #25 (D231), con le correzioni dei difetti veri.

Si fanno nello stesso branch, ripartito da `main`: prima le due modifiche, poi la revisione. La revisione guarda anche il codice nuovo di questo blocco, che andrà nella stessa pull request.

**D238 · Quantità accanto alla voce e medicazioni avanzate scelte dal titolare.** Le due modifiche chieste alla fermata (D237):

- **Quantità dell'allegato 2**: si importano con la trascrizione e si mostrano sotto la scelta dal nomenclatore, nella scheda dei presidi: «Quantità nel nomenclatore: 120 («quantità massima erogabile»). Il fabbisogno lo decide il medico.» Nessun controllo sul fabbisogno.
- **Medicazioni avanzate**: nella pagina dell'archivio il medico titolare sceglie quali voci del gruppo 04.49 dell'allegato 2 sono medicazioni avanzate. Quelle voci si prescrivono solo nella categoria «Medicazioni avanzate», con la regola dello specialista (D123).

Scelte prese da me:

1. **Intestazione della quantità**: quella stampata sulla colonna, perché il numero da solo non dice se è al mese o all'anno, erogabile o massimo. Per 09.30.12, 09.30.21 e 09.30.24, che non hanno un'intestazione loro, quella più vicina sopra la voce, della classe 09.30 («quantità massima erogabile»). Dove la tabella non ha la colonna (09.18.24, 09.18.30, 04.49, lubrificante) niente quantità e niente riga. Le quantità restano testo come stampato («20 + 60», «2/anno»).
2. **Allegato 3**: le stesse due colonne, vuote, perché l'allegato 3 non stampa quantità.
3. **L'elenco sta nell'archivio**, vuoto per difetto: finché il titolare non sceglie, le voci 04.49 restano fra i dispositivi monouso, come prima (D236). Lo sceglie solo il titolare (permesso `archive.settings`, come «Che cosa vede la segreteria»). In medicina di gruppo ognuno per il suo archivio.
4. **Solo voci del gruppo 04.49 del nomenclatore in uso**: il servizio rifiuta un codice di altra forma e uno che il nomenclatore controllato non ha. Doppioni tolti, codici in ordine.
5. **La regola sta nel servizio, non solo nell'interfaccia**: una voce scelta non si prescrive in un'altra categoria. Vale anche per il rinnovo di una prescrizione fatta prima della scelta. Altrimenti la regola dello specialista si aggirerebbe con l'altra categoria. Un prodotto scritto a mano, senza codice, non si controlla: il programma non sa che cosa sia.
6. **Registro**: la modifica delle impostazioni dell'archivio prende il nome dei campi che cambia. «Che cosa vede la segreteria: modifica», «Medicazioni avanzate: modifica», «Impostazioni dell’archivio: modifica» se cambiano insieme; la lettura «Impostazioni dell’archivio: consultazione». Mai i valori (D30).
7. **Dopo il salvataggio** le caselle mostrano l'elenco come l'ha salvato il servizio, anche se le impostazioni non si ricaricano.
8. **Dimostrazione**: nel database di partenza nessuna scelta, così Simone la prova dall'archivio. La prova automatica sceglie l'alginato 15 x 15 e lo prescrive con lo specialista.
9. **Esportazione completa** (regola 4): l'archivio esportato porta le impostazioni del titolare, che cosa vede la segreteria e le medicazioni avanzate. Prima non c'erano nemmeno quelle della segreteria. Il permesso `archive.settings` ora si chiama «Decidere che cosa vede la segreteria dell’archivio e quali sono le medicazioni avanzate» (`docs/ruoli-permessi.md`).

Prove: trascrizione e mappatura (`packages/reference/test/lea.test.ts`), regola (`packages/domain/test/presidi.test.ts`), servizio (`apps/api/test/nomenclatore-presidi.test.ts`), registro (`apps/api/test/archivio-autorizzazioni.test.ts`), interfaccia (`apps/web/test/medicazioni-avanzate.test.tsx`), dimostrazione nel browser. I sabotaggi sono nel registro di `docs/avanzamento.md`.

Non provato: il controllo di una persona su quantità e intestazioni (con le 87 righe, A8); quali medicazioni la Dr.ssa Rocca sceglierà; WebKit e Firefox solo nella CI.

**D239 · Revisione dalla #26 alla #28 e correzioni.** Come chiesto alla fermata (D237), quattro revisori indipendenti hanno letto il codice unito dalla #26 alla #28 e quello nuovo di D238: invii fermi «in invio» (A), servizio (B), interfaccia e dimostrazione (C), presidi (D). I revisori erano quattro agenti che hanno solo letto il codice; le correzioni le ho fatte io. Gli agenti li ho decisi io, senza un via esplicito di Simone: alla sua domanda del 21/11/2026 («chi ha autorizzato gli agenti?») la regola di `CLAUDE.md` è diventata «agenti e workflow solo con il via di Simone». Ho verificato ogni segnalazione sul codice e, dove serviva, con una prova. V vuol dire vera e corretta; N non è un difetto o non si corregge, con il motivo; F è una domanda per la fermata.

Invii fermi di ricetta e certificato (#27, D233):

- A1 V: un NRE segnato a mano in minuscolo entrava così, e il codice a barre del promemoria non lo accetta. Ora si scrive in maiuscolo, nel servizio e nella pagina.
- A2 V: la ricetta bianca segnata come arrivata perdeva il PIN e i testi parlavano del SAR. Ora vuole NRBE e PIN, dati dal Sistema TS, e lo dice.
- A3 F: una SSN segnata come arrivata senza il codice di autenticazione: oggi il codice è facoltativo (D233), ma le specifiche del Sistema TS dicono che senza codice la ricetta non è valida. È una domanda per la fermata.
- A4 V: l'esito a mano ricostruiva l'invio con i dati di adesso (per esempio un codice fiscale corretto nel frattempo). Ora ricetta e certificato si fotografano alla firma.
- A5 V: un formato sbagliato si vedeva solo come «Dati non validi». Ora il messaggio dice anche i motivi dei campi.
- A6 V: «senza il codice» anche quando il codice c'era ma i dati del promemoria non si erano fissati. Ora i due casi hanno ognuno il suo testo.
- A7 V: «Non è arrivata» prometteva la ricetta rossa, che la pagina non offriva. Ora la ricetta rossa si offre anche riaprendo la pagina, se l'ente non rispondeva.
- A8 V: dopo «Non è arrivata» la coda «Invii non riusciti» non si ricaricava. Ora si ricarica.
- A9 V: nei primi 15 minuti la ricetta ferma non compariva da nessuna parte. Ora si vede, con l'ora da cui l'esito si segna.
- A10 V: la coda non diceva che cosa c'era nella ricetta, e il promemoria compariva in fondo senza il paziente. Ora ci sono le righe, e il promemoria sta con il paziente.
- A11 V: gli esiti si segnavano al primo clic (WCAG 3.3.4). Ora si confermano, anche nella distinta delle prestazioni aggiuntive. La lunghezza dell'NRE resta da 1 a 30 caratteri: il formato non è nelle specifiche che abbiamo (A1).
- A12 V: nella dimostrazione la ricetta ferma risultava preparata dopo l'invio e senza la versione delle regole. Ora le ore sono in ordine e il controllo delle regole è registrato.
- A13 V: i collegamenti di Oggi non portavano alla sezione. Ora portano il fuoco al suo titolo.
- A14 V: «Sposta» insieme a una ricetta nuova poteva lasciare una ricetta aperta nell'archivio di prima. Ora la bozza tiene fermo il paziente fino alla fine.

Servizio (#26, D232):

- B1 V: per ogni serie vale una versione sola, scelta prima di guardare l'ambito. Un atto dell'ASL scritto nella serie dell'ACN faceva sparire l'ACN alle altre ASL; una modifica dell'AIR senza ambito valeva in tutta Italia. Ora una serie vale in un solo ambito, e le modifiche lo ereditano.
- B2 V: l'esito a mano della distinta la ricostruiva con i dati di adesso. Ora la distinta si fissa all'inizio dell'invio.
- B3 V: la risposta del portale arrivata dopo l'esito a mano risultava riuscita, e il portale si aspettava senza limite. Ora c'è il tempo massimo dello studio, e la risposta tardiva ha 409, come per ricetta e certificato.
- B4 N: la migrazione 0042 dava alle prestazioni già partite l'archivio di oggi del paziente. Vale solo per i database di prima della #26: nessuno è in produzione, e la dimostrazione parte da zero. Non si corregge.
- B5 V: lo stesso CSV con l'ambito aggiunto risultava «già importato», e l'atto restava valido ovunque. Ora corregge la versione sbagliata.
- B6 V: lo stesso codice due volte in una tabella entrava, e valeva una riga a caso. Ora la tabella si ferma.
- B7 V: «Non registrare» decideva sull'archivio letto prima della transazione. Ora archivio e medico sono nella condizione.
- B8 V: la trascrizione d'esempio dell'AIR non aveva l'ambito. Ora ce l'ha.
- B-F F: una prestazione aggiuntiva eseguita dal medico di prima e registrata dopo «Sposta»: va nella distinta di quale archivio? È una domanda per la fermata. Consiglio l'archivio del paziente alla data dell'esecuzione.

Interfaccia e dimostrazione:

- C1 V: «Ho controllato» e «Ho consegnato» restavano spuntate anche se la distinta cambiava. Ora valgono per le prestazioni viste.
- C2 V: il promemoria offriva consegne che il servizio rifiuta. Ora offre solo quelle possibili, con il motivo.
- C4 V: nell'invio restava l'errore di un controllo vecchio, e gli errori di rete erano muti. Ora l'errore vecchio sparisce e quelli di rete si dicono.
- C5 V: dopo un esito i pulsanti si riaccendevano prima che la distinta si ricaricasse, e l'annullamento poteva partire due volte. Ora restano spenti fino al ricaricamento, e l'annullamento parte una volta.
- C8 V (presidi): cambiando categoria restavano prodotto e codice scelti. Ora si svuotano.
- C10 V: la prova dell'annuncio del secondo fattore poteva leggere un riquadro chiuso, quindi vuoto. Ora lo legge aperto e cerca il codice.
- C11 V: due prove della dimostrazione contavano le voci prima che arrivassero. Ora le aspettano.
- C13 V: nei testi della pagina c'erano i codici delle decisioni, come «(D212)». Ora non ci sono, e una prova li cerca.
- C14 V: dopo un'azione il fuoco restava su un pulsante che non c'era più. Ora va al risultato.

C3, C6, C7, C9 e C12 sono le stesse segnalazioni di A8, D1, A10, A12 e A13.

Presidi (D238):

- D1 V: una medicazione avanzata scelta e poi tolta dal nomenclatore bloccava il salvataggio. Ora resta, si vede nell'archivio e si toglie.
- D2 F: i 6 mesi del medico di famiglia per le medicazioni avanzate (D123): per ogni prescrizione o in tutto dalla prima prescrizione dello specialista? Il sito della Regione non si raggiunge da qui (connessione interrotta), quindi la fonte non l'ho letta. È una domanda per la fermata.
- D3 V: una modifica rifiutata delle impostazioni risultava fatta nel registro. Ora è «fallito», con il motivo.
- D4 V: il rinnovo di una trascrizione dello specialista non riusciva mai. Ora chiede chi e quando, e li porta con sé.
- D5 V: un codice scritto in un'altra forma (spazi, punti) passava il controllo. Ora si confronta per cifre.
- D6 V: un monouso prescritto prima della scelta risultava «Scaduta: da rinnovare» per sempre. Ora il rinnovo lo porta fra le medicazioni avanzate.
- D7 V: una richiesta vuota delle impostazioni dava 500. Ora dà 400.

Scelte prese da me:

1. **Fotografia alla firma.** La ricetta tiene il messaggio partito e il paziente in `sending_snapshot`. Il certificato scrive alla firma i dati di copia e attestato, che prima scriveva alla risposta. La fotografia si cancella con l'esito. Una ricetta firmata prima di questa versione si ricostruisce come prima.
2. **Ricetta bianca segnata come arrivata**: NRBE e PIN obbligatori. Il promemoria del Sistema TS non c'è, perché la risposta non è arrivata: al paziente si dettano NRBE e PIN, o gli si mandano per SMS.
3. **Consegne del promemoria.** Il servizio dice che cosa si può consegnare (PDF, solo NRE, email, SMS), con il motivo di ciò che manca, e la pagina mostra solo quello. L'SMS di una bianca senza PIN si rifiuta.
4. **Coda degli invii senza risposta**: compaiono anche nei primi 15 minuti, con l'ora da cui l'esito si segna. Il conto di Oggi resta per quelli da chiudere.
5. **La bozza di una ricetta blocca il paziente** fino alla fine. «Sposta» che arriva insieme aspetta, e trova la ricetta aperta. Se invece lo spostamento è già fatto, la ricetta si ferma con 409.
6. **Banche dati: una serie, un ambito.** Una versione nuova deve dire lo stesso ambito della serie. Altrimenti «ambito_diverso», con il motivo: l'atto di un'altra regione o di un'ASL va in una serie sua. Un atto che modifica la serie senza ripetere l'ambito lo eredita dalla versione che modifica. Lo stesso CSV alla stessa data con l'ambito giusto corregge una versione sbagliata: vale l'ultima importata, la vecchia resta nello storico. Per questo l'unicità delle versioni ora comprende regione e ASL (migrazione 0046).
7. **Distinta delle prestazioni aggiuntive.**
   - Il contenuto si fissa all'inizio dell'invio, nella tabella `ppip_sending`, che è anche nell'esportazione finché l'invio non ha un esito.
   - Il portale si aspetta per il tempo massimo dello studio (D94). Dopo, le prestazioni restano «in invio», come senza risposta.
   - Una risposta arrivata dopo l'esito a mano ha 409. Resta fra gli invii, con la frase che lo dice, e nel registro come «fallito».
8. **Codici delle decisioni** tolti dai testi che arrivano alla pagina, servizio compreso. Una prova li cerca.
9. **Dimostrazione**: ricetta e certificato fermi «in invio» sono preparati 10 minuti prima della firma, con il controllo delle regole un minuto prima, nella versione in vigore quel giorno. Non hanno righe del registro degli accessi per la firma, come gli altri dati di partenza della dimostrazione.

Prove nuove o rafforzate, nelle cartelle `apps/api/test`, `apps/web/test` e `apps/demo/prove`. I sabotaggi sono nel registro di `docs/avanzamento.md`. Due prove che non vedevano il loro sabotaggio sono state rafforzate: il blocco del paziente e il fuoco dopo l'esito.

Non provato:

- il portale vero dell'ASL e il SAR vero;
- la regola dei 6 mesi sulla fonte regionale (D2);
- WebKit e Firefox solo nella CI.

**D240 · Risposte della fermata dopo la #29.** Simone ha risposto il 21/11/2026, con il pulsante:

1. **Via alla #29**: unita a `main` con le verifiche su GitHub verdi.
2. **I 6 mesi delle medicazioni avanzate** (D2): «Lo verifichiamo noi». Resta come oggi: ogni prescrizione del medico di famiglia dura al più 6 mesi (D123). È fra le verifiche di Simone e della Dr.ssa Rocca, in `docs/avanzamento.md` («Che cosa resta aperto»).
3. **Prestazioni aggiuntive dopo «Sposta»** (B-F): «Secondo le regole». Ho letto le fonti:
   - ACN della medicina generale 2022-2024, allegato 6, comma 4: il medico manda «il riepilogo delle prestazioni eseguite nel corso del mese precedente»; comma 6: «per le prestazioni rese, al medico spettano compensi»;
   - ACN, art. 40, comma 1: la nuova scelta del cittadino «ai fini assistenziali, ha effetto immediato». L'art. 42 riguarda le quote per assistiti, non le prestazioni aggiuntive;
   - AIR del Piemonte 2024: nulla sul cambio di medico per le prestazioni aggiuntive.

   Il compenso quindi è del medico che ha eseguito la prestazione. Nel programma, fino a «Sposta», il paziente sta nell'archivio di prima, e lì lavorano il titolare, chi lo sostituisce e la segreteria. La prestazione va quindi nella distinta dell'archivio in cui il paziente stava il giorno dell'esecuzione. Scelte prese da me:
   - **storico degli spostamenti**: ogni «Sposta» resta nella tabella `patient_archive_move`, di sola aggiunta. Il cambio di medico di AURA ha una riga per paziente, e un secondo cambio cancellava il primo. La migrazione 0047 ricostruisce gli spostamenti di prima dal registro degli accessi;
   - **la distinta segue la data**: una prestazione eseguita prima del giorno dello spostamento va nella distinta dell'archivio di prima, anche se la si registra dopo; dal giorno dopo, in quella dell'archivio nuovo. Le prestazioni già registrate restano dove sono;
   - **il giorno dello spostamento sceglie chi registra**: la data non dice l'ora, quindi la pagina chiede fra l'archivio di prima e quello di dopo. Il servizio rifiuta la registrazione senza la scelta, e negli altri giorni rifiuta un archivio diverso da quello del giorno;
   - **chi registra** è chi ha accesso alla cartella, come prima. Dopo lo spostamento è chi lavora nell'archivio nuovo: il nuovo medico, la sua segreteria, il medico di prima se ha accesso a quell'archivio. La prestazione compare nella distinta del medico di prima, che la controlla prima di mandarla e da lì la può annullare;
   - **la pagina lo dice prima**: «Va nella distinta dell'archivio «…»: il … il paziente era nel suo archivio». Il catalogo è quello della regione e dell'ASL di quell'archivio;
   - **il paziente resta fermo** durante la registrazione. Uno spostamento a metà la ferma con 409;
   - **esportazione** (regola 4): l'archivio porta con sé anche le prestazioni della sua distinta di pazienti passati a un altro medico, e gli spostamenti dall'archivio o verso. Non porta l'identità di quei pazienti, che ora stanno nell'archivio nuovo; nelle distinte già partite c'è.

4. **Codice di autenticazione del SAC** (A3): «Obbligatorio». Per segnare come arrivata una ricetta SSN, farmaceutica o specialistica, serve il codice. Senza, la ricetta non è valida, come nell'invio normale, che tratta come rifiutata una ricetta accettata senza codice. Si chiede il codice all'ente; se l'ente non lo dà, si segna «Non è arrivata». Per i presidi il codice resta facoltativo, come nell'invio. Per la ricetta bianca servono NRBE e PIN, come prima (D239).

Prove nuove: `apps/api/test/ppip-spostamenti.test.ts`, `packages/domain/test/spostamenti.test.ts`, `apps/web/test/spostamenti.test.ts`; rafforzate `invio-interrotto.test.ts`, `invio-senza-risposta.test.tsx`, `ppip.test.tsx`, `esportazione.test.ts`, `registro.test.ts` e la prova di «Sposta» della dimostrazione. 26 sabotaggi, nel registro di `docs/avanzamento.md`. Una prova che non vedeva il suo sabotaggio è stata rafforzata: il paziente fermo durante la registrazione.

Non provato:

- come l'ASL tratta una prestazione eseguita dal medico di prima dopo la nuova scelta del paziente in AURA, che vale subito (art. 40), e prima di «Sposta». Nel programma va nella distinta del medico che l'ha eseguita; le fonti non dicono come l'ASL la controlla;
- il catalogo dell'archivio della distinta quando i due archivi hanno ASL diverse: nella prova i due archivi hanno lo stesso catalogo;
- il SAR vero e il Sistema TS veri;
- WebKit e Firefox anche in locale, oltre che nella CI (D241).

**D241 · WebKit in locale e riquadro della dimostrazione.** Simone ha chiesto il 21/11/2026: «Non puoi installarlo? Webkit intendo».

- **Come.** Chromium è già installato in `/opt/pw-browsers`. Le istruzioni di questo ambiente vietano di reinstallare Playwright e di lanciare `playwright install`, che renderebbe Chromium irraggiungibile. WebKit si scarica quindi con la stessa versione di Playwright del progetto (1.63.0) in una cartella a parte, indicata con `PLAYWRIGHT_BROWSERS_PATH`, che Chromium non usa. Le librerie di sistema arrivano da apt (`playwright install-deps`). Lo fa `scripts/browser-locali.sh`, anche per Firefox. Chromium funziona come prima.
- **Rete.** Il download era bloccato dalla rete dell'ambiente: Simone ha approvato l'aggiunta di `playwright.download.prss.microsoft.com`, che vale anche per le sessioni future. Il contenitore si ricrea da zero, quindi WebKit si riscarica a ogni sessione nuova, circa 300 MB, con lo script e solo quando serve. Non l'ho messo nell'avvio della sessione: lo renderebbe lento per tutte.
- **Che cosa ha trovato.** Con WebKit in locale la prova dell'interfaccia è verde, 55 prove su 55. La dimostrazione ha riprodotto il guasto visto su GitHub nella #30: «Ricomincia da capo» non si cliccava, perché il pulsante spariva. Causa: dopo ogni accesso il riquadro della dimostrazione si riduce da sé, e lo fa fino a un secondo dopo, quando rilegge lo stato del servizio. Chi lo apriva in quel secondo, anche a mano, lo vedeva richiudersi. Le prove lo aprivano proprio lì.
- **Correzione.** Il servizio della dimostrazione dice da quando c'è la sessione. Il riquadro si riduce da sé una volta per sessione, ma non se lo si è aperto a mano dopo l'inizio della sessione. Aperto durante l'accesso, prima della sessione, si riduce come prima. La decisione è una funzione pura, provata senza browser (`apps/demo/prove/riquadro.unit.ts`, con le prove della dimostrazione). Le prove della dimostrazione aprono il riquadro in uno stato noto: se è aperto lo riducono, poi lo riaprono a mano.
- **Esito.** Dopo la correzione la dimostrazione è verde in locale con i tre motori, WebKit, Chromium e Firefox: 31 prove ciascuno, 5 sulla decisione del riquadro e 26 nel browser. Firefox si è scaricato con lo stesso script, in un minuto. Simone ha chiesto: «firefox è necessario? se comporta troppo lavoro lasciamo perdere». Resta: non chiede lavoro, perché la prova parte da sola, e su GitHub la dimostrazione era caduta anche con Firefox.

Non provato: il collegamento del pulsante con la decisione si prova solo nella dimostrazione, dove il guasto dipende dai tempi; Safari e Firefox veri, su computer e tablet.

**D242 · Prove di Simone sulla dimostrazione: pulsanti, ricette in attesa della segreteria, ricetta in una schermata.** Simone, il 21/11/2026, provando la dimostrazione: «sistema formattazione pulsante (il + sembra esterno al pulsante). Inoltre non vedo le ricette in attesa da account segreteria. E' normale? Preferirei inoltre che la pagina stessa su una schermata unica, senza dover scendere con il mouse». Poi, con la schermata della ricetta: «facciamo in modo, se la causa è che ogni singolo farmaco apra i suoi menu, che questi pannelli sui singoli farmaci si aprano solo cliccando nel dettaglio del farmaco, non voglio che si debba fare scrolling».

- **Pulsanti.** I pulsanti avevano una larghezza minima di 44 px, e quel minimo toglie quello automatico degli elementi flessibili. Accanto a un testo lungo, come la riga del farmaco con ditta e prezzi, il pulsante si stringeva sotto la misura del suo contenuto e il «+» usciva dal bordo. Ora i pulsanti non si stringono: va a capo il testo vicino. La prova dell'interfaccia controlla in ogni pagina che nessun pulsante sia più stretto del suo contenuto. Ha trovato anche «Chiudi tutte» delle cartelle aperte, sul tablet in verticale, ora corretto allo stesso modo.
- **Ricette in attesa e segreteria.** Era voluto: le code le vedeva solo chi firma. La pagina però diceva alla segreteria «Qui sotto le ricette in attesa». Ora la segreteria vede le tre code (da firmare, invii non riusciti, invii senza risposta) in sola lettura. Le vede negli archivi che l'hanno confermata (D181), senza le ricette con una terapia riservata, come nella cartella. Firma ed esito restano del medico (regola 5). L'amministratore senza accesso clinico non le vede. Le righe di una ricetta si leggono dalla cartella, quindi la lettura resta registrata come prima.
- **Ricetta in una schermata.**
  - Ogni farmaco o prestazione in ricetta è una riga chiusa con il nome, su due righe al più, e una sintesi. Nella sintesi ci sono confezioni e posologia; per le prestazioni la quantità e i codici; e le scelte che vincolano il farmacista, se fatte. La riga si apre e si chiude col clic; aperta, il nome si legge intero.
  - Canale del promemoria e oscuramento di nome e indirizzo stanno in «Altre opzioni», una riga che dice la scelta in corso e si apre col clic. L'esenzione resta in vista.
  - Anche le banche dati in uso sono una riga che si apre. Una banca dati più vecchia del previsto si dice anche da chiusa.
  - Sul computer e sul tablet in orizzontale (almeno 901 px di larghezza e 600 di altezza) la pagina è alta quanto lo schermo. Titolo e dati del paziente stanno in una riga; allergie ed esenzioni restano in vista. La ricerca e la ricetta scorrono ciascuna nel suo riquadro; il campo di ricerca e i pulsanti della ricetta restano in vista. Sugli schermi stretti, come il tablet in verticale, la pagina scorre come le altre.
  - Misurato nella dimostrazione con due farmaci, uno dal nome lungo: la pagina non scorre a nessuna delle misure provate; la ricetta sta intera nel suo riquadro a 1280×800 e più. A 1280×720 e 1024×768 scorre la ricetta nel suo riquadro, con i pulsanti in vista.
- **Simbolo e nome.** Simone ha scritto: «Trovo che l'icona del programma, sia nella schermata di accesso che nel programma aperto, sia posizionata più in basso rispetto a "folder"». Simbolo e nome erano centrati come riquadri. Il corpo della cartella pesa in basso, e il nome ha spazio sotto le lettere: il fondo della cartella scendeva 4,25 px sotto la base del nome nella pagina di accesso e 3,25 px nella testata (misurato sui pixel). Ora il segno poggia sulla base del nome: la sua viewBox finisce al bordo in basso del tratto, calcolato dal disegno (`markInk`), e la riga allinea le basi. Così vale a ogni misura e con ogni carattere. Misurato dopo: 0,25 px. Il file del logo con il nome (`con-nome.svg`) è allineato allo stesso modo; le proposte della prima fermata restano come erano.
- **Prove instabili sulle prove su GitHub** (21/11/2026, giri 405, 408 e 411): lo stesso codice era verde in un giro e rosso nell'altro.
  - La prova delle code della segreteria sceglieva il primo paziente del collega. Lo stato dei pazienti dello scenario cambia da un giro all'altro: quando era deceduto, la ricetta non si faceva (R19, giustamente). Ora la prova lo mette in carico prima.
  - Con WebKit, tre clic persi subito dopo il caricamento di una pagina: «Nuova ricetta da capo» (la ricetta inviata restava, e la casella dell'oscuramento bloccata), «Apri la distinta» e «Apri i riepiloghi» (la pagina non si apriva). Le parti che arrivano dopo spostano la pagina: nell'Archivio le impostazioni della segreteria e le medicazioni avanzate, sopra i collegamenti; nella ricetta il promemoria e i «già prescritti», sopra il pulsante. Playwright controlla il bersaglio del clic solo alla pressione: se la pagina si sposta prima del rilascio, il rilascio cade su un altro elemento, il clic non arriva e la prova non dà errore. Il meccanismo è riprodotto con una pagina di prova in Chromium, WebKit e Firefox. Ora ogni pagina della prova, dopo un caricamento o un ricaricamento, aspetta che la rete taccia da mezzo secondo, i caratteri e due fotogrammi; «Nuova ricetta da capo» usa l'aiuto che dice che cosa resta bloccato. La prima correzione copriva solo le pagine aperte con l'aiuto `gotoNewPage`: il giro 411 è caduto su un caricamento semplice, e l'attesa ora vale per tutti.
  - Nell'uso vero lo stesso spostamento può far perdere un clic a chi preme mentre la pagina finisce di caricarsi; non è un difetto delle regole né dei dati.
- **Banca dati dei farmaci nella dimostrazione.** Simone ha chiesto: «Il database sui farmaci è infinitamente ristretto rispetto all'originale o sbaglio?». Non sbaglia. La dimostrazione usa le banche dati d'esempio delle prove: 13 confezioni dell'anagrafica AIFA, mentre il file vero letto il 18/11/2026 ne ha 160.101. Il programma vero importa i file completi (`pnpm banche-dati:aggiorna`). Una dimostrazione con più farmaci è una domanda per la fermata.

Non provato: i lettori di schermo veri sulle righe che si aprono; Safari e Firefox veri; schermi più bassi di 600 px, dove la pagina scorre come prima; la ricetta specialistica con molte prestazioni, che scorre nel suo riquadro.

**D243 · Risposte della fermata dopo la #30.** Simone ha risposto il 21/11/2026, con il pulsante:

1. **Via alla #30**: «Via, unisci». Unita a `main` (commit 799d009) con le 14 verifiche su GitHub verdi, anche con WebKit e Firefox.
2. **Più farmaci nella dimostrazione**: «Resta l'estratto, ma poi ricordami che dobbiamo integrare il database». Nella dimostrazione restano le 13 confezioni d'esempio. Alla ripresa si ricorda a Simone di integrare il database dei farmaci; che cosa vuol dire di preciso (tutta l'anagrafica AIFA nella dimostrazione, o altro) si chiede a lui allora. Ricordato alla ripresa del 23/11/2026; risposta di Simone: «Più avanti».
3. **Pausa**: chiesta da Simone il 21/11/2026, dopo le correzioni delle prove instabili («Dopo queste lavorazione, pausa»).

**D244 · La cartella in una struttura sola: fascia del paziente, menu sempre in vista, contenuto che scorre.** Richieste di Simone durante la pausa del 22–23/11/2026 (`docs/avanzamento.md`, punti 6–9), poi, guardando le schermate: «una volta nel suo menu ha poco senso che nome e cognome si ripetano in grassetto togliendo spazio utile alla pagina»; «va bene tenerlo nella fascia, ma più piccolo. Ottimizza gli spazi. Inoltre il nome dello studio medico può stare in alto a destra (all'opposto del logo e del nome di Folder), per non togliere spazio utile alla pagina»; «il pulsante "nuova ricetta" su sfondo blu è incomprensibile».

- **Fascia del paziente**, uguale in ogni pagina della cartella: nome e cognome piccoli come gli altri dati, età, sesso, nascita, codice fiscale mascherato, stato; sotto, allergie ed esenzioni in corso. Le pagine non la ripetono: le passano i dati che hanno già caricato, perché ogni lettura della cartella resta nel registro degli accessi (una lettura in più per la fascia sarebbe un accesso in più).
- **Esenzioni in corso**: valide oggi (dal ≤ oggi ≤ al, o senza scadenza), una per codice (quella che dura di più), con la descrizione del catalogo delle esenzioni in vigore e la scadenza. Le scadute e le future restano nei dati amministrativi, non nella fascia. Il campo `esenzioniInCorso` si aggiunge alla risposta della cartella; `esenzioni`, che usano i moduli, non cambia.
- **Menu della cartella sempre in vista**: una colonna a sinistra da 1100 px di larghezza, una striscia sotto la fascia più in stretto (la voce aperta entra nella striscia da sé). In testa le scorciatoie per prescrivere, prima nel riepilogo: «Nuova ricetta» (il pulsante principale, bianco su blu), «Specialistica», «Certificati»; poi «Riepilogo» e le voci nell'ordine di prima, con «Esami» accanto a «Parametri». La voce aperta è gialla, come le selezioni (D69). Prima «Nuova ricetta» aveva il testo scuro sul blu: lo stile delle voci, scritto dopo, vinceva su quello del pulsante. La prova di accessibilità (axe-core) controlla i contrasti in ogni pagina della cartella.
- **Una schermata**: sul computer e sul tablet in orizzontale (da 901×600 px in su, solo sullo schermo) la pagina è alta quanto lo schermo; scorrono il contenuto e, se serve, il menu, ciascuno nel suo riquadro. Ogni voce nuova riparte dall'alto del riquadro; un indirizzo con l'ancora va all'ancora. Il titolo della pagina è il nome della voce («Riepilogo», «Parametri»): il percorso «Pazienti / nome» non serve più, perché il nome sta nella fascia e il menu è in vista.
- **Sezioni una alla volta** (punto 8: «preferirei si aprissero solo i relativi sottomenu cliccati e non tutti»): i dati amministrativi e l'Archivio mostrano solo la sezione scelta, con i pulsanti delle sezioni come in Strumenti, che già funzionava così (quello aperto resta premuto, in giallo). La sezione aperta sta nell'indirizzo: «#aura» per i dati amministrativi, perché i collegamenti di Oggi portano già lì, e «?sezione=…» per l'Archivio, come in Strumenti. Senza indicazione si apre la prima: l'identità, e che cosa vede la segreteria.
- **Testata del programma**: il nome di chi è entrato in alto a destra, con la postazione (dove vanno le stampe, D180); ruoli, credenziali, password ed «Esci» nel menu che si apre col clic sul nome. Marchio, menu e nome stanno in una riga quando ci stanno: la cornice misura lo spazio, perché nomi, contatore e caratteri cambiano la larghezza che serve. Altrimenti marchio e nome restano sulla prima riga e il menu va sotto, intero. Con la dimostrazione: una riga da 1280 px per il medico, da 1180 per la segreteria.
- **Stampa**: fascia, menu e testata non vanno sul foglio; la schermata unica vale solo sullo schermo, così una pagina stampata in orizzontale esce intera.
- **Dimostrazione**: il pulsante ridotto «Dimostrazione» con il codice copriva «Solo pazienti inventati…» e il fondo del contenuto (Simone: «o sposti la dicitura verso il centro a fondo pagina, o sposti il contenuto che ne resta coperto»). Ora sta dentro il piede, in basso a destra: il piede è alto quanto il pulsante con un margine e gli lascia a destra il posto della sua larghezza. Al centro non c'era posto sul tablet in verticale.

Non provato: i lettori di schermo veri sul menu del nome e sulla striscia del menu della cartella; Safari e Firefox veri; schermi più bassi di 600 px, dove la pagina scorre come prima.

**D245 · Farmaci prescritti: l'ultima ricetta a colpo d'occhio, dalla più recente.** Richiesta di Simone del 23/11/2026: «nella lista dei farmaci (prescritti) di ogni paziente (in ordine decrescente di data prescrizione) deve essere indicata a colpo d'occhio la data e la q.tà dell'ultima prescrizione». Prima la data dell'ultima ricetta stava, piccola, nella riga dei conti; le confezioni non c'erano; l'ordine era per nome.

- **Ultima ricetta**: la più recente prescritta davvero, inviata o su carta (le bozze e le annullate no), con le confezioni della voce in quella ricetta (più righe dello stesso farmaco si sommano). Conta anche una ricetta fatta con un altro programma (tappa 15), se è più recente; nello stesso giorno vale la nostra, perché quella passata non dice l'ora. Una ricetta passata può non dire le confezioni: si scrive «confezioni non indicate».
- **In vista**: una colonna «Ultima ricetta» su ogni riga, con il giorno in neretto e le confezioni sotto, allineata da una riga all'altra; sui telefoni va sotto il nome.
- **Ordine**: dall'ultima ricetta più recente; le voci mai prescritte in fondo; a parità, per nome. Restano i tre gruppi della D152 (terapie in corso, sospese o concluse, prescritti senza terapia): l'ordine vale dentro ogni gruppo, così le terapie in corso restano in testa. Se Simone preferisce un elenco solo, è una domanda per la fermata.
- Il giorno si calcola nel fuso dello studio.

**D246 · Farmaci prescritti dentro «Nuova ricetta», una riga per farmaco con i dettagli che si aprono col «+»; legenda piccola a due colonne.** Richiesta di Simone del 23/11/2026, guardando le schermate: «Se puoi rimpicciolisci la legenda, puoi anche incolonnarls su due colonne sulla destra alla stessa altezza di dov'è adesso. I farmaci prescritti possono stare nel menu nuova ricetta. Lo storico sta all'interno di ciascun farmaco. È i dettagli sul farmaco occupano ancora troppo spazio. È bene che ci siano, ma a parte i dati principali (farmaco, quantità, se in cronica eccetera...), il resto si consulta premendo sul farmaco (o su un "+" che indica nativamente l'apertura di un menu o sottomenu)».

- **Dove**: l'elenco dei farmaci prescritti sta nella pagina «Nuova ricetta», sotto la ricerca, al posto di «Dalla terapia in corso». La voce «Farmaci prescritti» esce dal menu della cartella. La pagina intera resta: ci sono le ricette fatte con altri programmi, che lì si registrano e si annullano (tappa 15). Ci si arriva dal collegamento sotto l'elenco e dal riepilogo, e il menu resta evidenziato su «Nuova ricetta». Scelta mia: registrare o annullare una ricetta passata non è un lavoro da fare mentre si prescrive.
- **Una riga per farmaco**: in vista il nome, con il «+» davanti; come si prende (cronica, ciclo con data di fine, al bisogno, oppure «Senza terapia»; S o H in breve, con la parola intera per chi usa un lettore di schermo; sospesa, conclusa, riservata); l'ultima ricetta con il giorno e le confezioni (D245).
- **Col «+», o col clic sul nome, si apre il resto**: principio attivo, AIC, nota AIFA, i conti delle ricette con le confezioni degli ultimi dodici mesi, la fine del ciclo, il motivo della sospensione. Poi lo storico dentro il farmaco: le ultime cinque ricette con data, confezioni, stato e NRE, comprese quelle fatte con altri programmi. Infine il collegamento allo storico completo o alla scheda della terapia. Aperta la riga, il «+» diventa «−» e il pulsante lo dice (aperto o chiuso) anche a chi usa un lettore di schermo. Lo storico si legge dal servizio solo quando la riga si apre.
- **«Aggiungi» sulla riga**: per una terapia in corso aggiunge la riga con la sua posologia, come faceva «Dalla terapia in corso». Per un farmaco prescritto senza terapia, se ha l'AIC, aggiunge il farmaco con la nota AIFA, senza posologia. Le terapie sospese o concluse non si aggiungono da qui: si riprendono dalla loro scheda (D81). I farmaci senza AIC (prescritti per principio attivo, o con un altro programma) si cercano nella banca dati.
- **Ordine nella ricetta**: un elenco solo, con i gruppi della pagina uno dopo l'altro: le terapie in corso, poi quelle sospese o concluse, poi i farmaci prescritti senza terapia; in ogni gruppo dall'ultima ricetta più recente (D245). Scelta mia: chi prescrive cerca prima le terapie in corso, che si aggiungono con un clic; una terapia sospesa con una ricetta recente non passa davanti. L'ordine dentro i gruppi o in un elenco solo resta la domanda per la fermata, già scritta nella D245.
- **La riga si adatta alla larghezza dell'elenco**, non dello schermo. Nella colonna stretta della ricetta va su tre righe: il nome per intero; il tipo; l'ultima ricetta, con il pulsante accanto. Nella pagina intera l'ultima ricetta resta nella sua colonna allineata (D245).
- **Legenda**: più piccola (13 px invece di 14, campioni più piccoli), in due colonne di tre voci, a destra del titolo. Nella pagina dei farmaci prescritti sta sulla riga del titolo. Nel riepilogo il riquadro è stretto: la legenda va subito sotto «Terapia in corso», dove stava prima, ma a destra. Il titolo «Legenda dei colori» non si vede più, ma resta per chi usa un lettore di schermo.
- **Riepilogo**: tolto il pulsante «Scheda e storico» dalle righe della terapia, perché il nome porta già alla scheda.
- **Due correzioni trovate dalla prova completa**, che la prova a filtro non vedeva. Primo: il riquadro del contenuto della cartella (D244) ora si raggiunge da tastiera, per scorrerlo con le frecce quando non ha collegamenti o campi; axe-core lo segnalava sullo storico lungo di un farmaco. Secondo: la riga chiusa dice «con un altro programma» sotto l'ultima ricetta, quando viene da lì, come nella D245.

Non provato: i lettori di schermo veri sul «+» e sulla legenda; Safari e Firefox veri (le prove usano i motori WebKit e Firefox di Playwright).

**D247 · Fermata dopo la #31: audit alla fine, con Cowork; ordine dentro i gruppi; database dopo i punti 1–4.** Simone ha risposto con il pulsante il 23/11/2026, dopo avere chiesto di fare in fretta.

- **Via alla #31**: «Via, unisci». Si unisce con le prove su GitHub verdi.
- **Audit dall'esterno**: «Cowork, a meno che aspettiamo che Folder, al netto del collaudo finale, sia chiuso e quindi attendiamo audit. Che ne dici?». Scelta: l'audit si fa con Cowork, una volta sola, quando il programma è chiuso a parte il collaudo finale, cioè dopo i punti 1–4 e il database dei farmaci. Motivo: le pagine che cambieranno (Ricette, ricetta del medico in un passo, anteprima del PDF) sono proprio quelle che un audit di oggi guarderebbe, e il lavoro andrebbe rifatto. Il testo per Cowork si prepara allora, sulle pagine nuove. Qui non parte nessun agente (regola di `CLAUDE.md`).
- **Ordine dei farmaci prescritti**: «Dentro i gruppi», come ora, nella pagina e nella ricetta (D245, D246).
- **Database dei farmaci nella dimostrazione** (D243): «Dopo i punti 1-4. Ma tieni a mente cosa resta da fare». L'elenco in ordine è in `docs/avanzamento.md`, «Che cosa resta da fare, in ordine».

**D248 · Nelle righe dei farmaci niente parola del tipo: lo dicono colore e tratto della barra, spiegati dalla legenda.** Richiesta di Simone del 23/11/2026: «Aggiungere le diciture alla legenda (es. Cronica quando c'è già lo sfondo) non ha senso e aumenta lo spazio utilizzato».

- **Tolte dalle righe** le parole «Cronica», «Ciclo con data di fine», «Al bisogno»: nei farmaci prescritti (pagina e ricetta) e nella terapia in corso del riepilogo. Restano le parole che il colore non dice: «Senza terapia», «Sospesa», «Conclusa», «Riservata», S e H.
- **Il colore da solo non basta** a chi distingue male i colori (WCAG 1.4.1, nei requisiti con WCAG 2.2 AA). Per questo la barra a sinistra ha un tratto per tipo: continuo la cronica, doppio il ciclo, a puntini al bisogno; grigio continuo ciò che non è in corso. La legenda mostra gli stessi tratti, con campioni un po' più alti perché il doppio e i puntini si vedano. Non serve spazio in più nella riga.
- **Per chi usa un lettore di schermo** la parola del tipo resta, nascosta alla vista.

Non provato: come si vedono i tratti su schermi a bassa risoluzione e in stampa; i lettori di schermo veri.

**D249 · «Aggiungi» su ogni farmaco, più farmaci in vista e un'ombra dove c'è altro sotto.** Richieste di Simone del 23/11/2026, provando la dimostrazione su un MacBook: «vedo che ci sono solo 2 farmaci tra cui scegliere»; «se clicco su "tutti i farmaci prescritti" scompare il pulsante aggiungi sui farmaci»; «Temo che il menu laterale impedisca che tutto resti su una schermata. Tuttavia mi piace che sia laterale, dobbiamo solo ottimizzare gli spazi»; poi «"aggiungi", scritto anche più piccolo, deve stare su ogni farmaco. Gli ultimi farmaci in elenco devono essere il più possibile e quelli che non ci stanno come giustamente suggerivi in elenco a scorrimento con scrolling».

- **Perché «solo 2 farmaci»**: a 1440×780 (MacBook Air 13" con la barra del browser) il riquadro di sinistra della ricetta scorre per conto suo, ma su Mac la barra di scorrimento non si vede finché non si scorre. Il terzo farmaco c'era, sotto, e niente lo diceva. In larghezza lo spazio non manca (1121 px per il contenuto, con il menu laterale): mancava l'altezza.
- **«Aggiungi» su ogni farmaco**, nella ricetta e nella pagina «Tutti i farmaci prescritti», scritto più piccolo, con il bersaglio sempre di 44 px. La terapia in corso entra con la sua posologia e nel suo storico. Una terapia sospesa o conclusa, o un farmaco prescritto senza terapia, entra come farmaco, senza posologia: per confezione se ha l'AIC, altrimenti per principio attivo, o per nome se manca anche quello. Che cosa manca lo dicono i controlli della ricetta. Cambia la D246, che non dava «Aggiungi» alle terapie sospese o concluse e ai farmaci senza AIC.
- **Dalla pagina intera** «Aggiungi» mette il farmaco nella ricetta in corso del paziente, quella ricordata nella scheda del browser (D68), e apre la ricetta. Se la ricetta è già preparata non aggiunge niente: il pulsante è spento e la pagina dice perché.
- **Più farmaci in vista**: nella colonna stretta la riga ha due livelli, cioè nome e «Aggiungi» sulla stessa riga, poi in piccolo le etichette e l'ultima ricetta. Il tipo di ricetta sta in una riga; il nome del gruppo resta solo per i lettori di schermo.
- **Spazio in altezza**: titoli delle voci più piccoli, meno margine sopra e sotto il contenuto, piede e barra delle cartelle aperte più bassi, menu più fitto. Il menu resta laterale. I bersagli restano di 44 px, così a 780 px di altezza le 18 voci non stanno tutte: il menu scorre.
- **Un'ombra in fondo** a ogni riquadro che scorre e ha altro sotto: l'elenco della ricetta, il contenuto della cartella, il menu. Sparisce quando si arriva in fondo. Su Mac sostituisce la barra che non si vede.
- **La riga aperta resta nel suo riquadro**: nella colonna della ricetta le ultime ricette del farmaco, in una tabella a quattro colonne, uscivano a destra già dalla D246, con l'NRE tagliato (segnalato anche da Simone). A 1100 px il riquadro dei dettagli è largo 281 px e la tabella ne vuole almeno 333. Ora c'è una riga per ricetta («24/11/2026 · 1 confezione · Inviata · NRE …») che va a capo fra un dato e l'altro e mai dentro un dato: l'NRE resta intero. La tabella intera resta nello storico completo. Non si è scelto di far scorrere la tabella di lato perché su Mac la barra di lato non si vede.

Non provato: un MacBook vero e Safari vero (le prove usano WebKit di Playwright a 1440×780); schermi più bassi di 700 px.

**D250 · Le confezioni si scelgono dove si aggiunge il farmaco, e il totale in ricetta cambia con loro.** Richiesta di Simone del 23/11/2026: «bisogna poter prevedere la quantità di confezioni da aggiungere, che ovviamente deve impattare sul counter».

- **Quantità di partenza**: la terapia in corso entra con le «Confezioni per ricetta» della sua scheda, come già faceva «Ripeti le terapie scelte». Prima «Aggiungi» metteva sempre una confezione. Gli altri farmaci entrano con una.
- **«− N +» al posto di «Aggiungi»**: un farmaco già in ricetta non si aggiunge una seconda volta. Al posto di «Aggiungi» c'è «− N conf. +», che cambia le confezioni della sua riga. Vale nella ricerca, nei farmaci prescritti e nell'elenco di ripiego. «Lo stesso farmaco» vuol dire la stessa terapia; altrimenti la stessa confezione (AIC); senza AIC lo stesso nome. Almeno una confezione: la riga si toglie dalla ricetta con «Togli dalla ricetta». Al massimo 99, come il campo della riga. Dalla pagina «Tutti i farmaci prescritti», «Aggiungi» su un farmaco già in ricetta apre la ricetta senza ripeterlo.
- **Totale in ricetta**: sotto «In ricetta» il totale delle confezioni di tutte le righe, che cambia a ogni «−», «+» o correzione del campo della riga. È il numero che contano i limiti per ricetta (R2–R4) quando si prepara la ricetta. Il limite non si scrive nell'interfaccia: i valori delle regole sono dati versionati (regole di `CLAUDE.md`), e lo dicono i controlli.
- **Il contatore delle confezioni (R11)** conta le confezioni delle ricette inviate, quindi anche quelle scelte qui. Oggi però non calcola mai la copertura: le unità per confezione non vengono da nessuna banca dati che abbiamo (D59). Come averle è una domanda per la prossima fermata.

Non provato: lettori di schermo veri sul «− N +»; Safari vero.

**D251 · Via anticipato alla #32 e fine della sessione del 23/11/2026.** Simone, prima che finissero le verifiche: «Ti autorizzo sin da ora a unire. A domani». La #32 è stata unita il 24/11/2026 (commit 1350cde), con le 14 verifiche su GitHub verdi sull'ultimo commit (6e4c3a8). Prima, con WebKit, una prova della #32 cadeva e ne trascinava altre tre: i clic su «−» e «+» facevano scorrere fino in fondo il riquadro della ricerca. In fondo il segno «c'è altro sotto» giustamente non c'è, e la prova lo cercava lì. La prova ora riporta il riquadro in cima prima di controllare; riprodotta e verificata in locale con WebKit. Si riprende dalla domanda sulle unità per confezione del contatore R11 (D250), poi dall'ordine concordato in `docs/avanzamento.md`.

**D252 · Unità per confezione dall'anagrafica AIFA.** Domanda della fermata sul contatore R11 (D250); risposta di Simone del 24/11/2026: «AIFA. La banca dati con licenza verificherà eventuali discrepanze. Tienilo a mente».

- **Da dove**: la colonna «DESCRIZIONE» dell'anagrafica AIFA delle confezioni, già importata come `pack`. Si legge il numero che apre l'ultima parte, dopo l'ultimo «- », solo se lo segue «compresse», «capsule» o «bustine» (al singolare o al plurale). Il trattino dentro il materiale del blister («PVC-PE-PVDC») non separa le parti.
- **Che cosa non si legge**: penne, fiale, flaconcini, flaconi in millilitri, confezioni come «2 BLISTER DA 14 COMPRESSE». Restano non note: nessun numero ricostruito.
- **Stessa unità della posologia**: il numero conta per R11 e R4 solo se la posologia della terapia è nella stessa unità («compressa» o «compresse»). Se la posologia è in gocce o in unità, o non ha l'unità, il contatore resta fermo e lo dice, come prima.
- **Le regole non cambiano versione**: cambia il dato che arriva alle regole, non il loro comportamento. La nota «finché mancano, il contatore non si calcola» resta vera per le confezioni che non si leggono.
- **Da tenere a mente**: con la banca dati con licenza si confronteranno le unità lette da AIFA con le sue, per trovare le differenze.

Non provato: l'anagrafica AIFA intera (solo il file d'esempio).

**D253 · Anteprima del promemoria prima della firma.** Punto 1 delle richieste della pausa: «il promemoria con "Bozza – non valida" al posto dell'NRE».

- **Che cosa**: il promemoria del modello del 2024 (D217), costruito dalla ricetta com'è al momento, con «BOZZA – NON VALIDA» nel riquadro dell'NRE al posto dei due codici a barre e «—» al posto del codice di autenticazione. Il codice fiscale a barre e tutti gli altri campi restano: si vede il foglio vero.
- **Quando**: per le ricette SSN in bozza, da firmare o non riuscite. Dopo l'invio c'è il promemoria vero; la ricetta bianca non ha anteprima, perché il suo promemoria lo produce il SAC.
- **Il medico**: chi ha già firmato; altrimenti il medico che guarda; per la segreteria il medico scelto dal paziente, scelta in corso e non annullata. Senza, nessuna anteprima e il messaggio lo dice: il promemoria porta il codice fiscale del medico e non si inventa.
- **Non è una consegna**: non entra in `reminder_delivery` e non si salva; si rifà a ogni richiesta. L'accesso alla cartella resta nel registro, con l'azione «anteprima_promemoria».
- **Dove**: accanto a «Firma e invia», nella ricetta e nella coda «da firmare».

Non provato: stampa su carta; Safari e Firefox veri.

**D254 · Ricette confermate nella pagina Ricette, con «Archivia ricette confermate».** Punti 2 e 3 delle richieste della pausa. Le parole di Simone: «è sufficiente che nell'elenco "ricette" ci siano quelle da confermare, confermate (dal medico per ricetta fatta dal medico stesso o confermate quelle della segreteria), non confermate o non accolte».

- **Le parti della pagina**: «Da firmare» (da confermare), «Confermate» (nuova), «Invii non riusciti» e «Invii senza risposta» (non accolte, o con l'esito ancora da sapere). Le ricette del medico e quelle preparate dalla segreteria stanno insieme: la conferma è sempre la firma del medico.
- **Confermate**: le ricette inviate, con l'NRE, e quelle stampate sulla ricetta rossa, non ancora archiviate. Per le inviate c'è «Stampa e invio del promemoria», che apre lo stesso pannello della ricetta: promemoria completo o solo NRE, email al paziente o al delegato. La ricetta rossa no: il foglio stampato è già la ricetta.
- **Chi le vede**: come le altre code (D242). Il medico le vede negli archivi dove firma, la segreteria negli archivi che l'hanno confermata. Senza le ricette con una terapia riservata dove le riservate non si leggono.
- **Archivia per tutto lo studio, non per persona**: la pagina è l'elenco di lavoro dello studio. Un archivio per persona lascerebbe alla segreteria ricette già chiuse dal medico. Si archiviano solo le confermate che chi lo chiede vede: il titolare non tocca quelle del collega.
- **Che cosa cambia**: solo l'elenco della pagina. Stato, promemoria e consegne restano; la ricetta resta nello storico del paziente, con il suo promemoria. Si scrivono chi ha archiviato e quando. Due richieste insieme non contano due volte la stessa ricetta.
- **Niente «togli dall'archivio»**: ciò che serve dopo è nello storico del paziente.

Non provato: Safari e Firefox veri; la stampa su carta dal menu della pagina.

**D255 · Ricetta del medico in un passo.** Punto 4 delle richieste della pausa: «quando prescrive il medico, la conferma è la sua. Oggi sono due clic, «Prepara la ricetta» e poi «Firma e invia». L'invio con le credenziali del medico resta obbligatorio».

- **Per il medico** il pulsante della ricetta è «Firma e invia»: salva la ricetta, la controlla con le regole di prescrizione e, se il controllo non ha nulla da dire, la invia con le credenziali del medico. È lo stesso invio di prima: stessi controlli nel servizio, stesso registro, stesse credenziali. Senza credenziali o senza codice di sessione l'invio non parte e il messaggio porta a «Credenziali dei servizi».
- **Quando ci si ferma**: con un problema qualsiasi del controllo, anche solo informativo, l'invio non parte e il pannello lo dice: «La ricetta non è ancora partita». Fa eccezione l'informazione R1, «la ricetta vale 30 giorni»: c'è in ogni ricetta SSN e non chiede nulla al medico; se fermasse, il passo unico non ci sarebbe mai (lo ha mostrato la prova nel browser). Le altre informazioni (R11 sul contatore, R21 sulle carenze, R22 sulle confezioni sospese) fermano: possono far cambiare la ricetta prima dell'invio. Il medico vede i controlli, conferma le note o scrive i motivi, e firma con il pulsante del pannello. Chi firma vede sempre i controlli prima (D230). Ci si ferma anche se il controllo non riesce; «Controlla di nuovo» poi non firma da sé.
- **«Salva in bozza»** resta accanto, per il medico che vuole l'anteprima del promemoria (D253) o firmare dopo: è il percorso di prima.
- **Una volta sola**: il passo unico vale al momento del clic. Tornando su una bozza, il medico vede i controlli e firma con il pulsante.
- **La segreteria** non cambia: «Prepara la ricetta», poi «Manda alla firma del medico».
- **«Ricomincia» accanto al titolo «In ricetta»**: con tre pulsanti in fondo, a 1280 px «Ricomincia» andava a capo e toglieva spazio alla ricetta (lo ha mostrato la schermata). Svuota la lista, quindi sta con la lista; in fondo restano «Firma e invia» e «Salva in bozza», in una riga. La prova nel browser lo controlla a 1280 px.

Non provato: Safari e Firefox veri; le credenziali vere del Sistema TS.

**D256 · Risposte della fermata dopo la #33 (24/11/2026).** Simone ha risposto con il pulsante.

- **Via**: «Unisci». Pull request #33 unita in `main` (commit 8c91d72) con le 14 verifiche su GitHub verdi.
- **Ricetta del medico in un passo**: «Ok Tutto tranne R1 con pulsante che faccia confermare comunque il medico per procedere». Il passo unico si ferma su ogni problema dei controlli tranne la R1, come in D255. Quando si ferma, il medico procede solo con un pulsante di conferma esplicito, «Ho visto i controlli: firma e invia», non con lo stesso «Firma e invia» di prima.
- **Database dei farmaci nella dimostrazione**: «Ok classe A e h ma tenendo a mente che tutto il resto sarà da integrare». Nella dimostrazione i rimborsabili di classe A e H dalle liste AIFA. Il resto dell'anagrafica (classe C, senza obbligo di prescrizione, confezioni non rimborsate) resta da integrare: è annotato in «Che cosa resta da fare».

**D257 · Farmaci di classe A e H nella dimostrazione, con le ricette già inviate.** Risposta di Simone alla fermata dopo la #33 (D256): «Ok classe A e h ma tenendo a mente che tutto il resto sarà da integrare».

- **Che cosa entra**: le liste intere di AIFA di classe A (10.766 righe) e H (2.487) del 30/6/2026, e le 13.053 confezioni autorizzate dell'anagrafica del 20/11/2026 con un codice AIC in una delle due liste, senza cambiare un byte. Altri 200 codici delle liste del 30/6 non sono più nell'anagrafica e restano solo nelle liste. Restano anche le 13 confezioni d'esempio, che servono alle prove e alle simulazioni (confezione sospesa, farmaco fuori dalle liste).
- **Come entra**: gli estratti compressi stanno in `apps/demo/dati/aifa/` (850 KB), con `LEGGIMI.md` e le impronte in `SHA256SUMS`. Lo script è `apps/demo/scripts/estrai-aifa.py`. Alla costruzione prendono il posto dei file del sito d'esempio; `sync/` e l'importazione restano quelli veri. La prova delle provenienze ammette in quella cartella solo gli archivi elencati, e controlla che il contenuto abbia l'impronta scritta.
- **Peso**: il database della dimostrazione passa da 8 a 12,9 MB. L'artifact accetta 16 MB per file: la costruzione ora si ferma prima di pubblicare un file più grande.
- **Ricette già inviate**: ogni paziente del medico con terapie croniche ha una ricetta inviata nei giorni scorsi, con l'NRE, il codice di autenticazione di una serie del simulatore che i nuovi invii non usano, e il controllo delle regole. È già archiviata (D254), quindi non affolla le confermate. Le date non vanno prima della prima versione delle regole (18/11/2026): una ricetta del programma ha sempre il controllo in vigore quel giorno. Prima di quella data ci sono le ricette di altri programmi, già nei dati dimostrativi (D176).
- **Principio attivo nei risultati**: con la banca dati intera, cercando «ramipril» uscivano prima i marchi (ALAMUT, KRUPIL…) senza il principio attivo. Nella ricetta e nella scheda della terapia il risultato mostra il principio attivo quando il nome non lo contiene, come già la ricerca delle banche dati.
- **Da tenere a mente**: classe C, farmaci senza obbligo di prescrizione e confezioni non rimborsate non ci sono. Sono da integrare.

Non provato: Safari e Firefox veri con il database più grande, che è più lento da caricare; tablet veri.

**D258 · Unione della #34 e audit con Cowork con le istruzioni preparate.** Risposte di Simone alla fermata dopo la #34: «Unisci (Consigliato)» e «Prepara istruzioni (Consigliato)».

- **Via**: pull request #34 unita con le verifiche su GitHub verdi. Prima dell'unione, due inciampi della CI. Una prova instabile: nella prova della ricetta in un passo, dopo l'invio compare il pannello del promemoria, che legge preferenze di stampa, recapiti e consegne; il servizio finto della prova rispondeva con un oggetto vuoto e, secondo i tempi, il pannello cadeva (errore non gestito in uno dei due giri della CI). Ora la prova risponde con dati della forma giusta. Il programma non cambia. Poi, nel giro dopo la correzione, la prova dell'interfaccia con Firefox si è fermata senza scrivere nulla per 20 minuti, mentre l'altro giro dello stesso codice era finito in 4 minuti e mezzo: annullata e rilanciata una volta, è finita in 4 minuti e mezzo.
- **Audit**: le istruzioni sono in `docs/audit-cowork.md`: che cosa è il programma, dove si prova (dimostrazione, utenti, dati), quindici aree da guardare, che cosa non fare, come scrivere il resoconto (difetti e suggerimenti in due tabelle, con la gravità). Cowork legge e prova, non modifica nulla; lo fa partire Simone. Il resoconto torna qui: ogni punto si verifica, i difetti veri si correggono, il resto si annota.
- **CI**: il giro bloccato non diceva dove, perché vitest scrive i risultati di un file solo alla fine. Ora i lavori con i browser scrivono ogni prova appena finisce (`--reporter=verbose`) e hanno un tempo massimo: 20 minuti per l'interfaccia e la dimostrazione, 30 per lint, tipi e prove, contro i 5–7 di un giro normale; prima il limite era quello di GitHub, sei ore. Il tempo massimo non è stato provato con un sabotaggio (servirebbe una prova bloccata apposta per venti minuti): è il meccanismo di GitHub. La scrittura di ogni prova appena finisce è provata in locale con tre prove lente.
- **Dopo**: con il resoconto di Cowork, le correzioni; poi il collaudo finale (D247). Restano da integrare nella dimostrazione classe C, farmaci senza obbligo di prescrizione e confezioni non rimborsate (D257).

**D259 · Audit di Cowork sulla dimostrazione v23: ogni punto verificato, i difetti veri corretti.** Il resoconto (32 difetti, nessuno che blocca, 15 importanti e 17 minori; 12 suggerimenti) è tornato il 24/11/2026. Ogni punto è stato rifatto sul codice: tutti e 32 i difetti sono veri e sono corretti, con una prova e il suo sabotaggio. Dei 12 suggerimenti dieci sono fatti, S2 con una scelta tecnica scritta qui; due restano domande per la fermata (S3, S10), insieme alla regola del punto 28. Le scelte:

- **Ricetta con un blocco** (1, 2, 26): con un controllo che blocca (R2, R14, R19…) la firma è spenta e la pagina dice che cosa correggere e dove; la nota AIFA (R7) resta una conferma con la casella. Dopo l'arresto «Modifica la ricetta» annulla la bozza, con il motivo, e rimette in modifica le righe di prima: una bozza nel servizio non si modifica, si annulla e se ne prepara un'altra, così il registro resta intero. «Nuova ricetta da capo» annulla la bozza lasciata, e «Ricomincia» toglie anche l'errore del tentativo di prima (19). Un farmaco senza terapia entra fra i prescritti solo con una ricetta inviata o stampata: una bozza o una ricetta annullata non è una prescrizione.
- **Segreteria in «Nuova ricetta»** (4): come nei requisiti, la segreteria prepara solo le ripetizioni delle terapie croniche: il servizio accetta la sua bozza se ogni riga è una terapia cronica in corso e non riservata, con farmaco e posologia presi dalla terapia; l'interfaccia le mostra «Aggiungi» solo su quelle e la specialistica resta del medico. La ricetta va sempre nella coda «da firmare» del medico. Il medico convalida sempre e comunque le ricette fatte dalla segreteria (indicazione di Simone del 24/11/2026): la segreteria non firma e non invia mai.
- **Bozze del medico** (3, 17, 24): in Ricette, nella sezione «In bozza», nel numero accanto a Ricette e in Oggi; chi è solo amministratore legge una frase sola; «Nessun invio non riuscito.».
- **Ricerca dei farmaci** (5, 15, 31): il servizio ordina per pertinenza prima del taglio a 30: codice AIC o ATC, poi il solo principio attivo cercato (generici e marchi), poi i nomi che cominciano così, le associazioni in fondo. Con più di 30 risultati la pagina lo dice e chiede di precisare; il numero sta in una riga di stato breve per il lettore di schermo, invece di far leggere tutto l'elenco; ogni «Aggiungi» porta il nome del farmaco.
- **Forma dei numeri** (6): NRE dalle specifiche del Sistema TS del 05/12/2024 (paragrafi 5 e 5.1), NRBE dal Disciplinare tecnico del DM 1/12/2022 (paragrafo 2.4), controllati prima della domanda di conferma, nell'interfaccia e nel servizio. Per il codice di autenticazione, il PIN della ricetta bianca e il protocollo dell'INPS le specifiche lette non danno un formato: si controlla solo che ci siano. **Da completare** con le specifiche di collaudo del CSI e dell'INPS.
- **Consegna su carta** (7): aprire il PDF del promemoria, del foglio con l'NRE, della copia o dell'attestato non è una consegna: resta solo nel registro degli accessi. «Consegnato su carta» lo preme chi ha dato il foglio. Le stampe registrate prima restano con l'esito «stampato».
- **Dati della dimostrazione** (8, 28): le terapie d'esempio hanno la confezione, con AIC e ATC letti dalla lista di classe A del 30/6/2026 e dall'anagrafica del 20/11/2026; la revoca simulata da AURA cade su un paziente in carico, perché la revoca automatica vale solo per gli attivi (D198).
- **Profilo sanitario** (9): «Nessuna … nota» si propone solo con la sezione vuota in cartella; una terapia che non può entrare porta alla sua scheda per completare AIC o ATC.
- **Registro degli accessi** (10): lo legge il titolare, nella cartella e nell'Archivio per tutto l'archivio, con chi, che cosa, esito, postazione e motivo; si vedono le 300 righe più recenti, le altre sono nell'esportazione.
- **Esiti che non si cambiano** (11, S4): «Sposta», «Non spostare» e la conferma del decesso passano da una domanda, come gli invii senza risposta (WCAG 3.3.4).
- **Blocco per inattività** (12): la pagina conta il tempo dall'ultimo tasto, clic, tocco o rotella e allo scadere si copre da sola, chiedendo al servizio di bloccare la sessione. Resta un limite: il servizio conta le richieste, non i tasti; chi scrive a lungo senza che la pagina chieda nulla al servizio, oltre i minuti dello studio, alla richiesta dopo trova la sessione bloccata. Non provato con un utente vero.
- **Tablet in verticale** (13): la ricerca della ricetta scorre nel suo riquadro, alto al massimo metà schermo, con l'ombra se sotto c'è altro: «In ricetta» viene subito dopo, non dopo trenta risultati.
- **Fuoco** (14): dove un'azione toglie o spegne il pulsante premuto, il fuoco va al risultato: la riga aggiunta, la domanda di conferma, l'esito, il primo errore, i controlli dopo «Salva in bozza», l'arresto del passo unico, il campo da riscrivere dopo una password o un codice sbagliati. La domanda di conferma è un componente solo, usato anche per l'esito della ricetta, del certificato e della distinta delle PPIP.
- **Testi** (16–25, 27, 32): sigle e nomi propri restano maiuscoli; accordi e plurali («1 paziente», «è nella coda»); «Attivo fino al»; il punto prima del collegamento; lo stato del paziente in parole nell'elenco; in Oggi «nuova» accanto alla voce e un cambio di medico in una riga sola.
- **Bersagli** (30): un collegamento da solo nel suo paragrafo è alto 44 px, come i pulsanti; l'eccezione di WCAG resta per i collegamenti dentro una frase. La prova dei bersagli ora li misura: prima saltava ogni collegamento dentro un paragrafo, anche da solo.
- **Dimostrazione** (29, S1, S5): il pulsante ridotto sta in fondo al documento, nel posto che il piede gli lascia, e la pagina non gli scorre più sotto; il riquadro dice il passo dell'accesso regionale prima della firma; il pulsante dice di chi è il codice e lo rilegge subito dopo un accesso o un'uscita.
- **Due prove troppo strette** (CI del 24/11/2026, rosse con tutti e tre i browser): la prova del tablet in verticale voleva «In ricetta» a meno di 48 px dalla ricerca, ma fra i due riquadri ci sono 53 px fissi (margine, spazio della griglia, bordo e spaziatura interna); ora controlla che la ricerca sia alta al massimo metà schermo, che il riquadro dopo sia «In ricetta» e la distanza dei margini. La prova del pulsante della dimostrazione contava anche un campo nascosto in fondo a un riquadro che scorre (la scelta del promemoria a 1024×768); ora conta la parte che si vede di ogni comando. I guasti E5 e P1 restano rossi.
- **Suggerimenti fatti**: S6 «Vai a "In ricetta"», che compare quando prende il fuoco; S7 una domanda, con i nomi, prima di archiviare ricette confermate senza nessuna consegna del promemoria (il promemoria resta nello storico delle prescrizioni); S8 negli errori del certificato il codice in fondo, «(codice 24)»: «codice INPS» no, perché alcuni sono del SAC o nomi di campo; S9 «Identificativo nel Fascicolo»; S11 niente Pazienti e Ricette nel menu di chi è solo amministratore; S12 una ricerca per parole, in qualunque ordine, sopra l'elenco del nomenclatore dei presidi.
- **S2, codice QR al primo accesso**: oltre alla chiave da scrivere a mano, il codice QR dell'indirizzo `otpauth` che il servizio già dava. Lo disegna il browser con `uqr` 0.1.3 (licenza MIT, nessuna dipendenza, servito dal nostro dominio come il resto): la chiave non esce dal browser. Scuro su chiaro, con il margine bianco nel disegno. Non provato con le app di autenticazione vere: la prova controlla che il disegno sia quello dell'indirizzo, modulo per modulo.

**Domande per la fermata**, perché toccano i requisiti o una regola già decisa:

1. **Validità della ricetta specialistica** (S10). R1 dei requisiti dice 30 giorni per la ricetta SSN, con la tabella AIFA dei medicinali come fonte, e oggi vale anche per la specialistica. La D.D. 30 ottobre 2026, n. 710 della Regione Piemonte (BU 44 del 05/11/2026, punto 4) conferma, con la DGR 4-4878 del 14/04/2022, 60 giorni per il primo accesso e 180 per gli accessi successivi e l'accesso diretto; per le prestazioni da prenotare il termine vale per la prenotazione. È un conflitto fra i requisiti e una fonte regionale: non si sceglie da soli.
2. **Paziente temporaneo con la scelta cessata in AURA** (28). Oggi la revoca automatica vale solo per i pazienti in carico (D198); il temporaneo resta temporaneo e alla ricetta ha l'avviso R20.
3. **Catalogo delle prestazioni nella dimostrazione** (S3): nella dimostrazione c'è solo una «Visita di prova». La trascrizione del catalogo regionale (D.D. 590/2026 con le modifiche della 710) c'è, ma per D159 non si usa finché qualcuno non la controlla.

Non provato: lettori di schermo veri sul fuoco nuovo e sulla ricerca del nomenclatore; tablet veri in verticale; il codice QR con le app vere; il blocco per inattività con una giornata di lavoro; nella dimostrazione, il codice del pulsante riletto subito dopo un accesso, che non ha una prova a sé (lo copre il giro di ogni secondo).

**D260 · Unione della #35 e risposte della fermata sull'audit.** Risposte di Simone con il pulsante (24/11/2026): «60/180 giorni (Consigliato)», «Revocato in automatico (Consigliato)», «Sì, «da controllare» (Consigliato)», «Unisci (Consigliato)».

- **Via**: pull request #35 unita (commit ecb760f) con le 14 verifiche su GitHub verdi; il branch riparte da `main`.
- **Validità della ricetta specialistica**: dalla versione delle regole 2026-11-24.1, in vigore dal 24/11/2026, R1 dice per la specialistica 60 giorni per il primo accesso e 180 per l'altra tipologia di accesso (accessi successivi e accesso diretto). La fonte è la D.D. 30 ottobre 2026, n. 710 della Regione Piemonte (BU 44 del 5/11/2026), punto 4, che conferma la DGR 14 aprile 2022, n. 4-4878. Il testo è letto di nuovo dal PDF mandato da Simone (pagina 6; impronta in `docs/provenienze.md`). I giorni si contano come per i farmaci, compreso il giorno di compilazione. Il messaggio dice anche che, se la prestazione si prenota, è il termine per prenotare e che la ricetta prenotata in tempo vale fino all'erogazione: il programma lo dice, non lo controlla. Per i farmaci restano i 30 giorni dei requisiti. Le ricette controllate con le versioni di prima restano com'erano.
- **Promemoria della specialistica**: la validità «ai fini della prenotazione» viene dalla stessa regola R1 in vigore alla data della ricetta, secondo il tipo di accesso: 60 giorni per il primo accesso, 180 per gli altri. Prima era sempre 180, il valore delle specifiche di stampa del Sistema TS «se la Regione non ne ha comunicato uno minore»; resta quel valore per le versioni delle regole che non hanno i giorni. Che la Regione li abbia comunicati al Sistema TS si vede al collaudo.
- **Temporaneo con la scelta cessata in AURA**: come chi è in carico (D198), con la scelta del titolare cessata e nessuna in corso il paziente diventa «revocato», da solo, con la variazione in Oggi. Scelta di dettaglio: se poi AURA porta una scelta in corso con una scadenza, il paziente torna «temporaneo», come alla registrazione da AURA (D199); senza scadenza torna «in carico». Una scelta temporanea solo scaduta, non cessata, non cambia lo stato: alla ricetta avvisa la R20, come prima.
- **Catalogo nella dimostrazione**: la trascrizione del catalogo regionale (D.D. 590/2026 e le due date della D.D. 710/2026) entra nella dimostrazione con «controllato da: nessuno», come i presidi (D236), e il riquadro della dimostrazione lo dice. Prende il posto del catalogo d'esempio, nella stessa serie: le modifiche della 710 partono dalla 590 e, a parità di data, vince l'importazione più recente. Nel programma la trascrizione resta fuori finché una persona non la controlla (D159).
- **Database della dimostrazione in parti**: con il catalogo il file del database (16,1 MB in base64) supera i 16 MB che l'artifact accetta per un file di testo. Togliere dopo l'importazione la versione della 590 non si può: il database vieta di cancellare le banche dati importate, e il divieto non si aggira neanche qui. Il database va quindi in parti di 12 MB al massimo (oggi due, 12,0 e 4,1 MB): `database.txt` le elenca e la dimostrazione le scarica e le unisce. Servirà anche quando entreranno classe C, farmaci senza obbligo di ricetta e confezioni non rimborsate (D257). La dimostrazione scarica circa 28 MB la prima volta.

Non provato: la validità sul promemoria con un collaudo del Sistema TS; la dimostrazione con il catalogo vero su Safari e Firefox veri (in CI sì, con WebKit e Firefox di Playwright).

**D261 · Unione della #36 e anagrafica AIFA intera nella dimostrazione.** Risposte di Simone con il pulsante (24/11/2026): «Unisci (Consigliato)» e «Prima i farmaci (Consigliato)»: il resto dell'anagrafica AIFA nella dimostrazione, poi il collaudo.

- **Via**: pull request #36 unita con le verifiche su GitHub verdi (14 su 14).
- **Che cosa entra**: l'anagrafica intera delle confezioni di AIFA letta il 20/11/2026, 160.100 righe, senza cambiare un byte: il contenuto ha l'impronta del file scaricato (`7c6f00ec…`). Fino alla D257 c'erano le 13.053 confezioni con un codice AIC nelle liste di classe A e H; ora anche le altre 147.047, che nelle liste del 30/6/2026 non ci sono: 68.474 con obbligo di prescrizione, 78.568 senza (di cui 2.532 da banco e 74.301 omeopatici), 5 senza regime scritto. Sono la classe C, i farmaci senza obbligo di ricetta e le confezioni non rimborsate della richiesta; le liste restano quelle del 30/6/2026. Gli omeopatici entrano anche loro: sono nell'anagrafica che il programma vero importa, e la richiesta era tutto il resto. Restano le 13 confezioni d'esempio delle prove e delle simulazioni.
- **Peso**: il file compresso nel repository passa da 0,6 a 3,3 MB; il database della dimostrazione da 12 a 28 MB compresso (83 MB aperto nel browser), in quattro parti di 12 MB al massimo (D260). La dimostrazione scarica circa 58 MB la prima volta, entro i 64 MB di una pubblicazione dell'artifact: la costruzione ora stampa il totale e lo segnala se li supera. Una ricerca di farmaci scorre tutte le confezioni: con lo stesso motore del browser, in Node, circa 0,4 secondi, contro pochi centesimi con le sole classi A e H. Non si è aggiunto un indice per la ricerca di parole dentro i nomi: servirebbe un'estensione di Postgres in più anche nel programma vero, per un costo che lì, con Postgres nativo, è piccolo.
- **R8 sulla ricetta SSN**: con la banca dati intera, un farmaco fuori dagli elenchi di classe A e H, per esempio l'alprazolam, che è tutto fuori, passava la R8 senza una parola. La classe C non si deduce dall'assenza (D59), e nemmeno dal regime di fornitura: nell'anagrafica 24 confezioni di classe A sono senza obbligo di prescrizione. Scelta: la R8 **informa**, come per il farmaco che la banca dati non ha (D42): «non è negli elenchi AIFA dei farmaci di classe A e H in vigore; la banca dati non dice se è a carico del SSN. Se non lo è, si prescrive su ricetta bianca». Non blocca e non chiede un motivo; come ogni informazione ferma il passo unico finché il medico non conferma (D256). Il servizio porta alla regola la classe degli elenchi in vigore alla data della ricetta (`listedClass`): senza elenchi in vigore la regola tace; per la classe H non cambia nulla. Vale anche nel programma vero, che importa l'anagrafica intera. Da confermare con la Dr.ssa Rocca, come le altre regole.
- **Collaudo finale** (la seconda parte della risposta): `docs/collaudo.md` raccoglie in 43 voci, divise in cinque parti, ciò che resta da guardare: una giornata di lavoro nella dimostrazione (G1–G16), i contenuti da controllare (K1–K8), decisioni e materiali di Simone (M1–M8), le risposte degli enti (E1–E7), le prove tecniche che restano (T1–T4). Vengono da «Che cosa resta aperto» e dai punti «da confermare» dei documenti. La pagina del collaudo (https://claude.ai/artifact/X58AnakriJzqaApLjHa5kR) è fatta dallo stesso documento, con lo stesso testo; per ogni voce si segna «Va bene», «Da correggere» o «Non ancora», con una nota. Gli esiti stanno nel database dell'artifact, con chi li ha segnati e quando: li vedono tutti quelli che aprono la pagina e Claude li rilegge, così non serve copiarli. Scrive chi ha la pagina condivisa come «Collaboratore» o più; chi la può solo vedere legge. La pagina non sta nel repository: si rifà dal documento.
- **Regime di fornitura in vista**: la colonna FORNITURA dell'anagrafica era importata ma non si vedeva. Ora si legge accanto al farmaco, con le parole di AIFA, nella ricerca della ricetta, della scheda della terapia e di «Farmaci e prestazioni»: per un farmaco fuori dagli elenchi è ciò che dice se serve la ricetta.

**D262 · Unione della #37 e collaudo adesso, tranne le voci legate a SAR e AURA.** Risposte di Simone con il pulsante (24/11/2026): «Unisci (Consigliato)» per la #37; alla domanda su come fare il collaudo Simone ha chiesto se convenisse aspettare l'integrazione con il SAR («SER» nel messaggio) e con AURA o farlo subito. Dopo la risposta (solo poche voci dipendono dai due servizi; le altre, compresi i controlli dei contenuti, non cambiano con l'integrazione), ha scelto «Adesso, il resto dopo (Consigliato)».

- **Via**: pull request #37 unita con le 14 verifiche su GitHub verdi. Una prova della dimostrazione con WebKit, «invii senza risposta», era caduta in uno dei due giri: dopo il clic sul conto «Invii senza risposta» in Oggi la sezione della pagina Ricette non c'era, mentre il servizio rispondeva con i dati giusti. È la stessa prova già caduta così con WebKit (D234, D239); nell'altro giro, con lo stesso codice, era verde. Rilanciata una volta, come da regola, è passata. Nell'errore ora ci sono anche l'indirizzo e il testo della pagina, per capire la prossima volta se il clic non ha portato alla pagina Ricette.
- **Collaudo adesso**: Simone e la Dr.ssa Rocca fanno ora le voci che non dipendono dal SAR e da AURA, segnando gli esiti nella pagina del collaudo. Le voci legate ai due servizi hanno nel documento e nella pagina la riga «Quando»: G11, G14, E1 ed E2 si fanno dopo l'integrazione, con i servizi veri; di G2 e G4 si guarda adesso tutto tranne le notizie di AURA e l'invio al SAR, che si rifanno dopo. La pagina ha un filtro per «Adesso» e «Dopo l'integrazione».
- **Intanto**: le schermate di `docs/schermate/` rifatte tutte con il programma di oggi; 70 cambiano, 6 restano uguali. Oltre al regime di fornitura accanto al farmaco (D261) mostrano i cambiamenti dalla #35 in poi, che non avevano ancora: le bozze in Ricette e in Oggi, il blocco in cima ai controlli, i codici AIC delle terapie dimostrative (D259), la versione nuova delle regole. Il programma che fotografa cercava una terapia con l'amlodipina senza codice AIC, che dalla D259 non c'è più: ora prende la prima terapia in corso con l'amlodipina. Nel Profilo sanitario le terapie, che hanno il codice AIC, entrano spuntate: la descrizione della schermata in `docs/interfaccia.md` lo dice.

**D263 · Unione della #38; gli esiti del collaudo si leggono quando Simone lo dice.** Risposte di Simone con il pulsante (24/11/2026).

- **Via**: «Unisci (Consigliato)». Pull request #38 unita (63bb217) con le 14 verifiche su GitHub verdi e le 2084 prove verdi anche qui.
- **Tempi del collaudo**: Simone ha chiesto se il collaudo si può fare nei prossimi giorni. Sì, anche un po' alla volta: la pagina del collaudo e la dimostrazione restano agli stessi indirizzi, ogni esito si salva appena segnato, e «Ricomincia da capo» nella dimostrazione non tocca gli esiti.
- **Lettura degli esiti**: «Quando ve lo dico». Simone e la Dr.ssa Rocca scrivono qui quando hanno segnato un gruppo di voci; allora si leggono gli esiti dalla pagina e si correggono le voci «Da correggere», ognuna con la sua prova. Nessun controllo automatico. Il 24/11/2026, dopo l'unione, la pagina non aveva ancora esiti.

**D264 · Catalogo regionale: la D.D. 444/2025 non serve, la D.G.R. 40-3255 conferma la trascrizione.** Simone ha chiesto il 25/11/2026: «Abbiamo già il catalogo delle prestazioni versione 444/2025?».

- **La D.D. 444/A1400B/2025 del 29/7/2025 non serve.** È un aggiornamento precedente: la D.D. 590/2026 ripubblica il catalogo intero, per le ricette dal 21/09/2026, e sopra ci sono le modifiche della D.D. 710/2026 (D159). Lo conferma la D.G.R. 40-3255, che elenca gli atti del catalogo in ordine: D.D. 180/2024, 990/2024, 444/2025, 590/2026.
- **Controllati i Bollettini dopo la D.D. 710**, il 25/11/2026: n. 44 (5/11), 45 (12/11) e 46 (19/11). L'unico atto nuovo sul catalogo è la D.G.R. 2/11/2026, n. 40-3255, nel supplemento ordinario n. 2 del n. 44. Il n. 47 esce il 26/11.
- **La D.G.R. 40-3255 non cambia la trascrizione.** Riapprova gli elenchi della D.D. 710, con la brachiterapia «≤ 2 sedute» che la trascrizione ha già. Le esenzioni nuove del DPCM 7/8/2026 (068 sindrome fibromialgica molto severa, 069 idrosadenite suppurativa, 070 micobatteri non tubercolari) sono già nell'allegato 8 trascritto. Scelta: la trascrizione resta quella della D.D. 710; la delibera si aggiunge fra le fonti in `docs/catalogo-regionale.md`. L'unica differenza letta, la tariffa di 92.2C.5, si controlla sul PDF con il resto del catalogo (A8): il testo letto da qui ha altri errori di lettura.
- **Non provato**: il PDF della delibera non si scarica da qui (regione.piemonte.it chiude la connessione a metà). Il testo è stato letto con uno strumento di lettura dei PDF.

**D265 · Specifiche regionali del 25/11/2026: documenti registrati e allineamenti che non cambiano decisioni.** Richiesta di Simone del 25/11/2026, con il confronto `confronto-specifiche-regionali.md`: «sistema solo ciò che non cambia una decisione già presa». Fino alle sue risposte non si toccano l'esito incerto e la ricetta rossa, la DPCM e i lotti di NRE, AURA, la pubblicazione sul Fascicolo e il `client_id`.

- **Documenti.** Tutti quelli del confronto, e quelli che segnava «da scaricare», sono scaricati da qui il 25/11/2026. Link, byte e SHA-256 sono in `docs/provenienze.md`; i documenti restano fuori dal repository (D92). Dove il confronto sbaglia vale il documento: le differenze sono in `docs/avanzamento.md`.
- **SAR, «Cartelle cliniche MMG e PLS» V06 (10/04/2026).**
  - Tempo d'attesa: «al momento definiti in 8 secondi» (3.5.2, p. 10), non più «6-8» della V05. Il valore per difetto resta 8 secondi (D94). L'avviso dello studio ora parte per ogni valore diverso da 8; il valore si salva lo stesso.
  - I riferimenti passano da 4.4.3 e 4.4.7 a 4.3.3 (riga «codice regionale – nominativo» del promemoria) e 3.5.2.
- **Accesso con SPID o CIE, REL-STC-01 V08 (23/09/2026).**
  - Il simulatore emette un token con la forma e i campi del JWT della V08 (4.3.2): sub, aud, nbf, iat, exp, jti, iss, scope e userData con cfutente, idSessione, autenticazioneTs, livello e modalità di autenticazione, organizzazione e clientid. Il token non ha firma («alg»: «none»): l'adattatore vero, che controlla la firma con la chiave del servizio JWKS (4.3.3), lo rifiuterebbe.
  - La scadenza si legge da `exp`, non da `expires_in`: la V08 descrive `expires_in` come «Unix time», ma nell'esempio vale 7199, una durata. L'Id-Sessione della prescrizione vale 8 ore (V08, 3).
  - Il servizio rifiuta, come «token-negato», un token rilasciato per un altro gestionale (`aud` diverso dal `client_id`) o già scaduto.
  - La revoca è la DELETE della V08 (4.3.5). La risposta 401 (token già scaduto, revocato o sconosciuto) chiude la sessione anche qui e si annota nel registro. La descrizione OpenAPI pubblicata con la V08 (`yaml.zip`) dice GET: è una domanda per il CSI.
  - Le intestazioni delle chiamate al SAR sono scritte e provate in `sarAuthentication`, per l'adattatore vero:
    - con il token (4.3.6): solo `X-OAuth2-Authorization: Bearer <jwt>`, niente `Authorization: Basic`, `<pinCode>` vuoto;
    - con il codice per email (4.1.1, 4.2.5): Basic con utente e password RUPAR, `X-idSessione: Bearer <Id-Sessione>`, `X-Gestionale` con il valore della configurazione, e il PIN da cifrare.

    Il token insieme a utente, password, PIN o Id-Sessione si rifiuta, anche nel SAR simulato. Come si sceglie `X-Gestionale` per ogni ASL resta la domanda del `client_id`.
- **Modulo di accesso al Fascicolo, LCCE--SRS-01 V13 (aprile 2026).**
  - L'applicazione è DMAWACCE, «Servizi FSE per Cartelle Cliniche» (tabella 5).
  - Utente, password e PIN RUPAR sono obbligatori: AUTH_ER_516 senza credenziali, AUTH_ER_510 senza PIN. Questi due, come AUTH_ER_501, portano il medico a «Credenziali dei servizi».
  - Gli errori sono quelli delle tabelle 1 e 6 della V13. WEB_002 non c'è più: l'IP della postazione va nella richiesta e la Regione lo traccia (2.2), ma la pagina non lo confronta. WEB_001 vale anche per il token scaduto. La V13 non dice quanto dura il token, quindi nel simulatore la durata è un'impostazione vuota per difetto, da completare con il CSI.
  - I tipi di documento del filtro sono i 20 della tabella 3: «DOCUMENTO DEI CONSENSI» non c'è più, 57827-8 è «ATTESTATO DI ESENZIONE», si aggiungono le schede vaccinali, il piano di cura personalizzato, il bilancio di salute e il certificato di condizione o malattia.
  - Gli indirizzi della pagina regionale (6.3) sono in `docs/fse.md`, per la configurazione dell'adattatore vero. Nel codice non ci sono (regola 7): erano entrati in una costante e la prova della regola 7 li ha fermati.
- **Non provato**: nessun servizio vero. Le intestazioni, la firma del token e gli errori veri si provano in collaudo con il kit del CSI, che è fra le cose chieste con la mail del 25/11/2026.

**D266 · Risposte della fermata sulle specifiche regionali.** Risposte di Simone con il pulsante (25/11/2026) alle cinque domande del paragrafo 5 del confronto e a quelle nate dalle verifiche (D265).

1. **Ricetta senza esito: come la Regione.** «Come la Regione (Consigliato)». Dopo un errore di sistema o un'attesa scaduta, la ricetta dematerializzata si annulla e si rimanda come ricetta rossa (DPCM), con un NRE nuovo e il numero del Poligrafico (V06, 4.3.1). Cambiano D36, D39 e D233 e `docs/ricetta.md`. Si fa insieme ai lotti di NRE: per annullare serve l'NRE, e la cartella lo conosce perché lo assegna lei.
2. **Ricetta rossa e lotti di NRE: si costruiscono**, con i simulatori. «Sì, costruirli (Consigliato)». Entrano:
   - la richiesta del lotto al SAR (1000 NRE);
   - gli NRE generati e conservati dalla cartella, riusati solo dopo un rifiuto;
   - l'invio DPCM al SAR con il numero del Poligrafico e l'NRE;
   - gli esiti con l'elenco sintetico e l'elenco analitico;
   - la stampa sul modulo del Poligrafico.

   Servono per il test DM-TRAS-01 e per i test DPCM del piano V03.

3. **AURA: servizi per i medici, con il giro di notte.** «Sì, giro di notte (Consigliato)».
   - Simulatore sui cinque WSDL dei medici.
   - Ogni notte ListaAssistiti e ListaAssistitiEsenti, poi le ricerche solo per chi è cambiato.
   - Le notifiche solo se il CSI le concede.
   - Il significato dei campi va confermato con il CSI.
4. **Fascicolo: pubblicazione con i servizi della Regione.** «Sì, servizi regionali (Consigliato)».
   - Validazione sul Gateway, poi CREATE, UPDATE, REPLACE e cancellazione con i servizi regionali della V09, con un simulatore.
   - «ERP» al posto di «OBS» (D133).
   - Coda e tentativi come nelle politiche di invio (FSE-INT-SRS-01): niente invii fra le 00 e le 07, tre tentativi a cinque minuti, coda di dieci giorni.
5. **client_id: codice del gestionale più codice ASL del medico.** «Codice + ASL (Consigliato)».
   - Nella configurazione c'è un solo valore, il codice del gestionale che la Regione assegna.
   - Il programma aggiunge «_» e il codice ASL del medico: tre cifre, nel profilo del medico, controllate sull'elenco ufficiale. Vale anche per `X-Gestionale` (V08, 4.3.1, p. 28).
   - Senza codice ASL l'accesso con SPID o CIE non parte, e il programma dice che cosa manca.
6. **PSS: allineato alla guida HL7 Italia v1.5 dove non contrasta con il Ministero.** «Sì, dove non contrasta (Consigliato)».
   - Si correggono le voci su cui i due schematron vanno d'accordo: quello del Ministero (v4.0, il controllo del Gateway) e quello della guida (ART-DECOR).
   - Ogni PSS deve passarli tutti e due.
   - Dove si contraddicono resta il Ministero, finché il CSI non dice quale usa la Regione (domanda 10 delle domande nuove per il CSI, `docs/avanzamento.md`).
7. **R14 resta com'è.** Risposta di Simone: «Atteniamoci alle disposizioni di TS o della Regione, se quello che abbiamo fatto è accettato allora ok». Verificato sulle fonti:
   - **Il Sistema TS accetta il tipo di accesso per ogni prestazione.** Tipo e classe di priorità «possono essere indicati dal medico, a sua discrezione oppure sulla base degli adempimenti normativi della propria Regione/PA di appartenenza, anche per le prestazioni che non fanno parte della lista» del PNGLA. Se sono indicati, valgono le stesse regole (Sistema TS, «Controlli secondo il PNGLA 2019-2021», 3/6/2019, p. 1–2). Le specifiche della prescrizione dicono lo stesso: il campo `tipoAccesso` è obbligatorio per le prestazioni del PNGLA ed «elemento facoltativo per tutte le altre» (versione del 08/07/2026, p. 28).
   - **Con il primo accesso indicato, la classe di priorità è obbligatoria (1301).** È quello che fa R14.
   - **La Regione Piemonte lega la validità della ricetta al tipo di accesso**: 60 giorni per il primo, 180 per gli altri (D.D. 710/2026, punto 4; D260).

   La ricetta che R14 lascia passare è quindi accettata dal Sistema TS e serve alla regola regionale. R14 resta, con la fonte scritta qui.

8. **Revisione indipendente alla fine.** Alla domanda sui revisori Simone ha risposto: «Se un lavoro senza revisori ci può garantire lo stesso risultato procediamo senza revisori». Non lo garantisce: nella revisione dalla #26 alla #28 (D239) i revisori hanno trovato 35 difetti veri su 38 segnalazioni, che prove e sabotaggi non avevano preso. Riproposta la domanda con questo dato, Simone ha scelto «Sì, quattro revisori (Consigliato)». Come si fa:
   - quattro agenti, alla fine della costruzione e prima della pull request;
   - uno per area: ricetta rossa e NRE; AURA; Fascicolo; interfaccia e dimostrazione;
   - leggono solo il codice del branch e le specifiche scaricate, e non cambiano niente;
   - le segnalazioni le verifico io, e correggo solo i difetti veri, con prove e sabotaggi.

   La costruzione si fa senza agenti.

**Ordine del lavoro** (scelta mia):

1. il `client_id`, che è piccolo;
2. i lotti di NRE, la ricetta rossa e l'esito incerto, che dipendono uno dall'altro;
3. AURA;
4. il Fascicolo e il PSS;
5. interfaccia, dimostrazione e documenti;
6. la revisione e la pull request.

Tutto nello stesso branch, con una sola pull request alla fine.

**D268 · Ordine del lavoro dopo la domanda sui tempi; niente agenti.** Simone ha chiesto i tempi (11–15 giornate di lavoro con i simulatori, senza l'integrazione vera con il CSI) e se il lavoro non fosse già chiuso. Spiegato che era chiuso sui documenti di prima, e che il lavoro nuovo viene dai documenti regionali del 25/11/2026 (D265, D266). Alla domanda sull'ordine ha risposto: «Seguiamo l'ordine più appropriato. Ma cerca di ottimizzare i tempi. Workflow e agenti solo dietro mia autorizzazione e se STRETTAMENTE NECESSARI AL COMPLETAMENTO, se si possono evitare preferirei. Se ci sono aspetti che devono essere lavorati dopo le risposte del CSI, di questo devi tenerne conto».

- **Ordine** (scelta mia, con le risposte di D266):
  1. **SAR, prima pull request**: `client_id` con il codice ASL, lotti di NRE, ricetta rossa in DPCM, esito incerto. Viene prima perché la certificazione regionale passa dal piano dei test V03, e perché le specifiche (V06, manuale DPCM, guida NRE) bastano senza il CSI. Circa 6–8 giornate.
  2. **Fascicolo, seconda pull request**: pubblicazione con i servizi regionali della V09 e PSS allineato alla guida v1.5 dove non contrasta. La V09 descrive i servizi; quello che aspetta il CSI (kit, provisioning, schematron del servizio regionale) riguarda il collegamento vero, non la costruzione con il simulatore. Circa 3–4 giornate.
  3. **AURA, dopo le risposte del CSI**: i servizi per i medici e il giro di notte. Mancano il documento tecnico per le cartelle di MMG e PLS, gli indirizzi, il modo di autenticarsi e le notifiche per una cartella in cloud. Costruito adesso sui soli WSDL, rischierebbe di andare rifatto. Resta il simulatore di oggi (D197–D200).
- **Niente agenti né workflow.** La revisione con quattro agenti di D266 non si fa: non è strettamente necessaria al completamento. Prima di ogni pull request la revisione la faccio io: rileggo tutto il codice nuovo e controllo le prove e i sabotaggi. La regola di `CLAUDE.md` è aggiornata.
- **Integrazione vera con il CSI**: non è nelle stime. Dipende dai requisiti del fornitore (partita IVA), dal kit di test e dalle prove del piano V03 nell'ambiente del CSI, e da una decisione di Simone sulla regola 7.

**D267 · Codice ASL del medico e codice del gestionale per la Regione.** Come si costruisce la risposta 5 di D266 («Codice + ASL»).

- **Elenco delle ASL.** Dal dataset «Aziende Sanitarie Locali - ASL» dei dati aperti del Ministero della Salute, file `ASL_2010-2026.csv` del 23/04/2026, licenza IODL 2.0. Indirizzo, byte e impronta sono in `docs/provenienze.md`. `packages/domain/scripts/elenco-asl.ts` ne genera `packages/domain/src/asl-elenco.ts`: le 106 aziende del 2026, con codice e nome di regione e azienda, senza indirizzi e recapiti. Per il Piemonte sono dodici: da 203 a 213 e la 301 dell'esempio della V08. Il codice è unico solo dentro la regione: si controlla sulla regione scritta nei dati dello studio («PIEMONTE»), e su tutte se la regione non si riconosce. La prova controlla che l'impronta scritta nell'elenco sia quella di `docs/provenienze.md`. Si aggiorna rilanciando lo script sul file nuovo: il dataset cambia una volta l'anno.
- **Dati del medico.** Il codice ASL è un campo nuovo (`asl_code`), accanto al nome dell'ASL scritto dallo studio, che resta com'è: lo usano il certificato di malattia, l'AFT e le PPIP. Lo sceglie l'amministratore in «Utenti e ruoli», da un elenco con le ASL della regione dello studio. Una modifica che non porta il campo lo lascia com'è, perché chi non lo conosce ancora non lo cancelli per sbaglio; vuoto lo toglie. Se cambia, la sessione della RUPAR si chiude, come per il codice regionale. Entra nell'esportazione (`medico.codice_asl`).
- **Codice del gestionale.** Sta nella configurazione, `APP_CODICE_GESTIONALE`, perché lo assegna la Regione al fornitore. La V08 non ne dà la forma: si accettano lettere, cifre, «-» e «_». Per difetto vale «SIMULATORE», buono solo con i simulatori; un valore non valido ferma l'avvio.
- **Dove va.** `regionalSoftwareId` compone il valore. Va nel `client_id` dell'accesso con SPID o CIE, in `X-Gestionale` per il SAR con il codice per email e nell'informazione «APP» del secondo fattore della RUPAR. Tutti e due viaggiano dentro le credenziali della chiamata (`ServiceAuth.software`), non nei messaggi delle ricette. Con il token non va: il gestionale è nel token, in `aud` (V08, 4.3.6).
- **Richiesta, ritorno e revoca.** La richiesta di accesso conserva il `client_id` con cui è partita: il ritorno usa quello, anche se nel frattempo l'ASL è cambiata. La revoca usa l'`aud` del token: è il `client_id` che lo ha chiesto, come vuole la V08 (4.3.5).
- **Simulatori.** Rifiutano, come farebbe il servizio vero, un `client_id`, un `X-Gestionale` o un'«APP» senza le tre cifre dell'ASL. Il servizio regionale simulato rifiuta anche la verifica e la revoca con un `client_id` diverso da quello del token.
- **Non provato**: i codici veri. Il codice del gestionale lo dà la Regione con l'autocertificazione; quali `client_id` registra (uno per ASL o la forma soltanto) si vede con il kit del CSI.

**D269 · Lotti di NRE: la cartella numera da sé le ricette per il SAR.** Come si costruisce la risposta 2 di D266 («lotti di NRE con i simulatori»).

- **Fonti.** SIRPED, «Cartelle cliniche MMG e PLS», V06 del 10/04/2026: 3.1.1 (credenziali), 3.2 (in Piemonte solo il lotto di tipo 1, 1000 NRE), 4.1 (richiesta del lotto, esempio «010 A0 4 000000», codici d'errore da 02 a 06), 4.3.1 (esiti dell'invio). Sistema TS, «Gestione del numero ricetta elettronica», versione 2 del 21/05/2012, §2 e §2.1 (forma dell'NRE).
- **Il lotto.** Lo chiede il medico che firma, con il suo codice fiscale, il codice della regione dello studio (dall'elenco delle ASL, D267) e il tipo 1. Il SAR restituisce un lotto «estratto»: regione, raggruppamento, identificativo del lotto del SAR e un codice di 6 cifre. La cartella genera gli NRE con il progressivo, da 000 a 999. Il lotto si conserva con la ricevuta del SAR (`nre_lot`), per ambiente: i numeri di un simulatore non vanno al servizio vero. Un lotto che non dà 1000 NRE di 15 caratteri, o di un'altra regione, non si usa.
- **Credenziali.** Solo utente, password e PIN RUPAR (V06, 3.1.1): niente secondo fattore e niente token. Chi entra con SPID o CIE deve avere salvate anche le credenziali RUPAR; se mancano, la firma si ferma con un messaggio che lo dice.
- **Quando si chiede.** Alla firma di una ricetta per il SAR, quando al medico restano meno di 100 numeri. La soglia è una scelta mia: le fonti non ne danno una, e con un decimo del lotto le ricette partono anche quando il SAR non risponde.
  - Se il SAR non dà il lotto e restano numeri, la ricetta parte con quelli e il medico vede l'avviso; si riprova alla firma dopo.
  - Se non restano numeri, la ricetta non parte e resta com'era; il messaggio dice perché.
  - Ogni richiesta resta nel registro degli invii, con la ricetta che l'ha fatta partire, e si vede nella sua cronologia.
- **Il numero della ricetta.** Si prende nella stessa transazione che porta la ricetta «in invio». Due firme insieme non hanno mai lo stesso NRE, e se la ricetta è cambiata nel frattempo il numero torna al lotto. Si consuma prima il lotto più vecchio.
  - La ricetta tiene il suo numero (`assigned_nre`): dopo un rifiuto con errori bloccanti si corregge e si rimanda con lo stesso (V06, 4.3.1, caso 3).
  - Un indice unico del database vieta lo stesso NRE su due ricette, anche annullate o mai partite.
  - Con «È arrivata» (D233) il numero dev'essere quello partito con l'invio.
- **Esito incerto.** Il tempo scaduto e l'eccezione di sistema del SAR (V06, 4.3.1, casi 5 e 4) restano come oggi (D233): esito incerto e nuovo invio, con lo stesso NRE. Se la ricetta era arrivata, il SAR rifiuta il numero già usato. L'eccezione resta tale nel registro degli invii. Il percorso della Regione (ricetta rossa, annullamento, DPCM) arriva con la ricetta rossa (D266, risposta 1).
- **Ricetta bianca**: invariata, il numero lo dà il Sistema TS.
- **Simulatore.** Dà i lotti con il raggruppamento «ZZ», che li riconosce come simulati. I codici partono da un numero a caso, perché dopo un riavvio non ridia un lotto che il database ha già. Rifiuta con i codici della V06 e vuole utente, password e PIN. Controlla che l'NRE sia di un lotto del medico che firma e non già usato. I lotti «ZZ» dati prima di un riavvio li accetta, perché non li ricorda più.
- **Esportazione**: i lotti da cui vengono i numeri delle ricette dell'archivio (`nre_lot`).
- **Non provato**: il SAR vero. Restano domande per il CSI: se il lotto si possa chiedere prima che finisca, quanti lotti aperti possa avere un medico, con quale codice il SAR rifiuti un NRE già usato.

**D270 · Ricetta rossa in DPCM e ricetta senza esito come la Regione.** Come si costruiscono le risposte 1 e 2 di D266. Cambiano D36, D39 e D233 per la ricetta SSN farmaceutica e specialistica che va al SAR.

- **Fonti.**
  - SIRPED, «Cartelle cliniche MMG e PLS», V06 del 10/04/2026: 3.1.1, 3.4, 3.5.1, 4.2.1–4.2.3, 4.3.1 e 4.3.2.
  - Sistema TS, «Collegamento telematico in rete dei medici», versione 11 del 1/3/2016: 6.1, 6.4, 6.5 e capitolo 7.
  - Sistema TS, «WSDL e schemi XSD» del 5/9/2011: RicettaMIR.xsd 2.1 e TipiDatiMIR.xsd 1.0.7.
  - Manuale dei codici d'errore DPCM 26/3/2008, per l'avviso 2090.
  - Disciplinare tecnico del DM 17/3/2008, comma 2: modulo, codice della ricetta, Allegati 2 e 11.
- **Senza esito, la ricetta rossa.** Tempo scaduto, eccezione di sistema del SAR, SAR non raggiungibile e invio interrotto (D233): la ricetta dematerializzata non si rimanda (V06, 3.5.1 e 4.3.1, casi 4 e 5). Il medico stampa la ricetta rossa. Le credenziali rifiutate e i rifiuti restano come prima: si sistema e si rimanda.
- **Il modulo.** Il medico legge le 15 cifre del modulo nella stampante: con il lettore di codici a barre o a mano.
  - La cifra di controllo non si calcola: le fonti non danno il calcolo e il Sistema TS non la usa (7.1).
  - Il codice dell'ente dev'essere quello della regione dello studio (010 per il Piemonte, Allegato 11).
  - Un modulo non si usa due volte; lo vieta anche il database.
  - Prima di prendere il numero si controlla che il file DPCM si possa fare: un modulo non si spreca per un dato che manca.
- **L'NRE.** Uno nuovo, dal lotto del medico (V06, 4.3.1, caso 4; D269), stampato in chiaro e a barre (4.2.2).
- **Il PDF.** Modulo di 250 × 152,4 mm, caselle in OCR-A, «STAMPA PC» biffata. L'NRE va in due codici 3-of-9 come il numero del Poligrafico (5 e 10 caratteri), con barre di 7,5 mm e modulo di 0,254 mm.
  - Le posizioni sono misurate sul facsimile dell'Allegato 2, in scala per la parte della ricetta (2,78 punti per millimetro).
  - La posizione dell'NRE è una scelta mia: la V06 dice solo «accanto alla denominazione dell'ente», e lì non c'è posto per 7,5 mm di barre. Va nella fascia libera sopra il codice fiscale; il testo in chiaro sta dentro il riquadro dell'ente.
  - Da controllare con un modulo vero e da confermare con il CSI. Il PDF prevede uno spostamento per tarare la stampante, che si regolerà nelle impostazioni di stampa.
- **Il file DPCM.** Una ricetta per file, nell'ordine degli elementi dello schema, solo caratteri «BasicLatin».
  - TipoInvio «RPS», Bar1 e Bar2 dal modulo, Ricetta1 con l'NRE, Ricetta2 con il codice fiscale del medico.
  - PinCode e codice fiscale dell'assistito cifrati con il certificato della Regione, che oggi non c'è: il simulatore usa un prefisso riconoscibile.
  - Per la farmaceutica: AIC, gruppo di equivalenza dalle banche dati e nota AIFA. Per la specialistica: codice del nomenclatore, descrizione, diagnosi o quesito e priorità; in Prescrizione2 il catalogo e il tipo di accesso, 1 o 0 come nella ricetta dematerializzata (D79).
  - Nome del file con «SCRIPT» dopo «_», come chiede il manuale (6.1.1).
- **La coda.** Invio, esito e annullamento della dematerializzata si fanno da soli, ogni minuto, e con «Invia adesso».
  - Invio con utente, password e PIN RUPAR (V06, 3.1.1), al più un file ogni 2 secondi per medico.
  - Se il SAR non risponde si riprova dopo 1, 5, 15 e poi 60 minuti (scelta mia).
  - L'esito si rilegge ogni 5 minuti finché il file è «in attesa» (scelta mia). Con avvisi o errori si leggono i messaggi dell'elenco analitico.
  - Attesa della risposta di 30 secondi: l'invio DPCM non è sincrono (scelta mia).
  - Ogni chiamata resta nel registro degli invii e nella cronologia della ricetta.
- **Annullamento della dematerializzata.** Solo se può essere arrivata: tempo scaduto, eccezione o invio interrotto. Non con il SAR non raggiungibile, né con «Non è arrivata».
  - Usa le credenziali della ricetta (secondo fattore o token): se mancano, si riprova e il motivo si vede.
  - Si chiede a nome di chi aveva firmato la dematerializzata, con le sue credenziali, anche se la ricetta rossa la stampa un altro medico dell'archivio (per esempio la titolare dopo il sostituto). Scelta mia: la dematerializzata è di chi l'ha firmata.
  - Se il SAR non la annulla (per esempio perché non c'è), lo si scrive; dal portale del SAR il medico controlla.
- **Esportazione**: la tabella della ricetta rossa entra con le ricette (`dpcm_prescription`), che ha storico e divieto di cancellazione come gli altri dati dei pazienti.
- **Nell'interfaccia** (scelte mie).
  - «Stampa la ricetta rossa» prende il posto di «Firma e invia» e, nell'invio rimasto senza risposta, di «Non è arrivata»: la dematerializzata non si rimanda, e l'annullamento parte da sé se può essere arrivata. «È arrivata» resta, per quando l'ente ha già dato numero e codice.
  - Dopo la stampa il PDF resta nella pagina anche quando la ricetta esce dalla coda, come il promemoria delle ricette inviate; nella pagina della ricetta resta ricordato con la bozza.
  - «Non è arrivata» segnato prima, per una farmaceutica o una specialistica al SAR, dice di stampare la ricetta rossa.
  - Due stampe nello stesso istante sullo stesso modulo: la seconda si ferma con il messaggio del modulo già usato.
  - Nella pagina Ricette la sezione «Ricette rosse in DPCM», solo per il medico: quelle in corso e, per 30 giorni, quelle chiuse. In Oggi il conto di quelle da seguire: invio o lettura non riusciti, 24 ore passate senza invio, annullamento che non riesce; per 30 giorni le scartate e gli annullamenti rifiutati. I 30 giorni sono una scelta mia, perché un elenco senza fine non si legge.
  - Per una ricetta DPCM scartata la pagina dice che la correzione non è ancora nella cartella: la variazione (RicettaV) è fra le cose non fatte.
- **Ricetta bianca e presidi**: come prima. La ricetta DPCM ha solo farmaceutica e specialistica (TipoPrescrizione F o P); per i presidi è una domanda per il CSI.
- **Non fatto**:
  - la variazione e la cancellazione di una ricetta DPCM già mandata (RicettaV e RicettaC);
  - i farmaci esclusi dalla ricetta dematerializzata (DM 2/11/2011, art. 3), che vanno sempre sulla ricetta rossa;
  - il codice della motivazione di non sostituibilità in Prescrizione1 (oggi c'è solo il testo);
  - l'archivio dei ricettari del medico (7.3 e 7.4).
- **Non provato**: il SAR vero, la cifratura vera, la stampa su un modulo vero.
- **Domanda per il CSI**: se l'invio DPCM resta senza risposta, la cartella lo rimanda; come risponde il SAR se il primo file era arrivato (stesso NRE e stesso modulo)? Oggi il rifiuto resta nella ricetta rossa, che Oggi conta fra quelle da seguire.

**D271 · Unione della #39; le due parti nazionali della ricetta rossa adesso, le altre con il CSI.** Risposte di Simone con il pulsante (25/11/2026).

- «Unisci (consigliato)»: pull request #39 unita in `main` (3794299), con le 14 verifiche su GitHub verdi. Il branch riparte da `main`.
- «Le due nazionali ora (consigliato)». Prima del Fascicolo si fanno le due parti che vengono dalle norme nazionali e non dipendono dal CSI:
  - i farmaci esclusi dalla ricetta dematerializzata (DM 2/11/2011, art. 3), che vanno sempre sulla ricetta rossa;
  - il codice della motivazione di non sostituibilità.
- Variazione e cancellazione di una ricetta DPCM già mandata, archivio dei ricettari del medico e presidi in DPCM si fanno con le risposte del CSI, insieme ad AURA.

**D272 · Stupefacenti sulla ricetta del SSN: la regola R23.** Come si costruisce la prima parte nazionale di D271. Correzione di quello che avevo scritto in D270 e alla fermata: i farmaci esclusi dalla ricetta dematerializzata non vanno sulla ricetta rossa del SSN, ma sul ricettario ministeriale a ricalco del DM 10/3/2006.

- **Fonti.**
  - DM 2/11/2011, art. 3: esclude le prescrizioni dei farmaci del DM 10/3/2006 (ricettario a ricalco).
  - Circolare MEF e Ministero della Salute, prot. 5351 del 14/05/2020. Con la ricetta dematerializzata vanno le sezioni B, C, D ed E della tabella dei medicinali e l'allegato III-bis per la terapia del dolore. La sezione A resta sul ricettario a ricalco, metadone compreso. Due elenchi di codici AIC: «TAB MED SEZ A», da bloccare, e «ALLEGATO III-BIS», solo con il codice TDL. Il controllo lo devono fare anche le cartelle cliniche.
  - Specifiche del Sistema TS, prescrizione, 5/12/2024, «Nota STUP»: il codice è «TDL/TDL01 o altre decodifiche regionali». Nelle note della ricetta (motivazNote) vanno posologia e modalità di somministrazione; per la sezione A anche telefono e recapito del medico. Le note si stampano sul promemoria.
  - Gli elenchi della circolare vengono dalla circolare FOFI n. 12255 del 18/05/2020, che li riporta: 19 codici della sezione A (metadone e metilfenidato) e 165 dell'allegato III-bis. Sono estratti dal testo del PDF; le provenienze sono in `docs/provenienze.md`.
- **La regola** (R23, versione delle regole 2026-11-25.1), solo sulla ricetta farmaceutica del SSN, dematerializzata o rossa. Blocca:
  - un farmaco dell'elenco della sezione A, anche con il TDL;
  - un farmaco a base di metadone;
  - una confezione a ricalco secondo l'anagrafica AIFA, senza il codice della terapia del dolore;
  - un farmaco dell'allegato III-bis senza il codice della terapia del dolore;
  - con il codice, la riga senza posologia o il medico senza telefono.
- **Scelte mie.**
  - L'anagrafica AIFA serve per le confezioni uscite dopo il 2020: 213 delle 251 confezioni «Ricetta Ministeriale a Ricalco» di oggi non sono negli elenchi del 2020. Con il TDL e una confezione a ricalco fuori dagli elenchi la regola informa e non blocca: vale solo se il farmaco è dell'allegato III-bis, e lo controlla il Sistema TS. Lo dice il messaggio.
  - Il telefono è quello del medico che firma; se manca, quello dello studio. Il programma scrive da sé le note di ogni riga della ricetta con il codice TDL: «Posologia: …; tel. del medico …». Le manda al SAR (motivazNote) e le stampa sul promemoria.
  - Il codice TDL non è un'esenzione del paziente: dalla stessa versione la R9 non lo controlla sulla ricetta farmaceutica.
  - Elenchi e codici stanno nei dati delle regole, in un campo nuovo `lists`, versionato come i valori.
  - Nella ricetta farmaceutica SSN la scelta dell'esenzione offre i codici della terapia del dolore della regola in vigore, accanto alle esenzioni del paziente.
- **Non fatto**:
  - le note dei farmaci dell'allegato III-bis fuori dalla sezione A (solo la posologia), perché senza l'elenco delle sostanze non si riconoscono;
  - le note sulla ricetta rossa stampata, dove il medico le scrive a mano come sulla ricetta cartacea.
- **Da completare**:
  - l'allegato III-bis del DPR 309/1990 vigente: Normattiva e il sito del Ministero non si scaricano da qui, è chiesto a Simone;
  - gli elenchi aggiornati dopo il 2020 e le decodifiche regionali del TDL: li tiene il Sistema TS, domanda per il CSI;
  - le esclusioni regionali (piani terapeutici AIFA, distribuzione diretta e per conto, ossigeno), che la Regione manda al Sistema TS (specifiche del 15/11/2023): domanda per il CSI, perché la cartella non le ha.
- **Non provato**: il Sistema TS e il SAR veri; la stampa delle note su un promemoria vero.

**D273 · Codice della motivazione di non sostituibilità e tipologia S o H nel messaggio della ricetta.** La seconda parte nazionale di D271.

- **Fonti.**
  - Sistema TS, linee guida per la prescrizione del principio attivo (art. 15, comma 11-bis, DL 95/2012), versione 2.1 del 25/10/2013:
    - i casi A1, A2, B, C e D e i campi da compilare (3.1.4);
    - i codici 1, 2 e 3 della sintetica motivazione e il 4 della non applicabilità dell'art. 15, comma 11-bis, che il medico sceglie insieme alla clausola per proseguire una terapia in corso;
    - il farmacista tratta il codice 4 come la non sostituibilità (paragrafo 4).
  - Specifiche della prescrizione dell'8/7/2026:
    - `nonSost` vale per il prodotto indicato con il codice AIC;
    - `codMotivazione` «deve essere compilato se nonSost vale 1» (p. 27);
    - `indicazionePrescr` (p. 25).
  - Manuale dei codici di anomalia della ricetta in DPCM: l'avviso 5412 per un codice della motivazione non valido (p. 34).
  - «Collegamento telematico in rete dei medici», versione 11.0:
    - nella farmaceutica Prescrizione1 porta il codice;
    - CodProdPrest può mancare per il solo principio attivo;
    - DescrProdPrest porta il codice del gruppo di equivalenza.
- **La regola R13**, dalla versione delle regole 2026-11-25.1. Con la clausola di non sostituibilità serve uno dei codici da 1 a 4, per un farmaco indicato con il codice AIC e non per principio attivo. Codici e descrizioni stanno nei dati della regola (`lists.substitutionReasons`), versionati come i valori. Le versioni di prima restano con la motivazione scritta, per le ricette che si ricontrollano alla loro data.
- **Scheda della terapia e riga della ricetta.**
  - Con «Non sostituibile» si sceglie il codice; il testo diventa una precisazione facoltativa.
  - «Per principio attivo» e «Non sostituibile» si escludono, e «Non sostituibile» vuole l'AIC.
  - La terapia che entra in ricetta porta con sé principio attivo, clausola e codice. Prima le due opzioni si perdevano: era un difetto, corretto.
- **Messaggio al SAR.**
  - `codMotivazione` sulla riga.
  - Il caso A1 per principio attivo.
  - `indicazionePrescr` S o H, solo se tutte le righe vengono da terapie con la stessa tipologia, come il campo 14 del promemoria (D217).
- **Ricetta rossa.**
  - Prescrizione1 con il codice.
  - Per principio attivo solo il gruppo di equivalenza (A1).
  - IndicazionePrescr S o H.
- **Promemoria**: «NON SOSTITUIBILE - motivazione N - precisazione».
- **Simulatore**: rifiuta la non sostituibilità senza codice (SIM-MOTIVAZIONE), come il SAC.
- **Scelte mie.**
  - Il codice 4 si sceglie sotto la clausola, come dicono le linee guida.
  - Per principio attivo senza il gruppo di equivalenza nella lista di trasparenza in vigore, la ricetta rossa porta l'AIC, come per l'unico farmaco autorizzato (caso D). Senza nessuno dei due la riga non direbbe quale farmaco. Succede con un farmaco senza equivalenti o se la lista non è importata.
- **Non fatto.**
  - Sul modulo stampato della ricetta rossa le caselle S e H non si biffano: le fonti lette non danno le posizioni.
  - Per principio attivo la riga stampata mostra il nome del farmaco, non il gruppo.
  - La scheda della terapia accetta qualunque codice di due caratteri: il controllo sui codici della regola lo fa R13 alla ricetta.
- **Non provato**: il Sistema TS e il SAR veri.

**D274 · La ricerca della ricetta copre i risultati anche in Safari.** Segnalazione di Simone del 25/11/2026, con la schermata della ricetta specialistica nella dimostrazione: scorrendo i risultati, le righe si vedevano sopra il campo di ricerca.

- **Causa.** Nella pagina della ricetta in una schermata (D242) il riquadro che scorre aveva uno spazio interno in alto. WebKit ferma il campo sotto quello spazio e lascia vedere, nella fascia sopra, le righe che scorrono; Chromium no.
- **Correzione.**
  - Il riquadro non ha più spazio interno in alto: lo dà il suo primo elemento.
  - Il campo di ricerca ha lo sfondo del riquadro, un po' di spazio sopra e sotto e un bordo sottile in basso, che fa vedere dove le righe gli passano sotto.
- **Prova.** In cima al riquadro, scorso fino in fondo, c'è il campo e non una riga dei risultati (`apps/api/test/e2e/interfaccia.test.ts`). Con WebKit diventa rossa con il foglio di stile di prima.
- **Non provato**: Safari vero su Mac e iPad.

**D275 · Risposte di Simone della sera del 25/11/2026.**

- **Note di erogabilità, sedute e tariffa** (domanda 2 della prossima fermata). Risposta: «se manca qualcosa, provvedi e integra». Si fanno adesso, nella pull request delle parti nazionali, prima del Fascicolo (opzione A).
- **Via dato in anticipo.** Simone: «ti autorizzo sin da ora a unire, visto che dopo non sarò operativo». La pull request di questo blocco si unisce con le prove su GitHub verdi. Lo stesso vale per quella del Fascicolo, che viene dopo nell'ordine concordato (D268), come gli ho scritto. Le domande della fermata restano in `docs/avanzamento.md` per quando torna.
- Simone può spegnere il suo computer: il lavoro va avanti nella sessione in cloud, con commit e push dopo ogni passo.

**D276 · Note del nomenclatore, sedute dei cicli e tariffa nella ricetta specialistica.** Dalla risposta di Simone del 25/11/2026 (D275): «se manca qualcosa, provvedi e integra». Il requisito («Prescrizione specialistica»: «Sedute per i cicli (es. riabilitazione), tariffa a titolo informativo, condizioni di erogabilità e note del catalogo quando presenti») non era fatto.

- **Fonti.**
  - DPCM 12/1/2017: allegato 4 (il nomenclatore, con il numero della nota accanto al codice) e allegato 4D (le note), nei PDF del Ministero del 29/9/2026, che hanno già le modifiche del DM 3/8/2026 e del DPCM 7/8/2026. La legenda dell'allegato 4 dice che per una condizione di erogabilità il medico riporta in ricetta il numero della nota e il quesito; per un'indicazione di appropriatezza prescrittiva il solo quesito. Dice anche: al più otto prestazioni della stessa branca sulla stessa ricetta, per la legge n. 8 del 1990, che non è letta.
  - Sistema TS, prescrizione, 08/07/2026: numeroNota, condErogabilita, approprPrescrittiva e patologia, facoltativi (pp. 28–29); numsedute solo per i cicli del DPCM, fra il minimo e il massimo di sedute, con quantità 1 per ciclo; sulle altre prestazioni il SAC lo rifiuta (pp. 42–43).
  - Specifiche di stampa del promemoria (05/12/2024): nel campo 18A «N.SEDUTE:» con le sedute; nel campo 20 numero della nota, spazio e lettera, e nella riga sotto il codice di patologia; senza nota «---».
  - Specifiche DPCM (versione 11.0 dell'1/3/2016): Prescrizione1 della specialistica «#nota-condizione-appropriatezza-patologia#», con «*» per un campo vuoto.
  - Catalogo regionale, D.D. 590/2026: colonne «Prestazione Ciclo» e «Numero Sedute». Le 52 voci a ciclo hanno tutte le sedute. Nelle 24 con un codice del nomenclatore il numero è il massimo del ciclo stampato nell'allegato 4. Le altre 28 hanno un codice regionale che nel nomenclatore non c'è (per esempio 93.11.6A).
- **Scelte.**
  - **Dati.** Le note sono una trascrizione nuova (`lea/allegato-4-note`, tipo `note_prestazioni`): una nota per codice del nomenclatore, con il tipo e il testo, 374 codici. Il catalogo ha le colonne ciclo e sedute. Le due cose sono da controllare prima dell'uso, come le altre trascrizioni (A8). Nella dimostrazione si vedono prima del controllo, come il catalogo (D260).
  - **Sulla riga.** Il numero della nota lo mette il programma dall'elenco in uso, insieme al tipo della nota di quel momento. La lettera della condizione la sceglie il medico fra quelle che la nota scrive (A, B, C…); è facoltativa, perché le fonti chiedono il numero, non la lettera. Le sedute le scrive il medico, solo per i cicli, e sono facoltative.
  - **Regole**, versione 2026-11-25.2:
    - R24 blocca una prestazione con condizione di erogabilità senza il numero della nota. Blocca anche una nota che non è quella del codice e una nota su una prestazione che non ne ha. Con l'indicazione di appropriatezza la nota va con la riga, ma non è obbligatoria.
    - R25 blocca più di otto prestazioni della stessa branca, contando le quantità. Non conta una voce che nel catalogo sta in più branche, come la 93.15 (Medicina fisica e riabilitazione, Ortopedia): potrebbe contare nell'una o nell'altra.
    - R10 controlla anche le sedute: solo sui cicli, non oltre il massimo del catalogo, e un ciclo per riga, con quantità 1. Il minimo il catalogo non lo dà: lo controlla il SAR.
  - **SAR e promemoria.** Nel messaggio vanno numero della nota, tipo, lettera e sedute. Sul promemoria, nel campo 18A, «N.SEDUTE:n» dopo il tipo di accesso; nel campo 20 il numero della nota e la lettera.
  - **Ricetta rossa.** Prescrizione1 della specialistica con la nota e la lettera, e «*» per la patologia. Le sedute non hanno un campo nelle specifiche DPCM del 2016.
  - **Tariffa.** È quella del catalogo («Tariffa indicativa di fascia A»): nella ricerca e sulla riga si chiama «indicativa» e si dà a titolo informativo. Non va nel messaggio né sul promemoria.
- **Non fatto.**
  - Il codice di patologia: le specifiche non dicono quale codifica usare. La riga sotto del campo 20 resta vuota.
  - «AMBULATORIO EROGAZ:» nel campo 18A: viene dalla risposta del Sistema TS (tipoAmbulatorio), che il simulatore non dà.
  - Gli allegati 4A (densitometria, nota 29), 4B (chirurgia refrattiva, nota 1) e «GEN» e «FAR» dell'allegato 4 (note 42, 62, 76, 92 e 93): non trascritti. Quelle note mostrano il rimando come lo stampa l'allegato 4D.
  - Il modulo stampato della ricetta rossa non stampa la nota della specialistica.
  - La scelta della lettera c'è per le 35 note che scrivono le lettere con la parentesi (32 maiuscole e 3 minuscole, su 112); con le altre la nota va senza lettera.
- **Non provato**: il Sistema TS e il SAR veri; Safari vero.

**D277 · SIAP: documenti, confronto con i dati del programma e una domanda per la fermata.** Richiesta di Simone del 25/11/2026: il flusso del Sistema Informativo dell'Assistenza Primaria (DM Salute 4/8/2025) manca, e prima della fermata non si costruisce niente.

- **Documenti** (`docs/provenienze.md`, «SIAP»):
  - scaricati dal sito del CSI l'avviso e le specifiche tecniche dell'indagine AP26_003, e dalla Gazzetta il comunicato della GU n. 226 del 29/9/2025;
  - la GU n. 202 non si scarica: la connessione si chiude a metà. Il testo del decreto è nelle specifiche del CSI, e le pagine 5–9 della Gazzetta le ha mandate Simone il 26/11/2026, dalla notizia di regioni.it;
  - il comunicato dice che il disciplinare tecnico, allegato 1 del decreto, non fu stampato in Gazzetta ed è sul portale del Ministero. Quel portale da qui risponde 403. Le specifiche funzionali del SIAP (versione 1.3), bloccate allo stesso modo e lette prima come testo, le ha mandate Simone il 26/11/2026, e lo stesso giorno il disciplinare tecnico;
  - con le specifiche Simone ha mandato la comunicazione FNOMCeO n. 85: riguarda il SIOC (ospedali di comunità), un altro decreto dello stesso giorno, e non serve al SIAP.
- **Confronto** (`docs/siap.md`): campo per campo, per i tre tracciati, che cosa c'è nel programma, dove, e che cosa manca. I valori ammessi vengono dalle specifiche del Ministero, perché quelle del CSI elencano solo i nomi dei campi.
- **Disciplinare tecnico** (`docs/siap.md`, «Che cosa aggiunge il disciplinare tecnico»): per ogni campo dice da dove viene. Dalla cartella vengono fumo, BMI, patologie croniche e il contatto; l'anagrafica e le esenzioni vengono dall'anagrafe regionale degli assistiti, come nelle specifiche del CSI. Le differenze con le specifiche del Ministero (progressivo del contatto, data e progressivo nel tracciato 3, quantità erogata) sono nella domanda 12 per il CSI.
- **Che cosa manca di più**:
  - il contatto come registrazione a sé, con il problema per cui è avvenuto;
  - il fumo codificato;
  - il codice STS.11 dello studio con il tipo di struttura;
  - l'UCCP;
  - la tabella che lega le azioni del programma alle tipologie di prestazione.
- **Domanda per la fermata** (domanda 3, `docs/avanzamento.md`): un modulo SIAP con un simulatore del CSI, come per il SAR, e in che ordine. Consigliato dopo il Fascicolo e prima di AURA, cominciando dalla parte che non dipende dal CSI.
- **Domande per il CSI** 11 e 12: l'autocertificazione SIRPED di una società senza ancora medici; specifiche, ambiente di prova e collaudo del SIAP per un fornitore che arriva dopo l'AP26_003, e quale versione del DataSet 3 vale.
- **Non provato**: niente da provare, perché non c'è codice.

**D278 · «Rinnova» una ricetta già fatta.** Richiesta della Dr.ssa Rocca, riferita da Simone il 25/11/2026: «implementare una funzione per rinnovare una ricetta già fatta ed evitare di fare ogni volta una nuova ricetta».

- **Che cosa c'era**:
  - «Ripeti le terapie scelte» nel riepilogo, per le terapie croniche in corso;
  - «Aggiungi» sui farmaci prescritti (D249).
  - Mancava il modo di rifare una ricetta intera, con le visite e gli esami.
- **Scelte.**
  - **Dove.** Nella cronologia della cartella ogni ricetta ha «Rinnova». È solo del medico: la segreteria prepara le ripetizioni delle terapie croniche con «Ripeti» (D259).
  - **Che cosa fa.** Le righe della ricetta vanno nella ricetta in corso del paziente, farmaceutica o specialistica, e il programma la apre: il medico la rivede e la firma. Non si manda niente da sé.
  - **Le righe già in ricetta** non si ripetono.
  - **Con la ricetta in corso vuota** vanno anche tipo ed esenzione e, per la specialistica, tipo di accesso, priorità e quesito, che il medico rivede.
  - **Le prestazioni** prendono dal catalogo in uso tariffa, ciclo e nota del nomenclatore. La lettera della condizione resta solo se la nota è la stessa di allora; con una nota cambiata il medico la sceglie di nuovo (D276).
  - **Le terapie**: la riga resta collegata solo a una terapia ancora in corso.
  - **Quando non si rinnova.** Se la ricetta in corso non è finita (bozza, da firmare, in invio o in errore), il programma lo dice e non tocca niente. Se è finita (inviata, annullata o stampata su ricetta rossa) si ricomincia da capo, come con «Nuova ricetta da capo». Per le ricette ancora in corso rimanda alla pagina Ricette, per i presidi alla pagina Presidi, che ha già «Rinnova» (tappa 10).
- **Prove**: `apps/web/test/rinnova.test.ts` e, nel browser, «Rinnova» della ricetta specialistica dalla cronologia (`apps/api/test/e2e/interfaccia.test.ts`).
- **Non provato**: con la Dr.ssa Rocca, se la ricetta rinnovata è quella che si aspetta.

**D279 · Dove si prescrivono gli esami.** Domanda di Simone del 25/11/2026: come si prescrivono gli esami del sangue. Si prescrivono in «Specialistica», dal catalogo regionale. Il menu «Esami» della cartella è per i risultati, e lì non si capiva.

- **Pagina Esami.** In cima una riga dice che lì si registrano e si leggono i risultati, e che gli esami, anche quelli del sangue, si prescrivono in Specialistica, con il collegamento.
- **Ricerca dei farmaci.** Se non trova niente, propone «cerca … in Specialistica», che apre la specialistica con la stessa ricerca.
- **Dimostrazione.** Lo studio ha un pacchetto di prova, «Esami del sangue (pacchetto di prova)». Ha prelievo di sangue venoso, emocromo, glucosio, creatinina, colesterolo totale e HDL e trigliceridi, con i codici del catalogo della D.D. 590/2026. Si compone dal catalogo in uso, come i pacchetti dello studio; senza il catalogo non c'è. È una comodità da provare, non un'indicazione clinica.
- **Il nome del menu** è una domanda per la fermata (domanda 4, `docs/avanzamento.md`).

**D280 · Profilo Sanitario Sintetico al Fascicolo regionale, con la coda e le politiche di invio.** Risposta 4 della fermata del 25/11/2026 (D266): «Sì, servizi regionali (Consigliato)». Fonti: «Specifiche di integrazione tra le Cartelle Cliniche Elettroniche dei MMG/PLS e il Fascicolo Sanitario Elettronico della Regione Piemonte», FSE-PSS-SRS-01-V09 (maggio 2026); «Politiche di gestione degli invii dei messaggi verso il sistema regionale», FSE-INT-SRS-01-V02; specifiche del Gateway 2.26, capitolo 6 (eliminazione). Tutte in `docs/provenienze.md`.

- **Il giro (V09, 2 e 4).** Il programma valida il CDA sul Gateway nazionale, come prima, e ne riceve il workflowInstanceId; il medico firma PAdES; poi il Profilo va al Fascicolo della Regione con ComunicazioneMetadati, che lo pubblica sul Gateway. La pubblicazione diretta sul Gateway non si usa più.
  - **CREATE** per il primo Profilo del medico; **REPLACE** per la versione nuova, dopo RicercaDocumenti dall'OID all'UUID (scenario 3); se la versione precedente non ha l'OID regionale, la nuova è un CREATE.
  - **EsitoCaricamentoDocumento** dopo la presa in carico: «ELAB» finché la Regione non ha finito, «OK» con l'OID del documento, «KO» con la motivazione. Con «ELAB» la coda richiede l'esito dopo 1, 2, 3… minuti, fino a un'ora; dopo dieci giorni è da segnalare al CSI.
  - **UPDATE** per l'oscuramento del Profilo pubblicato, su richiesta dell'assistito (DM 7/9/2023, art. 9): «V» con P99, oppure «N» per toglierlo. Solo i metadati, senza documento.
  - **CancellazioneMetadati** per cancellare dal Fascicolo il Profilo pubblicato, con l'OID. Solo il medico che l'ha scritto, come vuole la V09 (5.3), con la conferma. La versione precedente resta sostituita.
- **I campi** sono quelli della V09, tabella per tabella: organizzazione «010», struttura «------», ruolo APR, contesto TREATMENT, «Territorio», tipo MIME del PDF con il CDA, SUM, 60591-5, PDF, IstituzioneAutore con «010» e il codice ASL del medico (D267), CodiceFiscaleAutore nel tipo XCN di IHE, AD_PSC130 due volte, **TipoAttivitaClinica «ERP»** (non più «OBS», D133), date della prestazione uguali alla data del documento, RegimeDocumento dalla tabella dei regimi della V09 (senza «AUTO»), ModalitaAlimentazione «FSE2.0», WorkflowInstanceId e Locality della validazione.
  - Nelle impostazioni dello studio repository, radice degli invii e tipo di attività non servono più: li mette la Regione quando pubblica sul Gateway. Il tipo di attività si vede, fisso.
- **Credenziali.** WS-Security con utente e password RUPAR del medico; il PIN nel messaggio, cifrato con la chiave pubblica del certificato della Regione (RSA, PKCS#1 v1.5, BASE64, 3.2.2), lo stesso del SIRPED. Nuovo uso delle credenziali, «profilo_sanitario», senza secondo fattore: la V09 non lo chiede. Un rifiuto di WS-Security (SOAP Fault «FailedAuthentication», lo standard) si annota come le altre credenziali rifiutate (D102).
  - Nel simulatore il PIN si decifra e si confronta: con la «implicit rejection» di OpenSSL un PIN cifrato con un'altra chiave non dà errore, si decifra in un valore a caso.
- **Coda e politiche di invio** (FSE-INT-SRS-01-V02, scritte per le aziende sanitarie, D266): una tabella nuova, `fse_regional_send`, un messaggio per riga.
  - niente invii dalle 00 alle 07 di Roma, quando il Fascicolo è fermo (3.2);
  - in ordine: un messaggio aspetta quelli fatti prima per lo stesso documento (3.1); uno alla volta, almeno 3 secondi fra due messaggi (3.5, 4.3);
  - tempo scaduto, rete assente, risposta senza un esito positivo esplicito, FSE_ER_000 o errori di sistema di INI (9000, 9904, 9905, 9906): si rimanda dopo 5 minuti, fino a tre volte; poi un tentativo al giorno per dieci giorni; poi il messaggio è «non arrivato» e il programma dice di segnalarlo al supporto del Fascicolo del CSI, con data e ora, codice fiscale, tipo di messaggio e documento (4.1, 4.2);
  - gli altri errori sono «da correggere»: non si rimandano da soli; «Riprova» del medico li rimanda quando ha corretto (2.1, 3.3);
  - l'amministratore sospende e riprende gli invii, per esempio su richiesta del supporto del CSI; i messaggi restano in coda (3.4, 4.5); il cambio va nel registro delle azioni di amministrazione;
  - ogni messaggio e ogni risposta nel registro degli invii, senza credenziali e con il documento indicato dall'impronta (è in `pss_file`) (3.6, 4.4).
  - Il fermo notturno e i 3 secondi sono del Fascicolo vero: con il simulatore valgono solo se le prove li accendono, così prove e dimostrazione non dipendono dall'ora.
- **Stati del Profilo.** Due nuovi: «Scartato dal Fascicolo regionale» («KO») e «Cancellato dal Fascicolo». Il Profilo firmato che la Regione non ha preso in carico si può scartare. Il Profilo preso in carico resta «in lavorazione» finché la Regione risponde: con «ELAB» per più di dieci giorni blocca il Profilo nuovo, finché «Riprova» non ha l'esito o il CSI non risponde (scelta mia: il documento potrebbe essere nel Fascicolo, e farne un altro sarebbe un doppione). Il trigger del database ammette solo questi passaggi; l'OID regionale, una volta dato, non cambia.
- **Rilettura prima della pull request: casi limite.**
  - **Il messaggio si prende prima di mandarlo**, come nella coda della ricetta rossa: per 5 minuti è di quel giro, anche con più istanze del servizio (colonna `lease_until`). Se il giro si interrompe, dopo i 5 minuti lo riprende la coda, come dopo un tempo scaduto. «Riprova» non accorcia la prenotazione: un messaggio che sta partendo non parte due volte. I 5 minuti vanno tenuti più lunghi del tempo massimo del trasporto vero, quando ci sarà.
  - **Lo scarto aspetta il messaggio che sta partendo**: i messaggi del documento si bloccano mentre si scarta, e uno prenotato dà «sta partendo in questo momento: riprova fra qualche secondo». Senza, la Regione poteva prendere in carico un Profilo appena scartato.
  - **Un messaggio solo per documento, anche con due richieste insieme**: il documento resta bloccato mentre il messaggio entra in coda. Il PDF firmato si salva una volta sola: con due «Firma e pubblica» insieme se ne salvavano due (difetto che c'era già prima di questo blocco).
  - **«KO» è definitivo**: il messaggio è chiuso, il Profilo è scartato, «Riprova» risponde di prepararne una versione nuova. Il documento firmato non cambia più (trigger del database), quindi rimandarlo non avrebbe senso.
  - **I 3 secondi valgono anche prima della richiesta dell'esito**, che è un messaggio come gli altri (4.3).
  - **Sostituzione senza la versione di prima**: se la Regione non trova la versione da sostituire (ricerca senza risultati), il messaggio è da correggere, con l'OID della versione e l'indicazione di segnalarlo al supporto del Fascicolo del CSI. Il programma non lo trasforma da solo in un CREATE: se la versione di prima c'è ancora in un modo che il programma non vede, sarebbe un doppione.
- **Che cosa la V09 non dice** (domande per il CSI, in `docs/avanzamento.md`): gli spazi dei nomi di CancellazioneMetadati, EsitoCaricamentoDocumento e RicercaDocumenti (la V09 li lascia vuoti) e il WSDL; l'algoritmo di HashDoc (qui SHA-256 come il Gateway); il formato di transactionData in resultGW; i codici di errore, tranne 1059 e 1103; il trasporto del documento in MTOM; se un CREATE ripetuto dopo un tempo scaduto, che la Regione aveva già lavorato, dà un errore o un doppione.
- **Simulatore** (`regional-publication-simulator.ts`): fa i controlli della V09 sui campi, con codici suoi che cominciano con «SIM_»; per gli errori di sistema usa INI-9000; come l'intermediario regionale pubblica, sostituisce e cancella sul Gateway simulato, che controlla workflowInstanceId, firma e 5 giorni. Al Gateway simulato si aggiunge l'eliminazione (specifiche 2.26, 6: DELETE, con UPDATE e DELETE nei token).
- **Prove**: `packages/integrations/test/pubblicazione-regionale.test.ts`, `apps/api/test/fascicolo-regionale-coda.test.ts`, `apps/api/test/profilo-sanitario.test.ts` e, nel browser, il Profilo con l'oscuramento e la sospensione degli invii (`apps/api/test/e2e/interfaccia.test.ts`).
- **Non provato**: il Fascicolo regionale vero, il kit di prova e il piano dei test del CSI per il FSE 2.0; il trasporto vero (HTTPS con TLS 1.2, MTOM); il fermo notturno con il servizio vero; due istanze vere del servizio (la prova usa due code sullo stesso database, nello stesso processo).

**D281 · Profilo allineato alla guida HL7 Italia v1.5, dove non contrasta con il Ministero.** Risposta 6 della fermata del 25/11/2026 (D266): «allineato alla guida HL7 Italia v1.5 dove non contrasta con lo schematron del Ministero; ogni PSS deve passarli tutti e due». Fonti: lo schematron generato dalla guida (runtime di ART-DECOR del 10/09/2025, in `docs/provenienze.md`); lo schematron 4.0, i dizionari e l'archivio del Gateway del Ministero (`ministero-salute/it-fse-catalogs`). Letto di nuovo il 26/11/2026 al commit `d636fc6`: lo schematron del PSS e i 16 dizionari sono identici a quelli copiati il 18/11 (commit `25b7b6b`), e i 24 codici dell'estratto LOINC ci sono tutti, con le stesse descrizioni, nella versione 2.82. Abbiamo già la versione più nuova.

- **Allineati**: passano lo schematron del Ministero e, per questi punti, quello della guida.
  - **Versione del modello del documento «1.5»** (era «1.4», copiata dall'esempio ufficiale). Il Gateway sceglie schematron e trasformazione in FHIR dalla radice del modello, non dalla versione: nell'archivio del Ministero lo schematron del PSS e la sua trasformazione sono legati solo a `2.16.840.1.113883.2.9.10.1.4.1.1`. Con «1.4» lo schematron della guida non applicava nemmeno le regole del documento, che sono per la «1.5»: per questo il conto di prima (25 errori, D265) era incompleto.
  - **Ogni `id` è un OID o un UUID.** Le osservazioni dentro le voci e le voci di assenza («nessuna allergia nota» e simili) avevano identificativi scritti dal programma, come «…-osservazione» o «allergie-assenza», che non sono validi. Ora sono UUID della versione 5 (RFC 9562, SHA-1), ricavati sempre uguali: dall'identificativo della voce in cartella per le osservazioni, da quello del documento per le voci di assenza.
  - **Indirizzo del custode con l'uso** «WP» (luogo di lavoro), dal value set AddressUse come vuole la guida; il Ministero non lo vincola.
  - **Codice OINT dell'assenza di allergie nel sistema `2.16.840.1.113883.1.11.19700`**, come vuole la guida. Lo schematron del Ministero accetta questo e `2.16.840.1.113883.5.4` (ERRORE-b94), e il Gateway ha il dizionario `…1.11.19700` con OINT: copiato senza modifiche in `fse-ufficiale/dizionari`, con l'impronta, così il simulatore del Gateway lo controlla.
- **Non allineati perché contrastano con il Ministero** (resta il Ministero, che è il controllo del Gateway) **o con la regola di non inventare valori**:
  - **Criticità dell'allergia**: la guida vuole il sistema `2.16.840.1.113883.2.9.77.22.11.6`; lo schematron del Ministero `2.16.840.1.113883.5.1063` (ERRORE-b85).
  - **Stato clinico del problema**: la guida vuole LOINC. Lo schematron del Ministero accetta LOINC o il dizionario `2.16.840.1.113883.2.9.77.22.11.11`, ma il dizionario LOINC del Gateway non ha i codici LA16666-2 e LA18632-2, che sono invece nel dizionario `…77.22.11.11`: con LOINC il Gateway non troverebbe il codice.
  - **Date non note** dell'inizio di un'allergia e di una malattia in famiglia: la guida vuole sempre una data; il Ministero accetta «UNK». Il programma non inventa date.
  - **Nomi dei codici dell'assenza di allergie**: la guida vuole «Intolerance» e sempre «Informazioni non note su allergie»; il programma usa le descrizioni dei dizionari del Ministero («intolerance», «No known allergies»). La seconda richiesta, poi, non dipende dal codice scelto.
- **Difetti dello schematron generato**: nessun CDA valido li può soddisfare, oppure le regole scattano dove non devono.
  - Elementi che lo schema del CDA non ha: `birthPlace` (nello schema è `birthplace`), «attribute @low» sulla data dei problemi (`low` è un elemento), `text` dentro `entry`, `realtedSubject` (scritto così) nell'anamnesi familiare, `typeCode` sull'osservazione dell'età d'insorgenza (sta sull'`entryRelationship`), il tipo «ts» per `codeSystemName` e `displayName`.
  - Regole con il contesto troppo largo: quelle dell'atto del problema scattano anche sulle allergie e chiedono l'osservazione del problema dentro l'allergia; il nome di una persona (con nome e cognome) chiesto per il nome dell'organizzazione del custode.
  - Valori impossibili: l'agente dell'allergia è ammesso solo dal value set «IPSNoAllergiesInfo», che è l'assenza di allergie; il codice del problema solo da organi mancanti, trapianti e assenza di problemi, senza ICD-9-CM, che il Ministero vuole per le patologie.
  - Quantità impossibili: al più una terapia e al più un parametro vitale, e sempre la voce «assenza di terapie» insieme alle terapie, mentre il Ministero vuole una o più voci, oppure l'assenza in alternativa.
  - Modelli «chiusi» che vietano ciò che lo schema del CDA rende obbligatorio (`manufacturedMaterial` nell'assenza di terapie) o che non riconoscono le sezioni e le voci appena descritte; la sezione delle allergie è cercata con l'identificativo interno di ART-DECOR (`2.16.840.1.113883.3.1937.777.63.10.415`) invece del suo modello ufficiale.
- **Prove**: nel programma (`packages/integrations/test/pss-cda.test.ts`) la versione 1.5, ogni `id` OID o UUID, unico nel documento e sempre lo stesso per lo stesso documento, l'uso dell'indirizzo del custode, il sistema del codice OINT; lo schematron del Ministero come prima. In locale, con Saxon-HE 12.5 e lo schematron della guida, sul Profilo dell'esempio delle prove (paziente inventato): 36 errori sul Profilo completo e 21 su quello con le assenze, tutti nelle due liste qui sopra; elenco in `docs/avanzamento.md`. Saxon e lo schematron della guida non sono nel repository (D92) e non girano nella CI.
- **Da chiedere**: alla domanda 10 per il CSI (quale schematron applica il servizio regionale) si aggiungono i contrasti e i difetti qui sopra, da girare a HL7 Italia se il CSI usa anche lo schematron della guida. «Ogni PSS deve passarli tutti e due» non si può fare finché lo schematron della guida ha questi difetti: è da dire a Simone alla prossima fermata.

**D282 · Risposte della fermata del 26/11/2026, dopo l'unione della #41.** Simone ha chiesto se si doveva aspettare o si poteva andare avanti. AURA aspetta il CSI (D268); le quattro domande annotate fra le fermate hanno avuto risposta con il pulsante.

- **1. Tipo di terapia mentre si prepara la ricetta**: «Casella in ricetta (Consigliata)». Il medico segna tipo (cronica, ciclo, al bisogno), tipologia S o H e «Non rimborsabile SSN» sulla riga della ricetta; alla firma il programma crea la terapia o aggiorna quella collegata. La segreteria la segna come proposta, che il medico conferma quando convalida: così resta il medico a decidere il tipo di terapia, come vogliono i requisiti.
- **3. SIAP**: «Adesso, prima di AURA (Consigliata)». Prima la parte che non dipende dal CSI: il contatto come registrazione a sé, il fumo codificato, il codice STS.11 dello studio con il tipo di struttura, l'UCCP e la tabella delle prestazioni. Poi il modulo con un simulatore del CSI, con i valori delle specifiche del Ministero finché il CSI non dà il suo formato (`docs/siap.md`).
- **4. Nome del menu «Esami»**: «Nomi nuovi (Consigliata)». Il menu della cartella si chiama «Risultati degli esami» e la Specialistica «Visite ed esami da prescrivere».
- **5. Profilo e schematron della guida HL7 Italia v1.5**: Simone ha chiesto «qual è la soluzione più corretta per fare in modo che [il programma] funzioni perfettamente?». Risposta: seguire il Ministero, l'opzione consigliata, perché il Gateway controlla il Profilo con lo schematron 4.0 e i dizionari del Ministero e non con quello della guida, che nessun documento valido può passare per intero. Seguire le regole della guida in contrasto farebbe anzi rifiutare il Profilo dal Gateway, per esempio con lo stato clinico in LOINC. L'unico dubbio, se anche il servizio della Regione usa lo schematron della guida, è la domanda 10 per il CSI; la conferma arriva con il kit di prova del CSI. Non c'è lavoro da fare: il Profilo resta com'è (D281).
- **Unione delle pull request**: «Sì, unisci con le prove verdi (Consigliata)» per le pull request di questo blocco, come per la #40 e la #41 (D275).
- **Ordine** (scelta mia): prima i nomi dei menu e il tipo di terapia sulla riga della ricetta, in una pull request; poi il SIAP. AURA dopo le risposte del CSI.

**D283 · Il tipo di terapia sulla riga della ricetta (D282, domanda 1).** Il medico segna sulla riga del farmaco che cosa è la terapia, senza aprire la scheda; alla firma il programma crea la terapia, o aggiorna quella collegata. La segreteria propone, il medico decide.

- **Dove**: sulla riga di ogni farmaco della ricetta farmaceutica, SSN o bianca, si apre il riquadro «Terapia». Ci sono:
  - il tipo: cronica, ciclo con la data di fine, al bisogno;
  - la tipologia: nessuna, suggerita (S) con medico suggeritore, struttura e data, ricovero (H);
  - «Non rimborsabile SSN».

  Per un farmaco della ricerca c'è anche «Nessuna: prescrizione occasionale», ed è la scelta per difetto: come prima, la terapia non si crea.

- **Che cosa porta la riga**: la scelta solo se cambia qualcosa. Per una terapia collegata, se è diversa dalla scheda com'è adesso; per un farmaco nuovo, se ha un tipo. Il servizio fa lo stesso controllo: una scelta uguale alla scheda non resta sulla riga, così una riga della segreteria non diventa una proposta per niente.
- **Alla firma**, quando la ricetta passa «in invio» e nella stessa transazione:
  - la terapia collegata si aggiorna: tipo, fine se ciclo, S o H, medico suggeritore se S, «Non rimborsabile SSN»;
  - senza terapia se ne crea una e la riga la prende, così la ricetta entra nel suo storico e nel contatore di R11.

  Succede una volta sola: se l'invio non riesce la scelta resta fatta, e un nuovo invio non la rifà, anche se intanto la scheda è cambiata.

- **La terapia nuova**:
  - dalla riga: farmaco, AIC, principio attivo, confezioni per ricetta, nota AIFA, «per principio attivo» e «non sostituibile»;
  - dalla banca dati in vigore: ATC, classe, gruppo di equivalenza e DPC;
  - inizio alla data della firma, fine solo per il ciclo;
  - esenzione abituale: quella della ricetta;
  - non riservata.

  La posologia della riga è un testo, la scheda ha dose, unità e frequenza. Il testo non si spezza: va nella frequenza, come per le terapie importate, se sta in 100 caratteri, altrimenti nelle istruzioni per il paziente. Dose, unità al giorno e indicazione si completano nella scheda; finché le unità al giorno mancano, R11 non conta quella terapia, come ogni scheda senza unità al giorno.

- **Controlli**:
  - la S vuole il medico suggeritore e il ciclo la data di fine, come nella scheda;
  - il ciclo non finisce prima di oggi per una terapia nuova, né prima dell'inizio della terapia collegata;
  - «Non rimborsabile SSN» va solo in ricetta bianca (requisiti, «Opzioni»; R8): in ricetta SSN la casella si toglie, non si mette;
  - il tipo si segna solo sulle righe dei farmaci, solo nella ricetta dei farmaci;
  - la terapia collegata è del paziente della ricetta.
- **Per la ricetta stessa**: la tipologia della riga va nel messaggio (indicazionePrescr) e nel campo 14 del promemoria, con la regola di sempre: la stessa per tutte le righe (D217). Le regole R4 e R11 vedono già il tipo scelto.
- **La segreteria** (requisiti, «Ruoli» e «Terapia»: il tipo lo decide il medico). Sulle righe delle terapie croniche che prepara, la sua scelta è una proposta. Il medico la vede ai controlli della ricetta da firmare, come «Proposta della segreteria · Chiede la decisione del medico», e sceglie fra due risposte:
  - «Conferma la proposta»;
  - «Non applicarla»: la ricetta parte con la terapia com'è.

  Finché il medico non decide, «Firma e invia» resta spento e il servizio non manda la ricetta. La decisione resta sulla riga e nel controllo dell'invio. La terapia la aggiorna il medico che firma: lo storico delle modifiche è a suo nome.

- **Non fatto**:
  - il tipo nella ripetizione rapida («Ripeti le terapie scelte»), che usa la scheda com'è;
  - «Riservata» per la terapia nuova: si segna nella scheda;
  - la modifica di una ricetta della segreteria: il medico la annulla e la rifà, come prima.
- **Non provato**: con il SAR e il Sistema TS veri, che la tipologia S o H sia accettata come la scrivono le specifiche lette (D273).

**D284 · SIAP, la parte che non dipende dal CSI (D282, domanda 3).** Simone ha scelto alla fermata del 26/11/2026 il SIAP prima di AURA: prima ciò che il programma può avere senza il CSI, poi il modulo con un simulatore. Le fonti sono le specifiche funzionali del Ministero, versione 1.3 di aprile 2026, mandate da Simone (`docs/provenienze.md`, «SIAP»). Fatto finora:

- **Valori del Ministero come dato.** Le tipologie e i dettagli delle prestazioni (allegati 1 e 2) e i domini dei campi dei tre tracciati sono trascritti in `packages/reference/data/siap/valori-ministero-1.3.json`, con l'impronta del PDF, «da controllare» come le altre trascrizioni. I domini sono modalità del contatto, regime dell'attività, tipologia di accesso, stato del problema, fumo e tipo di struttura.
  - Nel codice ci sono solo le chiavi (`packages/domain/src/siap.ts`): il legame fra chiave e codice del Ministero è nel file.
  - Il lettore controlla che ogni chiave del programma abbia un valore, uno solo, e che i codici non si ripetano. Se il Ministero cambia un codice, cambia il file, non il programma.
  - Il documento ha due incongruenze, scritte nella nota del file. Il codice 13 della tipologia è «ATTIVITÀ DI INIZIATIVA» nell'allegato 1 e «attività amministrativa» nella definizione del campo e nell'allegato 2: vale l'allegato 2. Il «non noto» del fumo è 9 nella definizione del campo e 3 nello schema XSD: vale la definizione del campo. Sono domande per il CSI (domanda 12), che darà il formato del suo JSON.
- **Fumo codificato negli stili di vita.** Il tracciato dell'assistito chiede il fumo come «sì», «no» o «non noto»; il programma lo aveva solo come testo.
  - Per il fattore «Fumo» il modulo chiede «Fuma adesso»: sì, no o non noto, obbligatorio. «Com'è» resta per i dettagli ed è facoltativo; senza testo, la voce dice il valore in parole («Fuma», «Non fuma», «Non noto»).
  - Gli altri fattori non hanno il valore codificato e vogliono il testo, come prima.
  - Le voci importate da altri programmi entrano anche senza il valore codificato: il programma non lo ricava dal testo, il medico lo completa.
  - Nel database è la colonna `smoking_status` dei fattori di rischio (migrazione 0057); la voce letta dalla cartella lo restituisce.
- **Da fare, nello stesso blocco**: il codice STS.11 dello studio con il tipo di struttura, il codice dell'AFT e l'UCCP; il contatto come registrazione a sé, ricavato dagli atti e confermato dal medico; poi il modulo con un simulatore. Prima, su richiesta della Dr.ssa Rocca, le RAO (D285).
- **Non provato**: il formato vero del CSI, che non c'è ancora.

**D285 · Le RAO nella ricetta specialistica (domanda della Dr.ssa Rocca del 26/11/2026).** Chiara ha chiesto se il programma ha le RAO (Raggruppamenti di Attesa Omogenei), che per ogni prestazione legano le condizioni cliniche alla classe di priorità. Non le ha: il medico sceglie la classe da sé, e R14 controlla solo che ci sia per il primo accesso. Risposte di Simone con il pulsante:

- **Quando**: «Adesso, poi il SIAP (Consigliata)». Si chiude il fumo codificato del SIAP, poi le RAO in una pull request a sé, poi si riprende il SIAP.
- **Come**: «Il medico sceglie la condizione (Consigliata)». Accanto alla prestazione c'è l'elenco delle condizioni RAO per classe; il medico sceglie quella del paziente e il programma mette la classe corrispondente, che il medico può cambiare. Senza la scelta del medico la classe resta vuota.
- **Regola 3**: la classe non la decide il programma. La condizione la sceglie il medico, che conosce il paziente; la classe viene dalla tabella ufficiale, come un dato letto, non come un suggerimento diagnostico.
- **Fonti lette**, registrate in `docs/provenienze.md`:
  - il Manuale RAO di AGENAS, luglio 2020, corretto il 13/01/2021, «in sostituzione dell'allegato C» del Piano nazionale di governo delle liste d'attesa 2019–2021;
  - la D.D. 24/12/2019 n. 973 della Regione Piemonte per la cardiologia (prima visita cardiologica, ECG, ecocolordoppler cardiaco, Holter; adulti e bambini), che «deve essere adottata da tutti i soggetti che hanno titolo ad emettere prescrizioni per conto del Servizio Sanitario Regionale»;
  - la D.D. 10/04/2019 n. 259 della Regione Piemonte per la gastroenterologia;
  - la «Guida alla lettura» della Regione (2023), con le prestazioni monitorate e i loro codici;
  - la nota della Direzione Sanità del 24/04/2024 sui percorsi di tutela: l'ASL verifica l'appropriatezza della prescrizione anche rispetto al modello RAO.
- **Da verificare**: quali tabelle valgono oggi in Piemonte per ogni prestazione. Le determine regionali sono del 2019, il manuale AGENAS del 2020; per una prestazione con una tabella regionale vale quella, per le altre il manuale, finché la Regione o l'ASL non dicono altro. È una domanda per la Dr.ssa Rocca e per l'ASL.

- **Costruito il 26/11/2026** (dettagli in `docs/rao.md`):
  - **Dati**: le 77 tabelle del manuale di AGENAS e le tabelle delle due determine sono in `packages/reference/data/rao`, «da controllare», con l'impronta del PDF. Il manuale è la versione pubblicata oggi da AGENAS; il piano nazionale delle liste d'attesa in vigore, 2026-2028, rimanda a quello.
  - **Precedenza**: per le prestazioni delle due determine, negli studi in Piemonte, valgono le tabelle regionali al posto di quelle del manuale. Ci sono la prima visita cardiologica con l'ECG, l'ecocardiogramma, l'Holter, la prima visita gastroenterologica, l'EGDS e la colonscopia.
  - **Legame con il catalogo**: il codice del nomenclatore di oggi, dall'allegato 4. Otto codici stampati nel manuale oggi sono di un'altra prestazione e sono corretti, con la nota. Dove lo stesso codice vale per discipline diverse (89.7, 89.13, 89.7A.3, 89.26.x) serve in più l'inizio della descrizione: la tabella della visita cardiologica non va alla cardiochirurgica.
  - **Scelta**: il programma mette la classe della condizione. Se il quesito è vuoto, o è il testo della condizione di prima, ci scrive il testo della condizione: è il «collegamento fra l'indicazione scelta e il quesito diagnostico» che il piano 2026-2028 chiede alla cartella (allegato A, punto 5). Con «Altro» il quesito resta del medico.
  - **Classe cambiata**: se poi il medico cambia la classe, la pagina lo dice; non ferma niente e non chiede un motivo.
  - **Righe d'emergenza** («invio al pronto soccorso»): il manuale le elenca «con finalità di promemoria». Si vedono in un riquadro a parte e non si scelgono.
  - **Classe vuota per difetto**: prima la classe partiva da «P». Ora parte vuota per tutte le ricette specialistiche, con o senza tabella; R14 ferma l'invio del primo accesso senza classe, come prima.
  - **Ricetta**: tiene la condizione com'era alla scelta: chiave, classe della tabella, testo e fonte (migrazione 0058). Il servizio la accetta solo sulla specialistica SSN del primo accesso, solo di una tabella delle prestazioni della ricetta, e mai una riga d'emergenza.
  - **Trascrizioni non controllate**: si usano solo nell'ambiente di prova e nella dimostrazione, come il catalogo (D159, D260).
- **Non fatto**: la condizione nel messaggio al SAR, che oggi non ha un campo (domanda per il CSI); le attese «vere» del Piemonte, perché le determine del 2019 dicono 180 giorni per la classe P e il manuale 120 (domanda per la Regione); le D.D. 43/2008 e 375/2009, non trovate.
- **Non provato**: le tabelle controllate da una persona; la condizione con il SAR vero.

**D286 · CI: il tempo massimo sulle prove, non sull'installazione dei browser; il PIN decifrato vuoto nel simulatore del Fascicolo.** Nel giro della pull request #43, sul commit `ccc3ac1`, la prova dell'interfaccia con WebKit si è fermata al tempo massimo del lavoro, 20 minuti (D258), con le prove quasi finite; l'altro giro dello stesso commit è verde. Il registro dice dove è andato il tempo. L'installazione di WebKit con i pacchetti di Ubuntu (`playwright install --with-deps`) ha preso 17 minuti e 48 secondi, con attese da 20 a 120 secondi per pacchetto sul server di Ubuntu (`us-east-2.ec2.archive.ubuntu.com`). Le prove, nell'altro giro, 3 minuti e mezzo. Nel giro di prima (commit `601d64d`) la stessa installazione aveva preso 9 minuti, quella della dimostrazione 4; nel giro della #41 era caduta per lo stesso motivo la dimostrazione con WebKit.

- **Scelta**: il limite stretto va sul passo delle prove, dove si ferma una prova bloccata, come voleva D258:
  - 15 minuti per la prova dell'interfaccia e per quella della dimostrazione (di solito da 4 a 6);
  - 20 per le prove di TypeScript (di solito 6) e 10 per lint e tipi (di solito 2).
- **Il limite del lavoro** sale a 45 minuti, per un'installazione lenta. Una prova bloccata si ferma come prima; un server di Ubuntu lento non fa più cadere le prove.
- **Seconda caduta, nel giro dopo** (commit `a977793`): una prova di TypeScript rossa in un giro e verde nell'altro, la prova delle credenziali del Fascicolo regionale (D280). Il PIN cifrato con il certificato sbagliato doveva dare «credenziali sbagliate», e ha dato «PIN mancante». La causa è nel simulatore. Con la «implicit rejection» di OpenSSL un PIN cifrato con un'altra chiave si decifra in un valore a caso, a volte vuoto: con Node 22, 87 volte su 20.000 (circa una su 230, contate qui). Il simulatore prendeva un PIN decifrato vuoto per un PIN mancante.
  - **Correzione**: «PIN mancante» vale solo per il campo vuoto o per un valore che non si decifra. Un PIN decifrato vuoto si confronta con quello del medico, come gli altri, ed è un PIN sbagliato. Il programma non cambia: è il simulatore.
  - **Prova**: il caso si prova sempre, con un PIN vuoto cifrato con il certificato della Regione, non solo quando capita; sabotaggio nel registro.
- **Non provato**: i limiti dei passi con un sabotaggio, come per D258. È il meccanismo di GitHub, e servirebbe una prova bloccata apposta per un quarto d'ora. Come si comporta il servizio vero della Regione con un PIN cifrato con un altro certificato si vede al collaudo con il CSI.

**D287 · Rendicontazione dell'AIR del Piemonte 2024, dopo il SIAP.** Domanda di Simone del 26/11/2026: «la reportistica accordi integrativi regionali è prevista?». Riletto l'AIR (D.G.R. 27/5/2024, n. 31-8647, B.U. n. 22 del 30/5/2024; il PDF è in `docs/provenienze.md`, impronta verificata).

- **C'è già**: la distinta delle prestazioni aggiuntive con il CSV (D212, D213), compresa la voce dell'art. 35, comma 4; i riepiloghi per periodo (D201); il registro di AFT (art. 22, D161).
- **Manca**:
  - **cure domiciliari** (art. 35 e norma finale 12): per l'ADI l'apertura del caso e la dimissione protetta (75 € ciascuna) e ogni accesso programmato (27 €); per l'ADP-PID la scheda di attivazione (75 €) e ogni visita (40 €), da registrare sul portale regionale. Nei requisiti c'è il «registro degli accessi a domicilio» (sezione «Accessi domiciliari»: data, ora di inizio e fine, tipo di assistenza, attività svolte) «per la rendicontazione prevista dagli accordi con l'ASL». Non era stato fatto, e non era nemmeno fra le cose aperte: trovato adesso;
  - **vaccinazione antinfluenzale** (art. 37, comma 7): l'elenco nominativo dei vaccinati sul portale entro il 31 gennaio dell'anno dopo, con la data di nascita e, sotto i 65 anni, la categoria di rischio. Il compenso dipende da questo obbligo. Il programma registra vaccino, lotto, dose e campagna, non la categoria di rischio;
  - **screening oncologici** (art. 37, comma 6): il compenso per caso dipende dalla quota degli eleggibili inviati;
  - **governo clinico e obiettivi di AFT** (artt. 16–18): indicatori di processo e di risultato decisi ogni anno da ASL, Distretto e UCAD. L'art. 22 chiede ai programmi l'estrazione dei dati per rendicontarli.
- **Risposte di Simone con il pulsante**: «Dopo il SIAP (Consigliata)»; per che cosa comprende, «Fa' ciò che serve».
  - **Ordine**: prima il resto del SIAP senza il CSI (codice della struttura, contatto, documenti), poi l'AIR in una pull request a sé, poi AURA quando risponde il CSI (D268).
  - **Che cosa**: tutto ciò che serve alla rendicontazione dell'AIR:
    - gli accessi domiciliari (ADI, ADP, ADP-PID), con i compensi come dato e il riepilogo del mese con il CSV;
    - la categoria di rischio sulla vaccinazione antinfluenzale e l'elenco dei vaccinati per il portale;
    - screening e indicatori di AFT come meccanismo, con i valori vuoti «da completare» finché Regione e ASL non li danno.
  - **Formati**: quelli dei portali non sono pubblici. Come per le prestazioni aggiuntive, CSV con i campi che l'AIR nomina, da confermare con l'ASL.
- **Importazione** (domanda di Simone dello stesso giorno: «l'importazione da altri software, con un rapporto di cosa è entrato e cosa no, l'abbiamo già lavorata? Le vaccinazioni e prestazioni PIPP?»). L'importazione c'è dalla tappa 15 (D173), con il rapporto riga per riga; le vaccinazioni sono una destinazione, le prestazioni aggiuntive no. Risposta con il pulsante: «Sì, con l'AIR (Consigliata)».
  - Nello stesso blocco dell'AIR, le **prestazioni aggiuntive fatte con altri programmi** diventano una destinazione dell'importazione. Passano dagli stessi controlli della registrazione a mano e hanno il segno «con un altro programma».
  - Entrano nella distinta solo per i mesi non ancora inviati; per gli altri restano storia della cartella.
  - La **categoria di rischio** dell'antinfluenzale entra anche fra i campi della destinazione «Vaccinazioni».

**D288 · Pacchetti regionali: niente di specifico di una regione nel nucleo.** Richiesta di Simone del 26/11/2026: il programma deve poter servire, un domani, tutte le regioni. Integrazioni (ricetta, anagrafe, Fascicolo), cataloghi, esenzioni, scadenze, regole e tutto ciò che è strettamente legato al Piemonte stanno in un pacchetto regionale, scelto in base alla regione e all'ASL del medico. Il Piemonte è il primo pacchetto; quelli delle altre regioni si scrivono quando c'è l'elenco di che cosa serve da ogni regione o ente. Domanda: «Fattibile?».

- **Fattibile.** Oggi il piemontese è sparso:
  - nelle integrazioni: SAR del CSI per la ricetta dematerializzata e per la rossa in DPCM, AURA, Fascicolo regionale con la pubblicazione V09 e l'accesso con SPID o CIE, codice del gestionale con l'ASL del medico;
  - nei dati: catalogo regionale (D.D. 590 e 710/2026), tabelle RAO delle due determine, prestazioni aggiuntive dell'AIR;
  - nelle regole: valori piemontesi nello stesso insieme di quelli nazionali, senza dire a quale regione valgono (R1 della specialistica, la DPC dei farmaci PHT);
  - in circa 90 file di servizio, interfaccia, dimostrazione e pacchetti che nominano Piemonte, CSI, SAR o AURA, fra testi, pagine e flussi.
- **Come**:
  - un pacchetto per regione, con dentro le varianti delle singole ASL (gli accordi aziendali), scelto dal codice della regione dello studio e dall'ASL del medico;
  - nel pacchetto le integrazioni (ricetta, anagrafe, Fascicolo, invio del SIAP, canale delle prestazioni aggiuntive), ognuna con il suo simulatore, e cataloghi, esenzioni regionali, scadenze e valori delle regole, con versioni e fonti come oggi;
  - il nucleo tiene solo il nazionale (Sistema TS, INPS, Gateway del Fascicolo nazionale, nomenclatore LEA, AIFA, ICD-9-CM, RAO di AGENAS, valori del SIAP). Per una regione senza pacchetto il programma usa le parti nazionali e dice che cosa manca;
  - una prova, come quella del nome del prodotto: fuori dal pacchetto della regione nessun nome di regione, di ente o di atto regionale.
- **Risposta di Simone con il pulsante**: «Dopo il SIAP nazionale (Consigliata)».
  - **Ordine**: prima la parte nazionale del SIAP (codice della struttura, contatto, documenti) con la sua pull request. Poi lo scheletro (interfacce, scelta del pacchetto, la prova) e lo spostamento del Piemonte, un pezzo alla volta (dati, regole, integrazioni, testi), con le prove sempre verdi, in pull request loro. Poi il modulo del SIAP con il CSI, la rendicontazione dell'AIR (D287) e AURA, scritti già nel pacchetto del Piemonte.
  - **Fino allo spostamento**: il codice nuovo nazionale non nomina il Piemonte; quello regionale si scrive in moduli a parte, facili da spostare.

**D289 · SIAP: codice e tipo della struttura dello studio, codice dell'AFT e UCCP (D284, passo 1c).** Il tracciato dell'organizzazione del SIAP vuole, per ogni contatto, il codice della struttura in cui il medico lavora, il tipo di struttura, l'AFT e l'UCCP (specifiche funzionali del Ministero, versione 1.3, § 3.10, e allegato 3). Le parole sono quelle del Ministero, quindi nazionali: stanno nel nucleo (D288).

- **Studio**: in Strumenti › Studio, riquadro «Struttura per il SIAP», un gruppo a sé (`struttura`), che si manda intero come gli altri e lo cambia l'amministratore dello studio.
  - Il **codice della struttura** ha 6 lettere o cifre, la forma del tracciato, controllata dal servizio e da un vincolo del database. Si scrive in maiuscolo e vuoto vuol dire «non ancora dato».
  - Non si controlla il prefisso del transitorio («MM» e quattro cifre per uno studio di medicina generale): finita la fase transitoria arrivano i codici STS.11 veri, e un controllo sul prefisso li rifiuterebbe.
  - Il **tipo di struttura** è per difetto lo studio di medicina generale. Lo studio può essere solo uno dei primi cinque tipi del Ministero: studio di medicina generale, studio di pediatria, sede unica di un'AFT, di un'UCCP, Casa della Comunità. Guardia medica, guardia turistica e strutture semiresidenziali e residenziali sono sedi in cui il medico lavora, non il suo studio: vengono con il contatto (passo 1d). Nel database ci sono tutti e nove, con le chiavi del dominio; codici e descrizioni vengono dalla trascrizione delle specifiche (D284).
  - Il codice mancante **non** va fra i dati «da completare» in cima alla pagina: finché il flusso del SIAP non c'è sarebbe un avviso fisso, e la Regione può non averlo ancora dato. L'aiuto è nel riquadro.
- **AFT**: il codice della struttura dell'AFT si aggiunge al codice dato dall'ASL, che resta: non è detto che siano lo stesso. In più l'UCCP a cui afferisce l'AFT, con nome e codice della struttura. Li cambia un medico titolare che fa parte dell'AFT, come gli altri dati dell'AFT; stessa forma e stesso vincolo del database.
  - Con lo studio medico il tracciato vuole i codici dell'AFT e dell'UCCP tutti e due o nessuno (allegato 3). Con uno solo la pagina lo dice, ma non ferma niente: nel transitorio il Ministero solleva quei vincoli.
- **Non fatto**: le altre sedi del medico, che vengono con il contatto; il controllo dei codici con un elenco ufficiale, che non c'è.
- **Non provato**: i codici veri, che dà la Regione; come li manderà il CSI.

**D290 · Strumenti con l'intelligenza artificiale che non decidono.** Domanda di Simone del 26/11/2026: «che ne dici di prevedere qualcosa tipo MediEvidence di Genomedics?». Letta la pagina pubblica di Medi Suite (`https://medisuite.it/`, 26/11/2026). MediEvidence è un assistente con l'intelligenza artificiale per il medico di medicina generale: risponde con linee guida, letteratura, schede dei farmaci e PubMed, con le fonti, anche sul singolo paziente. Il suo esempio dà le priorità di revisione delle terapie di un paziente, «decide il medico». Nella stessa suite ci sono il riassunto della cartella, la lettura dei referti in dati strutturati da validare e la proposta dei codici ICD-9 dal testo del diario.

- **Il limite**: un suggerimento terapeutico o diagnostico sul singolo paziente urta la regola 3 («non diventare un dispositivo medico»). Per la lettura di qui, il software che dà informazioni usate per decisioni terapeutiche è almeno di classe IIa (regolamento UE 2017/745, allegato VIII, regola 11), e con l'AI Act diventa un sistema ad alto rischio. È da confermare con il consulente regolatorio.
- **Risposta di Simone con il pulsante**: «Solo strumenti che non decidono (Consigliata)». La regola 3 resta.
  - **Che cosa**:
    - i valori dei referti letti e proposti come dati strutturati, da validare;
    - i codici ICD-9 proposti dal testo che il medico ha scritto, con la sua conferma;
    - una ricerca nelle linee guida e nelle schede tecniche che non usa i dati del paziente.
  - **Come**: il medico conferma sempre; il servizio di intelligenza artificiale è un'interfaccia con un simulatore, come le altre integrazioni (regola 7); i dati restano nell'UE (regola 8). Il fornitore e la valutazione d'impatto sulla protezione dei dati si decidono prima di collegarne uno vero. Niente si copia da Medi Suite (regola 2).
  - **Quando**: dopo il blocco di oggi, cioè SIAP, pacchetti regionali, AIR e AURA.

**D291 · SIAP: il contatto, ricavato dagli atti e confermato dal medico (D284, passo 1d).** Il tracciato 2 del SIAP vuole un contatto per ogni incontro fra il medico e l'assistito: modalità, regime dell'attività, tipologia di accesso, il problema principale con il suo stato, e le attività e prestazioni con tipologia, dettaglio e quantità (specifiche funzionali del Ministero 1.3, § 3.9.2, allegato 2). Il programma oggi ha gli atti sparsi nel giorno: note del diario, ricette, certificati, vaccinazioni, prestazioni aggiuntive. Il contatto diventa una registrazione a sé: il programma lo propone dagli atti, il medico lo conferma o lo scarta, e al SIAP andranno solo i contatti confermati.

- **Un contatto per paziente, medico e giorno**: il medico è chi ha fatto gli atti (autore della nota, chi ha firmato la ricetta o il certificato, chi ha registrato la vaccinazione o la prestazione aggiuntiva), anche il sostituto. Il Ministero ammette un contatto solo per eventi collegati anche in giorni diversi (§ 3.9.2, nota 1); qui si propone per giorno, e il medico unisce scartando.
- **Atti che contano**: del medico, non annullati, non importati da altri programmi (quelli li ha già contati l'altro programma). Le ricette contano inviate o stampate, i certificati di malattia inviati (il certificato che ne rettifica un altro non è un atto nuovo), i certificati dai modelli rilasciati, i presidi dell'assistenza integrativa prescritti dal medico di famiglia. Le prestazioni aggiuntive registrate dalla segreteria, che le prepara (D212), sono del titolare dell'archivio.
- **Tipologia e dettaglio** (allegato 2), come dato e proposta, che il medico cambia:
  - nota del diario in studio, a domicilio o in televisita: «Visite», «Visita di controllo»; al telefono: «Visite», «Altro»;
  - ricetta farmaceutica: «Rinnovo farmaci continuativi» per le righe di una terapia cronica cominciata prima del giorno della ricetta, «Nuovi farmaci» per le altre;
  - ricetta specialistica: «Visite specialistiche» per le prestazioni la cui descrizione dice «visita», «Esami diagnostici» per le altre;
  - ricetta e prescrizione dei presidi: «Prescrizioni di specialistica», «Altro»; i presidi dell'assistenza integrativa (DPCM LEA, art. 10) non sono la «Protesica» (art. 17), da confermare;
  - certificato di malattia: «Malattia»; certificato dai modelli: «Idoneità svolgimento attività sportive non agonistiche» per quello sportivo, «Altro» per gli altri;
  - vaccinazione: «Stagionali (influenza e covid)» se la campagna o il vaccino lo dicono; altrimenti «Dell'infanzia» sotto i 12 anni, «Dell'adolescenza» sotto i 18, «Dell'età adulta» dopo;
  - prestazione aggiuntiva: il dettaglio della corrispondenza con il catalogo, per serie (`packages/reference/data/siap/`: l'allegato 6 dell'ACN, e in un file a parte l'accordo regionale; «da controllare»); senza corrispondenza «Altro»;
  - scelta del medico che comincia quel giorno: «Censimento», «Presa in carico iniziale paziente», nel contatto dello stesso giorno. Da sola non fa un contatto: una scelta arrivata da AURA non è un incontro; se il medico vede il paziente un altro giorno, la presa in carico la aggiunge lui.
  - La **quantità** è il numero di atti con quel dettaglio (per una prestazione aggiuntiva, quante ne sono registrate), al più 9: il campo ha una cifra. Al più 15 attività per contatto, come il tracciato.
- **Modalità**: dal diario (studio, domicilio, televisita come telemedicina, telefono come online o telefono); con più note vale la prima di domicilio, studio, televisita, telefono; senza note, la visita del certificato di malattia (domiciliare o ambulatoriale); altrimenti «Non noto».
- **Regime**: ciclo di scelta. L'attività oraria non è nel programma.
- **Tipologia di accesso**: programmato se il paziente aveva un appuntamento quel giorno; diretto se c'è una nota del diario senza appuntamento; altrimenti non noto. Da confermare con la Dr.ssa Rocca (`docs/siap.md`).
- **Problema**: il programma non sa per quale problema è avvenuto il contatto. Propone il codice generico V70.0, «Esame medico generale di routine in un servizio di cura» (l'esempio del Ministero è «V70 esame medico generale»; il codice con la cifra dopo il punto è quello dell'elenco ICD-9-CM), con lo stato «Non noto». Il medico sceglie fra i problemi attivi del paziente con il codice ICD-9-CM; allora lo stato viene dal problema (quesito aperto: sospetto; cronico: associato alla patologia cronica; gli altri: in evoluzione, da confermare con la Dr.ssa Rocca) e la data di apertura è l'inizio del problema.
- **Progressivo**: alla conferma, il numero del contatto nel giorno, nello studio, dal primo in poi. Il Ministero lo vuole dopo il codice della struttura (6 caratteri più 4 cifre); per il disciplinare e per il CSI conta i contatti dell'assistito o del medico (domanda 12 per il CSI). Il codice della struttura e il tipo si fermano nel contatto alla conferma.
- **Dopo la conferma**: un atto nuovo dello stesso paziente, medico e giorno, o un atto contato e poi annullato, fa vedere il contatto «da aggiornare»; aggiornandolo entrano le prestazioni degli atti nuovi, sommate a quelle di prima (per il SIAP sarà una variazione). Un contatto scartato, con il motivo, non si ripropone; non si cancella (storico e divieto di cancellazione nel database) e si può confermare di nuovo. Lo scarto libera il progressivo, che la conferma dopo può riprendere: nessun contatto è ancora partito.
- **Chi**: il medico per i suoi contatti (permesso nuovo `siap.contacts`, anche al sostituto per i contatti suoi); la segreteria no (regola 5). Si vedono i pazienti degli archivi su cui il medico lavora oggi; i contatti di un paziente passato poi a un altro archivio si confermano prima del passaggio. Il periodo di una lettura è al più di 31 giorni.
- **Regola 3**: è un dato amministrativo per il flusso del Ministero; il programma non suggerisce diagnosi, propone solo dagli atti del medico.

**D292 · Pacchetti regionali: lo scheletro (D288).** Dopo la parte nazionale del SIAP (#44), lo scheletro dei pacchetti regionali, prima di spostare il Piemonte un pezzo alla volta. La descrizione intera è in `docs/pacchetti-regionali.md`.

- **Dove**: un pacchetto del workspace, `@mmg/regions` (`packages/regions/`).
  - Il nucleo (`src/`) tiene le parti che un pacchetto può dare, il contratto di un pacchetto e la scelta, e non nomina nessuna regione.
  - L'elenco dei pacchetti (`src/registry.ts`) è l'unico file del nucleo che le nomina, come `brand.ts` per il nome del prodotto.
- **Le cartelle di un pacchetto**: `regions/<chiave>/` in ogni livello del programma (`packages/regions/`, `apps/api/src/`, `apps/web/src/`, `apps/demo/src/` e le prove).
  - Un pacchetto attraversa i livelli: AURA usa il database e sta nel servizio, il SAR e il suo simulatore no, i testi stanno nelle pagine.
  - Un solo pacchetto del workspace per tutte le regioni: un pacchetto del workspace per regione costerebbe una configurazione per ognuna senza dare niente di più.
- **Le parti**: dodici, dalle integrazioni di D288 (ricetta, anagrafe, Fascicolo, invio del SIAP, prestazioni aggiuntive) e dai dati (rendicontazione dell'AIR, catalogo, RAO, distribuzione per conto, esenzioni, scadenze, valori delle regole). Il nome di ogni parte nelle pagine è nazionale.
- **La scelta**:
  - la regione viene dal nome scritto nei dati dello studio, riconosciuto con l'elenco delle aziende sanitarie del Ministero (D267), che ne dà il codice; il pacchetto è quello con lo stesso codice;
  - la variante dell'ASL (accordi aziendali) è quella del codice ASL del medico;
  - una regione senza pacchetto ha solo le parti nazionali, e Strumenti › Studio lo dice, con le parti che mancano.
- **Il manifesto del Piemonte**: otto parti, tutte ancora nel nucleo, ognuna con che cosa è e con le decisioni; le parole che nominano la regione, i suoi enti, servizi e atti (CSI, SAR, SIRPED, AURA, RUPAR, LCCE, le determinazioni e le delibere, la voce dell'AIR), anche come appaiono nel codice (`auraLink`, `SimulatedSar`, `/aura`).
- **La prova dei nomi regionali**: come quella del nome del prodotto, riga per riga e nei percorsi.
  - Fuori dalle cartelle del pacchetto le sue parole stanno solo nei file dell'inventario, con lo stesso numero di righe.
  - L'inventario, 235 file e 2298 righe oggi, si accorcia a ogni spostamento con `pnpm --filter @mmg/regions inventario`, che non lo fa crescere senza `--anche-in-piu`, da usare solo con una decisione scritta.
  - Le eccezioni hanno il motivo nella prova: le migrazioni, che sono storia; l'elenco nazionale delle aziende sanitarie; l'elenco ICD-9-CM, dove il nome dell'anagrafe è anche un sintomo; l'elenco dei pacchetti e l'inventario stesso.
  - Conta le righe e non i file perché anche un file già nell'inventario non deve prendere righe regionali nuove.
- **Non fatto**:
  - lo spostamento, con l'ordine proposto in `docs/pacchetti-regionali.md` (dati, regole, integrazioni senza database, servizi con il database, pagine, dimostrazione, prove), una pull request per pezzo;
  - le alternative nazionali per una regione senza pacchetto (per esempio la ricetta SSN al Sistema TS senza il servizio regionale), da scrivere quando servono.

**D293 · Governo clinico come MilleGPG, e il confine con il dispositivo medico.** Domanda di Simone del 26/11/2026: «quanto a GPG (General Practice Governance)? che ne pensi?». GPG è MilleGPG di Genomedics e Millennium, nato su indicazione della SIMG: un modulo aggiuntivo di Millewin che estrae i dati della cartella e ne ricava indicatori (audit clinico, appropriatezza farmacologica, rischio clinico), con un cruscotto, il confronto con Health Search e con la mediana del gruppo, e promemoria nella cartella. Proposta con il pulsante: il governo clinico che misura e non decide. Risposta di Simone: «Valuta fin dove possiamo spingerci senza che debba essere classificato in classe II. Finché possiamo fare noi tutto il lavoro ok. Valuta cosa offre quel tool e capiamo se è classificato come dispositivo medico».

- **Fonti lette**: la linea guida MDCG 2019-11 rev. 1 (giugno 2025) e il manuale sui casi di confine, versione 5 (aprile 2026), dal sito della Commissione europea; EUDAMED per nome commerciale. La valutazione è in `docs/dispositivo-medico.md`, da confermare con il consulente regolatorio.
- **Il confine**: per l'aiuto alla decisione non c'è una classe I.
  - Un modulo che dà informazioni sul singolo paziente per decidere diagnosi o terapia è almeno di classe IIa per la regola 11. La linea guida dice che quella parte della regola «si applica in generale a tutto il software dispositivo medico». Gli esempi di classe I sono un'app per la fertilità e un aiuto alla comunicazione.
  - Il confine utile è quindi fra «dispositivo medico» e «non dispositivo medico». Fin lì possiamo fare tutto da noi, e la regola 3 resta.
- **Fuori dal dispositivo medico**: la cartella e i moduli non medici dell'elenco della linea guida (dati amministrativi, storia clinica, fatturazione, rimborsi, prescrizione e dispensazione); la ricerca con i criteri del medico, che è «ricerca semplice»; i dati di popolazione aggregati e i registri.
- **Dentro, almeno classe IIa**:
  - avvisi su interazioni e dosi, raccomandazioni terapeutiche, segnalazione dei pazienti ad alto rischio perché si intervenga (esempi della linea guida);
  - calcolatori clinici come CHA₂DS₂-VASc e Cockcroft-Gault (manuale sui casi di confine).
- **MilleGPG in EUDAMED** (26/11/2026): nessun dispositivo «MilleGPG» o «Mille GPG». C'è «MILLEWIN» di Millennium S.p.A., di classe I. La scheda intera non è letta: il controllo dei permessi della sessione ha fermato le altre interrogazioni. Non si sa se MilleGPG sia dentro quella registrazione. Letto con la linea guida, il suo cruscotto aggregato sta fuori dal dispositivo medico; appropriatezza farmacologica, rischio clinico e promemoria sul singolo paziente starebbero dentro.
- **Che cosa si fa**: il governo clinico che non decide, con la rendicontazione dell'AIR (D287), che chiede già gli indicatori di AFT e l'estrazione dei dati (artt. 16–18 e 22):
  - nel nucleo il meccanismo: indicatori come dato con fonte e versione, conteggi sui pazienti del medico, cruscotto, confronto nell'AFT con soli numeri aggregati, ricerca con i criteri del medico;
  - nel pacchetto del Piemonte gli indicatori dell'AIR e dell'ASL, con i valori «da completare» finché non li danno;
  - le definizioni da atti pubblici o scritte dal medico, mai da MilleGPG o da Health Search (regola 2).
- **Non si fa**: promemoria nella cartella, punteggi e calcolatori clinici, giudizi di appropriatezza sul singolo paziente.
- **Aspetta il consulente regolatorio**: gli elenchi nominativi degli indicatori per l'audit. Sono ricerche, ma servono ad agire sui singoli pazienti, e la linea guida dice che una ricerca non è «semplice» se contribuisce a uno scopo medico. Le altre voci da confermare sono in `docs/dispositivo-medico.md`. _Chiusa da D294, senza consulente: gli elenchi di pazienti da richiamare non si costruiscono._
- **La schermata di GPG** (la pagina iniziale della versione «7.0.0 CE», mandata da Simone lo stesso giorno: «le grafiche di GPG sono molto funzionali»). Letta solo nella conversazione, non entra nel repository; come per Next² (D89) suggerisce funzioni, non impaginazione, testi, nomi o icone (regola 2).
  - **Idee che restano fuori dal dispositivo medico**: i conteggi per area (malattie croniche, vaccinazioni, screening), ognuno con il dettaglio e la fonte dell'indicatore; il confronto con i colleghi dell'AFT con soli numeri aggregati; un indice di completezza dei dati della cartella (quanti pazienti hanno fumo, peso, pressione registrati), che è qualità del dato e serve anche al SIAP; gli obiettivi dell'AFT e degli accordi aziendali; la data dell'ultimo calcolo.
  - **Fuori**: le carte del rischio (calcolatori), l'appropriatezza sul singolo paziente, il rischio clinico, le estrazioni di pazienti con l'intelligenza artificiale. Gli elenchi dietro i conteggi restano nella zona da confermare.
  - «CE» accanto alla versione può essere la marcatura di dispositivo medico, coerente con le carte del rischio, ma può voler dire altro: non verificato.
  - **La grafica**: serve una pagina nuova, il cruscotto del governo clinico, con i colori e i caratteri del programma (D69): numeri con la parola accanto, barre semplici con la mediana dell'AFT, mai il colore da solo; niente indicatori a lancetta, che si leggono peggio e non reggono l'accessibilità.
  - **Risposta di Simone con il pulsante**: la bozza della pagina, con dati inventati, «Quando arriviamo all'AIR (Consigliata)»: prima di costruirla, da guardare e scegliere. Intanto continua lo spostamento del Piemonte.

**D294 · Classe I fatta da noi: non fattibile; fuori dal dispositivo medico, con le scelte prudenti.** Domanda di Simone del 26/11/2026: «valutiamo se possiamo arrivare in classe I senza facendo noi tutto il lavoro senza dover avvalerci di consulenti esterni e senza dover pagare somme inutili proprio perchè volendo il lavoro possiamo farlo noi. non voglio che questo resti da chiarire, preferirei chiarirlo subito». Poi, sullo stesso tema: «per un altro progetto (Ponderis) potrà entrare in classe I facendo noi tutto il lavoro regolatorio, fascicolo e via dicendo. Ma attendo conferma su come procedere su questo fronte...». Proposta con il pulsante: fuori dal dispositivo medico, scelte prudenti. Risposta: «Valutiamo se fattibile in classe I, facendo noi tutto il lavoro come con Ponderis. Se non fattibile ok "Fuori dal DM, scelte prudenti"».

- **Non fattibile.** Le funzioni che farebbero del programma un dispositivo medico (interazioni, dosi, carte del rischio, appropriatezza e promemoria sul singolo paziente) danno informazioni usate per decidere diagnosi o terapia: sottoregola 11a, almeno classe IIa, con l'organismo notificato.
  - La tabella della linea guida MDCG 2019-11 rev. 1 per la regola 11 (allegato III) mette in classe IIa anche il caso più leggero, un'informazione che soltanto «informa la gestione clinica» in una situazione non grave: «IMDRF risk category II and IMDRF risk category I products are classified as MDR class IIa as per Rule 11». La classe I non è nella tabella.
  - La classe I (sottoregola 11c) resta al software medico che non serve a decidere e non monitora: gli esempi sono un'app per la fertilità e un aiuto alla comunicazione. Nessuna funzione utile alla cartella è di quel tipo.
  - Diventare dispositivo medico di classe I non darebbe quindi nessuna funzione in più, e porterebbe gli obblighi di un fabbricante.
- **Fuori dal dispositivo medico, senza consulente esterno.** Le voci della zona di confine si chiudono con la lettura più prudente (`docs/dispositivo-medico.md`, «Le scelte prudenti»):
  - gli elenchi di pazienti da richiamare (dietro un indicatore, per un controllo, una cura, una vaccinazione o uno screening) non si costruiscono; gli elenchi di atti già fatti, per rendicontare (vaccinati, inviati allo screening, prestazioni), sì: sono registri;
  - la ricerca con i criteri scritti dal medico sì, senza criteri clinici già pronti forniti dal programma;
  - R11 resta: conta date e quantità delle ricette e non usa dati clinici. Il testo della sua fonte, «da validare con la Dr.ssa Rocca e con il consulente regolatorio (MDR)», cambia con la prossima versione delle regole, che viene con lo spostamento delle regole nel pacchetto regionale (D292);
  - le RAO restano (D285): la condizione la sceglie il medico, la classe è quella dell'atto;
  - gli strumenti con l'intelligenza artificiale di D290 restano come deciso: convertono e codificano senza interpretare, e la ricerca nelle linee guida non usa i dati del paziente;
  - i valori fuori dall'intervallo del referto restano senza giudizio (D71).
- **Nei documenti**: M2 del collaudo non è più il consulente ma la lettura di queste scelte da parte di Simone; la voce fra le cose aperte è tolta. I requisiti (`docs/requisiti.md`) sono la copia della revisione 45 e restano com'erano: dove parlano del consulente regolatorio per i calcolatori e gli avvisi, vale questa decisione, perché quelle funzioni non si aggiungono.
- **Non letto**: il testo del regolamento su EUR-Lex (bloccato da qui) e le guide per i fabbricanti di classe I (MDCG 2019-15) e per la persona responsabile della conformità (MDCG 2019-7), che il sito della Commissione ha rifiutato per troppe richieste. Servono a Ponderis, non a questa decisione.

**D295 · Spostamento del Piemonte, primo pezzo: i dati nel pacchetto regionale (D288, D292).** Il primo pezzo dell'ordine di `docs/pacchetti-regionali.md`.

- **Che cosa si sposta**, in `packages/regions/piemonte/data/`:
  - `trascrizioni/`: il catalogo regionale (D.D. 590 e 710/2026) e le prestazioni aggiuntive dell'AIR 2024;
  - `rao/`: le tabelle delle D.D. 973 e 259/2019;
  - `siap/`: la corrispondenza fra la voce dell'AIR e i dettagli del SIAP.
- **Restano nazionali**, in `packages/reference/data/`: ICD-9-CM, allegati dei LEA, allegato 6 dell'ACN, manuale RAO di AGENAS e valori del Ministero per il SIAP.
- **Come le trova il nucleo**: dall'elenco dei pacchetti (`regionalDataDirs` in `@mmg/regions`), senza nominare la regione. `@mmg/reference` dà le cartelle nazionali e quelle dei pacchetti (`TRANSCRIPTION_DIRS`, `SIAP_DIRS`, `RAO_FILES`); il nome vecchio `REGIONAL_TRANSCRIPTIONS`, che indicava una cartella sola con dentro anche il nazionale, non c'è più (`TRANSCRIPTIONS_DIR` è la cartella nazionale).
- **Importazione da più cartelle**: le trascrizioni si leggono da tutte le cartelle, nell'ordine (prima la nazionale). Il percorso dentro la cartella nomina la trascrizione nel rapporto: lo stesso percorso in due cartelle è rifiutato per tutte e due, con il motivo, perché non si saprebbe quale è entrata. `BANCHE_DATI_TRASCRIZIONI` e `--trascrizioni` sostituiscono ancora tutto con una cartella sola.
- **Nessuna versione nuova**: una versione di una banca dati si riconosce dalla serie e dall'impronta del CSV, non dal percorso; spostare i file non cambia niente nel database.
- **Tabelle RAO**: si leggono nell'ordine AGENAS e poi i file di ogni pacchetto per nome, quindi la D.D. 259 prima della 973 (prima era il contrario). Le due determine non hanno codici del nomenclatore in comune: i risultati non cambiano.
- **Mappature**: i titoli delle mappature delle trascrizioni del catalogo e della distribuzione per conto non nominano più la regione (versione 2026-11-26.1): il formato della trascrizione è il nostro, uguale per ogni regione.
- **Dimostrazione**: lo script del database di partenza cerca ogni trascrizione nelle cartelle nazionale e dei pacchetti; il disco virtuale porta le tabelle RAO e le corrispondenze di ogni pacchetto, trovate dalla cartella `packages/regions` senza nominare la regione. Le trascrizioni non entrano nel disco virtuale: sono già nel database di partenza, come prima.
- **Manifesto**: le tabelle RAO passano «nel pacchetto». Catalogo e prestazioni aggiuntive restano «nel programma, da spostare»: per il catalogo restano la fonte di `sync/` e i dati d'esempio, per le prestazioni aggiuntive i testi delle pagine.
- **Inventario**: da 235 file e 2298 righe a 219 e 2250.
- **Non fatto**: le fonti regionali di `sync/` (catalogo, distribuzione per conto), che vogliono un pezzo a sé: `sync/` è in Python e deve imparare a leggere le fonti dei pacchetti; le prove regionali, che si spostano per ultime.
- **Prova instabile corretta**: nella prova del Fascicolo regionale, il PIN cifrato con il certificato sbagliato a volte non si decifra affatto, perché il numero cifrato supera il modulo della chiave della Regione. Allora il simulatore risponde «PIN mancante» invece di «credenziali». Misurato con Node 22 su 1560 coppie di chiavi: 118 volte; mai (0 su 780) quando il modulo del certificato sbagliato è più piccolo. La prova ora sceglie un certificato con il modulo più piccolo.
- **Prova instabile della dimostrazione con WebKit** (pull request #46). Il passo della ricetta rossa è caduto una volta, mentre lo stesso commit era verde nell'altro giro: dopo il clic su «Stampa la ricetta rossa» il modulo non si è aperto. Il pulsante sta nel riquadro della ricetta, nella pagina Ricette, dove ogni sezione e le righe di ogni ricetta si caricano per conto loro e, arrivando, lo spostano in basso. Se lo spostamento cade fra la pressione e il rilascio del tasto, il clic non arriva al pulsante.
  - La prova ora aspetta la pagina ferma prima dei clic dei due passi degli invii senza risposta: nessuna sezione in caricamento e le righe della ricetta arrivate.
  - Se il modulo non si apre, l'errore dice che cosa mostra il riquadro.
  - La causa è quella probabile: WebKit qui non c'è, e il guasto non si ripete a comando.

**D296 · Spostamento del Piemonte, secondo pezzo: le regole di prescrizione nazionali e le aggiunte della regione (D288, D292).** Il secondo pezzo dell'ordine di `docs/pacchetti-regionali.md`. Con questo pezzo cambia anche la fonte di R11, come aveva deciso D294, e la fonte di R17 prende l'allegato C della D.D. 1452/2023, come chiedeva D196.

- **Versione nazionale 2026-11-26.1**, in vigore dal 26/11/2026. È la 2026-11-25.2 senza le parti della regione:
  - R1 torna al testo dei requisiti, «La ricetta SSN vale 30 giorni», con la sola fonte AIFA;
  - R5 e R17 hanno le sole fonti nazionali;
  - R9 ha come fonte «Anagrafe regionale degli assistiti e catalogo delle esenzioni»;
  - R18 dice che il controllo finale è del servizio che riceve la ricetta (della Regione o il Sistema TS);
  - in R4, R10 e R23 le cose da completare non nominano la regione.
- **R11**: la fonte è «Buona pratica, da validare con la Dr.ssa Rocca (fuori dal dispositivo medico, D294)», senza il consulente regolatorio. Il comportamento non cambia.
- **Aggiunte del Piemonte**, versione 2026-11-26.1, in `packages/regions/piemonte/data/regole/`:
  - R1: il testo e i giorni della specialistica, 60 e 180 (D.D. 710/2026, punto 4; D260), con le loro fonti;
  - R5: l'elenco regionale dei farmaci PHT in DPC;
  - R9: AURA;
  - R17: la D.D. 1167/2022 e l'allegato C della D.D. 1452/2023 (D196);
  - R18: il testo con il SAR;
  - R4: le regole del Piemonte da verificare;
  - R23: le decodifiche del codice TDL, domanda per il CSI.

  Per uno studio del Piemonte le regole del 26/11/2026 sono quelle della 2026-11-25.2, salvo R11, R17 e le parole di R4, R9, R10 e R23: una prova lo controlla regola per regola.

- **Come si uniscono** (`docs/pacchetti-regionali.md`, «Le regole di un pacchetto»):
  - un'aggiunta può dare testo, fonti, valori ed elenchi nuovi e cose da completare;
  - non può cambiare il comportamento né un valore o un elenco nazionale: sarebbe un errore dei dati, e il programma si ferma;
  - un valore della regione porta la sua fonte;
  - la versione registrata con la ricetta è «nazionale+chiave@aggiunte», per esempio `2026-11-26.1+piemonte@2026-11-26.1`. La pagina dell'invio la mostra così: è un identificativo, non un testo.
- **Scelta: le aggiunte non cambiano i valori nazionali.** Un'aggiunta che volesse cambiarne uno (per esempio un'altra soglia) è una decisione da prendere quando serve, con la sua prova: oggi il programma la rifiuta.
- **Scelta: la regione dello studio senza pacchetto ha le regole nazionali.** Per la ricetta specialistica vale quindi il termine di 30 giorni dei requisiti, come prima di D260. Il termine di quella regione si scrive nel suo pacchetto, quando c'è.
- **Storia**: le versioni nazionali fino alla 2026-11-25.2 restano com'erano, con le parti del Piemonte dentro. Le ricette controllate prima del 26/11/2026 restano con la versione di allora. Sono fra le eccezioni della prova dei nomi regionali, con il motivo, una per una: una versione nuova con un nome regionale fa diventare rossa la prova.
- **Servizio**: la regione la dà lo studio dell'archivio della ricetta (`archiveRegion`), nel controllo prima dell'invio e nei giorni di validità sul promemoria. La dimostrazione porta le aggiunte nel disco virtuale e registra così anche la versione delle ricette già inviate che prepara.
- **Manifesto**: «Valori regionali delle regole» passa «nel pacchetto»; si aggiungono le scadenze regionali delle ricette (la validità della specialistica), che il pacchetto ora dà.
- **Codice senza nomi regionali**: i commenti del motore e del promemoria non nominano la regione. Il messaggio di R18 dice «il servizio che riceve la ricetta» invece del SAR. Le prove del contenuto del Piemonte passano in `packages/rules/test/regions/piemonte/`, con gli aiuti comuni in `test/helpers/contesto.ts`.
- **Inventario**: da 219 file e 2250 righe a 204 e 2160. In `packages/rules` non ne resta nessuna.
- **Non fatto**: integrazioni, servizi, pagine e prove regionali, nell'ordine di `docs/pacchetti-regionali.md`.
- **Prova della dimostrazione con WebKit** (pull request #47). «Invii senza risposta» è caduta una volta: dopo «È arrivata» la conferma dell'esito non è comparsa, mentre lo stesso commit era verde nell'altro giro.
  - Nella pagina Ricette le ricette da firmare dei dati dimostrativi fanno da sé il controllo delle regole. Finendo, mostrano problemi e versione, e la sezione «Invii senza risposta», più in basso, scende: se succede durante il clic, il clic non arriva al pulsante, come per la ricetta rossa (D295).
  - Con questo pezzo ogni controllo legge anche le aggiunte della regione e la regione dell'archivio, quindi dura un poco di più, e lo spostamento può cadere più tardi.
  - La prova ora aspetta anche la fine dei controlli in corso, prima di scrivere e di nuovo prima del clic. Se la conferma non compare, l'errore dice che cosa mostra il riquadro e che cosa c'è nei campi del modulo.

**D297 · Spostamento del Piemonte, terzo pezzo: il Fascicolo regionale nel pacchetto, con le chiamate di contesto e la pubblicazione come contratti nazionali (D288, D292).** Il primo pezzo delle integrazioni senza il database (`docs/pacchetti-regionali.md`, «Le integrazioni di un pacchetto»). Prima di fissare il contratto si è letto il confronto con la Lombardia del 26/11/2026 (`docs/lombardia.md`, paragrafo 5): il contratto deve reggere anche quel modello.

- **Contratti nazionali** in `@mmg/integrations`, attuati dal pacchetto in `packages/regions/<chiave>/integrations/` e offerti dal manifesto in `integrations`; `@mmg/regions` usa `@mmg/integrations`, mai il contrario.
- **Scelta dalla regione dello studio**, a ogni richiesta (`regionalChoice`): dello studio del medico per le sue azioni, dello studio del medico autore per la coda del Fascicolo. Una regione senza pacchetto non ha l'integrazione: la pagina lo dice e non parte niente. Data nella configurazione, un'integrazione vale per ogni regione (le prove, o un adattatore vero).
- **Chiamate di contesto** (`RegionalContextCall`), un meccanismo solo: il servizio della regione dà l'indirizzo di una sua pagina, con il contesto del paziente, che vale una volta, e il medico lo apre in una scheda nuova.
  - Il pacchetto dà l'elenco delle destinazioni, con parametri, parole e servizio delle credenziali della regione.
  - Ogni destinazione è di un tipo che il nucleo conosce, con il suo permesso, la sua voce nel registro degli accessi e le sue credenziali. Oggi c'è il tipo «fascicolo», con `fse.consult` e «apertura_fascicolo_regionale».
  - **Scelta: un tipo nuovo si aggiunge nel nucleo**, con il suo permesso, quando una regione lo chiede con le sue specifiche: per esempio il modulo della ricetta della Lombardia (PRREG).
  - Rotte: `GET /api/chiamate-di-contesto` e `POST /api/pazienti/:id/chiamate-di-contesto/<tipo>`, una per tipo, così la guardia registra ogni accesso alla cartella anche con una richiesta sbagliata; un tipo che non c'è non è una rotta. La pagina simulata è `/api/simulatori/chiamate-di-contesto`.
  - Nell'interfaccia la scheda nuova si prepara con `openContextCall`, per tutte le destinazioni.
- **Piemonte, accesso LCCE V13**: è la destinazione «fascicolo». Il filtro dei documenti è il suo parametro; le frasi con RUPAR e CSI sono nel pacchetto. La frase «solo da questo computer» esce dalla pagina: dalla V13 l'IP della postazione si traccia e non si confronta (2.2).
- **Pubblicazione del Profilo** (`RegionalFsePublication`): documento nuovo, sostituzione dopo la ricerca, metadati, cancellazione, esito.
  - Il contratto dà anche regimi ammessi, attività clinica fissata, politiche di invio e parole della regione: credenziali e a chi segnalare.
  - La coda resta nel nucleo, nazionale. Prende fermo notturno, intervallo, ripetizioni, giorni e testi dalla pubblicazione della regione dello studio del medico autore.
  - Le risposte che le specifiche della regione non prevedono (presa in carico senza identificativo, «OK» senza OID) le trasforma l'attuazione della regione in errori da ripetere. Il «niente da cancellare» arriva come `nothingToDelete`.
- **Piemonte, V09**: cliente, simulatore e prove passano nel pacchetto (`fse-publication.ts`, `fse-publication-simulator.ts`). `V09FsePublication` attua il contratto con le politiche FSE-INT-SRS-01-V02, i regimi della V09 e «ERP».
- **Pausa fra due messaggi** (per il Piemonte almeno 3 secondi, FSE-INT-SRS-01-V02, 4.3): si conta dalla fine dello scambio di prima. Prima si contava da prima di preparare il messaggio, e la preparazione (PIN cifrato, documento in BASE64) poteva avvicinare due invii più dell'intervallo. Nella serie completa la prova della coda ha visto 102 ms invece di 120. Il difetto c'era già prima di questo pezzo.
- **Scelta: senza la pubblicazione della regione il Profilo non si valida.** Le impostazioni hanno allora i regimi del Gateway (tabella 63) e nessuna attività clinica fissata.
- **Pagine**: le politiche di invio si dicono con i numeri del pacchetto (fermo, ripetizioni, minuti, giorni); attività clinica e regimi vengono dalla regione dello studio; il nome dell'organizzazione non ha più il Piemonte scritto come valore di riserva.
- **Lombardia**: per ora nessun codice, perché le specifiche del SISS non le abbiamo. Il contratto della pubblicazione regge un repository regionale. Gli servono due aggiunte, da fare con le specifiche: validazione sul Gateway facoltativa e firma del servizio della regione. Ricetta con un modulo esterno, certificati regionali, anagrafe da un file giornaliero e accesso con le chiavi del SISS si fissano nei loro pezzi (`docs/pacchetti-regionali.md`, «La Lombardia»).
- **Inventario**: da 204 file e 2160 righe a 190 e 2063. In `packages/integrations/src/fse/` non resta nessuna riga regionale della pubblicazione e dell'accesso; restano la tabella delle organizzazioni del Gateway simulato, un esempio in un commento e una prova del Gateway nazionale.
- **Non fatto**: SAR, accesso con SPID o CIE della Regione, credenziali RUPAR, AURA, pagine e prove che restano, nell'ordine di `docs/pacchetti-regionali.md`.

**D298 · I certificati del Gateway del Fascicolo, uno per regione (risposta di Sogei del 26/11/2026).** Sogei ha scritto a Simone che i certificati di produzione del Gateway non li dà Sogei: si chiedono ai referenti di ogni Regione (`docs/fse.md`, «Che cosa hanno detto Sogei e il repository dell'accreditamento»).

- **Il programma tiene una coppia di certificati per regione**, uno di collegamento e uno di firma dei token. Usa quella della regione dello studio del medico, dal codice della regione nell'elenco nazionale delle aziende sanitarie («010»).
  - **Scelta: il codice della regione, non il pacchetto.** I certificati sono della Regione anche dove il programma non ha un pacchetto.
- **Configurazione**: `fse.credentialsFor(codice)` dà i certificati di una regione. Con il simulatore, per difetto, una coppia di prova per regione; senza certificati per la regione nessun cliente. Un cliente dato in `fse.gateway` vale per ogni regione (le prove). I certificati veri si caricano dalla configurazione quando ci saranno: oggi il servizio parte con i simulatori.
- **Senza certificati per la regione dello studio** il Profilo non si valida. «Che cosa manca» e l'errore dicono: «Per la regione dello studio il programma non ha ancora i certificati del Gateway del Fascicolo: li danno i referenti della Regione».
- **Certificati di test**: Sogei li dà solo a fornitori già costituiti in società. Arriveranno dopo la costituzione di SCRIPT, con le due CSR mandate per email come in it-fse-support. La fase 1 dell'accreditamento si prepara in locale e il Gateway di prova non si chiama (regola 7). Quando arrivano i certificati c'è una fermata, e Simone decide se fare un'eccezione per gli ambienti di test.
- **Prova**: `apps/api/test/gateway-per-regione.test.ts`, con due regioni dall'elenco nazionale e certificati diversi, e una regione senza certificati. Il Gateway simulato guarda con quale certificato arriva ogni richiesta.
- **Non fatto**: l'organizzazione dei token (`subject_organization_id`) viene ancora dalle impostazioni del Fascicolo dello studio. Va confrontata con la regione dello studio e con i casi della fase 1.

**D299 · Il disciplinare regionale del SIAP (D.D. 570/2025) è il flusso delle ASR; la cartella segue l'AP26_003 (domanda di Simone del 26/11/2026).** Simone ha chiesto se due PDF del SIAP erano già lavorati. L'allegato A01 dell'AP26_003 sì, con la stessa impronta (`docs/provenienze.md`). La D.D. 570/2025 no: approva la prima versione del disciplinare tecnico regionale, con tre tracciati XML (`docs/siap.md`, «Il disciplinare regionale del Piemonte»).

- **Lettura**: la DGR 26-1618/2025 fa del SIAP un obbligo informativo delle ASR, e il disciplinare regionale ne descrive i record. La cartella manda i suoi dati al CSI come dice l'AP26_003, con le API REST e i messaggi JSON.
  - **Scelta: nel programma non si cambia niente prima della risposta del CSI** (domanda 12). Il modulo di invio si fa con le specifiche del CSI, nel pacchetto del Piemonte.
  - **Motivo**: la prima versione non ha i valori ammessi, che il §3.2 rimanda a schede che nel documento non ci sono. In più non torna con il Ministero su lunghezze e conteggi: dettaglio della prestazione in un carattere, AFT e UCCP, progressivo per assistito e per medico. Costruire su questa versione vorrebbe dire scegliere valori che non abbiamo.
- **Che cosa cambierebbe se valesse il regionale anche per la cartella**:
  - i due progressivi, per assistito e per medico nello studio, al posto di quello dello studio;
  - cittadinanza e stato civile, che il programma non ha;
  - i codici ISTAT dei comuni di nascita, residenza e domicilio;
  - il termine del 15 del mese.
- **Non fatto**: la versione elettronica su Sistema Piemonte, che da qui non si apre.

**D300 · La ricetta SSN della regione: un contratto nazionale, il SAR nel pacchetto del Piemonte (pezzo 3 dello spostamento, seconda parte).** Dopo il Fascicolo (D297), la ricetta: il SAR, i lotti di NRE, la ricetta rossa in DPCM e il codice regionale nel promemoria passano nel pacchetto del Piemonte. Il contratto regge anche il modello lombardo, con la ricetta fatta da un modulo della regione (`docs/lombardia.md`, paragrafo 5).

- **Contratto** (`RegionalPrescription` in `@mmg/integrations`), con due vie:
  - **servizio della regione**: il servizio delle ricette SSN, i lotti di NRE con il tipo che la regione ammette, la ricetta rossa in DPCM, il codice regionale del medico nel promemoria, il servizio delle credenziali, le parole;
  - **prescrittore esterno**: la ricetta la fa un modulo della regione. Oggi è dichiarato soltanto: il programma lo dice e non manda niente, finché non ci sono le specifiche di una regione che lo chiede.
- **Scelta**: dalla regione dello studio, a ogni richiesta (`prescriptionChoice`).
  - Senza il servizio della regione la ricetta SSN non parte: «La regione dello studio non ha ancora, nel programma, il servizio delle ricette SSN». La bianca va sempre al Sistema TS.
  - Lotti e coda DPCM prendono il servizio della regione dello studio di ogni ricetta. La ricetta rossa tiene l'ambiente scritto alla stampa.
- **Parole**: il nome del servizio con l'articolo e le preposizioni, «il SAR», «al SAR», «dal SAR», «del SAR».
  - Il nucleo compone i messaggi con quelle parole, senza scegliere l'articolo per la regione.
  - Le pagine le hanno con i dati dell'utente (`/api/io`, `servizioRicette`); senza servizio, parole generiche.
  - I messaggi del ciclo della ricetta nel dominio parlano del «servizio».
- **Nel database**: il valore `sar` del sistema delle chiamate diventa `regional` (migrazione 0061), una rinomina: le chiamate già registrate restano come sono.
- **Simulatori**: quello nazionale (`SimulatedGateway`) fa il Sistema TS e la base del servizio della regione.
  - Il SAR simulato (`SimulatedSar`, nel pacchetto) lo estende con i lotti, la DPCM, il token dell'accesso regionale, X-Gestionale e il catalogo regionale.
  - Il tipo di invio della DPCM («RPS») è un parametro del file nazionale, dato dal pacchetto.
- **Prove**:
  - del meccanismo con regioni inventate (`apps/api/test/ricetta-regionale-scelta.test.ts`): parole sue, senza lotti, con i lotti, prescrittore esterno, regione senza pacchetto;
  - del contenuto del Piemonte nelle cartelle del pacchetto (lotti, ricetta rossa, catalogo, note, accesso regionale);
  - le prove del ciclo della ricetta prendono il simulatore della regione degli studi di prova dal suo pacchetto, senza nominarla (`test/helpers/regional-gateway.ts`).
- **Regola 7 nei pacchetti**: la prova che il codice delle integrazioni non chiama la rete guardava solo il nucleo; dal Fascicolo (D297) il codice del pacchetto ne era fuori. Una prova nuova guarda ogni pacchetto, con gli spazi dei nomi XML che il pacchetto elenca.
- **Scelta: il codice regionale nel promemoria è della regione.** Prima si stampava per ogni regione, se il medico aveva il codice; adesso solo dove la regione lo chiede.
- **Non fatto**:
  - restano nel nucleo il codice del gestionale assegnato dalla Regione, l'accesso con SPID o CIE della Regione e le credenziali RUPAR, con il valore `rupar_piemonte` nel database: il pezzo seguente;
  - le regole di compilazione della ricetta rossa in DPCM (Prescrizione2, termini e intervalli della V06) sono ancora nel servizio nazionale della DPCM, citate dalla V06: si spostano quando una seconda regione avrà la DPCM;
  - le altre vie nazionali, per esempio la ricetta SSN mandata al SAC senza un servizio della regione, si scrivono quando servono.
- **Non provato**: una ricetta mandata prima che lo studio cambi regione e annullata dopo. Il servizio si sceglie dalla regione di adesso, come la coda del Fascicolo (D297).

**D301 · Le credenziali della regione, l'accesso con SPID o CIE e il codice del gestionale: un contratto nazionale, la RUPAR nel pacchetto del Piemonte (pezzo 3 dello spostamento, terza parte).** Dopo la ricetta (D300), le credenziali: la RUPAR, il suo secondo fattore, l'accesso con SPID o CIE della V08 e il codice del gestionale con il codice ASL del medico passano nel pacchetto del Piemonte. Nel nucleo restano il contratto e quello che il programma fa per ogni regione: cifrare e conservare le credenziali, chiedere e verificare il codice di sessione, lo state e il PKCE dell'accesso, le sessioni, la revoca, i messaggi che portano alla pagina delle credenziali.

- **Contratto** (`RegionalCredentials` in `@mmg/integrations`): il pacchetto dice
  - che servizio è: la chiave con cui le credenziali si conservano, il nome corto per le rotte e gli errori, il nome, a che cosa servono, i mesi di validità della password;
  - quali invii della regione chiedono il secondo fattore oltre a quelli che lo chiedono per legge: la ricetta SSN (DM 27/2/2025) e la bianca (DM 8/6/2023) lo chiedono sempre, nel dominio (`NATIONAL_SECOND_FACTOR`);
  - il secondo fattore del servizio, come il programma si presenta alla regione per un medico (la variabile della configurazione, la forma del codice, il codice con l'ASL) e l'accesso con SPID o CIE (i permessi da chiedere, la nota per il medico, il servizio).
- **Il Piemonte** (`packages/regions/piemonte/integrations/`): `rupar.ts` (chiave `rupar_piemonte`, nome corto `rupar`, tre mesi, nessun invio regionale con il secondo fattore oltre alla ricetta SSN), `gestionale.ts` (`APP_CODICE_GESTIONALE`, codice e ASL, V08), `sirped-access.ts` (il token della V08, la sua lettura e il simulatore, spostati dal nucleo); in `sar.ts` l'autenticazione delle chiamate al SAR e i messaggi del SAR per le credenziali mancanti.
- **Scelta: la chiave delle credenziali è del pacchetto, e non cambia.** Nel database il servizio diventa testo, con la forma di una chiave (migrazione 0062): i valori restano come sono. Utente, password e PIN sono cifrati con la chiave del servizio: con un nome nuovo nel database non si aprirebbero più. Così ogni regione ha le sue credenziali, e quelle del Piemonte non vanno mai al servizio di un'altra regione.
- **Scelta: ogni integrazione della regione dice con quali credenziali si chiama** (`credentialService`, come in D297 e D300; ora anche la pubblicazione del Profilo). Gli invii nazionali vanno al Sistema TS. Un nome corto che nessun pacchetto dà è un errore.
- **Scelta: le credenziali di un'altra regione non si usano, si cancellano.** La pagina mostra il Sistema TS, il servizio della regione dello studio e quelli di altre regioni dove il medico ha ancora credenziali o una sessione, con il solo pulsante per cancellarle; non danno avvisi in Oggi.
- **Scelta: la revoca dell'accesso con SPID o CIE ripete il `client_id` scritto con la sessione** (colonna nuova), e non lo legge più dal token, che è della regione. Una sessione aperta prima della migrazione non ce l'ha: si chiude solo nel programma. La richiesta di accesso scrive il servizio, e il ritorno vale solo per quel servizio.
- **Configurazione**: il codice che ogni regione assegna al programma si legge dalla variabile che dice il pacchetto; per il Piemonte resta `APP_CODICE_GESTIONALE`, per difetto «SIMULATORE» (D267). Un codice sbagliato ferma l'avvio.
- **Simulatori**: quello nazionale del secondo fattore controlla come si presenta il programma solo se il servizio lo chiede, con il motivo e il codice del servizio; quelli nazionali delle ricette e dei certificati rifiutano le credenziali mancanti con parole loro, non più con quelle del SAR. La pagina simulata dell'accesso con SPID o CIE sceglie il simulatore dal ritorno, uno per regione.
- **Prove**:
  - del meccanismo con una regione inventata (`apps/api/test/credenziali-regione-scelta.test.ts`): parole, rotte, sei mesi di password, secondo fattore con il codice del programma, accesso con il suo `client_id` e la revoca, credenziali di un'altra regione, secondo fattore per legge e per scelta della regione;
  - del Piemonte nelle cartelle del pacchetto: `packages/regions/piemonte/test/accesso-regionale.test.ts`, `apps/api/test/regions/piemonte/credenziali.test.ts`, `accesso-regionale.test.ts`, `codice-gestionale.test.ts`;
  - del contratto nazionale: `packages/integrations/test/accesso-regionale.test.ts` e `packages/domain/test/credenziali-servizi.test.ts`;
  - della coerenza dei pacchetti (`packages/regions/test/credenziali.test.ts`): chiavi e nomi corti unici, ogni integrazione con le credenziali del suo pacchetto o del Sistema TS, l'accesso con SPID o CIE con il modo in cui il programma si presenta.
- **Non fatto**: il tempo di attesa degli invii consigliato dalla V06 e le regole di compilazione della ricetta rossa in DPCM restano nel nucleo; AURA, le pagine e le prove che nominano ancora la regione e le fonti di `sync/` sono i pezzi seguenti.
- **Non provato**: due regioni vere con credenziali loro; un `APP_CODICE_GESTIONALE` vero, che arriva con l'autocertificazione; la revoca di una sessione con SPID o CIE aperta prima della migrazione, che resta solo nel programma.

**D302 · L'anagrafe regionale degli assistiti: un contratto nazionale, AURA nel pacchetto del Piemonte (pezzo 4 dello spostamento).** Dopo le integrazioni senza il database (D297, D300, D301), il primo servizio che usa il database: l'allineamento della cartella con l'anagrafe della regione (esenzioni, scelte e revoche, anagrafica, nuovi assistiti, cambi di medico, D197–D200). Il servizio resta nel nucleo, perché lo stesso lavoro serve in ogni regione; il pacchetto dà l'anagrafe.

- **Contratto** (`RegionalRegistry` in `@mmg/integrations`, `regional-registry.ts`):
  - il servizio dell'anagrafe: ricerca per codice fiscale, profilo, variazioni notificate se ci sono;
  - il nome con l'articolo e le preposizioni («AURA», «in AURA», «da AURA»; per un'anagrafe con l'articolo «l'…», «nell'…», «dall'…»): i messaggi li compongono così;
  - la variabile della configurazione con l'ora del controllo di ogni notte;
  - un simulatore nazionale (`SimulatedRegionalRegistry`), che il pacchetto estende con il nome della sua anagrafe e la forma dei suoi identificativi.
- **Nel pacchetto del Piemonte** (`packages/regions/piemonte/integrations/aura.ts`): il nome di AURA, `SimulatedAura` e la variabile `AURA_AGGIORNAMENTO`, che resta com'era (D197). Nel manifesto la parte dell'anagrafe passa «nel pacchetto».
- **Scelta: l'anagrafe dalla regione dello studio di ogni paziente**, a ogni controllo. Uno studio di una regione senza anagrafe, nel programma, non ne ha: nessun controllo, e la pagina lo dice («La regione dello studio non ha ancora, nel programma, l'anagrafe regionale degli assistiti»). Le variazioni notificate da un'anagrafe e i nuovi assistiti toccano solo gli studi che la usano. Data nella configurazione (le prove, o un adattatore vero), la stessa anagrafe vale per ogni regione.
- **Scelta: il controllo di ogni notte è uno per regione**, all'ora che dice la variabile del suo pacchetto; il giro scrive la regione (colonna nuova, vuota nei giri di prima), e lo stato del servizio di uno studio mostra l'ultimo giro della sua regione. Per l'orologio della notte vale anche un giro di tutte le regioni, come quelli di prima: il primo avvio dopo l'aggiornamento non rifà il giro della notte.
- **Database** (migrazione 0063, rinomine): le tabelle `aura_*` diventano `registry_*`, la colonna dell'identificativo `registry_id`, l'anagrafica `demographics`; la provenienza `aura` diventa `registry`; indici, vincoli e trigger con i nomi nuovi. I due trigger delle variazioni si rifanno, con il messaggio senza il nome di una regione. Righe, storico e registro restano come sono: le righe dello storico già scritte tengono il nome di tabella di allora (lo storico non si modifica), e l'esportazione le prende per riga, non per tabella. Lo schema e l'istantanea di drizzle-kit coincidono («No schema changes»).
- **Esportazione**: versione 2 del formato, con i nomi nazionali delle tabelle dell'anagrafe e della provenienza; l'importazione legge la 1 e la 2, che per le parti che importa sono uguali.
- **Registro degli accessi**: le azioni dell'anagrafe hanno nomi nazionali (`aggiornamento_anagrafe_regionale` e le due letture); le righe scritte prima tengono quelli di allora, perché il registro non si modifica.
- **Provenienza nelle pagine**: il servizio dice «Anagrafe regionale» e `daAnagrafe`; le pagine mettono il nome dell'anagrafe della regione dello studio, che arriva con i dati dell'utente (`/api/io`, `anagrafeRegionale`), come il servizio delle ricette (D300). Senza anagrafe, parole generiche.
- **Rotte**: `/api/anagrafe/…` e `/api/pazienti/:id/anagrafe`; nel pannello amministrativo la sezione si apre con `#anagrafe`.
- **Prove**:
  - del meccanismo con un'anagrafe inventata (`apps/api/test/anagrafe-regionale-scelta.test.ts`): parole sue in messaggi, motivi, variazioni e stato del servizio; regione senza anagrafe; due studi in regioni diverse; giro di notte per regione; ora dalla variabile del pacchetto;
  - delle pagine (`apps/web/test/anagrafe-regionale.test.tsx`): parole dell'anagrafe e parole generiche;
  - del Piemonte nelle cartelle del pacchetto: `apps/api/test/regions/piemonte/aura*.test.ts` e `apps/web/test/regions/piemonte/aura.test.tsx`;
  - della coerenza dei pacchetti (`packages/regions/test/anagrafe.test.ts`): nome con tutte le parole, variabile del giro di notte nella forma giusta e unica, servizio che si crea, parte del manifesto «nel pacchetto» se e solo se il pacchetto dà l'anagrafe;
  - della migrazione 0063 su un database con dati inventati (`apps/api/test/migrazione-anagrafe-regionale.test.ts`): righe, provenienza, storico e divieti di modifica;
  - 17 sabotaggi nel registro (`docs/avanzamento.md`).
- **Non fatto**: i servizi veri di AURA per i medici, dopo le risposte del CSI (D268); nella dimostrazione restano nel nucleo il riquadro di AURA simulata e le sue prove, con le pagine e le prove che nominano ancora la regione (pezzo seguente).
- **Non provato**: due regioni vere con anagrafi loro (il meccanismo è provato con un'anagrafe inventata); la migrazione su un database con dati veri, che non esiste: provata su database con dati inventati.

**D303 · Pagine, testi, prove, dimostrazione, dati d'esempio e fonti di `sync/` (pezzo 5 dello spostamento).** L'ultimo pezzo dello spostamento del Piemonte (D288, D292): quello che restava fuori dal pacchetto dopo i dati, le regole e le integrazioni (D295–D302) era quasi tutto nelle prove, nella dimostrazione, nei dati d'esempio, nelle fonti di `sync/` e in testi e commenti. L'inventario passa da 118 file e 494 righe (dopo la #52) a 4 file e 5 righe: il nome dell'organizzazione del Fascicolo, che resta all'accreditamento (D298).

- **Testi e commenti del nucleo** senza la regione: «il servizio della regione», «l'anagrafe regionale», i riferimenti alle decisioni. Nella pagina dello studio la regione si scrive senza «REGIONE», che il promemoria aggiunge da sé.
- **Tempo di attesa degli invii**: quello che una regione indica sta nel contratto della ricetta (`sendTimeout`, con chi lo indica e la fonte); per il Piemonte 8 secondi della V06, 3.5.2. La pagina dello studio lo mostra dal pacchetto della regione dello studio; senza, il programma non suggerisce un valore.
- **Presidi**: fonti delle categorie e medicazioni avanzate (la prima volta dallo specialista, poi dal medico per al massimo 6 mesi, D238) sono regole della regione (`supplies` nel pacchetto, parte «presidi»); il controllo resta nazionale e senza le regole della regione non c'è il limite dei mesi.
- **Prove nazionali** con la regione e il codice ASL degli studi di prova presi dal primo pacchetto (`SCENARIO_REGION`, `SCENARIO_ASL`) e con le parole del pacchetto (servizio della ricetta, credenziali, anagrafe), o con dati inventati: una regione «ISOLA DI PROVA», un accordo regionale inventato fra le prestazioni aggiuntive, una fonte RAO regionale inventata, un lotto di NRE inventato. **Prove del Piemonte** nelle cartelle del pacchetto (`apps/api/test/regions/piemonte/`, `packages/reference/test/regions/piemonte/`, `packages/regions/piemonte/test/`): catalogo e modifiche, RAO, banche dati e aggiornamento con le fonti del Piemonte, AIR, corrispondenza per il SIAP, aziende sanitarie, esempi della V06 e del catalogo, il promemoria della versione 1 con le sue impronte di allora.
- **Prove nel browser** (interfaccia, schermate, dimostrazione) con le parole del pacchetto: le scritte si costruiscono come le compongono le pagine. Tre schermate dell'anagrafe prendono un nome senza AURA.
- **`sync/`**: le fonti nazionali restano in `sync/fonti.json`, quelle della regione stanno in `sync/regions/<chiave>/fonti.json`, con il suo LEGGIMI; lo script le legge insieme (`--fonti` si può ripetere), e un id vale una volta in tutti i file. Il servizio legge i nomi delle fonti da tutti i file.
- **Dati d'esempio**: quelli della regione in `fixtures/banche-dati/regions/<chiave>/` (fonti, trascrizioni, il suo `genera.py`, che il generatore nazionale lancia), con il sito d'esempio in `sito/regions/<chiave>/`. Rigenerati, PDF e trascrizioni tornano uguali byte per byte. Le due righe ISTAT d'esempio stanno in `istat-comuni-esempio.json`: la regione dei comuni è un dato del file nazionale, ed è un'eccezione motivata della prova dei nomi.
- **Dimostrazione**: l'anagrafe simulata è nazionale (`apps/demo/src/worker/anagrafe.ts`) e prende simulatore e parole dal pacchetto della regione dello studio dimostrativo, che è quella del primo pacchetto (`DEMO_REGION`). Gli esami del pacchetto di prova sono esempi del pacchetto (`demo.bloodTests`); il catalogo mostrato prima del controllo è quello di ogni pacchetto, tutte le sue schede.
- **Scelta: le prove del contenuto di una regione stanno nel suo pacchetto, quelle del meccanismo nel nucleo con dati inventati o con le parole del pacchetto.** Una prova che serve al nucleo ma usa un dato della regione (per esempio le righe vere del catalogo nella ricerca) si divide: il meccanismo con righe inventate nel nucleo, le righe vere nel pacchetto.
- **Scelta: un dato nazionale che nomina una regione** (l'elenco delle aziende sanitarie, le righe del file dei comuni) **è un'eccezione con il motivo scritto**, non una riga dell'inventario.
- **Non fatto**: il nome dell'organizzazione del Fascicolo (tabella 16.3.7 delle specifiche del Gateway), con il suo valore per difetto nel database, va con l'accreditamento, quando il Gateway prende l'organizzazione dalla regione dello studio (D298). Le regole di compilazione della ricetta rossa in DPCM della V06 restano nel nucleo, come nel manifesto.

**D304 · Prove su GitHub: niente mail per i commit a metà, e ogni caduta lavorata.** Domande di Simone del 30/11/2026, dopo le mail «Run failed» e «PR run failed»: «sono comunque problemi che tu vedi e riconosci subito giusto?», «il lavoro è compromesso?»; poi: «Fai in modo che non mi arrivino le email, ma che i problemi vengano lavorati».

**Che cosa dicono le esecuzioni.** Dal 18/11 su GitHub ci sono 652 esecuzioni delle prove, 169 rosse; ognuna è seguita, sullo stesso ramo, da un'esecuzione tutta verde, e nessuna pull request è stata unita con una prova rossa. Quasi tutte le rosse vengono da commit a metà di un pezzo, mandati per non perdere il lavoro se la macchina in cloud viene riciclata, con le prove nuove non ancora sistemate (per esempio `32d4d19`: la prova della dimostrazione cercava la versione delle regole nel modo di prima, corretta 13 minuti dopo). Le cadute vere di prove instabili sono state corrette quando la sessione le ha viste (D234, D286, D295, D296). Le mail però arrivano a Simone, non alla sessione: le esecuzioni rosse fuori da una pull request la sessione non le vedeva da sola. Così quattro cadute su `main` e sul ramo dopo un'unione non erano state lavorate:

- **652** (30/11, «Dimostrazione con webkit», ricetta rossa): la coda legge l'esito anche da sola; se la ricetta diventa «Accolta» fra il controllo della prova e il clic su «Invia adesso», il pulsante sparisce e la prova aspettava un pulsante che non tornava. Il programma era giusto: la prova ricontrolla lo stato quando il pulsante sparisce. Provata con WebKit qui, 35 prove su 35; la corsa non si riproduce a comando, quindi niente sabotaggio.
- **546** (26/11, prova dei poteri dell'amministratore, «servizio occupato»): due codici giusti insieme; la seconda richiesta aspetta che la prima liberi la riga dell'utente, e l'accesso aspetta al più un secondo (D179). Sul server di GitHub, sotto carico, la prima ha messo di più. Il programma era giusto: le due prove di due richieste insieme guardano l'ordine, non il tempo, e ora aspettano fino a 30 secondi (`accessLockTimeout` del servizio d'accesso, per difetto il secondo di sempre); il 503 dopo un secondo ha la sua prova. Sabotaggio: con un millesimo di secondo la prova ripete la caduta.
- **592** (26/11, prova dell'interfaccia, Profilo sanitario sintetico): **un difetto vero della pagina**. Tolta una voce, la pagina salva e ricarica; se la voce si rimette prima che la ricarica arrivi, la ricarica di prima riportava la casella com'era, finché la ricarica dopo il secondo salvataggio non la rimetteva a posto. Il salvataggio era giusto; la casella, per un attimo, no, e un altro clic in quell'attimo l'avrebbe cambiata di nuovo. Ora una ricarica non cancella le scelte finché c'è un salvataggio in corso. Prova nuova con due clic vicini e le risposte nell'ordine della caduta; sabotaggio nel registro.
- **574** (26/11, prova dell'interfaccia con Firefox): la prima prova, l'accesso, ha aspettato 30 secondi che la pagina smettesse di caricare, e le altre sono cadute a catena. Il registro si ferma al limite dei 15 minuti, prima del riepilogo: quale richiesta sia rimasta aperta non si sa. Corretto il punto debole trovato: il piccolo server delle prove, che passa al servizio le richieste della pagina, non gestiva una richiesta non riuscita e la lasciava aperta per sempre; ora risponde 502 con il motivo, chiude la richiesta al servizio se il browser la abbandona e non riusa connessioni vecchie. E se una pagina non si ferma, l'errore dice quali richieste sono ancora aperte: se ricapita, la causa è scritta. Prova del server e sabotaggio nel registro. Non provato: la caduta stessa, che non si riproduce.

In più, rileggendo il pezzo di AURA: lo script delle schermate (`apps/api/test/e2e/schermate.ts`, che le prove su GitHub non fanno girare) interrogava due tabelle con i nomi di prima della migrazione 0063 (D302). Corretto.

- **Scelta**: i commit a metà portano «[skip ci]» nel messaggio: GitHub non li prova e non manda mail; il lavoro resta salvato. La testa di una pull request non è mai un commit a metà: le sue 14 prove girano sempre, e si unisce solo con tutte verdi.
- **Scelta**: dopo ogni commit completo (fine di un pezzo, documenti, correzioni) e dopo ogni unione, la sessione legge l'esito delle prove su GitHub, sul ramo e su `main`, e lavora ogni caduta prima di andare avanti: la causa, la correzione, la prova, la nota qui. Prima di ogni pull request ripassa le esecuzioni rosse dall'ultima unione.
- **Le mail**: dipendono dalle impostazioni dell'account GitHub di Simone, che da qui non si cambiano: in GitHub, Settings › Notifications › Actions, si toglie l'email. Le cadute le guarda la sessione.
- **Unione senza prove su `main`** (30/11, dopo la #52): senza un messaggio dato, l'unione con lo squash scrive come messaggio l'elenco dei commit del ramo; quelli a metà portavano «[skip ci]», e GitHub ha saltato le prove su `main` (`2e7d8e6`: nessuna esecuzione). Il contenuto di `main` è lo stesso, file per file, della testa della pull request (`7461eb1`, stesso albero `a2684a3`), provata e verde sul ramo e nella pull request (esecuzioni 654 e 655, 14 prove su 14): niente di non provato è entrato. **Scelta**: l'unione si fa con titolo e messaggio scritti dalla sessione, senza «[skip ci]», così su `main` le prove partono sempre; e si possono far partire a mano (`workflow_dispatch` nella CI), se una volta non partono. Provato all'unione della #53 (1/12/2026): su `main` le prove sono partite da sole (esecuzione 662) e l'avvio a mano funziona (663); tutte e due verdi.
- **Il lint si legge dal codice d'uscita** (30/11, prima esecuzione della #53): «Lint, tipi e prove» è caduta su un file di prova non formattato (`primo-avvio.test.ts`). In locale il lint era passato a una lettura con un filtro delle righe che non vedeva gli avvisi di Prettier. Corretto il file; da qui il lint e le prove in locale si giudicano dal codice d'uscita, non da quello che un filtro lascia passare.
- **Il clic in Oggi che finiva nel vuoto** (30/11, stessa esecuzione, «Dimostrazione con webkit», prova «invii senza risposta»): **un difetto vero della pagina**. Dopo il clic sul conto «Invii senza risposta» la pagina era ancora Oggi (l'indirizzo `/`, che l'errore scrive da D262) e mostrava, sopra la griglia, il riquadro «Servizi» («La password RUPAR Piemonte scade a breve»). Il riquadro si caricava per conto suo e compariva dopo il resto della pagina: spostava in basso «Da fare» mentre il browser cliccava, e il clic cadeva altrove. Poteva succedere anche a una persona. Nell'esecuzione dopo, con lo stesso codice della pagina, la prova è passata: è una corsa. Le cadute di questa prova con WebKit di D234, D239 e D262 avevano lo stesso aspetto, ma allora l'errore non diceva dove fosse la pagina: la causa è probabilmente la stessa, non provato. **Correzione**: Oggi si mostra quando sono arrivati anche gli avvisi dei servizi; se la loro richiesta non riesce, la pagina si mostra senza avvisi, come prima. Il contatore accanto a «Ricette», che pure arriva dopo, non sposta niente tra una pagina e l'altra: resta visibile mentre si aggiorna. Prova nuova dell'interfaccia con gli avvisi in ritardo: finché non arrivano non c'è «Da fare» da cliccare; sabotaggio nel registro. Non provato: la corsa stessa, che non si riproduce a comando.
- **La testata misurata troppo presto** (30/11, esecuzione di `6825096`, la correzione del lint, «Interfaccia con webkit»; delle due esecuzioni dello stesso commit l'altra è verde): la prova «ogni voce della cartella in una schermata» stringe la finestra a 1024 px e misura la testata due fotogrammi dopo. Il passaggio a due righe arriva con un giro dell'interfaccia dopo il ResizeObserver; con WebKit, sotto carico, è arrivato dopo la misura, e il nome di chi è entrato non risultava sulla riga del marchio. Il programma era giusto: con lo stesso codice passano l'altra esecuzione, Chromium e Firefox. La prova ora rimisura finché la testata è come deve essere, al più 5 secondi; se non ci arriva, cade con lo stesso messaggio. Lo stesso per la misura della cartella in una schermata, che dopo il cambio di misura non aspettava nemmeno un fotogramma. Sabotaggio nel registro: con la testata sempre su una riga la prova cade. Non provato: la corsa stessa, che non si riproduce a comando.

**D305 · Accreditamento al Gateway FSE 2.0, fase 1 in locale.** Richiesta di Simone del 26/11/2026 (punti 1–5), da fare dopo lo spostamento del Piemonte: procedura e casi di prova del Ministero, casi del Profilo con i dati di Sogei, report-checklist con timestamp, traceID e workflowInstanceID vuoti, che cosa manca alla fase 1 vera, nessuna chiamata al Gateway di prova (regola 7). Fonti in `docs/provenienze.md`, «Accreditamento FSE 2.0, fase 1 in locale».

- **Che cosa chiede la checklist** (versione 9.1.1, `it-fse-accreditamento-v2` al commit `0e7b35b` del 30/11/2026). I casi sono 318, tutti del servizio di validazione; quelli del Profilo sono 22:
  - tre OK: il 476 (caso 23), obbligatorio al primo accreditamento; il 477 (caso 24), con in più esami e parametri vitali; il 478 (caso 25, «fast track»), solo per chi è già accreditato;
  - sedici KO del documento (casi 6 e 8–22), due del token (30: senza `purpose_of_use`; 38: `action_id` «TEST») e uno di timeout (46), per il quale si descrive solo come il programma si comporta.
    Nelle chiamate dei casi l'activity è `VALIDATION_FOR_ACCREDITAMENTO` e i codici fiscali sono solo i dieci della lista del Ministero. Per un caso KO che il programma non può produrre si dichiara la non applicabilità, con un motivo scelto da un elenco.
- **Scelta: i casi trascritti nel repository.** `packages/integrations/accreditamento/casi-pss.json` lo scrive `pnpm --filter @mmg/api accreditamento:casi -- --ministero DIR` dalla copia locale del repository del Ministero: le 22 righe del Profilo, le intestazioni delle colonne, le sezioni obbligatorie dei casi 476 e 477 con il loro codice, i codici fiscali ammessi, il commit e le impronte. I file del Ministero restano fuori (D92); le prove girano senza.
- **Scelta: lo XSD del Gateway nel repository, controllato con libxml2.** Gli XSD `POCD_MT000040UV02` di `it-fse-catalogs` (commit `d130e73`), quelli del `typeId` del nostro Profilo e degli esempi del Ministero, sono copiati senza modifiche in `packages/integrations/fse-ufficiale/xsd/`, con `CDA.xsd` sopra e gli altri in `coreschemas/`, come `CDA.xsd` li cerca. Li controlla `xmllint-wasm` 5.3.0 (MIT, uscita il 5/8/2026; le 6.x sono ancora versioni di prova): libxml2 in WebAssembly, uguale qui e sui server delle prove. Il Profilo del programma e i due esempi OK del Ministero passano. Lo XSD non entra nel simulatore del Gateway, che gira anche nella dimostrazione nel browser: lo usano il giro dei casi e le prove.
- **Scelta: un'eccezione stretta nella prova del nome (regola 6).** In `voc.xsd` compare la parola del nome del prodotto come codice del vocabolario HL7 (ActClass), in un file di terzi che deve restare identico. La prova del nome salta quel solo file, e solo finché ha l'impronta dell'originale: se cambia, lo controlla come gli altri. La regola dice di non scrivere il nome nel nostro codice, nei test e nei testi; un file ufficiale non lo scriviamo noi. È una domanda di conferma per la fermata, con l'alternativa di tenere gli XSD fuori dal repository.
- **Il giro in locale** (`runPssAccreditation`, `@mmg/integrations/accreditamento`). Per ogni caso: il CDA2 del programma, il PDF con il CDA allegato come `cda.xml` e la firma PAdES del simulatore, lo XSD, lo schematron, poi la validazione al simulatore, che controlla token e dizionari. Il guasto di ogni caso KO, preso dalla descrizione del Ministero, si applica al documento del programma sul DOM. Esiti:
  - token (30, 38): il simulatore risponde 403; timeout (46): nessuna risposta;
  - dieci guasti li trova lo schematron prima del Gateway (175, 177, 178, 181, 185–188, 190, 469). Il servizio controlla già il documento con lo schematron e non lo manda se trova errori: è il controllo preventivo del motivo di non applicabilità;
  - sesso e capacità motoria fuori dizionario (179, 189) li trova il controllo dei dizionari del simulatore;
  - tre casi non si producono: il programma non scrive i contatti dei familiari, le vaccinazioni, le visite e i ricoveri (180, 183, 184);
  - lo stato funzionale senza dati (182) non lo vedono né lo schematron né i dizionari, ma il programma non lo può produrre: la sezione si scrive solo con la capacità motoria, sempre con la sua voce.
- **Il risultato che conta: il caso 476 non passa.** Il documento è valido (XSD, schematron, simulatore 201), ma il caso vuole quindici sezioni e il Profilo del programma ne scrive sei di quelle: allergie, terapie, problemi, anamnesi familiare, stile di vita, stato funzionale (più i parametri vitali, che il 476 non chiede). Mancano vaccinazioni, gravidanze e parto, protesi, impianti e ausili, piani di cura, trattamenti e procedure, visite e ricoveri, assenso o dissenso alla donazione degli organi, esenzioni, reti di patologia; per il 477 anche gli esami. Sono i contenuti del decreto del 7/9/2023 e del decreto del 27/6/2025, che `docs/fse.md` segnava già in parte come mancanti. Senza di loro la fase 1 vera non si supera: costruirle è una domanda per la fermata.
- **Il report** (`pnpm --filter @mmg/api accreditamento:prova -- --uscita DIR [--versione X.Y.Z]`). Scrive `report-checklist.xlsx` (righe 2–5 con fornitore e identificativi, intestazione della checklist, i 22 casi), `data.json` (un risultato per caso applicabile), `riepilogo.md` con gli esiti locali e, in `documenti/`, CDA e PDF di ogni caso, da non consegnare. Le risposte del programma sono in `apps/api/src/fse/accreditation/answers.ts`:
  - applicabili il 476 (obbligatorio) e il 46 (timeout). Per il timeout: errore bloccante e visibile, niente backoffice né coda automatica, invio manuale. La validazione la chiede il medico, e il Profilo resta salvato. Le istruzioni della checklist vogliono che, senza coda né backoffice, si dica come il medico sa di dover riprovare: il messaggio ora lo invita, «Gateway: nessuna risposta in tempo. Il Profilo resta salvato: ripeti la validazione più tardi, finché il Gateway risponde.» (lo stesso invito con la rete assente);
  - gli altri non applicabili, ognuno con il motivo dall'elenco della checklist e, per «Altro», la spiegazione. Per un caso non applicabile la checklist vuole solo il motivo: le note e gli esiti locali stanno nel riepilogo.
    Data, timestamp, traceID e workflowInstanceID restano vuoti: li dà il Gateway di prova.
- **Scelta: l'impronta dei moduli per l'equivalenza dei rilasci.** Il README del Ministero permette di dichiarare equivalente un rilascio che non cambia i moduli del CDA2 e del colloquio con il Gateway, né la gestione degli errori. `packages/integrations/src/fse/module-fingerprint.ts` li elenca: documento, codici, PDF e firma, certificati, token, cliente, controlli locali con i file ufficiali; nel servizio composizione, PDF, chiamate ed errori. Esclude, con il motivo, simulatore, strumenti dell'accreditamento e servizi regionali. L'impronta è registrata in `accreditamento/impronta-moduli.json`: una prova la ricalcola e cade se un modulo cambia senza aggiornarla (`pnpm --filter @mmg/integrations accreditamento:impronta`). Una seconda prova vuole ogni file del Fascicolo nell'elenco o tra gli esclusi.
- **Trovato nella rilettura: i due token del Gateway.** La guida di integrazione (`it-fse-support`, `doc/integrazione-gateway`, 16.1, tabelle 54 e 55; versione 2.27 al commit `106141e`) mette nel token di autenticazione («Authorization: Bearer») solo i campi riservati (iss, iat, exp, jti, aud, sub) e nel token di firma («FSE-JWT-Signature») i campi applicativi: organizzazione, locality, ruolo, assistito, presa in carico, contesto operativo, tipo di documento, tipo di attività, impronta del file e programma. In tutti e due iss è «auth:» o «integrity:» seguito dal nome comune del certificato di firma. Dalla tappa 11 il programma faceva il contrario e iss aveva il codice fiscale del medico; il simulatore seguiva il programma, e per questo le prove non lo vedevano. Il Gateway vero avrebbe rifiutato ogni chiamata. Corretti il cliente, il simulatore (legge i campi applicativi dal token di firma e controlla iss) e il giro dei casi (il campo dei casi 30 e 38 si cambia nel token di firma). Nella dimostrazione il certificato di `node:crypto` ha il soggetto come in Node, con una prova. L'impronta dei moduli è aggiornata: nessun rilascio è ancora accreditato.
- **PDF/A**: la richiesta del 26/11 parlava di PDF/A; la guida di integrazione del Ministero (`it-fse-support`, commit `106141e`) chiede un PDF con il CDA come `cda.xml` e, per la pubblicazione, la firma PAdES. Il PDF/A non lo nomina: il programma fa il PDF della guida.
- **Da completare**: la versione del programma nel token e in `data.json` è «0.0.0» finché non si decide la numerazione dei rilasci; il comando la prende con `--versione`. Decisa alla fermata dell'1/12/2026 (D306).
- **Non provato**: il Gateway di prova (regola 7, fino alla fermata con i certificati di Sogei), anche con i token nella forma della guida; che cosa risponde il Gateway vero al caso 182 e agli altri guasti che qui trova lo schematron; i controlli del Gateway oltre XSD, schematron e dizionari; il paziente di prova con il comune di nascita vero dei codici fiscali della lista (qui il comune inventato delle prove).

**D306 · Fermata dell'1/12/2026, dopo la fase 1 dell'accreditamento.** Domande con il pulsante; risposte di Simone:

- **Sezioni del Profilo per il caso 476**: «Segui l'ordine più appropriato, poi mi dici cosa manca e vediamo se andare avanti».
  - Scelta dell'ordine: prima le sezioni con i dati già nella cartella (esenzioni, vaccinazioni, gravidanze e parto; gli esami per il caso 477), poi le altre (protesi, impianti e ausili; piani di cura; trattamenti e procedure; visite e ricoveri; assenso o dissenso alla donazione degli organi; reti di patologia).
  - Finite le prime, si dice a Simone che cosa manca e lui decide se andare avanti.
  - La verifica clinica della Dr.ssa Rocca si fa alla fine, come le altre (B).
- **Eccezione per `voc.xsd`** nella prova del nome: confermata, stretta (D305).
- **Numerazione dei rilasci**: X.Y.Z con le aree toccate. 1.0.0 al primo accreditamento; Y per le funzioni nuove, Z per le correzioni. Per ogni rilascio:
  - l'elenco delle aree toccate, che serve anche per la Lombardia (Allegato 3);
  - l'impronta dei moduli del Gateway, che dice se il rilascio è equivalente a quello accreditato.

  Scelta: prima del primo accreditamento le versioni sono 0.Y.Z. La versione sta in un posto solo, letta dal servizio per il token, con un registro dei rilasci. Da costruire con le sezioni del Profilo.

- **Lacune del nucleo** («Che cosa resta aperto», C8): tutte, dopo le sezioni del Profilo. Per prima ICD-10-IM, che serve dal 1/1/2027; poi le altre nell'ordine dell'elenco.
- **Domande del confronto con la Lombardia** (`docs/lombardia.md`, paragrafo 6):
  - **BMI** (F6.4.4): resta scritto dal medico, D127 non cambia; la domanda va ad ARIA (paragrafo 7, punto 5);
  - **limiti di ammissibilità** (F6.4.3): sì. Limiti fisici per parametro, configurabili dallo studio, solo contro l'errore di battitura, con un messaggio. Niente valori normali né giudizi: D113 si estende, i controlli restano formali;
  - **scadenzario dei controlli** (F6.4.5): «Ok ma applicabile anche con integrazione di ready». La data «Promemoria il», scelta dal medico sulla voce, compare in Oggi come agenda del medico. Si costruisce in modo che possa passare all'agenda di Ready! quando arriva l'integrazione (D78). Il programma non propone controlli da sé (D294);
  - **unità di misura per parametro** (F6.1.5): sì, con la conversione esatta (grammi e chilogrammi, centimetri e metri); la glicemia resta in mg/dL (D113);
  - **stati del problema** (F6.2.5): sì. Oltre ad attivo e risolto: sospetto, non attivo, ricorrente, intermittente, scelti dal medico, con la corrispondenza nel Profilo;
  - **versioni del prodotto** (domanda 6): coperta dalla numerazione dei rilasci, qui sopra.
- **Ordine**, scelto: prima le sezioni del Profilo, con la numerazione dei rilasci; poi le lacune del nucleo, con ICD-10-IM per prima, e con loro le risposte della Lombardia (limiti, scadenzario, unità, stati). Dopo, come prima: AIR e governo clinico, strumenti con l'intelligenza artificiale, il SIAP con il CSI, AURA dopo le risposte del CSI.
- **Promemoria della fermata**: la banca dati dei farmaci con licenza (D243, C5) resta «più avanti».

**D307 · Profilo: le sezioni con i dati già in cartella, e la numerazione dei rilasci.** Fermata dell'1/12/2026 (D306): prima le sezioni che la cartella sa già riempire, poi si dice a Simone che cosa manca.

- **Sezioni nuove nel CDA2**, secondo lo schematron 4.0 del Ministero e gli esempi OK (PSS476, PSS477); passano XSD, schematron e simulatore:
  - Esenzioni (57827-8, b289–b298);
  - Vaccinazioni (11369-6, b117–b145);
  - Gravidanze e parto (10162-6, b194–b197);
  - Indagini diagnostiche ed esami di laboratorio (30954-2, b278–b288). I suoi template sono gli stessi dello stato funzionale (`…4.3.14.1`, `…4.3.14.2`): lo schematron li controlla sezione per sezione.
- **Composizione dalla cartella**; come prima, le voci oscurate non entrano mai e le riservate non si propongono:
  - esenzioni non annullate: le valide alla data proposte, le scadute a scelta; la descrizione dal catalogo in vigore (D244), senza inventarla se manca;
  - vaccinazioni: tutte proposte;
  - gravidanze: le voci dell'anamnesi delle gravidanze, proposte;
  - esami di laboratorio: a scelta del medico, nessuno proposto da sé.
- **Scelte, dove la cartella non ha il dato codificato**:
  - vaccino: la cartella ha il nome scritto, senza AIC né ATC; il codice è «OTH» con il testo (b123), il lotto «UNK» se manca (b125);
  - gravidanze: come testo, con il codice «UNK» che lo schematron ammette (b196). La cartella non ha i dati del gruppo PregnancyObservation_PSSIT (numero di gravidanze, parti, aborti);
  - esami: il valore come testo con l'unità, perché le unità della cartella sono scritte a mano e non sempre sono UCUM; codici «OTH», perché non ci sono i LOINC degli esami; l'intervallo di riferimento del laboratorio come testo. Nessun giudizio sul valore (regola 3): niente interpretationCode;
  - esenzioni: il codice nel catalogo nazionale (`2.16.840.1.113883.2.9.6.1.22`). Il catalogo di una regione (`2.16.840.1.113883.2.9.2.[regione].6.22`) lo darà il suo pacchetto quando ci sarà l'elenco dei codici regionali (regola 9). Un'esenzione in corso non ha la fine nel codice (b294): la scadenza è nel testo.
- **Profili salvati prima**: non hanno le sezioni nuove, e `readContent` le completa vuote.
- **Estratto LOINC**: aggiunte cinque righe dal dizionario del Ministero (`it-fse-catalogs`, commit `d130e73`, versione 2.82): 11369-6, 10162-6, 30954-2, 57827-8, 30973-2.
- **Fase 1 in locale**: 17 casi su 22 come atteso. Il 183 (vaccinazione senza stato) ora si produce e lo trova lo schematron; motivo di non applicabilità: «Campo valorizzato di default». Ai casi 476 e 477 mancano sei sezioni:
  - protesi, impianti e ausili;
  - piani di cura;
  - trattamenti e procedure;
  - visite e ricoveri;
  - assenso o dissenso alla donazione degli organi;
  - reti di patologia.
- **Numerazione dei rilasci** (D306): `PROGRAM_VERSION` in `packages/domain/src/release.ts`, oggi 0.1.0, letta dal servizio per il token del Gateway e da `accreditamento:prova`; registro in `docs/rilasci.md`, con le aree toccate e l'impronta dei moduli del Gateway. Una prova vuole la versione nel formato X.Y.Z e uguale all'ultima del registro.
- **Prova di provenienza**: tempo massimo di 30 secondi. Legge tutti i file del repository: da sola dura meno di un secondo, ma con le prove pesanti in parallelo ha superato i 5 secondi di difetto, due volte l'1/12/2026.
- **Non provato**: il Gateway vero; la sua trasformazione dei documenti in FHIR con valori come testo e codici «OTH» e «UNK»; i dati veri della Dr.ssa Rocca nelle sezioni nuove (verifica clinica alla fine).

**D308 · Profilo: le sei sezioni che mancano al caso 476 e i dati in codice.** Domande dell'1/12/2026, dopo l'unione della #55. D306 diceva: «poi mi dici cosa manca e vediamo se andare avanti». Simone ha risposto con il pulsante.

- **Le sei sezioni, adesso**: «Sì, adesso». Le sezioni sono:
  - protesi, impianti e ausili (46264-8);
  - piani di cura (18776-5);
  - trattamenti e procedure terapeutiche, chirurgiche e diagnostiche (47519-4);
  - visite e ricoveri (46240-8);
  - assenso o dissenso alla donazione degli organi (42348-3);
  - reti di patologia (PSSIT99).

  Ognuna arriva con le voci nuove in cartella che le servono. Dopo vengono le lacune del nucleo, con ICD-10-IM per prima (D306).

- **Dati in codice nelle sezioni già fatte** (D307):
  - il vaccino scelto dall'anagrafica AIFA, con AIC e ATC;
  - gravidanze, parti e aborti come numeri;
  - gli esami con il codice LOINC e le unità UCUM.

  I codici regionali delle esenzioni restano come sono: verranno dal pacchetto della regione (regola 9).

- **Ordine**: prima le sei sezioni, in una pull request; poi i dati in codice, in un'altra.
- **Dopo, risposta alla domanda di Simone** («poi dobbiamo solo più aspettare le risposte alla mail?»): no. Restano lavori da fare da qui, senza aspettare nessuno:
  - le lacune del nucleo e le risposte sulla Lombardia;
  - la rendicontazione dell'AIR e il governo clinico, con prima la bozza grafica;
  - gli strumenti con l'intelligenza artificiale che non decidono.

  Aspettano altri: il CSI (SIAP, AURA vera, parti del SAR e del Fascicolo regionale), Sogei (certificati di test, dopo la costituzione di SCRIPT), la partita IVA, ARIA, le verifiche della Dr.ssa Rocca.

- **Tempi dati a Simone**, sul passo dei giorni prima: un pezzo medio ha preso fra 1 ora e 20 e 1 ora e 50, dall'inizio all'unione. Le stime:
  - sei sezioni: 4–6 ore;
  - dati in codice: 3–4 ore;
  - lacune del nucleo e Lombardia: 2–4 giorni;
  - AIR e governo clinico: 1–2 giorni;
  - strumenti con l'intelligenza artificiale: 1–2 giorni.

  A tutto questo si aggiunge il tempo delle fermate. Sono stime, non impegni.

**D309 · Profilo: le sei sezioni che mancavano al caso 476, con le voci nuove in cartella.** Risposta di Simone dell'1/12/2026 (D308): «Sì, adesso». Fonti lette:

- lo schematron 4.0 del Ministero (regole b38–b68 delle sezioni, b210–b259 e b300–b310 delle voci);
- i casi OK del Ministero (`CDA2_Profilo_Sanitario_Sintetico_OK.xlsx`, caso di test 23 per il 476 e 24 per il 477);
- l'esempio `PSS.xml` di `it-fse-support`;
- la guida HL7 Italia v1.5;
- i dizionari di `it-fse-catalogs` al commit `d130e73`, identici a quelli del 26/11 (`d636fc6`).

- **Voci nuove in cartella**, una tabella di dettaglio ciascuna (migrazione 0064), che si annullano e non si cancellano, con lo storico:
  - **protesi, impianti e ausili**: il codice della Classificazione Nazionale dei Dispositivi medici (CND, `2.16.840.1.113883.2.9.6.1.48`, b211), il testo del medico, la data di impianto o di fornitura se si sa (altrimenti «non nota», b212);
  - **visite e ricoveri**: il tipo dal dizionario EncounterCode_PSSIT (`2.16.840.1.113883.2.9.77.22.11.14`, 22 codici, tutti anche di ActCode), la struttura, dal–al, il motivo. Solo quelli già avvenuti e significativi, come dice il caso del Ministero; quelli da fare vanno nel piano di cura;
  - **interventi e procedure**: la descrizione, il codice ICD-9-CM della procedura se il medico lo sceglie, lo stato, dal–al, la diagnosi che li ha motivati e la visita o il ricovero in cui sono avvenuti (il caso 476 li vuole tutti e due);
  - **piano di cura**: le attività ancora da fare. Terapia o vaccinazione (obbligatoria nel caso 476), con il farmaco dalla banca dati in vigore: AIC, nome e ATC li scrive il servizio; visita o ricovero (il tipo come sopra, in ActCode come vuole il caso); intervento o procedura. «Segna come fatta» la toglie dal piano. Esami ed «altre attività» restano fuori: gli esami vogliono LOINC (la seconda pull request), le altre attività non hanno un elenco di codici;
  - **donazione degli organi**: assenso o dissenso, dove è stato espresso, la data. La sezione del Ministero è solo testo, senza voci codificate; nel Profilo va l'ultima dichiarazione;
  - **reti di patologia**: il nome, e il codice con il sistema di codifica se la rete è nel catalogo della regione; dal (o «non noto»), lo stato e la fine quando è conclusa o interrotta (b305).
- **Reti di patologia e regola 9**. Non c'è un elenco nazionale: la guida vuole l'OID della rete e il codice del tipo di rete della regione (l'esempio del Ministero usa un catalogo della Lombardia). Il catalogo sta nel pacchetto della regione (`data/reti/`). Per il Piemonte è «da completare», con la domanda al CSI. Finché manca, il medico scrive il nome e il codice è «altro» (nullFlavor OTH) con il testo: lo schematron lo accetta, il caso 476 vorrebbe il codice. È scritto fra le cose da completare.
- **Codici dai dizionari del Ministero**, copiati senza modifiche in `fse-ufficiale/` (D131): la CND, i tipi di visita e di ricovero, e l'estratto delle 4.461 procedure dal dizionario ICD-9-CM (le diagnosi il programma le ha dal catalogo del Ministero, D186). Nell'estratto LOINC i codici delle sezioni nuove.
- **Descrizioni con caratteri persi**: nei file del Ministero `???` sta per un carattere di tre byte e `??` per uno di due. I file restano identici agli originali; il lettore corregge solo per mostrarle, con regole senza dubbi:
  - fra due spazi, il trattino;
  - fra due lettere, l'apostrofo;
  - in fondo a una parola maiuscola, la «À»;
  - in fondo a una parola, «più» e altrimenti la «à».

  Controllate sull'estratto del manuale ICD-9-CM del Ministero: 545 descrizioni su 560 uguali, le altre diverse solo per la punteggiatura. Dopo la correzione nessuna procedura ha caratteri persi. Nella CND ne restano undici: nove lettere greche della diagnostica in vitro e due puntini di sospensione, nessuna di protesi o impianti.

- **Nel CDA2**:
  - la visita dentro l'intervento ha un identificativo suo, ricavato, come nell'esempio del Ministero: ogni id del documento è unico;
  - la struttura, se c'è, va come esecutore della visita (avviso W002);
  - senza codice della procedura resta l'avviso WA001 dello schematron;
  - la terapia del piano di cura ha l'id con l'estensione che il caso chiede.
- **Fase 1 in locale**: 20 casi su 22 come atteso. I casi 476 e 477 passano con tutte le sezioni; il 477 diventa applicabile. Il 184 (visite e ricoveri senza dati) ora si produce e lo trova lo schematron. Restano:
  - il 180, contatti dei familiari, che il programma non scrive;
  - il 182, stato funzionale senza dati, che nessun controllo locale vede.
- **Importazione**: le voci nuove sono nell'esportazione, ma non si importano ancora da un altro studio. L'importazione dice quante sono.
- **Rilascio 0.2.0**: funzioni nuove; l'impronta dei moduli del Gateway cambia (`docs/rilasci.md`). Una prova nuova vuole che l'impronta scritta nell'ultima riga del registro sia quella dei moduli di oggi: prima il registro poteva restare con l'impronta del rilascio di prima e dichiarare equivalente un rilascio che non lo è.
- **Non provato**:
  - il Gateway vero, anche con il codice «altro» delle reti e il dizionario della CND;
  - le voci vere della Dr.ssa Rocca;
  - il catalogo delle reti di patologia del Piemonte.

**D310 · Profilo: i dati in codice (vaccino, gravidanze, esami).** Risposta di Simone dell'1/12/2026 (D308): la seconda pull request, «Vaccino da AIFA, Gravidanze in numeri, Esami con LOINC e UCUM». Fonti lette:

- lo schematron 4.0 del Ministero: b123 e b124 (vaccino in AIC o ATC, con la traduzione), b196 (gravidanze dal value set PregnancyObservation_PSSIT, o UNK), b285 e b288 (esami: il codice o OTH; l'intervallo come testo o come IVL_PQ con minimo e massimo), b213–b216 (piano di cura: osservazione richiesta, RQO);
- l'esempio `PSS.xml` di `it-fse-support` (11614-5 con il valore intero, INT);
- la guida HL7 Italia v1.5: il value set PregnancyObservation_PSSIT (`2.16.840.1.113883.3.1937.777.63.11.44`, dinamico), 33 voci con 31 codici diversi;
- i dizionari di `it-fse-catalogs` al commit `d130e73`: il LOINC intero (`2.16.840.1.113883.6.1`, 109.334 codici, versione 2.82) e le unità UCUM (`2.16.840.1.113883.1.11.12839`, 1.357 unità).

- **Vaccino dalla banca dati dei farmaci**. Il medico cerca il vaccino nella banca dati in vigore (anagrafica AIFA) e lo sceglie; il servizio scrive nome e confezione, AIC e ATC. Se l'ATC non comincia con J07 (vaccini) la voce non si registra. Senza la scelta il vaccino resta testo, come prima. Nel CDA2 l'AIC è il codice e l'ATC la traduzione (b124).
- **Gravidanze in numeri**. Nella voce «Gravidanze e parto» dell'anamnesi, undici numeri facoltativi della storia ostetrica, con i codici del value set della guida e le sue parole in italiano: gravidanze, totale delle nascite, nati vivi, nati morti, nascite nei termini, nascite pretermine, nati ancora in vita, aborti, aborti spontanei, aborti indotti, gravidanza ectopica. Sono interi da 0 a 99, in una tabella a sé con lo storico (migrazione 0065): due cifre bastano, e un numero più grande è quasi sempre un errore di battitura che altrimenti arriverebbe al database come errore generico. È un limite del modulo, non un giudizio clinico. Gli altri codici del value set (date del parto, età gestazionale, stato, rischi, peso alla nascita) descrivono una gravidanza sola: restano fuori. Nel CDA2 ogni numero è un'osservazione con il codice LOINC e il valore INT, come nell'esempio del Ministero; il testo del medico resta un'osservazione UNK.
- **Esami con LOINC e UCUM**, nelle voci degli esami e nel referto:
  - il codice LOINC è facoltativo e si sceglie dal dizionario intero del Ministero, che prende il posto dell'estratto. La ricerca va per codice o per parole, in inglese come il dizionario. Senza codice resta OTH (b285);
  - l'unità è UCUM solo se è un codice esatto del dizionario, con maiuscole e minuscole: `mg/dL` sì, `mg/dl` no. Nessuna conversione: l'unità scritta in un altro modo resta com'è;
  - con un valore numerico e l'unità UCUM, il valore va come quantità (PQ); con minimo e massimo numerici, l'intervallo va come IVL_PQ (b288). Altrimenti testo, come prima.
- **Esame da fare nel piano di cura**: l'attività «Esame» con il codice LOINC obbligatorio, che in D309 mancava; nel CDA2 un'osservazione RQO (b213–b216).
- **Simulatore del Gateway**: controlla i codici LOINC sul dizionario intero e le unità sul dizionario UCUM; un codice o un'unità che non c'è è un errore di vocabolario.
- **Il dizionario LOINC del Ministero** è in inglese, con descrizioni abbreviate: 3.332 descrizioni si ripetono su 19.821 codici, quasi tutti di documenti e di radiologia. Per questo accanto alla descrizione si vede sempre il codice. Il file resta identico all'originale, anche nell'unica descrizione con un carattere perso («Ta?? Forest»): le descrizioni del LOINC non si correggono. Una traduzione in italiano non è nei file del Ministero e non è stata cercata altrove.
- **Prova della regola 2**: nel LOINC del Ministero una descrizione inglese (99550-6) somiglia al nome del programma che lo studio usa oggi. La prova salta il file solo finché è identico all'originale, come la prova del nome fa con `voc.xsd` (D305).
- **Dimostrazione**: il dizionario LOINC è troppo grande per la pagina. Va in un file a parte, compresso, letto all'avvio (1,8 MB). La prima volta la dimostrazione scarica circa 62 MB invece di 58, ancora sotto i 64 MB di una pubblicazione dell'artifact; il margine è di 2 MB.
- **Importazione**: i codici nuovi sono nell'esportazione. Le voci di un altro studio si importano con i nomi, senza i codici, e l'importazione dice quante sono.
- **Fase 1 in locale**: i dati di prova dei casi del Ministero usano i dati in codice (il vaccino in AIC con l'ATC, il numero delle gravidanze, la glicemia con LOINC e UCUM). Vanno come atteso 20 casi su 22, come prima.
- **Rilascio 0.3.0**: funzioni nuove; l'impronta dei moduli del Gateway cambia (`docs/rilasci.md`).
- **Non provato**:
  - il Gateway vero con i codici LOINC, le unità UCUM e i vaccini in AIC;
  - le voci vere della Dr.ssa Rocca.

**D311 · ICD-10-IM: elenco e transcodifica come banche dati, il problema in ICD-10-IM con il codice ICD-9-CM per le uscite.** Prima delle lacune del nucleo (C8), come deciso alla fermata dell'1/12/2026 (D306). Fonti lette l'1/12/2026, con un servizio che legge le pagine perché il sito del Ministero blocca questo ambiente:

- il DM 23/10/2025 (GU n. 286 del 10/12/2025): ICD-10-IM sostituisce ICD-9-CM dal 1/1/2027 nei sistemi informativi sanitari, con le tabelle di transcodifica nei due sensi;
- le pagine del Ministero «La classificazione delle diagnosi ICD-10-IM» (13/02/2026) e «Documentazione tecnica» (04/06/2026);
- le intestazioni e le prime righe dell'elenco sistematico e della tabella di transcodifica della versione gamma 2.2, e della patch dalla 2.1;
- lo schematron 4.0 del Profilo (problemi solo in ICD-9-CM), il disciplinare del certificato INPS («ICD9_CM - 2007»), il confronto del SIAP (`docs/siap.md`).

Le scelte:

- **Licenza**: i file sono CC BY-NC-ND 4.0, del Ministero e della Regione Friuli Venezia Giulia. I dati veri non entrano nel repository né nella dimostrazione; il programma ne usa solo i nomi delle colonne, nella mappatura. Se si possano usare in un prodotto commerciale è una domanda per la fermata.
- **Fonte** `salute_nsis_class`: la pagina «Documentazione tecnica», con un filtro che prende solo i due file interi (non le patch, la CIPI e l'archivio). Scaricare i file da qui non è stato possibile: il sito lo blocca, e un secondo tentativo è stato fermato dai permessi della sessione.
- **Tipi** `diagnosi_icd10im` e `transcodifica_icd10im`, con le sole colonne che servono: ogni colonna mappata che manca ferma l'importazione, e meno colonne la rendono più robusta. Tre strumenti nuovi delle mappature, usati solo qui:
  - le intestazioni con l'asterisco, senza contare gli spazi, per la versione o la spiegazione nel nome della colonna; due colonne per la stessa intestazione fermano il file;
  - i valori 0, 1 e 2 tradotti nelle parole del tipo;
  - il campo «periodo», salvato in due date.
- **Data della versione**: vale dal primo giorno di validità delle sue righe («periodo»), non dal giorno dello scaricamento. Così la versione finale, se arriva prima del 2027, non copre la versione di prova che vale fino al 31/12/2026. A una data contano solo le righe che la comprendono, come scrive il Ministero per la SDO; il servizio tiene un indice per tratto di validità.
- **Controlli all'importazione**: ogni riga una volta, e per lo stesso codice periodi che non si sovrappongono. Il padre no: scartare per un padre fuori posto toglierebbe codici buoni dal file ufficiale.
- **Ricerca** come per ICD-9-CM, fra i codici validi alla data della voce; capitoli e blocchi solo come contesto; la croce e l'asterisco della doppia classificazione detti a parole, senza regole d'uso scritte a memoria.
- **Problema**: il medico sceglie la classificazione. La scelta compare quando l'elenco è in uso alla data della voce. Per difetto il programma propone ICD-10-IM dal 1/1/2027 (art. 1 del decreto) e ICD-9-CM prima, quando le versioni sono di prova; il giorno è nel dominio (`ICD10IM_FROM`).
- **Codice per le uscite**: Profilo, SIAP e certificato vogliono ancora ICD-9-CM. Con ICD-10-IM il medico sceglie il codice ICD-9-CM fra quelli della tabella di transcodifica, con «Usa», o lo cerca nel catalogo ICD-9-CM. La tabella è molti a molti, e il codice va in documenti che il medico firma: nessuna scelta automatica, neanche quando la tabella ne dà uno solo. Nel database è una colonna del problema (`icd9_output_code`, migrazione 0066).
- **Uscite**:
  - il Profilo prende quel codice; senza, il problema in ICD-10-IM non entra, con il motivo;
  - il contatto del SIAP prende per ora lo stesso codice. Il tracciato ammette anche ICD-10-IM, ma non è chiaro come distingua la classificazione (V70.0 esiste in tutte e due): si decide con il modulo d'invio, insieme al CSI;
  - il certificato di malattia ha la sua diagnosi in ICD-9-CM, come prima.
- **Cronologia, esportazione e reimportazione** conservano la classificazione e il codice scelto. L'esportazione resta alla versione 2: si aggiunge una colonna, non cambia un nome.
- **Dati d'esempio**: due file inventati nel sito d'esempio, con le intestazioni vere, i codici della classificazione dell'OMS e titoli nostri; la dimostrazione li usa come esempio.
- **Rilascio 0.4.0**: cambia la composizione del Profilo, che è fra i moduli del Gateway: l'impronta è nuova (`docs/rilasci.md`).
- **Non fatto**: la CIPI; la ricodifica dei problemi già scritti in ICD-9-CM (la tabella nel verso opposto il programma la sa già leggere); l'anamnesi familiare e la diagnosi di un intervento restano in ICD-9-CM, come le vuole il Profilo.
- **Non provato**: i file veri, e le intestazioni della tabella di transcodifica intera, lette da un lettore automatico; la versione finale «Delta», che non è ancora pubblicata e potrebbe cambiare il nome dei file; il Gateway vero.

**D312 · Parametri: polso e respiro, unità per parametro, limiti dello studio contro l'errore di battitura, periodo e parametri nei grafici.** Seconda delle lacune del nucleo (C8), con le risposte della fermata dell'1/12/2026 (D306): «limiti di ammissibilità: sì, limiti fisici per parametro configurabili dallo studio, solo contro l'errore di battitura» e «unità di misura per parametro: sì». I requisiti di riferimento sono quelli della qualificazione lombarda (`docs/lombardia.md`): F6.4.1 (pulsazione e respirazione), F6.1.5 (unità configurabili per peso, altezza, età), F6.4.3 (controllo d'inammissibilità parametrizzabile, anche all'importazione), F6.4.2 (scelta dei parametri e dell'intervallo nei grafici).

Le scelte:

- **Polso e respiro**: due parametri nuovi, «Frequenza cardiaca» in battiti/min e «Frequenza respiratoria» in atti/min, dopo la pressione. Non vanno nel Profilo: i suoi parametri sono peso, altezza, BMI e pressione (DM 27/6/2025, allegato 1; `docs/fse.md`). Nel dizionario LOINC del Ministero ci sono (8867-4 «Heart rate», 9279-1 «Breaths»), ma il Profilo non li chiede.
- **Unità per parametro**:
  - il peso anche in grammi (fino a cinque cifre intere), l'altezza anche in metri (una cifra intera); l'unità principale resta quella di D113 (kg, cm), ed è quella dei limiti;
  - lo studio sceglie l'unità proposta nel modulo; il medico la cambia per la visita, accanto al valore;
  - il valore si salva com'è scritto, con la sua unità: nessuna conversione dei dati;
  - grafico e tabella restano uno per unità, come voleva D113: grammi e chili non si mescolano, e il titolo dice l'unità quando un parametro ne ha più d'una.
- **Limiti dello studio**:
  - minimo e massimo per parametro, nell'unità principale, vuoti per difetto: nessun limite finché lo studio non li scrive, come le soglie degli avvisi (tappa 14);
  - non sono valori normali e non giudicano il valore (regola 3): fermano un errore di battitura, per esempio 720 al posto di 72,0;
  - un valore fuori dai limiti non si registra, né a mano (modulo dei parametri e voce singola) né con l'importazione, anteprima compresa;
  - con un'altra unità il confronto converte esattamente: potenze di dieci su numeri interi (1 g è 10⁻³ kg), senza decimali binari;
  - il messaggio non ripete il valore, perché lo stesso va nel rapporto dell'importazione, che non ripete i valori del file (D173);
  - restano i limiti fisici di D113: maggiore di zero, saturazione fino a 100; il massimo dello studio non può superarli.
- **Chi li scrive**: i medici e l'amministratore, come gli elenchi dello studio (D181), nella scheda «Parametri» di Strumenti › Elenchi dello studio; la segreteria li vede. Nel registro di amministrazione, per ogni parametro cambiato, prima e dopo. Una tabella nuova (migrazione 0067) tiene solo i parametri che lo studio ha cambiato; tornare all'unità principale senza limiti toglie la riga.
- **Periodo e parametri nei grafici**: sopra i grafici una riga con il periodo (tutto, ultimi 5 o 2 anni, ultimo anno, ultimi 6 o 3 mesi) e i parametri da mostrare. La scelta resta nella scheda del browser, come le bozze, e si cancella all'uscita.
- **Età in parole**: in giorni nel primo mese, in mesi fino ai due anni, poi in anni compiuti, dove si mostra l'età (fascia del paziente, cartelle aperte, elenco dei pazienti, Oggi). F6.1.5 nomina anche l'età; è un modo di scriverla, non un calcolo clinico.
- **Profilo**: il peso in grammi e l'altezza in metri vanno con il loro codice UCUM («g», «m», nel dizionario UCUM del Ministero), senza conversioni; un'unità senza codice UCUM non entra, con il motivo. Cambia la composizione del Profilo: rilascio 0.5.0.
- **Importazione ed esportazione**: nell'importazione la colonna «Unità» accanto a «Parametro» e «Valore» (vuota: la principale); una colonna per parametro resta nell'unità principale. Il formato per la reimportazione porta l'unità. L'esportazione completa ha la tabella nuova e resta alla versione 2.
- **La caduta con Firefox del giro 684** (prove su GitHub sul ramo, commit `a8855fc`; il giro della pull request sullo stesso commit, il 685, era verde). La prova dell'accesso ha aspettato 30 secondi la «rete ferma» di Playwright senza nessuna richiesta aperta, e le prove dopo sono cadute tutte, fino al tempo massimo del lavoro. La causa è nel codice di Playwright 1.63, riprodotta da qui con Chromium e con Firefox: la «rete ferma» si dà una volta per pagina; se poi una richiesta parte e finisce, al primo ricalcolo (un evento di caricamento, una cornice aggiunta o tolta) si toglie e non torna più, perché il conto del mezzo secondo riparte solo con un'altra richiesta. Su un avvio lento dell'interfaccia basta mezzo secondo senza richieste mentre il programma si carica: la rete risulta ferma prima del tempo, le richieste dei caratteri e del servizio partono e finiscono, poi arriva l'evento di caricamento e l'attesa non finisce più. In più, dopo la prima volta, quell'attesa rispondeva subito anche con richieste aperte. Correzione: la pagina ferma si conta nelle prove, ogni volta, sulle richieste che la pagina vede (`apps/api/test/e2e/settle.ts`, usata anche dallo script delle schermate), con una prova sua (`pagina-ferma.test.ts`) che gira con i tre motori. Come fa Playwright, con un documento nuovo le richieste del documento di prima non contano più: Chromium non dice che il cambio di pagina le ha interrotte (WebKit e Firefox sì), e la prima versione della correzione aspettava per sempre dopo il promemoria. Nella CI la prova dell'interfaccia si ferma alla prima caduta (`--bail=1`): le prove dopo usano la pagina lasciata da quella e cadrebbero tutte, senza il riepilogo finale degli errori. Lo stesso sintomo aveva la caduta 574 (D304), allora attribuita a una richiesta lasciata aperta dal server delle prove: se anche quella era questo difetto non si può più dire, perché la prova di allora non diceva quali richieste erano aperte.
- **Non fatto**: la glicemia in mmol/L (D113: una serie a parte, se serve); l'età scritta in modo diverso scelto dallo studio; limiti per età o per sesso, che sarebbero valori clinici.
- **Non provato**: i limiti con dati veri di uno studio; quali unità servono a una pediatria (la scelta è aperta ad altre unità con il loro esponente).

**D313 · Problemi: sei stati scelti dal medico, con la corrispondenza nel Profilo, e i problemi in corso nella fascia.** Terza delle lacune del nucleo (C8), con la risposta della fermata dell'1/12/2026 (D306): «stati del problema (F6.2.5): sì. Oltre ad attivo e risolto: sospetto, non attivo, ricorrente, intermittente, scelti dal medico, con la corrispondenza nel Profilo». Con loro i problemi attivi nella fascia del paziente, trovati con le verifiche nel codice (F1.3, `docs/lombardia.md` §9).

Fonti lette:

- dizionario del Ministero 2.16.840.1.113883.2.9.77.22.11.11 (`packages/integrations/fse-ufficiale/dizionari`) e schematron 4.0 (ERRORE-b165, b166): lo stato clinico del problema nel Profilo ha due codici, LA16666-2 «Active» e LA18632-2 «Inactive»;
- guida HL7 Italia del Profilo v1.5 (pacchetto HTML già letto per D309): il modello 435 prende lo stato dal value set 63.11.33, con gli stessi due codici; nel modello 431 l'atto del problema ha `@high` solo quando è «completed» o «aborted»; la cronicità (dizionario 2.16.840.1.113883.2.9.77.22.11.10) ha solo «Acute» e «Chronic»;
- HL7 Terminology, CodeSystem condition-clinical 3.0.0 e condition-ver-status 2.0.1, scaricati da qui (`docs/provenienze.md`): «recurrence» e «relapse» stanno dentro «active»; «remission» e «resolved» dentro «inactive»; «provisional» (diagnosi provvisoria) è uno stato di verifica, non uno stato clinico.

Le scelte:

- **Sei stati**, nell'ordine in cui si scelgono: Attivo, Sospetto, Ricorrente, Intermittente, Non attivo, Risolto. Nel servizio `attivo`, `sospetto`, `ricorrente`, `intermittente`, `non_attivo`, `risolto`; nel database `active`, `suspected`, `recurrent`, `intermittent`, `inactive`, `resolved` (migrazione 0068, i quattro nuovi in fondo all'elenco). Le parole stanno nel dominio e arrivano all'interfaccia con il catalogo delle voci.
- **Data di risoluzione** solo sul risolto, come prima; lasciando «risolto», qualunque sia lo stato nuovo, la data si toglie.
- **Problemi in corso**: attivo, sospetto, ricorrente, intermittente. Vanno nel riepilogo («Problemi attivi»), nella fascia, fra le indicazioni della terapia e fra i problemi del contatto del SIAP; con la parola dello stato quando non è «attivo». Il non attivo e il risolto no.
- **Fascia del paziente**: dopo allergie ed esenzioni, i primi sei problemi in corso, in ordine di descrizione, con il contorno per distinguerli dalle esenzioni; oltre, «altri N problemi» apre la pagina dei problemi.
- **Profilo** (corrispondenza):
  - attivo, ricorrente, intermittente: stato clinico attivo, problema aperto. L'intermittente non è nell'elenco di HL7: va con «attivo» perché il problema torna a episodi, come il ricorrente;
  - non attivo: stato clinico non attivo, ma il problema resta aperto, senza fine (la remissione: il problema si segue ancora). Lo schematron lo accetta;
  - risolto: stato clinico non attivo, problema chiuso con la data di risoluzione, come prima;
  - sospetto: non entra. Il Profilo non ha lo stato di verifica: un sospetto scritto come problema attivo si leggerebbe come una diagnosi. Nella composizione il problema resta fuori con il motivo, anche se il medico prova a farlo entrare;
  - nella tabella leggibile la parola dello stato in cartella (Ricorrente, Non attivo…); nella composizione l'etichetta dice lo stato quando non è «attivo»;
  - proposte per difetto (D307): le diagnosi croniche in corso o non attive; il sospetto mai.
- **SIAP**: il problema con lo stato «sospetto» propone lo stato «sospetto» del contatto, come il quesito aperto (D291).
- **Quesito diagnostico aperto**: la casella resta. I quesiti diagnostici aperti sono nei requisiti, e un quesito può riguardare anche un problema confermato; lo stato «sospetto» dice invece che la diagnosi è da confermare.
- **Interfaccia**: nel modulo i sei stati; sulla scheda del problema «Cambia lo stato» al posto di «Segna come risolto» e «Di nuovo attivo», con la data quando si sceglie «Risolto».
- **Importazione ed esportazione**: la colonna «Stato» accetta i sei stati; nella reimportazione lo stato torna com'era. Nell'AFT lo stato è nell'etichetta del Profilo.
- **Rilascio 0.6.0**: il CDA2 del Profilo cambia, l'impronta dei moduli del Gateway è nuova.
- **Non fatto**: stati per età o per decorso diversi da quelli chiesti; la gravità del problema, che la guida ha (modello 434) e il programma no.
- **Non provato**: il Profilo con un problema non attivo davanti al Gateway vero; la lettura dei sei stati da parte della Dr.ssa Rocca.

**D314 · Oggi: lo scadenzario del medico, presidi ed esenzioni in scadenza.** Quarta delle lacune del nucleo (C8), con la risposta della fermata dell'1/12/2026 (D306) sullo scadenzario dei controlli (F6.4.5): «Ok ma applicabile anche con integrazione di ready», cioè la data «Promemoria il», scelta dal medico sulla voce, in Oggi come agenda del medico, costruita in modo che possa passare all'agenda di Ready! (D78). Con lei l'avviso dei presidi in scadenza (F6.5.2, «visibile anche al personale di studio», verifiche nel codice di `docs/lombardia.md` §9) e una coda dei requisiti che mancava: «Esenzioni in scadenza» (requisiti, «La giornata di lavoro», «Code di lavoro»).

Le scelte:

- **Scadenzario**, in Oggi sotto gli appuntamenti, nella colonna dell'agenda:
  - le date «Promemoria il» che il medico scrive sulle voci della cartella (il campo c'era dalla tappa 9, ma non tornava in Oggi). Il programma non propone controlli da sé e non fa elenchi di pazienti da richiamare (D294): mostra solo le date scritte dal medico;
  - un promemoria compare dal suo giorno e resta finché il medico non lo segna come fatto: uno di sabato o di un giorno di assenza non si perde. In ordine dal più vecchio, poi per paziente;
  - «Fatto» lo toglie da Oggi; sulla voce restano la data e il giorno in cui è stato fatto («Promemoria il 1/12/2026, fatto il 1/12/2026»). «Di nuovo da fare» lo riporta in Oggi; una data nuova, o nessuna, lo riapre, perché il «fatto» valeva per la data di prima (migrazione 0069: chi e quando, sulla voce, con lo storico delle modifiche);
  - sulla scheda della voce, oltre a «Promemoria fatto» e «Di nuovo da fare», «Cambia il promemoria» o «Aggiungi un promemoria», con «Togli il promemoria»: prima la data si scriveva solo creando la voce;
  - lo vede chi legge le voci dell'archivio (come l'elenco delle voci, `clinical.diary.read`); le voci riservate chi le legge, le annullate nessuno. A chi non legge le voci niente scadenzario, non uno vuoto: la segreteria lo vede solo se il titolare le fa leggere il diario (D30). «Fatto» lo segna chi scrive le voci;
  - la riga dice il tipo della voce e il suo testo breve, come la cronologia, accorciato a una riga sull'ultima parola intera, e le note del medico; il nome porta alla pagina delle voci del paziente;
  - **Ready!** (D78): la riga ha già i dati di una richiesta di appuntamento (paziente, medico, data, motivo). Quando arriva l'integrazione, il promemoria potrà passare a Ready! come controllo da prenotare, e l'appuntamento tornare in Oggi con gli altri; il promemoria resta del medico. Ready! non espone ancora un'interfaccia per gli appuntamenti (D78): oggi non si costruisce nessun collegamento, nemmeno simulato.
- **Presidi in scadenza**, fra le code di lavoro, dopo i piani terapeutici: le prescrizioni in corso, cioè né rinnovate né concluse né annullate, già finite (da rinnovare) o che finiscono entro i giorni di preavviso dello studio. Le vede chi legge le terapie, anche la segreteria (F6.5.2); le riservate chi le legge. Il nome porta alla pagina dei presidi del paziente.
- **Esenzioni in scadenza**, dopo i presidi: le esenzioni non annullate che finiscono entro i giorni di preavviso dello studio, senza un'altra esenzione dello stesso codice che dura di più (già rinnovata). Le vede chi legge l'anagrafica, anche la segreteria. La descrizione dal catalogo delle esenzioni in vigore, come nella fascia (D244), senza inventarla se manca.
- **Giorni di preavviso**: un'impostazione dello studio, in Strumenti › Studio, gruppo «Scadenze in Oggi», da 1 a 365 giorni, una per i presidi e una per le esenzioni. I requisiti danno il numero solo per i piani terapeutici (30 giorni, R5): per presidi ed esenzioni il valore è da completare e resta vuoto per difetto, come le soglie degli avvisi (tappa 14). Senza, dei presidi si vedono solo quelli già finiti, delle esenzioni nessuna; la pagina lo dice. La cambia l'amministratore dello studio, come le altre impostazioni; il registro delle azioni di amministrazione tiene prima e dopo. Nella dimostrazione lo studio inventato ha scelto 30 giorni per tutte e due, per vedere le liste.
- **Fuori, come D294**: le altre due code dei requisiti, «Richiami vaccinali e pazienti da contattare per le campagne» e «Controlli dei percorsi (es. diabete) scaduti o in arrivo»: sono elenchi di pazienti da richiamare costruiti dal programma.
- **Cronologia** (difetto trovato rileggendo il codice per lo scadenzario): le voci aggiunte con D309 (protesi e impianti, interventi e procedure, visite e ricoveri, piano di cura, donazione degli organi, reti di patologia), la capacità motoria e le attività dei colleghi dell'AFT avevano nell'etichetta il nome interno del tipo, per esempio «care_plan», e la capacità motoria anche nel titolo. Ora la parola del tipo la scrive il servizio, da una tabella che il compilatore vuole completa per ogni tipo di voce del database; la capacità motoria ha la parola del dizionario del Profilo. Vale anche nella scheda condivisa dell'AFT.
- **Esportazione**: le colonne nuove sono nelle righe delle loro tabelle (`clinical_entry.reminder_done_at`, `reminder_done_by`); il formato resta alla versione 2.
- **Rilascio 0.7.0**: funzioni nuove; il CDA2 del Profilo non cambia, l'impronta dei moduli del Gateway resta quella della 0.6.0.
- **Non fatto**: un elenco a parte di tutti i promemoria, anche futuri (si vedono sulle voci); rimandare un promemoria da Oggi senza aprire la voce; il collegamento con Ready!.
- **Non provato**: lo scadenzario con l'agenda vera dello studio e con Ready!; quanti giorni di preavviso vuole la Dr.ssa Rocca per presidi ed esenzioni.

**D315 · Cronologia per problema, diagnosi e periodo; la nota del paziente; l'evidenza nel testo.** Quinta delle lacune del nucleo (C8, D306), dalle verifiche nel codice del confronto con la Lombardia (`docs/lombardia.md` §9): F3.2 «ordinare e filtrare gli episodi per data, tipo, diagnosi, problema» (la cronologia si filtrava solo per tipo), F6.1.1 «note in un campo unico di testo formattabile e aggiornabile» (non c'era: il `notes` dello schema è dei consensi), F6.2.4 e F6.4.6 «parti di testo messe in evidenza con colori o simboli» (c'era sulle terapie, non nel testo). I requisiti del programma chiedono la cronologia unica in ordine di data; il resto viene dai requisiti lombardi, che valgono per ogni regione.

Le scelte:

- **Le voci si collegano ai problemi del paziente**, scelti dal medico: senza il collegamento una voce non ha né problema né diagnosi, e nessun filtro lo può inventare. Nel modulo di ogni voce, tranne i problemi, «Riguarda i problemi», con le caselle dei problemi del paziente, quelli in corso prima; anche per i parametri della stessa visita e i risultati dello stesso referto. Sulla scheda della voce «Problemi collegati» li cambia tutti insieme. Un problema non si collega ad altri problemi; si scelgono solo problemi del paziente non annullati. Sulla voce resta l'elenco dei problemi collegati (`clinical_entry.linked_problem_ids`, migrazione 0070), con lo storico delle modifiche come gli altri campi della voce: i dati dei pazienti non si cancellano, e una tabella di collegamenti avrebbe voluto cancellazioni. Chi non legge le voci riservate non vede i problemi riservati, né sulle voci né fra i filtri.
- **Le ricette** riguardano i problemi che sono l'indicazione delle terapie delle loro righe (il campo «Indicazione» della scheda della terapia, che c'era): la ricetta di un farmaco per l'ipertensione è nella cronologia dell'ipertensione senza che il medico la colleghi. La ricetta specialistica non ha un problema: il quesito diagnostico è un testo. Collegarla vorrebbe un campo nuovo nella ricetta: non fatto, si vede se serve.
- **Filtri della cronologia**, nel servizio e nella pagina: il tipo (come prima), il periodo («dal» e «al», giorni compresi; «dal» dopo «al» è un errore che la pagina dice senza chiedere niente al servizio), il problema (il problema stesso, le voci collegate, le ricette) e la diagnosi (tutti i problemi con lo stesso codice, nella stessa classificazione, e le loro voci: per esempio un'asma risolta e poi tornata, scritta due volte). Le scelte dei filtri le dà il servizio: i problemi del paziente, in corso prima, e le diagnosi codificate, una per codice, con la descrizione del problema più recente.
- **Ordine**: per data dalla più recente (come prima) o dalla più vecchia, oppure a gruppi per tipo, per problema o per diagnosi, ognuno dalla voce più recente, con le voci senza problema o senza diagnosi in fondo. Una voce con due problemi sta in tutti e due i gruppi. Ogni voce dice i problemi a cui si riferisce. Il problema si può passare dall'indirizzo della cartella (`?problema=`).
- **La nota del paziente**: un testo unico nella cartella, sotto la fascia, che il medico aggiorna. Ogni salvataggio è una versione nuova (tabella `patient_note`, migrazione 0070), in ordine di scrittura con un numero progressivo del database, non con l'ora, che è la stessa per le versioni scritte insieme: le versioni non si cambiano e non si cancellano, nemmeno dal database, e si vedono in «Versioni precedenti», con chi e quando. Un testo vuoto toglie la nota. Il salvataggio parte dalla versione che il medico ha letto: se nel frattempo qualcuno ne ha salvata un'altra, si ferma e lo dice, e la bozza resta. La legge chi legge il diario (la segreteria solo se il titolare glielo consente, D30), la scrive chi scrive le voci; letture e salvataggi sono nel registro degli accessi. Non va nel Profilo né nella scheda dell'AFT: la scheda dell'AFT resta la cronologia di D187, e la nota può tenere anche cose dello studio (come e quando chiamare il paziente).
- **Evidenza nel testo**, nel diario, nelle note delle voci e nella nota del paziente: `**parole**` in grassetto, `==parole==` evidenziate, le righe che cominciano con «- » in un elenco. I segni stanno nel testo: restano leggibili nell'esportazione e in ogni programma, e non serve un editor che scriva HTML. Nel campo ci sono i pulsanti «Grassetto», «Evidenzia» ed «Elenco», che mettono i segni intorno alle parole scelte, e l'anteprima. Un segno vale solo se si apre e si chiude sulla stessa riga, con una parola subito dopo l'apertura e subito prima della chiusura: «PA ==> stabile» o «2 ** 3» restano come sono scritti. Le regole stanno nel dominio, in un modulo che anche l'interfaccia importa (`@mmg/domain/emphasis`), da sole, senza il resto del dominio.
- **L'evidenziato** è l'evidenziatore giallo con il testo scuro (D69), con una riga sotto, così si vede anche senza i colori e in stampa; il lettore di schermo sente «evidenziato». Le note delle voci diventano un campo di più righe.
- **Il Profilo Sanitario Sintetico** riceve le note di allergie, vaccinazioni e reti di patologia senza i segni: nel documento vanno solo le parole. Cambia un modulo coperto dall'impronta del Gateway (`compose.ts`): il rilascio **0.8.0** non è equivalente alla 0.7.0; la fase 1 in locale va come prima.
- **Esportazione**: la tabella `patient_note`, con tutte le versioni, e la colonna `linked_problem_ids`; i testi con i loro segni. Il formato resta alla versione 2. La reimportazione nella stessa forma (tappa 15) non porta ancora né la nota né i collegamenti: il rapporto lo dice fra le cose che restano fuori.
- **Non fatto**: il problema della ricetta specialistica; la nota del paziente fra le destinazioni dell'importazione da altri programmi; i collegamenti nella reimportazione; l'evidenza nei testi che non sono diario e note (anamnesi, esame obiettivo).
- **Non provato**: con i dati veri dello studio, se il medico collega davvero le voci ai problemi (senza, i filtri per problema e diagnosi trovano poco); i segni in testi importati da altri programmi che usano «**» o «==» in un altro senso.

**D316 · Genitori, tutori e familiari come dato a sé; anamnesi patologica prossima.** Sesta delle lacune del nucleo (C8, D306), dal confronto con la Lombardia: F1.5 (per minori e tutelati, i familiari con i recapiti) e F1.6 (anamnesi patologica prossima). Il gruppo dell'anagrafica è in due pull request: questa, e poi la stampa dell'informativa dello studio e del modulo del consenso (F2.1), che userà chi rappresenta il paziente.

- **Familiari del paziente** (tabella `patient_relative`, migrazione 0071): madre, padre, genitore, tutore, amministratore di sostegno, curatore, familiare o persona di riferimento, con la relazione in parole se serve («nonna», «madre affidataria»), cognome e nome, codice fiscale (controllato se c'è), telefono, email, provvedimento di nomina, periodo dal–al, note. Le deleghe restano com'erano: dicono chi ritira ricette e promemoria (R16); i familiari dicono chi è la persona e, per il consenso, chi rappresenta il paziente. Li scrive chi scrive l'anagrafica (`registry.write`, segreteria compresa) e li legge chi la legge; nuovo, modifica e «Togli» sono nel registro degli accessi. Non si cancellano: «Togli» scrive chi e quando, lo storico tiene ogni modifica, e dal database non si cancellano.
- **Chi rappresenta il paziente** lo dice il programma dai dati scritti dallo studio, con le regole della legge 22 dicembre 2017, n. 219, art. 3, letta su Normattiva l'1/12/2026: per il minore gli esercenti la responsabilità genitoriale o il tutore (c. 2); per l'interdetto il tutore (c. 3); l'inabilitato esprime il consenso da sé (c. 4), quindi il curatore non lo rappresenta; l'amministratore di sostegno lo rappresenta se la nomina prevede l'assistenza necessaria o la rappresentanza esclusiva in ambito sanitario (c. 4), una casella che lo studio spunta leggendo il decreto. I genitori rappresentano fino al giorno prima dei diciotto anni (codice civile, art. 2, maggiore età, letto lo stesso giorno). Sempre nel periodo scritto, estremi compresi. Accanto a ogni familiare il perché, in parole, con la fonte. Il programma non decide nulla di clinico.
- **Nella fascia del paziente** chi lo rappresenta oggi, con il telefono e il perché nel titolo: anche per chi non legge il riepilogo clinico, perché è un dato dell'anagrafica. Arriva con i dati del paziente all'apertura della cartella, così ogni pagina che mostra la fascia lo ha già.
- **Nei consensi**, sotto «Espresso da», chi rappresenta il paziente oggi, con un clic; il campo resta libero.
- **Anamnesi patologica prossima**: una sezione dell'anamnesi dopo la patologica remota (valore nuovo `recent_pathological`). Non va nel Profilo: fra le sezioni dello schematron del Profilo (v4.0) non ce n'è una per la malattia in corso (il codice LOINC della «History of present illness», 10164-2, non c'è); sulla guida v1.5 non è stato controllato.
- **Dimostrazione**: solo maggiorenni (D149). La figlia come persona di riferimento del paziente delle schermate; un amministratore di sostegno con la rappresentanza in ambito sanitario al paziente con l'esenzione che scade, che Oggi porta alla cartella; la madre del paziente più giovane, che non lo rappresenta perché è maggiorenne. Persone inventate, con i recapiti del D12.
- **Esportazione**: la tabella `patient_relative`, anche i familiari tolti. Il formato resta alla versione 2. La reimportazione nella stessa forma non li porta ancora: il rapporto lo dice fra le cose che restano fuori.
- **Rilascio 0.9.0**: non tocca i moduli del Gateway; l'impronta resta quella della 0.8.0.
- **Non fatto**: il tutore nel Profilo Sanitario Sintetico (`guardian`, ammesso dallo schematron con il suo identificativo: da leggere sulla guida prima di scriverlo); un familiare collegato alla sua cartella, se è anche paziente dello studio; i familiari fra le destinazioni dell'importazione da altri programmi e nella reimportazione; la stampa del modulo del consenso, che è la pull request che segue.
- **Non provato**: con i dati veri dello studio, quanti pazienti hanno un tutore o un amministratore di sostegno, e se lo studio ha il decreto da leggere.

**D317 · Informative per i pazienti e modulo del consenso.** Settima delle lacune del nucleo (C8, D306), seconda parte del gruppo dell'anagrafica, dal confronto con la Lombardia: F2.1 (tipi di consenso, con la stampa dell'informativa o del modulo). La PIC dei cronici, che F2.1 nomina, è un consenso della Lombardia: fuori, come ogni codice per la Lombardia.

- **Tre informative dello studio** (tabella `studio_notice`, migrazione 0072): l'informativa dello studio (il trattamento dei dati dei pazienti da parte del medico, che ne è titolare: requisiti, «Privacy (GDPR)»), l'informativa sul Fascicolo sanitario elettronico, che va con i consensi alla consultazione del Fascicolo, e quella sulla condivisione con i medici dell'AFT, che va con i consensi del D161. «Altro consenso» va con quella dello studio. Titolo e testo li scrive lo studio: il programma non scrive testo legale e non ne propone. Vuote per difetto: finché lo studio non scrive il testo, la stampa non c'è e la pagina dice dove si scrive. Una per lo studio, non una per medico: in medicina di gruppo ogni medico è titolare dei suoi pazienti, e un testo per medico è una domanda per la fermata.
- **A versioni**: ogni salvataggio è una versione nuova, che non si cambia e non si cancella (vincoli nel database), con chi e quando; lo stesso testo non fa una versione nuova; il salvataggio si ferma se qualcuno ha salvato nel frattempo, come la nota del paziente (D315). Un testo vuoto toglie l'informativa; le versioni di prima restano.
- **Chi le scrive**: i medici titolari e l'amministratore (permesso nuovo `studio.notices`); le leggono tutti nello studio, segreteria compresa, in Strumenti › Informative per i pazienti. Ogni salvataggio, e ogni tentativo negato, va nel registro di amministrazione.
- **Stampa dell'informativa**, dalla pagina Privacy del paziente (sotto «Informative da consegnare»): l'impaginazione del medico titolare dell'archivio, anche quando stampa la segreteria (intestazione, carattere, margini, luogo; senza intestazione del medico, quella dello studio, D145); il titolo e, sotto, la versione con la sua data; il paziente in una riga (cognome e nome, data di nascita, codice fiscale); il testo dello studio, con i suoi paragrafi; luogo e data; la riga per la firma di chi rappresenta il paziente oggi (D316), uno per uno, oppure del paziente. Nessuna firma del medico: l'informativa la consegna lo studio, la firma il paziente.
- **Modulo del consenso**, per ogni consenso registrato, dalla tabella e dall'elenco dei consensi: titolo «Modulo del consenso» e, sotto, la fonte del tipo di consenso dal catalogo; il paziente; il consenso (il nome del catalogo, o quello che si consente per «Altro consenso»); la scelta con le date, anche della revoca; chi l'ha espresso («il paziente» se il campo è vuoto); le note; l'informativa che era in vigore quando il consenso è stato registrato, con il titolo e la data della versione, se lo studio l'aveva scritta. Luogo e data del consenso (o della revoca); a sinistra la firma di chi l'ha espresso, a destra il timbro e la firma del medico. Sono i dati della cartella, in righe: nessuna formula scritta dal programma.
- **Carta**: un tipo di documento nuovo nelle preferenze di stampa, «Informative e moduli del consenso»: A4 per difetto oppure A5, perché nessun atto fissa il formato.
- **Registro degli accessi**: le due stampe, con il paziente (`stampa_informativa`, `stampa_modulo_consenso`). Per stampare serve leggere l'anagrafica del paziente (`registry.read`), segreteria compresa.
- **Esportazione**: la tabella `studio_notice`, tutte le versioni, come gli altri dati dello studio (regola 4). La reimportazione non la porta: sono dati dello studio, non del paziente.
- **Dimostrazione**: due testi d'esempio dichiarati come tali («Testo d'esempio della dimostrazione…»), nessun testo legale; quella sull'AFT resta da scrivere, come in uno studio appena avviato.
- **Rilascio 0.10.0**: non tocca i moduli del Gateway; l'impronta resta.
- **Non fatto**: un testo per ogni medico dello studio (domanda per la fermata); la consegna dell'informativa registrata in cartella; la firma su tavoletta o elettronica; il consenso alla PIC dei cronici della Lombardia.
- **Non provato**: con i testi veri dello studio, lunghi e con gli elenchi, come vengono le pagine stampate.

**D318 · Certificato medico di infortunio all'INAIL: il file per l'«Invio tramite file», i controlli con le tabelle dell'INAIL, le copie per il lavoratore.** Ottava delle lacune del nucleo (C8, D306), richiesta di Simone dell'1/12/2026. Il medico che presta la prima assistenza manda il certificato all'INAIL per via telematica, entro le 24 del giorno dopo la visita (art. 53 del DPR 1124/1965, nel testo vigente dal 24/09/2015; manuale utente INAIL «Certificati medici di infortunio» V1.05 del 13/05/2026, § 2.3). Il servizio è nazionale: tutto nel nucleo. Le fonti, verificate una per una il 2/12/2026 con la regola di Simone sui file che servono, sono in `docs/provenienze.md` («Certificati medici dell'INAIL»); il resto in `docs/infortuni.md`.

- **Contenuto e controlli** dalle specifiche dello schema XML 2.1 in vigore dal 13/05/2026 (foglio delle specifiche e schema `CertificatiInfortunioOffLineV2_1`, copiato senza modifiche in `packages/integrations/inail-ufficiale/`): campi, lunghezze, formati, obbligatorietà e le regole fra i campi (prognosi, decesso, malattia infettiva, abbandono del lavoro, recapiti, residenza all'estero). Tipi primo, continuativo e definitivo (circolare INAIL n. 17 del 29/04/2026: modello unico). Sono controlli di forma, ripetuti prima del file perché l'errore si veda subito: nessuna valutazione clinica (regola 3).
- **Tabelle di decodifica dell'INAIL come banche dati** (comuni con i periodi di validità, ASL, CAP e sedi, nazioni e cittadinanze; migrazione 0073, quattro mappature, due fonti di `sync/`), con i controlli che le chiedono: comune della visita nel foglio delle ASL, comune di nascita valido alla data di nascita con il suo codice nel codice fiscale (all'estero la nazione), ASL e CAP del comune scelto, nazioni e cittadinanza nella tabella. Senza le quattro tabelle i codici non si controllano, le ricerche rispondono vuote e la pagina lo dice; i codici si scrivono a mano.
- **Invio tramite file** (manuale V1.05, § 6): il programma scrive il file XML 2.1, controllato con lo schema ufficiale, con fino a 20 certificati dello stesso medico e dello stesso archivio (l'esportazione di un archivio non porta i pazienti di un altro); il medico lo scarica, lo carica sul sito dell'INAIL con le sue credenziali e segna nella cartella il protocollo che il sito dà a ogni certificato, nella forma del manuale («E.INAIL.sede.data.numero»). Il file resta com'è stato scritto, con la sua impronta. L'invio diretto dal programma con il servizio dei gestionali dell'INAIL (CMI Gest, `IRest_Gest_v1.1`) è un pezzo a sé, con un simulatore (D319): la regola 7 resta.
- **Identificativo**: il progressivo del medico, che non si azzera e che l'INAIL non accetta due volte (specifiche, foglio «IdentificativoCertificatoUtente»). Chi ne ha già mandati con un altro programma sceglie il primo numero, nella pagina dei certificati da inviare.
- **Stati**: bozza, nel file per l'INAIL, inviato (con il protocollo), scartato con il motivo (l'INAIL non ha l'annullamento; i dati restano). Un certificato nel file si riapre per correggerlo: il file di prima resta com'era e non si carica. Dall'inviato, il continuativo o il definitivo dello stesso infortunio, con i dati di prima e la prognosi nuova.
- **La bozza dalla cartella**: lavoratore dall'anagrafica, comune di nascita valido alla data di nascita (dal codice catastale, anche dal codice fiscale), comuni della residenza e dello studio e ASL unica dalle tabelle dell'INAIL, telefono con il 39 se il numero è italiano, mansione dalla professione. Il resto lo scrive il medico; i dati del lavoratore si correggono nel certificato, non nella cartella.
- **La pagina** (Cartella › Infortunio sul lavoro, solo medici): il modulo a sezioni come quello dell'INAIL (dati del certificato, evento come dichiarato dal lavoratore, dati sanitari, lavoratore, rapporto di lavoro); comuni e nazioni si cercano per nome nelle tabelle dell'INAIL, alla data che conta (il comune di nascita alla data di nascita); CAP e ASL si scelgono fra quelli del comune, proposti quando il comune ne ha uno solo; i giorni di prognosi si contano mentre si scrive. «Salva e controlla» dice i problemi tutti insieme, con le parole dei campi. Ogni campo di comune, nazione e ora ha un nome suo, anche per chi lo ascolta con un lettore di schermo.
- **Le copie per il lavoratore** (circolare INAIL n. 10 del 2016): il medico dà al lavoratore il certificato con il numero identificativo, la data di rilascio e i giorni di prognosi (§ 9), e il lavoratore dà al datore di lavoro questi tre dati (§ 10). Dal file in poi, prima no perché il certificato può ancora cambiare: la «Copia per il lavoratore», con i tre dati in testa e tutto il certificato in righe, e i «Dati per il datore di lavoro», con il lavoratore e i tre dati, senza la diagnosi, l'esame obiettivo e le cause. Impaginazione del medico che ha scritto il certificato, carta A4: nessun atto fissa il formato e le preferenze di stampa non hanno un tipo di documento per l'infortunio (domanda per la fermata, se serve). Il sito dell'INAIL dà anche il suo PDF del certificato inviato (manuale V1.05, § 7).
- **I certificati da inviare** (Archivio › Certificati di infortunio, e per il sostituto da Oggi): i certificati del medico non ancora arrivati all'INAIL, con il termine, la scelta per il file, i file già fatti con l'impronta e il primo numero. In Oggi la coda «Certificati di infortunio da inviare all'INAIL», con l'avviso quando il termine è all'ultimo giorno o passato, e l'elenco dei pazienti; senza la diagnosi.
- **Chi**: il certificato contiene la diagnosi, quindi solo i medici (`certificate.sign_send`), con il registro degli accessi per ogni lettura, bozza, modifica, controllo, file, scaricamento, protocollo, riapertura, scarto e stampa. Il certificato è del medico che lo scrive: gli altri medici dell'archivio lo leggono e ne stampano le copie, non lo cambiano, e il tentativo va nel registro come negato; il file lo scarica solo il medico che lo ha preparato.
- **Pazienti di prova**: nascono in comuni immaginari, con il codice catastale che comincia per X, che nessun comune vero ha (regola 1). Il controllo dell'INAIL fra codice fiscale e comune di nascita vuole il comune nelle tabelle: le banche dati d'esempio (prove, dimostrazione, `banche-dati:importa -- --esempio`) aggiungono una serie a sé, «inail-comuni-immaginari», con X001–X999 e il codice ISTAT 999 seguito dal numero. In uno studio vero non c'è. Le prove del certificato usano solo codici fiscali su comuni immaginari e, per i pazienti, telefoni con il prefisso 000, che nessun numero vero ha.
- **Esportazione**: certificati, file e righe dei file (formato alla versione 2).
- **Rilascio 0.11.0**: non tocca i moduli del CDA2 e del Gateway; l'impronta resta.
- **Non fatto**: l'invio dal programma con il servizio dei gestionali (D319, con il simulatore); il certificato di malattia professionale (Mod. 5 SS bis) e il Mod. 500 per gli infortuni domestici, che vengono dopo; i certificati di infortunio nell'importazione da altri programmi.
- **Non provato**: il file caricato sul sito vero dell'INAIL (serve il medico con le sue credenziali: è la prova da fare al collaudo); `sync/` sul sito vero dell'INAIL, che blocca questo ambiente; l'importazione delle tabelle vere nel database (provate con il lettore del programma, fuori dal repository).

**D319 · Certificato di infortunio inviato dal programma: il servizio dell'INAIL per i programmi dei medici, con un simulatore.** Seguito di D318, richiesta di Simone dell'1/12/2026 («per fare ciò che fanno i competitor»). Il servizio è «CMI-CertificatoMedicoInfortunioGest» dell'INAIL, con l'autenticazione del medico tramite il Sistema TS (convenzione MEF–INAIL). Le fonti, verificate il 2/12/2026 sul catalogo delle API dell'INAIL, sono in `docs/provenienze.md` («Certificati medici dell'INAIL»): specifiche `IRest_Gest_v1.1` (13/05/2026), allegato tecnico 6.9 della convenzione, codifica degli errori v1.5, descrittore OpenAPI 1.0 del servizio. Descrittore e codifica sono copiati senza modifiche in `packages/integrations/inail-ufficiale/`, con le impronte. Nel catalogo di produzione, letto lo stesso giorno, il servizio dei gestionali non c'è (c'è in collaudo); in produzione c'è quello per le strutture.

- **La catena** (allegato tecnico 6.9, «Accesso tramite gestionale»): con utente, password e PIN del Sistema TS del medico il programma chiede un ID-SESSIONE con contesto «INAIL» e applicazione «CERT-MED», che il Sistema TS manda per email al medico e che vale dieci minuti; con l'ID-SESSIONE, una volta sola, il «Token TS» con il codice fiscale e i profili del medico; con il Token TS il voucher dell'INAIL, che dura un'ora e vale per più certificati; per ogni certificato il voucher, il client_id, la chiave dell'API e il JWT di tracciamento AGID (chi invia, da dove, il profilo scelto, un identificativo per certificato); alla fine la revoca del voucher. È un ID-SESSIONE diverso dal codice di sessione delle ricette: un codice sbagliato non tocca quello.
- **La sessione resta in memoria**: voucher e Token TS stanno solo nella memoria del servizio, mai nel database, nel registro o nelle risposte; se il servizio riparte, il medico riapre la sessione. Il profilo (regione, ASL, struttura, posizione convenzionata o no) lo sceglie il medico fra quelli del Token TS; con un profilo solo, si sceglie da sé. L'utente del tracciamento è il codice fiscale con cui il medico è entrato: se nel frattempo il profilo del medico cambia, l'INAIL rifiuta il certificato perché il medico non è chi invia. I nomi delle regioni si mostrano come li porta il token; il programma non ha una tabella delle regioni (regola 9).
- **Il messaggio** dalle specifiche: date gg/mm/aaaa, ora e minuti separati, i sì/no di testo come SI e NO, quattro sì/no veri (assenza di prognosi, prognosi riservata, riscontro diagnostico, autopsia giudiziaria), i testi facoltativi senza valore omessi. Una prova lo confronta con il descrittore ufficiale: ogni campo esiste, con il suo tipo. Il contenuto è quello del file XML: valgono gli stessi controlli di D318, ripetuti prima dell'invio.
- **Gli esiti**: accettato, con il protocollo, l'identificativo dell'INAIL, la sede competente e gli eventuali avvisi; rifiutato, con i codici dell'INAIL in chiaro (tipologia, soggetto, campo, messaggio della codifica ufficiale; una prova confronta le tabelle del programma con il file), e il medico corregge e rimanda; rete assente o nessuna risposta in tempo (30 secondi per difetto), e si riprova; voucher scaduto o sessione chiusa dall'INAIL, e la sessione si riapre. Ogni chiamata resta fra gli invii del certificato (`work_injury_submission`, migrazione 0075), con il messaggio e il tracciamento, senza credenziali; non si cambia e non si cancella.
- **Invio rimasto senza risposta**: come per le ricette e i certificati di malattia (D233), dopo 15 minuti il medico segna il protocollo, se il certificato è arrivato, o «Non è arrivato all'INAIL», e lo rimanda. Prima dei 15 minuti l'esito non si segna.
- **Risposta persa**: senza risposta in tempo il certificato può essere arrivato all'INAIL. Il medico lo rimanda, o segna il protocollo se lo vede sul sito dell'INAIL. Se era arrivato, il nuovo invio torna «Certificato duplicato» (codifica v1.5, E0001300039): la pagina dice che l'INAIL ce l'ha già e il medico segna il protocollo. Dopo un rifiuto vero, o con la rete assente, il protocollo non si segna.
- **Il file resta**: l'«Invio tramite file» di D318 non cambia; si usa senza sessione, o quando il servizio non c'è. Un certificato nel file si riapre per mandarlo dal programma.
- **La pagina**: nella cartella, sopra i certificati, «Invio dal programma all'INAIL» con il codice, la sessione e il profilo; sul certificato «Invia all'INAIL», l'esito, gli errori e gli avvisi dell'INAIL con il codice, e per l'invio rimasto senza risposta il protocollo da segnare o «Non è arrivato all'INAIL». Nel simulatore il codice torna anche alla pagina, come nell'ambiente di prova del Sistema TS; in produzione arriva solo per email.
- **Il tracciamento**: i campi della tabella dell'allegato (iss, iat, nbf, exp, sub e userID con il codice fiscale, jti, hostname, l'indirizzo di chi invia, roleselected, operation, aud). Le fonti non dicono quanto vale: il programma lo fa scadere cinque minuti dopo l'emissione, perché serve a un solo invio e si usa subito. Il campo «loa» (livello di autenticazione, nell'esempio «spid») c'è solo nella tabella dell'allegato, non nel descrittore né nell'esempio di chiamata: non si manda, finché l'INAIL non dice il valore per chi entra con il Sistema TS. Scadenza e «loa» si verificano al collaudo con l'INAIL.
- **Che cosa serve per il servizio vero**: l'adesione di SCRIPT al servizio, con il client_id del gestionale, la chiave dell'API, il client id per il Sistema TS e la chiave con cui firmare il tracciamento (l'allegato ammette anche di cifrarlo con la chiave pubblica dell'INAIL). Sono segreti e non stanno nel repository; il programma non chiama l'INAIL (regola 7). Nel descrittore la chiave dell'API è «INAIL- API-KEY», con uno spazio che un'intestazione HTTP non può avere: il programma usa «INAIL-API-KEY», come l'esempio dell'allegato; il nome giusto e i tre nomi diversi con cui gli esempi scrivono l'indirizzo di chi invia nel tracciamento si verificano al collaudo con l'INAIL.
- **Chi**: solo i medici; la sessione è di ogni medico; un medico manda solo i suoi certificati. Il registro degli accessi ha la sessione (codice chiesto, aperta, chiusa) e ogni invio con l'esito e i codici.
- **Rilascio 0.12.0**: non tocca i moduli del CDA2 e del Gateway; l'impronta resta.
- **Non provato**: il servizio vero dell'INAIL e il Sistema TS (servono l'adesione di SCRIPT e un medico con le sue credenziali: prova del collaudo); la firma del tracciamento, la sua scadenza e il campo «loa».

**D320 · Certificato medico di malattia professionale all'INAIL: la scheda per il servizio online, l'elenco dell'art. 139, la denuncia all'ASL e all'Ispettorato.** Seguito di D318 e D319, nell'ordine del 2/12/2026 (certificati INAIL, poi il Mod. 500). Come per l'infortunio, il medico che presta la prima assistenza manda il certificato all'INAIL solo per via telematica e contestualmente alla compilazione (art. 53 del DPR 1124/1965, come modificato dall'art. 21, c. 1, lett. b, del d.lgs. 151/2015). Il servizio è nazionale: tutto nel nucleo. Le fonti, verificate il 2/12/2026 con la regola di Simone sui file che servono, sono in `docs/provenienze.md` («Certificati medici dell'INAIL»); il resto in `docs/infortuni.md`.

- **Come arriva all'INAIL**: per la malattia professionale l'INAIL non ha l'invio tramite file: c'è il servizio online «Certificati di malattia professionale» (manuale utente V1.1 dell'08/11/2016, l'ultimo pubblicato) e, per i programmi, il servizio dei gestionali «CMP-CertificatiMediciMalattiaProfessionaleGest», di cui nel catalogo c'è solo il descrittore 1.0, senza specifiche, tabelle e codifica degli errori (chieste all'INAIL). Il programma prepara la **scheda per il servizio online**, in PDF, con i dati nell'ordine delle pagine del servizio (§ 4.1–4.5) e con in testa che cosa manca; il medico compila il servizio con le sue credenziali e segna nella cartella il numero che l'INAIL gli dà. L'invio dal programma viene quando l'INAIL manda le specifiche di CMP Gest, come D319; la regola 7 resta.
- **Contenuto** dal Mod. 5 SS bis (aggiornato al 10/10/2014) e dal manuale: tipo (primo, continuativo, definitivo, riammissione in temporanea), data e comune del rilascio, lavoratore come per l'infortunio (stessi campi e stessi controlli, anche con le tabelle dell'INAIL), anamnesi lavorativa (attività in corso, assicurato dipendente, autonomo o altro, ultimo datore con periodo, sede, settore, sotto-settore e mansione, luogo di lavoro abituale, datore dell'attività che ha causato la malattia se diverso, attività presso un'altra azienda, rischio con la sua lista, fino a sei attività precedenti), da una a dieci malattie dello stesso rischio (dall'elenco con lista, codice e ICD-10, o fuori dall'elenco, con la data della prima diagnosi), prognosi, data di abbandono del lavoro, morte e autopsia, anamnesi patologica remota e prossima, postumi, invalidità riconosciute, esame obiettivo, accertamenti, terapia, invalidità permanente presunta, ricovero, osservazioni. Il medico è «Medico di famiglia» (nota 4 del modulo). Il sotto-settore si scrive per esteso (nota 3); le 62 voci della nota non diventano un elenco del programma.
- **Controlli** dalle regole del manuale (§ 4.3.1: con la morte la prognosi non si indica; l'autopsia solo con la data della morte; con la prognosi o la prognosi riservata la data di abbandono del lavoro è obbligatoria; con la prognosi le date dell'inabilità) e del modulo, più le forme (codice dell'elenco «lista.gruppo.agente.», lista coerente con il codice, ICD-10, date, mesi delle attività precedenti). Il manuale dice che i campi sono obbligatori «dove non esplicitamente indicato»: il programma chiede quelli che il modulo e il manuale nominano, senza lunghezze, che il servizio non pubblica (un limite di 2000 caratteri contro i testi incollati per errore). Sono controlli di forma: nessuna valutazione clinica (regola 3). Il numero dell'INAIL si registra anche se un controllo del programma resta aperto: il servizio dell'INAIL è quello che decide, e la scheda dice che cosa mancava.
- **L'elenco dell'art. 139 come banca dati**: l'allegato del DM 15 novembre 2023 (Gazzetta n. 10 del 13/01/2024), l'ultimo aggiornamento dell'elenco (nessun decreto successivo il 2/12/2026), trascritto dalla griglia delle tabelle del PDF e confrontato con una seconda lettura e, dove il testo è anomalo, con le pagine viste come immagine: 380 righe, nessuna correzione. Dove la Gazzetta non stampa il codice (I.1.26 tre righe, I.1.27 sette, I.1.52, I.6.15) il codice si compone da lista, gruppo e numero dell'agente, e la riga lo dice; i codici stampati male (senza il punto finale, «1.6.30») si scrivono nella forma regolare con lo stampato accanto; sotto l'agente 42 della lista II, gruppo 6, restano II.6.43. e I.6.14. come stampati, con la nota. Come le altre trascrizioni entra in uso quando una persona l'ha controllata (A8): in produzione fino ad allora lista e codice si scrivono a mano, con la casella «Nell'elenco dell'art. 139» sulla malattia (senza, la denuncia dell'art. 139 non risulterebbe dovuta: trovato rileggendo la pagina prima della pull request); nella dimostrazione c'è la copia «da controllare». Tipo di banca dati «malattie_professionali», tabella con le due protezioni (migrazione 0076), ricerca per parole, codice identificativo o ICD-10 (un codice ICD-10 trova anche le righe con un intervallo che lo contiene). Il manuale del 2016 dice che il servizio online usa l'elenco del DM 11/12/2009 e il modulo chiede il «codice identificativo d.m. 11.12.2009 e s.m.i.»: il programma usa l'elenco in vigore; quale elenco usino oggi le tabelle dell'INAIL lo diranno quelle di CMP Gest.
- **La denuncia dell'art. 139**: con l'invio telematico il certificato vale come denuncia ai fini del Registro nazionale delle malattie causate dal lavoro, per le malattie dell'elenco (art. 21, c. 3, d.lgs. 151/2015); «nulla è innovato» sull'obbligo del medico di mandarla all'ASL e all'Ispettorato del lavoro (circolare INAIL n. 10 del 21/03/2016, § 6). Il servizio online la dà da scaricare dopo l'invio (modello 92 bis, manuale § 4.6). Il programma la tiene come passo a sé: con una malattia dell'elenco, dopo il numero dell'INAIL, il medico registra il giorno e a chi l'ha mandata; finché manca, è in Oggi.
- **Termine**: le 24 del giorno dopo la prima assistenza, come per l'infortunio (circolari INAIL n. 10/2016 e n. 25/2022); il giorno della prima assistenza è quello del rilascio. In Oggi le bozze del medico, con l'avviso all'ultimo giorno o dopo.
- **Stati**: bozza, inviato (con il numero dell'INAIL: poi non si modifica, come sul servizio, § 4.5.3), scartato con il motivo. Dall'inviato il continuativo, il definitivo o la riammissione in temporanea, con i dati di prima e la prognosi nuova, legati al primo.
- **Chi**: contiene la diagnosi, quindi solo i medici (`certificate.sign_send`), con il registro degli accessi per lettura, bozza, modifica, controllo, scheda, numero, scarto e denuncia. È del medico che lo scrive: gli altri medici dell'archivio lo leggono e ne stampano la scheda, non lo cambiano.
- **Dal codice dell'infortunio**: i controlli del lavoratore, del medico e delle tabelle dell'INAIL, la proposta del lavoratore e del comune dello studio dalla cartella e i pezzi della pagina sono condivisi, senza cambiare l'infortunio (le prove di D318 e D319 restano uguali).
- **Esportazione**: la tabella `occupational_disease_certificate`, anche i certificati scartati.
- **Rilascio 0.13.0**: non tocca i moduli del CDA2 e del Gateway; l'impronta resta.
- **Non fatto**: l'invio dal programma con CMP Gest (servono specifiche, tabelle e codifica degli errori dell'INAIL); gli allegati PDF del servizio (fino a 1 MB); il modulo per il consenso del lavoratore e le copie in PDF, che dà il servizio dopo l'invio; i certificati di malattia professionale nell'importazione da altri programmi.
- **Non provato**: il servizio online vero dell'INAIL (serve il medico con le sue credenziali: prova del collaudo); la trascrizione controllata da una persona.

**D321 · Mod. 500 – Medico dell'INAIL fra i «Modelli»: si stampa sul PDF ufficiale del modulo, compilato dal programma.** Ultimo pezzo del gruppo dei certificati INAIL nell'ordine del 2/12/2026 (D318, D319, D320, poi il Mod. 500 per gli infortuni domestici). Il modulo è nazionale: nel nucleo. Le fonti, verificate il 2/12/2026 con la regola di Simone sui file che servono, sono in `docs/provenienze.md` («Mod. 500 – Medico dell'INAIL»); il resto in `docs/infortuni.md`.

- **Quale modulo**: il Mod. 500 – Medico della pagina della modulistica dell'INAIL «Domanda di erogazione della rendita per infortuni in ambito domestico» (aggiornamento: 11 febbraio 2021), «Modulo aggiornato all'11/02/2021», scaricato due volte il 2/12/2026 con la stessa impronta. È anche l'allegato 4 della circolare INAIL n. 6 dell'11/02/2021, ma quello della circolare non ha i campi da compilare ed è più vecchio (il file della modulistica è stato modificato il 2/3/2021): fra i due cambia solo la scrittura (Apc e APC, Cap e CAP, la data della firma GG/MM/AA e GG/MM/AAAA). Si usa quello che l'INAIL pubblica oggi fra i moduli.
- **Si stampa sul PDF dell'INAIL, non si riscrive**: la circolare dice che va usata la modulistica allegata, «compilata in ogni sua parte sia dall'assicurato che dal medico certificatore, ognuno per quanto di propria competenza». Il PDF è nel repository (`apps/api/modelli/moduli/`), con l'impronta in `SHA256SUMS` e nel modello; un file diverso ferma l'avvio. Il programma scrive i testi nei campi del modulo e segna le caselle con l'aspetto «segnato» che il modulo stesso prevede; poi i campi diventano parte della pagina e il PDF non resta compilabile. Gli oggetti del file non si cancellano: la struttura del PDF li cita ancora, e cancellandoli il file risulterebbe rovinato. Il modulo ha un difetto: la scelta della prestazione e il «SI/NO» degli esiti pregressi sono lo stesso gruppo di pulsanti, che il PDF lascia scegliere una volta sola; il programma segna ogni casella da sé e il problema non c'è.
- **Testi nei campi**: Helvetica, il carattere standard del PDF, a 10 punti, o a 9, 8 o 7 se il testo non entra. Un testo lungo va a capo nella riga dopo del modulo, come sulla carta (tre righe per l'esame obiettivo, per i postumi, per la valutazione e per le invalidità); il numero di caratteri di ogni campo del PDF si rispetta. Se il testo non entra, il programma lo dice prima del rilascio, con la parola del modulo. Le date si scrivono GG/MM/AA, come le formatta il modulo nei suoi campi (azioni di formato «dd/mm/yy»).
- **Che cosa scrive il medico**: sede INAIL (facoltativa), prestazione (una tantum, rendita diretta, assegno per l'assistenza personale continuativa), data dell'infortunio, data e struttura della prima visita, data della guarigione clinica, esame obiettivo e diagnosi, postumi, valutazione medico legale, esiti pregressi e invalidità riconosciute con i loro «quali», menomazione dell'allegato 3 del DPR 1124/1965 con le varianti a) e b). I «quali» si vedono e valgono solo con «SI»; la menomazione è facoltativa e obbligatoria con l'assegno. Le date: la prima visita non prima dell'infortunio, la guarigione non prima della prima visita, nessuna dopo il rilascio. Sono controlli di forma: il programma non dice quale prestazione spetta (regola 3).
- **Che cosa viene dalla cartella**: cognome, nome, luogo e data di nascita, provincia di nascita (dalla banca dati dei comuni, come nel certificato INPS; senza, resta vuota), comune, provincia, via, numero civico e CAP di residenza, codice fiscale, telefono ed email. Cellulare e PEC la cartella non li ha: restano da scrivere a mano (la PEC è facoltativa). Se mancano dati che il modulo chiede (la residenza, il CAP, il codice fiscale), il programma lo dice prima del rilascio. Nel riquadro del timbro il testo del timbro dell'impaginazione del medico, se c'è; altrimenti resta vuoto, per il timbro a mano o il codice dell'ASL o regionale (nota 3 del modulo). La data è quella del rilascio; il luogo il modulo non lo chiede, e la pagina non lo domanda. La firma è a mano.
- **Il motore dei modelli**, per questo e per i moduli di altri enti: un modello ufficiale può avere un modulo dell'ente (file, impronta, campi del PDF per ogni testo, caselle per ogni scelta) al posto del testo; i campi possono valere solo con una scelta o essere obbligatori con una scelta; le date possono avere «non prima di» e «non dopo il rilascio»; segnaposto nuovi del paziente (provincia di nascita, le parti della residenza, telefono, email) e del medico (testo del timbro). Una prova controlla che il PDF abbia tutti i campi e le caselle del modello.
- **Il certificato rilasciato** conserva il modulo compilato (file, impronta, testo e carattere di ogni campo, caselle segnate; migrazione 0078): la ristampa è uguale, anche se poi cambia il modo di impaginare. La protezione del database ora copre anche le parti della struttura comune (D158), che la protezione della migrazione 0015 non copriva. Annullato, il PDF ha «ANNULLATO» di traverso su ogni pagina e, in alto sulla prima, la data e il motivo. Quando l'INAIL pubblicherà un modulo nuovo, il file nuovo si aggiunge accanto al vecchio: i certificati già rilasciati si ristampano sul loro.
- **Esportazione**: la colonna `official_form` di `template_certificate`.
- **Rilascio 0.14.0**: non tocca i moduli del CDA2 e del Gateway; l'impronta resta.
- **Non provato**: la domanda vera all'INAIL con il modulo stampato; la stampa su una stampante dello studio (collaudo).

**D322 · Importazione del Profilo Sanitario Sintetico in CDA2: il Profilo si legge come il file di un altro programma, con la mappatura proposta e gli stessi controlli dell'inserimento a mano.** Lacuna del nucleo C8 (F3.3 della qualificazione lombarda, `docs/lombardia.md`), nell'ordine del 2/12/2026, dopo i certificati INAIL. Il formato è nazionale (guida HL7 Italia v1.5 e schematron del Ministero, D281): tutto nel nucleo. Il resto in `docs/importazione.md`.

- **Che cosa si legge**: un Profilo in CDA2 (un file XML) o un archivio ZIP di Profili, uno o più per paziente: «per un assistito e per tutti». Il tipo si riconosce dal contenuto, non dal nome: uno ZIP con le parti di un foglio di calcolo resta un foglio di calcolo; un XML che non è il CDA2 di un Profilo (codice LOINC 60591-5) si respinge con il motivo; in un archivio i file che non sono Profili si contano e si saltano, senza scriverne i nomi, che possono contenere quelli dei pazienti.
- **Il documento non è fidato**: lo legge un lettore XML del programma, senza DOCTYPE (quindi senza entità definite dal file), solo in UTF-8, con al più 100 livelli, 300.000 nodi e 8 MiB per documento; l'archivio ha al più 256 MiB dichiarati, e valgono i limiti degli altri file (righe, valori, tempo). Messaggi e note non riportano valori del file.
- **Dove vanno i dati**: il Profilo diventa un file con un foglio per destinazione e la mappatura già proposta: pazienti, esenzioni, problemi e diagnosi, allergie e reazioni avverse, anamnesi (familiare; gravidanze e parto con i numeri della storia ostetrica), stili di vita, capacità motoria, parametri, vaccinazioni, esami di laboratorio, terapie, protesi impianti e ausili, interventi e procedure, visite e ricoveri. Le sezioni si riconoscono dal codice LOINC. Il medico guarda la mappatura, la cambia se vuole, prova senza scrivere e importa, come per ogni file (tappa 15, D173). Le righe passano gli stessi controlli dell'inserimento a mano, compresi i dizionari del Ministero per la CND, il tipo di visita e il LOINC e il catalogo delle procedure ICD-9-CM; quelle che non passano si scartano con il motivo (per esempio un'esenzione senza la data d'inizio, che il programma non ricostruisce) e il resto si scrive.
- **Tipo di terapia e confezioni per ricetta** non sono nel Profilo e la scheda della terapia li vuole: li sceglie il medico nella mappatura, uguali per tutte le terapie del file. Il file lo dice in testa.
- **Che cosa non si importa**, con il conteggio nelle note: le dichiarazioni di assenza («nessuna allergia nota»); dose e frequenza codificate (si importa il testo della posologia: una dose letta male è un rischio); gravità e reazioni senza un campo in cartella; codici AIC e ATC dei vaccini (il nome sì); i giudizi sui valori degli esami (alto, basso); l'età al decesso dei familiari; i parametri e le valutazioni funzionali che la cartella non ha fra quelli del Profilo; il codice di un problema in un'altra classificazione (il testo sì); il piano di cura, la donazione degli organi e le reti di patologia, che non sono fra le destinazioni dell'importazione; sezioni e voci di forma sconosciuta.
- **Testi, date e identificativi**: il testo di una voce è quello del rimando alla parte leggibile, se si risolve (gli esempi del Ministero hanno rimandi segnaposto che non si risolvono), altrimenti quello scritto nella voce o la descrizione del codice. La data è quella della voce; se manca, quella del documento, e la nota lo conta. L'identificativo della voce nel documento (radice ed estensione) diventa l'identificativo d'origine, se nel documento è unico: lo stesso Profilo importato due volte non aggiunge niente, le righe risultano «già presenti». Con più Profili dello stesso paziente l'anagrafica viene dal più recente (per data e ora del documento, con il suo fuso: due programmi possono scriverle con fusi diversi), le voci da tutti, e quelle con lo stesso identificativo una volta sola, dal più recente.
- **Gravidanze e parto**: i numeri della storia ostetrica (codici LOINC della guida) vanno con la nota a cui il documento li lega con il rimando («X-1» è un numero della nota «X»); se la nota non c'è, i numeri stanno in una riga loro, con l'identificativo del primo. Mai uniti per la sola data: con due note dello stesso giorno, i numeri finirebbero sulla nota sbagliata.
- **Il Profilo del programma**: perché dal rimando si ritrovi il testo giusto, nella tabella leggibile la nota di un'allergia, la posologia di una terapia, il valore di uno stile di vita e il motivo di una visita o di un ricovero hanno ora un loro ID, e la voce rimanda a quello (guida HL7 Italia, `text` e `originalText` delle voci). Cambia `cda.ts`, quindi l'impronta dei moduli del Gateway (D305). La fase 1 in locale, rifatta il 2/12/2026, dà lo stesso esito: 22 casi, 20 come atteso.
- **Pazienti di prova**: fuori dalla produzione si importano solo codici fiscali inventati (D170), e i Profili d'esempio del Ministero si respingono. Il controllo sui tre Profili del Ministero è stato fatto in locale, fuori dal repository, con un codice fiscale inventato al posto di quello del documento: tutte le sezioni lette, 49 righe su 49 passano i controlli della scheda.
- **L'esportazione completa** (D173) porta ora all'importazione anche protesi, interventi, visite e ricoveri, il codice LOINC degli esami e i numeri della storia ostetrica, con le tre destinazioni nuove. Il legame di un intervento con la sua visita o il suo ricovero e il codice AIC del vaccino restano nell'esportazione e non si reimportano: la nota lo dice.
- **Chi**: come ogni importazione, il titolare dell'archivio (`data.import`); il programma tiene del file nome, dimensione e impronta, non il contenuto.
- **Rilascio 0.15.0**: impronta dei moduli del Gateway nuova; il rilascio non è equivalente a uno accreditato (nessuno lo è ancora).
- **Non fatto**: un archivio con il CDA2 del Profilo di tutti gli assistiti. L'esportazione completa porta già i Profili validati con il loro CDA2 (`pss_document`); un CDA2 per ogni paziente, anche senza un Profilo preparato e firmato dal medico, sarebbe un documento clinico che nessuno ha firmato: domanda per la fermata. Il Profilo dentro il PDF firmato del Fascicolo, con il CDA2 allegato, non si legge: si importa il CDA2.
- **Non provato**: Profili scritti da altri programmi, oltre ai tre d'esempio del Ministero; il DC-CDA2-PSS#02 della Lombardia, che non è pubblico.

**D323 · I testi che arrivano a chi lavora non citano le decisioni del progetto né i percorsi del programma, anche quando vengono dai pacchetti: riquadro «Pacchetto regionale», stampa, importazione, fonti delle regole.** Visto rifacendo le schermate dell'1/12/2026 (D311): il riquadro «Pacchetto regionale» dei dati dello studio mostrava codici delle decisioni e percorsi del codice («(D300)», «`integrations/`»), contro D239 (C13). La prova di D239 guardava solo `apps/web/src` e `apps/api/src`; quei testi venivano dal manifesto del pacchetto (D292). Cercandoli in tutti i pacchetti ne sono usciti altri.

- **Il manifesto della regione**: il testo di ogni parte (`what`) è quello che lo studio legge. Dice gli atti e i servizi con le parole della regione (per esempio «Tabelle RAO della cardiologia e della gastroenterologia (D.D. 973/2019 e 259/2019)»), senza codici delle decisioni e senza percorsi. Le note per chi sviluppa, con le decisioni e le cartelle, stanno nei commenti del manifesto, parte per parte. Lo controlla una prova del nucleo delle regioni, per ogni pacchetto e per le varianti delle ASL.
- **Gli altri testi dei pacchetti che arrivano nella pagina**: le descrizioni dei tipi di stampa (`printing.ts`: promemoria, PDF del Sistema TS, certificati dei modelli, foglio della terapia, informative), la destinazione dell'oscuramento nell'importazione, la nota del rapporto delle banche dati sulle visite («voci riconosciute come visite dalla descrizione»), la descrizione dell'impronta dei moduli del Gateway. I codici restano nei commenti accanto.
- **Le fonti delle regole**: il titolo di una fonte è quello che il medico legge come «Fonte» nei controlli della ricetta, e undici titoli nazionali e due del Piemonte citavano le decisioni («Scelta di Simone del 19/11/2026 (D181) …»). Le regole sono dati a versioni e le versioni di prima sono storia: una ricetta tiene la versione con cui è stata controllata, quindi non si cambiano. Si aggiunge la versione 2026-12-02.1, nazionale e del Piemonte, in vigore dal 2/12/2026, con le stesse regole: titoli senza codici e decisioni accanto, in un campo nuovo delle fonti (`decisions`), che `docs/regole.md` mostra fra parentesi. La data è quella del giorno, non del giorno dopo: così le prove che usano la data di oggi girano già con la versione nuova, e niente cambia a mezzanotte (D203). Una prova controlla che dalle versioni del 2/12/2026 nessun titolo citi le decisioni, che le decisioni tolte dai titoli siano tutte accanto, una per una, e che il resto delle regole e delle aggiunte del Piemonte sia quello della 2026-11-26.1.
- **La prova estesa**: la prova di D239 guarda anche le cartelle `src` dei pacchetti (dominio, regole, banche dati, integrazioni, nucleo delle regioni) e le cartelle dei pacchetti delle regioni, e trova un codice anche fuori dalle parentesi («(D197–D200)», «(D.D. 973/2019, D285)», «la regola di D152»), lasciando stare le determine («D.D. 710/2026»). Restano fuori prove, dati e commenti: le note delle trascrizioni e la provenienza dei valori delle regole (`valuesSource`) non arrivano nella pagina.
- **Rilascio 0.15.1**: una correzione. L'impronta dei moduli del Gateway non cambia: la descrizione dell'impronta non entra nel calcolo.
- **Domanda per la fermata**: le fonti delle regole scelte o chieste da Simone dicono «Scelta di Simone del …» o «Richiesta di Simone del …» (R6, R11, R13, R18–R25 e, per il Piemonte, R1): il medico le legge. Restano così, o diventano per esempio «Scelta del produttore del programma, …»?

**D324 · Le procedure scritte di SCRIPT in bozza (NF4.4, NF4.10–NF4.14), e nel programma quello che serve perché valgano: prova di ripristino, controllo del database ripristinato, inventario dei componenti, controllo delle vulnerabilità, registro tecnico senza dati dei pazienti, certificati di malattia da inviare in Oggi.** Il confronto con la qualificazione della Lombardia (`docs/lombardia.md`, punto 8) chiede procedure scritte del fornitore per emergenze, vulnerabilità, salvataggi, malware, incidenti e inventario dei componenti. Valgono per ogni studio: i requisiti chiedono salvataggi cifrati con prova di ripristino, registro degli accessi e un fornitore responsabile del trattamento. Scrivendole, ogni passo che dipende dal programma si è controllato sul codice; dove il programma non lo faceva, si è fatto nel programma, con le prove.

- **Le bozze**: sei procedure in `docs/procedure/`, con un indice: emergenze, vulnerabilità e aggiornamenti, salvataggio e ripristino, malware e ransomware, incidenti di sicurezza, inventario dei componenti. Ognuna dice che cosa fa già il programma, con il file o la prova che lo controlla, e che cosa deve decidere o fare SCRIPT. Dove serve una scelta di SCRIPT, di chi ospita il servizio o dello studio (persone, recapiti, tempi, custodia delle chiavi) c'è «da completare»: nessun valore messo al suo posto. Le norme sono lette sulla fonte: il Regolamento (UE) 2016/679 nel testo italiano di EUR-Lex, il 2/12/2026 (articoli 4, 28, 33 e 34); il 3/12/2026 i passi citati sono confrontati con il testo consolidato con le rettifiche, e sono uguali (`docs/provenienze.md`). Non sono una consulenza legale: i requisiti chiedono la revisione di professionisti prima dell'uso con pazienti reali. Diventano procedure quando SCRIPT le completa, le approva e le data.
- **Prova di ripristino automatica** (`apps/api/test/prova-ripristino.test.ts`), a ogni giro delle prove: un database con i dati dimostrativi si salva con `pg_dump` in formato «custom» e si ripristina con `pg_restore` in un database vuoto, con i comandi della procedura. Il ripristinato ha gli stessi dati (l'impronta di ogni tabella, dalle sue righe), le protezioni accese e la catena del registro degli accessi integra, che continua con le righe nuove; un valore cambiato, con le stesse righe, cambia l'impronta della sua tabella. Su GitHub `pg_dump` e `pg_restore` sono quelli dell'immagine del lavoro, e un passo ne scrive la versione.
- **Controllo del database ripristinato** (`pnpm --filter @mmg/api ripristino:verifica`, con `-- --tabelle` anche l'impronta di ogni tabella): in sola lettura, su un'istantanea, legge le migrazioni (da applicare, sconosciute, cambiate), la catena del registro degli accessi, le protezioni confrontate con quelle di un database nuovo (`apps/api/src/backup/expected-protections.json`: mancanti, in più, spente) e i segreti del secondo fattore e le credenziali dei servizi, aperti con la chiave. Esce con 1 e l'elenco dei problemi. Con le migrazioni di un altro rilascio le protezioni non si confrontano: prima le migrazioni. Dopo una migrazione che cambia le protezioni, `pnpm --filter @mmg/api ripristino:protezioni` riscrive il file, e la prova lo chiede.
- **Inventario dei componenti** (`docs/procedure/inventario-componenti.cdx.json`, `pnpm --filter @mmg/brand inventario:componenti`): CycloneDX 1.7, fatto con la libreria ufficiale di CycloneDX dalle dipendenze di produzione come le installa pnpm e dal lockfile. 89 componenti con purl, impronta SHA-512 e licenza, il grafo delle dipendenze e le 18 dipendenze dirette dell'applicazione, con la versione del rilascio. È riproducibile, senza numero di serie né data: una prova lo rigenera e lo confronta, lo valida sullo schema (identico a quello pubblicato da CycloneDX, verificato il 2/12/2026 e di nuovo il 3/12/2026, con le impronte degli schemi fissate) e controlla le dipendenze dirette e il grafo.
- **Controllo delle vulnerabilità** (`.github/workflows/vulnerabilita.yml`): `pnpm audit` a ogni invio, a ogni pull request verso `main`, ogni lunedì alle 05:17 UTC e a mano; si ferma con qualsiasi avviso. Due avvisi trovati il 2/12/2026, tutti e due in strumenti di sviluppo, chiusi con un override ciascuno: cross-spawn sotto ESLint (GHSA-ghv9-86vm-4v8m, versione 7.1.2) ed esbuild sotto drizzle-kit (GHSA-67mh-4wv8-2f99, versione 0.25.12). Il registro degli avvisi sta nella procedura.
- **Registro tecnico del servizio senza dati dei pazienti** (`apps/api/src/logging.ts`). Il servizio scriveva le righe di Fastify per difetto, con l'indirizzo intero di ogni richiesta: la ricerca dei pazienti ci passa il testo cercato (nome, codice fiscale, telefono), e i percorsi hanno gli identificativi dei pazienti. Ora delle richieste si scrivono metodo, rotta («/api/pazienti/:id»), indirizzo di chi chiede e codice della risposta; degli errori tipo, codici, nomi dello schema e righe del codice, con le cause. Il messaggio si scrive solo dove si sa che non ha valori: la query di Drizzle senza i parametri, e il messaggio di PostgreSQL, con il valore citato tolto per i dati non validi (classe 22); il dettaglio di PostgreSQL mai. Una richiesta rifiutata prima della rotta (corpo che non è JSON o troppo grande) è un errore di chi chiede, con il suo codice e senza riga d'errore; una richiesta senza rotta non scrive il suo indirizzo. Gli errori dell'aggiornamento delle banche dati si scrivono nello stesso modo. Una prova controlla anche che i messaggi dei trigger nelle migrazioni siano testi fissi o stati.
- **Un errore senza risposta del servizio si vede sempre** (giro 737 su `main`, con Firefox): in 22 punti dell'interfaccia un errore che non veniva dal servizio (rete assente, servizio fermo, risposta che non si legge) si scartava, e la pagina restava com'era, senza messaggio. Ora diventa «Servizio non raggiungibile» (`asApiError`). Una prova cerca il modo di prima in tutta l'interfaccia, e due lo provano nella pagina di accesso e in «Ripeti» della cartella. La prova della dimostrazione che era caduta scrive che cosa vede quando scade il tempo. La causa della caduta 737 non è confermata: tre giri con Firefox in locale sono verdi.
- **Certificati di malattia da inviare all'INPS, in Oggi.** La procedura delle emergenze chiede di ritrovare, dopo un guasto, tutto quello che non è arrivato agli enti. Per le ricette e per i certificati di infortunio c'era un elenco in Oggi; i certificati di malattia rimasti in errore o «in invio» si vedevano solo nella cartella. Ora Oggi ha il contatore e l'elenco: in errore, o «in invio» da più di 15 minuti (la soglia delle ricette senza risposta, la stessa costante del dominio), con il nome che porta alla cartella. Solo a chi firma e invia i certificati, per gli archivi dove può farlo: la segreteria e l'amministratore non lo vedono. Nella dimostrazione un certificato resta «in invio» da 20 minuti prima dell'avvio.
- **Che cosa manca nel programma**, visto scrivendo le procedure, da fare in un blocco suo:
  - **privilegi separati nel database**: il servizio usa un solo utente, proprietario delle tabelle, che può spegnere o togliere i trigger che proteggono registro e storico. Il controllo dopo un ripristino trova le protezioni spente o tolte, e la catena rotta dopo una modifica, ma non le impedisce. Servono un utente per le migrazioni e uno per il servizio, da preparare con chi ospita il servizio;
  - **cambio della chiave dei segreti**: nessun comando cifra di nuovo segreti e credenziali con una chiave nuova; oggi cambiarla vuol dire rifare il secondo fattore e reinserire le credenziali;
  - **ricetta bianca e presidi senza sistema**: il programma dà i dati da stampare, non il modulo cartaceo conforme;
  - **dopo un ripristino**: il programma può ridare un NRE di un lotto o l'identificativo progressivo del certificato di infortunio già usati nelle ore perse, e non ha più le ricette rosse stampate in quelle ore, quindi non le manda in DPCM. Come evitarlo: da completare con gli enti.
- **Da verificare sulle fonti**: il certificato di malattia cartaceo quando il sistema non risponde. Il decreto letto non lo prevede; le circolari dell'INPS si leggono con il ripasso delle fonti. Chiuso dalla D325: la guida e le FAQ dell'INPS lo prevedono, e ora c'è.
- **Domande per la fermata**: l'impronta dei moduli del Gateway copre i loro file, non le librerie che usano (`@xmldom/xmldom`, `pdf-lib`, `xmllint-wasm`, `xpath`, `zod`). Un aggiornamento di una di queste rende il rilascio non equivalente, o basta rifare la fase 1 in locale e confrontare? Il registro tecnico tiene gli indirizzi di chi chiede, che sono dati degli utenti: per quanto si tengono, e chi li legge?
- **Sabotaggi**: rifatti tutti prima della pull request (registro in `docs/avanzamento.md`). Due hanno trovato prove che non vedevano il guasto, ora corrette: l'impronta delle tabelle calcolata su un testo fisso passava la prova di ripristino, perché fra i due database cambiava solo il numero delle righe (ora la prova cambia anche un valore); il lettore del lockfile con l'ultima variante «peer» che vince passava il campione (ora il campione ha anche l'obbligatorio prima del facoltativo).
- **Rilascio 0.16.0**: funzioni nuove (l'elenco in Oggi, il controllo del ripristino, l'inventario). Non tocca i moduli del Gateway.
- **Non provato**: le procedure sui salvataggi veri (il servizio non è in produzione); il giro del lunedì del controllo delle vulnerabilità (finora solo i giri degli invii); il registro tecnico su un server vero, con le righe raccolte da chi ospita.

**D325 · Certificati di malattia dell'INPS con le fonti ripassate: copia e attestato sul fac-simile del 2012, SMS con il solo protocollo, avvisi nel modulo, certificato su carta quando la trasmissione non è possibile.** Primo gruppo del ripasso delle fonti chiesto da Simone il 2/12/2026 («sui files che servono non ammetto dubbi»). Ogni documento si è scaricato dalla fonte ufficiale e confrontato con quello che il programma usava: indirizzi, byte e impronte in `docs/provenienze.md`, «Certificati di malattia dell'INPS»; che cosa ne viene, in `docs/certificati.md`.

- **Che cosa era vecchio**:
  - il progetto citava il disciplinare del DM 26/2/2010, sostituito da quello del DM 18/4/2012 (GU n. 128 del 4/6/2012);
  - la guida dell'INPS del 2024 è sostituita da quella aggiornata a settembre 2026;
  - le specifiche tecniche del Sistema TS 3.2 del 17/09/2013 restano le ultime.
- **Copia e attestato sul fac-simile del 2012** (allegati A e B), con voci e ordine del fac-simile:
  - PUC e data della visita, ruolo del medico, codici della regione e dell'ASL del medico, codice della struttura (vuoto per il medico di famiglia), giornata lavorata e pronto soccorso;
  - niente luogo, che il fac-simile del 2012 non ha: D106 superata;
  - D108 resta: l'allegato B del 2012 ha gli stessi dati del lavoratore.
- **Codici della regione e dell'ASL**: la regione dello studio e l'ASL del medico, con i controlli 221–223 dell'INPS ripetuti prima dell'invio.
- **SMS con il solo numero di protocollo (PUC)**: il disciplinare del 2012 (4.2) non ha più l'SMS con i dati dell'attestato; l'email porta copia e attestato.
- **Nel modulo, accanto ai campi**:
  - il ruolo del medico, SSN per difetto;
  - l'avviso sul giorno prima della visita (circolare n. 92/2026). È un avviso, non un controllo: la data la dichiara il lavoratore e il riconoscimento lo decide l'INPS;
  - gli aiuti su evento traumatico (articolo 42 della legge 183/2010) e agevolazioni (la causa di servizio solo per alcune categorie di dipendenti pubblici, guida e FAQ).
- **Certificato su carta** (guida dell'INPS, passo 3, e FAQ), solo «nell'ipotesi eccezionale in cui il medico non ha potuto redigere il certificato telematico», con i dati obbligatori dell'articolo 8 del DPCM 26/3/2008. Il DPCM la carta non la prevede: il suo articolo 8 vuole la copia su carta del certificato telematico. Le scelte:
  - **quando**: solo dopo un invio non riuscito per la trasmissione (INPS non raggiungibile, credenziali rifiutate). Dopo un invio senza risposta, solo quando il medico ha chiesto all'INPS e ha segnato che non è arrivato: potrebbe esserci, e la carta farebbe un doppione. Mai dopo uno scarto per i dati, che si correggono, e mai da una bozza, che si prova prima a inviare;
  - **gli stessi controlli dell'invio**: su carta valgono gli stessi dati;
  - **il motivo** lo scrive il medico; la pagina propone l'errore dell'ultimo invio, e lo ripropone se l'errore cambia con la scheda aperta;
  - **due stampe**, il certificato per l'INPS e l'attestato per il datore di lavoro. Intestazione, timbro, luogo e descrizione del codice si fissano al rilascio, come i dati della copia telematica all'invio. Il motivo va solo sul certificato per l'INPS; l'attestato non ha la diagnosi. Le agevolazioni si attestano per esteso, come chiedono le FAQ. Firma e timbro stanno sulla pagina dei dati quando ci stanno. Le istruzioni per il lavoratore, con la loro fonte, sono su ogni stampa, tutte sulla stessa pagina, e nella pagina del programma;
  - **dopo**, il certificato non si trasmette più: per le FAQ si corregge solo su carta. La rettifica su carta fa un certificato su carta nuovo, solo per anticipare la fine, entro la fine della prognosi, come la rettifica telematica. L'annullamento è solo nel programma, nel termine dell'annullamento telematico: all'INPS non era arrivato. La continuazione si fa come per un certificato inviato;
  - **consegna solo su carta**, firmata e timbrata: niente email né SMS;
  - **nel database** lo stato `paper` (migrazione 0079) e quando, chi e perché (migrazione 0080), con un vincolo che li vuole tutti e tre. Sono due migrazioni perché un valore nuovo di un tipo enumerato non si usa nella transazione che lo aggiunge. Nell'esportazione, senza cambiare la versione.
- **Circolare n. 65/2026**: per le prestazioni ambulatoriali complesse la reperibilità può essere all'indirizzo della struttura; il modulo ha già la reperibilità diversa dalla residenza, quindi non cambia niente.
- **Non costruito**: per i dipendenti pubblici, il DM 206/2017 (citato dalla guida) lascia a un altro medico un certificato che rettifica la prognosi, se chi l'ha redatto è assente o impedito. Da verificare con le specifiche del Sistema TS e con l'adattatore vero.
- **Rilascio 0.17.0**: funzioni nuove. Non tocca i moduli del Gateway.

**D326 · Fonti dell'AIFA ripassate: liste di classe A e H del 31/7/2026 e anagrafica del 3/12/2026 nella dimostrazione, note AIFA abolite dette alla ricetta (R26) e pagina delle note osservata ogni notte, nomi dei file senza le cifre attaccate alla data.** Secondo gruppo del ripasso delle fonti chiesto da Simone il 2/12/2026 («sui files che servono non ammetto dubbi»). La pagina «Liste dei farmaci» si è letta in tutte le sezioni; i file si sono scaricati da qui e con un giro vero di `sync/`, e confrontati con le nostre copie per data, dimensione e impronta: `docs/provenienze.md`, «Fonti dell'AIFA»; che cosa ne viene, in `docs/banche-dati.md`, «Ripasso delle fonti dell'AIFA».

- **Che cosa era vecchio**:
  - le liste di classe A e H del 30/6/2026: sulla pagina ci sono quelle del 31/7/2026;
  - l'anagrafica delle confezioni del 20/11/2026: si aggiorna ogni giorno, quella del 3/12/2026 è più nuova;
  - l'elenco dei farmaci carenti del 17/11/2026: sulla pagina c'è quello aggiornato all'1/12/2026.
- **Uguali**, con la stessa impronta: la lista di trasparenza, i registri attivi del 19/11/2026 e l'elenco DPC del Piemonte del 9/7/2026, ancora l'ultimo.
- **Le mappature** valgono per i file nuovi: stesse intestazioni (nella lista di classe A cambia solo la data nel nome della colonna della trasparenza, che non si importa), forme di AIC, ATC e prezzi controllate su tutte le righe. Il giro vero di `sync/` e l'importazione in un database di prova sono andati come atteso; le note delle mappature lo dicono con i numeri.
- **Dimostrazione** con le liste del 31/7/2026 e l'anagrafica del 3/12/2026, intere e senza cambiare un byte. Il nome dei file delle liste porta la data: la dimostrazione collega i file nuovi al posto degli estratti del sito d'esempio, che restano del 30/6/2026 perché servono solo alle prove. Le confezioni delle terapie dimostrative non cambiano: la prova le rilegge dai file nuovi con la stessa regola.
- **Note AIFA**:
  - la fonte è la pagina «Elenco Note AIFA»: 41 note, 30 in vigore e 11 segnate «abolita»; per ogni nota abolita si è letto l'atto che la abolisce (tabella in `docs/provenienze.md`);
  - **R26**, nella versione 2026-12-03.1 delle regole: quando la nota della riga, scritta dal medico o venuta dalla banca dati, è abolita o non è nell'elenco, il programma lo dice e non ferma la ricetta. Solo informazione perché gli elenchi sono una copia con la data della lettura, e la nota della banca dati può venire da un file più vecchio dell'elenco: decide il medico (regola 3, controllo formale). La nota si confronta senza «Nota», senza spazi e senza zeri davanti («Nota 01» è la nota 1); più note nello stesso campo si controllano una per una;
  - gli elenchi cambiano con una versione nuova delle regole. Perché non restino indietro, `sync/` osserva la pagina ogni notte (fonte `aifa_elenco_note`): una nota nuova, un titolo che cambia (una nota che diventa «abolita») o un collegamento che sparisce diventano «da verificare», una volta;
  - le note dell'elenco DPC del Piemonte sono tutte in vigore;
  - l'AIFA non pubblica un elenco aperto delle note per confezione: la nota della banca dati viene dall'elenco DPC della regione, perché le liste di classe non hanno la colonna. Le note per AIC restano alla banca dati dei farmaci con licenza (`docs/avanzamento.md`, «Che cosa resta aperto», punto 5).
- **`sync/`, fonti osservate**: oltre ai collegamenti nuovi, «osserva» segnala i titoli cambiati e, solo dove la fonte lo chiede (`segnala_spariti`), i collegamenti usciti dalla pagina e quelli tornati. Per l'elenco delle note sì; per un bollettino no, perché perde gli atti vecchi ogni giorno.
- **`sync/`, nomi stabili**: togliendo la data dal nome, il programma toglieva anche le cifre attaccate prima: «elenco-farmaci-MR-l648_25.11.2026» diventava «…-l6». Ora una data comincia dove prima non c'è una cifra, in `sync/` e nella lettura delle intestazioni del programma, che è la stessa (una prova confronta le due). Fra tutti i file scaricati e quelli del sito d'esempio cambia solo quel nome; il programma non è in produzione, quindi non c'è un nome vecchio da spostare.
- **Le liste che il programma non importa** (malattie rare, legge 648/1996, farmaci orfani, classe C(nn), uso compassionevole, registri chiusi, strutture dei registri, sostanze attive, principi attivi delle confezioni, codici ATC, liste per nome commerciale): `sync/` le scarica e le conserva, ma oggi nessuna regola e nessuna pagina le usa. Si aggiungono con un tipo di banca dati e una mappatura nuovi, controllati sul file vero, quando una funzione ne ha bisogno. Il documento dice che cosa contiene ognuna, letto nel file, senza dedurne regole.
- **Requisiti**: `docs/requisiti.md` (revisione 45) dice che la lista di classe A e H in vigore è quella del 30/06/2026 e che l'elenco dei carenti è del 17/11/2026. È una copia e non si cambia: da aggiornare nella versione viva, se Simone vuole.
- **Rilascio 0.18.0**: funzioni nuove (R26, fonti osservate). Non tocca i moduli del Gateway.

**D327 · Branche e cicli sulla legge letta: R25 rivista, R27 per le branche diverse su ricette distinte, R28 per i tre cicli di medicina fisica e riabilitazione, R29 fino a sei per le condizioni del decreto del 1998.** Terzo gruppo del ripasso delle fonti chiesto da Simone il 2/12/2026, i LEA. R25 (D276) veniva dalla legenda dell'allegato 4 del DPCM LEA, che cita la «legge n. 8 del 1990» senza il testo. La pagina del Ministero «Assistenza specialistica ambulatoriale», aggiornata all'1/10/2026, cita invece le leggi n. 724/1994 e n. 449/1997. Il 3/12/2026 si è letto su Normattiva l'art. 1, comma 3, del decreto-legge n. 382/1989, convertito dalla legge n. 8/1990, nel testo in vigore dall'1/1/1998: lo ha sostituito la legge n. 449/1997 (art. 35, comma 1), e prima la legge n. 724/1994 (art. 2). Sono le stesse leggi della pagina del Ministero. Il comma dice tre cose, non una.

- **Branche diverse su ricette distinte**: **R27**, che blocca.
- **Al più otto prestazioni della stessa branca**: **R25**, che blocca, come prima; ora con la legge come prima fonte.
- **Fanno eccezione le prestazioni di medicina fisica e riabilitazione che recano l'indicazione del ciclo**: al più tre cicli per ricetta, «fatte salve» le patologie di un decreto del Ministro della sanità.
  - Il decreto è quello del 20/10/1998 (Gazzetta Ufficiale, serie generale, n. 3 del 5/1/1999). Dà fino a sei cicli per ricetta per cinque condizioni, le lettere a)–e), nei primi trenta o sessanta giorni dalla prima prescrizione del trattamento.
  - **R28** ferma la ricetta oltre i tre cicli; **R29**, da quattro a sei, chiede al medico la condizione come motivo.

Come il programma legge le parole della legge:

- **I cicli**. La legge richiama il DM 22/7/1996 «e successive modificazioni». Il DPCM 12/1/2017 lo ha abrogato (art. 64), e il suo allegato 4 ne ha preso il posto. Le specifiche del Sistema TS dell'8/7/2026 (pp. 42–43) chiamano cicliche le prestazioni con le sedute della branca 12, medicina fisica e riabilitativa, anche se stanno pure in un'altra branca.
  - Il programma conta come cicli le voci del catalogo in uso segnate a ciclo che hanno la branca di medicina fisica e riabilitazione. Ogni riga è un ciclo (R10 vuole quantità 1), e una riga con quantità 2 conta due cicli.
  - Le sedute di un'altra branca (per esempio la dialisi) non sono cicli di medicina fisica: si ripetono con la quantità e contano fra le otto, come dicono le specifiche.
- **Le visite «Altre»**. La legenda dell'allegato 4 dice che le visite per le quali non è indicata la branca stanno nella categoria «altre», si prescrivono con le prestazioni complementari e appartengono alla loro branca.
  - Per il programma una visita «Altre» va con qualunque branca (R27) e conta nella branca delle altre righe (R25).
  - Nel catalogo del Piemonte tre voci stanno in «Altre» e in un'altra branca (99.93.6, 93.01.5, 93044.0): contano come visite «Altre».
- **Le voci in più branche**. Una voce che il catalogo mette in più branche va con ognuna delle sue: la ricetta va divisa solo se nessuna branca è comune a tutte le righe. È anche il caso del ciclo in medicina fisica e in ortopedia con una prestazione di ortopedia, che le specifiche del Sistema TS ammettono.
  - R25 conta nella branca comune. Con branche diverse conta per branca le sole righe di una branca, così il medico vede dove le prestazioni sono troppe.
- **I cicli fuori dalle otto**: la legge li mette fra le eccezioni, e R25 non li conta. Se le otto dovessero comprenderli, il programma sarebbe più largo della legge, mai più stretto.
- **Le scelte sono prudenti**: con queste letture il programma non ferma una ricetta che è regolare in uno dei modi possibili di leggere la legenda.
- **I nomi delle branche** sono quelli dell'allegato 4 («Altre», «Medicina fisica e riabilitazione»), negli elenchi delle regole. Si confrontano senza maiuscole e spazi in più, perché il catalogo della regione scrive «Medicina Fisica E Riabilitazione».
- **Il decreto del 1998 vale «fino all'emanazione dei percorsi diagnostici e terapeutici»** della legge n. 662/1996 (art. 1, comma 28).
  - Nella Gazzetta Ufficiale è nel testo originario; Normattiva non lo ha. Il 3/12/2026 non si è trovato un atto che lo sostituisca.
  - Per questo da quattro a sei cicli il programma non ferma la ricetta, ma chiede il motivo: il medico scrive la condizione (la lettera del decreto), e il motivo resta registrato con la ricetta. Oltre sei la ricetta si ferma.
  - La conferma che il decreto si applica ancora è fra le verifiche della Dr.ssa Rocca (`docs/avanzamento.md`, «Che cosa resta aperto»).
  - Il programma non conosce la condizione del paziente e non ne propone una (regola 3): dice che cosa chiede il decreto e chiede.
- **Versione 2026-12-03.2 delle regole**, in vigore dal 3/12/2026. Le ricette di prima restano controllabili con le regole di allora: R25 senza le visite «Altre» e senza le voci in più branche, nessuna R27, R28 o R29.
- **Rilascio 0.19.0**: funzioni nuove (R27, R28, R29; nell'importazione delle banche dati più file d'origine per una trascrizione e i documenti letti senza dati; in `sync/` la fonte dei LEA). Nessuna migrazione. Non tocca i moduli del Gateway.

Con le regole, nello stesso pezzo, i file dei LEA legati alla pagina del Ministero (`docs/banche-dati.md`, «Ripasso delle fonti dei LEA»):

- **Ripasso**: i PDF da cui vengono le trascrizioni sono uguali, per dimensione e impronta, a quelli della pagina «Il DPCM e gli allegati», aggiornata all'1/10/2026. L'allegato 4 ora è un PDF solo, con lo stesso testo delle cinque parti trascritte. Nuovo solo il testo del DPCM aggiornato, che non cambia il programma. Le trascrizioni non cambiano.
- **La pagina è una fonte di `sync/`** (`salute_lea_allegati`): il testo aggiornato, i tredici allegati del Ministero e i cinque della Gazzetta del 2017 che la pagina prende da trovanorme, diciannove PDF. Con `verifica_sempre`: il primo giro registra i file; dopo, un file nuovo o cambiato resta da verificare, con la versione in uso invariata, finché una persona non lo accetta. Perché: un allegato cambia con un decreto, e solo una persona può dire se la trascrizione vale ancora.
- **Ogni scheda dice da quale PDF viene**: fonte, chiave e impronta del PDF della pagina. Una trascrizione fatta da più PDF li elenca tutti: il primo nei campi di sempre, gli altri in `altre_origini`, che vale solo con il primo. È il caso delle note del nomenclatore, dagli allegati 4 e 4D.
  - L'importazione controlla ogni file d'origine come il primo: se uno non è nello stato di `sync/`, la trascrizione non entra; se uno è cambiato, è superata.
  - La versione importata ricorda l'impronta del primo, come prima; gli altri si controllano a ogni importazione. Così non serve una migrazione.
- **Prima l'origine, poi il controllo**: l'importazione guarda se ogni PDF d'origine è quello trascritto prima di controllare la trascrizione. Prima era il contrario: la trascrizione di un PDF cambiato che non passava il controllo risultava non valida, senza dire che il PDF era cambiato e andava riletto.
- **PDF letti e senza dati per il programma**: dieci PDF della pagina non hanno dati da importare (testo aggiornato, allegati 1, 4B, 4C, 4RAD, 5, 6A, 6B, 11 e 12). Si dichiarano in `letti-senza-dati.json`, nella cartella delle trascrizioni, con l'impronta del PDF letto, il motivo, chi l'ha letto e quando.
  - Finché l'impronta è quella letta, l'importazione li riporta come letti, con il motivo, e non chiede niente: è solo informazione, non un avviso. Senza l'elenco chiedeva a ogni giro la trascrizione di dieci PDF che non ne hanno bisogno, e un avviso che c'è sempre non si legge più.
  - Se il PDF cambia, torna a chiedere la trascrizione, con «va riletto».
  - Lo stesso documento due volte nell'elenco, in due elenchi o insieme a una trascrizione rende non valide quelle dichiarazioni: non si saprebbe quale lettura conta.
  - I testi del documento e del motivo si leggono nel rapporto dell'importazione, nella pagina dell'amministrazione: niente codici delle decisioni né percorsi, e una prova lo controlla.
- **Restano da trascrivere** gli allegati 4A (densitometria ossea, a cui rimanda la nota 29 del nomenclatore), 9 (malattie per le cure termali, con il codice ICD-9-CM) e 10 (prestazioni per la gravidanza): l'importazione continua a chiederne la trascrizione (`docs/avanzamento.md`, «Fonti dei LEA»).
- **Al primo giro vero**: il sito del Ministero risponde 403 a questo ambiente. Se bloccasse anche il computer che fa l'aggiornamento, la fonte sarebbe in errore e le schede dei LEA non entrerebbero («PDF d'origine non trovato»); le versioni già importate restano in uso. Da confermare al primo giro.

**D328 · Catalogo ed esenzioni ripassati: il Bollettino del Piemonte letto dal numero corrente, R1 con il termine nazionale di 180 giorni per la specialistica, R17 con le sue basi di legge, le tariffe del catalogo confrontate prestazione per prestazione.** Quarto gruppo del ripasso delle fonti chiesto da Simone il 2/12/2026 («sui files che servono non ammetto dubbi»). Le fonti sono in `docs/provenienze.md`, «Fonti del catalogo e delle esenzioni»; il confronto delle tariffe in `docs/catalogo-regionale.md`, «Tariffe confrontate con i decreti nazionali».

- **Il Bollettino del Piemonte in `sync/`**:
  - `piemonte_catalogo` punta alla pagina dell'atto della D.D. 710 nel Bollettino n. 44, che porta a un solo PDF: lo stesso, per impronta, scaricato il 3/12/2026.
  - `piemonte_bur_osserva` legge l'indice del numero corrente e segue la sezione degli atti e i supplementi, dove escono le delibere della Giunta. Riconosce un atto dal titolo, perché nell'indice il suo indirizzo passa a un altro atto a ogni numero.
  - Le 32 parole sono provate sugli indici veri di 14 numeri dal 2020 al 2026, dove ritrovano i 12 atti del Piemonte usati dal programma, e sul n. 48 del 3/12/2026. «prescrizione d» sta al posto di «prescrizion», che trovava solo atti senza rapporto con il programma. Non scarica nulla: segnala gli atti da leggere.
  - A gennaio, finché non esce il primo numero dell'anno, legge il numero corrente dell'anno prima. Le pagine senza codifica dichiarata si leggono in Windows-1252, come le scrive il sito.
  - L'elenco regionale delle esenzioni e delle prestazioni esce dal giro e passa fra i non scaricabili: l'ultimo pubblicato (D.D. 1167/2022, aggiornato dalla D.D. 1452/2023) è precedente al nomenclatore in vigore, e dal 2024 la Regione rimanda all'allegato 8 del DPCM LEA (D.G.R. 3-8294/2024, punto 6).
- **R1, versione nazionale 2026-12-03.3 e del Piemonte 2026-12-03.1**:
  - Il DM 7/8/2026 (art. 5, comma 4) dà alla ricetta specialistica una validità di 180 giorni al massimo. È il termine nazionale, per ogni accesso, quando la regione non ne dà uno suo.
  - Il Piemonte dà 60 giorni per il primo accesso e 180 per gli altri (D.G.R. 40-3255, punto 4, e D.D. 710, punto 4; prima la D.G.R. 3-8294/2024, punto 5): stanno dentro il termine nazionale. Un pacchetto regionale che lo superasse non passa la prova.
  - Senza termine nazionale né della regione restano i 30 giorni di prima, tranne che sulla ricetta bianca. Il promemoria usa gli stessi giorni della regola.
- **R17, le basi di legge**: la ricetta in esenzione non porta prestazioni non esenti (DM 329/1999, art. 3, comma 2; DM 279/2001, art. 7, comma 2, per le malattie rare); le prestazioni di ogni malattia cronica sono quelle dell'allegato 8 (DPCM 12/1/2017, art. 53). Il Piemonte aggiunge solo la sua delibera (D.G.R. 3-8294/2024, punto 6). Quando l'esenzione non ha l'elenco delle prestazioni, la regola lo dice e non controlla: per le malattie rare l'elenco non c'è, perché il DM 279/2001 (art. 6, comma 1) parla di prestazioni efficaci e appropriate per la malattia, senza elencarle.
- **Le tariffe del catalogo**:
  - La trascrizione è uguale ai PDF ufficiali scaricati il 3/12/2026, tariffa per tariffa. La tariffa di 92.2C.5, rimasta in dubbio il 25/11, è 11.261,50 in tutti gli atti (punto 6 di «Che cosa controllare» chiuso).
  - Il confronto con le tariffe nazionali va fatto per prestazione, non per numero di codice: il DM sulle tariffe usa i codici di prima del DM 3/8/2026, che ne cambia 18 (tabella B3), il catalogo quelli nuovi.
  - Quindici voci di quattro prime visite (odontostomatologica, oncologica, otorinolaringoiatrica, pneumologica) hanno la tariffa che il DM scrive accanto allo stesso numero di codice, che nel DM è un'altra visita. Gli atti della Regione non danno una ragione.
  - Manca una sola prestazione dell'allegato 4 aggiornato, la RM 88.91.U con l'anestesia per i pazienti non collaboranti. Le 55 eliminate dal DM 3/8/2026 escono dal catalogo con la D.D. 710.
  - **Scelta**: il programma continua a mostrare la tariffa del catalogo, come tariffa indicativa e a titolo informativo. È il dato della regione e il programma non calcola il ticket; cambiarla sarebbe correggere un atto della Regione. Le differenze e la prestazione che manca sono una domanda per la fermata: se e come segnalarle alla Regione (`docs/avanzamento.md`).
- **Rinviato a dopo il ripasso**, nell'elenco delle funzioni emerse (`docs/avanzamento.md`): gli allegati 4A, 9 e 10 dei LEA; la terza parte dell'allegato 8 per R17 (visita di controllo senza codice, «limitatamente a…», condizioni senza elenco), senza fermare le ricette giuste; R17 per le malattie rare; le schede del catalogo legate ai loro PDF, come quelle dei LEA; la fonte d'esempio delle esenzioni e delle prestazioni nella fonte dei LEA; R1 sulla ricetta dei presidi, la cui fonte del termine di 30 giorni è da leggere; la colonna «LEA N / LEA R» del catalogo, se servirà per le esenzioni.
- **Rilascio 0.20.0**: funzioni nuove (R1 con il termine nazionale, R17 con il messaggio dell'esenzione senza elenco, il Bollettino osservato da `sync/`). Nessuna migrazione. Non tocca i moduli del Gateway.

**D329 · I file si scaricano solo se serve (3/12/2026)**

- Domanda di Simone del 3/12/2026: «Perché scarichi cose che già abbiamo?». Risposta: «Solo se serve».
- Prima si guarda `docs/provenienze.md`. Un atto pubblicato (Gazzetta Ufficiale, Bollettino) già confrontato con la fonte ufficiale non si riscarica: si cercano solo gli atti nuovi che lo cambiano, e `sync/` li segnala ogni notte.
- Per i file che l'ente aggiorna (liste AIFA, anagrafiche, pagine del Ministero) si guardano prima data e dimensione sulla pagina ufficiale; si scarica solo se cambiano o se la nostra copia non viene dalla fonte ufficiale.
- Niente controlli ripetuti a intervalli, come la Gazzetta guardata ogni pochi minuti il 3/12/2026.
- La regola è in `CLAUDE.md`, con quella sui file che servono.

**D330 · Diagnosi ICD-9-CM e ICD-10-IM ripassate sulla fonte ufficiale (3/12/2026)**

- Quinto gruppo del ripasso delle fonti (regola del 2/12/2026). Pagina del Ministero «Il manuale ICD9CM» letta il 3/12/2026 (aggiornata il 07/01/2025). È l'indirizzo che `sync/` controlla ogni notte (`salute_icd9cm`): ora la fonte è segnata come verificata.
- **Manuale**: il PDF del manuale intero sulla pagina del Ministero è identico, byte per byte, alla copia dell'Università di Padova da cui viene l'estrazione (11.710.245 byte, stessa impronta). Come integrazione la pagina elenca solo il DM 28/10/2020, che abbiamo già; le ricerche sulla Gazzetta e sul sito del Ministero non hanno trovato altri atti che cambino la classificazione. Il DM 7/9/2023 sul Fascicolo prevede ICD-9-CM; dal 1/1/2027 il DM 23/10/2025 la sostituisce con ICD-10-IM.
- **Tabella sintetica dei codici** (ODS sulla stessa pagina, salvato il 16/11/2022): codice e titolo di 16.212 diagnosi, senza le aggiunte COVID-19. Confrontata con la trascrizione:
  - E978 «Esecuzione legale» c'è nella tabella e non nel PDF. **Scelta**: si aggiunge, con l'origine «dalla tabella del Ministero».
  - In 4 titoli l'estrazione aveva attaccato il primo termine incluso (093.22, 112.2, 140.6, 362.07): ora il termine è fra i termini inclusi, come nel PDF. Rileggendo i titoli è emerso anche 952.12, stampato con «Traumatismo del» ripetuto: corretto come 952.02 e 952.17.
  - Le altre differenze vengono dalla tabella: refusi, caratteri rovinati, spazi, trattini persi, titoli tagliati, termini inclusi attaccati. Nelle righe che abbiamo corretto la tabella ripete l'errore del PDF. **Scelta**: dove la tabella e il manuale non coincidono vale il manuale, adottato con il decreto; si corregge solo con una prova, come sempre (D186).
  - I 395 codici composti dalle legende: la tabella li scrive senza la virgola e senza «di», e per le cause esterne dei trasporti con parole diverse dalle legende stampate. **Scelta**: restano le parole delle legende stampate.
- La tabella non entra nel repository, perché le condizioni d'uso non sono scritte: è registrata con l'impronta in `docs/provenienze.md`. Lo ZIP in CSV della stessa pagina non si scarica da qui (il sito risponde con una pagina di verifica). Non serve: ogni differenza è decisa sul manuale.
- **ICD-10-IM**: pagine e file letti e registrati l'1/12/2026 (D311), con la data della pagina (13/02/2026). A due giorni di distanza non si rileggono (D329); `sync/` controlla la pagina ogni notte (`salute_nsis_class`).
- **Rilascio 0.20.1**: correzione di dati. Nessuna migrazione. Non tocca i moduli del Gateway.
- Il catalogo resta da controllare dalla Dr.ssa Rocca (`docs/icd9cm.md`, «Che cosa controllare»).

**D331 · Fonti del Sistema TS ripassate sulla fonte ufficiale (3/12/2026)**

- Sesto gruppo del ripasso delle fonti (regola del 2/12/2026). Lette le pagine del portale del Sistema TS per il prescrittore: documenti, specifiche tecniche e normativa della ricetta dematerializzata, dell'invio telematico e della ricetta non a carico del SSN; autenticazione a due fattori, scadenze regionali e PNGLA; la pagina per Ministero, Regioni e ASL. Ogni documento che il programma usa è confrontato con la nostra copia; l'elenco è in `docs/provenienze.md`.
- **Specifiche di stampa del promemoria**: la versione in vigore è del 05/12/2024, il programma citava quella del 28/02/2024. Il testo italiano è identico, confrontato riga per riga; cambiano la tabella delle revisioni e le traduzioni in tedesco per la Provincia di Bolzano, che il programma non stampa. **Scelta**: codice, prove, testi della stampa e documenti citano la versione del 05/12/2024; il promemoria non cambia.
- **Specifiche della prescrizione**: la versione in vigore è dell'08/07/2026. Cambia solo il paragrafo sul riferimento in ricetta al piano terapeutico AIFA: dal 9/7/2026 il protocollo dei piani delle note 97 e 99 non si mette più (Determinazioni AIFA 821/2026 e 822/2026), un piano interrotto rende il protocollo non valido, gli avvisi sulle note AIFA sono solo informativi. Il programma non manda il protocollo del piano. Le parti che il programma cita (pagine 28, 40–42 e 44; numero di ricetta ai paragrafi 5 e 5.1, pagine 56 e 57) sono identiche. **Scelta**: si cita la versione dell'08/07/2026; regole nella versione 2026-12-03.4, in cui cambiano solo le fonti di R10 e R18. Nessun controllo cambia.
- **Kit per lo sviluppo**: quello del 02/12/2026 sostituisce quello del 28/04/2026. I file del prescrittore (WSDL, XSD ed esempi) sono identici; cambiano solo i servizi dell'erogatore e il progetto di prova SoapUI. Niente da cambiare.
- **Ricetta bianca e secondo fattore**: il disciplinare tecnico della ricetta bianca (allegato al DM 1/12/2022), i DM 30/12/2020, 1/12/2022 e 8/6/2023 e il decreto del 27/2/2025 erano citati dal codice ma non registrati. Ora sono in `docs/provenienze.md` con l'impronta. I punti citati sono quelli dei testi: NRBE di 12 caratteri (paragrafo 2.4), accesso ai servizi (2.3), `numRipetibilita` e `validitaFarm`, «l'unico promemoria», email e SMS (art. 3 del DM 30/12/2020), secondo fattore per la ricetta bianca e per quella a carico del SSN. La circolare del 2020 per i medici SASN è letta e non usata.
- Il catalogo regionale delle prestazioni e l'elenco delle prestazioni da escludere non sono sulle pagine lette: si ripassano con le specifiche regionali, nel gruppo successivo.
- **Rilascio 0.20.2**: correzione delle fonti citate. Nessuna migrazione. Non tocca i moduli del Gateway.

**D332 · Specifiche regionali ripassate sulla fonte ufficiale (3/12/2026).** Settimo gruppo del ripasso delle fonti (regola del 2/12/2026; D329, «Solo se serve»).

- **Elenchi letti**: per AURA e per il SIRPED i documenti per gli operatori del portale della Regione, letti dai dati che la pagina carica (68 e 27 documenti); per il Fascicolo regionale la pagina «Fascicolo sanitario elettronico» dei servizi online della Regione (63 documenti); per il Sistema TS la pagina dei documenti per Ministero della Salute, Regioni e ASL. Indirizzi in `docs/provenienze.md`.
- **Esito**: per le cartelle dei medici le versioni pubblicate sono quelle che il programma usa, e ogni file ha la dimensione della nostra copia: FSE-PSS-SRS-01 V09 (aggiornamento del 06/05/2026), LCCE--SRS-01 V13 (15/04/2026), linee guida del rollout V05 e del documento clinico elettronico V18 (06/10/2026), FSE-INT-SRS-01 V02, istruzioni, piano e report dell'autocertificazione; per il SIRPED l'ultimo documento è REL-STC-01 del 23/09/2026; per AURA nessun documento dopo il 25/11/2026; il catalogo regionale delle prestazioni del 25/10/2024 e le prestazioni da escludere del 15/11/2023.
- **Altri documenti delle stesse pagine**: quelli per i sistemi delle aziende sanitarie, le farmacie, i PACS e il teleconsulto, e i nomenclatori che le Regioni mandano al Sistema TS, non servono al programma. I cinque documenti del Registro unico dei ricettari si leggono con l'archivio dei ricettari, dopo le risposte del CSI.
- **Niente da cambiare**: nessun documento nuovo; codice, regole e testi restano come sono; nessun rilascio.
- **Gazzetta Ufficiale n. 282 del 3/12/2026**: alle 12:01 non era ancora nell'elenco degli ultimi 30 giorni (l'ultimo era il n. 281 del 2/12). Si legge una volta con il gruppo successivo, SIAP e RAO.

**D333 · SIAP e RAO ripassati sulla fonte ufficiale (3/12/2026).** Ottavo gruppo del ripasso delle fonti (regola del 2/12/2026; D329, «Solo se serve»).

- **Pagine e indici letti**: la pagina di AGENAS del manuale RAO; la pagina regionale della normativa sui tempi di attesa, con tutti i suoi documenti; la pagina «Assistenza territoriale» dei flussi informativi regionali, sui servizi online della Regione; gli indici del Bollettino del Piemonte del 2025 e del 2026, fino al n. 48 del 3/12/2026, atto per atto. Indirizzi in `docs/provenienze.md`.
- **RAO**: il manuale di AGENAS è il file che abbiamo (stessa impronta) e le due determine del 2019 restano le tabelle del Piemonte. Gli atti regionali più nuovi (piano operativo del 2023, D.G.R. 16-7729/2023, 28-238/2024 e 9-2154/2026, linee di indirizzo del dicembre 2023) chiedono alle aziende di controllare l'appropriatezza con il modello RAO: nessuna tabella nuova. La «Guida alla lettura» è identica alla nostra copia.
- **SIAP**: l'unico atto nuovo è la D.D. 779/2026, che rimodula il piano del CSI: amministrativa. Il disciplinare che la Regione pubblica è la prima versione, con lo stesso testo di quella della D.D. 570/2025; la pagina di Sistema Piemonte non c'è più (404). Le specifiche AP26_003 del CSI sono quelle registrate.
- **Ministero della Salute**: le pagine da qui rispondono 403. Simone le ha guardate: c'è un solo file, del 2020, le specifiche del flusso della distribuzione diretta e per conto (pubblicazione n. 2884), che non riguarda la cartella; registrato, non usato. Le nostre copie restano le più recenti, le specifiche funzionali del SIAP v1.3 (aprile 2026) e il piano 2026-2028 (GU n. 195 del 24/8/2026), e Simone ha chiesto di non perdere altro tempo («Evitiamo di perdere altro tempo se i file sono i più recenti»).
- **Bollettino**: gli atti che aggiornano i flussi regionali hanno un titolo generico («Sistema regionale dei flussi informativi sanitari - Adeguamento dei flussi informativi…»), e il primo giro, con le sole parole del SIAP, aveva perso la D.D. 570/2025. Gli indici si sono riletti con parole più larghe: oltre agli atti registrati, niente sul SIAP o sulle RAO.
- **Niente da cambiare**: codice, regole, tabelle e testi restano come sono; nessun rilascio.
- **Gazzetta Ufficiale n. 282 del 3/12/2026**: alle 13:10 non era ancora nell'elenco degli ultimi 30 giorni (l'ultimo era il n. 281). Si legge con il gruppo successivo.
- **Per il gruppo successivo** (modelli, ASL e PPIP), atti trovati negli indici: D.G.R. 23-2480/2026 (AIR del 13/1/2026, proroga di quello della D.G.R. 40-936/2025, e AIR dell'8/4/2026, che attua l'ACN); D.G.R. 29-2371/2026 (tavolo trattante dell'ACN adottato il 15/1/2026); D.G.R. 30-3336/2026 (giudizio al TAR del Lazio sull'intesa del 26/6/2026 per la medicina generale); D.D. 579/2026 (vaccinazioni del PNPV dei medici di medicina generale, con il modulo di consenso); D.D. 659/2025 (AFT).

**D334 · Gli ultimi gruppi del ripasso in due pull request (3/12/2026).** Simone ha chiesto se non avessimo già visto gran parte di ciò che resta. Le funzioni sono fatte; il ripasso controlla solo che i file che usano siano all'ultima versione (D329). Le fonti dei gruppi rimasti sono state lette per lo più fra il 25/11 e il 3/12/2026; solo «modelli, ASL e PPIP» ha atti nuovi (D333).

- **Scelta di Simone, con il pulsante**: due pull request invece di cinque. La prima per «modelli, ASL e PPIP»; la seconda per Fascicolo e HL7; Lombardia, INAIL, MDCG, GDPR e CycloneDX; OCR-A e ISTAT; e il documento finale, con il solo controllo delle versioni nuove.
- **Perché**: meno attese delle prove su GitHub e meno token, con la stessa verifica sulla fonte ufficiale.
- **Le funzioni della parte D e la rendicontazione dell'AIR** restano lavoro nuovo, dopo il ripasso, nell'ordine di «Le tappe».

**D335 · Modelli, ASL e PPIP ripassati sulla fonte ufficiale (3/12/2026).** Nono gruppo del ripasso delle fonti (regola del 2/12/2026; D329, «Solo se serve»; D334). Copie fuori dal repository; indirizzi e impronte in `docs/provenienze.md`, «Fonti di modelli, ASL e PPIP».

- **ASL**: la pagina del dataset del Ministero ha ancora «Data ultimo aggiornamento» 23/04/2026 e lo stesso file, con la stessa dimensione (183.899 byte) e la stessa data del server: niente da scaricare, l'elenco resta quello.
- **Modelli dei certificati**: su Normattiva il Codice della strada ha l'ultimo aggiornamento al 24/04/2026, il D.Lgs. 59/2011 al 31/10/2020 e il regolamento del Codice (DPR 495/1992) al 13/10/2026, tutti prima della lettura del 19/11/2026. I DM dell'8/8/2014 (sport non agonistico) e del 28/4/1998 (porto d'armi) non sono su Normattiva: le ricerche sulla Gazzetta e l'elenco delle norme nazionali della FMSI (aggiornato il 25/8/2026) non hanno atti che cambiano i due modelli. Dopo il 2014, sul non agonistico, ci sono solo note esplicative (2015), una circolare del CONI (2016) e il DM 28/2/2018, che toglie l'obbligo del certificato da 0 a 6 anni «ad eccezione dei casi specifici indicati dal pediatra»; le note del 2025 e del 2026 del Ministero riguardano le età minime dello sport agonistico. Il DM del 2018 non cambia il modello: una nota per il medico è nella parte D, da scrivere sul testo del Ministero (da qui le sue pagine rispondono 403).
- **PPIP, ACN**: l'elenco della SISAC ha come ultimo accordo della medicina generale quello del 26/6/2026, che abbiamo; nessun ACN più nuovo.
- **PPIP, AIR**: la D.G.R. 23-2480/2026 prende atto di due AIR. Quello del 13/1/2026 proroga al 31/12/2026 le clausole sulla vaccinazione anti-COVID, sulla carenza di medici e sul 118, come già la D.G.R. 40-936/2025 per il 2025. Quello dell'8/4/2026 cambia l'art. 16, comma 3, dell'AIR 2024: la quota per il progetto aziendale di AFT diventa 2,82 € per assistito (1,98 € per gli indicatori di processo, 0,84 € per quelli di risultato); il periodo dei LAP della Gestione Integrata del Diabete va dall'1/8/2024 al 31/7/2026, e dall'1/8/2026 «équipe» diventa «AFT». L'art. 35, comma 4, dell'AIR 2024, la sola voce regionale del catalogo, non cambia: le prestazioni aggiuntive restano come sono. Quota di AFT, LAP e «équipe» servono alla rendicontazione dell'AIR (D287).
- **Altri atti trovati da D333**: la D.G.R. 29-2371/2026 costituisce il tavolo trattante dell'ACN; la D.G.R. 30-3336/2026 riguarda il giudizio al TAR del Lazio sull'intesa del 26/6/2026: amministrative, l'accordo resta in vigore. La D.D. 579 del 16/9/2026 approva il documento sulle vaccinazioni anti-pneumococco, anti-herpes zoster e dTpa dei medici di medicina generale, con il modulo di consenso informato e la registrazione sulla piattaforma integrata con SIRVA: è lavoro nuovo (parte D), non cambia file che usiamo.
- **AFT**: la «D.D. 659/2025» di D333 è del 31/10/2025 e approva le AFT degli accordi aziendali e i nuovi ambiti, confermando la pre-intesa del 21/5/2024; la D.D. 302 del 28/5/2025 recepisce gli indirizzi alle aziende per il funzionamento delle AFT. Organizzative: il programma non ne usa dati; servono alla rendicontazione dell'AIR (D287).
- **Niente da cambiare**: codice, regole, tabelle e testi restano come sono; nessun rilascio.
- **Gazzetta Ufficiale n. 282 del 3/12/2026**: nel pomeriggio il sito la dava ancora «in fase di caricamento», anche il PDF. Si legge con l'ultimo gruppo, insieme ai numeri che escono nel frattempo.

**D336 · La prova del fuoco sull'esito aspetta (3/12/2026).** Sulla pull request #82, che cambia solo documenti, è caduta «Interfaccia con webkit» (15 prove su 16 verdi): nella prova delle voci cliniche, appena comparso «Voce registrata.», il fuoco era ancora sulla pagina. L'esito prende il fuoco con un effetto di React, che gira dopo il disegno: la prova leggeva il fuoco una volta sola, subito dopo aver visto il testo, e con WebKit l'ha letto prima dell'effetto. Il programma fa la cosa giusta; la prova ora aspetta il fuoco (`expect.poll`), come fa già per il titolo della pagina. Sabotaggio: senza il fuoco sull'esito la prova resta rossa.

**D337 · Ultimi gruppi del ripasso delle fonti e documento finale (3/12/2026).** Decimo e ultimo gruppo del ripasso (regola del 2/12/2026; D329, «Solo se serve»; D334): Fascicolo e HL7, Lombardia, INAIL, MDCG, GDPR e CycloneDX, OCR-A e ISTAT, con il solo controllo delle versioni nuove. Copie fuori dal repository; indirizzi e impronte in `docs/provenienze.md`, «Fonti degli ultimi gruppi del ripasso»; il riepilogo di tutto il ripasso è in «Ripasso delle fonti: documento finale», nello stesso file.

- **Fascicolo**: nei repository pubblici del Ministero i file che usiamo sono uguali a quelli letti l'1/12/2026. In `it-fse-catalogs` il confronto fra il commit `d130e73` e l'ultimo (`e0a798f`, del 3/12/2026) non tocca XSD del CDA2, schematron, dizionari, LOINC e UCUM; `it-fse-accreditamento-v2` è fermo al commit `19bd7e6` dell'1/12/2026, quello letto per D305. Le pagine del portale nazionale del Fascicolo hanno gli stessi documenti.
- **HL7 Terminology**: `condition-clinical` 3.0.0 e `condition-ver-status` 2.0.1 restano le versioni pubblicate (D313).
- **Guida HL7 Italia del Profilo Sanitario Sintetico**: c'è una pubblicazione del 25/05/2026, più nuova di quelle lette (10/09/2025 per lo schematron, 10/04/2026 per la pagina iniziale). Cambiano nove template, fra cui quello del documento, le Allergie e i Commenti. Con lo schematron della guida, compilato in locale con Saxon-JS, i quattro documenti del programma che i controlli del Ministero accettano (casi 476, 477, 478 e 46) danno 49 segnalazioni ciascuno, 48 errori e un avviso, le stesse 44 distinte in tutti e quattro; con la pubblicazione del 10/09/2025 erano 50. Alcune vengono da errori della guida, confermati sullo XSD ufficiale del CDA2: `birthPlace`, `realtedSubject` e `manufaturedMaterial` non esistono (lo XSD ha `birthplace`, `relatedSubject` e `manufacturedMaterial`), e il codice LOINC 47519-4 è chiesto con l'OID di ICD-9-CM. Il file compilato della guida ha anche un'espressione regolare non valida (`^+?\d*$`), che Saxon rifiuta: solo nella nostra copia di prova è diventata `^\+?\d*$`; i file pubblicati restano come sono. Il programma passa ancora lo XSD e lo schematron 4.0 del Gateway: la prova dell'accreditamento dà 20 casi su 22 come atteso in locale, come prima. Scelta: restano di riferimento i controlli del Ministero (D281: la guida dove non contrasta con il Ministero); l'allineamento del Profilo alla pubblicazione del 25/05/2026 è lavoro nuovo, nella parte D (11), segnalazione per segnalazione.
- **Lombardia**: la procedura di qualificazione e gli allegati 1, 2, 2.5 e 3 sono quelli che abbiamo. È nuovo l'elenco dei prodotti qualificati, aggiornato al 26/11/2026 e pubblicato il 27/11: 22 prodotti, tre senza PSS (Asclepius, MDB2000, MedicalLive); Milleweb ora ha il PSS; SIAP e PRREG sono «No» per tutti. Solo informazione: per la Lombardia nessun codice (`docs/lombardia.md`).
- **INAIL, GDPR e CycloneDX**: non riletti (D329). Le fonti dell'INAIL sono lette il 2/12/2026 (D318–D321), il GDPR e CycloneDX 1.7 fra il 2 e il 3/12/2026 (D324).
- **MDCG**: sulla pagina della Commissione la MDCG 2019-11 rev. 1 (giugno 2025) e il manuale sui casi di confine e la classificazione, versione 5, restano gli ultimi (D293).
- **OCR-A**: dopo la 1.0-10 da cui viene il nostro carattere, Debian ha pubblicato la 1.0-11 (16/6/2024) e la 1.0-12 (12/4/2026). Cambia solo il pacchetto: il sorgente `OCRA.sdf` è identico nelle due versioni lette (SHA-256 `4041879a…`). Il carattere resta.
- **ISTAT**: l'elenco dei comuni è lo stesso file, in vigore dal 21/02/2026. La pagina dell'ISTAT non dichiara una cadenza: dice che l'Istituto acquisisce le variazioni dei comuni e che il link permanente resta lo stesso «ad ogni aggiornamento del file». «Almeno ogni sei mesi» viene dai requisiti (`docs/requisiti.md`, colonna «Quanto cambia alla fonte»), non dalla fonte. Con la soglia di 185 giorni (D156) il programma avrebbe dato per vecchio, dalla fine di agosto, l'elenco in vigore, che è l'ultimo: un avviso falso. La soglia si toglie (`mappature.json`, `sync/fonti.json`) e vale il controllo di ogni notte, come per le altre fonti; cambia D156 per l'ISTAT. Licenza: CC BY 4.0, dalle note legali dell'ISTAT. La prova A6 delle banche dati usava i comuni come esempio della soglia: ora controlla che non ne abbiano, e il meccanismo resta provato con una soglia di 30 giorni messa apposta. Prove e sabotaggio nel registro. Rilascio 0.20.3.
- **Requisiti**: `docs/requisiti.md` (revisione 45) è una copia e non si cambia; la riga dei comuni è da aggiornare nella versione viva, se Simone vuole (`docs/avanzamento.md`, «Da riportare nella versione viva dei requisiti»).
- **Gazzetta Ufficiale n. 282 del 3/12/2026**: nel pomeriggio il sito la dava ancora in caricamento. Si legge una volta nella sessione dopo, con i numeri usciti nel frattempo; niente controlli ripetuti (D329).
- **Dopo il ripasso**: prima le funzioni della parte D emerse dal ripasso, poi il punto 2 di `CLAUDE.md` (pacchetto del Piemonte). Motivo: la parte D corregge o completa funzioni che ci sono già, non aspetta il CSI e ha le fonti appena lette. Il punto 10 della parte D, la rendicontazione dell'AIR, va con il punto 2, a cui appartiene.
- **Il ripasso è chiuso**: dieci gruppi, dieci decisioni (D325–D328, D330–D333, D335 e questa), con le pull request dalla #73 a questa. Le funzioni nuove che ne vengono sono nella parte D di «Che cosa resta aperto».

**D338 · R17 con la terza parte dell'allegato 8 e con le malattie rare (3/12/2026).** Punti 2 e 3 della parte D di «Che cosa resta aperto» (D328). La terza parte dell'allegato 8 del DPCM LEA, le prestazioni di ogni malattia e condizione cronica, è trascritta dallo stesso PDF della prima parte (pagina del Ministero del 29/9/2026, impronta in `docs/provenienze.md`): `packages/reference/data/trascrizioni/lea/allegato-8-prestazioni.csv`, una riga per voce, 966 voci delle 66 condizioni, da controllare.

- **Come si legge il PDF**: parole con la loro posizione e riquadri ombreggiati delle alternative («OPPURE»). Ogni voce ha il tipo («prestazione», 889 righe; «visita_controllo», 49; «testo», 28), il codice del nomenclatore per le prestazioni, la descrizione, il simbolo (H, R, $, ($), (§)), le note della sezione che la riguardano, la frequenza, il gruppo delle alternative e la condizione della colonna di sinistra, come stampati. La condizione vale per le voci accanto e sotto, fino alla condizione dopo; in 009 «Negli assistiti con controindicazioni alla RM» sta dentro un riquadro delle alternative e vale solo per le sue voci (lettura da controllare).
- **Due codici corretti**, con il codice stampato nella colonna `come_nel_pdf`, che non si importa: 91.49.02 della 054, che il nomenclatore scrive 91.49.2, e 92.12.3 della 009, che non è un codice del nomenclatore né del catalogo: ha la descrizione di 99.12.3 («SOMMINISTRAZIONE DI FARMACI PER MALATTIE AUTOIMMUNI o IMMUNOMEDIATE»), il simbolo H e la condizione dei biologici, come 99.12.3 nella 006 e nella 028. Altre incoerenze del PDF restano come stampate (024: 88.72.3 «non associabile a 88.72.3», 93.18.1 descritta come rieducazione cardio-respiratoria di gruppo): domande per la fermata.
- **Banca dati**: il tipo `esenzioni_prestazioni` ha i campi nuovi; il codice della prestazione non è più obbligatorio, ma una prestazione senza codice o una voce senza codice e senza descrizione ferma l'importazione, come un tipo che non è uno dei tre. Le righe già importate restano prestazioni (migrazione 0081).
- **R17, dalla versione 2026-12-03.5** (valore `annexEntries`). Le prestazioni con il codice si confrontano con il codice del nomenclatore della riga o della voce del catalogo, con i punti (897.75 del catalogo non è 89.77.5). Passano la prestazione elencata senza condizione e la visita di controllo: i codici del gruppo 89.01 del nomenclatore (le visite successive alla prima) o le visite che il catalogo descrive «DI CONTROLLO» (89.26.2). Bloccano come prima le prestazioni che l'esenzione non comprende, compresa la prima visita. Si segnalano senza bloccare, perché il programma non può verificarle: la prestazione elencata solo con una condizione («In trattamento con farmaci biologici…»), la visita di controllo solo con una condizione (054), la riga senza la descrizione del catalogo quando l'esenzione comprende la visita di controllo, e ogni riga non elencata quando la condizione ha voci senza codice («LE PRESTAZIONI SANITARIE APPROPRIATE…», «Limitatamente a specifiche esigenze cliniche…»). Un codice di malattia usa le voci della sua condizione (013.250 → 013). La frequenza («Ogni 6 mesi») e le alternative non si controllano: per la frequenza servono le ricette precedenti in esenzione.
- **Malattie rare**: il DM 279/2001, art. 6, comma 1, letto su Normattiva il 3/12/2026, dà diritto alle prestazioni efficaci e appropriate per la malattia, senza un elenco. R17 lo dice con le sue parole e non blocca; resta che la ricetta in esenzione non porta altre prestazioni (art. 7, comma 2).
- **Versioni di prima**: con le regole fino alla 2026-12-03.4 R17 resta com'era, sull'insieme dei codici delle prestazioni, così i controlli di allora restano verificabili.
- **Confronto con i decreti del 2026**, il 3/12/2026, sui PDF mandati da Simone, scaricati di nuovo dal suo Drive con le impronte del registro (`docs/provenienze.md`). I fogli D2–D4 del DPCM 7/8/2026 (prestazioni delle esenzioni nuove 068, 069 e 070; prestazioni aggiunte a 005, 007, 008, 009, 016 e 044; prestazioni tolte a 009) e del DM 3/8/2026 (147 descrizioni nuove; elenchi cambiati di 007, 013, 016, 017, 028, 035 e 039; prestazioni tolte a 016, 027, 035 e 039) sono tutti nella trascrizione: le prestazioni tolte non ci sono, quelle aggiunte e cambiate ci sono, con alternative, condizioni e simboli, e le descrizioni sono le nuove. Il confronto è automatico sul testo dei PDF; le differenze, guardate a mano, sono solo la colonna della frequenza letta insieme alla descrizione. Il codice 92.12.3 della 009 viene dal foglio D3 del DPCM, che lo scrive così: l'errore è già nel decreto, e se segnalarlo al Ministero è una domanda per la fermata, con le due voci della 024. La condizione dell'asma grave (007) è scritta in tre modi con lo stesso senso: «Per gli assistiti con asma grave (come definito dalle LG GINA) in aggiunta alle precedenti» nel PDF, «Per i soli assistiti con asma grave (come definito dalle LG GINA)» nel DPCM, «Per gli assistiti con asma grave in aggiunta alle precedenti» nel DM; la trascrizione segue il PDF.
- **Regola 3**: sono controlli formali sul testo dell'allegato; il programma non dice se il paziente è nella condizione, la mostra.

**D339 · Esenzioni e prestazioni dei dati d'esempio dalla fonte dei LEA (3/12/2026).** Punto 5 della parte D (D328). L'elenco di prova «T01 → 89.7», senza fonte, esce dai dati d'esempio del Piemonte. Al suo posto, nei dati d'esempio nazionali, le righe vere di 013 (diabete mellito) e 0A31 (ipertensione arteriosa senza danno d'organo): nel catalogo delle esenzioni 013, 013.250, 0A31 e 0A31.401, e le loro 52 voci della terza parte, copiate senza cambiarle dalle trascrizioni dell'allegato 8 (`fixtures/banche-dati/genera.py`, `trascrizione_lea`), come le prestazioni aggiuntive (D212). Le esenzioni inventate DEMO, T01 e T02 restano per le prove e per la dimostrazione, senza un elenco delle prestazioni. Con le malattie croniche nel catalogo d'esempio, un codice cronico che non c'è (048) è inesistente nei dati d'esempio, come nel programma con l'allegato intero (D190).

**D340 · Righe delle ricette in coda: il caricamento si vede (3/12/2026).** Sulla #84 «Dimostrazione con webkit» è caduta una volta, una su quattro sullo stesso codice, sulla ricetta rossa: dopo «Prepara la ricetta rossa» l'avviso «pronta» non è arrivato in 30 secondi, senza errori della pagina né del servizio, e le prove seguenti sono passate. In locale tre giri con WebKit sono verdi. La misura con WebKit dice dove sta la finestra: nella pagina Ricette ogni ricetta in coda carica le sue righe per conto suo e intanto resta vuota, senza segno; il pannello dei controlli, con «Controllo in corso», compare solo dopo. In quell'intervallo la pagina sembra ferma ma si allunga ancora: un controllo delle regole è finito 34 ms dopo la fine dell'attesa della prova (`settled`), e la sezione «Invii senza risposta» scende. Un clic in quel momento finisce nel vuoto, come in D295 e D296.

- **La causa è nella pagina**: le righe ora dicono che si stanno caricando, con lo stato di caricamento annunciato ai lettori di schermo («Caricamento dei dati della ricetta…»), nelle ricette da firmare, in bozza, non inviate e senza risposta. Chi usa la pagina sa che non è ancora ferma, e la prova lo aspetta.
- **La prova della dimostrazione** aspetta la pagina ferma anche prima di «Prepara la ricetta rossa». Se la ricetta rossa non risulta pronta, l'errore dice che cosa c'è nella pagina e quali chiamate sono partite dopo il clic, come per «Ripeti» (giro 737).
- **Non provato**: che il giro caduto su GitHub sia andato proprio così, perché il suo registro dice solo che l'attesa è scaduta. La misura mostra che la finestra c'era.

**D341 · «Salva e chiudi»: la prova aspetta il modulo chiuso (3/12/2026).** Sulla #85, che cambia solo documenti, «Dimostrazione con firefox» è caduta una volta nella prova del certificato di malattia professionale. Dopo il clic su «Scheda per il servizio dell’INAIL (PDF)» il visore non si è aperto in 30 secondi; non ci sono errori della pagina né del servizio, e le altre 43 prove sono passate. Sullo stesso codice, su `main`, la stessa prova era verde con tutti i motori. La causa sta nella prova. Dopo «Salva e chiudi» cliccava subito la scheda, mentre il salvataggio era ancora in corso. Il modulo sta sopra l'elenco: finito il salvataggio sparisce, e le schede salgono al suo posto. Se il modulo spariva fra la pressione e il rilascio del clic, il rilascio cadeva su un altro elemento, e il clic su nessun collegamento: il visore non partiva. È lo stesso meccanismo di D295, D296 e D340.

- **La misura**, in locale, sulla dimostrazione costruita, con i tempi presi nella pagina:
  - con Chromium, in 4 giri su 4, il clic sulla scheda parte fra 47 e 55 ms dal clic su «Salva e chiudi»; il modulo sparisce fra 66 e 75 ms;
  - con Firefox, in 6 giri su 6, il clic parte fra 50 e 74 ms e il modulo sparisce fra 80 e 113 ms;
  - nei giri misurati Playwright ha aspettato la scheda ferma e ha cliccato dopo lo spostamento. Fra pressione e clic, però, Firefox impiega 3–4 ms, Chromium meno di uno: se il salvataggio dura un po' di più e lo spostamento cade lì dentro, il clic va perso. Playwright controlla il bersaglio solo alla pressione.
- **La pagina è giusta**: chi usa il programma vede il modulo chiudersi prima di cliccare la scheda. Mentre salva, i pulsanti del modulo sono spenti.
- **La prova** aspetta, dopo «Salva e chiudi», il modulo chiuso e la pagina ferma prima del clic seguente: nel certificato di malattia professionale e in quello di infortunio, che aveva la stessa finestra prima di «Prepara il file per l’INAIL». In locale le due prove sono verdi due volte con Chromium e due con Firefox. Sabotaggio: con il modulo che non si chiude più dopo il salvataggio, la prova cade nell'attesa nuova.
- **Non provato**: che il giro caduto su GitHub sia andato proprio così, perché il suo registro dice solo che l'attesa è scaduta. La misura mostra che la finestra c'era.

**D342 · Gazzetta Ufficiale n. 282 letta; il n. 283 in caricamento (4/12/2026).** È la lettura unica chiesta da D329 e dal punto 1 di `CLAUDE.md`. Il n. 282 del 3/12/2026, letto il 4/12/2026 dal sommario, non ha atti sui LEA, sul catalogo, sulle esenzioni, sui certificati, sulla ricetta o sui modelli. Dell'AIFA ci sono quattro determine di classificazione in C(nn) di medicinali nuovi (Riociguat Accord, Ruxolitinib Viatris, Tafamidis Accord, Evlarco) e importazioni parallele: arrivano con le liste e l'anagrafica dell'AIFA che `sync/` scarica ogni notte, e nel programma non c'è niente da cambiare. Il n. 283 del 4/12/2026, guardato due volte nella giornata, era ancora in caricamento: si legge una volta quando è caricato, senza controlli a intervalli. Letto la sera dello stesso giorno dal sommario, dopo l'unione della #95: nessun atto sui LEA, sul catalogo, sulle esenzioni, sui certificati, sulla ricetta o sui modelli; dell'AIFA quattro classificazioni in C(nn) (Icotyde, Lyrokaul, Nezglyal, Susvimo), importazioni parallele, modifiche di AIC e la determina n. 1752/2026 del 3/12/2026 che inserisce il daraxonrasib nell'elenco della legge 648/1996: nel programma non cambia niente (D348). Il Garante ha solo una delibera sul trattamento del suo personale.

**D343 · Le schede del catalogo regionale legate ai PDF del Bollettino (4/12/2026).** Punto 4 della parte D (D327, D328). Le tre schede della trascrizione del catalogo del Piemonte (D.D. 590/2026, allegato A; D.D. 710/2026, dal 30/10/2026 e dal 13/1/2027) portano l'impronta del PDF del Bollettino da cui vengono (`sha256_origine`), come le schede dei LEA. In `sync/regions/piemonte/fonti.json` c'è la fonte nuova `piemonte_catalogo_dd590`, il PDF della D.D. 590 nel Bollettino n. 38; il PDF della D.D. 710 lo prende già la fonte `piemonte_catalogo` dalla pagina del Bollettino n. 44. Le impronte sono quelle registrate con il ripasso del catalogo (D328): i due PDF, scaricati di nuovo il 4/12/2026 per questo lavoro, sono uguali.

- **All'importazione** una scheda il cui PDF in uso ha un'altra impronta è superata e non entra; senza la scheda della D.D. 590, che è la base, non entrano nemmeno le modifiche della D.D. 710. Lo provano il servizio (`apps/api/test/regions/piemonte/catalogo-regionale.test.ts`) e la lettura delle schede (`packages/reference/test/regions/piemonte/catalogo-regionale.test.ts`).
- **Il confronto** della trascrizione con il PDF resta quello di D328 (`docs/catalogo-regionale.md`).

**D344 · Certificato sportivo non agonistico: la nota sui bambini da 0 a 6 anni (4/12/2026).** Punto 8 della parte D (D335). Il modello `sportivo-non-agonistico.json` ha una nota per il medico con l'art. 1 del decreto del Ministro della salute di concerto con il Ministro per lo sport del 28/2/2018: «Non sono sottoposti ad obbligo di certificazione medica, per l'esercizio dell'attività sportiva in età prescolare, i bambini di età compresa tra 0 e 6 anni, ad eccezione dei casi specifici indicati dal pediatra».

- **Fonte**: nella Gazzetta Ufficiale il decreto non c'è. Si è guardato il n. 68 del 22/3/2018; la ricerca porta anche al n. 63 del 16/3/2018, che ha un altro decreto, sulle patenti. Il testo viene dalla copia conforme all'originale, con il timbro del Ministero, pubblicata dalla Federazione Medico Sportiva Italiana (impronta in `docs/provenienze.md`, «Fonti della parte D»). Il PDF è una scansione di due pagine senza testo: la nota è confrontata con l'immagine della pagina 2.
- **Che cosa fa**: informa il medico. Il certificato si può fare comunque, perché il decreto lascia i casi indicati dal pediatra: nessun blocco e nessun suggerimento (regola 3).

**D345 · R1 per i presidi: il termine resta da completare (4/12/2026).** Punto 6 della parte D (D328). Fino alla versione 2026-12-03.5 R1 dava alla ricetta dei presidi il termine della ricetta dei farmaci, 30 giorni, senza una fonte per i presidi. Nessuna fonte letta lo dà: il vademecum della Regione Piemonte sulla ricetta (10/1/2023, impronta in `docs/provenienze.md`) dà solo i termini della ricetta specialistica.

- **Dalla versione 2026-12-04.1** R1 ha un valore a parte per la ricetta dei presidi (`devicesValidityDays`), vuoto, con la nota «da completare» (`docs/regole.md`). Con il valore vuoto R1 tace sulla ricetta dei presidi, invece di darle un termine senza fonte. Le altre regole sono quelle della 2026-12-03.5.
- **Le versioni di prima** restano come erano, così i controlli di allora restano verificabili.
- **Domanda per la fermata**: qual è il termine della ricetta dei presidi in Piemonte, e dove è scritto; per la Dr.ssa Rocca o per l'ASL.

**D346 · La colonna «LEA N / LEA R» del catalogo non serve alle esenzioni (4/12/2026).** Punto 7 della parte D (D328). La colonna dice se la voce del catalogo è dei LEA nazionali o regionali. Letta dal PDF della D.D. 590 con le coordinate del testo (`pdftotext -bbox`): 140 codici «LEA R», in 146 righe, e nessuno è negli elenchi delle prestazioni della terza parte dell'allegato 8 (D338). Le voci nuove della D.D. 710 con un codice dell'allegato 8 sono tutte «LEA N». Per R17 la colonna non cambierebbe niente, quindi non si importa. Si guarda di nuovo a ogni atto nuovo del catalogo.

**D347 · Modelli dei pacchetti regionali e consenso alle vaccinazioni del Piemonte (4/12/2026).** Punto 9 della parte D (D335).

- **Dove stanno**: i modelli di una regione sono in `apps/api/modelli/regions/<chiave>/`, con il formato e le regole dei modelli nazionali (D158) e l'elenco nel `LEGGIMI.md` della cartella. Li vede e li rilascia solo uno studio di quella regione (regola 9, D288): per gli altri non sono nell'elenco, e la richiesta di rilasciarne uno risponde «non trovato». Un modello regionale con la chiave di un modello nazionale ferma l'avvio del servizio.
- **Il primo** è il modulo di consenso informato alla/e vaccinazione/i della D.D. 16/9/2026, n. 579, allegato A, pagina 19 (Bollettino n. 38 del 24/9/2026), trascritto dal testo del PDF: dati del paziente, le vaccinazioni (un campo del medico), le cinque dichiarazioni, «ACCONSENTO E AUTORIZZO» e «RIFIUTO» con data, luogo e firma. Il refuso «rispose» del modulo è tenuto; le due colonne si stampano una sotto l'altra.
- **Per il medico**, con le parole dell'allegato A: il consenso lo acquisisce il medico che vaccina; lo stato vaccinale si guarda sulla piattaforma integrata con SIRVA; la somministrazione si registra sulla piattaforma «contestualmente». Il programma non è collegato alla piattaforma, e la nota lo dice: la registrazione si fa lì. Il collegamento resta nella parte D, punto 9, finché non se ne conoscono le specifiche.

**D348 · Daraxonrasib (Rasonque) nell'elenco della legge 648/1996; revisione del Prontuario dall'1/1/2027 (4/12/2026).** Domanda di Simone del 4/12/2026 sulla notizia del via libera dell'AIFA all'erogazione a carico del Servizio sanitario nazionale del daraxonrasib (Rasonque) per gli adulti con adenocarcinoma pancreatico metastatico già trattati. Controllato sulle fonti ufficiali, senza supporre nulla:

- **Che cosa è**: il comunicato dell'AIFA n. 45/2026 del 3/12/2026 annuncia l'inserimento del daraxonrasib nell'elenco della legge 648/1996, cioè un accesso anticipato a carico del Servizio sanitario nazionale, dopo l'autorizzazione della Commissione europea del 16/11/2026; la proposta dell'AIFA all'azienda era stata annunciata il 26/11. La rimborsabilità ordinaria si negozia dopo.
- **I file ufficiali, il 4/12/2026**: l'elenco della legge 648 (aggiornato al 25/11/2026), la lista dei medicinali in classe C(nn) (24/11/2026) e i registri attivi (19/11/2026, uguali alla nostra copia) non lo hanno ancora. L'anagrafica delle confezioni del 4/12/2026 ha 160.076 righe (160.072 il 3/12: 7 nuove, 3 tolte) e nessun Rasonque: un AIC italiano non c'è ancora. Nella Gazzetta n. 282 la determina non c'è; il n. 283 è in caricamento (D342). Impronte in `docs/provenienze.md`.
- **Nel programma non cambia niente**: l'elenco della legge 648 `sync/` lo scarica ogni notte, ma il programma non lo usa (D326); quando la confezione avrà un AIC, entrerà con l'anagrafica come le altre. Chi prescrive il medicinale e come si dispensa lo dirà la determina: non si suppone.
- **Consiglio di amministrazione dell'AIFA del 30/11/2026**, letto per la stessa domanda: revisione del Prontuario dall'1/1/2027, con gli omega-3 in classe C, alcune insuline a lunga durata d'azione da A-PHT ad A e rinegoziazioni legate alle note N01, 99 e 82. Gli atti non sono ancora nella Gazzetta. Quando escono, le liste di classe A e H arrivano con `sync/`, la lista della DPC del Piemonte si trascrive di nuovo quando la Regione la aggiorna e le note si ripassano con R26 (`docs/avanzamento.md`, parte D).

**D349 · Primo avvio della dimostrazione con WebKit fermo: la prova dice dove si ferma (4/12/2026).** Dopo l'unione della #87, che cambia solo un documento, «Dimostrazione con webkit» è caduta una volta nel giro partito dall'invio del branch allineato a `main` (commit `38cbbe6`). In 90 secondi il modulo d'accesso non è comparso, e la prova diceva solo che l'attesa era scaduta. Sullo stesso commit il giro di `main` ha la stessa prova verde. Nei cinque giri verdi di oggi con WebKit (commit `6f92930`, `6263811` e `b80afa0`) l'avvio dura fra 9 e 15 secondi: non è lentezza, la pagina si è fermata. Dal registro la causa non si vede.

- **La prova**, se il primo avvio non arriva al modulo d'accesso, ora dice che cosa mostra la pagina, le ultime richieste finite, quelle ancora in attesa e i problemi raccolti, come già fa per la ripartenza (D234).
- **Provato con un guasto**, in locale con Chromium: con il server della prova che non risponde a una parte del database, l'errore riporta «Scarico il database e il programma…», le richieste finite e «In attesa: /database-2.txt». Senza il guasto la prova è verde.
- **Non provato**: la causa del fermo su GitHub, che si vedrà dal messaggio se succede di nuovo. WebKit non è stato scaricato qui per un fermo visto una volta.

**D350 · Allegati 4A, 9 e 10 del DPCM LEA come banche dati, mostrati come stampati (4/12/2026).** Punto 1 della parte D (D327). I tre allegati sono una sola banca dati, «Allegati 4A, 9 e 10 del DPCM LEA» (`lea_elenchi`, tabella `ref_lea_list`, migrazione 0082), con una riga per voce, nell'ordine del PDF: allegato (4A, 9, 10A, 10B, 10C), sezione, sottosezione, gruppo, tipo della voce (testo, criterio, diagnosi, forma clinica, prestazione), simbolo, codice, descrizione, condizione e nota. Una tabella per allegato non servirebbe: le voci si leggono tutte allo stesso modo, e il tipo dice che cosa è il codice.

- **Fonti.** I PDF della pagina LEA del Ministero (fonte `salute_lea_allegati`, D327) per il 9 e il 10, quello della Gazzetta del 2017 per il 4A (la pagina lo prende da trovanorme): scaricati il 4/12/2026, hanno le stesse impronte delle copie mandate da Simone il 18/11/2026. In vigore dal 19/3/2017, il giorno dopo la Gazzetta del DPCM; la pagina del Ministero, ripassata il 3/12/2026 (D327), li dà così in vigore.
- **Trascrizione e verifica.** Dal testo del PDF, con le pagine e le colonne; ogni scheda conserva la pagina del PDF di ogni voce. Le parole delle schede confrontate con quelle del PDF: mancano solo intestazioni, titoli e i rimandi ripetuti alle note a piè di pagina. I 114 codici ICD-9-CM dell'allegato 9 esistono tutti nel catalogo ICD-9-CM 2007 (D186); le 23 forme cliniche (per esempio 654.6C) sono codici dell'allegato, non dell'ICD-9-CM, e restano come stampate. I codici delle prestazioni dell'allegato 10 esistono tutti nel catalogo del Piemonte, fra i codici nazionali. Una sola correzione: dove l'allegato 10 stampa 91.23.7 con la descrizione del test combinato anticorpi e antigene p24 dell'HIV, il codice è 91.23.F, perché nel nomenclatore in vigore 91.23.7 è un'altra prestazione (l'analisi di mutazione per le resistenze ai farmaci) e 91.23.F ha quella descrizione; la scheda tiene anche il codice come era nel PDF.
- **Controlli all'importazione.** Ogni diagnosi, forma clinica o prestazione ha un codice nella forma giusta; se manca o è sbagliato, l'importazione si ferma.
- **Nel programma, come stampati** (regola 3). In «Farmaci e prestazioni», scheda «Allegati dei LEA», si sceglie l'allegato e si legge per intero, con la versione e chi l'ha controllato. Nella ricetta, sotto la nota 29 del nomenclatore («Secondo indicazioni dell'allegato 4 A»), il 4A si apre al suo posto. Nessun controllo nuovo sulla ricetta: le prestazioni termali (89.9x) non sono nel catalogo regionale, e per la gravidanza le esenzioni M restano quelle di oggi. Rotta `GET /api/lea/allegati/:allegato` (4A, 9 o 10).
- **Entrano quando una persona le ha controllate** (A8): `controllato_da` è vuoto. Nella dimostrazione si vedono come le altre schede dei LEA, segnate come da controllare.

Rilascio 0.23.0. Non tocca i moduli del Gateway.

**D351 · Profilo Sanitario Sintetico e guida HL7 Italia del 25/05/2026, segnalazione per segnalazione (4/12/2026).** Punto 11 della parte D (D337). Lo schematron compilato della guida, eseguito con Saxon-JS sui documenti dei casi 46, 476, 477 e 478 della fase 1, dava 44 segnalazioni distinte. Per ognuna si sono letti la regola, il testo della pagina del modello nella guida, lo schematron 4.0 del Ministero, lo XSD del CDA2 e i dizionari del Gateway. Regola: si segue la guida dove non contrasta con il Ministero e con il Gateway (D281), e non si inventano dati. La tabella è in `docs/fse.md`, «Allineamento alla guida, segnalazione per segnalazione».

- **Si seguono.** Nell'identificativo del documento il nome di chi assegna la radice (`assigningAuthorityName`): l'organizzazione del Fascicolo delle impostazioni, perché la radice la dà la Regione (D133); è una domanda per il CSI, se la desse l'ASL. Chi firma ha un solo recapito: la PEC, che ha valore legale, poi la posta, poi il telefono; l'autore li tiene tutti. L'anamnesi familiare ha la data in cui è stata rilevata (la data della voce in cartella); senza, «non nota». L'atto dell'esenzione senza testo; la fornitura del dispositivo senza identificativo e senza testo, con il rimando alla descrizione nel codice (`originalText`), che la guida non chiude e che l'importazione dei Profili ora legge; la struttura del ricovero con `classCode="ORG"`; la rete di patologia con il codice senza testo.
- **Errori della guida, non si seguono.** `birthPlace`, `realtedSubject`, `manufaturedMaterial`, 47519-4 con l'OID di ICD-9-CM (D337); gli OID delle sezioni 4.2.3, 4.2.13 e 4.2.14 scritti con uno spazio, per cui la capacità motoria risulta non ammessa; il `typeCode` chiesto sull'osservazione dell'età d'esordio, che lo XSD non ha; `codeSystemName` e `displayName` dell'anamnesi familiare controllati come date (tipo «ts»), che non passano con nessun valore.
- **Regole generate che contraddicono il testo della guida, non si seguono.** Codice dell'osservazione della gravidanza obbligatorio (il testo e il Ministero, b196, ammettono «UNK»); data puntuale nei piani di cura (il testo ammette l'intervallo, come b220); codice della procedura solo fra i trapianti (il testo ammette ICD-9-CM); agente dell'allergia solo fra gli allergeni non farmaci (il testo vuole ATC o AIC per i farmaci, come b99); voce con il modello 4.3.2.3 obbligatoria nelle terapie (b101 ammette 4.3.2.1); valore del problema solo fra gli organi mancanti; regole del problema applicate all'atto dell'allergia.
- **Contrastano con il Ministero o con il Gateway, non si seguono.** Criticità dell'allergia nel sistema 11.6 (b85 vuole 2.16.840.1.113883.5.1063); stato dell'allergia nel sistema 11.7 (b89); stato del problema in LOINC: le risposte «LA» non sono nel dizionario LOINC del Gateway, e il simulatore rifiuta il documento (`/msg/vocabulary`), per cui lo stato resta nel dizionario 11.11, che b165 ammette; la fine di un problema attivo (b152, b75).
- **Chiedono dati che non ci sono, non si seguono.** Identificativo di chi ha eseguito il ricovero (si sa solo la struttura); codice della rete di patologia senza catalogo regionale (da completare); fine di un problema in corso.
- L'avviso sul codice del ricovero fuori dall'insieme di valori (vincolo «extensible») resta: i codici sono quelli del dizionario 11.14 del Ministero.

Rilascio 0.24.0, non equivalente: i moduli del CDA2 sono cambiati, impronta nuova; la fase 1 in locale dà 20 casi su 22 come atteso, come prima. Lo XSD e lo schematron 4.0 restano verdi.

**D352 · AFT: il consenso resta; le fonti giuste, la rete con gli altri programmi, i medici ad attività oraria (4/12/2026).** Richiesta di Simone, preparata dalla sessione del sito di SCRIPT: per la cura nell'AFT forse bastano informativa e diritto di opposizione. Lette le fonti sul testo (`docs/aft.md`, «Fonti»), poi la fermata col pulsante. Risposte di Simone:

- **Consenso, come oggi.** Restano il consenso alla condivisione e quello per i dati precedenti. Il paragrafo del Garante sulle AFT è il 4 delle linee guida sul dossier del 2015: chiede il consenso informato, con il motivo della cura, cioè la regola di prima del GDPR. Dopo il GDPR il provvedimento n. 55 del 7/3/2019 toglie il consenso per la cura ma lo tiene «attualmente» per il dossier; i provvedimenti sul dossier del 2025 e del 2026 lo applicano ancora; sulle AFT il Garante non si è più espresso. Se bastino informativa e opposizione, e se serva un accordo di contitolarità fra i medici dell'AFT, è una domanda per l'avvocato. Il modello del consenso non cambia: la frase del sito di SCRIPT sulla condivisione con il consenso resta giusta.
- **Fonti corrette.** In `docs/aft.md` il riferimento per l'AFT è il par. 4; i paragrafi 3, 5.1, 5.2, 6 e 7 riguardano il dossier, che ha un solo titolare, e si seguono per analogia dove il 4 non dice come (dati precedenti, oscuramento, accessi, registro). Aggiunti il provvedimento n. 55/2019, i provvedimenti del 2025 e del 2026 e la D.D. 302/2025 del Piemonte.
- **Interoperabilità: specifiche dalla Regione.** L'accordo integrativo del Piemonte (art. 22) e la D.D. 302/2025 (artt. 5 e 6) vogliono la scheda condivisa fra gli applicativi dei medici, con un software di interoperabilità di cui la Regione si fa garante e una «piattaforma di interfaccia tra i gestionali». Si chiede al CSI se esiste e con quali specifiche (`docs/avanzamento.md`, «Che cosa resta aperto»); il collegamento andrà nel pacchetto del Piemonte. Intanto condividono i medici che usano il programma, e per gli altri c'è il Profilo nel Fascicolo.
- **Anche i medici ad attività oraria.** La D.D. 302/2025 (art. 2, c. 7; art. 6, c. 2) mette in rete i medici del ruolo unico a ciclo di scelta e ad attività oraria, a tempo indeterminato o determinato. Nel programma consulta e annota chi ha il ruolo di titolare, cioè il suo archivio: il medico ad attività oraria ha uno studio suo (`pnpm studio:crea -- --tipo singolo`), anche senza pazienti, ed entra nell'AFT con l'invito sul suo codice regionale. Consulta e annota alle stesse condizioni: motivo, consenso del paziente, voci oscurate e riservate escluse, registro del medico curante. Non deve condividere pazienti suoi: lo fissa una prova in `packages/domain/test/aft.test.ts`, provata con un sabotaggio (condivisione chiesta anche a chi consulta). Il sostituto che non fa parte dell'AFT resta una domanda per la fermata.
- **Fonti lette il 4/12/2026.** L'allegato A delle linee guida dal sito del Garante (PDF, versione 1.4, 36 pagine, 348.090 byte, SHA-256 `8520f609e92609bc9c038014d24ab198e8225e7b8c55b68be50416c81a79d884`), il provvedimento n. 55/2019 e quelli sul dossier del 2025 e del 2026 sul sito del Garante; la D.D. 302/2025 e l'accordo integrativo scaricati di nuovo dal Bollettino, con le impronte già registrate in `docs/provenienze.md`. L'allegato della D.D. 302 è scansionato: letto pagina per pagina.

**D353 · Accessi a domicilio da rendicontare: la nota del diario, il catalogo delle cure domiciliari, il riepilogo del mese (4/12/2026).** Primo pezzo del punto 2 di `CLAUDE.md`, la rendicontazione dell'accordo integrativo (D287). I requisiti chiedono un «registro degli accessi a domicilio: data, ora di inizio e fine, tipo di assistenza, attività svolte, per la rendicontazione prevista dagli accordi con l'ASL».

- **L'accesso è la nota del diario con il contatto «A domicilio».** Con quel contatto la nota porta l'ora di inizio e di fine e, se il paziente è in un programma, l'assistenza e le voci da rendicontare (`home_visit_detail`, una riga per nota). Le voci si fotografano con il compenso, la fonte e la versione del catalogo del giorno in cui si scrivono: un catalogo nuovo non cambia gli accessi già scritti. Il dettaglio non si cambia e non si cancella: per correggere si annulla la nota, come ogni voce clinica. Niente tabella a parte: l'accesso è un atto clinico del medico, con il testo nel diario.
- **Il catalogo delle cure domiciliari è un dato versionato, nazionale più regionale.** Nel nucleo l'ACN 2022-2024: ADI (allegato 9) e ADP (allegato 8), con il compenso per accesso di 18,90 euro (art. 5, comma 1) e il riepilogo per il Distretto entro il giorno 10 del mese dopo (art. 6, comma 1), letti a vista dalle pagine del supplemento, che sono immagini (`packages/reference/data/domiciliari/`). Nel pacchetto del Piemonte l'AIR 2024 (D.G.R. 31-8647/2024): art. 35, comma 2, attivazione e dimissione dell'ADI a 75 euro; comma 3, accesso dell'ADI a 27 euro, che prende il posto della voce dell'ACN con lo stesso codice; norma finale 12, la presa in carico ADP-PID con la scheda (75 euro, con la prima visita) e la visita (40 euro), rendicontate a ogni visita sul portale della Regione (`packages/regions/piemonte/data/domiciliari/`, parte «reporting» del manifesto). Gli AIR del 2025 e del 2026 (D.G.R. 40-936/2025 e 23-2480/2026) non toccano l'art. 35 né la norma finale 12: riletti oggi.
- **Il riepilogo del mese è per archivio, con il CSV in formati descritti come dati** (`apps/api/distinte/domiciliari-formati.json`, come per le prestazioni aggiuntive): «acn-riepilogo», una riga per assistenza e paziente con il numero degli accessi, come chiede l'art. 6; «registro-accessi», una riga per accesso con ore, voci e importo. Il formato del portale della Regione e quello che vorrà l'ASL si aggiungono lì quando si sapranno. Nel riepilogo e nel CSV non c'è il testo della nota (minimizzazione); ogni lettura e ogni scaricamento restano nel registro degli accessi, paziente per paziente.
- **Chi lo legge.** Il titolare dell'archivio e la segreteria, che prepara (`home_visits.report`); non chi ha solo l'accesso concesso all'archivio, come per la distinta delle prestazioni aggiuntive. Nessun invio dal programma: il riepilogo si consegna fuori, finché Regione e ASL non diranno come.
- **Esportazione e importazione.** `home_visit_detail` è nell'esportazione completa; la reimportazione riporta la nota del diario, non le ore e le voci, e le note della lettura dicono quanti accessi restano nell'esportazione.
- **Che cosa non è provato.** Il portale della Regione per l'ADP-PID e il formato del riepilogo per il Distretto; se l'ASL della Dr.ssa Rocca chiede altro. Sono domande in `docs/avanzamento.md`, «Che cosa resta aperto». Documento: `docs/rendicontazione.md`.

**D354 · Elenco dei vaccinati antinfluenzali: categorie della stagione, stagione e categoria nella vaccinazione, elenco per archivio (4/12/2026).** Secondo pezzo del punto 2 di `CLAUDE.md`, la rendicontazione dell'accordo integrativo (D287). L'AIR 2024 del Piemonte (D.G.R. 31-8647/2024, art. 37, punto 7) chiede l'elenco nominativo dei vaccinati sul portale indicato dalla Regione, con la data di nascita e, fino a 64 anni, la categoria di rischio, entro il 31 gennaio dell'anno dopo; il compenso è quello dell'allegato 6 dell'ACN.

- **Le categorie sono un catalogo per stagione, nazionale più regionale.** Nel nucleo la Tabella 2 della circolare del Ministero della Salute per la stagione 2026-2027 (prot. 0005134 del 23/06/2026, paragrafo 4.3.3): 29 categorie in quattro gruppi, con le descrizioni stampate e codici nostri, perché la circolare non ne dà; le patologie a)–l) sono una categoria ciascuna (`packages/reference/data/antinfluenzale/`). Nel pacchetto del Piemonte (`packages/regions/piemonte/data/antinfluenzale/`, parte «reporting») che cosa chiede l'accordo per l'elenco (contenuto, età fino a cui serve la categoria, scadenza, canale, compenso) e, per la stagione, la nota della Direzione Sanità prot. 22528 del 25/09/2026: il giorno da cui vaccinano i medici (13/10/2026), la raccomandazione sulla registrazione e il personale scolastico, che la pagina della Regione mette fra le categorie a cui la vaccinazione è gratuita. Una categoria della regione con lo stesso codice prende il posto di quella nazionale; una stagione nuova è un file nuovo.
- **Stagione e categoria stanno nella vaccinazione** (`vaccination_detail`, migrazione 0084), con l'archivio del paziente fotografato quando la voce si scrive: l'elenco è dell'archivio in cui il paziente era quando è stato vaccinato, anche se poi cambia medico. La stagione si controlla sul catalogo, la categoria su quelle della stagione, nel servizio e nell'importazione; nel database due vincoli: la stagione nella forma «2026-2027», la categoria non c'è senza la stagione. Le vaccinazioni scritte prima restano senza archivio e senza stagione. Per correggere si annulla la voce e se ne scrive una nuova.
- **La categoria la sceglie il medico** (regola 3): il programma non la propone dalle diagnosi né dall'età. Propone solo la stagione, quando il vaccino scelto dalla banca dati è un antinfluenzale (ATC J07BB): da agosto quella che comincia quell'anno, una scelta nostra, perché la circolare esce in primavera o in estate e la campagna parte in autunno.
- **L'elenco è per archivio e stagione** («Archivio › Vaccinazioni antinfluenzali», anche dai riepiloghi): le vaccinazioni in vigore con quella stagione, per cognome, con la data di nascita, l'età il giorno della vaccinazione e la categoria; dove l'accordo della regione vuole la categoria e manca, la riga dice «Da scegliere». L'età si conta il giorno della vaccinazione: l'accordo non dice a quale data, ed è una domanda per l'ASL. Sotto, le vaccinazioni con un vaccino antinfluenzale nei mesi della stagione (dal 1° agosto al 31 luglio) ma senza la stagione: nell'elenco non entrano.
- **Il CSV è in formati descritti come dati** (`apps/api/distinte/antinfluenzale-formati.json`, come per le cure domiciliari): «elenco-vaccinati», con i campi che l'accordo chiede, e «registro-vaccinazioni», una riga per vaccinazione con l'età, il vaccino, l'AIC e il lotto. Il formato del portale si aggiunge lì quando la Regione lo dirà.
- **Chi lo legge.** Il titolare dell'archivio e la segreteria (`flu_vaccinations.report`); non chi ha solo l'accesso concesso. Le vaccinazioni riservate le vede solo chi legge le voci riservate, il medico: alla segreteria la pagina dice che non ci sono, senza contarle, e il CSV non le ha (rileggendo il codice prima della pull request, la segreteria le vedeva). Ogni lettura e ogni scaricamento restano nel registro degli accessi, paziente per paziente. Nessun invio dal programma.
- **Esportazione e importazione.** Stagione, categoria e archivio nell'esportazione; stagione e categoria nella reimportazione e nella destinazione «Vaccinazioni» dell'importazione da altri programmi, con sinonimi diversi da quelli della campagna. Una riga con una stagione che non è nel catalogo, o con una categoria che non è fra quelle della stagione, si scarta con il motivo, senza valori del file: rileggendo il codice prima della pull request, quel controllo era solo nella scrittura e avrebbe fermato tutta l'importazione.
- **Nel modulo delle voci la categoria della vaccinazione ha una chiave sua.** Il modulo ha un solo insieme di campi per tutti i tipi di voce, e «categoria» è quella dei problemi, con «diagnosi» per difetto: con la stessa chiave una vaccinazione con la stagione mandava «diagnosi» come categoria. Lo hanno trovato le prove nel browser al primo giro completo; una prova nuova nel browser registra una vaccinazione con stagione e categoria e guarda l'elenco e il CSV.
- **Dati dimostrativi e dimostrazione.** Le vaccinazioni del 20/10/2026 hanno la stagione 2026-2027 e la categoria per età (60 anni e più) o «Contatti». Il catalogo entra fra i dati che la dimostrazione legge mentre lavora.
- **Il lint in due passaggi.** Con questo pezzo ESLint in un solo passaggio arrivava a 4,8 GB, oltre il limite di 4 GB dello script (su `main` passava al limite). Un limite più alto non sta comodo nelle macchine di GitHub. Lo script ora fa due passaggi, ognuno con 4 GB: prima tutto tranne `apps/api`, poi `apps/api`; il primo arriva a 2,9 GB di memoria. I file controllati sono gli stessi.
- **Che cosa non è provato.** Il nome e il formato del portale, e i codici delle categorie che vuole; l'allegato «Nota informativa sulla vaccinazione antinfluenzale» della nota della Regione, che non è sulle pagine della Regione né dell'ASL TO4; quale voce delle prestazioni aggiuntive paga la vaccinazione: il programma non la scrive da sola. Sono domande in `docs/avanzamento.md`, «Che cosa resta aperto». Documento: `docs/rendicontazione.md`.

**D355 · In «Nuova ricetta» i farmaci prescritti in un elenco solo, dalla ricetta più recente, con «Ordina» e la legenda dei colori.** Richiesta di Simone del 5/12/2026: «ho bisogno di poterli filtrare per data di prescrizione (filtro di default applicato appena aperto il menu "nuova ricetta")», e poi: «per data intendo dalla prescrizione più recente»; «la legenda in teoria dovrebbe già dare qualche indicazione in merito ai farmaci in cronica, e via dicendo».

- **Prima**: l'elenco mostrava tutti i farmaci prescritti, divisi in gruppi (terapie in corso, sospese o concluse, farmaci senza terapia), dalla più recente dentro ogni gruppo (D246, D247). Un farmaco prescritto ieri senza terapia veniva dopo terapie prescritte mesi fa.
- **Adesso**: all'apertura un elenco solo, dalla ricetta più recente, le voci mai prescritte in fondo e a parità di giorno per nome. Le righe restano sottili, con il «+» per il resto (D246). Accanto al titolo il menu «Ordina»: «Per data, dalla più recente» (per difetto), «Per data, dalla più vecchia», «Per nome», «Prima le terapie in corso» (i gruppi di prima). Il tipo di terapia lo dicono colori e barre (D248), e la legenda ora sta anche in «Nuova ricetta», in una riga sopra l'elenco: prima c'era solo nella pagina «Tutti i farmaci prescritti».
- **Non è un filtro**: la parola di Simone è «filtrare», ma la sua precisazione chiede l'ordine; nessun farmaco sparisce dall'elenco. I farmaci di un giorno preciso li mostra «Farmaci prescritti nel giorno» (D356).
- **Cambia la D247** solo in «Nuova ricetta»: la pagina «Tutti i farmaci prescritti» resta a gruppi.

**D356 · «Farmaci prescritti nel giorno» nella pagina «Ricette», per tutti i pazienti o per uno.** Richiesta di Simone del 5/12/2026: «una voce che, una volta cliccata, mi fa vedere i farmaci prescritti in quel giorno? sia in totale che per il singolo paziente? […] l'ultima data di prescrizione (che deve essere AVVENUTA e non solo cliccata e poi non evasa) […] L'interfaccia come già richiesto deve essere semplice!». Poi la sua proposta: «quella voce può anche solo essere riassunta nello stesso menu che medico e segreteria consultano per l'eventuale invio delle ricette convalidate (nel caso della segreteria) o già emesse».

- **Dove**: nessuna voce nuova nel menu. Nella pagina «Ricette», subito sotto «Confermate», la sezione «Farmaci prescritti nel giorno»: il giorno (oggi per difetto), «Giorno prima», «Giorno dopo» e «Oggi»; la riga dei totali (pazienti, ricette, confezioni); per ogni paziente le ricette con tipo, ora, NRE e medico, e i farmaci con le confezioni.
- **Che cosa conta**: solo le ricette prescritte davvero, inviate o stampate su carta, anche quelle già tolte da «Confermate» con l'archiviazione; e le ricette fatte con un altro programma ancora valide, riunite per NRE. Bozze, ricette da firmare, non partite o annullate non contano (D245, D259). Il giorno è quello dello studio, da mezzanotte a mezzanotte di Roma, come per l'ultima ricetta. Le righe sono quelle dei farmaci prescritti della cartella (D152): le prestazioni no.
- **Per paziente**: in «Nuova ricetta» e in «Tutti i farmaci prescritti» la data «Ultima ricetta» di ogni farmaco porta alla sezione, filtrata su quel paziente e su quel giorno; «Tutti i pazienti» toglie il filtro. La ricetta in corso resta: è salvata nel browser e si ritrova tornando. Una prova controlla che la data di ogni farmaco porti a un giorno dove il farmaco c'è.
- **Chi vede che cosa**: i pazienti degli archivi di cui si legge la terapia (il medico, la segreteria confermata dal titolare, D181, sostituto e medicina di gruppo con l'autorizzazione attiva); l'archivio è quello del paziente, come nella cartella. Senza il permesso sulle riservate non si vedono le righe delle terapie riservate né le ricette fatte con un altro programma che le rivelerebbero, come nei farmaci prescritti. Il paziente solo passa dalla sua guardia. Ogni paziente mostrato è nel registro degli accessi (`lettura_ricette_del_giorno`, con il giorno), anche un accesso negato.
- **Ordine**: i pazienti per cognome e nome, come nelle altre sezioni della pagina; le ricette di un paziente dalla prima del giorno; quelle fatte con un altro programma, senza ora, in fondo.
- **Non fatto**: l'elenco per farmaco (quante confezioni di ogni farmaco nel giorno), che Simone non ha chiesto; il passaggio al giorno precedente con ricette del paziente, al posto del giorno prima: la cartella ha già lo storico di ogni farmaco.

**D357 · Avviso su minimatch e rilascio 0.25.0 (5/12/2026).** Il controllo «Vulnerabilità» della pull request #97 è caduto per un avviso uscito quel giorno (GHSA-3924-r96c-gp9w, gravità bassa): minimatch dalla 11.0.6 alla 11.0.9, sotto ESLint, solo fra gli strumenti di sviluppo; corretto nella 11.0.10. Come dice la procedura (`docs/procedure/vulnerabilita.md`, D324): override alla versione corretta più vicina, inventario dei componenti rigenerato, prove intere e lint, rilascio.

- **Scelta**: un rilascio solo, la 0.25.0, con la Y perché ci sono funzioni nuove. Comprende anche D352–D354: le loro pull request (#92, #93, #95) non avevano cambiato il numero, e una 0.24.1 avrebbe presentato come correzione un programma con funzioni nuove. Il registro dei rilasci le elenca nella riga della 0.25.0.
- **Motivo**: la numerazione decisa con D306 (Y per le funzioni nuove, Z per le correzioni), come dalla 0.17.0 alla 0.24.0, una pull request con funzioni nuove per rilascio.
- **Moduli del Fascicolo**: non toccati, stessa impronta della 0.24.0; minimatch non è fra le librerie dei moduli.

**D358 · Dimostrazione con WebKit: le due cadute ripassate prima della pull request #97 (5/12/2026).** Ripassate le esecuzioni rosse dopo l'ultima unione (D304): due cadute della prova della dimostrazione con WebKit. In tutte e due l'altra esecuzione dello stesso commit era verde.

- **«Ricomincia da capo» da una pagina interna**, sul commit dell'unione della #96 (ramo della sessione di prima). Dopo 90 secondi la pagina mostrava ancora «Avvio il database nel browser…», senza errori; il primo avvio aveva preso 7,9 secondi. È la caduta di D234: allora non si sapeva che cosa mostrasse la pagina, ora sì. Causa probabile: il pulsante ricaricava la pagina senza fermare il Worker con il database (circa 60 MB), così con WebKit il database nuovo partiva mentre il vecchio era ancora in memoria. In più il ponte non aveva un limite all'avvio: un Worker fermo senza errori lasciava la pagina ferma per sempre. Correzione:
  - il pulsante ferma il Worker prima di ricaricare;
  - dopo lo scaricamento, se il servizio resta 60 secondi senza notizie, il ponte ferma il Worker e riparte una volta da capo;
  - se si ferma una seconda volta, compare l'errore con il motivo;
  - lo scaricamento resta senza limite, perché su una rete lenta può durare.

  Quattro prove con un Worker finto, tre sabotaggi.

- **Il clic su «ICD-10-IM» nelle voci cliniche**, sulla pull request #97. Dopo «Registra» la pagina ricarica la cartella e il problema nuovo entra nella testata. La testata può andare a capo e spostare il modulo sotto il clic che segue. Ora la prova aspetta il problema nella testata e nell'elenco prima di proseguire.
- **Non provato**: WebKit, che qui non c'è; le cadute non si riproducono a comando, quindi la conferma viene dalle prove su GitHub. Che la prima causa sia il database vecchio ancora in memoria è un'ipotesi; il limite all'avvio vale comunque.

**D359 · Prova di accessibilità: «Ordina» sotto il campo di ricerca, con il Chromium della CI (5/12/2026).** Sulla pull request #97 la prova «Lint, tipi e prove» è caduta quattro volte, con due esecuzioni su ciascuno dei commit `2ccc7ed` e `31f815e`. È caduta sempre nella prova dell'interfaccia «tipo di terapia sulla riga (D283)»: axe trovava troppo piccolo il bersaglio di «Ordina» dei farmaci prescritti (D355). Qui la prova passava.

- **Causa**: nella CI si usa il Chromium di Playwright 1.63.0 (153); quello in `/opt/pw-browsers` è più nuovo (158). Con il 153, scaricato in una cartella a parte, la caduta si rifà anche qui. Dopo i clic la colonna della ricerca resta in fondo. Il campo di ricerca, che resta in vista mentre si scorre (D274), copre 32 px dei 44 di «Ordina»: axe trova 11,6 px liberi invece di 24. Con il 158 il campo lo copriva per 11 px. Il programma non ha un difetto: ciò che passa sotto il campo di ricerca si raggiunge scorrendo, come vuole D274.
- **Scelta**: nella prova, mentre axe controlla, gli elementi che restano in vista mentre si scorre stanno al loro posto nella pagina; poi tornano come prima. La misura dei bersagli di 44 px non cambia. Il messaggio di axe ora dice il motivo per ogni elemento: su GitHub diceva solo la regola.
- **Strumento**: `scripts/browser-locali.sh chromium` scarica il Chromium del progetto nella cartella a parte, per rifare qui una caduta di Chromium della CI.
- **Prove**: con il Chromium della CI la prova cade senza la correzione e passa con la correzione (un sabotaggio); con quello di qui passa la serie intera.
- **Scartato**: spostare «Ordina», o non tenere più in vista il campo di ricerca. Si sarebbe cambiato D274 per un effetto della posizione dello scorrimento.

**D360 · Bozza del cruscotto del governo clinico: due proposte con dati inventati, in una pagina a parte (5/12/2026).** Prima di costruire il cruscotto si fa vedere a Simone una bozza grafica (`CLAUDE.md`, punto 2; D293). È in `docs/bozze/cruscotto/`, pubblicata come pagina privata: https://claude.ai/artifact/FRZeMBbndfJM66ZauAaRjf.

- **Che cosa**: la pagina «Archivio › Governo clinico», con archivio, obiettivi dell'anno e data; una frase che riassume; quattro numeri; la legenda; cinque aree (obiettivi dell'AFT, screening oncologici, vaccinazione antinfluenzale, malattie croniche, completezza della cartella) e le scadenze della rendicontazione. Due impaginazioni sugli stessi dati: A, una scheda per area; B, una tabella unica con il dettaglio a lato.
- **Confine** (D293, D294): solo conteggi; in «Come si conta» la definizione, la fonte, chi l'ha scritta e la versione; il confronto con l'AFT solo con la mediana e il valore dell'AFT nell'insieme; nessun elenco di pazienti da richiamare, solo elenchi di atti fatti. Colori del programma (D69): blu per il valore, nero per la mediana, tratteggio per soglie e obiettivi; ogni stato con simbolo e parola.
- **Valori**: inventati i dati e l'obiettivo d'esempio del 70 %; dalle fonti soglie, compensi e scadenze (AIR 2024, artt. 16, 17 e 37, cc. 6 e 7; accordo dell'8/4/2026; circolare per la stagione 2026-2027, par. 4.4.3; ACN, allegati 8 e 9, art. 6, c. 1), ricontrollati sui testi scaricati.
- **Forma**: una pagina HTML a sé, con i caratteri e i marchi copiati identici dai pacchetti e pubblicati con la pagina (nessuna CDN); nel repository non entrano una seconda volta. Scartato il tipo «Design» di claude.ai: il programma ha già colori e caratteri nel codice, la bozza resta nel repository e si prova qui.
- **Prove**: Chromium a 1280, 720 e 400 px, senza errori né scorrimento orizzontale. Corretti nelle prove: il menu che si stringeva sugli schermi stretti, il contatore delle ricette, le etichette delle soglie sovrapposte (su due righe quando non c'è spazio) e gli stati lunghi nella tabella (in B la forma breve, la frase intera nel dettaglio). Non provati: WebKit, Firefox, lettori di schermo, la cornice di claude.ai.
- **Risposte della fermata (5/12/2026)**: proposta A, una scheda per area; si tengono anche malattie croniche, completezza della cartella, scadenze della rendicontazione e compensi in euro; la pagina è «Archivio › Governo clinico»; la vedono medico e segreteria.

**D361 · Governo clinico: indicatori come dati, conteggi per archivio, confronto con l'AFT (5/12/2026).** Il cruscotto della bozza scelta (D360, proposta A), costruito nella pagina «Archivio › Governo clinico» (`docs/governo-clinico.md`).

- **Indicatori come dati**: nel nucleo il catalogo nazionale (`packages/reference/data/governo-clinico/`, versione 2026-12-05.1): i vaccinati di 65 anni e più, con gli obiettivi della circolare per la stagione 2026-2027 (par. 4.4.3: 75 % minimo, 95 % ottimale), e la completezza della cartella (fumo; peso e pressione negli ultimi 24 mesi), con definizioni del programma. Nel pacchetto del Piemonte (`regions/piemonte/data/governo-clinico/`) l'AIR 2024: obiettivi di processo e di risultato dell'AFT (artt. 16 e 17) e screening oncologici (art. 37, c. 6, con fasce e compensi), «da completare» finché l'ASL non dà obiettivi e criteri; la categoria dei vaccinati sotto i 65 anni (art. 37, c. 7); diabete (250) e scompenso (428) con i codici dell'allegato 8 del DPCM LEA; BPCO e osteoporosi «da completare», perché l'allegato 8 non dà i codici della BPCO e non ha l'osteoporosi.
- **Che cosa dice ogni indicatore**: che cosa misura, chi si conta, su quali assistiti, periodo, fonte, autore, soglie e fasce della fonte. Il catalogo ha l'atto, chi l'ha scritto e quando, chi l'ha controllato (vuoto: nessuno, ancora) e la versione, che va nel registro e nel CSV. Il calcolo è uno fra pochi tipi chiusi: una quota, con la popolazione per età e un criterio (problema ICD-9-CM aperto, misura recente, fumo scritto, vaccinazione della stagione), o la categoria dei vaccinati. Niente formule libere: una definizione non può chiedere un elenco di pazienti. Il caricamento si ferma se un indicatore ha insieme il calcolo e «da completare», soglie fuori scala o fuori ordine, un doppione, un'area che non c'è, una misura che il programma non registra.
- **Stato**: dalla soglia più alta raggiunta («Raggiunto»); sotto la prima, la frase della fonte (per esempio «Sotto il 75 % minimo»). Per la categoria dei vaccinati, quante ne mancano, da sistemare prima dell'invio dell'elenco. Ogni stato con simbolo e parola (D69).
- **Confronto con l'AFT**: solo numeri e solo con il consenso. Ogni medico dell'AFT sceglie nella pagina dell'AFT se condividere i conteggi dei suoi archivi (`aft_member.shares_counts`, migrazione 0085; il consenso cade quando esce dall'AFT). Chi condivide vede la mediana dei medici che condividono e il valore dell'AFT nell'insieme, che somma numeratori e denominatori di tutti, come la verifica dell'AIR (art. 16, c. 4); solo con almeno tre medici con assistiti da contare, perché con due la mediana direbbe il valore dell'altro. Chi non condivide non vede il confronto.
- **Scadenze della rendicontazione**: la distinta delle prestazioni aggiuntive del mese (entro il 15 del mese dopo; ACN, allegato 6, c. 4), i riepiloghi degli accessi a domicilio con il giorno del catalogo delle cure domiciliari (D353), l'elenco dei vaccinati antinfluenzali entro il 31 gennaio (AIR, art. 37, c. 7; D354), ognuna con il conteggio degli atti registrati e l'avviso se qualcosa va sistemato.
- **CSV per l'ASL**: una riga per indicatore, con codici, numeratore, denominatore, percentuale con la virgola, stato, mediana e valore dell'AFT, fonte e versione del catalogo; «;» e BOM, come gli altri CSV. Nessun nome di paziente.
- **Chi lo vede** (D360): permesso nuovo `clinical_governance.read`, al titolare sul suo archivio e alla segreteria; non a chi ha solo l'accesso concesso all'archivio, né al sostituto. Ogni lettura e ogni CSV vanno nel registro con l'archivio, il giorno e la versione del catalogo, senza pazienti; i rifiuti con il motivo. Il giorno è oggi o un giorno passato, mai uno futuro.
- **Dimostrazione**: nei dati inventati il fumo, il peso e le vaccinazioni della stagione con le categorie, perché le schede non siano vuote.
- **Prove**: 11 sul servizio con il database (archivio e scelta a un giorno passato, problemi per stato, misure, fumo, vaccinazioni e categorie, confronto con due e tre medici e con il consenso, permessi, registro, CSV), 8 sui cataloghi, una nel browser con axe; i sabotaggi sono nel registro.
- **Scartato**: le formule nei dati, troppo potenti per un catalogo che scriveranno altri; il confronto con i nomi dei colleghi (D161: solo numeri); l'importo in euro calcolato per il medico, che dipende da come l'ASL somma i casi delle fasce (da chiedere): i compensi si leggono come li scrive l'accordo.

**D362 · Governo clinico: chi si conta (5/12/2026).** Le regole del conteggio, uguali per ogni indicatore, nel motore del nucleo (`apps/api/src/governance/engine.ts`).

- **In carico al giorno**: il paziente è nell'archivio alla fine di quel giorno (ricostruito dagli spostamenti: l'archivio di partenza del primo spostamento dopo il giorno, se c'è, altrimenti quello di oggi); ha una scelta del titolare dell'archivio in corso quel giorno (iniziata, non finita, non annullata; la scadenza della scelta temporanea non si guarda, quindi i temporanei contano); è vivo quel giorno. I pazienti dell'archivio senza una scelta in corso non entrano nei conteggi: la pagina dice quanti sono.
- **Problemi aperti**: voce non annullata, iniziata entro il giorno; attivi, ricorrenti e intermittenti se non risolti entro il giorno; risolti e non attivi solo se risolti dopo; i sospetti mai, come nel Profilo (D313). Il codice è l'ICD-9-CM del problema o, per un problema in ICD-10-IM, quello scelto dal medico (D311); si confronta il prefisso senza il punto (250 comprende 250.00).
- **Misure**: l'ultima di ogni misura chiesta, scritta nei mesi della definizione fino al giorno. Nel database la misura ha il nome che legge il medico («Peso»), non la chiave: il motore traduce con l'elenco dei parametri del dominio. Una prova che scriveva le chiavi direttamente nel database non se ne accorgeva; ora la prova registra le misure dal servizio, come l'interfaccia.
- **Fumo**: una voce sullo stile di vita con il fumo a sì o no, entro il giorno; «non noto» non conta.
- **Vaccinazione antinfluenzale**: della stagione del giorno, fatta entro il giorno, chiunque l'abbia scritta, anche in un altro archivio prima di uno spostamento. La categoria si conta sull'elenco della stagione dell'archivio (D354), per chi aveva al più 64 anni il giorno della vaccinazione.
- **Età** compiuta al giorno del calcolo. Le voci riservate contano, come numeri; le annullate no.

**D363 · La pagina del governo clinico: che cosa cambia dalla bozza (5/12/2026).**

- **Quattro numeri** in cima, in forma generale: assistiti in carico, indicatori con un avviso, indicatori da completare, prossima scadenza. Nella bozza due erano lo screening e la vaccinazione: sono indicatori del pacchetto del Piemonte, e la pagina, che è del nucleo, non li può nominare (D288). La frase in cima è la riga di stato, con gli assistiti in carico e i pazienti senza scelta in corso.
- **«Come si conta»** si apre sul posto, con definizione, fonte, chi l'ha scritto e versione del catalogo; nessuna finestra sopra la pagina.
- **Soglie**: tratteggio sulla barra e le etichette in una riga di testo sotto («scala da 0 a N %»), che non si sovrappongono a nessuna larghezza.
- **Prevalenze** con un decimale su una scala del 10 %, come nella bozza; oltre la scala la barra è piena e il numero resta quello giusto.
- **Dove**: la sezione «Governo clinico» dell'archivio e un collegamento nei riepiloghi.
- **Prove**: Chromium in locale, con axe; WebKit e Firefox nelle prove su GitHub. Non provati i lettori di schermo.

**D364 · Le prestazioni aggiuntive fatte con un altro programma nell'importazione (5/12/2026).** Punto 2 di `CLAUDE.md` e D287.

- **Destinazione nuova** «Prestazioni aggiuntive (PPIP)», nel menu della distinta del mese: paziente, data, codice della voce, quantità (1 se manca), luogo (obbligatorio, perché decide la voce e la distinta), estremi dell'autorizzazione, note e la colonna facoltativa «Già inviata all'ASL». Chiave naturale: data, codice e quantità.
- **Gli stessi controlli della registrazione a mano**: voce del catalogo in vigore quel giorno, autorizzazione per le voci che la chiedono, non nel futuro, non dopo il decesso, paziente nell'archivio in cui si importa quel giorno (D240). La riga che non li passa si scarta con il motivo, senza fermare le altre. Voce e compenso si fotografano dal catalogo, come a mano: il compenso non si legge dal file, perché lo decidono gli accordi.
- **Già rendicontata?** Lo dice il file. Se non lo dice, sì quando la distinta del suo mese scadeva (il 15 del mese dopo) prima del giorno dell'importazione. Motivo: chi cambia programma ha già mandato con quello le distinte dei mesi chiusi, e mandarle di nuovo chiederebbe all'ASL un pagamento doppio. Le prestazioni dei mesi con la distinta ancora aperta entrano nella distinta, con un avviso nel rapporto: se l'altro programma le aveva già mandate, lo si dice nel file, o si annullano. Se il file dice che non è partita una prestazione di un mese con la distinta già scaduta, entra in quella distinta con l'avviso della scadenza: decide il medico se mandarla.
- **Rendicontate con l'altro programma** (`reported_elsewhere`): restano in cartella come storia, fuori dalle distinte; non si annullano dal programma, come quelle partite: la correzione si chiede all'ASL. Il database impedisce che partano con una distinta e tiene fermi l'importazione, il programma e il segno (migrazione 0086).
- **Da rendicontare**: nella distinta del loro mese, con la nota «Importata da un altro programma» finché non partono.
- **Doppioni**: una prestazione con lo stesso paziente, giorno e voce già in cartella, non annullata, risulta «già presente». A mano due prestazioni uguali lo stesso giorno restano possibili (`docs/ppip.md`); nell'importazione la stessa riga può arrivare due volte (stesso file, o prestazione già registrata a mano), e si sceglie di non scriverla di nuovo.
- **Annullamento dell'importazione**: annulla anche le prestazioni, finché nessuna è partita con una distinta o è in partenza; dopo, l'importazione non si annulla più per intero.
- **La nostra esportazione** si reimporta con le prestazioni aggiuntive: quelle partite, in partenza o già rendicontate altrove arrivano come «già inviate».
- **Rilascio 0.26.0**, con la Y perché ci sono funzioni nuove (D306): comprende anche il governo clinico (D361–D363), la cui pull request (#99) non aveva cambiato il numero, come in D357.

## D365 – Gestione integrata del diabete: i livelli appropriati di performance (5/12/2026)

Richiesta di Simone: i LAP della gestione integrata del diabete (GID) dell'AIR del Piemonte, con il periodo dal 1/8/2024 al 31/7/2026 e «AFT» al posto di «équipe» dal 1/8/2026. Fonti: l'accordo regionale del 21/7/2008 (D.G.R. 27/10/2008, n. 40-9920, Bollettino n. 45 del 6/11/2008, allegati B, C e D, pagine 39–49 della scansione, mandata da Simone), la norma transitoria 5 dell'AIR 2024 e l'accordo dell'8/4/2026 (D.G.R. 23-2480/2026, p. 7). Lette per escludere cambiamenti: D.G.R. 18-2663/2011 (consolida il modello a regime, senza toccare i LAP), D.D. 1112/2021 (proroga per il solo 2021; conferma i termini ordinari: invio entro il 30 settembre, pazienti seguiti al 30 luglio), D.D. 2416/2022 (percorso clinico PSDTA-DM, con indicatori dell'ASL dai registri regionali, non dei medici), L.R. 11/2026 (enti del terzo settore). Il calcolo è nel pacchetto del Piemonte (`governo-clinico/gestione-integrata-diabete.json`); il nucleo ha solo il meccanismo (regola 9).

1. **Chi si conta.** Diabetici di tipo 2: un problema aperto con un codice ICD-9-CM 250.x0 o 250.x2 («tipo II o non specificato» nel catalogo 2007), dai 18 anni. Fuori il diabete in gravidanza (648.0) e quello gestazionale (648.8). Il tipo 1 resta fuori per i codici; il diabete secondario nel 2007 non ha un codice suo, e resta al giudizio del medico con l'adesione. In gestione integrata: una voce di rete di patologia in corso quel giorno con un nome fra quelli in uso della regione («Gestione integrata del diabete» e varianti), letto senza maiuscole, accenti e spazi doppi. Una voce sospesa non conta; una conclusa o interrotta conta fino al giorno in cui finisce. I nomi in uso si propongono nel modulo della rete.
2. **Dodici mesi.** Tutti gli indicatori guardano ai 12 mesi prima del giorno del conteggio, anche il BMI e la circonferenza vita, per cui il testo non dice i mesi. Per l'obiettivo 3 conta l'ultimo valore registrato in quei mesi; per la pressione (3.3) l'ultima sistolica e l'ultima diastolica, ciascuna entro la sua soglia.
3. **Esami per codice LOINC e unità**, dal dizionario del Ministero (versione 2.82). L'emoglobina glicata ≤ 7,5 % vale per i codici in percentuale (NGSP: 4548-4, 17856-6, 4549-2) e ≤ 58,4 mmol/mol per il 59261-8 (IFCC): con l'equazione dell'NGSP 58,4 mmol/mol è 7,49 % e 58,5 è 7,50 %. I risultati in JDS/JSCC o in frazione di massa pura contano solo come «registrati». Il colesterolo LDL ≤ 130 vale in mg/dL. Un valore non numerico o in un'altra unità non conta per le soglie. Gli esami annullati non contano.
4. **Profilo lipidico**: l'LDL, oppure colesterolo totale, HDL e trigliceridi insieme (da cui l'LDL si calcola).
5. **Diabetici ipertesi** (3.3): un problema aperto da 401 a 405.
6. **Punti a soglia raggiunta**: tutti i punti dell'indicatore dal LAP in su (con una tolleranza di 10⁻⁹ per la virgola mobile), nessuno sotto o senza assistiti da contare. Il totale è la somma; la fascia viene dalla tabella dell'allegato D (300–599, 600–799, 800–1000), con gli importi stampati, individuali e di gruppo. La tabella ha un asterisco senza nota: l'unità degli importi non è scritta, e il programma non calcola euro.
7. **Punteggio di gruppo.** Per l'accordo è la media dei punteggi dei medici del gruppo. Si mostra solo nei periodi dell'AFT (dal 1/8/2026), con il consenso e da tre medici che condividono i conteggi, contando i medici con diabetici da contare (D361). Nel periodo dell'équipe no: il programma non ne conosce la composizione. Una media fra due fasce (599,5) resta in quella sotto.
8. **Periodi**: dal 1/8/2024 al 31/7/2026 «équipe» (AIR 2024, norma transitoria 5, prolungata dall'accordo dell'8/4/2026); dal 1/8/2026 «AFT», un anno dal 1° agosto come nel ciclo dell'accordo del 2008.
9. **Dichiarazione** (allegato B): entro il 30 settembre dell'anno in cui il periodo finisce, con i diabetici seguiti al 30 luglio, fra le scadenze. Fino al 30 settembre la scadenza è quella del periodo appena finito. Prima del 30 luglio la scadenza mostra il punteggio del giorno; dopo, il giorno dei dati, che il conteggio a quella data dà. La dichiarazione dell'équipe o dell'AFT del referente (allegato C, entro il 15 ottobre) è nella nota dell'area. La fine del periodo (31 luglio) e il giorno dei dati (30 luglio) vengono da atti diversi: lo si fa confermare all'ASL.
10. **Circonferenza vita** fra le misure del nucleo, in centimetri. Il Profilo Sanitario Sintetico non la porta: i moduli del CDA2 non cambiano.
11. **Nomi in uso delle reti**: il catalogo delle reti della regione può dare i nomi in uso, che il modulo propone; il testo resta libero.
12. **Quota di qualità** `gid-registrata`: i diabetici di tipo 2 con la gestione integrata registrata, senza punti e senza confronto, per vedere quante adesioni mancano in cartella.
13. **Schema generale** (nel nucleo): popolazioni ed esami con un nome nel file, criteri `popolazione`, `esami` (uno fra più gruppi), `ultimo_esame` (soglie per codice e unità) e `ultime_misure`; il `punteggio` dell'indicatore e dell'area, i `periodi` e la `dichiarazione` dell'area. Le prove controllano i riferimenti, la soglia dei punti fra le soglie, la somma dei punti uguale al massimo, periodi e fasce in ordine.
14. **Non fatto**: i dati per paziente della scheda A1 vanno al sistema informativo regionale della GID (D.G.R. 36-11958/2009, server dell'ASL VCO). È un'integrazione senza specifiche pubbliche: è una domanda per il CSI e per l'ASL, non una tabella da stampare.

**D366 · Strumenti con l'intelligenza artificiale: risposte della fermata sulla bozza (5/12/2026).** Bozza in `docs/bozze/strumenti-ia/` (pagina privata https://claude.ai/artifact/UADVbSDEeUUwDfsCVmZz1x), con i tre strumenti di D290, le regole comuni e che cosa resta fuori (D293, D294). Risposte di Simone con il pulsante:

1. **Bozza**: «Va bene, costruisci (Consigliata)». Si costruiscono i tre strumenti come nella bozza, con il servizio simulato (regola 7), le prove e i sabotaggi.
2. **Ricerca**: «Solo i passi delle fonti (Consigliata)». La risposta è fatta dei passi delle schede tecniche e delle linee guida come sono stampati, con la sezione, la data del documento e il collegamento alla fonte; il programma non scrive testo suo. La variante con il riassunto non si fa.
3. **Segreteria**: «Sì, prepara (Consigliata)». La segreteria può avviare la lettura di un referto; i valori entrano in cartella solo con la conferma del medico (titolare o sostituto autorizzato), come per le ricette (regola 5). Nel registro restano chi ha avviato la lettura e chi l'ha confermata.
4. **Ordine**: «Prima i valori dei referti (Consigliata)», poi i codici ICD-9-CM dal testo, poi la ricerca. I valori registrati servono anche agli indicatori del governo clinico (D361, D365).

Restano come in D290: il medico conferma sempre; gli strumenti sono spenti per difetto e li accende l'amministratore dello studio; il fornitore vero nell'UE e la valutazione d'impatto sulla protezione dei dati (GDPR, art. 35) si decidono prima di collegarlo; la ricerca non usa i dati del paziente, e prima di usarla si scrivono le condizioni d'uso delle fonti (collaudo, M8).

**D367 · Intervalli delle linee guida accanto agli esami e alla pressione (5/12/2026).** Osservazione di Simone alla fermata di D366: «valori ematochimici e PA in teoria potrebbero riportare i range delle linee guida». Alla domanda con il pulsante su come mostrarli restando fuori dal dispositivo medico, la risposta: «un qualcosa di graficamente carino, che riporti i range uguali per tutti, e ovviamente il risultato degli esami del laboratorio. Se ritieni che il pulsante con i passi sia da inserire, proviamo ad integrarlo. Non facciamo solo doppioni».

1. **Che cosa**: accanto al risultato dell'esame (valore, unità e intervallo stampato dal laboratorio, come oggi) e alla misura della pressione, una scheda grafica con gli intervalli della linea guida per quell'esame: una banda a tratti con le classi e i valori come sono scritti nella fonte, uguale per ogni paziente. Tinte di blu progressive, non verde, giallo e rosso, che sarebbero un giudizio.
2. **Una sola fonte, niente doppioni**: gli intervalli sono dati versionati con fonte, sezione, versione e data, come le regole. La scheda li disegna; «Leggi il passo» apre il passo della stessa fonte nella ricerca (D290, D366), dallo stesso dato.
3. **Il confine** (regola 3, D71, D294): il programma non mette il valore del paziente sulla banda, non sceglie la classe o l'obiettivo del paziente (per esempio dal suo rischio cardiovascolare), non colora né segna il valore. Il valore sulla banda sarebbe il confronto «sopra» o «sotto» escluso da D71 e D294, in forma di disegno. Il medico legge il valore e la scheda; il confronto lo fa lui. È la stessa scelta della posologia della scheda tecnica, mostrata come riferimento senza giudizi (R12).
4. **Quali esami**: solo quelli con una fonte ufficiale o una linea guida che si scarica e si verifica, con le sue condizioni d'uso (collaudo, M8). Da cercare e verificare nella sessione che la costruisce, per l'LDL, l'emoglobina glicata e la pressione; nessun valore scritto a memoria.
5. **Ordine**: prima si aggiorna la bozza con la scheda e gli intervalli veri, per il via di Simone; poi si costruisce con i valori dei referti (D366).

**D368 · Esami del sangue: una scheda per esame, con l'andamento (5/12/2026).** Domanda di Simone dopo D367: il valore del paziente su una barra colorata, per i vari esami del sangue. Il valore messo dal programma su una barra a classi colorate è il confronto escluso da D71 e D294: farebbe del programma un dispositivo medico (regola 3), e i requisiti chiedono il consulente regolatorio anche solo per evidenziare un valore fuori dall'intervallo del laboratorio. Risposta di Simone con il pulsante: «ok schede con andamento».

1. **La scheda**: per ogni esame il valore grande, l'unità, la data, l'intervallo stampato dal laboratorio e, se il referto lo stampa, il segno del laboratorio (asterisco, H, L) com'è scritto, come testo del laboratorio; sotto, il grafico dei valori del paziente nel tempo, in blu, come quello dei parametri (D118); aperta la scheda, la banda delle linee guida di D367, con il passo della fonte.
2. **Trascrizione, non giudizio**: Simone ha chiesto se mostrare il valore non sia «semplicemente la trascrizione del referto». Sì: il valore e ciò che il laboratorio stampa sono la trascrizione. Il giudizio è ciò che il programma aggiungerebbe da sé: un colore, una posizione su una barra a classi, una freccia, «fuori obiettivo». Nessuno di questi dipende dal valore.
3. **La barra colorata con il valore** non si fa. Se Simone la vuole, è una domanda per il consulente regolatorio, accanto a quella dei requisiti sui valori fuori dall'intervallo.
4. **Il segno del laboratorio**. Precisazioni di Simone: «un riferimento, esattamente come indicato sul referto, che indica se nei range o fuori, non è giudizio, è solo trascrizione, giusto?»; poi, con il pulsante: «fai in modo che si comprenda che sia fuori range (se fattibile graficamente) laddove il referto già lo dica (cosa che presumibilmente accade sempre!). Il colore rosso era solo un esempio, valuta tu come farlo». Scelta: quando il referto segna il valore (asterisco, H, L, freccia, «fuori range»; nei referti elettronici l'interpretazione del laboratorio, `interpretationCode`, sistema di codifica 2.16.840.1.113883.5.83, prevista anche dallo schematron del Profilo Sanitario Sintetico 4.0 per gli esami di laboratorio), il valore è in grassetto e accanto c'è un'etichetta nel colore degli avvisi (arancio bruciato, D69), con il simbolo, la parola del segno («Alto», «Basso», «Fuori intervallo») e «dal referto». Nel grafico dell'andamento i punti segnati dal laboratorio hanno un contrassegno loro, spiegato sotto il grafico. Il rosso resta agli errori del programma (D69). Il segno si trascrive anche nella registrazione a mano e nell'importazione, quando il referto o il file lo portano. Se il referto non segna niente, nessun colore e nessuna etichetta: il confronto fatto dal programma resta escluso (D71). Cambiata da D369: il valore fuori dall'intervallo del referto si colora anche quando il referto non lo segna.

**D369 · Il valore fuori dall'intervallo del referto si colora; niente classe I per un confronto scelto dal programma (6/12/2026).** Domande di Simone: «se deve rientrare in Classe I e possiamo occuparci noi di tutto, posso essere d'accordo. Valutiamo.»; «è il referto a determinare quale sia il valore ad esempio dell'ALT (tanto per citare un esempio), non Folder. Folder riporta solo i dati indicati nel referto e il range delle linee guida non è determinato da Folder.»; «ti posso garantire che Next2 indica con un colore differente un valore fuori range. E non credo assolutamente sia dispositivo medico classe IIa». Ha mandato quattro PDF sugli intervalli di riferimento: «non so se possano essere utili». Letti (`docs/dispositivo-medico.md`, `docs/provenienze.md`): la regola 11 nel testo ufficiale italiano e l'ultimo testo consolidato del regolamento (9/11/2026), con l'allegato VIII invariato; nella MDCG 2019-11 rev. 1 la nota del punto f.1 (confrontare il risultato con i limiti fissati dall'utilizzatore, fare medie, convertire le unità e disegnare il grafico nel tempo cambiano solo la rappresentazione dei risultati e non fanno un dispositivo diagnostico in vitro) e il punto d.1 (nel monitoraggio gli avvisi su soglia possono essere dispositivo). La nota mancava nella lettura del 26/11/2026: sul colore Simone ha ragione.

1. **Il colore del fuori intervallo.** Il valore di un esame di laboratorio fuori dall'intervallo del referto ha il colore degli avvisi (arancio bruciato, D69), con simbolo e parola: «Sopra l'intervallo del referto», «Sotto l'intervallo del referto». Vale anche quando il referto non segna il valore; quando lo segna, resta l'etichetta di D368 con «dal referto». Il confronto usa i limiti stampati dal laboratorio, che chi registra il referto trascrive e il medico conferma (D366): sono i limiti fissati dall'utilizzatore della nota. Se l'intervallo è un testo o sono fasce con parole (negativo, dubbio, positivo), si trascrive la parola del laboratorio, senza calcolo. Cambiano D71, l'ultima frase del punto 4 di D368 e la voce di D294 sui valori fuori dall'intervallo del referto.
2. **Il limite delle linee guida, scelto dal medico.** La scheda della linea guida resta uguale per ogni paziente (D367). Proposta per la fermata della bozza: il medico sceglie per il paziente il limite che vale, dalla scheda (per esempio l'obiettivo dell'LDL della Nota 13 per la classe di rischio che stabilisce lui); il programma colora rispetto a quel limite e scrive chi l'ha scelto, quando e da quale fonte. Il programma non sceglie mai il limite dai dati del paziente: sarebbe un'informazione per decidere, regola 11, almeno classe IIa.
3. **La pressione** non è un risultato di laboratorio: la nota non la copre, e per il monitoraggio gli avvisi su soglia possono essere dispositivo (punto d.1). Resta la scheda di D367, senza colore.
4. **La classe I** per un confronto scelto dal programma non c'è: la regola 11 la lascia a «tutti gli altri software». Resta D294: fuori dal dispositivo, con queste scelte.
5. **Valori di riferimento e livelli decisionali.** Nei PDF di Simone: Giavarina, Dorizzi e Guerra (Riv Med Lab 2001) distinguono i valori di riferimento, che descrivono, dai livelli decisionali, la concentrazione sopra o sotto la quale si prende una decisione medica; Ceriotti (Biochimica Clinica 2015) scrive che un intervallo comune si adotta solo con un metodo standardizzato e una popolazione simile; Buoro e altri (Biochimica Clinica 2015) ricavano gli intervalli dell'emocromo su un analizzatore; l'elenco di microbiologia di un laboratorio (CDS.008, allegato 2, 2023) ha fasce con parole, legate ai reagenti. Quindi per ALT, emocromo e quasi tutti gli esami l'intervallo è quello del referto. Le schede delle linee guida danno livelli decisionali solo dove una fonte ufficiale li dà (lipidi, glicemia ed emoglobina glicata, funzione renale e pochi altri), ognuna da cercare e verificare. I PDF non entrano nel programma.

Fatto il 6/12/2026: il colore nelle pagine degli esami e delle voci cliniche, dove prima il valore era senza giudizio (`apps/web/src/pages/ExamsPage.tsx`, `apps/web/src/pages/ClinicalEntriesPage.tsx`, `packages/domain/src/clinical.ts`, la prova di `apps/api/test/destinazioni.test.ts`, il sabotaggio «Esami senza giudizio (D71)»), con prove, sabotaggio, dimostrazione e collaudo. Come si vede: il valore in grassetto, il simbolo dell'avviso e «Sopra» o «Sotto» nel colore degli avvisi (arancio bruciato), con «l'intervallo del referto» per chi usa un lettore di schermo; nelle voci cliniche la stessa parola nel riassunto. Si confrontano solo numeri, con l'intervallo del referto di quel giorno; un intervallo scritto come testo («< 200», «negativo») non si confronta; un numero con il punto e tre cifre («1.040») nemmeno, perché il punto può essere delle migliaia o dei decimali. La pressione resta senza colore.

**D370 · Lettura dei referti in PDF e delle scansioni, nel browser (6/12/2026).** Simone ha mandato due suoi referti di laboratorio in PDF: «Questi sono i miei ultimi esami. Fai una verifica con l'inserimento automatico in Folder importando il pdf»; poi: «non deve rifiutare pdf, nè scansioni». Oggi l'importazione rifiuta i PDF e le immagini, e la lettura dei referti (D366) non c'è. Risposte con il pulsante:

1. **Dove si legge**: «Nel browser, in locale (Consigliata)». I PDF con il testo si leggono con pdf.js; le scansioni (PDF senza testo, JPEG, PNG) con Tesseract, il riconoscimento del testo libero (Apache 2.0), con il modello italiano. Programmi e modello sono serviti dal nostro dominio (regola 8): il referto non esce dallo studio e nessun servizio esterno è chiamato (regola 7); la dimostrazione fa lo stesso nel browser. È il primo strumento di D366 (valori dei referti da validare), fatto senza il servizio di intelligenza artificiale; quello, simulato, resta per i referti che la lettura locale non riconoscerà, se serviranno.
2. **La prova con i suoi referti**: «ti autorizzo espressamente ad utilizzare i miei dati per fini utili alla programmazione, dunque la fai tu». Eccezione alla regola 1 per questa verifica: i due referti si leggono in locale, in una cartella temporanea cancellata alla fine; nulla nel repository, nelle prove, nella dimostrazione o nei log. Nel progetto entrano solo referti inventati. Il referto porta anche dati di altri (il medico che firma, con il codice fiscale), che l'autorizzazione di Simone non copre: un motivo in più per non conservarlo.
3. **Quando**: «Subito, prima della bozza (Consigliata)»: la bozza aggiornata con le schede delle linee guida (D367–D369) viene dopo.
4. **Dove**: «Continua qui».

Come resta D366: i valori letti sono una proposta; entrano in cartella solo quando il medico li conferma, e la segreteria può preparare la lettura (punto 3 di D366).

Come funziona (6/12/2026):

1. **Lettura del testo.** Il lettore (`packages/domain/src/lab-reading.ts`) riceve il testo con la sua posizione sulla pagina, da pdf.js o dal riconoscimento, e cerca la riga d'intestazione della tabella (esame, risultato, unità, valori di riferimento): dà le colonne. Ogni riga è una proposta con esame, valore, unità, minimo e massimo; un limite solo («< 200», «> 40») diventa il minimo o il massimo, un intervallo su più righe o con parole resta come testo («Oppure come è scritto sul referto»). Il titolo di una sezione si mette davanti al nome dell'esame (Emocromo: Globuli rossi); la nota in fondo alla riga si lascia, perché il file si allega. Il codice fiscale è quello con l'etichetta, non quello di chi firma (le righe con «firma», «dott.», «direttore» non contano); la data è quella del referto, poi del prelievo, poi dell'accettazione; il laboratorio è la riga dell'intestazione con «laboratorio», «analisi cliniche» e simili. Oltre 100 esami il lettore si ferma e lo dice.
2. **Le scansioni.** Le pagine senza testo e le immagini si riconoscono con Tesseract 7.0.0 e il modello italiano «fast» del progetto Tesseract, scelto su un referto vero trasformato in immagine (`apps/web/ocr/LEGGIMI.md`). La pagina si disegna alla risoluzione delle immagini che contiene, e almeno a 300 punti per pollice se ha le misure di un foglio, fino a 16 milioni di punti; si usa la linea di base di ogni riga, così le lettere che scendono sotto la riga non spostano le colonne. Correzioni per gli errori tipici del riconoscimento: l'intervallo con il trattino perso («70 99») si legge se il primo numero è minore del secondo, le unità «/I» e «/di» tornano «/l» e «/dl». Una parola letta con poca sicurezza segna la riga «da controllare», e così un valore con un numero di decimali diverso da quello dei limiti (13,9 letto «139» accanto a «12,0 - 16,0»).
3. **Il medico conferma.** Nella pagina degli esami «Leggi il referto dal file» riempie il modulo del nuovo referto: data, laboratorio, righe (aggiunte a quelle già scritte), con «da controllare» dove serve. Il codice fiscale del referto si confronta con quello del paziente: se non è lo stesso, o non c'è, il referto si registra solo dopo la casella «Ho controllato sul referto: è di questo paziente». Con «Registra il referto» gli esami si registrano come prima e il file si allega a una voce «referto» con il laboratorio, con la data, la riservatezza e l'oscuramento degli esami, nella stessa transazione; «Non allegare il file» lo toglie. Un file oltre 5 MB si legge ma non si allega.
4. **L'importazione non rifiuta più PDF e immagini.** Un PDF, un JPEG o un PNG scelto in «Importazione da altri programmi» si legge nel browser, non va al servizio; il paziente si trova dal codice fiscale del referto, o si cerca, e si apre la sua pagina degli esami con i valori letti. Il servizio d'importazione, che legge solo i dati strutturati, a un PDF o un'immagine risponde dove si leggono.
5. **Un difetto di Tesseract 7.0.0 aggirato.** Con il modello passato già caricato (`{ code, data }`), l'avvio del motore usa i dati al posto del nome della lingua. Il nostro Worker (`apps/web/ocr/ocr-worker.js`) corregge il messaggio prima di caricare quello di Tesseract. I valori predefiniti di Tesseract puntano a una CDN: noi passiamo sempre i nostri percorsi, e nella costruzione gli indirizzi si tolgono dal Worker di Tesseract e dal modulo dei valori predefiniti (`apps/web/vite-ocr.ts`), perché il codice servito non nomini CDN (regola 8); la costruzione si ferma se una versione nuova li scrive in un altro modo.
6. **Verificato** sui due referti di Simone, in locale e cancellati dopo: dal testo del PDF 49 esami su 49; dalle pagine trasformate in immagini, nel browser, 44 identici su 49, e negli esami riconosciuti nessun numero diverso. Il codice fiscale letto da una scansione può avere una lettera sbagliata (una D letta O): è segnato come non valido e il medico conferma il paziente.
7. **Due difetti trovati dalla prova nel browser e corretti.** Nella pagina degli esami le righe lette passate dall'importazione sparivano: con StrictMode, nelle prove e in sviluppo, gli effetti girano due volte al montaggio, e l'effetto della bozza ricordata rileggeva la memoria della scheda, che non aveva ancora le righe appena scritte. Lo stato ricordato (`usePersistentState`, D68) ora rilegge la memoria solo quando cambia la chiave, cioè il paziente; una prova lo controlla con StrictMode. Nel PDF di sole immagini il riconoscimento ha letto «O - 200» con la lettera O al posto dello zero: nelle righe lette da una scansione, e solo lì, una O in un numero (nell'intervallo, o nel numero all'inizio dell'esito) si legge come zero se senza non si legge un numero, e la riga è segnata «da controllare»; una O seguita da altre parole, come «O Rh positivo» del gruppo sanguigno, resta com'è. Nel testo di un PDF la O resta quella stampata.
8. **Fatta nella pull request successiva (D371)**: la preparazione della lettura da parte della segreteria (punto 3 di D366), con le letture in attesa nella cartella, l'elenco «Referti da confermare» in «Oggi», chi ha preparato e chi ha confermato nel registro, e le letture in attesa nell'esportazione completa.

**D371 · La segreteria prepara la lettura di un referto, il medico la conferma (6/12/2026).** È il punto 3 di D366 («la segreteria può avviare la lettura di un referto, il medico conferma») e il punto 8 di D370. Alla fermata dopo la #106 Simone ha risposto «Avanti con la seconda parte (Consigliata)» e «Continua qui».

Come funziona:

1. **Il permesso.** Azione nuova `lab_report.prepare`, «Preparare la lettura di un referto di laboratorio, che conferma il medico»: l'hanno la segreteria e il medico, nel suo archivio e in quelli che gli sono aperti. La conferma resta del medico, con `clinical.write`. La segreteria non legge gli esami già in cartella.
2. **La lettura preparata.** Chi prepara legge il file nel browser come in D370, dal testo o dalla scansione, controlla data, laboratorio e righe e la manda al medico con «Prepara per il medico». Con la lettura vanno le righe con «da controllare» dove la lettura non è sicura, il codice fiscale letto, il metodo (testo, scansione o tutti e due), le note per il medico e sempre il file: il medico controlla sul referto. Il codice fiscale si confronta come in D370: se manca o è diverso, chi prepara segna di aver controllato che il referto sia di quel paziente. Lo stesso file, con la stessa impronta, non si prepara due volte per lo stesso paziente finché la prima lettura è in attesa. Chi prepara non sceglie la riservatezza e i problemi: li sceglie il medico quando conferma.
3. **La conferma del medico.** Il medico apre la lettura dalla pagina degli esami («Letture in attesa del medico», «Apri per confermare») o da «Oggi». Il modulo del nuovo referto si riempie con le righe preparate, con «da controllare» dove serve, e il file si apre a parte con «Apri il file». Il medico corregge, sceglie riservatezza e problemi e, se il codice fiscale manca o è diverso, segna di nuovo la casella del controllo; poi «Conferma e registra». La lettura si apre da sola nel modulo: se il medico stava scrivendo altri valori non registrati, si mettono da parte e tornano quando chiude o conferma la lettura, così le righe di un altro referto non entrano con questa. In una transazione si scrivono gli esami come li ha lasciati il medico e la voce «referto» con il file allegato, e la lettura diventa confermata, con il riferimento alla voce. Il file passa all'allegato e ne resta una copia sola: quella della lettura si toglie solo quando l'allegato con la stessa impronta c'è.
4. **Scarto e ritiro.** Una lettura sbagliata non si cancella: il medico la scarta, o chi l'ha preparata la ritira, sempre con il motivo. La lettura di un altro la scarta solo il medico. Lettura e file restano, scartati, nel database e nell'esportazione.
5. **Chi ha fatto che cosa.** La lettura tiene chi l'ha preparata e quando, chi l'ha confermata o scartata e quando, e il motivo dello scarto. Ogni cambiamento va nella storia (`mmg_record_change`); ogni accesso va nel registro, anche quello negato, con i codici `lettura_referto_preparata`, `lettura_letture_referti`, `lettura_referto_confermata` e `lettura_referto_scartata`. Il database impedisce di:
   - cancellare una lettura;
   - modificare una lettura preparata (i valori li corregge il medico nella conferma, che scrive gli esami);
   - cambiare una lettura confermata o scartata;
   - aggiungere il file a una lettura non in attesa, o modificarlo;
   - togliere il file prima che sia passato al referto confermato.

   Un vincolo lega lo stato ai campi della decisione:
   - in attesa: nessuna decisione;
   - confermata: chi, quando e la voce del referto;
   - scartata: chi, quando e il motivo.

6. **«Oggi».** Per chi scrive in cartella, «Referti da confermare» elenca le letture in attesa negli archivi dove scrive, dalla più vecchia. Per ognuna ci sono paziente, data, laboratorio, esami e righe da controllare, chi l'ha preparata e quando. Il collegamento apre la pagina degli esami con la lettura. Per la segreteria l'elenco non c'è.
7. **Esportazione completa.** La tabella `lab_reading` entra con le altre tabelle del paziente. I file delle letture in attesa o scartate vanno nella sezione `letture_referti` del JSON, con le impronte, e nella cartella `letture-referti/` dello ZIP, con l'indice `letture-referti.csv`. Il file di una lettura confermata è l'allegato del referto. La versione dell'esportazione resta 2: si aggiungono una tabella e una sezione, e niente di quello che c'era cambia.
8. **Dimostrazione e collaudo.** Nella dimostrazione la segreteria ha preparato la lettura di un referto inventato in PDF per un paziente, e il medico la trova in «Oggi». Nel collaudo la voce è G32.

Prove:

- servizio: 9 prove (preparazione, controlli del codice fiscale, doppioni, permessi, conferma con correzione, scarto e ritiro, protezioni del database, «Oggi», esportazione);
- interfaccia: 3 prove;
- nel browser con Chromium: la segreteria prepara e ritira; il medico apre da «Oggi», corregge e conferma; con axe, i bersagli da 44 px e la vista tablet;
- dimostrazione: il medico apre il file nel visore e conferma;
- dieci sabotaggi, nel registro di `docs/avanzamento.md`.

Non provati: WebKit e Firefox in locale (li prova la CI) e i referti veri dello studio.

Caduta della CI nel giro 901, sullo stesso commit verde nel giro 902. Nella prova di D370 la «scansione» era una fotografia della pagina fatta da Chromium a ogni giro. Su una macchina della CI uno «0» dell'intervallo non è stato letto. La prova di D371, con lo stesso paziente, ha trovato le righe rimaste nel modulo e le ha mescolate con quelle della lettura: un difetto vero, corretto mettendo da parte i valori non registrati. La scansione ora è un'immagine fissa con dati inventati (`apps/api/test/e2e/immagini/`, con `genera.ts` e l'impronta nella prova delle provenienze): ogni macchina e ogni browser leggono lo stesso file.

**D372 · Bozza aggiornata: esami nel tempo e intervalli delle linee guida (6/12/2026).** È il punto 5 di D367, con la proposta del punto 2 di D369, per la fermata. Nella bozza `docs/bozze/strumenti-ia/` e nella pagina privata https://claude.ai/artifact/UADVbSDEeUUwDfsCVmZz1x c'è la parte «Esami nel tempo e intervalli delle linee guida», con dati inventati e coerenti tra loro (l'LDL con la formula di Friedewald, il filtrato con l'equazione CKD-EPI 2021).

1. **La scheda dell'esame** (D368): l'ultimo valore, l'unità, la data, l'intervallo del referto, il segno «Sopra» o «Sotto» nel colore degli avvisi come nel programma (D369) e il grafico piccolo dei valori nel tempo, con i punti fuori dall'intervallo del referto a rombo. Aperta: il grafico grande in scala con le date, i valori di ogni referto con il suo intervallo, le schede delle linee guida e, dove la fonte dà obiettivi, la scelta del limite.
2. **Le schede delle linee guida**, uguali per tutti, con fonte, sezione e pagina, lette sui file ufficiali (`docs/provenienze.md`):
   - LDL: obiettivi per classe di rischio della Nota 13 (< 130, < 115, < 100, < 70 con la riduzione di almeno il 50%);
   - emoglobina glicata: obiettivi della linea guida SID-AMD del 2025 (raccomandazioni 1.1, 1.2.1 e 1.2.2) e valori nella diagnosi degli Standard italiani 2018 (42–48 meritevoli di attenzione, ≥ 48 diabete);
   - glicemia a digiuno: valori nella diagnosi degli Standard 2018 (100–125 alterata glicemia a digiuno, ≥ 126 diabete);
   - filtrato glomerulare: categorie da G1 a G5 di KDIGO 2024, tabella 2;
   - pressione: classi della tabella 1 dell'ESH 2023, senza colore (D369, punto 3).

   Per colesterolo totale, HDL, trigliceridi e creatinina vale l'intervallo del referto (D369, punto 5). Tinte di blu progressive (D367). I nomi delle classi di KDIGO e dell'ESH li traduciamo noi: la sintesi italiana di KDIGO non li dà.

3. **Il limite scelto dal medico** (proposta di D369, punto 2): per l'LDL e l'emoglobina glicata, dove la fonte dà obiettivi, il medico sceglie un limite della scheda; il programma segna «Sopra» o «Sotto il limite scelto», lo disegna nel grafico e scrive chi l'ha scelto, quando e da quale fonte. Il programma non calcola la classe di rischio e non propone il limite. Per le soglie della diagnosi e per il filtrato non si sceglie niente: non sono obiettivi.
4. **«Leggi il passo»** mostra il testo solo dove si può riprodurre: la Nota 13, atto pubblico. Per le altre fonti il motivo e il collegamento: KDIGO ha la licenza CC BY-NC-ND 4.0, che esclude l'uso commerciale; la linea guida SID-AMD non dichiara una licenza; l'articolo dell'ESH ha tutti i diritti riservati; gli Standard 2018 vietano di riprodurne qualsiasi parte senza l'autorizzazione di AMD e SID. Per gli Standard la domanda della voce M8 del collaudo riguarda anche i valori; in alternativa, un'altra fonte pubblica con gli stessi criteri.
5. **La pressione con l'ESH 2023**: è la linea guida della società europea dell'ipertensione, con sei classi della pressione misurata in ambulatorio. La linea guida dell'ESC del 2024 usa tre categorie (non elevata, elevata, ipertensione), lette per ora su due articoli che la riassumono. Quale mostrare è una domanda per la Dr.ssa Rocca alla fermata.
6. **La prima parte della bozza** dice che la lettura dei referti è costruita, nel browser (D370, D371), e il referto d'esempio ha anche glucosio e filtrato; la variante della ricerca con il riassunto è segnata come scartata (D366, punto 2).

Provata con Chromium a 1280, 720 e 400 px: nessun errore, nessuno scorrimento orizzontale, schede, limite e passi funzionano. Non provati: WebKit, Firefox, lettori di schermo e la pagina dentro la cornice di claude.ai.

**D373 · Colori delle schede delle linee guida (6/12/2026).** Domanda di Simone sulla bozza di D372: «Nelle preview vedo scale di blu come colori... Non è meglio usare colori differenti? È voluto?». Era voluto (D367, punto 1): una scala verde, gialla e rossa sarebbe un giudizio sulla paziente; nel programma arancio, rosso e verde vogliono già dire avviso, errore ed esito (D69); un colore solo, dal chiaro allo scuro, si legge anche da chi non distingue il rosso dal verde. Però i blu chiari erano troppo vicini: contrasto fra fasce vicine 1,19, 1,31 e 1,43 fra le chiare, 2,51 e 2,12 fra le scure. Alla domanda con il pulsante Simone ha risposto: «Ok scale di colore. Se usassimo altre scale oltre al blu? Ad esempio i giallo che è l'altro colore principale di Folder stonerebbe?». A Simone è stato mandato un confronto di sei scale con gli stessi nomi e valori (classi ESH 2023; per l'ultima l'LDL della Nota 13): i blu di prima; blu più distinti; dal celeste al viola; dal giallo al blu; giallo per le prime classi e blu per le altre; scala blu con il giallo sulla fascia scelta dal medico. Seconda domanda con il pulsante, risposta: «Blu distinti + giallo medico (Consigliata)».

1. **La scala**: sei blu della tinta dei blu di SCRIPT (in OKLCH 270°; `#4D6BFE` è a 269,6°, `#1B237A` a 270,9°), con lo stesso contrasto fra fasce vicine, circa 1,62:1: `#ECF1FE`, `#AEBFEE`, `#7D93DB`, `#536CCB`, `#3348B2`, `#1E2B77`. Testo scuro `#0E1435` sulle prime tre, bianco sulle altre, con un contrasto del testo di almeno 4,8:1. Fra le fasce una linea bianca di 2 px. L'ordine dei colori è l'ordine della fonte, dalla classe più bassa alla più alta.
2. **Il giallo**: l'evidenziatore `#FFE45C`, con il testo scuro, solo sulla fascia che il medico sceglie come limite per la paziente, con la scritta «Limite scelto per questa paziente». Lì vuol dire «scelto», come la cartella attiva e i filtri scelti (D69), e la scelta è del medico, con nome, data e fonte (D369, punto 2). Vale se alla fermata si approva il limite scelto dal medico; altrimenti sulle schede il giallo non c'è.
3. **Escluse**: il giallo dentro la scala, perché vuol dire «in evidenza» e una fascia gialla sembrerebbe la classe scelta dal programma per la paziente (D367); dal giallo al blu, che nel mezzo passa per il verde, «esito»; giallo per le prime classi e blu per le altre, perché il passaggio segnerebbe un confine che non sempre è nella fonte (LDL, filtrato); dal celeste al viola, fuori dalla tavolozza di D69; il semaforo.

Provata con Chromium a 1280, 720 e 400 px: nessun errore, nessuno scorrimento orizzontale della pagina; la fascia gialla segue il limite scelto, per l'LDL e per l'emoglobina glicata, e sparisce con «Nessun limite»; fasce e righe separate da 2 px. A 400 px scorrono dentro la loro cornice, come prima, la tabella del referto d'esempio e quella della pressione. Non provati: WebKit, Firefox, lettori di schermo e la pagina dentro la cornice di claude.ai.

**D374 · Fermata del 6/12/2026 sulla bozza aggiornata (D372, D373) e ri-prescrizione delle visite e degli esami scelti.** Domande con il pulsante dopo i colori (D373), con le risposte di Simone:

1. **La bozza**: «Va bene, si costruisce (Consigliata)». Si costruisce nell'ordine di D366: prima i valori dei referti, con le schede degli esami e delle linee guida (D367–D369, D372, D373), poi i codici, poi la ricerca.
2. **Il limite scelto dal medico** (D369, punto 2): «sì applicato a tutti gli esami a cui si può applicare. Ovviamente il limite da inserire è opzionale». Scelta: il limite si può scegliere in ogni esame che ha la scheda di una linea guida con dei valori su cui fissarlo, oggi LDL, emoglobina glicata, glucosio e filtrato glomerulare, fra i valori della scheda; per difetto nessun limite. Cambia D372, punto 3, che lo teneva solo per gli obiettivi (LDL ed emoglobina glicata). Gli esami senza scheda (colesterolo totale, HDL, trigliceridi, creatinina) restano con l'intervallo del referto: un limite scritto a mano, senza una fonte, non c'è, perché il limite viene da una linea guida (D369). La pressione resta senza colore (D369, punto 3).
3. **La pressione**: «ESH 2023 (Consigliata)». La scheda accanto alle misure ha le sei classi della tabella 1 dell'ESH 2023.
4. **Visite ed esami già prescritti.** Richiesta di Simone del 6/12/2026: «tempo fa avevo chiesto se ci fosse la possibilità di riprescrivere un pacchetto di esami già prescritto in precedenza (ad esempio il gruppo di esami ematochimici fatti dal paziente qualche mese prima), con possibilità di aggiungere o rimuovere alcuni esami componenti il pacchetto o il gruppo di esami fatti». Poi l'esempio del comando «riprescrivi» di Next², che agisce su una o più visite o esami: «si spunta/no la/le voce/i interessata/e e il comando agisce sui selezionati». Next² suggerisce la funzione, non nome, testi o impaginazione (D89). C'erano «Rinnova» sulla ricetta intera (D278) e i pacchetti dello studio (D175), non la scelta delle singole voci. Risposta con il pulsante: «Subito, in questa sessione». Poi: «valuta tu se finire prima il discorso sugli strumenti dell'IA». Scelta: si chiude la fermata (questa decisione e l'unione della #108); poi la ri-prescrizione, che è una pull request e serve ogni giorno; poi gli strumenti con l'intelligenza artificiale, che sono più pull request. I due lavori non dipendono l'uno dall'altro. Il comando è descritto in D375.

**D375 · Visite ed esami già prescritti, di nuovo in ricetta (6/12/2026).** Richiesta di Simone (D374, punto 4): prescrivere di nuovo un gruppo di esami già prescritto, per esempio gli ematochimici di qualche mese prima, togliendo o aggiungendo voci; «si spunta/no la/le voce/i interessata/e e il comando agisce sui selezionati». Il comando di Next² che Simone ha portato come esempio suggerisce la funzione; nome, testi e impaginazione sono nostri (D89).

- **Dove.** In «Visite ed esami prescritti» ogni voce con il codice del catalogo ha una casella, e sotto le due tabelle «Prescrivi di nuovo» agisce sulle voci spuntate.
  - Solo il medico, come «Rinnova» (D278): la segreteria prepara solo le ripetizioni delle terapie croniche (D259). Il servizio la respinge, e il tentativo resta nel registro degli accessi (`ricetta_rinnovo_prestazioni`).
  - Per un paziente deceduto la ricetta non si prepara (D199).
  - Le voci senza il codice del catalogo, come le ricette fatte con un altro programma senza codice, non hanno la casella: si cercano nella ricetta.
- **Che cosa fa.** Le voci vanno nella ricetta specialistica in corso del paziente, e il programma la apre: il medico le rivede, toglie o aggiunge righe e firma. Non si manda niente da sé.
  - Dal catalogo in vigore oggi vengono codice del nomenclatore, descrizione, tariffa, ciclo e nota del nomenclatore. La voce che il catalogo di oggi non ha non va in ricetta, e il programma la dice.
  - Una riga per voce, con quantità 1; sedute e lettera della nota le sceglie il medico (D276).
  - Le voci già nella ricetta in corso, o fra le ricette che seguono, non si ripetono.
- **Più ricette.** Sulla stessa ricetta stanno al più otto prestazioni della stessa branca (R25), branche diverse vanno su ricette distinte (R27) e i cicli di medicina fisica e riabilitazione sono al più tre (R28, R29).
  - Il servizio divide le voci con le regole in vigore alla data, con le aggiunte della regione dello studio (`splitSpecialistLines`, `packages/rules/src/split.ts`). Ogni voce va nella prima ricetta dove le regole non la fermano, o in una nuova. I valori e i conti sono quelli delle regole: la divisione non li ripete.
  - Fermano come prima dell'invio i blocchi e gli avvisi che chiedono un motivo. Per i cicli oltre il terzo il motivo è la condizione del decreto del 20/10/1998, che solo il medico conosce: la divisione li mette su un'altra ricetta, e il medico può spostarli.
  - Senza catalogo le branche non si conoscono e le voci restano su una ricetta, come nei controlli prima dell'invio.
  - La prima ricetta è quella in corso: le voci nuove la raggiungono solo se le regole lo permettono, e le sue righe non si spostano. Se è preparata e non ancora finita, le voci vanno tutte nelle ricette che seguono; se è già finita si ricomincia da capo, come con «Rinnova».
  - Le altre sono le «Ricette che seguono», nell'editor sotto la ricetta, ricordate nella scheda del browser come la ricetta in corso (D68).
  - «Prepara la ricetta che segue» si può con la ricetta in corso finita (inviata, annullata o stampata) o vuota. Riprende accesso, priorità, quesito, esenzione, canale del promemoria e oscuramento di quella di prima, da controllare: per un gruppo di esami diviso in due sono gli stessi. «Togli le ricette che seguono» le lascia.
  - Niente bozze create dal servizio: nella pagina «Ricette» le bozze si firmano o si annullano e non si modificano, e il medico deve poter rivedere ogni ricetta prima della firma.
- **Prove**: `packages/rules/test/divisione.test.ts`, `apps/api/test/prestazioni-di-nuovo.test.ts`, `apps/web/test/di-nuovo.test.ts` e, nel browser, il percorso dalla pagina alla ricetta che segue (`apps/api/test/e2e/interfaccia.test.ts`). Sabotaggi, tutti rossi e poi verdi: la divisione senza R25; la divisione che non ferma gli avvisi; la guardia del servizio sulla lettura delle terapie; le voci fra le ricette che seguono ripetute; le voci messe nella ricetta in corso già preparata; nel browser, «Prepara la ricetta che segue» attivo prima che la ricetta in corso sia firmata.
- **Non provato**: con la Dr.ssa Rocca, sui gruppi di esami veri e sul catalogo vero. I pacchetti dello studio (D175) restano su una ricetta: la divisione si può dare anche a loro, ed è una domanda per la fermata.

**D376 · Allegati sulla singola voce: farmaci, visite ed esami (6/12/2026).** Domanda di Simone: «sulla scheda dei pazienti, che siano farmaci o prestazioni o esami), aprendo la singola voce con il "+" su Next2 si apre il menu dove si possono inserire anche allegati (ad es il referto dello specialista che giustifica la richiesta) da file o da scansione. All'inizio avevo mandato delle screen di esempio, ne hai tenuto conto?». Nelle note risultano le schermate del 18/11/2026, quelle dei cataloghi: il menu della voce non era fra le richieste annotate. Poi Simone ha mandato due schermate della scheda di un farmaco di Next², con la parte degli allegati: un elenco con data, ora, nome e dimensione, e i comandi per allegare un file, scansionare, aprire, cambiare il nome e cancellare. Lette solo nella conversazione e non salvate (D89): ne viene la funzione; nomi, testi e impaginazione sono nostri. I requisiti la prevedono già («Allegati: referti e documenti in PDF o immagine»; gli allegati fra i campi comuni della voce clinica). Oggi si allegano solo il referto dell'esecuzione nel seguito (D122) e il file del referto di laboratorio letto (D370, D371).

- **Dove.** Su ogni farmaco in terapia e su ogni farmaco, visita o esame prescritto, anche nella ricetta preparata e non ancora firmata, c'è «Allegati»:
  - l'elenco, con data, ora, nome e dimensione;
  - «Aggiungi un file», scelto o trascinato; dal tablet e dal telefono anche la fotocamera;
  - «Scansiona con il telefono» (D377) e lo scanner, con il programma sul PC (D378);
  - «Apri», «Cambia il nome» e «Togli», anche su più allegati scelti insieme.
- **Che cos'è.** L'allegato è un documento della cartella legato alla voce: si apre dalla voce e si vede nella cronologia; segue la riservatezza e l'oscuramento della voce; entra nell'esportazione con il file. Formati e controlli di D121: PDF, JPEG e PNG, tipo letto dai primi byte, file servito senza script.
- **Togliere, non cancellare.** «Togli» chiede il motivo: l'allegato esce dall'elenco e resta nello storico, come le altre voci (D121). Il documento finito nella cartella del paziente sbagliato è una domanda per la fermata: cancellarlo davvero, con il registro, o solo toglierlo.
- **Cambiare il nome.** Si cambia il nome che si vede; il file resta com'è e il nome di prima resta nello storico.
- **Chi.** Il medico allega, apre, cambia il nome e toglie. La segreteria prepara (regola 5): allega i documenti che riceve ai farmaci e alle prestazioni che vede, e li vede nell'elenco senza aprirli, come gli esami (D371). Ogni apertura di un allegato è un accesso alla cartella e si registra.
- **Limite.** I documenti scansionati passano facilmente i 5 MB di D121: il limite passa a 20 MB per file, per tutti gli allegati, scelta nostra; i file restano nel database.
- **Ordine.** Subito dopo la #109, prima degli strumenti con l'intelligenza artificiale (D374): gli allegati servono ogni giorno, e il telefono e lo scanner (D377, D378) li usano.

**D377 · Il telefono come scanner (6/12/2026).** Domanda di Simone: «riesci a trovare un modo per poter scansionare direttamente dal menu?». Le strade lette sono in D378. Alla domanda con il pulsante Simone ha scelto «PC e telefono (Consigliata)»: il programma sul PC e, senza installare niente, il telefono.

- **Come.** Nel menu «Allegati» di una voce, sul PC, «Scansiona con il telefono» mostra un codice QR. Il telefono lo inquadra e apre la pagina di scansione del programma: si fotografano le pagine, si guardano, si mandano. Sul PC il documento arriva nella voce, da guardare e confermare prima che entri in cartella.
- **Sicurezza.** Il codice vale per una voce sola, per un invio e per pochi minuti, ed è legato all'utente che l'ha chiesto. Il telefono non vede niente della cartella, nemmeno il nome del paziente. I file passano solo dal nostro servizio, nell'UE (regola 8).
- **Le pagine.** Le foto diventano un PDF nel browser del telefono. Il ritaglio della pagina e la correzione della prospettiva si provano nel browser: se non sono affidabili, la foto resta intera.
- **Sul tablet** la fotocamera si apre dal menu stesso, con «Aggiungi un file» (D376).
- **Non provato**: telefoni veri; li prova lo studio.

**D378 · Il programma per lo scanner sul PC (6/12/2026).** Stessa domanda di D377. Simone: in Next² il pulsante dello scanner dà l'avviso «server per stampa e scanner non presente», quindi serve un programma installato, anche se Next² è in cloud. Lo studio lavora oggi su Windows e passerà a un MacBook (risposta di Simone con il pulsante).

- **Strade guardate**, con le fonti lette il 6/12/2026:
  - dal browser lo scanner collegato al PC non si raggiunge: anche i prodotti commerciali per le applicazioni web lo comandano con un servizio installato sul PC;
  - lo scanner di rete parla un protocollo standard (eSCL), ma una pagina in cloud non ne può leggere la risposta: il browser vuole le autorizzazioni CORS, che lo scanner non dà. In più Chrome chiede il permesso dell'utente per le richieste alla rete locale e al PC stesso (Chrome for Developers, «New permission prompt for Local Network Access»). Verificato sulle regole dei browser, non su uno scanner vero;
  - NAPS2 SDK (https://www.naps2.com/sdk, https://github.com/cyanfish/naps2): comanda gli scanner con i driver WIA, TWAIN, Apple, SANE ed ESCL, su Windows, Mac e Linux; licenza GNU LGPL 2.1 o successiva (il programma NAPS2 è GPL 2.0).
- **Che cosa.** Un programma nostro, piccolo, per Windows e macOS, fatto con NAPS2 SDK. Ascolta solo sul PC stesso (127.0.0.1) e risponde solo alle pagine del nostro dominio, dopo l'abbinamento con un codice che mostra al primo avvio. Dal menu «Allegati» si sceglie lo scanner, il lato e i colori; le pagine arrivano come PDF e si allegano come un file scelto (D376). Chrome chiede una volta il permesso di accedere alla rete locale.
- **Fuori dallo stack.** Come `sync/` è in Python, il programma è in .NET, perché le librerie per gli scanner sono lì. Sta in una cartella sua; la CI lo costruisce per Windows e per Mac; le prove usano uno scanner simulato (regola 7); le licenze delle dipendenze entrano nella prova delle provenienze (D142) e nell'inventario dei componenti (D324).
- **Che cosa serve da Simone.** La firma del programma: un certificato di firma del codice per Windows intestato a SCRIPT e l'iscrizione al programma per sviluppatori di Apple, per la firma e la notarizzazione su Mac. Sono atti di SCRIPT, dopo la sua costituzione; senza firma il programma si prova lo stesso, con gli avvisi di Windows e di macOS.
- **Non provato**: uno scanner vero. Lo prova lo studio, prima su Windows con il suo scanner, poi sul MacBook.
- **Ordine.** Dopo gli allegati (D376) e il telefono (D377); poi gli strumenti con l'intelligenza artificiale.
