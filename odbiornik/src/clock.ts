/**
 * Czas symulacji z wiadomości `clock` eteru (KONTRAKT §2.2), interpolowany między nimi. Dopóki
 * eter nie poda czasu (np. tryb sprzętowy), zegar idzie z czasem systemowym.
 */
export class SimClock {
  private baseSim: number;
  private baseReal: number;
  private speedValue = 1;
  /** Rośnie przy zmianie źródła czasu, żeby harmonogram nie potraktował skoku jak upływu czasu. */
  epoch = 0;
  private fromEther = false;

  constructor(private readonly realNow: () => number = Date.now) {
    this.baseReal = realNow();
    this.baseSim = this.baseReal;
  }

  update(simTime: string, speed?: number): void {
    const t = Date.parse(simTime);
    if (Number.isNaN(t)) return;
    if (!this.fromEther) {
      this.fromEther = true;
      this.epoch++;
    }
    this.baseSim = t;
    this.baseReal = this.realNow();
    // speed 0 = pauza na osiedlu (A): zegar stoi, a nie ekstrapoluje ze starą prędkością.
    if (speed !== undefined && Number.isFinite(speed) && speed >= 0) this.speedValue = speed;
  }

  get speed(): number {
    return this.speedValue;
  }

  get synced(): boolean {
    return this.fromEther;
  }

  nowMs(): number {
    return this.baseSim + (this.realNow() - this.baseReal) * this.speedValue;
  }

  nowIso(): string {
    return isoSeconds(this.nowMs());
  }
}

export function isoSeconds(ms: number): string {
  return new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(/\.000Z$/, "Z");
}
