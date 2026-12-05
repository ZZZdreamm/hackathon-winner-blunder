import type { LatLon } from "./types.js";

export type Ring = [number, number][];

const EARTH_R = 6_371_000;
const rad = (d: number): number => (d * Math.PI) / 180;

export function distanceM(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Ray casting na współrzędnych [lon, lat]. */
export function pointInRing(p: LatLon, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Polygon = [zewnętrzny, ...dziury]. */
export function pointInPolygon(p: LatLon, polygon: Ring[]): boolean {
  if (polygon.length === 0 || !pointInRing(p, polygon[0]!)) return false;
  return !polygon.slice(1).some((hole) => pointInRing(p, hole));
}

export function ringCenter(ring: Ring): LatLon {
  const pts = ring.length > 1 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1]
    ? ring.slice(0, -1)
    : ring;
  let lat = 0;
  let lon = 0;
  for (const [x, y] of pts) {
    lon += x;
    lat += y;
  }
  return { lat: lat / pts.length, lon: lon / pts.length };
}

export function interpolate(a: LatLon, b: LatLon, t: number): LatLon {
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
}
