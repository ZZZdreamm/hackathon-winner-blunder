import { distanceM } from "./geo.js";
import type { LatLon, PassLine } from "./types.js";

/**
 * Numer przejazdu (`passId`) rozpoznawany z pozycji: przejazd zaczyna się, gdy wóz wjeżdża w
 * promień osiedla, a kończy, gdy z niego wyjeżdża. Działa tak samo dla GPS symulowanego i prawdziwego.
 */
export class PassTracker {
  passId = 0;
  lastEnded = 0;
  inPass = false;
  private inArea: boolean | null = null;
  /** Przejazd ręczny trwa, dopóki wóz nie wjedzie na osiedle i z niego nie wyjedzie. */
  private manualHold = false;

  constructor(
    private readonly centers: LatLon[],
    private readonly radiusM: number,
  ) {}

  /** Odtworzenie stanu z linii `pass` dziennika. */
  apply(line: PassLine): void {
    if (line.event === "start") {
      this.passId = Math.max(this.passId, line.passId);
      this.inPass = true;
      this.manualHold = line.manual === true;
    } else {
      this.lastEnded = Math.max(this.lastEnded, line.passId);
      if (line.passId === this.passId) this.inPass = false;
      this.manualHold = false;
    }
  }

  isInArea(pos: LatLon): boolean {
    return this.centers.some((c) => distanceM(c, pos) <= this.radiusM);
  }

  /** Zwraca linie do zapisania w dzienniku (już zastosowane). */
  onPosition(pos: LatLon, simTime: string): PassLine[] {
    const inside = this.isInArea(pos);
    const prev = this.inArea;
    this.inArea = inside;
    if (inside) this.manualHold = false;
    if (inside && !this.inPass && prev !== true) return [this.start(simTime, false)];
    if (!inside && this.inPass && !this.manualHold && prev !== false) return [this.end(simTime)];
    return [];
  }

  /** POST /api/pass/start: zawsze otwiera nowy przejazd (kończąc bieżący). */
  manualStart(simTime: string): PassLine[] {
    const out: PassLine[] = [];
    if (this.inPass) out.push(this.end(simTime));
    out.push(this.start(simTime, true));
    return out;
  }

  private start(simTime: string, manual: boolean): PassLine {
    const line: PassLine = { kind: "pass", passId: this.passId + 1, event: "start", simTime };
    if (manual) line.manual = true;
    this.apply(line);
    if (manual && this.inArea === true) this.manualHold = false;
    return line;
  }

  private end(simTime: string): PassLine {
    const line: PassLine = { kind: "pass", passId: this.passId, event: "end", simTime };
    this.apply(line);
    return line;
  }

  reset(): void {
    this.passId = 0;
    this.lastEnded = 0;
    this.inPass = false;
    this.inArea = null;
    this.manualHold = false;
  }
}
