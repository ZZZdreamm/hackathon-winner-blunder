/**
 * Lokalny magazyn PWA ekipy w IndexedDB: outbox niewysłanych zdarzeń, kopia zadań i metadane
 * (deviceId, seq, cursor). Przeżywa przeładowanie strony i pracę w trybie samolotowym.
 */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Zadanie, Zdarzenie } from "../wspolne/kontrakt";

export interface WpisOutboxu {
  zdarzenie: Zdarzenie;
  /** lokalny znacznik utworzenia (ms) — do okna cofania; nie jest wysyłany */
  utworzonoMs: number;
}

export interface Meta {
  deviceId: string;
  seq: number;
  cursor: number;
  ostatniaSynchronizacja: string | null;
  /** zadania, które to urządzenie już zgłosiło (nie pokazujemy ich ponownie) */
  zgloszone: string[];
}

export interface Magazyn {
  meta(): Promise<Meta>;
  zapiszMeta(m: Meta): Promise<void>;
  outbox(): Promise<WpisOutboxu[]>;
  dodajDoOutboxu(w: WpisOutboxu): Promise<void>;
  usunZOutboxu(eventIds: string[]): Promise<void>;
  zadania(): Promise<Zadanie[]>;
  zapiszZadania(z: Zadanie[]): Promise<void>;
}

interface Schemat extends DBSchema {
  outbox: { key: string; value: WpisOutboxu };
  zadania: { key: string; value: Zadanie };
  meta: { key: string; value: Meta };
}

const NAZWA_BAZY = "heartbeat-ekipa";
const KLUCZ_META = "meta";

export function domyslneMeta(deviceId: string): Meta {
  return { deviceId, seq: 0, cursor: 0, ostatniaSynchronizacja: null, zgloszone: [] };
}

export function losoweIdUrzadzenia(): string {
  const znaki = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = globalThis.crypto.getRandomValues(new Uint8Array(4));
  return `EKIPA-${[...b].map((x) => znaki[x % znaki.length]).join("")}`;
}

export class MagazynIdb implements Magazyn {
  private constructor(
    private readonly db: IDBPDatabase<Schemat>,
    private readonly nowyDeviceId: () => string,
  ) {}

  static async otworz(nowyDeviceId: () => string = losoweIdUrzadzenia, nazwa = NAZWA_BAZY): Promise<MagazynIdb> {
    const db = await openDB<Schemat>(nazwa, 1, {
      upgrade(baza) {
        baza.createObjectStore("outbox", { keyPath: "zdarzenie.eventId" });
        baza.createObjectStore("zadania", { keyPath: "taskId" });
        baza.createObjectStore("meta");
      },
    });
    return new MagazynIdb(db, nowyDeviceId);
  }

  async meta(): Promise<Meta> {
    const m = await this.db.get("meta", KLUCZ_META);
    if (m) return m;
    const nowe = domyslneMeta(this.nowyDeviceId());
    await this.db.put("meta", nowe, KLUCZ_META);
    return nowe;
  }

  async zapiszMeta(m: Meta): Promise<void> {
    await this.db.put("meta", m, KLUCZ_META);
  }

  async outbox(): Promise<WpisOutboxu[]> {
    const wpisy = await this.db.getAll("outbox");
    return wpisy.sort((a, b) => a.zdarzenie.seq - b.zdarzenie.seq);
  }

  async dodajDoOutboxu(w: WpisOutboxu): Promise<void> {
    await this.db.put("outbox", w);
  }

  async usunZOutboxu(eventIds: string[]): Promise<void> {
    const tx = this.db.transaction("outbox", "readwrite");
    await Promise.all([...eventIds.map((id) => tx.store.delete(id)), tx.done]);
  }

  async zadania(): Promise<Zadanie[]> {
    return this.db.getAll("zadania");
  }

  async zapiszZadania(z: Zadanie[]): Promise<void> {
    const tx = this.db.transaction("zadania", "readwrite");
    await Promise.all([...z.map((zad) => tx.store.put(zad)), tx.done]);
  }

  zamknij(): void {
    this.db.close();
  }
}
