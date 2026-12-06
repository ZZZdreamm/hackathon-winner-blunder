import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pointInPolygon, ringCenter, type Ring } from "./geo.js";
import type { LatLon } from "./types.js";

/** KONTRAKT §4.1 */
export interface MeterConfig {
  meterId: string;
  medium: "woda_zimna" | "woda_ciepla" | "podzielnik";
  manufacturer: string;
  deviceType: number;
  aesKey: string;
  buildingId: string;
  staircase: number;
  floor: number;
  apartment: string;
  riserId: string;
  hasDailyHistory: boolean;
  txIntervalS: number;
  txWindow?: { days: string; from: string; to: string };
}

export interface MeterInfo extends MeterConfig {
  key: Buffer;
  inEvacZone: boolean;
  /** Chwila nakazu ewakuacji strefy (ms) albo null poza strefą. Zużycie sprzed niej nie świadczy o obecności. */
  evacuatedAtMs: number | null;
  center: LatLon | null;
}

export interface BuildingInfo {
  buildingId: string;
  label: string;
  center: LatLon;
  inEvacZone: boolean;
  evacuatedAtMs: number | null;
  meterIds: string[];
}

export interface Route {
  name: string;
  speedKmh: number;
  depot: LatLon;
  points: LatLon[];
  /** Początki pierwszych przejazdów (ms, z `schedule`); potem co `repeatEveryMin` bez końca. */
  scheduleMs: number[];
  repeatEveryMin: number;
}

export interface Database {
  meters: Map<string, MeterInfo>;
  buildings: Map<string, BuildingInfo>;
  risers: Map<string, string[]>;
  route: Route | null;
}

interface Feature {
  type: "Feature";
  geometry: { type: string; coordinates: unknown };
  properties?: Record<string, unknown> | null;
}

function readJson<T>(path: string): T {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (err) {
    throw new Error(`nie mogę wczytać ${path}: ${(err as Error).message}`);
  }
}

function features(geo: unknown): Feature[] {
  const g = geo as { type?: string; features?: Feature[] };
  if (g.type === "FeatureCollection") return g.features ?? [];
  if (g.type === "Feature") return [geo as Feature];
  return [];
}

function polygons(f: Feature): Ring[][] {
  if (f.geometry.type === "Polygon") return [f.geometry.coordinates as Ring[]];
  if (f.geometry.type === "MultiPolygon") return f.geometry.coordinates as Ring[][];
  return [];
}

export function loadDatabase(dataDir: string): Database {
  const metersPath = join(dataDir, "meters.json");
  if (!existsSync(metersPath)) throw new Error(`brak ${metersPath} (baza wodociągów, KONTRAKT §4.1)`);
  const metersFile = readJson<{ meters: MeterConfig[] }>(metersPath);


  const zonePath = join(dataDir, "strefa.geojson");
  const zones = existsSync(zonePath)
    ? features(readJson(zonePath)).map((f) => {
        const evac = Date.parse(String(f.properties?.["evacuationOrderedAt"] ?? ""));
        return { polys: polygons(f), evacuatedAtMs: Number.isFinite(evac) ? evac : null };
      })
    : [];
  const zoneOf = (p: LatLon | null) =>
    p === null ? undefined : zones.find((z) => z.polys.some((poly) => pointInPolygon(p, poly)));
  const inZone = (p: LatLon | null): boolean => zoneOf(p) !== undefined;

  const buildings = new Map<string, BuildingInfo>();
  const osiedlePath = join(dataDir, "osiedle.geojson");
  if (existsSync(osiedlePath)) {
    for (const f of features(readJson(osiedlePath))) {
      const id = f.properties?.["buildingId"];
      const outer = polygons(f)[0]?.[0];
      if (typeof id !== "string" || !outer) continue;
      const center = ringCenter(outer);
      buildings.set(id, {
        buildingId: id,
        label: typeof f.properties?.["label"] === "string" ? (f.properties["label"] as string) : `Blok ${id}`,
        center,
        inEvacZone: inZone(center),
        evacuatedAtMs: zoneOf(center)?.evacuatedAtMs ?? null,
        meterIds: [],
      });
    }
  }

  const meters = new Map<string, MeterInfo>();
  const risers = new Map<string, string[]>();
  for (const m of metersFile.meters) {
    if (!/^[0-9A-Fa-f]{32}$/.test(m.aesKey)) throw new Error(`licznik ${m.meterId}: nieprawidłowy klucz AES`);
    const apartment = String(m.apartment);
    const b = buildings.get(m.buildingId);
    if (b) b.meterIds.push(m.meterId);
    else
      buildings.set(m.buildingId, {
        buildingId: m.buildingId,
        label: `Blok ${m.buildingId}`,
        center: { lat: 0, lon: 0 },
        inEvacZone: false,
        evacuatedAtMs: null,
        meterIds: [m.meterId],
      });
    meters.set(m.meterId, {
      ...m,
      apartment,
      key: Buffer.from(m.aesKey, "hex"),
      inEvacZone: b?.inEvacZone ?? false,
      evacuatedAtMs: b?.evacuatedAtMs ?? null,
      center: b?.center ?? null,
    });
    const r = risers.get(m.riserId) ?? [];
    r.push(m.meterId);
    risers.set(m.riserId, r);
  }

  let route: Route | null = null;
  const routePath = join(dataDir, "trasa.geojson");
  if (existsSync(routePath)) {
    const f = features(readJson(routePath)).find((x) => x.geometry.type === "LineString");
    if (f) {
      const coords = f.geometry.coordinates as [number, number][];
      const depot = f.properties?.["depot"] as [number, number] | undefined;
      const speed = Number(f.properties?.["speedKmh"] ?? 20);
      const schedule = f.properties?.["schedule"];
      const scheduleMs = (Array.isArray(schedule) ? schedule : [])
        .map((s) => Date.parse(String(s)))
        .filter((ms) => Number.isFinite(ms))
        .sort((a, b) => a - b);
      const repeat = Number(f.properties?.["repeatEveryMin"] ?? 120);
      route = {
        name: String(f.properties?.["name"] ?? "trasa"),
        speedKmh: Number.isFinite(speed) && speed > 0 ? speed : 20,
        depot: depot ? { lon: depot[0], lat: depot[1] } : { lon: coords[0]![0], lat: coords[0]![1] },
        points: coords.map(([lon, lat]) => ({ lat, lon })),
        scheduleMs,
        // Tak samo jak osiedle (osiedle/src/route.ts): brak albo zła wartość → co 120 min.
        repeatEveryMin: Number.isFinite(repeat) && repeat > 0 ? repeat : 120,
      };
    }
  }

  return { meters, buildings, risers, route };
}
