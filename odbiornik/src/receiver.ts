import { EventEmitter } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { analyze, type AnalysisConfig, type BuildingStatus, type PassState } from "./analysis.js";
import { isoSeconds } from "./clock.js";
import type { Database } from "./db.js";
import { readingFromFrame, readingFromWmbusmeters } from "./ingest.js";
import type { Journal } from "./journal.js";
import { PassTracker } from "./passes.js";
import { sortTasks, TaskBook, validateEvent, type TaskChange } from "./tasks.js";
import type {
  CrisisLine,
  JournalLine,
  LatLon,
  MeterStatus,
  MeterStatusName,
  Reading,
  StoredEvent,
  Task,
} from "./types.js";
import { decodeFrame } from "./wmbus.js";

export interface Clock {
  nowMs(): number;
  nowIso(): string;
}

export interface ReceiverOptions {
  db: Database;
  journal: Journal;
  clock: Clock;
  analysis: AnalysisConfig;
  crisisPin: string;
  passRadiusM: number;
  reportDir: string;
  /** Opóźnienie przeliczenia analizy po nowych odczytach [ms]; 0 = tylko ręcznie (testy). */
  recomputeDelayMs: number;
}

export interface CrisisState {
  active: boolean;
  area: string | null;
  startedAt: string | null;
  expiresAt: string | null;
}

export interface VehicleState {
  lat: number;
  lon: number;
  passId: number;
  simTime: string;
  inPass: boolean;
}

export interface Stats {
  frames: number;
  readings: number;
  duplicates: number;
  unknown: number;
  locked: number;
  corruptJournalLines: number;
}

export interface ApiResult {
  status: number;
  body: unknown;
}

interface CrisisRecord {
  area: string;
  startedAt: string;
  expiresAt: string;
}

export type UiMessage =
  | ({ type: "snapshot" } & Snapshot)
  | ({ type: "vehicle" } & VehicleState)
  | ({ type: "meterStatus" } & MeterStatus)
  | { type: "buildingStatus"; buildingId: string; status: string; counts: Record<MeterStatusName, number> }
  | { type: "tasks"; tasks: Task[] }
  | ({ type: "crisis" } & CrisisState)
  | { type: "pass"; passId: number; event: "start" | "end"; simTime: string };

export interface Snapshot {
  simTime: string;
  crisis: CrisisState;
  vehicle: VehicleState | null;
  passId: number;
  meters: MeterStatus[];
  buildings: (BuildingStatus & { center: LatLon })[];
  tasks: Task[];
  stats: Stats;
  report: Report | null;
}

export interface Report {
  generatedAt: string;
  area: string | null;
  crisisStartedAt: string | null;
  crisisEndedAt: string;
  passes: number;
  readings: number;
  unknownFrames: number;
  meters: Record<MeterStatusName, number>;
  buildingsWithoutWater: number;
  tasks: {
    total: number;
    open: number;
    conflicts: number;
    byReason: Record<string, number>;
    byOutcome: Record<string, number>;
  };
}

const ms = (iso: string): number => Date.parse(iso);

export class Receiver extends EventEmitter {
  readonly db: Database;
  private readonly journal: Journal;
  private readonly clock: Clock;
  private readonly opts: ReceiverOptions;
  readonly passes: PassTracker;
  readonly tasks = new TaskBook();
  private readings = new Map<string, Reading[]>();
  private dedupe = new Set<string>();
  private crisis: CrisisRecord | null = null;
  private crisisWasActive = false;
  private statuses = new Map<string, MeterStatus>();
  private buildingStatuses = new Map<string, BuildingStatus>();
  private lastTasksJson = "";
  private recomputeTimer: NodeJS.Timeout | null = null;
  private position: LatLon | null = null;
  private lastReport: Report | null = null;
  stats: Stats = { frames: 0, readings: 0, duplicates: 0, unknown: 0, locked: 0, corruptJournalLines: 0 };

