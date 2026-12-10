/**
 * L'app dello studio (Ready!, D451, D461) in memoria: lo stato e le chiamate del contratto, senza
 * rete. La usano il simulatore, che la mette dietro un piccolo servizio con il controllo della
 * firma (simulator.ts), e la dimostrazione nel browser, dove un servizio da ascoltare non c'è
 * (D462). Gli errori sono quelli che darebbe l'app, con lo stato HTTP (ReadyError).
 */
import {
  ReadyError,
  type NewReadyAppointment,
  type ReadyAnswer,
  type ReadyAppointment,
  type ReadyAttachment,
  type ReadyClient,
  type ReadyMessage,
  type ReadyPatient,
  type ReadyRequest,
  type ReadySettings,
} from './types';

/** Un codice fiscale di persona fisica, anche con le lettere dell'omocodia. */
const FISCAL_CODE =
  /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-EHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/;
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/**
 * La scadenza del simulatore: 48 ore dopo l'arrivo. È una scelta del simulatore per le prove, non
 * la regola di Ready!, che la scrive nella richiesta (D461).
 */
export const SIMULATOR_DUE_HOURS = 48;

export interface ReadyFile {
  nome: string;
  tipo: string;
  dati: Uint8Array;
}

export interface ReadySimulatorState {
  assistiti: ReadyPatient[];
  richieste: Map<string, ReadyRequest>;
  allegati: Map<string, ReadyFile>;
  risposte: { richiesta: string; risposta: ReadyAnswer }[];
  appuntamenti: Map<string, ReadyAppointment>;
  impostazioni: ReadySettings;
  /** I messaggi ai gruppi, con i soli destinatari che sono nell'elenco dell'app. */
  messaggi: ReadyMessage[];
  /** Ogni chiamata ricevuta, con l'esito, senza il contenuto: il registro dell'app. */
  chiamate: { metodo: string; percorso: string; esito: number }[];
}

/** Una richiesta arrivata dall'app: il paziente e quello che serve, il resto per difetto. */
export type NewReadyRequest = Partial<ReadyRequest> &
  Pick<ReadyRequest, 'codiceFiscale' | 'cognome' | 'nome'>;

/**
 * La risposta come arriverebbe attraverso la rete: sempre una promessa, anche l'errore, che
 * diventa una promessa rifiutata.
 */
function answer<T>(work: () => T): Promise<T> {
  try {
    return Promise.resolve(work());
  } catch (err) {
    return Promise.reject(err instanceof Error ? err : new Error(String(err)));
  }
}

/** Una copia: chi chiama non cambia lo stato dell'app, come attraverso la rete. */
const copy = <T>(value: T): T => structuredClone(value);

export class MemoryReadyApp implements ReadyClient {
  readonly state: ReadySimulatorState = {
    assistiti: [],
    richieste: new Map(),
    allegati: new Map(),
    risposte: [],
    appuntamenti: new Map(),
    impostazioni: {
      orari: [{ giorno: 1, dalle: '09:00', alle: '12:00' }],
      tipi: [
        { motivo: 'visita', durata: 15, prenotabile: true },
        { motivo: 'referti', durata: 10, prenotabile: true },
      ],
    },
    messaggi: [],
    chiamate: [],
  };

  constructor(
    private readonly now: () => Date = () => new Date(),
    private readonly version = 'simulatore',
  ) {}

  private stamp(): string {
    return this.now().toISOString();
  }

  /** La richiesta, o l'errore dell'app se non la conosce. */
  request(id: string): ReadyRequest {
    const r = this.state.richieste.get(id);
    if (!r) throw new ReadyError(404, 'richiesta sconosciuta');
    return r;
  }

  private appointment(id: string): ReadyAppointment {
    const a = this.state.appuntamenti.get(id);
    if (!a) throw new ReadyError(404, 'appuntamento sconosciuto');
    return a;
  }

