# Scheda di morte dell'ISTAT

Il medico che ha assistito una persona ne denuncia al comune la malattia che ha causato la morte, «entro 24 ore dall'accertamento del decesso su apposita scheda di morte stabilita dal Ministero della sanità, d'intesa con l'Istituto nazionale di statistica» (DPR 10/9/1990, n. 285, regolamento di polizia mortuaria, art. 1, cc. 1 e 6). La scheda è il modello dell'ISTAT D4, per chi muore oltre il primo anno di vita, o D4bis, nel primo anno. Il medico compila la parte A; la parte B la compila l'ufficiale dello stato civile del comune. Il modello è ancora di carta: la trasmissione elettronica al Sistema TS prevista dal DM 1/4/2025 non è ancora partita.

Il programma prepara i dati della parte A nella cartella, nell'ordine del modello e con i codici delle sue caselle, li controlla con le istruzioni dell'ISTAT stampate sul retro dei modelli, stampa i dati da ricopiare sul modello di carta e registra la consegna al comune e le comunicazioni all'ASL che vengono dopo. Sono controlli di forma: le cause le scrive il medico, e il programma non le propone e non le giudica (regola 3).

## Fonti

In `docs/provenienze.md`, sezione «Scheda di morte (ISTAT)», con byte e impronte:

- **DPR 285/1990, art. 1** (Normattiva, testo in vigore dal 27/10/1990): la denuncia del medico che ha assistito la persona (c. 1); il medico necroscopo, se non c'è stata assistenza (c. 4); anche chi fa l'autopsia o il riscontro diagnostico (c. 5); il termine di 24 ore (c. 6); la copia che il comune manda all'ASL entro 30 giorni (c. 7); le finalità solo sanitarie, epidemiologiche e statistiche (c. 9).
- **Modelli dell'ISTAT D4 e D4bis, edizione 2026** (fac-simile): i quesiti della parte A con i codici delle caselle e, sul retro, le istruzioni per il medico.
- **Manuale di istruzioni dell'ISTAT per medici, comuni e prefetture** (edizione del 29/9/2026) e **opuscolo** per la compilazione: un carattere per casella, niente abbreviazioni nelle cause, il tempo in una sola unità, l'età nel D4bis con l'unità.
- **Pagina dell'ISTAT** «Indagine su decessi e cause di morte» (6/10/2026): «Il modello, attualmente ancora cartaceo»; le attività per la certificazione elettronica sono in corso.
- **Circolare dell'ISTAT n. 2648065/25 del 6/12/2025** (circolare demografica 2026), par. 3.8: per i decessi del 2026 resta l'obbligo del modello di carta; le specifiche tecniche e i tempi della certificazione elettronica arriveranno con comunicazioni apposite.
- **DM del Ministero dell'economia e delle finanze 1/4/2025** (Gazzetta Ufficiale n. 89 del 16/4/2025), attuazione dell'art. 12 del decreto-legge 34/2020: la denuncia trasmessa al Sistema TS, anche tramite il sistema regionale, con la firma del Sistema TS, entro il termine del DPR 285/1990; un mese per consultare e rettificare; le specifiche tecniche sul sito del Sistema TS (art. 9); l'avvio progressivo con un cronoprogramma (art. 10).

## La scheda

