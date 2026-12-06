import { createInterface } from "node:readline";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_ANALYSIS } from "./analysis.js";
import { SimClock } from "./clock.js";
import { loadDatabase } from "./db.js";
import { EtherClient } from "./eter.js";
import { distanceM } from "./geo.js";
import { dailySchedule, parseSchedule, routeSchedule, SimulatedGps } from "./gps.js";
import { Journal } from "./journal.js";
import { Receiver } from "./receiver.js";
import { createApiServer } from "./server.js";
import type { LatLon } from "./types.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const env = process.env;

const { values: args } = parseArgs({
  options: {
    eter: { type: "string", default: env["ETER_URL"] ?? "ws://localhost:8080/air" },
    stdin: { type: "boolean", default: false },
    port: { type: "string", default: env["PORT"] ?? "3000" },
    data: { type: "string", default: env["DATA_DIR"] ?? resolve(root, "..", "data") },
    journal: { type: "string", default: env["JOURNAL"] ?? resolve(root, "data", "dziennik.ndjson") },
    gps: { type: "string", default: env["GPS"] ?? "sim" },
    "rx-id": { type: "string", default: env["RX_ID"] ?? "WOZ-01" },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (args.help) {
  console.log(`odbiornik HeartBeat Waterdown

  --eter <url|none>  eter symulatora (domyślnie ws://localhost:8080/air)
  --stdin            czytaj linie z wmbusmeters (JSON, telegram=|HEX| albo hex) ze stdin
  --port <n>         port API i ws://:port/ui (domyślnie 3000)
  --data <dir>       katalog z meters.json, *.geojson (domyślnie ../data)
  --journal <plik>   dziennik NDJSON (domyślnie odbiornik/data/dziennik.ndjson)
  --gps <sim|none>   symulowany GPS po trasa.geojson albo brak (przejazdy ręcznie)
  --rx-id <id>       identyfikator odbiornika w eterze

Zmienne: CRISIS_PIN (1234), SILENCE_HOURS (6), PASS_SCHEDULE (nadpisuje harmonogram z trasa.geojson, np. "08:00,10:00"),
PASS_RADIUS_M (350), GPS_MAX_SPEEDUP (100)`);
  process.exit(0);
}

const num = (name: string, def: number): number => {
  const v = Number(env[name] ?? def);
  if (!Number.isFinite(v) || v <= 0) throw new Error(`${name} musi być liczbą dodatnią`);
  return v;
};

const dataDir = resolve(args.data);
const db = loadDatabase(dataDir);
const clock = new SimClock();
const journal = new Journal(resolve(args.journal));
const rx = new Receiver({
  db,
  journal,
  clock,
  analysis: { ...DEFAULT_ANALYSIS, silenceH: num("SILENCE_HOURS", DEFAULT_ANALYSIS.silenceH) },
  crisisPin: env["CRISIS_PIN"] ?? "1234",
  passRadiusM: num("PASS_RADIUS_M", 350),
  reportDir: resolve(dirname(resolve(args.journal)), "raporty"),
  recomputeDelayMs: 300,
});

console.log(
  `[odbiornik] baza: ${db.meters.size} liczników, ${db.buildings.size} budynków z ${dataDir}; ` +
    `dziennik: ${journal.path} (${rx.stats.readings} odczytów, przejazd ${rx.passes.passId})`,
);
if (rx.stats.corruptJournalLines) console.warn(`[odbiornik] pominięto ${rx.stats.corruptJournalLines} uszkodzonych linii dziennika`);

let ether: EtherClient | null = null;
if (args.eter !== "none") {
  ether = new EtherClient(args.eter, args["rx-id"], {
    onClock: (simTime, speed) => clock.update(simTime, speed),
    onFrame: (hex, rssi, simTime) => rx.ingestFrame(hex, rssi, simTime, "eter"),
  });
  ether.start();
}

let gps: SimulatedGps | null = null;
if (args.gps === "sim") {
  if (!db.route) {
    console.warn("[gps] brak trasa.geojson: symulowany GPS wyłączony, przejazdy przez POST /api/pass/start");
  } else {
    // Domyślnie ten sam harmonogram co osiedle (trasa.geojson); PASS_SCHEDULE tylko jako ręczne nadpisanie.
    const schedule = env["PASS_SCHEDULE"]
      ? dailySchedule(parseSchedule(env["PASS_SCHEDULE"]))
      : routeSchedule(db.route.scheduleMs, db.route.repeatEveryMin);
    gps = new SimulatedGps(db.route, schedule, num("GPS_MAX_SPEEDUP", 100));
    console.log(`[gps] trasa „${db.route.name}”, ${Math.round(gps.lengthM)} m z dojazdem, ${db.route.speedKmh} km/h`);
    console.log(`[gps] przejazdy: ${schedule.description}`);
  }
}

if (args.stdin) {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => rx.ingestLine(line));
  rl.on("close", () => console.log("[stdin] koniec wejścia"));
}

const { server } = createApiServer(rx, {
  dispatchVehicle: () => {
    if (!gps) return { status: 409, body: { error: "brak symulowanego GPS" } };
    return gps.dispatch()
      ? { status: 200, body: { dispatched: true } }
      : { status: 409, body: { error: "wóz jest już w trasie" } };
  },
});
const port = Number(args.port);
server.listen(port, () => console.log(`[api] http://0.0.0.0:${port}  (UI: ws://<host>:${port}/ui)`));

let lastSentPos: LatLon | null = null;
let lastPosSentAt = 0;
let lastVehicleUiAt = 0;
let lastVehicleKey = "";
const gpsTimer = setInterval(() => {
  const now = Date.now();
  if (gps) {
    const pos = gps.tick(clock.nowMs(), now, clock.epoch);
    rx.onPosition(pos);
    const moved = !lastSentPos || distanceM(lastSentPos, pos) > 1;
    if (ether && (moved || now - lastPosSentAt >= 1000)) {
      ether.sendPos(pos);
      lastSentPos = pos;
      lastPosSentAt = now;
    }
  }
  const v = rx.vehicleState();
  if (v) {
    const key = `${v.lat.toFixed(6)},${v.lon.toFixed(6)},${v.passId},${v.inPass}`;
    if (key !== lastVehicleKey || now - lastVehicleUiAt >= 1000) {
      rx.emitUi({ type: "vehicle", ...v });
      lastVehicleKey = key;
      lastVehicleUiAt = now;
    }
  }
}, 250);

const tickTimer = setInterval(() => rx.tick(), 1000);

const shutdown = (): void => {
  clearInterval(gpsTimer);
  clearInterval(tickTimer);
  ether?.stop();
  server.close();
  rx.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
