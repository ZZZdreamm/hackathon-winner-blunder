import { describe, expect, it } from "vitest";
import { maProblem, raportDlaSztabu } from "../src/sztab/raport";
import { STAN_POCZATKOWY, type StanSztabu } from "../src/sztab/stan";
import { licznik, zadanie, zdarzenie } from "./pomocnicze";

describe("raport dla sztabu (zapisywany na laptopie w wozie)", () => {
  it("mieszkanie z problemem: ktoś w strefie, wyciek, brak danych; zwykła aktywność i cisza nie", () => {
    expect(maProblem(licznik({ status: "AKTYWNOSC", inEvacZone: true }))).toBe(true);
    expect(maProblem(licznik({ status: "AKTYWNOSC", inEvacZone: false }))).toBe(false);
    expect(maProblem(licznik({ status: "WYCIEK" }))).toBe(true);
    expect(maProblem(licznik({ status: "BRAK_DANYCH" }))).toBe(true);
    expect(maProblem(licznik({ status: "CISZA" }))).toBe(false);
  });

  it("zawiera podsumowanie, mieszkania z problemami i wyniki wizyt z historią", () => {
    const stan: StanSztabu = {
      ...STAN_POCZATKOWY,
      simTime: "2026-12-06T10:30:00Z",
      kryzys: { active: true, area: "Saska Kępa" },
      liczniki: {
        "1": licznik({ meterId: "1", buildingId: "A", apartment: "5", status: "AKTYWNOSC", inEvacZone: true }),
        "2": licznik({ meterId: "2", buildingId: "D", apartment: "3", status: "AKTYWNOSC", inEvacZone: false }),
        "3": licznik({ meterId: "3", buildingId: "B", apartment: "17", status: "WYCIEK" }),
      },
      statusBudynkow: { A: "NORMALNY" as never, D: "BUDYNEK_BEZ_WODY" },
      zadania: [
        zadanie({
          taskId: "T-1",
          buildingId: "A",
          apartment: "5",
          state: "ZAMKNIETE",
          outcome: "POMOC",
          history: [zdarzenie({ taskId: "T-1", deviceId: "WOZ-LAPTOP", outcome: "POMOC", deviceTime: "2026-12-06T10:20:00Z" })],
        }),
      ],
    };
    const r = raportDlaSztabu(stan);
    expect(r.rodzaj).toBe("raport-wozu");
    expect(r.obszar).toBe("Saska Kępa");
    expect(r.podsumowanie.AKTYWNOSC).toBe(2);
    expect(r.podsumowanie.WYCIEK).toBe(1);
    expect(r.budynkiBezWody).toEqual(["D"]);
    expect(r.mieszkaniaZProblemami.map((m) => `${m.buildingId}${m.apartment}`)).toEqual(["A5", "B17"]);
    expect(r.wizyty).toHaveLength(1);
    expect(r.wizyty[0]).toMatchObject({ taskId: "T-1", wynik: "POMOC", stan: "ZAMKNIETE" });
    expect(r.wizyty[0]!.adres).not.toMatch(/\u00a0/);
    expect(r.wizyty[0]!.historia).toEqual([{ czas: "2026-12-06T10:20:00Z", urzadzenie: "WOZ-LAPTOP", wynik: "POMOC" }]);
  });
});
