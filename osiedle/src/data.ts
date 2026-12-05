import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseKey } from '@hb/wmbus';
import { pointInRing, ringCenter, type LatLon, type Position } from './geo';
import { Route } from './route';
import type {
  BuildingProps,
  BuildingsGeo,
  MeterDef,
  MetersDb,
  MopsEntry,
  RouteGeo,
  ZoneGeo,
} from './types';

/** Katalog data/ w korzeniu repozytorium. */
export const DEFAULT_DATA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../data');

export interface Building extends BuildingProps {
  ring: Position[];
  center: LatLon;
  inZone: boolean;
}

export interface Zone {
  zoneId: string;
  name: string;
  evacuationOrderedAtMs: number;
  ring: Position[];
}

export interface OsiedleData {
  dir: string;
  meters: MeterDef[];
  mops: MopsEntry[];
  buildings: Map<string, Building>;
  zones: Zone[];
  route: Route;
  geo: { osiedle: BuildingsGeo; strefa: ZoneGeo; trasa: RouteGeo };
}

function readJson<T>(dir: string, file: string): T {
  const path = join(dir, file);
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch (e) {
    throw new Error(`nie mogę wczytać ${path}: ${(e as Error).message}. Uruchom: npm run gen:osiedle`);
  }
}

/** Wczytuje i sprawdza spójność plików z data/ (KONTRAKT §4). */
export function loadData(dir: string = DEFAULT_DATA_DIR): OsiedleData {
  const metersDb = readJson<MetersDb>(dir, 'meters.json');
  const mops = readJson<MopsEntry[]>(dir, 'mops.json');
  const osiedle = readJson<BuildingsGeo>(dir, 'osiedle.geojson');
  const strefa = readJson<ZoneGeo>(dir, 'strefa.geojson');
  const trasa = readJson<RouteGeo>(dir, 'trasa.geojson');

  const zones: Zone[] = strefa.features.map((f) => {
    const ring = f.geometry.coordinates[0];
    if (!ring) throw new Error(`strefa ${f.properties.zoneId}: brak pierścienia`);
    const evac = Date.parse(f.properties.evacuationOrderedAt);
    if (!Number.isFinite(evac)) throw new Error(`strefa ${f.properties.zoneId}: zła evacuationOrderedAt`);
    return { zoneId: f.properties.zoneId, name: f.properties.name, evacuationOrderedAtMs: evac, ring };
  });

  const buildings = new Map<string, Building>();
  for (const f of osiedle.features) {
    const ring = f.geometry.coordinates[0];
    if (!ring) throw new Error(`budynek ${f.properties.buildingId}: brak pierścienia`);
    const center = ringCenter(ring);
    buildings.set(f.properties.buildingId, {
      ...f.properties,
      ring,
      center,
      inZone: zones.some((z) => pointInRing(center, z.ring)),
    });
  }

  const seen = new Set<string>();
  for (const m of metersDb.meters) {
    if (!/^\d{8}$/.test(m.meterId)) throw new Error(`meters.json: zły meterId ${m.meterId}`);
    if (seen.has(m.meterId)) throw new Error(`meters.json: zdublowany meterId ${m.meterId}`);
    seen.add(m.meterId);
    if (!buildings.has(m.buildingId)) {
      throw new Error(`meters.json: licznik ${m.meterId} wskazuje nieznany budynek ${m.buildingId}`);
    }
    parseKey(m.aesKey);
  }

  return {
    dir,
    meters: metersDb.meters,
    mops,
    buildings,
    zones,
    route: new Route(trasa),
    geo: { osiedle, strefa, trasa },
  };
}

/** Klucz "A/5" używany w scenariuszu i panelu. */
export function aptKey(buildingId: string, apartment: string): string {
  return `${buildingId}/${apartment}`;
}
