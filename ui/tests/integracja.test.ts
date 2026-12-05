/**
 * Test integracyjny: makieta odbiornika (osobny proces) + klient ws /ui + silniki dwóch ekip.
 * Przechodzi cały proces z PLAN §5: tryb kryzysowy → przejazdy → zadania → konflikt → rozstrzygnięcie
 * → koniec kryzysu z usunięciem danych.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { reduktor, STAN_POCZATKOWY, type StanSztabu } from "../src/sztab/stan";
import { parsujZdarzenieUi, type Zadanie } from "../src/wspolne/kontrakt";
import { SilnikSynchronizacji } from "../src/ekipa/silnik";
import { rozstrzygnij, zakonczKryzys } from "../src/sztab/api";
import { MagazynPamiec } from "./pomocnicze";

const PORT = 3900 + Math.floor(Math.random() * 500);
const API = `http://127.0.0.1:${PORT}/api`;
const katalogUi = fileURLToPath(new URL("..", import.meta.url));

let proces: ChildProcess;
let ws: WebSocket;
let stan: StanSztabu = STAN_POCZATKOWY;

async function czekaj(warunek: () => boolean, opis: string, ms = 20_000): Promise<void> {
  const koniec = Date.now() + ms;
  while (!warunek()) {
    if (Date.now() > koniec) throw new Error(`Przekroczono czas oczekiwania: ${opis}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

beforeAll(async () => {
  proces = spawn(process.execPath, ["--import", "tsx", "mock-server/server.ts"], {
    cwd: katalogUi,
    env: { ...process.env, PORT: String(PORT), SPEED: "100", PAUSE_MS: "200", AUTOSTART: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let wyjscie = "";
  proces.stdout?.on("data", (d: Buffer) => (wyjscie += d.toString()));
  proces.stderr?.on("data", (d: Buffer) => (wyjscie += d.toString()));
  await czekaj(() => wyjscie.includes("odbiornik na"), `start makiety: ${wyjscie}`);
  ws = new WebSocket(`ws://127.0.0.1:${PORT}/ui`);
  ws.on("message", (dane: Buffer) => {
    const z = parsujZdarzenieUi(dane.toString());
    if (z) stan = reduktor(stan, { type: "zdarzenie", z });
  });
  await new Promise<void>((ok, blad) => {
    ws.once("open", () => ok());
    ws.once("error", blad);
  });
}, 30_000);

afterAll(() => {
  ws?.close();
  proces?.kill();
});

const ekipa = (deviceId: string): Promise<SilnikSynchronizacji> =>
  SilnikSynchronizacji.utworz({ magazyn: new MagazynPamiec(deviceId), urlSync: `${API}/sync`, oknoCofaniaMs: 0 });

describe("makieta odbiornika end-to-end", () => {
  it("tryb kryzysowy i dwa przejazdy dają statusy 480 liczników i zadania", async () => {
    await czekaj(() => stan.kryzys.active, "tryb kryzysowy");
    expect(stan.kryzys.area).toBe("Osiedle Przykładowe");
    await czekaj(() => (stan.pojazd?.passId ?? 0) >= 2 && !stan.pojazd!.inPass && stan.zadania.length >= 6, "koniec przejazdu 2", 25_000);
    expect(Object.keys(stan.liczniki)).toHaveLength(480);
    expect(stan.statusBudynkow.D).toBe("BUDYNEK_BEZ_WODY");
    const powody = new Set(stan.zadania.map((z) => z.reason));
    expect(powody.has("MOPS_BRAK_DANYCH")).toBe(true);
    expect(powody.has("STREFA_AKTYWNOSC")).toBe(true);
  }, 30_000);

  it("dwie ekipy offline raportują sprzecznie → KARETKA + KONFLIKT, sztab rozstrzyga", async () => {
    const a = await ekipa("EKIPA-1");
    const b = await ekipa("EKIPA-2");
    expect(await a.synchronizuj()).toBe(true);
    expect(await b.synchronizuj()).toBe(true);
    const cel: Zadanie = a.widok().doZrobienia.find((z) => z.reason === "STREFA_AKTYWNOSC")!;
    expect(cel).toBeDefined();
    expect(b.widok().doZrobienia.some((z) => z.taskId === cel.taskId)).toBe(true);

    await a.zglos(cel.taskId, "NIKOGO");
    await b.zglos(cel.taskId, "KARETKA");
    expect(await a.synchronizuj()).toBe(true);
    expect(await b.synchronizuj()).toBe(true);
    expect(a.widok().outbox).toHaveLength(0);
    expect(b.widok().outbox).toHaveLength(0);

    await czekaj(() => stan.zadania.find((z) => z.taskId === cel.taskId)?.state === "KONFLIKT", "konflikt w sztabie");
    const wSztabie = stan.zadania.find((z) => z.taskId === cel.taskId)!;
    expect(wSztabie).toMatchObject({ outcome: "KARETKA", conflict: true });
    expect(wSztabie.history.map((e) => e.deviceId).sort()).toEqual(["EKIPA-1", "EKIPA-2"]);

    const odp = await rozstrzygnij(API, cel.taskId, "POMOC", new Date().toISOString());
    expect(odp.accepted).toHaveLength(1);
    await czekaj(() => stan.zadania.find((z) => z.taskId === cel.taskId)?.state === "ZAMKNIETE", "rozstrzygnięcie");
    expect(stan.zadania.find((z) => z.taskId === cel.taskId)?.outcome).toBe("POMOC");

    await a.synchronizuj();
    expect(a.widok().zadania.find((z) => z.taskId === cel.taskId)?.state).toBe("ZAMKNIETE");
  });

  it("synchronizacja jest idempotentna (powtórzone zdarzenie nie dubluje historii)", async () => {
    const zad = stan.zadania.find((z) => z.state === "OTWARTE")!;
    const zdarzenie = {
      eventId: "11111111-2222-4333-8444-555555555555",
      deviceId: "EKIPA-9",
      seq: 1,
      taskId: zad.taskId,
      outcome: "OK",
      note: "",
      deviceTime: new Date().toISOString(),
    };
    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${API}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: "EKIPA-9", cursor: 0, events: [zdarzenie] }),
      });
      expect((await r.json()).accepted).toEqual([zdarzenie.eventId]);
    }
    await czekaj(() => stan.zadania.find((z) => z.taskId === zad.taskId)?.state === "ZAMKNIETE", "zamknięcie");
    expect(stan.zadania.find((z) => z.taskId === zad.taskId)!.history).toHaveLength(1);
  });

  it("koniec kryzysu wymaga PIN-u i usuwa dane", async () => {
    await expect(zakonczKryzys(API, "0000")).rejects.toThrow(/403/);
    await zakonczKryzys(API, "1234");
    await czekaj(() => !stan.kryzys.active && Object.keys(stan.liczniki).length === 0, "usunięcie danych");
    expect(stan.zadania).toEqual([]);
    expect(stan.pojazd).toMatchObject({ passId: 0, inPass: false });
    expect(stan.simTime).toBe("2026-12-06T06:55:00.000Z"); // kolejne demo znów od początku
  });
});