  status() {
    return answer(() => {
      return { versione: this.version };
    });
  }

  replacePatientList(assistiti: ReadyPatient[]) {
    return answer(() => {
      if (!Array.isArray(assistiti)) throw new ReadyError(400, 'elenco mancante');
      const scartati: { riga: number; motivo: string }[] = [];
      const kept: ReadyPatient[] = [];
      assistiti.forEach((a, i) => {
        if (!FISCAL_CODE.test(a.codiceFiscale ?? ''))
          scartati.push({ riga: i + 1, motivo: 'codice fiscale non valido' });
        else if (!a.cognome?.trim()) scartati.push({ riga: i + 1, motivo: 'cognome mancante' });
        else kept.push(a);
      });
      this.state.assistiti = copy(kept);
      return { ricevuti: kept.length, scartati };
    });
  }

  requestsSince(since: string | null) {
    return answer(() => {
      const list = [...this.state.richieste.values()].filter(
        (r) => !since || r.cambiataIl >= since,
      );
      return { richieste: copy(list), ora: this.stamp() };
    });
  }

  attachment(requestId: string, attachmentId: string): Promise<ReadyAttachment> {
    return answer(() => {
      const r = this.request(requestId);
      const file = r.allegati.some((a) => a.id === attachmentId)
        ? this.state.allegati.get(attachmentId)
        : undefined;
      if (!file) throw new ReadyError(404, 'allegato sconosciuto');
      return { nome: file.nome, tipo: file.tipo, dati: file.dati.slice() };
    });
  }

  takeRequest(requestId: string) {
    return answer(() => {
      const r = this.request(requestId);
      if (r.presaInCaricoIl) throw new ReadyError(409, 'richiesta già presa in carico');
      r.presaInCaricoIl = this.stamp();
      r.cambiataIl = r.presaInCaricoIl;
    });
  }

  moveRequest(requestId: string, stato: 'da_trattare' | 'per_medico') {
    return answer(() => {
      const r = this.request(requestId);
      if (stato !== 'da_trattare' && stato !== 'per_medico')
        throw new ReadyError(400, 'stato non valido');
      if (r.stato === 'trattato' || r.stato === 'non_accolto')
        throw new ReadyError(409, 'richiesta già chiusa');
      r.stato = stato;
      r.cambiataIl = this.stamp();
    });
  }

  answerRequest(requestId: string, a: ReadyAnswer) {
    return answer(() => {
      const r = this.request(requestId);
      if (
        !a?.testo?.trim() ||
        !a.autore?.trim() ||
        !['trattato', 'non_accolto', 'attesa_paziente'].includes(a.esito ?? '')
      )
        throw new ReadyError(400, 'risposta incompleta');
      this.state.risposte.push({ richiesta: r.id, risposta: copy(a) });
      r.stato = a.esito;
      r.cambiataIl = this.stamp();
      if (a.esito === 'attesa_paziente')
        (r.messaggi ??= []).push({
          id: crypto.randomUUID(),
          da: 'studio',
          autore: a.autore,
          testo: a.testo,
          il: r.cambiataIl,
        });
    });
  }

  appointments(from: string, to: string) {
    return answer(() => {
      const list = [...this.state.appuntamenti.values()].filter(
        (a) => a.inizio.slice(0, 10) >= from && a.inizio.slice(0, 10) <= to,
      );
      return copy(list);
    });
  }

  createAppointment(a: NewReadyAppointment) {
    return answer(() => {
      if (!FISCAL_CODE.test(a?.codiceFiscale ?? '') || !Date.parse(a.inizio) || !(a.durata > 0))
        throw new ReadyError(400, 'appuntamento incompleto');
      const created: ReadyAppointment = {
        ...copy(a),
        id: crypto.randomUUID(),
        stato: 'confermato',
      };
      this.state.appuntamenti.set(created.id, created);
      return copy(created);
    });
  }

