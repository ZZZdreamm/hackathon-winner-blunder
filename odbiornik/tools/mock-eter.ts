/**
 * Makieta eteru (KONTRAKT §2) do pracy nad odbiornikiem bez komputera A. Docelowy eter i panel
 * reżysera robi osoba A; tu jest tylko tyle, ile trzeba do testu B: zegar, zasięg 150 m,
 * prawdopodobieństwo odbioru, RSSI i okna nadawania (bez kolizji).
 *
 * Sterowanie: POST http://localhost:8080/ctl
 *   {"speed":600} · {"jumpTo":"2026-12-06T09:58:00Z"} · {"model":{"buildingId":"A","apartment":"5","model":"OSOBA_AKTYWNA"}}
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { WebSocketServer, WebSocket } from "ws";
import { loadDatabase, type MeterConfig } from "../src/db.js";
import { distanceM } from "../src/geo.js";
import type { LatLon } from "../src/types.js";
import { Osiedle, rng } from "./sim/osiedle.js";
import type { ModelName } from "./sim/scenario.js";

const { values: args } = parseArgs({
  options: {
    data: { type: "string", default: "test/fixtures/data" },
    port: { type: "string", default: "8080" },
    start: { type: "string", default: "2026-12-06T07:58:00Z" },
    speed: { type: "string", default: "5" },
    seed: { type: "string", default: "42" },
  },
});

const dataDir = resolve(args.data);
const db = loadDatabase(dataDir);
const configs = (JSON.parse(readFileSync(join(dataDir, "meters.json"), "utf8")) as { meters: MeterConfig[] }).meters;
let simMs = Date.parse(args.start);
let speed = Number(args.speed);
const osiedle = new Osiedle(configs, simMs, Number(args.seed));
const random = rng(Number(args.seed) + 1);

const receivers = new Map<WebSocket, LatLon | null>();
const nextTx = new Map<string, number>();
const t0 = Date.now();
for (const id of osiedle.meters.keys()) nextTx.set(id, t0 + random() * 3000);

/** Zasięg licznika w zabudowie (KONTRAKT §2.3). */
const RANGE_M = 150;
const iso = (ms: number): string => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(/\.000Z$/, "Z");
const sendAll = (msg: unknown): void => {
  const data = JSON.stringify(msg);
  for (const ws of receivers.keys()) if (ws.readyState === WebSocket.OPEN) ws.send(data);
};
const clockMsg = (): unknown => ({ type: "clock", simTime: iso(simMs), speed });

const server = createServer((req, res) => {
  if (req.url !== "/ctl") {
    res.writeHead(404).end();
    return;
  }
  let body = "";
  req.on("data", (c: Buffer) => (body += c.toString()));
  req.on("end", () => {
    try {
      const cmd = body ? (JSON.parse(body) as Record<string, unknown>) : {};
      if (typeof cmd["speed"] === "number" && cmd["speed"] > 0) speed = cmd["speed"];
      if (typeof cmd["jumpTo"] === "string") {
        const t = Date.parse(cmd["jumpTo"]);
        if (t > simMs) {
          osiedle.advanceTo(t);
          simMs = t;
        }
      }
      const model = cmd["model"] as { buildingId: string; apartment: string; model: ModelName } | undefined;
      if (model) osiedle.setModel(osiedle.findMeter(model.buildingId, String(model.apartment)), model.model);
      sendAll(clockMsg());
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ simTime: iso(simMs), speed }));
    } catch (err) {
      res.writeHead(400).end(JSON.stringify({ error: (err as Error).message }));
    }
  });
});

const wss = new WebSocketServer({ server, path: "/air" });
wss.on("connection", (ws) => {
  receivers.set(ws, null);
  ws.send(JSON.stringify(clockMsg()));
  ws.on("message", (data) => {
    try {
      const msg = JSON.parse(data.toString()) as Record<string, unknown>;
      if (msg["type"] === "pos" && typeof msg["lat"] === "number" && typeof msg["lon"] === "number") {
        receivers.set(ws, { lat: msg["lat"], lon: msg["lon"] });
      }
    } catch {
      /* ignorujemy śmieci */
    }
  });
  ws.on("close", () => receivers.delete(ws));
});

let lastReal = Date.now();
let lastClock = 0;
setInterval(() => {
  const now = Date.now();
  simMs += (now - lastReal) * speed;
  lastReal = now;
  osiedle.advanceTo(simMs);
  if (now - lastClock >= 1000) {
    sendAll(clockMsg());
    lastClock = now;
  }
  for (const [id, due] of nextTx) {
    if (now < due) continue;
    nextTx.set(id, due + 2000 + random() * 2000);
    if (!osiedle.transmitting(id, simMs)) continue;
    const meter = osiedle.meters.get(id)!;
    const center = db.buildings.get(meter.cfg.buildingId)?.center;
    if (!center) continue;
    let hex: string | null = null;
    for (const [ws, pos] of receivers) {
      if (!pos || ws.readyState !== WebSocket.OPEN) continue;
      const d = distanceM(center, pos);
      if (d > RANGE_M || random() > 0.95 - 0.6 * (d / RANGE_M) ** 2) continue;
      hex ??= osiedle.frame(id);
      ws.send(
        JSON.stringify({ type: "frame", simTime: iso(simMs), rssi: Math.round(-40 - 25 * Math.log10(Math.max(d, 1))), mode: "T1", hex }),
      );
    }
  }
}, 100);

server.listen(Number(args.port), () =>
  console.log(`[makieta eteru] ws://localhost:${args.port}/air, ${osiedle.meters.size} liczników, start ${iso(simMs)} ×${speed}`),
);
