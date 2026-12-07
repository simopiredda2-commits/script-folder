import { MAX_UPLOAD_BYTES_IN_MEMORY, MAX_UPLOADS_PER_USER, UPLOAD_TTL_MS } from './limits';
import type { ExportAttachment, ReadFile } from './table';

/**
 * File caricati, tenuti in memoria tra il caricamento e l'importazione (tappa 15). Il file si
 * carica una volta; mappatura, anteprima, prova e importazione lavorano sulle tabelle lette. Il
 * contenuto non va mai nel database: dopo l'importazione, o dopo un'ora, si dimentica; nella storia
 * restano nome, impronta e dimensione. Un riavvio del servizio lo dimentica: si ricarica il file.
 * Con più istanze del servizio il file sta in quella che l'ha ricevuto (da rivedere allora).
 */

export interface StoredUpload {
  batchId: string;
  archiveId: string;
  userId: string;
  file: ReadFile;
  /** Dimensione del file caricato, per il tetto della memoria. */
  size: number;
  expiresAt: number;
}

export class UploadStore {
  private readonly items = new Map<string, StoredUpload>();
  constructor(private readonly now: () => Date) {}

  private sweep() {
    const t = this.now().getTime();
    for (const [k, v] of this.items) if (v.expiresAt <= t) this.items.delete(k);
  }

  private total() {
    let n = 0;
    for (const v of this.items.values()) n += v.size;
    return n;
  }

  put(u: Omit<StoredUpload, 'expiresAt'>): void {
    this.sweep();
    // Di ogni utente restano gli ultimi file caricati; poi, per la memoria del servizio, esce il
    // più vecchio di tutti finché il nuovo ci sta.
    const own = [...this.items.values()].filter((v) => v.userId === u.userId);
    for (const old of own.slice(0, Math.max(0, own.length - (MAX_UPLOADS_PER_USER - 1))))
      this.items.delete(old.batchId);
    while (this.items.size > 0 && this.total() + u.size > MAX_UPLOAD_BYTES_IN_MEMORY) {
      const oldest = this.items.keys().next().value;
      if (oldest === undefined) break;
      this.items.delete(oldest);
    }
    this.items.set(u.batchId, { ...u, expiresAt: this.now().getTime() + UPLOAD_TTL_MS });
  }

  /** Il file di un'importazione, solo per chi l'ha caricato. */
  get(batchId: string, userId: string): StoredUpload | undefined {
    this.sweep();
    const u = this.items.get(batchId);
    return u && u.userId === userId ? u : undefined;
  }

  delete(batchId: string): void {
    this.items.delete(batchId);
  }
}

/** Un allegato dell'esportazione che aspetta il suo file (D398), con il paziente dell'archivio. */
export interface PendingAttachment extends Omit<ExportAttachment, 'content'> {
  patientId: string;
}

interface PendingList {
  userId: string;
  archiveId: string;
  items: Map<string, PendingAttachment>;
  expiresAt: number;
}

/**
 * Gli allegati scritti dopo i dati che aspettano il loro file (D398): solo l'elenco, senza i
 * file, fino a un'ora dall'ultimo file arrivato. Un riavvio lo dimentica: si importa di nuovo la
 * stessa esportazione, e dati e file già scritti non si ripetono (provenienza delle righe).
 */
export class PendingAttachments {
  private readonly lists = new Map<string, PendingList>();
  constructor(private readonly now: () => Date) {}

  private sweep() {
    const t = this.now().getTime();
    for (const [k, v] of this.lists) if (v.expiresAt <= t) this.lists.delete(k);
  }

  put(batchId: string, userId: string, archiveId: string, items: PendingAttachment[]): void {
    this.sweep();
    if (!items.length) {
      this.lists.delete(batchId);
      return;
    }
    this.lists.set(batchId, {
      userId,
      archiveId,
      items: new Map(items.map((i) => [i.id, i])),
      expiresAt: this.now().getTime() + UPLOAD_TTL_MS,
    });
  }

  /** L'elenco di un'importazione, solo per chi l'ha fatta; ogni lettura sposta la scadenza. */
  get(batchId: string, userId: string): Map<string, PendingAttachment> | undefined {
    this.sweep();
    const l = this.lists.get(batchId);
    if (!l || l.userId !== userId) return undefined;
    l.expiresAt = this.now().getTime() + UPLOAD_TTL_MS;
    return l.items;
  }

  /** Il file è arrivato: esce dall'elenco, e l'elenco vuoto si dimentica. */
  done(batchId: string, id: string): number {
    const l = this.lists.get(batchId);
    if (!l) return 0;
    l.items.delete(id);
    if (!l.items.size) this.lists.delete(batchId);
    return l.items.size;
  }
}
