import type { Database, MeterInfo } from "./db.js";
import type { Confidence, MeterStatus, MeterStatusName, Outcome, Reading } from "./types.js";

export interface AnalysisConfig {
  /** Próg CISZY w godzinach (PLAN §6: 6–12 h). */
  silenceH: number;
  /** Najmniejszy przyrost uznawany za aktywność [l]. */
  activityMinL: number;
  /** Tolerancja zgodności Δ/Δt z przepływem przy wykrywaniu wycieku. */
  leakTolerance: number;
  /**
   * Największy przepływ [l/h] uznawany za wyciek bez flagi licznika. Kran lub prysznic to 360–720 l/h,
   * cieknąca spłuczka czy kapiący kran kilka–kilkadziesiąt l/h.
   */
  leakMaxLph: number;
}

export const DEFAULT_ANALYSIS: AnalysisConfig = { silenceH: 6, activityMinL: 3, leakTolerance: 0.3, leakMaxLph: 60 };

export interface PassState {
  /** Numer ostatniego zakończonego przejazdu (0, gdy żaden się nie skończył). */
  lastEndedPass: number;
  currentPass: number;
  inPass: boolean;
}

export type BuildingStatusName = "BUDYNEK_BEZ_WODY" | "NORMALNY";

export interface BuildingStatus {
  buildingId: string;
  label: string;
  status: BuildingStatusName;
  inEvacZone: boolean;
  counts: Record<MeterStatusName, number>;
}

export interface MeterEval {
  status: MeterStatusName;
  confidence: Confidence;
  deltaL: number | null;
  deltaH: number | null;
  lastActivity: string | null;
  lastSeen: string | null;
  passes: number[];
  silentH: number | null;
  flowLph: number | null;
  note: string;
}

