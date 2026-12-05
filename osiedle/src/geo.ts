export interface LatLon {
  lat: number;
  lon: number;
}

const EARTH_R = 6_371_000;
const rad = (d: number): number => (d * Math.PI) / 180;

/** Odległość po wielkim kole w metrach. */
export function distanceM(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** GeoJSON: pozycja to [lon, lat]. */
export type Position = [number, number];

export function toLatLon(p: Position): LatLon {
  return { lat: p[1], lon: p[0] };
}

/** Środek wielokąta: średnia wierzchołków pierścienia zewnętrznego (bez powtórzonego ostatniego). */
export function ringCenter(ring: Position[]): LatLon {
  const pts = ring.length > 1 && samePos(ring[0], ring[ring.length - 1]) ? ring.slice(0, -1) : ring;
  if (pts.length === 0) throw new Error('pusty wielokąt');
  let lat = 0;
  let lon = 0;
  for (const p of pts) {
    lon += p[0];
    lat += p[1];
  }
  return { lat: lat / pts.length, lon: lon / pts.length };
}

function samePos(a: Position | undefined, b: Position | undefined): boolean {
  return !!a && !!b && a[0] === b[0] && a[1] === b[1];
}

/** Punkt w wielokącie (promień w kierunku wschodnim), pierścień zewnętrzny. */
export function pointInRing(pt: LatLon, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as Position;
    const [xj, yj] = ring[j] as Position;
    const crosses = yi > pt.lat !== yj > pt.lat && pt.lon < ((xj - xi) * (pt.lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Interpolacja liniowa między dwoma punktami (wystarczająca na odcinkach rzędu setek metrów). */
export function lerp(a: LatLon, b: LatLon, f: number): LatLon {
  return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
}

/** Lokalne metry (x na wschód, y na północ) → współrzędne geograficzne wokół punktu odniesienia. */
export function offsetToLatLon(origin: LatLon, xM: number, yM: number): LatLon {
  const lat = origin.lat + yM / 111_320;
  const lon = origin.lon + xM / (111_320 * Math.cos(rad(origin.lat)));
  return { lat, lon };
}
