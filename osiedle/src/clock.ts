/**
 * Zegar symulacji: czas = baza + (czas rzeczywisty − chwila bazowa) × prędkość.
 * Każda zmiana prędkości lub skok tworzy nową bazę, więc nie ma narastającego dryfu.
 */
export class SimClock {
  private baseSim: number;
  private baseReal: number;
  private _speed: number;
  private readonly realNow: () => number;
  private readonly listeners = new Set<() => void>();

  constructor(startSimMs: number, speed = 0, realNow: () => number = Date.now) {
    this.realNow = realNow;
    this.baseSim = startSimMs;
    this.baseReal = realNow();
    this._speed = speed;
  }

  now(): number {
    return Math.floor(this.baseSim + (this.realNow() - this.baseReal) * this._speed);
  }

  get speed(): number {
    return this._speed;
  }

  get paused(): boolean {
    return this._speed === 0;
  }

  setSpeed(speed: number): void {
    if (!Number.isFinite(speed) || speed < 0 || speed > 100_000) {
      throw new Error(`niepoprawna prędkość zegara: ${speed}`);
    }
    this.rebase(this.now());
    this._speed = speed;
    this.emit();
  }

  jumpTo(simMs: number): void {
    this.rebase(simMs);
    this.emit();
  }

  /** Powiadomienie o zmianie (skok, prędkość). */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private rebase(simMs: number): void {
    this.baseSim = simMs;
    this.baseReal = this.realNow();
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}

export function isoSeconds(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
