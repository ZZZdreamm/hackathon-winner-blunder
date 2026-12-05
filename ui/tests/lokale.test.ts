import { describe, expect, it } from "vitest";
import { liczbaLokali, nazwaPietra, numerLokalu, polozenieLokalu } from "../src/wspolne/lokale";

const BLOK = { staircases: 2, floors: 10, aptsPerFloor: 4 };

describe("numeracja lokali", () => {
  it("zgadza się z przykładem z KONTRAKT §4.1 (A, klatka 1, piętro 1, m. 5)", () => {
    expect(polozenieLokalu(BLOK, "5")).toEqual({ staircase: 1, floor: 1, position: 1 });
  });

  it("parter, przejście do drugiej klatki i ostatni lokal", () => {
    expect(polozenieLokalu(BLOK, "1")).toEqual({ staircase: 1, floor: 0, position: 1 });
    expect(polozenieLokalu(BLOK, "40")).toEqual({ staircase: 1, floor: 9, position: 4 });
    expect(polozenieLokalu(BLOK, "41")).toEqual({ staircase: 2, floor: 0, position: 1 });
    expect(polozenieLokalu(BLOK, "80")).toEqual({ staircase: 2, floor: 9, position: 4 });
  });

  it("numer → położenie → numer dla wszystkich lokali", () => {
    for (let n = 1; n <= liczbaLokali(BLOK); n++) {
      const p = polozenieLokalu(BLOK, String(n));
      expect(p).not.toBeNull();
      expect(numerLokalu(BLOK, p!)).toBe(n);
    }
  });

  it("zwraca null dla numerów spoza budynku i nie-liczb", () => {
    for (const zly of ["0", "81", "-1", "5a", "", "1.5"]) expect(polozenieLokalu(BLOK, zly)).toBeNull();
  });

  it("nazywa piętra", () => {
    expect(nazwaPietra(0)).toBe("parter");
    expect(nazwaPietra(3)).toBe("piętro 3");
  });
});
