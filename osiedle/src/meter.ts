import { encodeTelegram, parseKey } from '@hb/wmbus';
import type { LatLon } from './geo';
import { hash32, mulberry32 } from './rng';
import {
  segmentFlags,
  segmentFlowLph,
  segmentUsage,
  type ModelName,
  type Segment,
} from './models';
import type { MeterDef, TxWindow } from './types';

/** Czy okno nadawania obejmuje chwilę t (UTC). */
export function inTxWindow(win: TxWindow, t: number): boolean {
  const d = new Date(t);
  const isoDay = ((d.getUTCDay() + 6) % 7) + 1; // 1 = poniedziałek … 7 = niedziela
  const days = new Set<number>();
  for (const part of win.days.split(',')) {
    const m = /^\s*(\d)\s*(?:-\s*(\d)\s*)?$/.exec(part);
    if (!m) throw new Error(`txWindow.days: nie rozumiem "${win.days}"`);
    const from = Number(m[1]);
    const to = m[2] !== undefined ? Number(m[2]) : from;
    for (let x = from; x <= to; x++) days.add(x);
  }
  if (!days.has(isoDay)) return false;
  const minutes = (s: string): number => {
    const m = /^(\d{2}):(\d{2})$/.exec(s);
    if (!m) throw new Error(`txWindow: zła godzina "${s}"`);
    return Number(m[1]) * 60 + Number(m[2]);
  };
  const now = d.getUTCHours() * 60 + d.getUTCMinutes();
  return now >= minutes(win.from) && now < minutes(win.to);
}

export function midnightOf(t: number): number {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function isoDate(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

export interface GroundTruth {
  totalL: number;
  midnightL: number;
  flowLph: number;
  flags: number;
  model: ModelName;
}

/** Symulowany wodomierz radiowy: stan zależy wyłącznie od czasu i listy segmentów modelu. */
export class SimMeter {
  readonly def: MeterDef;
  readonly key: Buffer;
  readonly pos: LatLon;
  readonly inZone: boolean;
  readonly seed: number;
  readonly initialL: number;
  /** Rola w scenariuszu (np. POZOSTAL) albo null. */
  readonly role: string | null;
  acc: number;
  private segments: Segment[];

  constructor(def: MeterDef, pos: LatLon, inZone: boolean, segments: Segment[], role: string | null) {
    if (segments.length === 0) throw new Error(`licznik ${def.meterId}: brak segmentów modelu`);
    this.def = def;
    this.key = parseKey(def.aesKey);
    this.pos = pos;
    this.inZone = inZone;
    this.role = role;
    this.seed = hash32('licznik', def.meterId);
    const rng = mulberry32(this.seed);
    this.initialL = 20_000 + Math.floor(rng() * 380_000);
    this.acc = Math.floor(rng() * 256);
    this.segments = [...segments].sort((a, b) => a.start - b.start);
  }

  get meterId(): string {
    return this.def.meterId;
  }

  getSegments(): readonly Segment[] {
    return this.segments;
  }

  private segmentIndexAt(t: number): number {
    let idx = 0;
    for (let i = 0; i < this.segments.length; i++) {
      if ((this.segments[i] as Segment).start <= t) idx = i;
    }
    return idx;
  }

  modelAt(t: number): ModelName {
    return (this.segments[this.segmentIndexAt(t)] as Segment).model;
  }

  /**
   * Zmiana modelu od chwili t. Segmenty późniejsze niż t są usuwane (czas nie biegnie wstecz,
   * poza resetem, który tworzy liczniki od nowa).
   */
  setModel(t: number, model: ModelName, burstL?: number): void {
    this.segments = this.segments.filter((s) => s.start < t);
    const seg: Segment = { start: t, model };
    if (model === 'OSOBA' && burstL && burstL > 0) seg.burstL = burstL;
    this.segments.push(seg);
  }

  /** Objętość w litrach (ułamkowa); licznik pokazuje część całkowitą. */
  volumeAt(t: number): number {
    let liters = this.initialL;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i] as Segment;
      if (seg.start >= t) break;
      const next = this.segments[i + 1];
      const end = next ? Math.min(next.start, t) : t;
      liters += segmentUsage(seg, this.seed, seg.start, end);
    }
    return liters;
  }

  flowAt(t: number): number {
    return segmentFlowLph(this.segments[this.segmentIndexAt(t)] as Segment, this.seed, t);
  }

  flagsAt(t: number): number {
    return segmentFlags(this.segments[this.segmentIndexAt(t)] as Segment, t);
  }

  isTransmitting(t: number): boolean {
    return inTxWindow(this.def.txWindow, t);
  }

  truthAt(t: number): GroundTruth {
    return {
      totalL: Math.floor(this.volumeAt(t)),
      midnightL: Math.floor(this.volumeAt(midnightOf(t))),
      flowLph: Math.min(65535, Math.round(this.flowAt(t))),
      flags: this.flagsAt(t),
      model: this.modelAt(t),
    };
  }

  /** Następna ramka radiowa (ACC rośnie o 1, modulo 256). */
  nextFrame(t: number): Buffer {
    this.acc = (this.acc + 1) & 0xff;
    const truth = this.truthAt(t);
    return encodeTelegram({
      manufacturer: this.def.manufacturer,
      meterId: this.def.meterId,
      version: 0x01,
      deviceType: this.def.deviceType,
      acc: this.acc,
      status: 0x00,
      key: this.key,
      meterTime: new Date(t),
      totalL: truth.totalL,
      daily: this.def.hasDailyHistory ? { date: isoDate(t), liters: truth.midnightL } : null,
      flowLph: truth.flowLph,
      flags: truth.flags,
    });
  }
}
