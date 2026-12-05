import { distanceM, lerp, toLatLon, type LatLon } from './geo';
import type { RouteGeo } from './types';

export interface PassWindow {
  /** Numer przejazdu, od 1. */
  passId: number;
  startMs: number;
  endMs: number;
}

export interface VehiclePosition extends LatLon {
  /** Numer przejazdu albo null, gdy wóz stoi w bazie. */
  passId: number | null;
  inPass: boolean;
  /** Postęp przejazdu 0…1 (0 w bazie). */
  progress: number;
}

/**
 * Trasa patrolu i harmonogram przejazdów (data/trasa.geojson).
 * Ta sama logika powinna być w symulowanym GPS odbiornika (B3): pozycja wynika z czasu symulacji.
 */
export class Route {
  /** Pętla po osiedlu (zamknięta). */
  readonly points: LatLon[];
  /** Długość samej pętli. */
  readonly lengthM: number;
  /** Ścieżka przejazdu: baza → pętla → baza (tak samo jak symulowany GPS odbiornika, B3). */
  readonly path: LatLon[];
  readonly cumulativeM: number[];
  readonly pathLengthM: number;
  readonly speedKmh: number;
  readonly depot: LatLon;
  readonly scheduleMs: number[];
  readonly repeatEveryMs: number;
  readonly passDurationMs: number;
  readonly name: string;

  constructor(geo: RouteGeo) {
    const f = geo.features[0];
    if (!f || f.geometry.type !== 'LineString' || f.geometry.coordinates.length < 2) {
      throw new Error('trasa.geojson: oczekiwany jeden LineString z co najmniej 2 punktami');
    }
    const p = f.properties;
    if (!(p.speedKmh > 0)) throw new Error('trasa.geojson: speedKmh musi być > 0');
    if (!Array.isArray(p.schedule) || p.schedule.length === 0) {
      throw new Error('trasa.geojson: schedule musi zawierać co najmniej jedną godzinę');
    }
    this.name = p.name;
    this.points = f.geometry.coordinates.map(toLatLon);
    const first = this.points[0] as LatLon;
    const last = this.points[this.points.length - 1] as LatLon;
    if (first.lat !== last.lat || first.lon !== last.lon) this.points.push(first);
    let loop = 0;
    for (let i = 1; i < this.points.length; i++) {
      loop += distanceM(this.points[i - 1] as LatLon, this.points[i] as LatLon);
    }
    this.lengthM = loop;
    this.speedKmh = p.speedKmh;
    this.depot = toLatLon(p.depot);
    this.path = [this.depot, ...this.points, this.depot];
    this.cumulativeM = [0];
    for (let i = 1; i < this.path.length; i++) {
      const prev = this.cumulativeM[i - 1] as number;
      this.cumulativeM.push(prev + distanceM(this.path[i - 1] as LatLon, this.path[i] as LatLon));
    }
    this.pathLengthM = this.cumulativeM[this.cumulativeM.length - 1] as number;
    this.scheduleMs = p.schedule.map((s) => {
      const ms = Date.parse(s);
      if (!Number.isFinite(ms)) throw new Error(`trasa.geojson: zła data w schedule: ${s}`);
      return ms;
    });
    for (let i = 1; i < this.scheduleMs.length; i++) {
      if ((this.scheduleMs[i] as number) <= (this.scheduleMs[i - 1] as number)) {
        throw new Error('trasa.geojson: schedule musi być rosnący');
      }
    }
    this.repeatEveryMs = (p.repeatEveryMin > 0 ? p.repeatEveryMin : 120) * 60_000;
    this.passDurationMs = Math.round((this.pathLengthM / (this.speedKmh / 3.6)) * 1000);
  }

  /** Początek przejazdu o numerze passId (od 1); po liście z harmonogramu co repeatEveryMs. */
  passStart(passId: number): number {
    const n = this.scheduleMs.length;
    if (passId <= n) return this.scheduleMs[passId - 1] as number;
    return (this.scheduleMs[n - 1] as number) + (passId - n) * this.repeatEveryMs;
  }

  passWindow(passId: number): PassWindow {
    const startMs = this.passStart(passId);
    return { passId, startMs, endMs: startMs + this.passDurationMs };
  }

  /** Przejazd trwający w chwili t (start ≤ t < koniec) albo null. */
  passAt(t: number): PassWindow | null {
    for (let id = 1; ; id++) {
      const w = this.passWindow(id);
      if (w.startMs > t) return null;
      if (t < w.endMs) return w;
    }
  }

  /** Najbliższy przejazd zaczynający się później niż t. */
  nextPass(t: number): PassWindow {
    for (let id = 1; ; id++) {
      const w = this.passWindow(id);
      if (w.startMs > t) return w;
    }
  }

  /** Punkt na ścieżce przejazdu (baza → pętla → baza) po przejechaniu distM metrów. */
  pointAt(distM: number): LatLon {
    const d = Math.max(0, Math.min(this.pathLengthM, distM));
    let i = 1;
    while (i < this.cumulativeM.length - 1 && (this.cumulativeM[i] as number) < d) i++;
    const d0 = this.cumulativeM[i - 1] as number;
    const d1 = this.cumulativeM[i] as number;
    const frac = d1 > d0 ? (d - d0) / (d1 - d0) : 0;
    return lerp(this.path[i - 1] as LatLon, this.path[i] as LatLon, frac);
  }

  positionAt(t: number): VehiclePosition {
    const w = this.passAt(t);
    if (!w) return { ...this.depot, passId: null, inPass: false, progress: 0 };
    const progress = (t - w.startMs) / this.passDurationMs;
    return { ...this.pointAt(progress * this.pathLengthM), passId: w.passId, inPass: true, progress };
  }
}
