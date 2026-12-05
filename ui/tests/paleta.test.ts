import { describe, expect, it } from "vitest";
import { KOLOR, kontrast, TLO, TLO_KARTY, TLO_PANELU } from "../src/wspolne/paleta";
import { WYGLADY, WYNIK_UI } from "../src/wspolne/statusy";
import { czytajTekst } from "./pomocnicze";

describe("system wizualny (C6)", () => {
  it("liczy kontrast zgodnie z WCAG", () => {
    expect(kontrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(kontrast("#777777", "#777777")).toBeCloseTo(1, 5);
  });

  it("każdy kolor ma kontrast ≥ 7:1 na każdym tle", () => {
    for (const tlo of [TLO, TLO_PANELU, TLO_KARTY]) {
      for (const [nazwa, kolor] of Object.entries(KOLOR)) {
        expect(kontrast(kolor, tlo), `${nazwa} na ${tlo}`).toBeGreaterThanOrEqual(7);
      }
    }
  });

  it("statusy i wyniki używają wyłącznie kolorów z palety", () => {
    const paleta = new Set<string>(Object.values(KOLOR));
    for (const w of Object.values(WYGLADY)) expect(paleta.has(w.kolor)).toBe(true);
    for (const w of Object.values(WYNIK_UI)) expect(paleta.has(w.kolor)).toBe(true);
  });

  it("zmienne CSS w style.css mają te same wartości co paleta.ts", () => {
    const css = czytajTekst("src/wspolne/style.css");
    const zmienna = (n: string): string | undefined => new RegExp(`--${n}:\\s*(#[0-9a-f]{6})`, "i").exec(css)?.[1];
    expect(zmienna("tlo")).toBe(TLO);
    expect(zmienna("tlo-panelu")).toBe(TLO_PANELU);
    expect(zmienna("tlo-karty")).toBe(TLO_KARTY);
    const mapowanie: Record<string, keyof typeof KOLOR> = {
      tekst: "tekst",
      "tekst-drugi": "tekstDrugi",
      czerwony: "czerwony",
      zielony: "zielony",
      zolty: "zolty",
      fiolet: "fiolet",
      szary: "szary",
      niebieski: "niebieski",
      pomarancz: "pomarancz",
    };
    for (const [css_, ts] of Object.entries(mapowanie)) expect(zmienna(css_), css_).toBe(KOLOR[ts]);
  });

  it("czcionka bazowa ≥ 18 px i żaden rozmiar w px poniżej 18", () => {
    for (const plik of ["src/wspolne/style.css", "src/sztab/sztab.css", "src/ekipa/ekipa.css"]) {
      const css = czytajTekst(plik);
      for (const m of css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
        expect(Number(m[1]), `${plik}: ${m[0]}`).toBeGreaterThanOrEqual(18);
      }
      for (const m of css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)rem/g)) {
        expect(Number(m[1]) * 20, `${plik}: ${m[0]} przy bazie 20 px`).toBeGreaterThanOrEqual(18);
      }
    }
  });
});
