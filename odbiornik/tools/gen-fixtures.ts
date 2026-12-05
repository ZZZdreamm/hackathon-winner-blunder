/**
 * Makieta danych z KONTRAKT §4 (meters.json, mops.json, osiedle/strefa/trasa.geojson) do pracy
 * odbiornika przed dostarczeniem prawdziwych plików przez A2 i C1.
 * Użycie: npm run gen-fixtures [-- katalog]
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { MeterConfig } from "../src/db.js";
import { SCENARIO } from "./sim/scenario.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(process.argv[2] ?? join(root, "test", "fixtures", "data"));

const CENTER = { lat: 52.2201, lon: 21.0102 };
const M_PER_DEG_LAT = 111_320;
const M_PER_DEG_LON = 111_320 * Math.cos((CENTER.lat * Math.PI) / 180);
const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;
/** Przesunięcie w metrach (x na wschód, y na północ) → [lon, lat]. */
const at = (x: number, y: number): [number, number] => [r6(CENTER.lon + x / M_PER_DEG_LON), r6(CENTER.lat + y / M_PER_DEG_LAT)];
const rect = (cx: number, cy: number, w: number, h: number): [number, number][] => [
  at(cx - w / 2, cy - h / 2),
  at(cx + w / 2, cy - h / 2),
  at(cx + w / 2, cy + h / 2),
  at(cx - w / 2, cy + h / 2),
  at(cx - w / 2, cy - h / 2),
];

const BUILDINGS = [
  { id: "A", x: -90, y: 40 },
  { id: "B", x: 0, y: 40 },
  { id: "C", x: 90, y: 40 },
  { id: "D", x: -90, y: -40 },
  { id: "E", x: 0, y: -40 },
  { id: "F", x: 90, y: -40 },
];
const STAIRCASES = 2;
const FLOORS = 10;
const APTS_PER_FLOOR = 4;
const DEMO_KEY = "0123456789ABCDEF0123456789ABCDEF";

const meters: MeterConfig[] = [];
let index = 0;
for (const b of BUILDINGS) {
  for (let s = 1; s <= STAIRCASES; s++) {
    for (let floor = 0; floor < FLOORS; floor++) {
      for (let k = 0; k < APTS_PER_FLOOR; k++) {
        const meterId = String(25120038 + index);
        const apartment = String((s - 1) * FLOORS * APTS_PER_FLOOR + floor * APTS_PER_FLOOR + k + 1);
        const special = SCENARIO.find((x) => x.buildingId === b.id && x.apartment === apartment);
        const key =
          meterId === "25120042" || meterId === "25120043"
            ? DEMO_KEY
            : createHash("sha256").update(`hbw-demo-${meterId}`).digest("hex").slice(0, 32).toUpperCase();
        const m: MeterConfig = {
          meterId,
          medium: "woda_zimna",
          manufacturer: "APA",
          deviceType: 7,
          aesKey: key,
          buildingId: b.id,
          staircase: s,
          floor,
          apartment,
          riserId: `${b.id}-${s}-P${k + 1}`,
          hasDailyHistory: special?.hasDailyHistory ?? index % 2 === 0,
          txIntervalS: 16,
          txWindow: special?.txWindow ?? { days: "1-7", from: "00:00", to: "24:00" },
        };
        meters.push(m);
        index++;
      }
    }
  }
}

const mops = SCENARIO.filter((x) => x.mops).map((x) => ({
  buildingId: x.buildingId,
  apartment: x.apartment,
  category: x.mops!,
}));

const osiedle = {
  type: "FeatureCollection",
  features: BUILDINGS.map((b) => ({
    type: "Feature",
    properties: {
      buildingId: b.id,
      label: `Blok ${b.id}`,
      staircases: STAIRCASES,
      floors: FLOORS,
      aptsPerFloor: APTS_PER_FLOOR,
    },
    geometry: { type: "Polygon", coordinates: [rect(b.x, b.y, 60, 14)] },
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
        evacuationOrderedAt: "2026-12-06T06:00:00Z",
      },
      geometry: { type: "Polygon", coordinates: [rect(0, 47.5, 280, 65)] },
    },
  ],
};

const trasa = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { name: "Pętla osiedlowa", speedKmh: 20, depot: at(-600, 0) },
      geometry: {
        type: "LineString",
        coordinates: [at(-150, 0), at(-150, 75), at(150, 75), at(150, -75), at(-150, -75), at(-150, 0)],
      },
    },
  ],
};

mkdirSync(outDir, { recursive: true });
const write = (name: string, data: unknown): void => writeFileSync(join(outDir, name), JSON.stringify(data, null, 2) + "\n");
write("meters.json", { version: 1, meters });
write("mops.json", mops);
write("osiedle.geojson", osiedle);
write("strefa.geojson", strefa);
write("trasa.geojson", trasa);
console.log(`zapisano ${meters.length} liczników i ${mops.length} wpisów MOPS do ${outDir}`);
