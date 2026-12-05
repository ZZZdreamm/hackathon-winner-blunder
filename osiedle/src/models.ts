import { FLAG } from '@hb/wmbus';
import { hash32, mulberry32 } from './rng';

/**
 * Modele zużycia wody. Każdy jest funkcją czasu (a nie stanem całkowanym krok po kroku),
 * więc przewijanie zegara o kilka godzin daje dokładnie ten sam wynik co płynny upływ czasu.
 */
export type ModelName = 'OSOBA' | 'PUSTE' | 'WYCIEK' | 'BEZ_WODY';
export const MODEL_NAMES: readonly ModelName[] = ['OSOBA', 'PUSTE', 'WYCIEK', 'BEZ_WODY'];

/** Jednoliterowe kody do zwięzłego stanu w panelu. */
export const MODEL_CODE: Record<ModelName, string> = { OSOBA: 'O', PUSTE: 'P', WYCIEK: 'W', BEZ_WODY: 'S' };

export const HOUR_MS = 3_600_000;
export const LEAK_LPH = 12;
/** Po tylu minutach ciągłego przepływu licznik zgłasza flagę WYCIEK. */
export const LEAK_FLAG_AFTER_MS = 60 * 60_000;
/** „Odkręcenie wody” z panelu: gwarantowany pobór na starcie segmentu. */
export const BURST_DURATION_MS = 3 * 60_000;

interface UsageEvent {
  start: number;
  end: number;
  /** litry na milisekundę */
  rate: number;
}

/**
 * Model OSOBA: w godzinach 6–22 dokładnie jeden pobór na godzinę (2–30 l, 6–12 l/min),
 * w nocy pobór z prawdopodobieństwem 25%. Średnio ok. 290 l na dobę na mieszkanie.
 * Gwarancja jednego poboru na godzinę w dzień sprawia, że demo jest powtarzalne.
 */
function personEventsInHour(seed: number, hourIndex: number): UsageEvent[] {
  const rng = mulberry32(hash32('osoba', seed, hourIndex));
  const hourOfDay = ((hourIndex % 24) + 24) % 24;
  const awake = hourOfDay >= 6 && hourOfDay <= 22;
  const count = awake ? 1 : rng() < 0.25 ? 1 : 0;
  const events: UsageEvent[] = [];
  for (let k = 0; k < count; k++) {
    const liters = 2 + rng() * 28;
    const lpm = 6 + rng() * 6;
    const dur = (liters / lpm) * 60_000;
    const start = hourIndex * HOUR_MS + rng() * (HOUR_MS - dur);
    events.push({ start, end: start + dur, rate: liters / dur });
  }
  return events;
}

function overlap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function personUsage(seed: number, a: number, b: number): number {
  if (b <= a) return 0;
  let liters = 0;
  for (let h = Math.floor(a / HOUR_MS); h <= Math.floor((b - 1) / HOUR_MS); h++) {
    for (const e of personEventsInHour(seed, h)) liters += overlap(e.start, e.end, a, b) * e.rate;
  }
  return liters;
}

function personFlowLph(seed: number, t: number): number {
  let lpms = 0;
  for (const e of personEventsInHour(seed, Math.floor(t / HOUR_MS))) {
    if (t >= e.start && t < e.end) lpms += e.rate;
  }
  return lpms * HOUR_MS;
}

export interface Segment {
  /** Początek segmentu (czas symulacji, ms). */
  start: number;
  model: ModelName;
  /** Tylko OSOBA: litry pobrane w pierwszych 3 minutach segmentu („odkręć wodę”). */
  burstL?: number;
}

function burstRate(seg: Segment): number {
  return seg.burstL ? seg.burstL / BURST_DURATION_MS : 0;
}

/** Litry zużyte przez segment w przedziale [a, b). */
export function segmentUsage(seg: Segment, seed: number, a: number, b: number): number {
  if (b <= a) return 0;
  switch (seg.model) {
    case 'OSOBA':
      return (
        personUsage(seed, a, b) + overlap(seg.start, seg.start + BURST_DURATION_MS, a, b) * burstRate(seg)
      );
    case 'WYCIEK':
      return ((b - a) / HOUR_MS) * LEAK_LPH;
    case 'PUSTE':
    case 'BEZ_WODY':
      return 0;
  }
}

export function segmentFlowLph(seg: Segment, seed: number, t: number): number {
  switch (seg.model) {
    case 'OSOBA': {
      const burst = t >= seg.start && t < seg.start + BURST_DURATION_MS ? burstRate(seg) * HOUR_MS : 0;
      return personFlowLph(seed, t) + burst;
    }
    case 'WYCIEK':
      return LEAK_LPH;
    case 'PUSTE':
    case 'BEZ_WODY':
      return 0;
  }
}

export function segmentFlags(seg: Segment, t: number): number {
  if (seg.model === 'WYCIEK' && t - seg.start >= LEAK_FLAG_AFTER_MS) return FLAG.WYCIEK;
  if (seg.model === 'BEZ_WODY') return FLAG.SUCHO;
  return 0;
}
