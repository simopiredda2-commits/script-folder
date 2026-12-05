# Governo clinico

Il cruscotto del governo clinico misura e non decide (D293, D294). Per un archivio e un giorno conta quanti assistiti rispondono a una definizione scritta come dato, con la fonte. Non dà elenchi di pazienti né suggerimenti.

Decisioni: D360 (bozza e risposte della fermata), D361 (indicatori, confronto con l'AFT, scadenze, CSV, permessi), D362 (chi si conta), D363 (forma della pagina).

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

| Area                 | Indicatore                                 | Dove     | Fonte                                                                | Oggi                                        |
| -------------------- | ------------------------------------------ | -------- | -------------------------------------------------------------------- | ------------------------------------------- |
| Obiettivi dell'AFT   | Obiettivo di processo dell'anno            | Piemonte | AIR 2024, art. 16, cc. 2 e 3; art. 17, c. 5                          | Da completare: lo dà l'ASL                  |
| Obiettivi dell'AFT   | Obiettivo di risultato dell'anno           | Piemonte | AIR 2024, art. 16, cc. 2 e 3                                         | Da completare: lo dà l'ASL                  |
| Screening oncologici | Eleggibili inviati allo screening          | Piemonte | AIR 2024, art. 37, c. 6 (fasce del 25, 40 e 60 %, compensi per caso) | Da completare: criteri e invio              |
| Antinfluenzale       | Assistiti di 65 anni e più vaccinati       | Nucleo   | Circolare 2026-2027, par. 4.4.3 (75 % minimo, 95 % ottimale)         | Calcolato                                   |
| Antinfluenzale       | Vaccinati sotto i 65 anni con la categoria | Piemonte | AIR 2024, art. 37, c. 7                                              | Calcolato                                   |
| Malattie croniche    | Diabete mellito (ICD-9-CM 250)             | Piemonte | AIR 2024, art. 17, c. 7; DPCM LEA, allegato 8, 013.250               | Calcolato                                   |
| Malattie croniche    | Scompenso cardiaco (ICD-9-CM 428)          | Piemonte | AIR 2024, art. 17, c. 7; DPCM LEA, allegato 8, 021.428               | Calcolato                                   |
| Malattie croniche    | BPCO                                       | Piemonte | AIR 2024, art. 17, c. 7                                              | Da completare: l'allegato 8 non ha i codici |
| Malattie croniche    | Osteoporosi                                | Piemonte | AIR 2024, art. 17, c. 7                                              | Da completare: non è nell'allegato 8        |
| Completezza          | Abitudine al fumo (adulti)                 | Nucleo   | Definizione del programma (il valore codificato è quello del SIAP)   | Calcolato                                   |
| Completezza          | Peso negli ultimi 2 anni (adulti)          | Nucleo   | Definizione del programma                                            | Calcolato                                   |
| Completezza          | Pressione arteriosa negli ultimi 2 anni    | Nucleo   | Definizione del programma                                            | Calcolato                                   |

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

## CSV per l'ASL

Il CSV ha una riga per indicatore, con queste colonne:

```
archivio;al;area;indicatore;codici;numeratore;denominatore;percentuale;stato;mediana_aft;aft_insieme;fonte;catalogo
```

Il formato è come quello degli altri CSV del programma: separatore «;», BOM e virgola decimale. Il CSV non ha nomi di pazienti. Ogni lettura della pagina e ogni CSV vanno nel registro degli accessi, con l'archivio, il giorno e la versione del catalogo.

## Come si aggiunge un indicatore

1. Si sceglie il file giusto:
   - nel nucleo, `nazionale.json`, solo se la fonte è nazionale o la definizione è del programma;
   - altrimenti il file del pacchetto della regione (regola 9).
2. Si scrive l'indicatore, compresa la fonte con l'articolo. Se un valore non c'è, si lascia `calcolo: null` con il motivo in `da_completare`.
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
- **Dr.ssa Rocca** (B10):
  - le definizioni di chi si conta;
  - i 24 mesi per peso e pressione e i 18 anni per la completezza.

## Che cosa non è provato

- Il formato vero dell'ASL.
- I conteggi su un archivio di migliaia di pazienti: si fa una lettura per indicatore, provata sui dati dimostrativi (40 assistiti).
- I lettori di schermo.
- WebKit e Firefox in locale: girano nelle prove su GitHub.