| Parte                            | Che cosa                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Persona deceduta                 | Cognome, nome, sesso e data di nascita, dalla cartella: qui non si cambiano, si corregge l'anagrafica. Il modello si sceglie con le date: D4bis se nel giorno del decesso la persona non aveva compiuto un anno. Nel D4 l'età compiuta in anni viene dalle date; nel D4bis il medico la scrive con l'unità (ore, giorni o mesi), perché il programma non sa le ore della nascita e del decesso. |
| Decesso                          | La data, proposta dall'anagrafica quando il paziente è segnato deceduto, e il giorno e l'ora dell'accertamento, da cui viene il termine di 24 ore.                                                                                                                                                                                                                                              |
| 1. Luogo                         | Il luogo con le voci del modello (D4: abitazione, istituto di cura, hospice, struttura residenziale o socio-assistenziale, istituto di pena, altro; D4bis: abitazione, istituto di cura, struttura residenziale o socio-assistenziale, altro), il comune, la provincia (sigla) e il codice dell'ASL del decesso, di tre cifre, proposto dal profilo del medico.                                 |
| 2. Riscontro diagnostico         | Se è stato richiesto.                                                                                                                                                                                                                                                                                                                                                                           |
| 3. Gravidanza o neonato          | D4: lo stato di gravidanza, solo per le decedute; il modello lo chiede per quelle in età fertile, che non definisce in anni: risponde il medico, anche «Informazione sconosciuta». D4bis: peso alla nascita in grammi, età gestazionale in settimane, parità (i nati vivi e i nati morti precedenti della madre) ed età della madre in anni.                                                    |
| 4. Cause                         | Parte I, righe da 1 a 4: nella riga 1 la causa iniziale, nell'ultima usata la terminale; in ogni riga il tempo fra l'insorgenza e la morte, da 0 a 99, in anni, mesi o giorni (D4) o in mesi, giorni o ore (D4bis). Parte II: fino a tre altre condizioni, con il tempo.                                                                                                                        |
| 5–9. Traumatismo o avvelenamento | Solo se c'è nella parte I: l'evento (5); la modalità (6: accidentale, suicidio solo nel D4, omicidio); se è un infortunio sul lavoro (6.1, solo nel D4 e solo se accidentale); se è un incidente da trasporto, con il mezzo della vittima, il ruolo, il tipo di incidente e l'oggetto o il veicolo coinvolto (da 7.1 a 7.4); data e ora dell'evento (8); il luogo (9).                          |
| Chi compila                      | Nome e cognome dal profilo; la qualifica, proposta «MMG o PLS»; il telefono, dal profilo del medico o dello studio, che l'ISTAT chiede per i chiarimenti; la data della scheda.                                                                                                                                                                                                                 |

Le parti che il modello non ha si svuotano: nel D4 non restano i dati del neonato, nel D4bis non restano la gravidanza e l'infortunio sul lavoro, quando il modello cambia perché sono cambiate le date.

### Che cosa controlla

