import { describe, expect, it } from "vitest";
import { licznikiBudynku, reduktor, STAN_POCZATKOWY, zadaniaWgPriorytetu, type StanSztabu, opisPrzejazdu } from "../src/sztab/stan";
import type { ZdarzenieUi } from "../src/wspolne/kontrakt";
import { licznik, zadanie } from "./pomocnicze";

const z = (s: StanSztabu, ev: ZdarzenieUi): StanSztabu => reduktor(s, { type: "zdarzenie", z: ev });

describe("reduktor widoku sztabu", () => {
  it("snapshot zastępuje cały stan", () => {
    const s = z(STAN_POCZATKOWY, {
      type: "snapshot",
      crisis: { active: true, area: "Osiedle", expiresAt: "2026-12-09T08:00:00Z" },
      vehicle: { lat: 52.22, lon: 21.01, passId: 2, simTime: "2026-12-06T10:00:00Z", inPass: true },
      meters: [licznik(), licznik({ meterId: "2", buildingId: "B" })],
      buildings: [{ buildingId: "D", status: "BUDYNEK_BEZ_WODY" }],
      tasks: [zadanie()],
    });
    expect(s.kryzys.active).toBe(true);
    expect(s.simTime).toBe("2026-12-06T10:00:00Z");
    expect(Object.keys(s.liczniki).sort()).toEqual(["2", "25120042"]);
    expect(s.statusBudynkow.D).toBe("BUDYNEK_BEZ_WODY");
    expect(s.zadania).toHaveLength(1);
    expect(licznikiBudynku(s.liczniki, "B")).toHaveLength(1);
  });

  it("vehicle aktualizuje pozycję i czas symulacji, bez pola type", () => {
    const s = z(STAN_POCZATKOWY, { type: "vehicle", lat: 1, lon: 2, passId: 1, simTime: "2026-12-06T08:01:00Z", inPass: true });
    expect(s.pojazd).toEqual({ lat: 1, lon: 2, passId: 1, simTime: "2026-12-06T08:01:00Z", inPass: true });
    expect(s.simTime).toBe("2026-12-06T08:01:00Z");
  });

  it("meterStatus dopisuje lub nadpisuje jeden licznik", () => {
    let s = z(STAN_POCZATKOWY, { type: "meterStatus", ...licznik({ status: "CZEKA" }) });
    s = z(s, { type: "meterStatus", ...licznik({ status: "AKTYWNOSC" }) });
    expect(Object.values(s.liczniki)).toHaveLength(1);
    expect(s.liczniki["25120042"]!.status).toBe("AKTYWNOSC");
    expect("type" in s.liczniki["25120042"]!).toBe(false);
  });

  it("buildingStatus, tasks, crisis i stan połączenia", () => {
    let s = z(STAN_POCZATKOWY, { type: "buildingStatus", buildingId: "C", status: "BUDYNEK_BEZ_WODY" });
    s = z(s, { type: "tasks", tasks: [zadanie(), zadanie({ taskId: "T-2" })] });
    s = z(s, { type: "crisis", active: true, area: "X", expiresAt: "2026-12-09T08:00:00Z" });
    s = reduktor(s, { type: "polaczenie", stan: "polaczono" });
    expect(s.statusBudynkow.C).toBe("BUDYNEK_BEZ_WODY");
    expect(s.zadania).toHaveLength(2);
    expect(s.kryzys).toEqual({ active: true, area: "X", expiresAt: "2026-12-09T08:00:00Z" });
    expect(s.polaczenie).toBe("polaczono");
  });
});

describe("grupowanie zadań", () => {
  it("dzieli na P1/P2/P3, konflikty na górze, zamknięte na dole, reszta w kolejności serwera", () => {
    const g = zadaniaWgPriorytetu([
      zadanie({ taskId: "a", priority: 1, state: "ZAMKNIETE" }),
      zadanie({ taskId: "b", priority: 1 }),
      zadanie({ taskId: "c", priority: 3 }),
      zadanie({ taskId: "d", priority: 1, state: "KONFLIKT" }),
      zadanie({ taskId: "e", priority: 1 }),
      zadanie({ taskId: "f", priority: 2 }),
    ]);
    expect(g[1].map((x) => x.taskId)).toEqual(["d", "b", "e", "a"]);
    expect(g[2].map((x) => x.taskId)).toEqual(["f"]);
    expect(g[3].map((x) => x.taskId)).toEqual(["c"]);
  });
});

describe("opis przejazdu w pasku stanu", () => {
  const pojazd = (passId: number, inPass: boolean) => ({ lat: 0, lon: 0, passId, simTime: "2026-12-06T09:00:00Z", inPass });
  const zPrzejazdami = (passes: number[]) => ({ x: licznik({ meterId: "x", passes }) });

  it("brak przejazdów", () => {
    expect(opisPrzejazdu(null, {})).toEqual({ tekst: "Brak przejazdów", wTrakcie: false });
    expect(opisPrzejazdu(pojazd(0, false), {})).toEqual({ tekst: "Brak przejazdów", wTrakcie: false });
  });
  it("na trasie", () => {
    expect(opisPrzejazdu(pojazd(2, true), zPrzejazdami([1]))).toEqual({ tekst: "Przejazd 2 · w trakcie", wTrakcie: true });
  });
  it("dojazd z bazy: nowy passId, a żaden licznik go jeszcze nie ma", () => {
    expect(opisPrzejazdu(pojazd(2, false), zPrzejazdami([1]))).toEqual({ tekst: "Przejazd 2 · dojazd do trasy", wTrakcie: true });
  });
  it("po przejeździe (także po przeładowaniu strony)", () => {
    expect(opisPrzejazdu(pojazd(2, false), zPrzejazdami([1, 2]))).toEqual({ tekst: "Przejazd 2 · zakończony", wTrakcie: false });
  });
});