  constructor(opts: ReceiverOptions) {
    super();
    this.opts = opts;
    this.db = opts.db;
    this.journal = opts.journal;
    this.clock = opts.clock;
    this.passes = new PassTracker(
      [...opts.db.buildings.values()].map((b) => b.center),
      opts.passRadiusM,
    );
    this.replay();
  }

  // ---------- dziennik ----------

  private replay(): void {
    const { lines, corrupt } = this.journal.readAll();
    this.stats.corruptJournalLines = corrupt;
    for (const line of lines) this.applyLine(line);
    this.crisisWasActive = this.crisisActive();
    this.recompute(false);
  }

  private applyLine(line: JournalLine): void {
    switch (line.kind) {
      case "reading":
        this.storeReading(line);
        break;
      case "unknown":
        this.stats.unknown++;
        break;
      case "pass":
        this.passes.apply(line);
        break;
      case "crisis":
        this.applyCrisis(line);
        break;
      case "event":
        this.tasks.applyEvent(line.event);
        break;
      case "task":
        this.tasks.applyTask({ seq: line.seq, task: line.task });
        break;
    }
  }

  private write(line: JournalLine): void {
    this.journal.append(line);
  }

  // ---------- tryb kryzysowy ----------

  private applyCrisis(line: CrisisLine): void {
    if (line.event === "start") {
      this.crisis = {
        area: line.area ?? "Osiedle",
        startedAt: line.simTime,
        expiresAt: line.expiresAt ?? line.simTime,
      };
    } else {
      this.crisis = null;
    }
  }

  crisisActive(nowMs = this.clock.nowMs()): boolean {
    return this.crisis !== null && nowMs < ms(this.crisis.expiresAt);
  }

  crisisState(): CrisisState {
    if (!this.crisis) return { active: false, area: null, startedAt: null, expiresAt: null };
    return { active: this.crisisActive(), ...this.crisis };
  }

  private pinOk(pin: unknown): boolean {
    return (typeof pin === "string" || typeof pin === "number") && String(pin) === this.opts.crisisPin;
  }

  startCrisis(body: Record<string, unknown>): ApiResult {
    if (!this.pinOk(body["pin"])) return { status: 403, body: { error: "zły PIN" } };
    const ttl = body["ttlHours"] === undefined ? 72 : Number(body["ttlHours"]);
    if (!Number.isFinite(ttl) || ttl <= 0 || ttl > 720) return { status: 400, body: { error: "ttlHours musi być w zakresie (0, 720]" } };
    const area = typeof body["area"] === "string" && body["area"].trim() ? body["area"].trim().slice(0, 200) : "Osiedle";
    const simTime = this.clock.nowIso();
    const line: CrisisLine = {
      kind: "crisis",
      event: "start",
      simTime,
      area,
      expiresAt: isoSeconds(ms(simTime) + ttl * 3_600_000),
    };
    this.write(line);
    this.applyCrisis(line);
    this.crisisWasActive = true;
    this.lastReport = null;
    this.emitUi({ type: "crisis", ...this.crisisState() });
    return { status: 200, body: this.crisisState() };
  }

  endCrisis(body: Record<string, unknown>): ApiResult {
    if (!this.pinOk(body["pin"])) return { status: 403, body: { error: "zły PIN" } };
    const purge = body["purge"] !== false;
    const report = this.buildReport();
    this.write({ kind: "crisis", event: "end", simTime: this.clock.nowIso() });
    this.crisis = null;
    this.crisisWasActive = false;
    let reportPath: string | null = null;
    if (purge) {
      reportPath = this.saveReport(report);
      this.journal.purge();
      this.readings.clear();
      this.dedupe.clear();
      this.passes.reset();
      this.tasks.reset();
      this.stats = { frames: 0, readings: 0, duplicates: 0, unknown: 0, locked: 0, corruptJournalLines: 0 };
      this.lastReport = report;
      this.recompute(false);
      this.emitUi({ type: "snapshot", ...this.snapshot() });
    } else {
      this.emitUi({ type: "crisis", ...this.crisisState() });
    }
    return { status: 200, body: { purged: purge, report, reportPath } };
  }

