import type { DecodedFrame } from "./wmbus.js";
import type { Flag, LatLon, Reading, ReadingSource } from "./types.js";

export interface RxContext {
  rxTime: string;
  rssi: number | null;
  passId: number;
  pos: LatLon | null;
  source: ReadingSource;
}

/** Jedyne miejsce, w którym powstaje Reading: oba źródła dają obiekty o tych samych polach i kolejności. */
function makeReading(
  fields: Omit<Reading, "kind" | "rxTime" | "rssi" | "passId" | "pos" | "source">,
  ctx: RxContext,
): Reading {
  return {
    kind: "reading",
    meterId: fields.meterId,
    rxTime: ctx.rxTime,
    meterTime: fields.meterTime,
    totalL: fields.totalL,
    midnightL: fields.midnightL,
    midnightDate: fields.midnightDate,
    flowLph: fields.flowLph,
    flags: fields.flags,
    lowBattery: fields.lowBattery,
    rssi: ctx.rssi,
    acc: fields.acc,
    passId: ctx.passId,
    pos: ctx.pos ? { lat: ctx.pos.lat, lon: ctx.pos.lon } : null,
    source: ctx.source,
  };
}

export function readingFromFrame(f: DecodedFrame, ctx: RxContext): Reading | null {
  if (f.totalL === null) return null;
  return makeReading(
    {
      meterId: f.meterId,
      meterTime: f.meterTime,
      totalL: f.totalL,
      midnightL: f.midnightL,
      midnightDate: f.midnightL === null ? null : f.midnightDate,
      flowLph: f.flowLph,
      flags: f.flags,
      lowBattery: f.lowBattery,
      acc: f.acc,
    },
    ctx,
  );
}

const STATUS_FLAGS: [RegExp, Flag][] = [
  [/LEAK/i, "WYCIEK"],
  [/BURST/i, "PEKNIECIE"],
  [/DRY/i, "SUCHO"],
  [/REVERSE|BACKFLOW/i, "PRZEPLYW_WSTECZNY"],
  [/MAGNET|TAMPER/i, "MAGNES"],
];

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const litres = (m3: unknown): number | null => {
  const v = num(m3);
  return v === null ? null : Math.round(v * 1_000_000) / 1000;
};

/** "2026-12-05 21:30", "2026-12-05T21:30:00Z" itp. → ISO w UTC. */
export function normalizeTime(v: unknown): string | null {
  if (typeof v !== "string" || v.trim() === "") return null;
  let s = v.trim().replace(" ", "T");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) s += ":00";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) s += "Z";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().replace(/\.000Z$/, "Z");
}

/**
 * Linia JSON z `wmbusmeters --format=json` (KONTRAKT §3, mapowanie). Zwraca null dla linii,
 * które nie są odczytem licznika.
 */
export function readingFromWmbusmeters(
  json: Record<string, unknown>,
  ctx: Omit<RxContext, "rxTime" | "rssi" | "source">,
  fallbackTime: string,
): Reading | null {
  const id = json["id"];
  const meterId = typeof id === "string" ? id : typeof id === "number" ? String(id).padStart(8, "0") : null;
  const totalL = litres(json["total_m3"]);
  if (!meterId || totalL === null) return null;

  const statusText = [json["current_status"], json["status"], json["error_flags"]]
    .filter((s): s is string => typeof s === "string")
    .join(" ");
  const flags = STATUS_FLAGS.filter(([re]) => re.test(statusText)).map(([, f]) => f);
  const flowM3h = json["flow_m3h"] ?? json["volume_flow_m3h"];
  const midnightL = litres(json["target_m3"]);
  const targetDate = normalizeTime(json["target_date"] ?? json["target_datetime"])?.slice(0, 10) ?? null;

  return makeReading(
    {
      meterId,
      meterTime: normalizeTime(json["meter_datetime"] ?? json["meter_date_time"]),
      totalL,
      midnightL,
      midnightDate: midnightL === null ? null : targetDate,
      flowLph: litres(flowM3h),
      flags,
      lowBattery: /LOW_BATTERY|BATTERY_LOW/i.test(statusText),
      acc: num(json["access_counter"]),
    },
    {
      ...ctx,
      rxTime: normalizeTime(json["timestamp"]) ?? fallbackTime,
      rssi: num(json["rssi_dbm"]),
      source: "wmbusmeters",
    },
  );
}
