import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MagazynIdb } from "../src/ekipa/magazyn";
import { INTERWAL_MS, OKNO_COFANIA_MS, przerwaPoBledzie, SilnikSynchronizacji, wybierzDoZrobienia } from "../src/ekipa/silnik";
import type { OdpowiedzSync, Zadanie, ZadanieSync } from "../src/wspolne/kontrakt";
import { MagazynPamiec, zadanie, zdarzenie } from "./pomocnicze";

let licznikBaz = 0;
const nowaBaza = (): Promise<MagazynIdb> => MagazynIdb.otworz(() => "EKIPA-T", `test-${++licznikBaz}`);

/** Prosty serwer synchronizacji w pamięci (przyjmuje wszystko, zwraca zadania od kursora). */
function serwer(zadania: Zadanie[], opcje: { odrzucaj?: (eventId: string) => boolean } = {}) {
  const wyslane: ZadanieSync[] = [];
  let cursor = 10;
  const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const cialo = JSON.parse(String(init?.body)) as ZadanieSync;
    wyslane.push(cialo);
    const accepted = cialo.events.map((e) => e.eventId).filter((id) => !opcje.odrzucaj?.(id));
    const odp: OdpowiedzSync = { cursor: ++cursor, accepted, events: [], tasks: cialo.cursor === 0 ? zadania : [] };
    return new Response(JSON.stringify(odp), { status: 200 });
  });
  return { fetchFn, wyslane };
}

describe("wybór bieżącego zadania", () => {
  const zad = [
    zadanie({ taskId: "T-3", priority: 3, createdAt: "2026-12-06T10:00:00Z" }),
    zadanie({ taskId: "T-2", priority: 1, createdAt: "2026-12-06T10:05:00Z" }),
    zadanie({ taskId: "T-1", priority: 1, createdAt: "2026-12-06T10:00:00Z" }),
    zadanie({ taskId: "T-Z", priority: 1, state: "ZAMKNIETE" }),
    zadanie({ taskId: "T-K", priority: 1, state: "KONFLIKT" }),
    zadanie({ taskId: "T-M", priority: 1, history: [zdarzenie({ deviceId: "EKIPA-T" })] }),
  ];
  it("tylko otwarte, niezgłoszone, wg priorytetu i czasu", () => {
    expect(wybierzDoZrobienia(zad, "EKIPA-T", new Set()).map((z) => z.taskId)).toEqual(["T-1", "T-2", "T-3"]);
    expect(wybierzDoZrobienia(zad, "EKIPA-T", new Set(["T-1"])).map((z) => z.taskId)).toEqual(["T-2", "T-3"]);
  });
  it("zadanie zgłoszone przez inną ekipę nadal jest do zrobienia (może dać konflikt)", () => {
    const z = [zadanie({ taskId: "T-X", history: [zdarzenie({ deviceId: "EKIPA-INNA" })] })];
    expect(wybierzDoZrobienia(z, "EKIPA-T", new Set())).toHaveLength(1);
  });
  it("pominięte idą na koniec w kolejności pomijania", () => {
    expect(wybierzDoZrobienia(zad, "EKIPA-T", new Set(), ["T-2", "T-1"]).map((z) => z.taskId)).toEqual(["T-3", "T-2", "T-1"]);
  });
});

describe("przerwa po błędzie", () => {
  it("rośnie wykładniczo do 2 min", () => {
    expect(przerwaPoBledzie(1)).toBe(2_000);
    expect(przerwaPoBledzie(2)).toBe(4_000);
    expect(przerwaPoBledzie(3)).toBe(8_000);
    expect(przerwaPoBledzie(20)).toBe(120_000);
  });
});

