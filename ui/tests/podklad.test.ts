import { describe, expect, it } from "vitest";
import { parsujPodklad, podpisyUlic, wczytajPodklad, wybierzPodpisy } from "../src/wspolne/podklad";
import { odlegloscM } from "../src/wspolne/geo";
import { mapaZDanych } from "./pomocnicze";

describe("podkład mapy z OpenStreetMap (data/warszawa-osm.geojson)", () => {
  const p = wczytajPodklad();

  it("ma ulice, budynki, Wisłę i atrybucję ODbL", () => {
    const rodzaje = new Set(p.obiekty.map((o) => o.rodzaj));
    expect([...rodzaje].sort()).toEqual(["building", "park", "road", "water"]);
    expect(p.obiekty.some((o) => o.rodzaj === "water" && o.nazwa === "Wisła")).toBe(true);
    expect(p.obiekty.filter((o) => o.rodzaj === "road").length).toBeGreaterThan(100);
    expect(p.atrybucja).toMatch(/OpenStreetMap/);
  });

  it("ulice wokół osiedla mają nazwy", () => {
    const nazwy = new Set(podpisyUlic(p).map((x) => x.nazwa));
    for (const n of ["Aleja Stanów Zjednoczonych", "Saska", "Afrykańska", "Egipska", "Wał Miedzeszyński"]) {
      expect(nazwy.has(n)).toBe(true);
    }
  });

  it("wybrane podpisy nie nachodzą na siebie ani na etykiety bloków", () => {
    const bloki = mapaZDanych().budynki.map((b) => b.srodek);
    const wybrane = wybierzPodpisy(podpisyUlic(p), bloki);
    expect(wybrane.length).toBeGreaterThan(5);
    for (const a of wybrane) {
      for (const b of bloki) expect(odlegloscM(a.punkt, b)).toBeGreaterThanOrEqual(90);
      for (const c of wybrane) if (a !== c) expect(odlegloscM(a.punkt, c.punkt)).toBeGreaterThanOrEqual(160);
    }
  });

  it("pomija błędne obiekty i odrzuca zły plik", () => {
    const ok = parsujPodklad({
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: { type: "LineString", coordinates: [[21, 52], [21.001, 52]] }, properties: { kind: "road", class: "residential", name: "X" } },
        { type: "Feature", geometry: { type: "Point", coordinates: [21, 52] }, properties: { kind: "road" } },
        { type: "Feature", geometry: { type: "LineString", coordinates: [[21, 52]] }, properties: { kind: "nieznany" } },
      ],
    });
    expect(ok.obiekty).toHaveLength(1);
    expect(() => parsujPodklad({ type: "Feature" })).toThrow(/FeatureCollection/);
  });
});
