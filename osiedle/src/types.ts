import type { Position } from './geo';

/** KONTRAKT §4.1: jeden wpis bazy wodociągów. */
export interface MeterDef {
  meterId: string;
  medium: 'woda_zimna' | 'woda_ciepla' | 'podzielnik';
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
  txWindow: TxWindow;
}

export interface TxWindow {
  /** Dni ISO (1 = poniedziałek … 7 = niedziela): "1-7", "1-5", "1,3,5". */
  days: string;
  from: string;
  to: string;
}

export interface MetersDb {
  version: number;
  meters: MeterDef[];
}

/** KONTRAKT §4.2 */
export interface MopsEntry {
  buildingId: string;
  apartment: string;
  category: 'SAMOTNY_SENIOR' | 'NIEPELNOSPRAWNOSC' | 'OPIEKA_DOMOWA';
}

export interface Feature<G, P> {
  type: 'Feature';
  geometry: G;
  properties: P;
}

export interface FeatureCollection<G, P> {
  type: 'FeatureCollection';
  features: Array<Feature<G, P>>;
}

export interface PolygonGeom {
  type: 'Polygon';
  coordinates: Position[][];
}

export interface LineStringGeom {
  type: 'LineString';
  coordinates: Position[];
}

/** KONTRAKT §4.3 */
export interface BuildingProps {
  buildingId: string;
  label: string;
  staircases: number;
  floors: number;
  aptsPerFloor: number;
}

export interface ZoneProps {
  zoneId: string;
  name: string;
  evacuationOrderedAt: string;
}

export interface RouteProps {
  name: string;
  speedKmh: number;
  depot: Position;
  /** Godziny rozpoczęcia przejazdów (ISO, czas symulacji). */
  schedule: string[];
  /** Po ostatnim przejeździe z listy kolejne co tyle minut. */
  repeatEveryMin: number;
}

export type BuildingsGeo = FeatureCollection<PolygonGeom, BuildingProps>;
export type ZoneGeo = FeatureCollection<PolygonGeom, ZoneProps>;
export type RouteGeo = FeatureCollection<LineStringGeom, RouteProps>;
