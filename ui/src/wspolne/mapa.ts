/**
 * Wczytywanie i walidacja plików mapy z data/ (KONTRAKT §4.3, właściciel: osoba C).
 * Funkcje przyjmują już sparsowany JSON, więc działają tak samo w przeglądarce i w Node.
 */
import { punktWWielokacie, srodek, type LonLat } from "./geo";

export interface Budynek {
  buildingId: string;
  label: string;
  staircases: number;
  floors: number;
  aptsPerFloor: number;
  obrys: LonLat[];
  srodek: LonLat;
}

export interface Strefa {
  zoneId: string;
  name: string;
  evacuationOrderedAt: string | null;
  obrys: LonLat[];
}

export interface Trasa {
  name: string;
  speedKmh: number;
  depot: LonLat;
  linia: LonLat[];
}

export interface Mapa {
  budynki: Budynek[];
  strefy: Strefa[];
  trasa: Trasa;
}

type Obiekt = Record<string, unknown>;

function blad(plik: string, opis: string): never {
  throw new Error(`[${plik}] ${opis}`);
}

function obiekt(v: unknown, plik: string, co: string): Obiekt {
  if (typeof v !== "object" || v === null || Array.isArray(v)) blad(plik, `${co}: oczekiwano obiektu`);
  return v as Obiekt;
}

function liczba(v: unknown, plik: string, co: string, min = -Infinity): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min) blad(plik, `${co}: oczekiwano liczby ≥ ${min}`);
  return v;
}

function tekst(v: unknown, plik: string, co: string): string {
  if (typeof v !== "string" || v.length === 0) blad(plik, `${co}: oczekiwano niepustego tekstu`);
  return v;
}

function wspolrzedna(v: unknown, plik: string, co: string): LonLat {
  if (!Array.isArray(v) || v.length < 2) blad(plik, `${co}: oczekiwano [lon, lat]`);
  const lon = liczba(v[0], plik, `${co} lon`);
  const lat = liczba(v[1], plik, `${co} lat`);
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) blad(plik, `${co}: współrzędne poza zakresem`);
  return [lon, lat];
}

function cechy(geojson: unknown, plik: string): Obiekt[] {
  const fc = obiekt(geojson, plik, "plik");
  if (fc.type !== "FeatureCollection" || !Array.isArray(fc.features)) {
    blad(plik, "oczekiwano FeatureCollection");
  }
  return fc.features.map((f, i) => obiekt(f, plik, `features[${i}]`));
}

function pierscienPoligonu(f: Obiekt, plik: string, co: string): LonLat[] {
  const g = obiekt(f.geometry, plik, `${co}.geometry`);
  if (g.type !== "Polygon" || !Array.isArray(g.coordinates) || !Array.isArray(g.coordinates[0])) {
    blad(plik, `${co}: oczekiwano Polygon`);
  }
  const pierscien = (g.coordinates[0] as unknown[]).map((p, i) => wspolrzedna(p, plik, `${co}[${i}]`));
  const a = pierscien[0];
  const b = pierscien[pierscien.length - 1];
  if (pierscien.length < 4 || !a || !b || a[0] !== b[0] || a[1] !== b[1]) {
    blad(plik, `${co}: pierścień musi być domknięty i mieć ≥ 4 punkty`);
  }
  return pierscien;
}

export function parsujOsiedle(geojson: unknown): Budynek[] {
  const plik = "osiedle.geojson";
  const budynki = cechy(geojson, plik).map((f, i) => {
    const co = `features[${i}]`;
    const p = obiekt(f.properties, plik, `${co}.properties`);
    const obrys = pierscienPoligonu(f, plik, co);
    const b: Budynek = {
      buildingId: tekst(p.buildingId, plik, `${co}.buildingId`),
      label: tekst(p.label, plik, `${co}.label`),
      staircases: liczba(p.staircases, plik, `${co}.staircases`, 1),
      floors: liczba(p.floors, plik, `${co}.floors`, 1),
      aptsPerFloor: liczba(p.aptsPerFloor, plik, `${co}.aptsPerFloor`, 1),
      obrys,
      srodek: srodek(obrys),
    };
    return b;
  });
  const id = new Set(budynki.map((b) => b.buildingId));
  if (id.size !== budynki.length) blad(plik, "powtórzone buildingId");
  return budynki;
}

export function parsujStrefe(geojson: unknown): Strefa[] {
  const plik = "strefa.geojson";
  return cechy(geojson, plik).map((f, i) => {
    const co = `features[${i}]`;
    const p = obiekt(f.properties, plik, `${co}.properties`);
    return {
      zoneId: tekst(p.zoneId, plik, `${co}.zoneId`),
      name: tekst(p.name, plik, `${co}.name`),
      evacuationOrderedAt: typeof p.evacuationOrderedAt === "string" ? p.evacuationOrderedAt : null,
      obrys: pierscienPoligonu(f, plik, co),
    };
  });
}

export function parsujTrase(geojson: unknown): Trasa {
  const plik = "trasa.geojson";
  const f = cechy(geojson, plik)[0];
  if (!f) blad(plik, "brak trasy");
  const p = obiekt(f.properties, plik, "properties");
  const g = obiekt(f.geometry, plik, "geometry");
  if (g.type !== "LineString" || !Array.isArray(g.coordinates)) blad(plik, "oczekiwano LineString");
  const linia = (g.coordinates as unknown[]).map((c, i) => wspolrzedna(c, plik, `coordinates[${i}]`));
  if (linia.length < 3) blad(plik, "trasa musi mieć ≥ 3 punkty");
  return {
    name: tekst(p.name, plik, "name"),
    speedKmh: p.speedKmh === undefined ? 20 : liczba(p.speedKmh, plik, "speedKmh", 1),
    depot: wspolrzedna(p.depot, plik, "depot"),
    linia,
  };
}

export function parsujMape(osiedle: unknown, strefa: unknown, trasa: unknown): Mapa {
  return { budynki: parsujOsiedle(osiedle), strefy: parsujStrefe(strefa), trasa: parsujTrase(trasa) };
}

/** Czy środek budynku leży w którejkolwiek strefie ewakuacji. */
export function budynekWStrefie(b: Budynek, strefy: Strefa[]): boolean {
  return strefy.some((s) => punktWWielokacie(b.srodek, s.obrys));
}
