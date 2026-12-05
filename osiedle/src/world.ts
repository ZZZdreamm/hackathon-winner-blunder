import { Eter } from './air';
import { SimClock } from './clock';
import { aptKey, type OsiedleData } from './data';
import type { SimMeter } from './meter';
import { MODEL_NAMES, type ModelName } from './models';
import { buildMeters } from './scenario';
import { QUICK_ACTIONS, START_MS } from './scenario-config';

export interface WorldOptions {
  data: OsiedleData;
  /** Prędkość zegara w trakcie przejazdu (domyślnie ×5). */
  passSpeed: number;
  /** Prędkość po zakończeniu przejazdu (domyślnie ×60). */
  afterPassSpeed: number;
  /** Odstęp między ramkami jednego licznika w czasie rzeczywistym [ms]. */
  txMinMs: number;
  txMaxMs: number;
  rangeM: number;
  airtimeMs: number;
  /** Litry „odkręcenia wody” z panelu. */
  burstL: number;
  rng?: () => number;
  realNow?: () => number;
  startMs?: number;
  startSpeed?: number;
}

export const DEFAULT_WORLD_OPTIONS = {
  passSpeed: 5,
  afterPassSpeed: 60,
  txMinMs: 2000,
  txMaxMs: 4000,
  rangeM: 300,
  airtimeMs: 8,
  burstL: 25,
} as const;

export interface PassInfo {
  current: { passId: number; startsAt: number; endsAt: number; progress: number } | null;
  next: { passId: number; startsAt: number };
}

/** Cały symulowany świat komputera A: liczniki, zegar, eter i scenariusz. */
export class World {
  readonly data: OsiedleData;
  readonly clock: SimClock;
  readonly eter: Eter;
  readonly opts: WorldOptions;
  meters: SimMeter[] = [];
  byId = new Map<string, SimMeter>();
  byApt = new Map<string, SimMeter>();
  /** Budynki z odciętą wodą i modele mieszkań sprzed odcięcia. */
  readonly waterOff = new Map<string, Map<string, ModelName>>();
  txTotal = 0;
  private nextTx: number[] = [];
  private lastTickSim: number;
  private readonly rng: () => number;
  private readonly realNow: () => number;

  constructor(opts: WorldOptions) {
    this.opts = opts;
    this.data = opts.data;
    this.rng = opts.rng ?? Math.random;
    this.realNow = opts.realNow ?? Date.now;
    this.clock = new SimClock(opts.startMs ?? START_MS, opts.startSpeed ?? 0, this.realNow);
    this.lastTickSim = this.clock.now();
    this.eter = new Eter({
      rangeM: opts.rangeM,
      airtimeMs: opts.airtimeMs,
      rng: this.rng,
      meters: () => this.meters,
      simNow: () => this.clock.now(),
      realNow: this.realNow,
    });
    this.rebuild();
  }

  private rebuild(): void {
    this.meters = buildMeters(this.data);
    this.byId = new Map(this.meters.map((m) => [m.meterId, m]));
    this.byApt = new Map(this.meters.map((m) => [aptKey(m.def.buildingId, m.def.apartment), m]));
    const real = this.realNow();
    this.nextTx = this.meters.map(() => real + this.rng() * this.opts.txMaxMs);
    this.waterOff.clear();
  }

  private randomInterval(): number {
    return this.opts.txMinMs + this.rng() * (this.opts.txMaxMs - this.opts.txMinMs);
  }

  /**
   * Jeden krok symulacji (serwer woła co 50 ms):
   * 1) automatyczne zwolnienie na przejazd i przyspieszenie po nim,
   * 2) nadawanie ramek przez liczniki, którym minął interwał.
   */
  tick(): void {
    this.autoSpeed();
    const t = this.clock.now();
    const real = this.realNow();
    for (let i = 0; i < this.meters.length; i++) {
      if ((this.nextTx[i] as number) > real) continue;
      this.nextTx[i] = real + this.randomInterval();
      if (this.clock.paused) continue; // świat zamrożony: liczniki milczą
      const m = this.meters[i] as SimMeter;
      if (!m.isTransmitting(t)) continue;
      this.txTotal++;
      this.eter.transmit(m, t);
    }
  }

