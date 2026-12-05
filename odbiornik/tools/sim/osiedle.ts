import type { MeterConfig } from "../../src/db.js";
import { encodeFrame } from "../../src/wmbus.js";
import { initialModel, type ModelName } from "./scenario.js";

const MIN = 60_000;
const DAY = 86_400_000;

/** Deterministyczny PRNG (mulberry32), żeby test integracyjny był powtarzalny. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface MeterSim {
  cfg: MeterConfig;
  key: Buffer;
  model: ModelName;
  totalL: number;
  midnightL: number;
  midnightDate: Date;
  acc: number;
  nextPullAt: number;
  pullEndsAt: number;
  pullRateLpm: number;
}

const PULL_LPM = 6;
const LEAK_LPH = 12;
const WATER_CUT_HOUR = 6;

/** Osiedle z modelami zużycia (wersja makiety A3), krok symulacji 1 min. */
export class Osiedle {
  readonly meters = new Map<string, MeterSim>();
  private simMs: number;
  private readonly rand: () => number;

  constructor(configs: MeterConfig[], startMs: number, seed = 42) {
    this.rand = rng(seed);
    const dayStart = Math.floor(startMs / DAY) * DAY;
    for (const cfg of configs) {
      const total = 10_000 + Math.floor(this.rand() * 190_000);
      this.meters.set(cfg.meterId, {
        cfg,
        key: Buffer.from(cfg.aesKey, "hex"),
        model: initialModel(cfg.buildingId, cfg.apartment),
        totalL: total,
        midnightL: total,
        midnightDate: new Date(dayStart),
        acc: Math.floor(this.rand() * 256),
        nextPullAt: dayStart + WATER_CUT_HOUR * 60 * MIN + Math.floor(this.rand() * 40) * MIN,
        pullEndsAt: 0,
        pullRateLpm: 0,
      });
    }
    this.simMs = dayStart;
    this.advanceTo(startMs);
  }

  get now(): number {
    return this.simMs;
  }

  setModel(meterId: string, model: ModelName): void {
    const m = this.meters.get(meterId);
    if (!m) throw new Error(`nieznany licznik ${meterId}`);
    m.model = model;
    if (model === "OSOBA_AKTYWNA") m.nextPullAt = this.simMs + MIN;
  }

  findMeter(buildingId: string, apartment: string): string {
    for (const m of this.meters.values()) {
      if (m.cfg.buildingId === buildingId && m.cfg.apartment === apartment) return m.cfg.meterId;
    }
    throw new Error(`brak licznika ${buildingId} m. ${apartment}`);
  }

  advanceTo(targetMs: number): void {
    while (this.simMs + MIN <= targetMs) {
      const t = this.simMs + MIN;
      if (Math.floor(t / DAY) !== Math.floor(this.simMs / DAY)) {
        for (const m of this.meters.values()) {
          m.midnightL = Math.round(m.totalL);
          m.midnightDate = new Date(Math.floor(t / DAY) * DAY);
        }
      }
      for (const m of this.meters.values()) this.step(m, t);
      this.simMs = t;
    }
  }

  private hasWater(m: MeterSim, t: number): boolean {
    if (m.model !== "BUDYNEK_BEZ_WODY") return true;
    return (t % DAY) / (60 * MIN) < WATER_CUT_HOUR;
  }

  private step(m: MeterSim, t: number): void {
    if (m.model === "WYCIEK") {
      m.totalL += LEAK_LPH / 60;
      return;
    }
    const usesWater = m.model === "OSOBA" || m.model === "OSOBA_AKTYWNA" || m.model === "BUDYNEK_BEZ_WODY";
    if (!usesWater || !this.hasWater(m, t)) {
      m.pullEndsAt = 0;
      return;
    }
    const hour = (t % DAY) / (60 * MIN);
    const awake = m.model === "OSOBA_AKTYWNA" || (hour >= 6 && hour < 23);
    if (t < m.pullEndsAt) {
      m.totalL += m.pullRateLpm;
      return;
    }
    if (awake && t >= m.nextPullAt) {
      const active = m.model === "OSOBA_AKTYWNA";
      const volume = active ? 10 + this.rand() * 20 : 5 + this.rand() * 35;
      m.pullRateLpm = PULL_LPM;
      m.pullEndsAt = t + Math.ceil(volume / PULL_LPM) * MIN;
      m.totalL += m.pullRateLpm;
      m.nextPullAt = m.pullEndsAt + (active ? 10 + this.rand() * 20 : 20 + this.rand() * 70) * MIN;
    }
  }

  flowLph(m: MeterSim, t: number): number {
    if (m.model === "WYCIEK") return LEAK_LPH;
    return t < m.pullEndsAt ? m.pullRateLpm * 60 : 0;
  }

  flags(m: MeterSim, t: number): number {
    if (m.model === "WYCIEK") return 0x01;
    if (!this.hasWater(m, t)) return 0x10;
    return 0;
  }

  /** Czy licznik nadaje o tej porze (pole txWindow, KONTRAKT §4.1). */
  transmitting(meterId: string, t = this.simMs): boolean {
    const w = this.meters.get(meterId)?.cfg.txWindow;
    if (!w) return true;
    const toMin = (s: string): number => {
      const [h, mi] = s.split(":").map(Number);
      return h! * 60 + mi!;
    };
    const minute = Math.floor((t % DAY) / MIN);
    return minute >= toMin(w.from) && minute < toMin(w.to);
  }

  /** Kolejna ramka licznika (ACC rośnie o 1). */
  frame(meterId: string): string {
    const m = this.meters.get(meterId);
    if (!m) throw new Error(`nieznany licznik ${meterId}`);
    m.acc = (m.acc + 1) & 0xff;
    const t = this.simMs;
    return encodeFrame(
      {
        meterId,
        acc: m.acc,
        totalL: Math.floor(m.totalL),
        midnightL: m.cfg.hasDailyHistory ? m.midnightL : null,
        midnightDate: m.cfg.hasDailyHistory ? m.midnightDate : null,
        flowLph: this.flowLph(m, t),
        flags: this.flags(m, t),
        meterTime: new Date(t),
        deviceType: m.cfg.deviceType,
      },
      m.key,
    )
      .toString("hex")
      .toUpperCase();
  }
}
