# Governo clinico

Il cruscotto del governo clinico misura e non decide (D293, D294). Per un archivio e un giorno conta quanti assistiti rispondono a una definizione scritta come dato, con la fonte. Non dà elenchi di pazienti né suggerimenti.

Decisioni: D360 (bozza e risposte della fermata), D361 (indicatori, confronto con l'AFT, scadenze, CSV, permessi), D362 (chi si conta), D363 (forma della pagina), D365 (gestione integrata del diabete: LAP, punti, periodi, dichiarazione).

## Dove si trova

- **Pagina**: «Archivio › Governo clinico» (sezione «Governo clinico» dell'archivio), con un collegamento nei riepiloghi. La vedono il titolare dell'archivio e la segreteria (D360), con il permesso `clinical_governance.read`. Chi ha solo l'accesso concesso all'archivio non la vede, e nemmeno il sostituto.
- **Servizio**:
  - `GET /api/governo-clinico/archivi`: gli archivi che chi guarda può leggere;
  - `GET /api/archivi/:id/governo-clinico?al=AAAA-MM-GG`: i conteggi;
  - `GET /api/archivi/:id/governo-clinico/esportazione?al=AAAA-MM-GG`: il CSV.

  Senza `al` vale il giorno di oggi; un giorno futuro è rifiutato.

- **Codice**:
  - `packages/reference/src/governance.ts`: schemi, caricamento e unione dei cataloghi, stato dalle soglie;
  - `apps/api/src/governance/`: catalogo dello studio, motore dei conteggi, rapporto e CSV;
  - `apps/api/src/http/governance-routes.ts`;
  - `apps/web/src/pages/ClinicalGovernancePage.tsx`;
  - il consenso dell'AFT in `apps/web/src/pages/AftSection.tsx`.
- **Dati**:
  - `packages/reference/data/governo-clinico/nazionale.json`, nel nucleo;
  - `packages/regions/piemonte/data/governo-clinico/air-piemonte-2024.json`, nel pacchetto del Piemonte, parte «reporting».

## Indicatori (versione 2026-12-05.1)

| Area                           | Indicatore                                    | Dove     | Fonte                                                                                                       | Oggi                                        |
| ------------------------------ | --------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Obiettivi dell'AFT             | Obiettivo di processo dell'anno               | Piemonte | AIR 2024, art. 16, cc. 2 e 3; art. 17, c. 5                                                                 | Da completare: lo dà l'ASL                  |
| Obiettivi dell'AFT             | Obiettivo di risultato dell'anno              | Piemonte | AIR 2024, art. 16, cc. 2 e 3                                                                                | Da completare: lo dà l'ASL                  |
| Gestione integrata del diabete | LAP 1.1–3.3 (11 indicatori, 1000 punti)       | Piemonte | Accordo del 21/7/2008 (D.G.R. 40-9920/2008), allegato D; AIR 2024, norma transitoria 5; D.G.R. 23-2480/2026 | Calcolato                                   |
| Gestione integrata del diabete | Diabetici di tipo 2 con l'adesione registrata | Piemonte | Definizione del programma                                                                                   | Calcolato                                   |
| Screening oncologici           | Eleggibili inviati allo screening             | Piemonte | AIR 2024, art. 37, c. 6 (fasce del 25, 40 e 60 %, compensi per caso)                                        | Da completare: criteri e invio              |
| Antinfluenzale                 | Assistiti di 65 anni e più vaccinati          | Nucleo   | Circolare 2026-2027, par. 4.4.3 (75 % minimo, 95 % ottimale)                                                | Calcolato                                   |
| Antinfluenzale                 | Vaccinati sotto i 65 anni con la categoria    | Piemonte | AIR 2024, art. 37, c. 7                                                                                     | Calcolato                                   |
| Malattie croniche              | Diabete mellito (ICD-9-CM 250)                | Piemonte | AIR 2024, art. 17, c. 7; DPCM LEA, allegato 8, 013.250                                                      | Calcolato                                   |
| Malattie croniche              | Scompenso cardiaco (ICD-9-CM 428)             | Piemonte | AIR 2024, art. 17, c. 7; DPCM LEA, allegato 8, 021.428                                                      | Calcolato                                   |
| Malattie croniche              | BPCO                                          | Piemonte | AIR 2024, art. 17, c. 7                                                                                     | Da completare: l'allegato 8 non ha i codici |
| Malattie croniche              | Osteoporosi                                   | Piemonte | AIR 2024, art. 17, c. 7                                                                                     | Da completare: non è nell'allegato 8        |
| Completezza                    | Abitudine al fumo (adulti)                    | Nucleo   | Definizione del programma (il valore codificato è quello del SIAP)                                          | Calcolato                                   |
| Completezza                    | Peso negli ultimi 2 anni (adulti)             | Nucleo   | Definizione del programma                                                                                   | Calcolato                                   |
| Completezza                    | Pressione arteriosa negli ultimi 2 anni       | Nucleo   | Definizione del programma                                                                                   | Calcolato                                   |

Le aree hanno la loro nota, con i compensi come li scrive l'accordo:

- **obiettivi dell'AFT**: 2,82 € per assistito l'anno, 1,98 € per il processo e 0,84 € per il risultato (art. 16, c. 3, come cambiato l'8/4/2026);
- **screening**: 2,10, 2,30 e 2,50 € per caso, più 0,50 € se tutta l'AFT è nella fascia;
- **malattie croniche**: 1,90 € per assistito per la presa in carico della cronicità (art. 17, c. 7).

Il programma non calcola l'importo per il medico: dipende da come l'ASL somma i casi delle fasce.

## Chi si conta (D362)

- **Assistiti in carico** al giorno scelto:
  - nell'archivio alla fine di quel giorno, ricostruito dagli spostamenti;
  - con una scelta del titolare in corso quel giorno, anche temporanea;
  - vivi quel giorno.

  I pazienti senza scelta in corso non entrano: la pagina dice quanti sono.

- **Problemi**: aperti al giorno, con il codice ICD-9-CM del problema o quello scelto dal medico per un problema in ICD-10-IM. I sospetti non contano mai.
- **Misure**: l'ultima scritta nei mesi della definizione.
- **Fumo**: il valore sì o no; «non noto» non conta.
- **Vaccinazione antinfluenzale**: della stagione del giorno, chiunque l'abbia scritta.
- **Voci**: le riservate contano, come numeri; le annullate no.

## Gestione integrata del diabete (D365)

I livelli appropriati di performance (LAP) dell'accordo del 21/7/2008, allegato D. I valori vengono dalla scansione del Bollettino n. 45 del 6/11/2008 (pagine 39–49), trascritti da Claude Code.

| Indicatore                                                    | Standard nazionale | LAP  | Punti |
| ------------------------------------------------------------- | ------------------ | ---- | ----- |
| 1.1 Diabetici di tipo 2 in gestione integrata sugli assistiti | 6 %                | 3 %  | 150   |
| 2.1 Emoglobina glicata registrata negli ultimi 12 mesi        | 98 %               | 70 % | 100   |
| 2.2 Profilo lipidico negli ultimi 12 mesi                     | 89 %               | 60 % | 100   |
| 2.3 Pressione arteriosa negli ultimi 12 mesi                  | 97 %               | 90 % | 100   |
| 2.4 BMI                                                       | n.r.               | 70 % | 50    |
| 2.5 Circonferenza vita                                        | n.r.               | 50 % | 50    |
| 2.6 Microalbuminuria negli ultimi 12 mesi                     | 86 %               | 50 % | 100   |
| 2.7 Creatininemia negli ultimi 12 mesi                        | 86 %               | 60 % | 50    |
| 3.1 Ultima emoglobina glicata ≤ 7,5 %                         | 43,1 %             | 25 % | 100   |
| 3.2 Ultimo colesterolo LDL ≤ 130 mg/dL                        | 36,4 %             | 20 % | 100   |
| 3.3 Diabetici ipertesi con pressione ≤ 130/80 mmHg            | 36,6 %             | 20 % | 100   |

- **Chi si conta**: diabetici di tipo 2 dai 18 anni (ICD-9-CM 250.x0 e 250.x2), fuori il diabete in gravidanza e gestazionale (648.0, 648.8); in gestione integrata, con una voce di rete di patologia in corso con un nome in uso della regione. La quota di qualità dice quanti diabetici di tipo 2 non hanno l'adesione registrata.
- **Esami**: per codice LOINC del dizionario del Ministero, con l'unità per le soglie (emoglobina glicata in % o in mmol/mol IFCC fino a 58,4; LDL in mg/dL). Un referto scritto senza codice LOINC non conta.
- **Punti**: tutti dal LAP in su. Il totale ha la fascia della tabella dell'accordo (300–599, 600–799, 800–1000), con gli importi individuali e di gruppo come stampati; il programma non calcola euro.
- **Periodi**: dal 1/8/2024 al 31/7/2026 il gruppo è l'équipe, di cui il programma non conosce la composizione; dal 1/8/2026 è l'AFT, un anno dal 1° agosto, e il punteggio di gruppo è la media dei medici che condividono i conteggi, da tre in su.
- **Dichiarazione** (allegato B): entro il 30 settembre, con i diabetici seguiti al 30 luglio, fra le scadenze. I dati per paziente (scheda A1) vanno al sistema informativo regionale della GID, il portale che per il progetto Diabete i medici chiamano ECWMED: oggi si scrivono lì a mano. Il portale li riceve anche dai programmi delle cartelle; l'invio dal programma, con un simulatore finché il CSI non dà le specifiche, è in D381.

## Scheda dei pazienti in gestione integrata (D410)

Per ogni paziente in gestione integrata del diabete, i dati della scheda dell'allegato A1 dell'accordo del 2008, presi dalla cartella, con quelli che mancano segnati; il medico titolare sceglie i pazienti e manda la scheda al portale della Regione con le credenziali del progetto. Oggi il portale è un simulatore: le specifiche dell'invio le dà il CSI.

- **Dove**: dal cruscotto, nell'area della gestione integrata, «Scheda dei pazienti in gestione integrata (allegato A1)».
- **Anno**: dal 1° agosto al 31 luglio; si manda entro il 31 luglio. Si guarda quello in corso o quello prima.
- **Campi** (nel file della gestione integrata del pacchetto, `scheda`): quelli della scheda individuale di ECWMED (D411, D416), in due sezioni come nel portale.
  - **Dati del paziente**: data di arruolamento (dalla rete di patologia), epoca di insorgenza del diabete (l'esordio del problema in cartella), ultima visita in diabetologia e data di chiusura (date, a mano), CAD di riferimento (a mano), terapia in corso e problemi aperti (dalla cartella, il giorno del conteggio), altri esami rilevanti (a mano), fumo (l'ultimo «sì» o «no» in cartella), consenso informato e autorizzazione al trattamento dei dati («Sì» o «No», a mano).
  - **Esami**: dalla cartella glicemia, emoglobina glicata, pressione, peso, altezza, BMI, circonferenza addominale, albuminuria (l'esame della microalbuminuria: l'A1 stampa «macroalbuminuria», gli allegati A e D chiedono la micro), creatininemia, uricemia, colesterolo totale, HDL, trigliceridi e LDL, AST, ALT e GGT; a mano, ognuno con il suo giorno, esame delle urine, esame obiettivo neurologico, esame obiettivo cardiovascolare e ispezione del piede («NORMALE» o «PATOLOGICO», con le note in un campo accanto), verifica dell'autocontrollo, rinforzo educativo, emocromo, rischio cardiovascolare, ECG, fondo oculare, diario clinico e terapia.
  - **Obbligatori** i nove campi dell'allegato A1: data di arruolamento, CAD, HbA1c, pressione, BMI, circonferenza addominale, albuminuria, creatininemia, colesterolo LDL. Gli altri, vuoti, non mancano. In testata il distretto e l'équipe o AFT, a mano, il medico e il totale degli assistiti.
- **Valori**: l'ultimo dell'anno fino al giorno del conteggio, come è scritto in cartella, con l'unità e il giorno. Il programma non li confronta con i LAP né con limiti, non converte le unità e non calcola BMI, LDL e rischio cardiovascolare (D382). Le voci riservate non le vede chi non le legge.
- **Da guardare** (D416): accanto a ogni valore, con il simbolo e la parola, l'unità diversa da quella del portale o mancante, l'esame che non è un numero, l'esame scritto a mano senza giorno o di prima dell'anno della scheda. Sono controlli formali: il medico decide, e se manda lo stesso lo conferma («partono come sono»). Le unità del portale sono dati del pacchetto (`unita_portale`); AST, ALT e GGT nel portale sono un testo e non hanno il controllo dell'unità.
- **Chi**: il titolare e la segreteria confermata preparano; manda solo il titolare. La segreteria non vede le voci riservate, né i pazienti che entrano per una voce riservata.
- **Invii**: uno alla volta; senza risposta l'esito resta incerto e si controlla sul portale prima di rimandare. Con valori da guardare, senza la conferma il servizio non manda. Registro degli invii nella pagina; ogni lettura, CSV, campo scritto e invio nel registro degli accessi, con il numero dei pazienti che avevano valori da guardare. Il CSV ha la colonna «da_guardare».
- **Che cosa non c'è**: l'elenco mensile di chi entra e di chi esce dalla gestione integrata e la scheda annuale di follow-up dell'allegato A.

## ECWMED, il portale della gestione integrata (D411)

Letto l'8/12/2026 con Simone e la Dr.ssa Rocca: schermate del portale, le due esportazioni in Excel (solo le intestazioni delle colonne) e tre documenti che il portale distribuisce. Schermate e file hanno dati veri e restano fuori dal repository (regola 1); qui ci sono solo campi, unità e regole.

- **Che cos'è**: «Portale della Salute della ASL TO5, servizi WEB, Medici di Medicina Generale – Pediatri di Libera Scelta, ECWMED», versione 5.4, di Systems Technology, sul dominio `sistemapiemonte.it` (istanza dell'ASL TO5); il modulo del diabete viene da quello dell'ASL VCO (pagina di aiuto `diabetologia_aslvco_help`). Si entra con il codice medico regionale e la password del portale. Menu: Area MMG & PLS, Scelte e revoca, G.I. Diabete (Pazienti diabetici, Situazione esami, Indicatori, Conteggi, Aiuto), Gestione Vaccinazioni, Prestazioni MMG, Fragili Caldo, Interrogazione Fascicolo.
- **Chi scrive**: il medico, non il diabetologo. La Dr.ssa Rocca scrive a mano tutti gli esami, anche quelli che l'A1 non chiede, perché il programma che usa oggi non li manda. Il portale riceve anche dai programmi delle cartelle (D381; nella guida del 2012 una terapia risulta «Importato da quick»).
- **Scheda del paziente** («Gestione integrata del diabete mellito tipo 2 – LEAD – Scheda individuale del Paziente», pagina dell'8/12/2026): in alto il paziente, il centro che lo segue («in cura presso il centro di …», con il codice della tessera) e il medico con il codice regionale. Testata: data di arruolamento, epoca di insorgenza del diabete, ultima visita in diabetologia, data di chiusura (date); terapia in corso (diabetologica e non), altri esami rilevanti eseguiti, problemi aperti (testo); fumo, consenso informato, autorizzazione al trattamento dei dati (sì o no). Pulsanti: stampa della lettera di consenso, della scheda di segnalazione e della scheda individuale, «Scarica esami in Xls», «Esami», «Salvataggio dati testata», «Elimina questa scheda». La scheda si chiude dal medico, o da sola se il paziente cambia medico; si riapre togliendo la data di chiusura (guida del 2012).
- **Esami** (pagina dell'8/12/2026): colonne esame, data, valore e diabetologia; «Inserisci nuovi esami alla data …» e «Salva tutti gli esami della scheda». Ogni esame ha la sua data; il portale tiene lo storico (il grafico accanto al nome), propone l'ultima data e colora di rosso le date prima dell'anno in corso. Gli esami, nell'ordine, con l'unità o il tipo:
  - glicemia (mg/dl); HbA1c (mmol/mol, oppure in %: due caselle); esame delle urine (scelta e testo); pressione arteriosa massima e minima (mmHg); verifica dell'autocontrollo glicemico (testo, solo se fatta); rinforzo educativo (testo, con l'argomento);
  - peso (kg); altezza (cm); BMI (kg/m², con «calcola»); circonferenza addominale (cm); microalbuminuria (mg/dl); creatininemia (mg/dl); uricemia (mg/dl); colesterolo totale, HDL e trigliceridi (mg/dl); colesterolo LDL (mg/dl, con «calcola»);
  - AST, ALT, GGT, emocromo, rischio cardiovascolare (scritto «Richio CV»), ECG, fondo oculare (testo); esame obiettivo neurologico, esame obiettivo cardiovascolare, ispezione del piede (scelta e testo); diario clinico e terapia (testo).

  Le quattro tendine (esame delle urine, esami obiettivi neurologico e cardiovascolare, ispezione del piede) hanno le stesse scelte: vuota, «NORMALE», «PATOLOGICO». La colonna dei valori ammessi della guida del 2012 (per esempio glicemia 70–500 mg/dl, HbA1c 5–14 %, pressione 60–200 mmHg) oggi non si vede: quei limiti non si usano. Nelle schermate i valori sono scritti anche con unità diverse da quelle indicate: il portale non le controlla.

- **Situazione esami** (2026): per paziente lo stato (A aperta, C chiusa) e la data dell'ultima registrazione di HbA1c, pressione, peso, altezza, BMI, circonferenza addominale, microalbuminuria, creatininemia, colesterolo totale, HDL, trigliceridi, LDL e dell'ultima visita dal diabetologo. In rosso le date prima dell'anno in corso, più scuro quanto più sono vecchie. L'esportazione in Excel ha le stesse colonne.
- **Pazienti diabetici** (esportazione in Excel): foglio «Arruolati» con codice del medico, tessera, codice fiscale, cognome, nome, data di nascita e data di arruolamento; foglio «Tutti gli assistiti» con in più tipo di diabete, esenzione 013, arruolabile, data di chiusura e ultimo esame compilato. Nella guida, «iscritto» sì o no dice se l'iscrizione è arrivata dal Registro regionale dei diabetici, aggiornato ogni sei mesi.
- **Indicatori**: per anno («Diciannovesimo anno dal 01.08.2026 al 31.07.2027»), i LAP 1.1–3.3 del medico, i punti (PTI) e i conteggi; gli allegati A1 e B, che fanno da autocertificazione, e il C del gruppo; poi gli indicatori dell'équipe fino al 2025-26 e dell'AFT dal 2026-27, con i punti di ogni medico. In rosso le percentuali sotto il LAP. Gli 11 indicatori, le soglie e i punti coincidono con i nostri (D365): allegato D del 2008, 150, 100, 100, 100, 50, 50, 100, 50, 100, 100 e 100 millesimi. La 3.1 il portale la scrive «≤ 58 mmol/mol», che è il 7,5 % dell'allegato a meno dell'arrotondamento.
- **Conteggi**: «Report conteggio arruolati ad una data», fra due date: gli arruolati fino alla prima e i chiusi prima della seconda (esclusi i deceduti dopo), e le registrazioni fra le due date.
- **Documenti del portale** (da Simone, fuori dal repository): «Allegato D» dell'accordo del 2008 (3 pagine, 81.636 byte, SHA-256 `83cd896d14ce18f9acab2105bfe973a46df028d7524ebd2a5908d3bf330cc841`); «Percentuali LAP» del 21/6/2012 (2 pagine, 437.517 byte, SHA-256 `34a0a1c97892c12ee81a5ded8910322ae707ae4d74130920f30b0d1e1eccdd5c`); «Guida gestione integrata» del 22/5/2012 (8 pagine, 615.044 byte, SHA-256 `f1d4114ac073bf914ddbff8f6b2b1ee0ff428eceef81b5e3642793ac686e1860`). I valori del programma restano quelli del Bollettino n. 45 del 6/11/2008; le copie del portale li confermano.
- **Altre voci per il pacchetto del Piemonte**: in «Gestione Vaccinazioni» si registrano una per una le vaccinazioni antinfluenzale (anche «veloce» sopra i 65 anni), pneumococcica, contro lo zoster, contro il COVID-19 e l'antitetanica, con prenotazioni e consegne dei vaccini, elenchi degli assistiti da vaccinare e lo scambio delle dosi: è la registrazione sulla piattaforma della Regione che manca e il portale dell'elenco dei vaccinati (D354). In «Prestazioni MMG» vanno le cure domiciliari, le richieste dalla COT per l'ADI e verso la COT per le CAVS, gli accessi delle schede ADI e ADP e le prestazioni aggiuntive (D212, D213, D353), con tre manuali: inserimento delle PIP, prima visita ADI, richieste ADI-ADP-SID-ADU UOCP.

## Confronto con l'AFT (D361)

Ogni medico sceglie nella pagina dell'AFT se condividere i conteggi dei suoi archivi: solo numeri, senza nomi. Chi condivide vede, per ogni indicatore:

- la mediana dei medici che condividono;
- il valore dell'AFT nell'insieme, cioè la somma dei numeratori sulla somma dei denominatori, come la verifica dell'AIR (art. 16, c. 4).

Il confronto c'è solo con almeno tre medici con assistiti da contare. Con due, la mediana direbbe il valore dell'altro. Il consenso cade quando il medico esce dall'AFT.

## Scadenze della rendicontazione

Ogni scadenza ha il conteggio degli atti registrati e l'avviso se qualcosa va sistemato:

- la distinta delle prestazioni aggiuntive del mese, entro il 15 del mese dopo (ACN, allegato 6, c. 4);
- i riepiloghi degli accessi a domicilio, con il giorno del catalogo delle cure domiciliari (D353);
- l'elenco dei vaccinati antinfluenzali, entro il 31 gennaio (AIR 2024, art. 37, c. 7; D354).
- la dichiarazione del punteggio della gestione integrata del diabete, entro il 30 settembre, con il punteggio del giorno o, passato il 30 luglio, il giorno dei dati (D365);
- la scheda dei pazienti in gestione integrata, entro il 31 luglio, con il numero dei pazienti e di quelli con la scheda inviata (D410).

## CSV per l'ASL

Il CSV ha una riga per indicatore, con queste colonne:

```
archivio;al;area;indicatore;codici;numeratore;denominatore;percentuale;stato;mediana_aft;aft_insieme;punti;punti_possibili;media_punti_aft;fonte;catalogo
```

Nelle aree con il punteggio (D365) ogni indicatore ha i punti ottenuti e possibili, e l'area ha una riga in più con il totale, la fascia e la media dell'AFT, se c'è.

Il formato è come quello degli altri CSV del programma: separatore «;», BOM e virgola decimale. Il CSV non ha nomi di pazienti. Ogni lettura della pagina e ogni CSV vanno nel registro degli accessi, con l'archivio, il giorno e la versione del catalogo.

## Come si aggiunge un indicatore

1. Si sceglie il file giusto:
   - nel nucleo, `nazionale.json`, solo se la fonte è nazionale o la definizione è del programma;
   - altrimenti il file del pacchetto della regione (regola 9).
2. Si scrive l'indicatore, compresa la fonte con l'articolo. Se un valore non c'è, si lascia `calcolo: null` con il motivo in `da_completare`. Popolazioni ed esami usati più volte si scrivono una volta nel file, con un nome (`popolazioni`, `esami`); i punti, i periodi, le fasce e la dichiarazione stanno nell'indicatore e nell'area (D365).
3. Si alza la versione del file.
4. Le prove dei cataloghi controllano:
   - lo schema;
   - le soglie;
   - i doppioni;
   - le aree;
   - le misure che il programma registra.

## Che cosa controllare

- **ASL** («Che cosa resta aperto», A17):
  - obiettivi e indicatori dell'AFT per l'anno;
  - criteri degli eleggibili allo screening e come si registra l'invio;
  - come si sommano i casi delle fasce;
  - i codici della BPCO e dell'osteoporosi;
  - se l'ASL vuole i conteggi in un formato suo.
  - per la gestione integrata del diabete: la fine del periodo (31 luglio) e il giorno dei dati (30 luglio), l'unità degli importi della tabella, se i LAP valgono così anche per l'AFT, come si mandano i dati per paziente (D365).
- **Dr.ssa Rocca** (B10):
  - le definizioni di chi si conta;
  - i 24 mesi per peso e pressione e i 18 anni per la completezza;
  - per la gestione integrata del diabete: i codici del tipo 2, il nome della rete, i 12 mesi per BMI e circonferenza, il profilo lipidico, gli ipertesi da 401 a 405, gli esami con il codice LOINC (D365).
  - per la scheda di ECWMED (D416), al collaudo sul portale: i nomi dei campi nuovi, presi dalla nostra trascrizione; le unità del portale; che cosa vuol dire la colonna «diabetologia» della pagina «Esami», che il programma non usa.

## Che cosa non è provato

- Il formato vero dell'ASL.
- I referti veri dei laboratori: codici LOINC e unità come arrivano.
- La scheda di ECWMED sul portale vero: l'invio è simulato, finché il CSI non dà le specifiche (D381).
- I conteggi su un archivio di migliaia di pazienti: si fa una lettura per indicatore, provata sui dati dimostrativi (40 assistiti).
- I lettori di schermo.
- WebKit e Firefox in locale: girano nelle prove su GitHub.