- **Da correggere prima della consegna**: i campi mancanti; le date (il decesso non dopo oggi e non prima della nascita; l'accertamento non dopo adesso e non prima del giorno del decesso; la scheda non prima del decesso); i codici fuori dal modello; le righe della parte I compilate di seguito dalla prima, ognuna con la causa e il tempo («NON LASCIARE IN BIANCO», dice il retro del modello); l'unità del tempo che il modello ha; al massimo quattro righe nella parte I e tre nella parte II; i quesiti da 5 a 9 quando c'è un traumatismo o un avvelenamento; i caratteri non ammessi.
- **Da guardare, la scheda si consegna lo stesso**: la data del decesso diversa da quella dell'anagrafica; più di 24 ore dall'accertamento; una riga della parte I con un tempo più lungo di quella prima (le durate vanno dalla più remota alla più recente, ma sono approssimative); l'età del D4bis che non torna con le date; il telefono che manca; l'orario dell'evento che manca.

## La consegna

Il medico ricopia la parte A sul modello di carta dell'ISTAT, in stampatello, lo firma e lo timbra, e lo consegna all'ufficio dello stato civile del comune. La stampa del programma («Dati della parte A da ricopiare», in PDF) ha i dati nell'ordine del modello e, per una bozza, che cosa manca; non sostituisce il modello. Nel programma si registrano il giorno e l'ora della consegna, non dopo adesso e non prima dell'accertamento, e a chi. Il comune manda una copia all'ASL (DPR 285/1990, art. 1, c. 7).

Una scheda consegnata non si cambia. Se dopo la consegna si hanno informazioni che cambiano o fanno conoscere con certezza la causa iniziale o il tipo di lesione, per esempio da un riscontro necroscopico, «queste vanno tempestivamente comunicate alla ASL di competenza» (retro del modello D4): il programma registra la comunicazione, con il giorno e il testo.

## Ciclo

| Stato         | Come si arriva                                  | Che cosa si fa                                |
| ------------- | ----------------------------------------------- | --------------------------------------------- |
| Da consegnare | «Nuova scheda»: la bozza con i dati proposti    | Modifica, controlli, stampa, consegna, scarto |
| Consegnata    | La consegna registrata, con giorno, ora e a chi | Stampa, comunicazioni all'ASL                 |
| Scartata      | Mai consegnata                                  | Nulla: i dati restano, con il motivo          |

Una persona ha una scheda sola: una bozza sbagliata si scarta con il motivo, poi se ne fa un'altra. Una scheda non si cancella.

## Il canale elettronico

Il DM 1/4/2025 prevede che la denuncia arrivi al Sistema TS, anche tramite il sistema della regione, firmata con le funzioni del Sistema TS, con il codice fiscale della persona o il numero di ricezione dell'anagrafe nazionale; la parte B la aggiunge il comune. Le specifiche tecniche (art. 9) non sono pubblicate sul sito del Sistema TS (controllato il 9/12/2026), e la circolare dell'ISTAT per il 2026 dice che arriveranno con comunicazioni apposite. Quando ci saranno, l'invio dal programma si fa come le altre integrazioni, con un simulatore (regola 7), e il canale si sceglie alla fermata. I campi dell'allegato 2 del decreto vengono dai modelli dell'edizione 2024: per esempio il luogo del decesso ha quattro voci, mentre il modello di carta del 2026, che il programma segue, ne ha sei; si allineano con le specifiche.

## Dove si vede e chi

- **Solo se lo studio la compila** (D434): la scheda di morte la compilano solo alcuni medici, in alcune ASL e nella continuità assistenziale (Simone, 9/12/2026: «La dottoressa non fa la scheda di morte, la fanno solo in alcune ASL e in guardia medica»). In Strumenti › Studio, «Moduli dello studio», l'amministratore dice se lo studio la compila: spenta per difetto. Spenta, la scheda non è fra i «Certificati e moduli», le sue scadenze non sono in «Oggi» e il servizio rifiuta le schede nuove; non si spegne finché ci sono schede da consegnare, e quelle consegnate restano nell'archivio e nell'esportazione e tornano in vista quando si riaccende.
- **Cartella › Certificati e moduli › Scheda di morte**: la scheda del paziente con lo stato, il modulo, la stampa, la consegna, le comunicazioni all'ASL e lo scarto. Solo medici (`certificate.sign_send`), con il registro degli accessi per ogni azione: la scheda ha le cause di morte. La scheda è del medico che la scrive: gli altri medici dell'archivio la leggono e la stampano, non la cambiano; il tentativo va nel registro come negato.
- **Oggi**: «Schede di morte da consegnare al comune», con il paziente e il termine, o «termine passato», senza le cause. Solo al medico, solo le sue.
- **Esportazione**: la tabella `death_certificate` (`docs/esportazione.md`).

La scheda è nazionale: nel nucleo, senza parti nei pacchetti regionali.

## Prove

- `packages/domain/test/scheda-di-morte.test.ts`: modello dalle date, campi obbligatori, righe della parte I, unità del tempo, quesiti da 5 a 9, età del D4bis, avvisi, termine di 24 ore, ciclo.
- `apps/api/test/scheda-di-morte.test.ts`: bozza proposta dalla cartella, una scheda per paziente, controlli, parti del modello sbagliato svuotate, termine, consegna, comunicazioni all'ASL, stampa, permessi, Oggi, scarto, registro, niente cancellazioni.
- `apps/web/test/scheda-di-morte.test.ts`: dal modulo al servizio.
- `apps/api/test/e2e/interfaccia.test.ts`, «scheda di morte dell'ISTAT (D430)»: dalla cartella alla consegna registrata, con la stampa e Oggi.
- I sabotaggi sono nel registro di `docs/avanzamento.md`.

## Da completare, non provato

- L'invio elettronico al Sistema TS: le specifiche non sono pubblicate (sopra).
- Le «Indicazioni per la compilazione della scheda di morte da Covid-19» dell'ISTAT (aprile 2020) dicono come scrivere le cause: il programma non le usa, perché le cause le scrive il medico.
- La stampa sul modello di carta stesso, i dati veri di uno studio.