const HOUR = 3_600_000;
const ms = (iso: string): number => Date.parse(iso);
const round1 = (v: number): number => Math.round(v * 10) / 10;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;
const fmtH = (h: number): string => `${round1(h).toLocaleString("pl-PL")} h`;
const isoMs = (t: number): string => new Date(t).toISOString().replace(/\.000Z$/, "Z");

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Status jednego licznika na podstawie jego odczytów (posortowanych po rxTime). PLAN §6. */
export function evaluateMeter(
  allReadings: readonly Reading[],
  ps: PassState,
  cfg: AnalysisConfig,
  /** Czas wizyty, po której osoba opuściła lokal (POMOC/KARETKA): oceniamy tylko późniejsze odczyty. */
  visitAtMs: number | null = null,
  /**
   * Nakaz ewakuacji strefy (ms): odczyty i stan o północy sprzed niego są pomijane, bo zużycie przed
   * ewakuacją nie świadczy o tym, że ktoś został (inaczej każdy licznik z historią dobową w strefie
   * dawałby po 1. przejeździe fałszywe „KTOŚ ZOSTAŁ”).
   */
  evacuatedAtMs: number | null = null,
): MeterEval {
  const last = allReadings.at(-1);
  const passes = [...new Set(allReadings.map((r) => r.passId))].sort((a, b) => a - b);
  const base: Omit<MeterEval, "status" | "confidence" | "note"> = {
    deltaL: null,
    deltaH: null,
    lastActivity: null,
    lastSeen: last?.rxTime ?? null,
    passes,
    silentH: null,
    flowLph: last?.flowLph ?? null,
  };

  if (!last) {
    const note = ps.lastEndedPass >= 1 ? "nie odebrano w żadnym przejeździe, przejedź bliżej" : "licznik jeszcze nie odebrany";
    return { ...base, status: "BRAK_DANYCH", confidence: "WYSOKA", note };
  }
  if (ps.lastEndedPass >= 1 && passes.at(-1)! < ps.lastEndedPass) {
    return {
      ...base,
      status: "BRAK_DANYCH",
      confidence: "WYSOKA",
      note: `brak odbioru w przejeździe ${ps.lastEndedPass}, przejedź bliżej`,
    };
  }

  const afterVisit = visitAtMs === null ? [] : allReadings.filter((r) => ms(r.rxTime) > visitAtMs);
  const sinceVisit = afterVisit.length > 0;
  const evacCut = sinceVisit ? null : evacuatedAtMs;
  const readings = sinceVisit
    ? afterVisit
    : evacCut === null
      ? allReadings
      : allReadings.filter((r) => ms(r.rxTime) >= evacCut);
  const waiting = sinceVisit
    ? "po wizycie: czeka na kolejne odczyty"
    : evacCut !== null
      ? "strefa ewakuacji: czeka na 2. przejazd po nakazie ewakuacji"
      : "czeka na 2. przejazd";
  if (readings.length === 0) return { ...base, status: "CZEKA", confidence: "SREDNIA", note: waiting };
  /**
   * Stan o północy sprzed nakazu ewakuacji nie dowodzi obecności (przyrost mógł być przed wyjściem),
   * ale brak przyrostu od takiej północy dowodzi ciszy także od ewakuacji (licznik nie maleje).
   */
  const midnightUsable = (date: string, total: number, midnightL: number): boolean =>
    !sinceVisit &&
    (evacCut === null || ms(`${date}T00:00:00Z`) >= evacCut || total - midnightL < cfg.activityMinL);

  const cur = readings.at(-1)!;
  const curT = ms(cur.rxTime);
  const prev = readings.filter((r) => r.passId < cur.passId).at(-1) ?? null;

  let baseT: number;
  let baseTotal: number;
  if (prev) {
    baseT = ms(prev.rxTime);
    baseTotal = prev.totalL;
  } else if (
    cur.midnightL !== null &&
    cur.midnightDate !== null &&
    midnightUsable(cur.midnightDate, cur.totalL, cur.midnightL)
  ) {
    baseT = ms(`${cur.midnightDate}T00:00:00Z`);
    baseTotal = cur.midnightL;
  } else if (sinceVisit && readings.length >= 2) {
    baseT = ms(readings[0]!.rxTime);
    baseTotal = readings[0]!.totalL;
  } else {
    // Bez punktu odniesienia (np. strefa ewakuacji po 1. przejeździe) niczego nie oceniamy, także
    // wycieku: licznik nadaje flagę wycieku w każdej ramce, więc 2. przejazd i tak ją zobaczy.
    return { ...base, status: "CZEKA", confidence: "SREDNIA", note: waiting };
  }
  const deltaH = (curT - baseT) / HOUR;
  if (!(deltaH > 0)) return { ...base, status: "CZEKA", confidence: "SREDNIA", note: waiting };
  const deltaL = round3(cur.totalL - baseTotal);

  const obs: { t: number; total: number }[] = readings.map((r) => ({ t: ms(r.rxTime), total: r.totalL }));
  const midnights = new Set<string>();
  for (const r of readings) {
    if (sinceVisit || r.midnightL === null || r.midnightDate === null) continue;
    const key = `${r.midnightDate}|${r.midnightL}`;
    if (midnights.has(key)) continue;
    midnights.add(key);
    obs.push({ t: ms(`${r.midnightDate}T00:00:00Z`), total: r.midnightL });
  }
  obs.sort((a, b) => a.t - b.t);
  let silentSince = curT;
  let activityBound: number | null = null;
  for (let i = obs.length - 1; i >= 0; i--) {
    const o = obs[i]!;
    if (o.t > curT) continue;
    if (cur.totalL - o.total < cfg.activityMinL) silentSince = o.t;
    else {
      activityBound = silentSince;
      break;
    }
  }
  const silentH = (curT - silentSince) / HOUR;

  const window = readings.filter((r) => r.passId === cur.passId || (prev !== null && r.passId === prev.passId));
  const flows = window.map((r) => r.flowLph).filter((f): f is number => f !== null);
  const flowVariable = flows.some((f) => f > 0) && flows.some((f) => f === 0);
  const leakFlag = readings.some((r) => r.passId === cur.passId && r.flags.includes("WYCIEK"));
  const medFlow = flows.length ? median(flows) : 0;
  const rate = deltaL / deltaH;
  const leakByFlow =
    flows.length >= 2 &&
    flows.every((f) => f > 0) &&
    medFlow > 0 &&
    Math.abs(rate - medFlow) <= cfg.leakTolerance * medFlow;

  // Przepływ w bieżącym przejeździe. Wyciek, który zaczął się niedawno (licznik zgłasza flagę dopiero
  // po godzinie), widać jako stały, mały przepływ we wszystkich ramkach z tego przejazdu.
  const curRx = readings.filter((r) => r.passId === cur.passId && r.flowLph !== null);
  const curFlows = curRx.map((r) => r.flowLph as number);
  const curMed = curFlows.length ? median(curFlows) : 0;
  const curSpanMs = curRx.length ? ms(curRx.at(-1)!.rxTime) - ms(curRx[0]!.rxTime) : 0;
  const steadyLowFlow =
    curFlows.length >= 2 &&
    curSpanMs >= 30_000 &&
    curFlows.every((f) => f > 0 && f <= cfg.leakMaxLph) &&
    Math.max(...curFlows) - Math.min(...curFlows) <= cfg.leakTolerance * curMed;
  // Cały przyrost da się wyjaśnić samym wyciekiem? Jeśli nie, nadwyżka to człowiek: lepiej wysłać
  // ekipę niż przegapić osobę w mieszkaniu z cieknącą spłuczką.
  const leakRate = curMed > 0 ? curMed : medFlow;
  const explainedByLeak = leakRate <= 0 || deltaL <= leakRate * deltaH * (1 + cfg.leakTolerance) + cfg.activityMinL;

  const common = { ...base, deltaL, deltaH: round1(deltaH), silentH: round1(silentH) };

  if (explainedByLeak && (leakFlag || leakByFlow || steadyLowFlow)) {
    const shown = round1(leakFlag || leakByFlow ? medFlow || leakRate : leakRate);
    return {
      ...common,
      status: "WYCIEK",
      confidence: leakFlag ? "WYSOKA" : "SREDNIA",
      note: leakFlag || leakByFlow
        ? `stały przepływ ${shown} l/h${leakFlag ? " i flaga wycieku" : ""}: wyciek, nie człowiek`
        : `stały mały przepływ ${shown} l/h od niedawna (licznik nie zgłosił jeszcze flagi): wyciek, nie człowiek`,
    };
  }

  const flowTimes = readings.filter((r) => (r.flowLph ?? 0) > 0).map((r) => ms(r.rxTime));
  const candidates = [...flowTimes, ...(activityBound !== null ? [activityBound] : [])];
  const lastActivity = candidates.length ? isoMs(Math.max(...candidates)) : null;

  if (deltaL >= cfg.activityMinL) {
    return {
      ...common,
      lastActivity,
      status: "AKTYWNOSC",
      confidence: flowVariable || deltaL >= 10 ? "WYSOKA" : "SREDNIA",
      note: `przyrost ${round1(deltaL)} l w ${fmtH(deltaH)}`,
    };
  }
  if (silentH >= cfg.silenceH) {
    return { ...common, lastActivity, status: "CISZA", confidence: "WYSOKA", note: `brak zużycia od ${fmtH(silentH)}` };
  }
  if (sinceVisit) {
    return { ...common, lastActivity, status: "CZEKA", confidence: "SREDNIA", note: `po wizycie bez zużycia od ${fmtH(silentH)}` };
  }
  return {
    ...common,
    lastActivity,
    status: "CZEKA",
    confidence: "SREDNIA",
    note: `cisza od ${fmtH(silentH)}, za krótko, by ocenić (próg ${cfg.silenceH} h)`,
  };
}

