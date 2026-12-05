/**
 * Silnik synchronizacji PWA ekipy (KONTRAKT §6.2):
 * - zgłoszenie trafia najpierw do outboxu w IndexedDB (działa bez sieci),
 * - przez 5 s można je cofnąć (zabezpieczenie przed pomyłką przy 1 kliknięciu),
 * - synchronizacja co 15 s, natychmiast po zdarzeniu `online`, przy błędach z wydłużającą się
 *   przerwą (do 2 min); z outboxu usuwamy wyłącznie zdarzenia z listy `accepted`.
 */
import type { OdpowiedzSync, Wynik, Zadanie, Zdarzenie } from "../wspolne/kontrakt";
import { noweId } from "../wspolne/id";
import type { Magazyn, Meta, WpisOutboxu } from "./magazyn";

export const OKNO_COFANIA_MS = 5_000;
export const INTERWAL_MS = 15_000;
export const MAKS_PRZERWA_MS = 120_000;

export interface Widok {
  deviceId: string;
  zadania: Zadanie[];
  doZrobienia: Zadanie[];
  outbox: WpisOutboxu[];
  online: boolean;
  wysylanie: boolean;
  ostatniaSynchronizacja: string | null;
  blad: string | null;
}

export interface OpcjeSilnika {
  magazyn: Magazyn;
  urlSync: string;
  fetch?: typeof fetch;
  teraz?: () => number;
  czyOnline?: () => boolean;
  oknoCofaniaMs?: number;
  interwalMs?: number;
}

export function przerwaPoBledzie(proby: number): number {
  return Math.min(2_000 * 2 ** Math.max(0, proby - 1), MAKS_PRZERWA_MS);
}

/** Zadania do wykonania przez to urządzenie: otwarte, jeszcze nie zgłoszone, P1 → P3. */
export function wybierzDoZrobienia(
  zadania: Zadanie[],
  deviceId: string,
  zgloszone: ReadonlySet<string>,
  pominiete: readonly string[] = [],
): Zadanie[] {
  const lista = zadania
    .filter(
      (z) =>
        z.state === "OTWARTE" &&
        !zgloszone.has(z.taskId) &&
        !z.history.some((e) => e.deviceId === deviceId),
    )
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.taskId.localeCompare(b.taskId),
    );
  const pozycja = (id: string): number => pominiete.indexOf(id);
  return [
    ...lista.filter((z) => pozycja(z.taskId) === -1),
    ...lista.filter((z) => pozycja(z.taskId) !== -1).sort((a, b) => pozycja(a.taskId) - pozycja(b.taskId)),
  ];
}

function poprawnaOdpowiedz(v: unknown): v is OdpowiedzSync {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.cursor === "number" &&
    Array.isArray(o.accepted) &&
    o.accepted.every((x) => typeof x === "string") &&
    Array.isArray(o.tasks) &&
    (o.events === undefined || Array.isArray(o.events))
  );
}

export class SilnikSynchronizacji {
  private meta: Meta;
  private outbox: WpisOutboxu[];
  private zadania: Zadanie[];
  private pominiete: string[] = [];
  private wysylane = new Set<string>();
  private wTrakcie: Promise<boolean> | null = null;
  private proby = 0;
  private blad: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private terminMs = Infinity;
  private uruchomiony = false;
  private sluchacze = new Set<(w: Widok) => void>();
  private readonly teraz: () => number;
  private readonly fetchFn: typeof fetch;
  private readonly czyOnline: () => boolean;
  private readonly oknoCofaniaMs: number;
  private readonly interwalMs: number;

  private constructor(
    private readonly o: OpcjeSilnika,
    meta: Meta,
    outbox: WpisOutboxu[],
    zadania: Zadanie[],
  ) {
    this.meta = meta;
    this.outbox = outbox;
    this.zadania = zadania;
    this.teraz = o.teraz ?? Date.now;
    this.fetchFn = o.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    this.czyOnline = o.czyOnline ?? (() => globalThis.navigator?.onLine ?? true);
    this.oknoCofaniaMs = o.oknoCofaniaMs ?? OKNO_COFANIA_MS;
    this.interwalMs = o.interwalMs ?? INTERWAL_MS;
  }

