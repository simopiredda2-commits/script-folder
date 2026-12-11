/**
 * L'app dello studio (Ready!) nella dimostrazione (D461, D462): l'app in memoria del pacchetto
 * delle integrazioni (memory.ts), perché nel browser un servizio da ascoltare non c'è. Il
 * collegamento si accende come lo accende l'amministratore, con un indirizzo che non esiste e una
 * chiave che non è un segreto; poi il programma legge le richieste, come al controllo di ogni
 * cinque minuti. Tre richieste inventate dei pazienti del medico (regola 1), da vedere in
 * «Richieste»:
 *
 * - una ricetta con due farmaci delle terapie del paziente, uno scritto con una lettera in meno;
 * - «le solite medicine», scritta dalla figlia, quasi scaduta, con la domanda dello studio e la
 *   risposta: «Il paziente ha risposto»;
 * - un'impegnativa con un referto del laboratorio in PDF, inventato come quello dei referti da
 *   confermare, con gli esami ematochimici di un controllo, da leggere con «Leggi il referto»; il paziente chiede di ripetere gli esami, e il
 *   pulsante dell'IA propone quelli prescritti l'ultima volta (D464), fatti con il programma di
 *   prima: glucosio e creatinina, dal catalogo regionale in uso.
 *
 * Nessuna chiamata esce dal browser (regola 7).
 */
import { MemoryReadyApp, type ReadyRequest } from '@mmg/integrations';
import { and, asc, eq } from 'drizzle-orm';
import { therapyTerms } from '../../../api/src/agenda/request-assist';
import type { Database } from '../../../api/src/db/client';
import { demoLabReport } from '../../../api/src/db/demo-seed';
import {
  appUser,
  archive,
  historicalPrescription,
  patient,
  readyLink,
  therapy,
} from '../../../api/src/db/schema';
import { withActor } from '../../../api/src/db/tx';
import type { ReadyRequests } from '../../../api/src/ready/requests';
import type { ReadyService } from '../../../api/src/ready/service';
import { studioDate } from '../../../api/src/prescriptions/rules-check';
import { ReferenceData } from '../../../api/src/reference/lookup';
import type { RequestHints } from '../protocol';

const HOUR = 3_600_000;
/** Un indirizzo che non esiste (`.invalid`) e una chiave che non è un segreto. */
const ADDRESS = 'https://app.dimostrazione.invalid/';
const KEY = 'chiave-della-dimostrazione-non-segreta-0123456789';

/** Lo stesso nome con una lettera in meno nel mezzo, se è abbastanza lungo da riconoscerlo. */
const misspelt = (word: string) => (word.length >= 7 ? word.slice(0, 4) + word.slice(5) : word);

