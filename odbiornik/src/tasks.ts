import type { Visit } from "./analysis.js";
import type { Database } from "./db.js";
import type {
  CrewEvent,
  MeterStatus,
  Outcome,
  Reading,
  StoredEvent,
  Task,
  TaskReason,
  TaskRecord,
  TaskState,
} from "./types.js";

export const OUTCOME_RANK: Record<Outcome, number> = { KARETKA: 4, POMOC: 3, NIKOGO: 2, OK: 1 };
export const STAFF_DEVICE = "SZTAB";

export interface Resolution {
  state: TaskState;
  outcome: Outcome | null;
  conflict: boolean;
}

const timeOf = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

/** Czas zamknięcia zadania: przyjęcie ostatniego zgłoszenia przez sztab (czas symulacji). */
function closedAtOf(t: Task): string {
  return t.history.reduce((a, e) => (timeOf(e.serverTime) > timeOf(a) ? e.serverTime : a), t.history[0]?.serverTime ?? t.createdAt);
}

/** KONTRAKT §6.3. Liczy się ostatnie zgłoszenie każdego urządzenia (po `seq`). */
export function resolveTask(events: readonly StoredEvent[]): Resolution {
  if (events.length === 0) return { state: "OTWARTE", outcome: null, conflict: false };
  const resolves = events.filter((e) => e.deviceId === STAFF_DEVICE && e.resolve === true);
  const latestPerDevice = new Map<string, StoredEvent>();
  for (const e of events) {
    if (e.deviceId === STAFF_DEVICE && e.resolve === true) continue;
    const cur = latestPerDevice.get(e.deviceId);
    if (!cur || e.seq > cur.seq || (e.seq === cur.seq && e.serverSeq > cur.serverSeq)) latestPerDevice.set(e.deviceId, e);
  }
  const latest = [...latestPerDevice.values()];
  const conflict = new Set(latest.map((e) => e.outcome)).size > 1;

  if (resolves.length > 0) {
    const r = resolves.reduce((a, b) => (b.serverSeq > a.serverSeq ? b : a));
    return { state: "ZAMKNIETE", outcome: r.outcome, conflict };
  }
  latest.sort(
    (a, b) =>
      OUTCOME_RANK[b.outcome] - OUTCOME_RANK[a.outcome] ||
      timeOf(b.deviceTime) - timeOf(a.deviceTime) ||
      a.deviceId.localeCompare(b.deviceId),
  );
  return { state: conflict ? "KONFLIKT" : "ZAMKNIETE", outcome: latest[0]!.outcome, conflict };
}

const OUTCOMES = new Set<string>(Object.keys(OUTCOME_RANK));

/** Walidacja zdarzenia z sieci. Zwraca komunikat błędu albo znormalizowane zdarzenie. */
export function validateEvent(raw: unknown): CrewEvent | string {
  if (typeof raw !== "object" || raw === null) return "zdarzenie nie jest obiektem";
  const e = raw as Record<string, unknown>;
  const str = (k: string, max: number): string | null =>
    typeof e[k] === "string" && (e[k] as string).length > 0 && (e[k] as string).length <= max ? (e[k] as string) : null;
  const eventId = str("eventId", 128);
  const deviceId = str("deviceId", 64);
  const taskId = str("taskId", 64);
  const deviceTime = str("deviceTime", 64);
  if (!eventId) return "brak eventId";
  if (!deviceId) return "brak deviceId";
  if (!taskId) return "brak taskId";
  if (!deviceTime) return "brak deviceTime";
  if (typeof e["seq"] !== "number" || !Number.isFinite(e["seq"])) return "brak seq";
  if (typeof e["outcome"] !== "string" || !OUTCOMES.has(e["outcome"])) return "nieprawidłowy outcome";
  const note = typeof e["note"] === "string" ? (e["note"] as string).slice(0, 500) : "";
  const event: CrewEvent = {
    eventId,
    deviceId,
    seq: e["seq"] as number,
    taskId,
    outcome: e["outcome"] as Outcome,
    note,
    deviceTime,
  };
  if (e["resolve"] === true && deviceId === STAFF_DEVICE) event.resolve = true;
  return event;
}

interface Desired {
  priority: 1 | 2 | 3;
  reason: TaskReason;
}