  static async utworz(o: OpcjeSilnika): Promise<SilnikSynchronizacji> {
    const [meta, outbox, zadania] = await Promise.all([o.magazyn.meta(), o.magazyn.outbox(), o.magazyn.zadania()]);
    return new SilnikSynchronizacji(o, meta, outbox, zadania);
  }

  widok(): Widok {
    return {
      deviceId: this.meta.deviceId,
      zadania: this.zadania,
      doZrobienia: wybierzDoZrobienia(this.zadania, this.meta.deviceId, new Set(this.meta.zgloszone), this.pominiete),
      outbox: this.outbox,
      online: this.czyOnline(),
      wysylanie: this.wTrakcie !== null,
      ostatniaSynchronizacja: this.meta.ostatniaSynchronizacja,
      blad: this.blad,
    };
  }

  subskrybuj(fn: (w: Widok) => void): () => void {
    this.sluchacze.add(fn);
    fn(this.widok());
    return () => this.sluchacze.delete(fn);
  }

  private powiadom(): void {
    const w = this.widok();
    for (const fn of this.sluchacze) fn(w);
  }

  /** Jedno kliknięcie = jedno zdarzenie w outboxie. */
  async zglos(taskId: string, outcome: Wynik, note = ""): Promise<Zdarzenie> {
    const seq = this.meta.seq + 1;
    const zdarzenie: Zdarzenie = {
      eventId: noweId(),
      deviceId: this.meta.deviceId,
      seq,
      taskId,
      outcome,
      note,
      deviceTime: new Date(this.teraz()).toISOString(),
    };
    const wpis: WpisOutboxu = { zdarzenie, utworzonoMs: this.teraz() };
    const meta: Meta = {
      ...this.meta,
      seq,
      zgloszone: this.meta.zgloszone.includes(taskId) ? this.meta.zgloszone : [...this.meta.zgloszone, taskId],
    };
    await this.o.magazyn.dodajDoOutboxu(wpis);
    await this.o.magazyn.zapiszMeta(meta);
    this.meta = meta;
    this.outbox = [...this.outbox, wpis];
    this.pominiete = this.pominiete.filter((id) => id !== taskId);
    this.powiadom();
    if (this.uruchomiony) this.zaplanuj(this.oknoCofaniaMs + 50);
    return zdarzenie;
  }

  /** Cofnięcie możliwe tylko dla zdarzenia, które jeszcze nie poszło do serwera. */
  async cofnij(eventId: string): Promise<boolean> {
    const wpis = this.outbox.find((w) => w.zdarzenie.eventId === eventId);
    if (!wpis || this.wysylane.has(eventId)) return false;
    await this.o.magazyn.usunZOutboxu([eventId]);
    this.outbox = this.outbox.filter((w) => w.zdarzenie.eventId !== eventId);
    const taskId = wpis.zdarzenie.taskId;
    const nadalZgloszone = this.outbox.some((w) => w.zdarzenie.taskId === taskId);
    if (!nadalZgloszone) {
      this.meta = { ...this.meta, zgloszone: this.meta.zgloszone.filter((id) => id !== taskId) };
      await this.o.magazyn.zapiszMeta(this.meta);
    }
    this.powiadom();
    return true;
  }

  /** Przesuwa zadanie na koniec kolejki (tylko w tej sesji, np. drzwi zablokowane). */
  pomin(taskId: string): void {
    this.pominiete = [...this.pominiete.filter((id) => id !== taskId), taskId];
    this.powiadom();
  }

  async synchronizuj(): Promise<boolean> {
    if (this.wTrakcie) return this.wTrakcie;
    if (!this.czyOnline()) {
      this.powiadom();
      return false;
    }
    this.wTrakcie = this.wykonajSynchronizacje();
    this.powiadom();
    try {
      return await this.wTrakcie;
    } finally {
      this.wTrakcie = null;
      this.wysylane.clear();
      this.powiadom();
    }
  }