describe("silnik synchronizacji z IndexedDB", () => {
  let czas = Date.parse("2026-12-06T10:20:00Z");
  const teraz = (): number => czas;
  beforeEach(() => {
    czas = Date.parse("2026-12-06T10:20:00Z");
  });

  it("pobiera zadania przy pierwszej synchronizacji i zapisuje kursor", async () => {
    const m = await nowaBaza();
    const s = serwer([zadanie()]);
    const silnik = await SilnikSynchronizacji.utworz({ magazyn: m, urlSync: "/api/sync", fetch: s.fetchFn, teraz });
    expect(await silnik.synchronizuj()).toBe(true);
    expect(s.wyslane[0]).toEqual({ deviceId: "EKIPA-T", cursor: 0, events: [] });
    expect(silnik.widok().doZrobienia.map((z) => z.taskId)).toEqual(["T-0007"]);
    expect((await m.meta()).cursor).toBe(11);
    expect(await m.zadania()).toHaveLength(1);
  });

  it("zgłoszenie trafia do outboxu, przeżywa restart i jest wysyłane dopiero po oknie cofania", async () => {
    const m = await nowaBaza();
    const s = serwer([zadanie()]);
    const silnik = await SilnikSynchronizacji.utworz({ magazyn: m, urlSync: "/api/sync", fetch: s.fetchFn, teraz });
    await silnik.synchronizuj();
    const e = await silnik.zglos("T-0007", "KARETKA");
    expect(e).toMatchObject({ deviceId: "EKIPA-T", seq: 1, taskId: "T-0007", outcome: "KARETKA", deviceTime: "2026-12-06T10:20:00.000Z" });
    expect(silnik.widok().doZrobienia).toHaveLength(0);
    expect(silnik.widok().outbox).toHaveLength(1);

    // restart aplikacji (np. przeładowanie strony w trybie samolotowym)
    const poRestarcie = await SilnikSynchronizacji.utworz({ magazyn: m, urlSync: "/api/sync", fetch: s.fetchFn, teraz });
    expect(poRestarcie.widok().outbox.map((w) => w.zdarzenie.eventId)).toEqual([e.eventId]);
    expect(poRestarcie.widok().doZrobienia).toHaveLength(0);

    await poRestarcie.synchronizuj(); // jeszcze w oknie cofania
    expect(s.wyslane[1]!.events).toEqual([]);
    expect(poRestarcie.widok().outbox).toHaveLength(1);

    czas += OKNO_COFANIA_MS;
    await poRestarcie.synchronizuj();
    expect(s.wyslane[2]!.events.map((x) => x.eventId)).toEqual([e.eventId]);
    expect(s.wyslane[2]!.cursor).toBe(12);
    expect(poRestarcie.widok().outbox).toHaveLength(0);
    expect(await m.outbox()).toHaveLength(0);
  });

  it("z outboxu znikają wyłącznie zdarzenia z listy accepted", async () => {
    const m = await nowaBaza();
    let odrzucone = "";
    const s = serwer([], { odrzucaj: (id) => id === odrzucone });
    const silnik = await SilnikSynchronizacji.utworz({ magazyn: m, urlSync: "/api/sync", fetch: s.fetchFn, teraz });
    const a = await silnik.zglos("T-1", "OK");
    const b = await silnik.zglos("T-2", "NIKOGO");
    odrzucone = b.eventId;
    czas += OKNO_COFANIA_MS;
    await silnik.synchronizuj();
    expect(s.wyslane[0]!.events.map((x) => x.seq)).toEqual([1, 2]);
    expect(silnik.widok().outbox.map((w) => w.zdarzenie.eventId)).toEqual([b.eventId]);
    expect(a.eventId).not.toBe(b.eventId);
  });

  it("bez sieci nie wysyła, a błąd serwera zostawia outbox", async () => {
    const m = await nowaBaza();
    let online = false;
    const fetchFn = vi.fn(async () => new Response("awaria", { status: 503 }));
    const silnik = await SilnikSynchronizacji.utworz({ magazyn: m, urlSync: "/api/sync", fetch: fetchFn, teraz, czyOnline: () => online });
    await silnik.zglos("T-1", "POMOC");
    czas += OKNO_COFANIA_MS;
    expect(await silnik.synchronizuj()).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(silnik.widok().online).toBe(false);
    online = true;
    expect(await silnik.synchronizuj()).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(silnik.widok().blad).toBe("HTTP 503");
    expect(silnik.widok().outbox).toHaveLength(1);
  });

  it("odrzuca niepoprawną odpowiedź serwera", async () => {
    const m = await nowaBaza();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const silnik = await SilnikSynchronizacji.utworz({ magazyn: m, urlSync: "/api/sync", fetch: fetchFn, teraz });
    expect(await silnik.synchronizuj()).toBe(false);
    expect(silnik.widok().blad).toBe("niepoprawna odpowiedź serwera");
  });

  it("cofnięcie przed wysłaniem przywraca zadanie, po wysłaniu jest niemożliwe", async () => {
    const m = await nowaBaza();
    const s = serwer([zadanie()]);
    const silnik = await SilnikSynchronizacji.utworz({ magazyn: m, urlSync: "/api/sync", fetch: s.fetchFn, teraz });
    await silnik.synchronizuj();
    const e = await silnik.zglos("T-0007", "OK");
    expect(await silnik.cofnij(e.eventId)).toBe(true);
    expect(silnik.widok().outbox).toHaveLength(0);
    expect(silnik.widok().doZrobienia.map((z) => z.taskId)).toEqual(["T-0007"]);
    expect((await m.meta()).zgloszone).toEqual([]);

    const e2 = await silnik.zglos("T-0007", "NIKOGO");
    expect(e2.seq).toBe(2); // seq nie cofa się
    czas += OKNO_COFANIA_MS;
    await silnik.synchronizuj();
    expect(await silnik.cofnij(e2.eventId)).toBe(false);
  });

  it("scala przyrostowe zmiany zadań z serwera", async () => {
    const m = await nowaBaza();
    const odpowiedzi: OdpowiedzSync[] = [
      { cursor: 1, accepted: [], events: [], tasks: [zadanie({ taskId: "T-1" }), zadanie({ taskId: "T-2" })] },
      { cursor: 2, accepted: [], events: [], tasks: [zadanie({ taskId: "T-1", state: "ZAMKNIETE", outcome: "OK" })] },
    ];
    const fetchFn = vi.fn(async () => new Response(JSON.stringify(odpowiedzi.shift()), { status: 200 }));
    const silnik = await SilnikSynchronizacji.utworz({ magazyn: m, urlSync: "/api/sync", fetch: fetchFn, teraz });
    await silnik.synchronizuj();
    await silnik.synchronizuj();
    expect(silnik.widok().zadania).toHaveLength(2);
    expect(silnik.widok().doZrobienia.map((z) => z.taskId)).toEqual(["T-2"]);
    expect((await m.zadania()).find((z) => z.taskId === "T-1")?.state).toBe("ZAMKNIETE");
  });

  it("nadaje deviceId przy pierwszym uruchomieniu i go zapamiętuje", async () => {
    const m = await MagazynIdb.otworz(() => "EKIPA-2", `test-${++licznikBaz}`);
    expect((await m.meta()).deviceId).toBe("EKIPA-2");
    const tenSam = await MagazynIdb.otworz(() => "INNE", `test-${licznikBaz}`);
    expect((await tenSam.meta()).deviceId).toBe("EKIPA-2");
  });
});

