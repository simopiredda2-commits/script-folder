# Rilasci e aggiornamenti del programma

Bozza (D406) di come SCRIPT porta una versione nuova del programma agli studi. Una versione sola per tutti: nessuno studio può rinviare un aggiornamento. Gli aggiornamenti si fanno fuori dall'orario degli studi, tranne le correzioni urgenti di sicurezza ([Vulnerabilità e aggiornamenti](vulnerabilita.md)). Dove serve una scelta di SCRIPT c'è «da completare».

## Che cosa fa già il programma

- **Avviso di versione nuova**: la pagina aperta chiede la versione al servizio all'apertura, ogni 5 minuti e quando torna visibile, senza allungare la sessione. Se la versione è cambiata lo dice e si aggiorna da sola solo quando non c'è lavoro in corso: al cambio di pagina, o, se nella pagina non si è scritto niente, quando è nascosta, appena aperta o ferma da un minuto. Con dati scritti aspetta e lo dice. Prove: `apps/web/test/aggiornamenti.test.tsx`, `apps/api/test/aggiornamenti.test.ts`.
- **«Novità»** al primo accesso dopo l'aggiornamento, in «Oggi», in parole semplici, dal registro dei rilasci; restano nella pagina «Novità», dal menu dell'utente. Nel piede il numero della versione. Prova: `packages/domain/test/rilasci.test.ts`.
- **Avvisi di SCRIPT nel programma**: manutenzioni programmate e cambiamenti in arrivo, scritti dal server con il comando `avvisi`, che controlla fasce, durata e preavviso dei livelli di servizio, con i festivi nazionali delle leggi lette su Normattiva. Prova: `apps/api/test/festivi.test.ts`.

## Prima del rilascio

1. **Versione**: `PROGRAM_VERSION` in `packages/domain/src/release.ts`, con Y per le funzioni nuove e Z per le correzioni (`docs/rilasci.md`).
2. **Registro**: una riga in `docs/rilasci.md` con le aree toccate e l'impronta dei moduli del CDA2 e del Gateway. Se l'impronta cambia il rilascio non è equivalente, e la fase 1 dell'accreditamento va rifatta (`docs/fse.md`).
3. **«Novità»**: in `packages/domain/src/release-notes.ts`, con la versione e la data della riga del registro, per chi usa il programma; niente codici delle decisioni né percorsi. Un rilascio senza novità per chi lavora ha l'elenco vuoto.
4. **Prove intere e lint verdi**, sul ramo e su `main`.
5. **Se il rilascio cambia il lavoro** (ricetta, certificati, invii, stampe): un avviso di cambiamento che si vede almeno 5 giorni lavorativi prima, con il giorno del rilascio:

   ```
   pnpm --filter @mmg/api avvisi -- --cambiamento --inizio "AAAA-MM-GG HH:MM" --dal "AAAA-MM-GG HH:MM" --testo "…" --autore "…"
   ```

6. **Se il programma si ferma**: una manutenzione fra le 22 e le 6, la domenica o in un festivo nazionale, al più 4 ore, annunciata almeno 5 giorni lavorativi prima nel programma e per posta elettronica al referente di ogni studio (livelli di servizio, punto 2):

   ```
   pnpm --filter @mmg/api avvisi -- --manutenzione --inizio "AAAA-MM-GG HH:MM" --fine "AAAA-MM-GG HH:MM" --dal "AAAA-MM-GG HH:MM" --testo "…" --autore "…"
   ```

   Ore di Roma. Il comando scrive l'avviso e avverte se una condizione manca: una manutenzione fuori dalle fasce conta come indisponibilità. `--elenco` mostra gli avvisi con lo stato (programmato, in vista, finito); `--togli ID` ne toglie uno. Senza `--dal` l'avviso si vede da subito.

7. **Lombardia**: ogni rilascio va comunicato ad ARIA con le aree toccate (`docs/lombardia.md`), quando ci saranno studi in Lombardia.

## Il rilascio

- **Quando**: fuori dall'orario degli studi (dalle 8 alle 20 nei feriali, nei requisiti), meglio dentro una fascia delle manutenzioni; una correzione urgente di sicurezza anche di giorno.
- **Come**: salvataggio prima ([Salvataggio e ripristino](salvataggio-ripristino.md)), migrazioni, servizio nuovo. La pagina d'ingresso si serve senza memoria del browser e i file con l'impronta nel nome con memoria lunga, così le pagine aperte trovano la versione nuova. Sul server lo fa `deploy/rilascio` ([Messa in produzione](messa-in-produzione.md)).
- **Dopo**: si controlla, da una sessione, che il servizio dia la versione nuova (`/api/servizio`). Gli avvisi finiti non si vedono più; si tolgono con `--togli` solo se scritti per errore.
- **Se va male**: senza migrazioni in mezzo, `rilascio --torna COMMIT` rimette il rilascio di prima (sul server restano gli ultimi tre). Con le migrazioni si ripristina il salvataggio che `rilascio` fa prima di toccare il database, fino al momento prima del rilascio (`ripristina --fino-a`, [Salvataggio e ripristino](salvataggio-ripristino.md)), poi `rilascio --torna`: il lavoro fra il rilascio e il ritorno si perde, e anche per questo i rilasci si fanno fuori dall'orario degli studi.

## Il programma per lo scanner

Il programma per lo scanner sul PC (D378) avrà un suo aggiornamento automatico: da completare quando si fa.

## Registro dei rilasci in produzione

| Versione | Data e ora | Avvisi | Chi | Note |
| -------- | ---------- | ------ | --- | ---- |

Nessuna riga: il programma non è in produzione.
