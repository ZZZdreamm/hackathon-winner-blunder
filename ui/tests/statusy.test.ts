import { describe, expect, it } from "vitest";
import { STATUSY, POWODY, WYNIKI, WYNIKI_DO_WYBORU } from "../src/wspolne/kontrakt";
import { OPIS_POWODU, podsumujBudynek, WYGLADY, WYNIK_UI, wygladStatusu, wygladWizyty } from "../src/wspolne/statusy";
import { svgKsztaltu } from "../src/wspolne/ksztalty";
import { licznik } from "./pomocnicze";

describe("wygląd statusów (PLAN §6)", () => {
  it("mapuje statusy na kolor + kształt zgodnie z planem", () => {
    expect(wygladStatusu(licznik({ status: "AKTYWNOSC", inEvacZone: true }))).toBe(WYGLADY.aktywnoscStrefa);
    expect(wygladStatusu(licznik({ status: "AKTYWNOSC", inEvacZone: false }))).toBe(WYGLADY.aktywnosc);
    expect(wygladStatusu(licznik({ status: "WYCIEK" }))).toBe(WYGLADY.wyciek);
    expect(wygladStatusu(licznik({ status: "CISZA" }))).toBe(WYGLADY.cisza);
    expect(wygladStatusu(licznik({ status: "BUDYNEK_BEZ_WODY" }))).toBe(WYGLADY.bezWody);
    expect(wygladStatusu(licznik({ status: "CZEKA" }))).toBe(WYGLADY.czeka);
    expect(wygladStatusu(licznik({ status: "BRAK_DANYCH" }))).toBe(WYGLADY.brakDanych);
    expect(WYGLADY.aktywnoscStrefa.ksztalt).toBe("kolo");
    expect(WYGLADY.wyciek.ksztalt).toBe("trojkat");
    expect(WYGLADY.cisza.ksztalt).toBe("obrys-kwadrat");
    expect(WYGLADY.czeka.ksztalt).toBe("obrys-kolo");
    expect(WYGLADY.brakDanych.ksztalt).toBe("krzyzyk");
  });

  it("każdy status ma wygląd, a para (kształt, kolor) jest unikalna", () => {
    for (const s of STATUSY) expect(wygladStatusu(licznik({ status: s }))).toBeDefined();
    const pary = Object.values(WYGLADY).map((w) => `${w.ksztalt}|${w.kolor}`);
    expect(new Set(pary).size).toBe(pary.length);
    const etykiety = Object.values(WYGLADY).map((w) => w.etykieta);
    expect(new Set(etykiety).size).toBe(etykiety.length);
  });

  it("każdy powód zadania ma opis", () => {
    for (const p of POWODY) expect(OPIS_POWODU[p].length).toBeGreaterThan(5);
  });

  it("SVG kształtów jest poprawny i nie zawiera danych z zewnątrz", () => {
    for (const w of Object.values(WYGLADY)) {
      const svg = svgKsztaltu(w.ksztalt, w.kolor, 20);
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg.endsWith("</svg>")).toBe(true);
      expect(svg).toContain(w.kolor);
    }
  });
});

describe("podsumowanie budynku", () => {
  it("bez odczytów: brak głównego statusu", () => {
    const p = podsumujBudynek([], null);
    expect(p.glowny).toBeNull();
    expect(p.razem).toBe(0);
  });

  it("najważniejszy jest „ktoś został w strefie”, liczniki posortowane wg wagi", () => {
    const p = podsumujBudynek(
      [
        licznik({ status: "CISZA" }),
        licznik({ status: "CISZA" }),
        licznik({ status: "WYCIEK" }),
        licznik({ status: "AKTYWNOSC", inEvacZone: true }),
      ],
      null,
    );
    expect(p.glowny).toBe(WYGLADY.aktywnoscStrefa);
    expect(p.liczniki.map((l) => [l.wyglad.klucz, l.liczba])).toEqual([
      ["aktywnoscStrefa", 1],
      ["wyciek", 1],
      ["cisza", 2],
    ]);
  });

  it("brak danych jest ważniejszy niż zwykła aktywność i cisza", () => {
    const p = podsumujBudynek(
      [licznik({ status: "AKTYWNOSC", inEvacZone: false }), licznik({ status: "CISZA" }), licznik({ status: "BRAK_DANYCH" })],
      null,
    );
    expect(p.glowny).toBe(WYGLADY.brakDanych);
  });

  it("status budynku BUDYNEK_BEZ_WODY wymusza kreskowanie", () => {
    const p = podsumujBudynek([licznik({ status: "CISZA" })], "BUDYNEK_BEZ_WODY");
    expect(p.bezWody).toBe(true);
    expect(p.glowny).toBe(WYGLADY.bezWody);
  });
});

describe("wyniki wizyty do wyboru (UI)", () => {
  it("załoga wybiera tylko OSOBA BYŁA albo NIKOGO; kody kontraktu bez zmian", () => {
    expect([...WYNIKI_DO_WYBORU]).toEqual(["POMOC", "NIKOGO"]);
    for (const w of WYNIKI_DO_WYBORU) expect(WYNIKI).toContain(w);
    expect(WYNIK_UI.POMOC.etykieta).toBe("OSOBA BYŁA");
    expect(WYNIK_UI.NIKOGO.opis).toBe("Mieszkanie puste albo nikt nie otworzył");
  });
});

describe("mieszkania sprawdzone przez załogę", () => {
  it("wynik wizyty zastępuje odczyt radiowy: OSOBA BYŁA i NIKOGO mają własny wygląd", () => {
    const czerwone = licznik({ status: "AKTYWNOSC", inEvacZone: true });
    expect(wygladStatusu(czerwone)).toBe(WYGLADY.aktywnoscStrefa);
    expect(wygladStatusu(czerwone, "POMOC")).toBe(WYGLADY.sprawdzoneOsoba);
    expect(wygladStatusu(czerwone, "NIKOGO")).toBe(WYGLADY.sprawdzonePuste);
    // stare kody z historii: każdy wynik poza NIKOGO znaczy, że ktoś był
    expect(wygladWizyty("OK")).toBe(WYGLADY.sprawdzoneOsoba);
    expect(wygladWizyty("KARETKA")).toBe(WYGLADY.sprawdzoneOsoba);
  });

  it("budynek przestaje świecić na czerwono, gdy jedyne mieszkanie „ktoś został” jest sprawdzone", () => {
    const przed = podsumujBudynek(
      [licznik({ status: "AKTYWNOSC", inEvacZone: true }), licznik({ status: "CZEKA", inEvacZone: true })],
      null,
    );
    expect(przed.glowny).toBe(WYGLADY.aktywnoscStrefa);
    const po = podsumujBudynek(
      [{ ...licznik({ status: "AKTYWNOSC", inEvacZone: true }), wizyta: "POMOC" }, licznik({ status: "CZEKA", inEvacZone: true })],
      null,
    );
    expect(po.glowny).toBe(WYGLADY.czeka);
    expect(po.liczniki.map((l) => [l.wyglad.klucz, l.liczba])).toEqual([
      ["czeka", 1],
      ["sprawdzoneOsoba", 1],
    ]);
  });
});