  private async wykonajSynchronizacje(): Promise<boolean> {
    const granica = this.teraz() - this.oknoCofaniaMs;
    const gotowe = this.outbox.filter((w) => w.utworzonoMs <= granica).map((w) => w.zdarzenie);
    for (const z of gotowe) this.wysylane.add(z.eventId);
    try {
      const odp = await this.fetchFn(this.o.urlSync, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: this.meta.deviceId, cursor: this.meta.cursor, events: gotowe }),
      });
      if (!odp.ok) throw new Error(`HTTP ${odp.status}`);
      const dane: unknown = await odp.json();
      if (!poprawnaOdpowiedz(dane)) throw new Error("niepoprawna odpowiedź serwera");

      const przyjete = new Set(dane.accepted);
      const doUsuniecia = this.outbox.filter((w) => przyjete.has(w.zdarzenie.eventId)).map((w) => w.zdarzenie.eventId);
      if (doUsuniecia.length) await this.o.magazyn.usunZOutboxu(doUsuniecia);
      this.outbox = this.outbox.filter((w) => !przyjete.has(w.zdarzenie.eventId));

      if (dane.tasks.length) {
        await this.o.magazyn.zapiszZadania(dane.tasks);
        const wgId = new Map(this.zadania.map((z) => [z.taskId, z]));
        for (const z of dane.tasks) wgId.set(z.taskId, z);
        this.zadania = [...wgId.values()];
      }
      this.meta = { ...this.meta, cursor: dane.cursor, ostatniaSynchronizacja: new Date(this.teraz()).toISOString() };
      await this.o.magazyn.zapiszMeta(this.meta);
      this.proby = 0;
      this.blad = null;
      this.wysylane.clear();
      if (this.uruchomiony) this.zaplanuj(this.nastepnyTermin(), true);
      return true;
    } catch (e) {
      this.proby += 1;
      this.blad = e instanceof Error ? e.message : String(e);
      this.wysylane.clear();
      if (this.uruchomiony) this.zaplanuj(przerwaPoBledzie(this.proby), true);
      return false;
    }
  }

  /**
   * Zwykły interwał albo wcześniej — tuż po końcu okna cofania najstarszego zdarzenia, które
   * jeszcze w nim jest. Zdarzenia już wysłane, a nieprzyjęte, czekają na zwykły interwał
   * (inaczej nieprzyjęte zdarzenie powodowałoby zapytania co kilkadziesiąt ms).
   */
  private nastepnyTermin(): number {
    const teraz = this.teraz();
    const konceOkien = this.outbox
      .map((w) => w.utworzonoMs + this.oknoCofaniaMs)
      .filter((koniec) => koniec > teraz);
    if (konceOkien.length === 0) return this.interwalMs;
    return Math.max(50, Math.min(this.interwalMs, Math.min(...konceOkien) - teraz + 50));
  }

  private zaplanuj(ms: number, wymus = false): void {
    const termin = this.teraz() + ms;
    if (!wymus && this.timer && termin >= this.terminMs) return;
    if (this.timer) clearTimeout(this.timer);
    this.terminMs = termin;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.terminMs = Infinity;
      void this.synchronizuj().then((ok) => {
        // offline: synchronizuj nie planuje kolejnej próby — sprawdzamy ponownie po interwale
        if (!ok && this.uruchomiony && !this.timer) this.zaplanuj(this.interwalMs);
      });
    }, ms);
  }

  private readonly naOnline = (): void => {
    this.powiadom();
    void this.synchronizuj();
  };

  private readonly naOffline = (): void => {
    this.powiadom();
  };

  start(): void {
    if (this.uruchomiony) return;
    this.uruchomiony = true;
    globalThis.addEventListener?.("online", this.naOnline);
    globalThis.addEventListener?.("offline", this.naOffline);
    void this.synchronizuj().then(() => {
      if (this.uruchomiony && !this.timer) this.zaplanuj(this.nastepnyTermin());
    });
  }

  stop(): void {
    this.uruchomiony = false;
    globalThis.removeEventListener?.("online", this.naOnline);
    globalThis.removeEventListener?.("offline", this.naOffline);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.terminMs = Infinity;
  }
}