/** Ostatnia zamknięta wizyta w lokalu (z księgi zadań). */
export interface Visit {
  taskId: string;
  outcome: Outcome;
  closedAt: string;
}

/** Po tych wynikach osoba opuściła lokal, więc wcześniejsze zużycie nie świadczy o obecności. */
const LEFT_HOME: ReadonlySet<Outcome> = new Set(["POMOC", "KARETKA"]);

const emptyCounts = (): Record<MeterStatusName, number> => ({
  AKTYWNOSC: 0,
  WYCIEK: 0,
  CISZA: 0,
  BUDYNEK_BEZ_WODY: 0,
  CZEKA: 0,
  BRAK_DANYCH: 0,
});

function toStatus(m: MeterInfo, e: MeterEval, visit: Visit | null): MeterStatus {
  return {
    meterId: m.meterId,
    buildingId: m.buildingId,
    apartment: m.apartment,
    floor: m.floor,
    staircase: m.staircase,
    riserId: m.riserId,
    status: e.status,
    confidence: e.confidence,
    inEvacZone: m.inEvacZone,
    deltaL: e.deltaL,
    deltaH: e.deltaH,
    lastActivity: e.lastActivity,
    lastSeen: e.lastSeen,
    passes: e.passes,
    silentH: e.silentH,
    flowLph: e.flowLph,
    note: e.note,
    visit,
  };
}