export function createReadyDemo() {
  const app = new MemoryReadyApp(() => new Date(), 'dimostrazione');

  /** Le tre richieste, poi il collegamento acceso e la prima lettura delle richieste. */
  async function prepare(
    db: Database,
    services: { readyService: ReadyService; readyRequests: ReadyRequests },
  ): Promise<RequestHints> {
    const [doctor] = await db.select().from(appUser).where(eq(appUser.username, 'medico'));
    const [admin] = await db.select().from(appUser).where(eq(appUser.username, 'amministratore'));
    const [own] = await db
      .select({ id: archive.id })
      .from(archive)
      .where(eq(archive.ownerUserId, doctor!.id));
    const rows = await db
      .select({
        p: patient,
        drugName: therapy.drugName,
        activeIngredient: therapy.activeIngredient,
      })
      .from(patient)
      .innerJoin(therapy, eq(therapy.patientId, patient.id))
      .where(
        and(
          eq(patient.archiveId, own!.id),
          eq(therapy.kind, 'chronic'),
          eq(therapy.status, 'active'),
          eq(therapy.reserved, false),
        ),
      )
      .orderBy(asc(patient.lastName), asc(patient.firstName), asc(therapy.drugName));
    const byPatient = new Map<string, { p: (typeof rows)[number]['p']; drugs: string[] }>();
    // Il nome con cui il programma riconosce la terapia, come lo scriverebbe il paziente (D462).
    for (const r of rows) {
      const e = byPatient.get(r.p.id) ?? { p: r.p, drugs: [] };
      const word = therapyTerms(r)[0];
      if (word && !e.drugs.includes(word)) e.drugs.push(word);
      byPatient.set(r.p.id, e);
    }
    // Pazienti con almeno due farmaci diversi, dopo i primi due, che hanno le richieste dello
    // sportello (demo-seed.ts).
    const chosen = [...byPatient.values()].filter((e) => e.drugs.length >= 2).slice(2, 5);
    if (chosen.length < 3) throw new Error('Mancano i pazienti per le richieste dell’app');
    const [one, two, three] = chosen as [
      (typeof chosen)[0],
      (typeof chosen)[0],
      (typeof chosen)[0],
    ];
    const who = (e: typeof one) => ({
      codiceFiscale: e.p.fiscalCode,
      cognome: e.p.lastName,
      nome: e.p.firstName,
    });
    const name = (e: typeof one) => `${e.p.lastName} ${e.p.firstName}`;
    const now = Date.now();
    const at = (hoursAgo: number) => new Date(now - hoursAgo * HOUR).toISOString();
    const add = (r: Omit<Partial<ReadyRequest>, 'allegati'> & ReturnType<typeof who>) =>
      app.addRequest(r);

    const [a, b] = one.drugs as [string, string];
    add({
      ...who(one),
      tipo: 'farmaci',
      testo: `Buongiorno, mi servono le ricette di ${a} e ${misspelt(b)}. Grazie`,
      arrivataIl: at(18),
      cambiataIl: at(18),
      scadenza: at(18 - 48),
    });
    add({
      ...who(two),
      tipo: 'farmaci',
      testo: 'Buongiorno, per mia madre servono le solite medicine del mese.',
      scrittoDa: 'Chiara, la figlia',
      arrivataIl: at(40),
      cambiataIl: at(20),
      scadenza: at(40 - 48),
      messaggi: [
        {
          id: crypto.randomUUID(),
          da: 'studio',
          autore: 'Lo studio',
          testo: 'Servono tutte o solo quelle finite?',
          il: at(30),
        },
        {
          id: crypto.randomUUID(),
          da: 'paziente',
          autore: 'Chiara, la figlia',
          testo: 'Tutte, grazie.',
          il: at(20),
        },
      ],
    });
    // Gli esami prescritti tre mesi fa con il programma di prima (tappa 15): glucosio e creatinina
    // nel siero, con i codici e le descrizioni del catalogo regionale in uso oggi (D464).
    const catalog = await new ReferenceData(db).serviceLookup(studioDate(new Date(now)));
    const exams = ['90271.0', '90163.0']
      .map((code) => ({ code, entry: catalog?.(code) }))
      .filter((x) => x.entry?.description);
    if (exams.length)
      await withActor(db, doctor!.id, (tx) =>
        tx.insert(historicalPrescription).values(
          exams.map((x) => ({
            patientId: three.p.id,
            archiveId: own!.id,
            kind: 'prestazione',
            prescribedOn: studioDate(new Date(now - 92 * 24 * HOUR)),
            serviceCode: x.code,
            serviceDescription: x.entry!.description!,
            quantity: 1,
            prescriberName: doctor!.displayName,
            recordedBy: doctor!.id,
          })),
        ),
      );
    // Il referto inventato del laboratorio, come quello dei referti da confermare (D371).
    // Gli esami del sangue di un controllo, emocromo e chimica clinica: tre valori fuori
    // dall'intervallo del laboratorio, che la pagina degli esami colora. Glucosio e LDL hanno anche
    // la scheda di una linea guida, che il modulo mostra sotto i campi (D470).
    const report = await demoLabReport(
      three.p,
      studioDate(new Date(now - 24 * HOUR)),
      [
        { esame: 'Emoglobina', valore: '14,1', unita: 'g/dl', minimo: '12,0', massimo: '16,0' },
        {
          esame: 'Globuli bianchi',
          valore: '6,8',
          unita: '10^3/µl',
          minimo: '4,0',
          massimo: '10,0',
        },
        { esame: 'Piastrine', valore: '245', unita: '10^3/µl', minimo: '150', massimo: '400' },
        { esame: 'Glucosio', valore: '104', unita: 'mg/dl', minimo: '70', massimo: '99' },
        { esame: 'Creatinina', valore: '0,9', unita: 'mg/dl', minimo: '0,5', massimo: '1,1' },
        { esame: 'Colesterolo totale', valore: '218', unita: 'mg/dl', intervallo: '< 200' },
        { esame: 'Colesterolo HDL', valore: '54', unita: 'mg/dl', intervallo: '> 40' },
        { esame: 'Trigliceridi', valore: '132', unita: 'mg/dl', intervallo: '< 150' },
        {
          esame: 'Colesterolo LDL (calcolato)',
          valore: '138',
          unita: 'mg/dl',
          intervallo: '< 130',
        },
        { esame: 'ALT (GPT)', valore: '22', unita: 'U/l', minimo: '0', massimo: '40' },
      ],
      [
        // Le righe inventate del refertante, senza numeri, per le frasi del refertante (D473).
        'Note del refertante: glicemia a digiuno sopra i valori di riferimento.',
        'Si consiglia di ripetere la glicemia a digiuno e di valutare',
        'il profilo lipidico con il medico curante.',
      ],
    );
    app.addRequest(
      {
        ...who(three),
        tipo: 'impegnativa',
        testo:
          'Allego gli esami del sangue di ieri. Mi serve l’impegnativa per ripeterli fra tre mesi.',
        arrivataIl: at(5),
        cambiataIl: at(5),
        scadenza: at(5 - 48),
      },
      [{ nome: 'esami-del-sangue.pdf', tipo: 'application/pdf', dati: new Uint8Array(report) }],
    );

    await services.readyService.save(
      { userId: admin!.id, studioId: admin!.studioId },
      { attivo: true, indirizzo: ADDRESS, chiave: KEY },
    );
    // Il titolare manda l'elenco del suo archivio, come in Strumenti › Elenchi: le richieste si
    // abbinano solo ai pazienti in carico degli archivi che lo mandano.
    await services.readyService.setArchive(
      { userId: doctor!.id, studioId: doctor!.studioId },
      own!.id,
      true,
    );
    const failures: unknown[] = [];
    await services.readyService.sendLists('cambio', (err) => failures.push(err));
    await services.readyRequests.syncAll((err) => failures.push(err));
    const [link] = await db
      .select({ error: readyLink.requestsError, unmatched: readyLink.requestsUnmatched })
      .from(readyLink)
      .where(eq(readyLink.studioId, admin!.studioId));
    // Una dimostrazione senza le richieste dell'app non parte in silenzio.
    if (failures.length || link?.error || link?.unmatched)
      throw new Error(
        `Richieste dell’app non lette: ${link?.error ?? ''} ${link?.unmatched ?? 0} non abbinate ${failures.map(String).join('; ')}`,
      );
    return { ricetta: name(one), solite: name(two), referto: name(three) };
  }

  return { app, prepare };
}