  private buildReport(): Report {
    const meters = Object.fromEntries(
      (["AKTYWNOSC", "WYCIEK", "CISZA", "BUDYNEK_BEZ_WODY", "CZEKA", "BRAK_DANYCH"] as MeterStatusName[]).map((s) => [s, 0]),
    ) as Record<MeterStatusName, number>;
    for (const s of this.statuses.values()) meters[s.status]++;
    const tasks = this.tasks.all(this.db);
    const count = (keys: string[]): Record<string, number> =>
      keys.reduce<Record<string, number>>((acc, k) => ((acc[k] = (acc[k] ?? 0) + 1), acc), {});
    return {
      generatedAt: this.clock.nowIso(),
      area: this.crisis?.area ?? null,
      crisisStartedAt: this.crisis?.startedAt ?? null,
      crisisEndedAt: this.clock.nowIso(),
      passes: this.passes.passId,
      readings: [...this.readings.values()].reduce((n, l) => n + l.length, 0),
      unknownFrames: this.stats.unknown,
      meters,
      buildingsWithoutWater: [...this.buildingStatuses.values()].filter((b) => b.status === "BUDYNEK_BEZ_WODY").length,
      tasks: {
        total: tasks.length,
        open: tasks.filter((t) => t.state !== "ZAMKNIETE").length,
        conflicts: tasks.filter((t) => t.conflict).length,
        byReason: count(tasks.map((t) => t.reason)),
        byOutcome: count(tasks.map((t) => t.outcome ?? "BRAK")),
      },
    };
  }

  private saveReport(report: Report): string {
    mkdirSync(this.opts.reportDir, { recursive: true });
    const path = join(this.opts.reportDir, `raport-${report.generatedAt.replace(/[:]/g, "-")}.json`);
    writeFileSync(path, JSON.stringify(report, null, 2) + "\n");
    return path;
  }

  /** Wywoływane co sekundę: wygaśnięcie trybu kryzysowego. */
  tick(): void {
    const active = this.crisisActive();
    if (active !== this.crisisWasActive) {
      this.crisisWasActive = active;
      this.emitUi({ type: "crisis", ...this.crisisState() });
    }
  }

  // ---------- ingest ----------

  private dedupeKey(r: Reading): string {
    return r.acc !== null ? `${r.passId}|${r.meterId}|${r.acc}` : `${r.passId}|${r.meterId}|t${r.rxTime}|${r.totalL}`;
  }

  private storeReading(r: Reading): boolean {
    const key = this.dedupeKey(r);
    if (this.dedupe.has(key)) return false;
    this.dedupe.add(key);
    const list = this.readings.get(r.meterId) ?? [];
    const t = ms(r.rxTime);
    let i = list.length;
    while (i > 0 && ms(list[i - 1]!.rxTime) > t) i--;
    list.splice(i, 0, r);
    this.readings.set(r.meterId, list);
    this.stats.readings++;
    return true;
  }

  private addReading(r: Reading): "ok" | "duplicate" {
    if (!this.storeReading(r)) {
      this.stats.duplicates++;
      return "duplicate";
    }
    this.write(r);
    this.scheduleRecompute();
    return "ok";
  }

  private currentPassId(): number {
    return this.passes.passId;
  }

  /** Ramka z eteru (§2.2) albo surowy hex z mostu sprzętowego. */
  ingestFrame(
    hex: string,
    rssi: number | null,
    simTime: string | null,
    source: Reading["source"] = "eter",
  ): "ok" | "duplicate" | "locked" | "unknown" {
    this.stats.frames++;
    const rxTime = simTime && !Number.isNaN(ms(simTime)) ? simTime : this.clock.nowIso();
    if (!this.crisisActive(ms(rxTime))) {
      this.stats.locked++;
      return "locked";
    }
    const res = decodeFrame(hex, (id) => this.db.meters.get(id)?.key);
    const reading = res.ok
      ? readingFromFrame(res.frame, { rxTime, rssi, passId: this.currentPassId(), pos: this.position, source })
      : null;
    if (!reading) {
      this.stats.unknown++;
      this.write({
        kind: "unknown",
        hex: hex.trim().toUpperCase(),
        rssi,
        rxTime,
        reason: res.ok ? "brak stanu licznika" : res.reason,
        ...(res.ok ? { meterId: res.frame.meterId } : res.header ? { meterId: res.header.meterId } : {}),
      });
      return "unknown";
    }
    return this.addReading(reading);
  }

