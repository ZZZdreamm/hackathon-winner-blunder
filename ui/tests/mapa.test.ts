import { describe, expect, it } from "vitest";
import { budynekWStrefie, parsujOsiedle, parsujTrase } from "../src/wspolne/mapa";
import { domkniety, dlugoscM, odlegloscM, odlegloscOdLiniiM } from "../src/wspolne/geo";
import { czytajJson, mapaZDanych } from "./pomocnicze";

const ZASIEG_M = 150;

describe("pliki mapy z data/ (C1, KONTRAKT §4.3)", () => {
  const mapa = mapaZDanych();

  it("ma 6 bloków A–F z układem 2 klatki × 10 pięter × 4 lokale (480 lokali)", () => {
    expect(mapa.budynki.map((b) => b.buildingId)).toEqual(["A", "B", "C", "D", "E", "F"]);
    for (const b of mapa.budynki) {
      expect(b.label).toBe(`Blok ${b.buildingId}`);
      expect([b.staircases, b.floors, b.aptsPerFloor]).toEqual([2, 10, 4]);
    }
    expect(mapa.budynki.reduce((s, b) => s + b.staircases * b.floors * b.aptsPerFloor, 0)).toBe(480);
  });

  it("bloki A–C leżą w strefie ewakuacji, D–F poza nią", () => {
    const wStrefie = mapa.budynki.filter((b) => budynekWStrefie(b, mapa.strefy)).map((b) => b.buildingId);
    expect(wStrefie).toEqual(["A", "B", "C"]);
  });

  it("strefa ma nazwę i datę nakazu ewakuacji", () => {
    expect(mapa.strefy).toHaveLength(1);
    expect(mapa.strefy[0]!.name).toBe("Strefa ewakuacji – zalew");
    expect(Date.parse(mapa.strefy[0]!.evacuationOrderedAt!)).not.toBeNaN();
  });

  it("trasa jest zamkniętą pętlą, a każdy blok jest w zasięgu 150 m z trasy", () => {
    expect(domkniety(mapa.trasa.linia)).toBe(true);
    expect(mapa.trasa.speedKmh).toBe(20);
    expect(dlugoscM(mapa.trasa.linia)).toBeGreaterThan(500);
    for (const b of mapa.budynki) expect(odlegloscOdLiniiM(b.srodek, mapa.trasa.linia)).toBeLessThan(ZASIEG_M);
  });

  it("baza (depot) jest poza zasięgiem każdego bloku", () => {
    for (const b of mapa.budynki) expect(odlegloscM(mapa.trasa.depot, b.srodek)).toBeGreaterThan(ZASIEG_M);
  });

  it("obrysy bloków to prawdziwe budynki z OSM o realnym rozmiarze (30–120 m)", () => {
    for (const b of mapa.budynki) {
      let najdluzszy = 0;
      for (const p of b.obrys) for (const q of b.obrys) najdluzszy = Math.max(najdluzszy, odlegloscM(p, q));
      expect(najdluzszy).toBeGreaterThan(30);
      expect(najdluzszy).toBeLessThan(120);
    }
  });

  it("bloki stoją co najmniej 80 m od siebie (etykiety na mapie się nie nakładają)", () => {
    for (const a of mapa.budynki) {
      for (const b of mapa.budynki) {
        if (a.buildingId < b.buildingId) expect(odlegloscM(a.srodek, b.srodek)).toBeGreaterThan(80);
      }
    }
  });
});

describe("walidacja plików mapy", () => {
  it("odrzuca niedomknięty wielokąt", () => {
    const osiedle = czytajJson("../data/osiedle.geojson") as { features: { geometry: { coordinates: number[][][] } }[] };
    osiedle.features[0]!.geometry.coordinates[0]!.pop();
    expect(() => parsujOsiedle(osiedle)).toThrow(/domknięty/);
  });

  it("odrzuca powtórzone buildingId", () => {
    const osiedle = czytajJson("../data/osiedle.geojson") as { features: { properties: { buildingId: string } }[] };
    osiedle.features[1]!.properties.buildingId = "A";
    expect(() => parsujOsiedle(osiedle)).toThrow(/powtórzone/);
  });

  it("odrzuca trasę bez depot", () => {
    const trasa = czytajJson("../data/trasa.geojson") as { features: { properties: Record<string, unknown> }[] };
    delete trasa.features[0]!.properties.depot;
    expect(() => parsujTrase(trasa)).toThrow(/depot/);
  });

  it("odrzuca coś, co nie jest FeatureCollection", () => {
    expect(() => parsujOsiedle({ type: "Feature" })).toThrow(/FeatureCollection/);
  });
});