  private autoSpeed(): void {
    const route = this.data.route;
    let t = this.clock.now();
    const prev = this.lastTickSim;
    if (t > prev && this.clock.speed > this.opts.passSpeed) {
      // Szybki zegar wjechał w przejazd: cofamy do jego początku i zwalniamy.
      const next = route.nextPass(prev);
      if (next.startMs <= t) {
        this.clock.jumpTo(next.startMs);
        this.clock.setSpeed(this.opts.passSpeed);
        t = this.clock.now();
      }
    }
    const wasInPass = route.passAt(prev) !== null;
    const inPass = route.passAt(t) !== null;
    if (inPass && this.clock.speed > this.opts.passSpeed) {
      // Zegar przyspieszony w trakcie przejazdu (np. kliknięciem): wracamy do prędkości przejazdu.
      this.clock.setSpeed(this.opts.passSpeed);
    }
    if (wasInPass && !inPass && t > prev && this.clock.speed === this.opts.passSpeed) {
      this.clock.setSpeed(this.opts.afterPassSpeed);
    }
    this.lastTickSim = t;
  }

  passInfo(t: number = this.clock.now()): PassInfo {
    const route = this.data.route;
    const w = route.passAt(t);
    const n = route.nextPass(t);
    return {
      current: w
        ? { passId: w.passId, startsAt: w.startMs, endsAt: w.endMs, progress: (t - w.startMs) / (w.endMs - w.startMs) }
        : null,
      next: { passId: n.passId, startsAt: n.startMs },
    };
  }

  /** „Przewiń do następnego przejazdu”: 20 s przed startem, prędkość przejazdu. */
  jumpToNextPass(): number {
    const next = this.data.route.nextPass(this.clock.now());
    this.clock.jumpTo(next.startMs - 20_000);
    this.clock.setSpeed(this.opts.passSpeed);
    this.lastTickSim = this.clock.now();
    return next.passId;
  }

  /**
   * Zmiana prędkości zegara. W trakcie przejazdu najwyżej passSpeed: przy szybszym zegarze wóz mija
   * blok, zanim licznik zdąży nadać ramkę (nadają co 2–4 s czasu rzeczywistego), i przejazd gubi
   * liczniki. Zwraca prędkość faktycznie ustawioną.
   */
  setSpeed(speed: number): number {
    const inPass = this.data.route.passAt(this.clock.now()) !== null;
    const effective = inPass && speed > this.opts.passSpeed ? this.opts.passSpeed : speed;
    this.clock.setSpeed(effective);
    this.lastTickSim = this.clock.now();
    return effective;
  }

  reset(): void {
    this.clock.setSpeed(0);
    this.clock.jumpTo(this.opts.startMs ?? START_MS);
    this.lastTickSim = this.clock.now();
    this.txTotal = 0;
    this.rebuild();
  }

  /** Zmiana modelu zużycia w mieszkaniach (pędzel panelu). OSOBA zaczyna się od „odkręcenia wody”. */
  setModel(meterIds: readonly string[], model: ModelName): number {
    if (!MODEL_NAMES.includes(model)) throw new Error(`nieznany model: ${String(model)}`);
    const t = this.clock.now();
    let n = 0;
    for (const id of meterIds) {
      const m = this.byId.get(id);
      if (!m) throw new Error(`nieznany licznik: ${id}`);
      m.setModel(t, model, model === 'OSOBA' ? this.opts.burstL : undefined);
      const saved = this.waterOff.get(m.def.buildingId);
      if (saved && model !== 'BEZ_WODY') saved.set(m.meterId, model);
      n++;
    }
    return n;
  }

  /** Odcięcie lub przywrócenie wody w całym budynku (np. awaria hydroforni w blackoucie). */
  setBuildingWater(buildingId: string, on: boolean): number {
    if (!this.data.buildings.has(buildingId)) throw new Error(`nieznany budynek: ${buildingId}`);
    const t = this.clock.now();
    const inBuilding = this.meters.filter((m) => m.def.buildingId === buildingId);
    if (!on) {
      if (this.waterOff.has(buildingId)) return 0;
      const saved = new Map<string, ModelName>();
      for (const m of inBuilding) {
        saved.set(m.meterId, m.modelAt(t));
        m.setModel(t, 'BEZ_WODY');
      }
      this.waterOff.set(buildingId, saved);
      return inBuilding.length;
    }
    const saved = this.waterOff.get(buildingId);
    if (!saved) return 0;
    for (const m of inBuilding) m.setModel(t, saved.get(m.meterId) ?? 'OSOBA');
    this.waterOff.delete(buildingId);
    return inBuilding.length;
  }

  runAction(id: string): string {
    const action = QUICK_ACTIONS.find((a) => a.id === id);
    if (!action) throw new Error(`nieznana akcja: ${id}`);
    if (action.kind === 'model') {
      const m = this.byApt.get(action.apt);
      if (!m) throw new Error(`brak mieszkania ${action.apt} na mapie`);
      this.setModel([m.meterId], action.model);
    } else {
      this.setBuildingWater(action.buildingId, action.on);
    }
    return action.label;
  }
}