  /** Linia ze stdin: JSON z wmbusmeters, `telegram=|HEX|` z --logtelegrams albo sam hex. */
  ingestLine(line: string): "ok" | "duplicate" | "locked" | "unknown" | "ignored" {
    const text = line.trim();
    if (!text) return "ignored";
    if (text.startsWith("{")) {
      let json: Record<string, unknown>;
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return "ignored";
      }
      const now = this.clock.nowIso();
      const reading = readingFromWmbusmeters(json, { passId: this.currentPassId(), pos: this.position }, now);
      if (!reading) return "ignored";
      this.stats.frames++;
      if (!this.crisisActive()) {
        this.stats.locked++;
        return "locked";
      }
      if (!this.db.meters.has(reading.meterId)) {
        this.stats.unknown++;
        this.write({ kind: "unknown", hex: "", rssi: reading.rssi, rxTime: reading.rxTime, reason: "nieznany licznik", meterId: reading.meterId });
        return "unknown";
      }
      return this.addReading(reading);
    }
    const tele = /telegram=\|?([0-9A-Fa-f|]+)/.exec(text);
    const hex = tele ? tele[1]!.replace(/\|/g, "") : /^[0-9A-Fa-f]+$/.test(text) ? text : null;
    if (!hex) return "ignored";
    return this.ingestFrame(hex, null, null, "wmbusmeters");
  }

  // ---------- pozycja i przejazdy ----------

  onPosition(pos: LatLon): void {
    this.position = { lat: pos.lat, lon: pos.lon };
    const lines = this.passes.onPosition(pos, this.clock.nowIso());
    this.handlePassLines(lines);
  }

  startPassManually(): ApiResult {
    const lines = this.passes.manualStart(this.clock.nowIso());
    this.handlePassLines(lines);
    return { status: 200, body: { passId: this.passes.passId, inPass: this.passes.inPass } };
  }

  private handlePassLines(lines: ReturnType<PassTracker["onPosition"]>): void {
    if (lines.length === 0) return;
    for (const l of lines) {
      this.write(l);
      this.emitUi({ type: "pass", passId: l.passId, event: l.event, simTime: l.simTime });
    }
    this.recompute();
  }

  vehicleState(): VehicleState | null {
    if (!this.position) return null;
    return {
      lat: this.position.lat,
      lon: this.position.lon,
      passId: this.passes.passId,
      simTime: this.clock.nowIso(),
      inPass: this.passes.inPass,
    };
  }

  // ---------- analiza ----------

  passState(): PassState {
    return { lastEndedPass: this.passes.lastEnded, currentPass: this.passes.passId, inPass: this.passes.inPass };
  }

  private scheduleRecompute(): void {
    if (this.opts.recomputeDelayMs <= 0 || this.recomputeTimer) return;
    this.recomputeTimer = setTimeout(() => {
      this.recomputeTimer = null;
      this.recompute();
    }, this.opts.recomputeDelayMs);
    this.recomputeTimer.unref();
  }

  /** Przelicza statusy i kolejkę; wysyła do UI tylko zmiany. */
  recompute(emit = true): void {
    const { meters, buildings } = analyze(
      this.db,
      this.readings,
      this.passState(),
      this.opts.analysis,
      this.tasks.visits(this.db),
    );
    for (const [id, s] of meters) {
      const prev = this.statuses.get(id);
      if (emit && (!prev || JSON.stringify(prev) !== JSON.stringify(s))) this.emitUi({ type: "meterStatus", ...s });
    }
    for (const [id, b] of buildings) {
      const prev = this.buildingStatuses.get(id);
      if (emit && (!prev || prev.status !== b.status || JSON.stringify(prev.counts) !== JSON.stringify(b.counts))) {
        this.emitUi({ type: "buildingStatus", buildingId: id, status: b.status, counts: b.counts });
      }
    }
    this.statuses = meters;
    this.buildingStatuses = buildings;

    const changes: TaskChange[] = this.tasks.plan(
      this.db,
      meters,
      this.readings,
      this.passes.lastEnded,
      this.clock.nowIso(),
      this.opts.analysis.activityMinL,
    );
    for (const c of changes) this.write({ kind: "task", seq: c.seq, task: c.task });
    this.emitTasksIfChanged(emit);
  }

  private emitTasksIfChanged(emit: boolean): void {
    const list = this.taskList();
    const json = JSON.stringify(list);
    if (json === this.lastTasksJson) return;
    this.lastTasksJson = json;
    if (emit) this.emitUi({ type: "tasks", tasks: list });
  }

  taskList(): Task[] {
    return sortTasks(this.tasks.all(this.db), this.statuses);
  }

  meterStatuses(): ReadonlyMap<string, MeterStatus> {
    return this.statuses;
  }

  buildingStatusMap(): ReadonlyMap<string, BuildingStatus> {
    return this.buildingStatuses;
  }

  readingsOf(meterId: string): readonly Reading[] {
    return this.readings.get(meterId) ?? [];
  }

  // ---------- synchronizacja ekip (§6) ----------

  sync(body: Record<string, unknown>): ApiResult {
    const deviceId = body["deviceId"];
    if (typeof deviceId !== "string" || deviceId.length === 0 || deviceId.length > 64) {
      return { status: 400, body: { error: "brak deviceId" } };
    }
    const cursor = body["cursor"] === undefined || body["cursor"] === null ? 0 : Number(body["cursor"]);
    if (!Number.isInteger(cursor) || cursor < 0) return { status: 400, body: { error: "nieprawidłowy cursor" } };
    const incoming = body["events"] ?? [];
    if (!Array.isArray(incoming) || incoming.length > 1000) return { status: 400, body: { error: "events musi być tablicą (maks. 1000)" } };

    const accepted: string[] = [];
    const rejected: { eventId: string | null; error: string }[] = [];
    let added = 0;
    for (const raw of incoming) {
      const ev = validateEvent(raw);
      if (typeof ev === "string") {
        const id = (raw as { eventId?: unknown } | null)?.eventId;
        rejected.push({ eventId: typeof id === "string" ? id : null, error: ev });
        continue;
      }
      const stored: StoredEvent | null = this.tasks.stamp(ev, this.clock.nowIso());
      if (stored) {
        this.write({ kind: "event", event: stored });
        this.tasks.applyEvent(stored);
        added++;
      }
      accepted.push(ev.eventId);
    }
    if (added > 0) this.recompute();

    const order = new Map(this.taskList().map((t, i) => [t.taskId, i]));
    const tasks = this.tasks
      .changedSince(cursor, this.db)
      .sort((a, b) => (order.get(a.taskId) ?? 0) - (order.get(b.taskId) ?? 0));
    const response: Record<string, unknown> = {
      cursor: this.tasks.seq,
      accepted,
      events: this.tasks.eventsSince(cursor),
      tasks,
      simTime: this.clock.nowIso(),
    };
    if (rejected.length) response["rejected"] = rejected;
    return { status: 200, body: response };
  }

  // ---------- UI ----------

  snapshot(): Snapshot {
    return {
      simTime: this.clock.nowIso(),
      crisis: this.crisisState(),
      vehicle: this.vehicleState(),
      passId: this.passes.passId,
      meters: [...this.statuses.values()],
      buildings: [...this.buildingStatuses.values()].map((b) => ({
        ...b,
        center: this.db.buildings.get(b.buildingId)!.center,
      })),
      tasks: this.taskList(),
      stats: { ...this.stats },
      report: this.lastReport,
    };
  }

  emitUi(msg: UiMessage): void {
    this.emit("ui", msg);
  }

  close(): void {
    if (this.recomputeTimer) clearTimeout(this.recomputeTimer);
    this.journal.close();
  }
}