/** Statusy wszystkich liczników z regułami budynku i pionu (PLAN §6). */
export function analyze(
  db: Database,
  readingsByMeter: ReadonlyMap<string, readonly Reading[]>,
  ps: PassState,
  cfg: AnalysisConfig = DEFAULT_ANALYSIS,
  visits: ReadonlyMap<string, Visit> = new Map(),
): { meters: Map<string, MeterStatus>; buildings: Map<string, BuildingStatus> } {
  const evals = new Map<string, MeterEval>();
  for (const m of db.meters.values()) {
    const v = visits.get(m.meterId);
    const visitAt = v && LEFT_HOME.has(v.outcome) ? ms(v.closedAt) : null;
    evals.set(
      m.meterId,
      evaluateMeter(readingsByMeter.get(m.meterId) ?? [], ps, cfg, visitAt, m.evacuatedAtMs),
    );
  }

  const buildings = new Map<string, BuildingStatus>();
  for (const b of db.buildings.values()) {
    const members = b.meterIds.map((id) => evals.get(id)).filter((e): e is MeterEval => e !== undefined);
    const known = members.filter((e) => e.deltaL !== null);
    const minKnown = Math.max(3, Math.ceil(0.3 * members.length));
    // W strefie ewakuacji cisza całego budynku jest skutkiem ewakuacji, a nie braku wody.
    const noWater =
      !b.inEvacZone &&
      known.length >= minKnown &&
      known.every((e) => e.status !== "WYCIEK" && e.status !== "AKTYWNOSC" && e.deltaL! < cfg.activityMinL);
    if (noWater) {
      for (const e of known) {
        e.status = "BUDYNEK_BEZ_WODY";
        e.confidence = "WYSOKA";
        e.note = `cały budynek bez zużycia: prawdopodobnie brak wody w budynku, nie zgłaszamy CISZY`;
      }
    }
    buildings.set(b.buildingId, {
      buildingId: b.buildingId,
      label: b.label,
      status: noWater ? "BUDYNEK_BEZ_WODY" : "NORMALNY",
      inEvacZone: b.inEvacZone,
      counts: emptyCounts(),
    });
  }

  for (const ids of db.risers.values()) {
    const members = ids.map((id) => evals.get(id)).filter((e): e is MeterEval => e !== undefined);
    const known = members.filter((e) => e.status !== "BRAK_DANYCH" && e.status !== "CZEKA");
    if (known.length >= 2 && known.every((e) => e.status === "CISZA")) {
      for (const e of known) {
        e.confidence = "SREDNIA";
        e.note += "; cały pion bez zużycia (zakręcony zawór na pionie?)";
      }
    }
  }

  const meters = new Map<string, MeterStatus>();
  for (const m of db.meters.values()) {
    const e = evals.get(m.meterId)!;
    meters.set(m.meterId, toStatus(m, e, visits.get(m.meterId) ?? null));
    buildings.get(m.buildingId)!.counts[e.status]++;
  }
  return { meters, buildings };
}
