import { describe, expect, it } from "vitest";
import { dlugoscM, odlegloscM, punktNaLinii, punktWWielokacie, srodek, type LonLat } from "../src/wspolne/geo";

describe("geo", () => {
  it("liczy odległość (1° szerokości ≈ 111 km)", () => {
    expect(odlegloscM([21, 52], [21, 53])).toBeGreaterThan(111_000);
    expect(odlegloscM([21, 52], [21, 53])).toBeLessThan(111_400);
    expect(odlegloscM([21, 52], [21, 52])).toBe(0);
  });

  it("sprawdza punkt w wielokącie", () => {
    const kw: LonLat[] = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
    expect(punktWWielokacie([0.5, 0.5], kw)).toBe(true);
    expect(punktWWielokacie([1.5, 0.5], kw)).toBe(false);
  });

  it("środek pomija punkt domykający", () => {
    expect(srodek([[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]])).toEqual([1, 1]);
  });

  it("punkt na linii: początek, środek, za końcem", () => {
    const l: LonLat[] = [[21, 52], [21, 52.001]];
    const d = dlugoscM(l);
    expect(punktNaLinii(l, 0)).toEqual([21, 52]);
    expect(punktNaLinii(l, d / 2)[1]).toBeCloseTo(52.0005, 6);
    expect(punktNaLinii(l, d * 10)).toEqual([21, 52.001]);
    expect(punktNaLinii(l, -5)).toEqual([21, 52]);
  });
});
