/**
 * Generator plików mapy (zadanie C1): data/osiedle.geojson, data/strefa.geojson, data/trasa.geojson.
 * Osiedle jest fikcyjne („Osiedle Przykładowe”), położone w Warszawie w okolicy punktu z przykładów
 * w KONTRAKT.md. Układ w metrach względem punktu odniesienia, przeliczony na WGS84.
 *
 * Użycie: npx tsx tools/gen-mapa.ts   (z katalogu ui/)
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const LAT0 = 52.2205;
const LON0 = 21.011;
const M_NA_ST_LAT = 111_320;
const M_NA_ST_LON = 111_320 * Math.cos((LAT0 * Math.PI) / 180);

/** (x na wschód, y na północ) w metrach → [lon, lat] zaokrąglone do 7 miejsc (~1 cm). */
function pkt(x: number, y: number): [number, number] {
  const r = (v: number): number => Math.round(v * 1e7) / 1e7;
  return [r(LON0 + x / M_NA_ST_LON), r(LAT0 + y / M_NA_ST_LAT)];
}

function prostokat(cx: number, cy: number, szer: number, wys: number): [number, number][] {
  const a = szer / 2;
  const b = wys / 2;
  return [pkt(cx - a, cy - b), pkt(cx + a, cy - b), pkt(cx + a, cy + b), pkt(cx - a, cy + b), pkt(cx - a, cy - b)];
}

// Dwa rzędy po trzy bloki. Północny rząd (A–C) leży w strefie zalewowej.
const BLOKI: { id: string; x: number; y: number }[] = [
  { id: "A", x: -110, y: 55 },
  { id: "B", x: 0, y: 55 },
  { id: "C", x: 110, y: 55 },
  { id: "D", x: -110, y: -55 },
  { id: "E", x: 0, y: -55 },
  { id: "F", x: 110, y: -55 },
];

const osiedle = {
  type: "FeatureCollection",
  features: BLOKI.map((b) => ({
    type: "Feature",
    properties: {
      buildingId: b.id,
      label: `Blok ${b.id}`,
      staircases: 2,
      floors: 10,
      aptsPerFloor: 4,
    },
    geometry: { type: "Polygon", coordinates: [prostokat(b.x, b.y, 60, 14)] },
  })),
};

const strefa = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: {
        zoneId: "Z1",
        name: "Strefa ewakuacji – zalew",
        evacuationOrderedAt: "2026-12-06T05:00:00Z",
      },
      geometry: {
        type: "Polygon",
        coordinates: [[pkt(-175, 22), pkt(175, 22), pkt(190, 95), pkt(60, 135), pkt(-190, 110), pkt(-175, 22)]],
      },
    },
  ],
};

// Zamknięta pętla ulicami wokół osiedla (ok. 1,5 km). Depot ok. 540 m od najbliższego bloku,
// czyli poza zasięgiem 300 m (KONTRAKT §2.3) — między przejazdami wóz niczego nie odbiera.
const trasa = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: {
        name: "Pętla wokół Osiedla Przykładowego",
        speedKmh: 20,
        depot: pkt(-650, -115),
      },
      geometry: {
        type: "LineString",
        coordinates: [pkt(-185, -115), pkt(185, -115), pkt(185, 115), pkt(-185, 115), pkt(-185, -115)],
      },
    },
  ],
};

const katalogData = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");
const zapisz = (nazwa: string, dane: unknown): void => {
  writeFileSync(join(katalogData, nazwa), `${JSON.stringify(dane, null, 2)}\n`);
  console.log(`zapisano data/${nazwa}`);
};
zapisz("osiedle.geojson", osiedle);
zapisz("strefa.geojson", strefa);
zapisz("trasa.geojson", trasa);