/** PLAN §6, priorytety wizyt. */
export function desiredTask(s: MeterStatus, lastEndedPass: number): Desired | null {
  if (s.inEvacZone && s.status === "AKTYWNOSC") return { priority: 1, reason: "STREFA_AKTYWNOSC" };
  if (s.mops && s.status === "CISZA") return { priority: s.confidence === "WYSOKA" ? 1 : 2, reason: "MOPS_CISZA" };
  if (s.mops && s.status === "BRAK_DANYCH" && lastEndedPass >= 1) return { priority: 2, reason: "MOPS_BRAK_DANYCH" };
  if (s.inEvacZone && s.status === "WYCIEK") return { priority: 3, reason: "WYCIEK" };
  return null;
}

export interface TaskChange {
  seq: number;
  task: TaskRecord;
}

/**
 * Zadania i zdarzenia ekip. Zadania tworzy tylko sztab; ekipy dopisują zdarzenia. Jeden licznik
 * czasu `seq` obejmuje zdarzenia i zmiany zadań, więc kursor synchronizacji (§6.2) jest jeden.
 */
export class TaskBook {
  private records = new Map<string, TaskRecord>();
  private recordSeq = new Map<string, number>();
  private eventsById = new Map<string, StoredEvent>();
  private eventsByTask = new Map<string, StoredEvent[]>();
  private nextTaskNo = 1;
  seq = 0;

  get eventCount(): number {
    return this.eventsById.size;
  }

  hasEvent(eventId: string): boolean {
    return this.eventsById.has(eventId);
  }

  hasTask(taskId: string): boolean {
    return this.records.has(taskId);
  }

  /** Odtworzenie z dziennika albo zapis nowej zmiany. */
  applyTask(change: TaskChange): void {
    this.records.set(change.task.taskId, change.task);
    this.recordSeq.set(change.task.taskId, change.seq);
    this.seq = Math.max(this.seq, change.seq);
    const no = Number(change.task.taskId.replace(/^T-/, ""));
    if (Number.isFinite(no)) this.nextTaskNo = Math.max(this.nextTaskNo, no + 1);
  }

  applyEvent(e: StoredEvent): void {
    if (this.eventsById.has(e.eventId)) return;
    this.eventsById.set(e.eventId, e);
    const list = this.eventsByTask.get(e.taskId) ?? [];
    list.push(e);
    list.sort((a, b) => a.serverSeq - b.serverSeq);
    this.eventsByTask.set(e.taskId, list);
    this.seq = Math.max(this.seq, e.serverSeq);
  }

  /** Nadaje serverSeq nowemu zdarzeniu. Zwraca null dla duplikatu (idempotencja po eventId). */
  stamp(e: CrewEvent, serverTime: string): StoredEvent | null {
    if (this.eventsById.has(e.eventId)) return null;
    return { ...e, serverSeq: ++this.seq, serverTime };
  }

  eventsSince(cursor: number): StoredEvent[] {
    return [...this.eventsById.values()].filter((e) => e.serverSeq > cursor).sort((a, b) => a.serverSeq - b.serverSeq);
  }

  private taskSeq(taskId: string): number {
    const evs = this.eventsByTask.get(taskId) ?? [];
    return Math.max(this.recordSeq.get(taskId) ?? 0, evs.at(-1)?.serverSeq ?? 0);
  }

  build(record: TaskRecord, db: Database): Task {
    const history = this.eventsByTask.get(record.taskId) ?? [];
    const meter = db.meters.get(record.meterId);
    return {
      ...record,
      ...resolveTask(history),
      history: [...history],
      mops: meter?.mops ?? null,
      inEvacZone: meter?.inEvacZone ?? false,
    };
  }

  all(db: Database): Task[] {
    return [...this.records.values()].map((r) => this.build(r, db));
  }

  /** Ostatnia zamknięta wizyta w każdym lokalu (do analizy i oznaczenia na mapie). */
  visits(db: Database): Map<string, Visit> {
    const out = new Map<string, Visit>();
    for (const t of this.all(db)) {
      if (t.state !== "ZAMKNIETE" || !t.outcome) continue;
      const closedAt = closedAtOf(t);
      const prev = out.get(t.meterId);
      if (!prev || timeOf(closedAt) >= timeOf(prev.closedAt)) out.set(t.meterId, { taskId: t.taskId, outcome: t.outcome, closedAt });
    }
    return out;
  }

