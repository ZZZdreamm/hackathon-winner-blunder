import { describe, expect, it } from "vitest";
import { maProblem, raportDlaSztabu, wizytaWMieszkaniu } from "../src/sztab/raport";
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
          meterId: "1",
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
    // A m.5 ma zamkniętą wizytę (POMOC), więc trafia do sprawdzonych, a nie do problemów.
    expect(r.mieszkaniaZProblemami.map((m) => `${m.buildingId}${m.apartment}`)).toEqual(["B17"]);
    expect(r.mieszkaniaSprawdzone).toEqual([
      {
        meterId: "1",
        buildingId: "A",
        apartment: "5",
        floor: 1,
        status: "AKTYWNOSC",
        inEvacZone: true,
        taskId: "T-1",
        wynik: "POMOC",
        opisWyniku: "Ktoś był w mieszkaniu, zajęliśmy się nim",
        czasWizyty: "2026-12-06T10:20:00Z",
      },
    ]);
    expect(r.wizyty).toHaveLength(1);
    expect(r.wizyty[0]).toMatchObject({ taskId: "T-1", wynik: "POMOC", stan: "ZAMKNIETE" });
    expect(r.wizyty[0]!.adres).not.toMatch(/\u00a0/);
    expect(r.wizyty[0]!.historia).toEqual([{ czas: "2026-12-06T10:20:00Z", urzadzenie: "WOZ-LAPTOP", wynik: "POMOC" }]);
  });

  it("wynik OSOBA BYŁA przenosi mieszkanie „ktoś został” z problemów do sprawdzonych (scenariusz B m.22)", () => {
    const stan: StanSztabu = {
      ...STAN_POCZATKOWY,
      liczniki: { "22": licznik({ meterId: "22", buildingId: "B", apartment: "22", floor: 5, status: "AKTYWNOSC", inEvacZone: true }) },
      zadania: [
        zadanie({
          taskId: "T-0002",
          meterId: "22",
          state: "ZAMKNIETE",
          outcome: "POMOC",
          history: [zdarzenie({ taskId: "T-0002", outcome: "POMOC", deviceTime: "2026-12-06T12:05:26Z" })],
        }),
      ],
    };
    const r = raportDlaSztabu(stan);
    expect(r.mieszkaniaZProblemami).toEqual([]);
    expect(r.mieszkaniaSprawdzone).toHaveLength(1);
    expect(r.mieszkaniaSprawdzone[0]).toMatchObject({ apartment: "22", wynik: "POMOC", opisWyniku: "Ktoś był w mieszkaniu, zajęliśmy się nim", czasWizyty: "2026-12-06T12:05:26Z" });
    expect(r.wizyty[0]).toMatchObject({ wynik: "POMOC", opisWyniku: "Ktoś był w mieszkaniu, zajęliśmy się nim" });
    // licznik nadal pokazuje to, co zmierzył radiem
    expect(r.podsumowanie.AKTYWNOSC).toBe(1);
  });

  it("nowe otwarte zadanie po wizycie (np. aktywność po wizycie) przywraca mieszkanie do problemów", () => {
    const zadania = [
      zadanie({ taskId: "T-1", meterId: "9", state: "ZAMKNIETE", outcome: "NIKOGO", history: [zdarzenie({ taskId: "T-1", outcome: "NIKOGO", deviceTime: "2026-12-06T10:20:00Z" })] }),
      zadanie({ taskId: "T-2", meterId: "9", state: "OTWARTE", reason: "AKTYWNOSC_PO_WIZYCIE" }),
    ];
    expect(wizytaWMieszkaniu("9", zadania)).toBeNull();
    const stan: StanSztabu = { ...STAN_POCZATKOWY, liczniki: { "9": licznik({ meterId: "9" }) }, zadania };
    const r = raportDlaSztabu(stan);
    expect(r.mieszkaniaZProblemami.map((m) => m.meterId)).toEqual(["9"]);
    expect(r.mieszkaniaSprawdzone).toEqual([]);
  });

  it("konflikt raportów i brak wizyty nie liczą się jako sprawdzone; liczy się ostatnia zamknięta wizyta", () => {
    expect(wizytaWMieszkaniu("9", [zadanie({ meterId: "9", state: "KONFLIKT", outcome: "OK" })])).toBeNull();
    expect(wizytaWMieszkaniu("9", [])).toBeNull();
    const w = wizytaWMieszkaniu("9", [
      zadanie({ taskId: "T-1", meterId: "9", state: "ZAMKNIETE", outcome: "NIKOGO", history: [zdarzenie({ outcome: "NIKOGO", deviceTime: "2026-12-06T10:20:00Z" })] }),
      zadanie({ taskId: "T-2", meterId: "9", state: "ZAMKNIETE", outcome: "KARETKA", history: [zdarzenie({ outcome: "KARETKA", deviceTime: "2026-12-06T12:40:00Z" })] }),
    ]);
    expect(w).toMatchObject({ taskId: "T-2", wynik: "KARETKA", opisWyniku: "Zagrożenie życia" });
  });
});