  moveAppointment(id: string, inizio: string, durata: number) {
    return answer(() => {
      const a = this.appointment(id);
      if (!inizio || !Date.parse(inizio) || !(Number(durata) > 0))
        throw new ReadyError(400, 'orario non valido');
      a.inizio = inizio;
      a.durata = Number(durata);
      return copy(a);
    });
  }

  cancelAppointment(id: string) {
    return answer(() => {
      this.appointment(id).stato = 'disdetto';
    });
  }

  settings() {
    return answer(() => {
      return copy(this.state.impostazioni);
    });
  }

  saveSettings(s: ReadySettings) {
    return answer(() => {
      const okHours =
        Array.isArray(s?.orari) &&
        s.orari.every(
          (o) =>
            Number.isInteger(o.giorno) &&
            o.giorno >= 1 &&
            o.giorno <= 7 &&
            TIME.test(o.dalle) &&
            TIME.test(o.alle) &&
            o.dalle < o.alle,
        );
      const okKinds =
        Array.isArray(s?.tipi) &&
        s.tipi.every(
          (k) =>
            (k.motivo === 'visita' || k.motivo === 'referti') &&
            Number.isInteger(k.durata) &&
            k.durata > 0 &&
            typeof k.prenotabile === 'boolean',
        );
      if (!okHours || !okKinds) throw new ReadyError(400, 'impostazioni non valide');
      this.state.impostazioni = { orari: copy(s.orari), tipi: copy(s.tipi) };
      return copy(this.state.impostazioni);
    });
  }

  sendMessage(m: ReadyMessage) {
    return answer(() => {
      const text = typeof m?.testo === 'string' ? m.testo.trim() : '';
      if (
        !Array.isArray(m?.codiciFiscali) ||
        !m.codiciFiscali.every((c) => FISCAL_CODE.test(c)) ||
        !text ||
        text.length > 1000
      )
        throw new ReadyError(400, 'messaggio non valido');
      const known = new Set(this.state.assistiti.map((p) => p.codiceFiscale));
      const to = [...new Set(m.codiciFiscali)].filter((c) => known.has(c));
      this.state.messaggi.push({ codiciFiscali: to, testo: text });
      return { destinatari: to.length };
    });
  }

  /** Una richiesta arrivata dall'app, con gli allegati. */
  addRequest(r: NewReadyRequest, files: ReadyFile[] = []): ReadyRequest {
    const at = this.stamp();
    const allegati = files.map((f) => {
      const id = crypto.randomUUID();
      this.state.allegati.set(id, f);
      return { id, nome: f.nome, tipo: f.tipo, byte: f.dati.byteLength };
    });
    const request: ReadyRequest = {
      id: crypto.randomUUID(),
      tipo: 'farmaci',
      testo: '',
      stato: 'da_trattare',
      arrivataIl: at,
      cambiataIl: at,
      presaInCaricoIl: null,
      scrittoDa: null,
      scadenza: new Date(
        Date.parse(r.arrivataIl ?? at) + SIMULATOR_DUE_HOURS * 3_600_000,
      ).toISOString(),
      messaggi: [],
      ...r,
      allegati,
    };
    this.state.richieste.set(request.id, request);
    return request;
  }

  /** Chi ha scritto la richiesta risponde a una domanda dello studio (D461): torna da trattare. */
  patientReplies(requestId: string, testo: string) {
    const r = this.request(requestId);
    const at = this.stamp();
    (r.messaggi ??= []).push({
      id: crypto.randomUUID(),
      da: 'paziente',
      autore: r.scrittoDa ?? `${r.nome} ${r.cognome}`,
      testo,
      il: at,
    });
    r.stato = 'da_trattare';
    r.cambiataIl = at;
  }

  addAppointment(a: Omit<ReadyAppointment, 'id'>): ReadyAppointment {
    const created = { ...a, id: crypto.randomUUID() };
    this.state.appuntamenti.set(created.id, created);
    return created;
  }
}