describe("harmonogram synchronizacji", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("synchronizuje na starcie, co 15 s, po oknie cofania, a po błędach z rosnącą przerwą", async () => {
    let awaria = false;
    const momenty: number[] = [];
    const t0 = Date.now();
    const fetchFn = vi.fn(async () => {
      momenty.push(Date.now() - t0);
      // serwer niczego nie przyjmuje — nieprzyjęte zdarzenie nie może wywołać lawiny zapytań
      return awaria
        ? new Response("", { status: 500 })
        : new Response(JSON.stringify({ cursor: 1, accepted: [], events: [], tasks: [] }), { status: 200 });
    });
    const silnik = await SilnikSynchronizacji.utworz({ magazyn: new MagazynPamiec(), urlSync: "/s", fetch: fetchFn, teraz: () => Date.now() });
    silnik.start();
    await vi.advanceTimersByTimeAsync(INTERWAL_MS); // start + 1 interwał
    await silnik.zglos("T-1", "OK"); // ma pójść zaraz po oknie cofania, a nie po 15 s
    await vi.advanceTimersByTimeAsync(OKNO_COFANIA_MS + 100);
    await vi.advanceTimersByTimeAsync(INTERWAL_MS);
    awaria = true;
    await vi.advanceTimersByTimeAsync(INTERWAL_MS + przerwaPoBledzie(1) + przerwaPoBledzie(2) + 100);
    silnik.stop();
    const poStopie = momenty.length;
    await vi.advanceTimersByTimeAsync(10 * INTERWAL_MS);
    expect(momenty.length).toBe(poStopie);

    const odstepy = momenty.slice(1).map((m, i) => m - momenty[i]!);
    expect(momenty[0]).toBe(0);
    expect(odstepy).toEqual([
      INTERWAL_MS, // zwykły interwał
      OKNO_COFANIA_MS + 50, // zgłoszenie wysłane tuż po oknie cofania
      INTERWAL_MS, // nieprzyjęte zdarzenie → zwykły interwał, bez lawiny
      INTERWAL_MS, // pierwsza awaria
      przerwaPoBledzie(1),
      przerwaPoBledzie(2),
    ]);
    expect(silnik.widok().outbox).toHaveLength(1);
  });
});