  changedSince(cursor: number, db: Database): Task[] {
    return [...this.records.values()].filter((r) => this.taskSeq(r.taskId) > cursor).map((r) => this.build(r, db));
  }

  /**
   * Nowe i podniesione zadania na podstawie bieżących statusów. Zwraca zmiany do zapisania w
   * dzienniku (stosuje je od razu).
   */
  plan(
    db: Database,
    statuses: ReadonlyMap<string, MeterStatus>,
    readingsByMeter: ReadonlyMap<string, readonly Reading[]>,
    lastEndedPass: number,
    now: string,
    activityMinL: number,
  ): TaskChange[] {
    const changes: TaskChange[] = [];
    const byMeter = new Map<string, Task[]>();
    for (const t of this.all(db)) {
      const list = byMeter.get(t.meterId) ?? [];
      list.push(t);
      byMeter.set(t.meterId, list);
    }
    const commit = (task: TaskRecord): void => {
      const change = { seq: ++this.seq, task };
      this.applyTask(change);
      changes.push(change);
    };

    for (const s of statuses.values()) {
      const meter = db.meters.get(s.meterId);
      if (!meter) continue;
      const tasks = byMeter.get(s.meterId) ?? [];
      const open = tasks.find((t) => t.state !== "ZAMKNIETE");
      const closed = tasks.filter((t) => t.state === "ZAMKNIETE");

      for (const t of closed) {
        if (t.outcome !== "NIKOGO" || tasks.some((x) => x.parentTaskId === t.taskId) || open) continue;
        const closedAt = timeOf(closedAtOf(t));
        const rs = readingsByMeter.get(s.meterId) ?? [];
        const before = rs.filter((r) => timeOf(r.rxTime) <= closedAt).at(-1);
        const latest = rs.at(-1);
        if (
          before &&
          latest &&
          timeOf(latest.rxTime) > closedAt &&
          latest.totalL - before.totalL >= activityMinL &&
          s.status !== "WYCIEK"
        ) {
          commit({
            ...this.recordBase(meter, now),
            priority: 1,
            reason: "AKTYWNOSC_PO_WIZYCIE",
            parentTaskId: t.taskId,
          });
        }
      }

      const want = desiredTask(s, lastEndedPass);
      if (!want) continue;
      if (open) {
        const rec = this.records.get(open.taskId)!;
        if (want.priority < rec.priority) commit({ ...rec, priority: want.priority, reason: want.reason });
        continue;
      }
      if (closed.length > 0 || changes.some((c) => c.task.meterId === s.meterId)) continue;
      commit({ ...this.recordBase(meter, now), priority: want.priority, reason: want.reason, parentTaskId: null });
    }
    return changes;
  }

  private recordBase(
    m: { meterId: string; buildingId: string; staircase: number; floor: number; apartment: string },
    now: string,
  ): Omit<TaskRecord, "priority" | "reason" | "parentTaskId"> {
    return {
      taskId: `T-${String(this.nextTaskNo).padStart(4, "0")}`,
      meterId: m.meterId,
      buildingId: m.buildingId,
      staircase: m.staircase,
      floor: m.floor,
      apartment: m.apartment,
      createdAt: now,
    };
  }

  reset(): void {
    this.records.clear();
    this.recordSeq.clear();
    this.eventsById.clear();
    this.eventsByTask.clear();
    this.nextTaskNo = 1;
    this.seq = 0;
  }
}

const STATE_ORDER: Record<TaskState, number> = { KONFLIKT: 0, OTWARTE: 0, ZAMKNIETE: 1 };

/** Kolejka wizyt: otwarte, priorytet, lista MOPS, najdłużej bez aktywności (PLAN §6). */
export function sortTasks(tasks: Task[], statuses: ReadonlyMap<string, MeterStatus>): Task[] {
  const lastAct = (t: Task): number => {
    const la = statuses.get(t.meterId)?.lastActivity;
    return la ? timeOf(la) : -Infinity;
  };
  return [...tasks].sort(
    (a, b) =>
      STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
      a.priority - b.priority ||
      Number(b.mops !== null) - Number(a.mops !== null) ||
      lastAct(a) - lastAct(b) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.taskId.localeCompare(b.taskId),
  );
}
