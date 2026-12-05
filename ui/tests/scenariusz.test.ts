import { describe, expect, it } from "vitest";
import type { MeterStatus } from "../src/wspolne/kontrakt";
import { brakDanych, czyOdbierany, generujLiczniki, noweZadania, regulaZadania, statusPoOdbiorze, type LicznikMakiety } from "../mock-server/logika/scenariusz";
import { licznik, mapaZDanych, zadanie, zdarzenie } from "./pomocnicze";

const mapa = mapaZDanych();
const liczniki = generujLiczniki(mapa);
const znajdz = (b: string, apt: string): LicznikMakiety => liczniki.find((l) => l.buildingId === b && l.apartment === apt)!;
const T = "2026-12-06T09:05:00Z";

/** Symuluje pełny przejazd, w którym odbieramy wszystko, co da się odebrać. */
function przejazd(passId: number, poprzednie = new Map<string, MeterStatus>()): Map<string, MeterStatus> {
  const wynik = new Map(poprzednie);
  for (const l of liczniki) {
    const m = czyOdbierany(l, passId) ? statusPoOdbiorze(l, passId, T, wynik.get(l.meterId)) : brakDanych(l, wynik.get(l.meterId));
    wynik.set(l.meterId, m);
  }
  return wynik;
}

describe("liczniki makiety", () => {
  it("480 liczników, unikalne 8-cyfrowe ID, strefa A–C, 2 osoby MOPS, połowa z rekordem dobowym", () => {
    expect(liczniki).toHaveLength(480);
    expect(new Set(liczniki.map((l) => l.meterId)).size).toBe(480);
    for (const l of liczniki) expect(l.meterId).toMatch(/^\d{8}$/);
    expect(new Set(liczniki.filter((l) => l.inEvacZone).map((l) => l.buildingId))).toEqual(new Set(["A", "B", "C"]));
    expect(liczniki.filter((l) => l.mops).map((l) => `${l.buildingId}-${l.apartment}`)).toEqual(["E-12", "F-79"]);
    expect(liczniki.filter((l) => l.hasDailyHistory)).toHaveLength(240);
    expect(znajdz("A", "5")).toMatchObject({ staircase: 1, floor: 1 });
  });
});

describe("scenariusz demo (PLAN §5)", () => {
  const p1 = przejazd(1);
  const p2 = przejazd(2, p1);
  const p3 = przejazd(3, p2);
  const st = (p: Map<string, MeterStatus>, b: string, apt: string): MeterStatus => p.get(znajdz(b, apt).meterId)!;

  it("przejazd 1: bez rekordu dobowego → CZEKA, z rekordem → status od razu", () => {
    expect(st(p1, "A", "5").status).toBe("CZEKA");
    expect(st(p1, "E", "12")).toMatchObject({ status: "CISZA", confidence: "WYSOKA", mops: "SAMOTNY_SENIOR" });
    expect(st(p1, "B", "18").status).toBe("CISZA");
  });

  it("przejazd 2: 3 osoby zostały w strefie, wyciek, budynek bez wody, brak danych", () => {
    const czerwone = [...p2.values()].filter((m) => m.status === "AKTYWNOSC" && m.inEvacZone);
    expect(czerwone.map((m) => `${m.buildingId}-${m.apartment}`).sort()).toEqual(["A-5", "B-23", "C-61"]);
    expect(st(p2, "B", "17").status).toBe("WYCIEK");
    expect([...p2.values()].filter((m) => m.buildingId === "D").every((m) => m.status === "BUDYNEK_BEZ_WODY")).toBe(true);
    expect([...p2.values()].filter((m) => m.status === "BRAK_DANYCH").map((m) => `${m.buildingId}-${m.apartment}`)).toEqual(["F-79", "F-80"]);
    expect(st(p2, "E", "12").lastActivity).toBe("2026-12-05T19:05:00.000Z"); // 14 h przed odczytem
  });

  it("przejazd 3: m. 5 w bloku A zabrane — już bez aktywności", () => {
    expect(st(p3, "A", "5").status).toBe("CISZA");
    expect(st(p3, "B", "23").status).toBe("AKTYWNOSC");
    expect(st(p3, "A", "5").passes).toEqual([1, 2, 3]);
  });

  it("zadania po przejeździe 2: P1 MOPS i strefa, P2 MOPS bez danych, P3 wyciek", () => {
    let n = 0;
    const zad = noweZadania(liczniki, p2, [], T, () => ++n);
    expect(zad.map((z) => [z.priority, z.reason, `${z.buildingId}-${z.apartment}`])).toEqual([
      [1, "MOPS_CISZA", "E-12"],
      // w grupie: najdłużej od ostatniej aktywności (B-23: 28 min, C-61: 26 min, A-5: 10 min)
      [1, "STREFA_AKTYWNOSC", "B-23"],
      [1, "STREFA_AKTYWNOSC", "C-61"],
      [1, "STREFA_AKTYWNOSC", "A-5"],
      [2, "MOPS_BRAK_DANYCH", "F-79"],
      [3, "WYCIEK", "B-17"],
    ]);
    expect(zad.map((z) => z.taskId).sort()).toEqual(["T-0001", "T-0002", "T-0003", "T-0004", "T-0005", "T-0006"]);
    // drugi raz nic nowego (bez duplikatów)
    expect(noweZadania(liczniki, p2, zad, T, () => ++n)).toEqual([]);
  });

  it("reguła 4: NIKOGO, a potem aktywność → nowe zadanie AKTYWNOSC_PO_WIZYCIE", () => {
    const l = znajdz("B", "23");
    const zamkniete = zadanie({
      taskId: "T-9",
      meterId: l.meterId,
      state: "ZAMKNIETE",
      outcome: "NIKOGO",
      history: [zdarzenie({ taskId: "T-9", outcome: "NIKOGO", deviceTime: "2026-12-06T09:30:00Z" })],
    });
    const statusy = new Map([[l.meterId, licznik({ meterId: l.meterId, status: "AKTYWNOSC", lastSeen: "2026-12-06T11:05:00Z" })]]);
    const nowe = noweZadania(liczniki, statusy, [zamkniete], "2026-12-06T11:10:00Z", () => 10);
    expect(nowe.map((z) => [z.priority, z.reason])).toEqual([[1, "AKTYWNOSC_PO_WIZYCIE"]]);
    const zamknieteOk = { ...zamkniete, outcome: "OK" as const };
    expect(noweZadania(liczniki, statusy, [zamknieteOk], "2026-12-06T11:10:00Z", () => 11)).toEqual([]);
  });

  it("regulaZadania nie tworzy zadań dla zwykłej aktywności poza strefą", () => {
    expect(regulaZadania(licznik({ status: "AKTYWNOSC", inEvacZone: false }))).toBeNull();
    expect(regulaZadania(licznik({ status: "WYCIEK", inEvacZone: false }))).toBeNull();
  });
});
