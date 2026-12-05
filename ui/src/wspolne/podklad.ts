/**
 * Podkład mapy: prawdziwy fragment Warszawy (Saska Kępa) z OpenStreetMap — ulice, budynki, Wisła,
 * parki. Plik data/warszawa-osm.geojson jest wkompilowany w paczkę, więc mapa nadal działa offline.
 * Generator: tools/gen_mapa_warszawa.py. Dane: © OpenStreetMap contributors (ODbL).
 */
import surowy from "../../../data/warszawa-osm.geojson?raw";
import { odlegloscM } from "./geo";

export type RodzajPodkladu = "road" | "building" | "water" | "park";
type LonLat = [number, number];

export interface ObiektPodkladu {
  rodzaj: RodzajPodkladu;
  /** Dla ulic: klasa OSM (primary, residential, service…). */
  klasa?: string;
  nazwa?: string;
  /** Ulica: jedna linia; wielokąt: pierścienie (pierwszy zewnętrzny). */
  wspolrzedne: LonLat[][];
}

export interface Podklad {
  atrybucja: string;
  obiekty: ObiektPodkladu[];
}

const RODZAJE = new Set<RodzajPodkladu>(["road", "building", "water", "park"]);

function jestPunktem(p: unknown): p is LonLat {
  return Array.isArray(p) && p.length >= 2 && typeof p[0] === "number" && typeof p[1] === "number";
}

/** Walidacja pliku podkładu; błędne obiekty są pomijane, a nie wywracają mapy. */
export function parsujPodklad(dane: unknown): Podklad {
  const fc = dane as { type?: unknown; features?: unknown; attribution?: unknown };
  if (!fc || fc.type !== "FeatureCollection" || !Array.isArray(fc.features)) {
    throw new Error("warszawa-osm.geojson: oczekiwano FeatureCollection");
  }
  const obiekty: ObiektPodkladu[] = [];
  for (const f of fc.features as { geometry?: { type?: string; coordinates?: unknown }; properties?: Record<string, unknown> }[]) {
    const rodzaj = f.properties?.kind as RodzajPodkladu;
    const g = f.geometry;
    if (!RODZAJE.has(rodzaj) || !g || !Array.isArray(g.coordinates)) continue;
    let pierscienie: LonLat[][];
    if (g.type === "LineString") pierscienie = [g.coordinates as LonLat[]];
    else if (g.type === "Polygon") pierscienie = g.coordinates as LonLat[][];
    else continue;
    if (!pierscienie.every((r) => Array.isArray(r) && r.length >= 2 && r.every(jestPunktem))) continue;
    const o: ObiektPodkladu = { rodzaj, wspolrzedne: pierscienie };
    if (typeof f.properties?.class === "string") o.klasa = f.properties.class;
    if (typeof f.properties?.name === "string") o.nazwa = f.properties.name;
    obiekty.push(o);
  }
  return {
    atrybucja: typeof fc.attribution === "string" ? fc.attribution : "© OpenStreetMap contributors (ODbL)",
    obiekty,
  };
}

export function wczytajPodklad(): Podklad {
  return parsujPodklad(JSON.parse(surowy));
}

export interface PodpisUlicy {
  nazwa: string;
  klasa: string;
  /** Proponowane miejsce podpisu. */
  punkt: LonLat;
  /** Kolejne miejsca (środki pozostałych odcinków ulicy, od najdłuższego), gdy pierwsze koliduje. */
  zapasowe?: LonLat[];
}

/** Podpisy ulic: po jednym na nazwę; kandydatami są środki wszystkich odcinków, od najdłuższego. */
export function podpisyUlic(p: Podklad): PodpisUlicy[] {
  const odcinki = new Map<string, { linie: LonLat[][]; klasa: string }>();
  for (const o of p.obiekty) {
    if (o.rodzaj !== "road" || !o.nazwa) continue;
    const wpis = odcinki.get(o.nazwa) ?? { linie: [], klasa: o.klasa ?? "" };
    wpis.linie.push(o.wspolrzedne[0]!);
    odcinki.set(o.nazwa, wpis);
  }
  return [...odcinki].map(([nazwa, { linie, klasa }]) => {
    const punkty = [...linie].sort((a, b) => dlugosc(b) - dlugosc(a)).map((l) => punktNaLinii(l, 0.5));
    return { nazwa, klasa, punkt: punkty[0]!, zapasowe: punkty.slice(1) };
  });
}

/** Zostawia tylko miejsca podpisu spełniające warunek (np. w widoku mapy); bez żadnego — podpis odpada. */
export function ograniczPodpisy(podpisy: readonly PodpisUlicy[], wolno: (p: LonLat) => boolean): PodpisUlicy[] {
  const out: PodpisUlicy[] = [];
  for (const p of podpisy) {
    const punkty = [p.punkt, ...(p.zapasowe ?? [])].filter(wolno);
    if (punkty.length) out.push({ nazwa: p.nazwa, klasa: p.klasa, punkt: punkty[0]!, zapasowe: punkty.slice(1) });
  }
  return out;
}

const WAGA_KLASY: Record<string, number> = { primary: 0, secondary: 1, tertiary: 2, residential: 3, living_street: 4 };

/**
 * Dobór podpisów, które na siebie nie nachodzą: najpierw ważniejsze ulice, a podpis odpada, gdy jest
 * bliżej niż `odstepM` od już przyjętego albo bliżej niż `odBlokuM` od etykiety bloku.
 */
export function wybierzPodpisy(
  podpisy: readonly PodpisUlicy[],
  bloki: readonly LonLat[],
  odstepM = 160,
  odBlokuM = 90,
): PodpisUlicy[] {
  const kolejka = podpisy
    .filter((p) => p.klasa in WAGA_KLASY)
    .sort((a, b) => WAGA_KLASY[a.klasa]! - WAGA_KLASY[b.klasa]! || a.nazwa.localeCompare(b.nazwa, "pl"));
  const przyjete: PodpisUlicy[] = [];
  for (const p of kolejka) {
    const wolny = [p.punkt, ...(p.zapasowe ?? [])].find(
      (pt) =>
        !bloki.some((b) => odlegloscM(b, pt) < odBlokuM) && !przyjete.some((q) => odlegloscM(q.punkt, pt) < odstepM),
    );
    if (wolny) przyjete.push({ nazwa: p.nazwa, klasa: p.klasa, punkt: wolny });
  }
  return przyjete;
}

function dlugosc(linia: LonLat[]): number {
  let s = 0;
  for (let i = 1; i < linia.length; i++) s += Math.hypot(linia[i]![0] - linia[i - 1]![0], linia[i]![1] - linia[i - 1]![1]);
  return s;
}

function punktNaLinii(linia: LonLat[], ulamek: number): LonLat {
  const pol = dlugosc(linia) * ulamek;
  let s = 0;
  for (let i = 1; i < linia.length; i++) {
    const a = linia[i - 1]!;
    const b = linia[i]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s + d >= pol && d > 0) {
      const t = (pol - s) / d;
      return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    }
    s += d;
  }
  return linia[0]!;
}
