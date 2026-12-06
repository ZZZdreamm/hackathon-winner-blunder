import type { Route } from "./db.js";
import { distanceM, interpolate } from "./geo.js";
import type { LatLon } from "./types.js";

/** "08:00,10:00,12:00" → minuty od północy (UTC, jak simTime). */
export function parseSchedule(text: string): number[] {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(s);
      if (!m) throw new Error(`zły format godziny przejazdu: ${s}`);
      return Number(m[1]) * 60 + Number(m[2]);
    })
    .sort((a, b) => a - b);
}

const DAY = 86_400_000;

/** Czy między `fromMs` (wyłącznie) a `toMs` (włącznie) wypada któraś godzina z harmonogramu. */
export function crossesSchedule(fromMs: number, toMs: number, schedule: number[]): boolean {
  if (toMs <= fromMs || schedule.length === 0) return false;
  const startDay = Math.floor(fromMs / DAY);
  const endDay = Math.floor(toMs / DAY);
  for (let day = startDay; day <= endDay; day++) {
    for (const min of schedule) {
      const t = day * DAY + min * 60_000;
      if (t > fromMs && t <= toMs) return true;
    }
  }
  return false;
}

/** Kiedy wóz ma ruszyć: czy między `fromMs` (wyłącznie) a `toMs` (włącznie) wypada start przejazdu. */
export interface PassSchedule {
  crosses(fromMs: number, toMs: number): boolean;
  /** opis do logu, np. „08:00, 10:00, 12:00, potem co 120 min” */
  readonly description: string;
}

const hhmm = (ms: number): string => new Date(ms).toISOString().slice(11, 16);

/** Stałe godziny każdego dnia (nadpisanie przez PASS_SCHEDULE). */
export function dailySchedule(minutes: number[]): PassSchedule {
  return {
    crosses: (fromMs, toMs) => crossesSchedule(fromMs, toMs, minutes),
    description: minutes.length
      ? `codziennie ${minutes.map((m) => hhmm(m * 60_000)).join(", ")} (PASS_SCHEDULE)`
      : "brak (przejazdy tylko ręcznie)",
  };
}

/**
 * Harmonogram z trasa.geojson, liczony tak samo jak w osiedlu (osiedle/src/route.ts): przejazdy
 * o godzinach z `schedule`, potem co `repeatEveryMin` bez końca. Dzięki temu wóz rusza dokładnie
 * wtedy, gdy osiedle zwalnia zegar na przejazd.
 */
export function routeSchedule(startsMs: readonly number[], repeatEveryMin: number): PassSchedule {
  const starts = [...startsMs].sort((a, b) => a - b);
  const repeatMs = repeatEveryMin * 60_000;
  return {
    crosses(fromMs, toMs) {
      if (toMs <= fromMs || starts.length === 0) return false;
      if (starts.some((t) => t > fromMs && t <= toMs)) return true;
      const last = starts.at(-1)!;
      // pierwszy powtórzony start po fromMs: last + k·repeat, k ≥ 1
      const k = Math.max(1, Math.floor((fromMs - last) / repeatMs) + 1);
      return last + k * repeatMs <= toMs;
    },
    description: starts.length
      ? `${starts.map(hhmm).join(", ")}, potem co ${repeatEveryMin} min bez końca (trasa.geojson)`
      : "brak schedule w trasa.geojson (przejazdy tylko ręcznie)",
  };
}

/**
 * Symulowany GPS (B3): wóz stoi w bazie (poza zasięgiem), a o godzinach z harmonogramu albo na
 * żądanie objeżdża pętlę `trasa.geojson` i wraca. Ruch liczony jest z czasu symulacji, ale
 * przyspieszenie ruchu wozu jest ograniczone do `maxSpeedup`, żeby przy przewijaniu zegara (×600)
 * wóz nie „teleportował się” przez osiedle bez odbioru ramek.
 */
export class SimulatedGps {
  private path: LatLon[];
  private cum: number[];
  private distance: number | null = null;
  private lastSim: number | null = null;
  private lastReal: number | null = null;
  private lastEpoch = -1;
  position: LatLon;

  constructor(
    private readonly route: Route,
    private readonly schedule: PassSchedule,
    private readonly maxSpeedup: number,
  ) {
    const loop = [...route.points];
    const first = loop[0]!;
    const lastPt = loop.at(-1)!;
    if (first.lat !== lastPt.lat || first.lon !== lastPt.lon) loop.push(first);
    this.path = [route.depot, ...loop, route.depot];
    this.cum = [0];
    for (let i = 1; i < this.path.length; i++) this.cum.push(this.cum[i - 1]! + distanceM(this.path[i - 1]!, this.path[i]!));
    this.position = route.depot;
  }

  get onTrip(): boolean {
    return this.distance !== null;
  }

  get lengthM(): number {
    return this.cum.at(-1)!;
  }

  dispatch(): boolean {
    if (this.distance !== null) return false;
    this.distance = 0;
    return true;
  }

  /** Wywoływane cyklicznie. Zwraca bieżącą pozycję. */
  tick(simMs: number, realMs: number, clockEpoch: number): LatLon {
    if (clockEpoch !== this.lastEpoch || this.lastSim === null || this.lastReal === null) {
      this.lastEpoch = clockEpoch;
      this.lastSim = simMs;
      this.lastReal = realMs;
      return this.position;
    }
    const dSim = Math.max(0, simMs - this.lastSim);
    const dReal = Math.max(0, realMs - this.lastReal);
    if (this.distance === null && this.schedule.crosses(this.lastSim, simMs)) this.distance = 0;
    this.lastSim = simMs;
    this.lastReal = realMs;

    if (this.distance !== null) {
      const effective = Math.min(dSim, dReal * this.maxSpeedup);
      this.distance += (this.route.speedKmh / 3.6) * (effective / 1000);
      if (this.distance >= this.lengthM) {
        this.distance = null;
        this.position = this.route.depot;
      } else {
        this.position = this.at(this.distance);
      }
    }
    return this.position;
  }

  private at(d: number): LatLon {
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i]! < d) i++;
    const segLen = this.cum[i]! - this.cum[i - 1]!;
    const t = segLen > 0 ? (d - this.cum[i - 1]!) / segLen : 0;
    return interpolate(this.path[i - 1]!, this.path[i]!, Math.min(1, Math.max(0, t)));
  }
}
