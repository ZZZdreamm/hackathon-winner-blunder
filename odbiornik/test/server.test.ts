import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import WebSocket from "ws";
import type { Receiver } from "../src/receiver.js";
import { createApiServer } from "../src/server.js";
import type { Server } from "node:http";
import { DEMO_KEY, FakeClock, makeReceiver } from "./helpers.js";
import { encodeFrame } from "../src/wmbus.js";

let rx: Receiver;
let server: Server;
let base: string;
const clock = new FakeClock(Date.parse("2026-12-06T08:00:00Z"));

before(async () => {
  rx = makeReceiver(clock);
  ({ server } = createApiServer(rx));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
  rx.close();
});

async function post(path: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`http://${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

function collect(ws: WebSocket): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  ws.on("message", (d) => out.push(JSON.parse(d.toString()) as Record<string, unknown>));
  return out;
}

const waitFor = async (pred: () => boolean, ms = 2000): Promise<void> => {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > ms) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 10));
  }
};

test("ws /ui: snapshot po połączeniu, potem zdarzenia", async () => {
  const ws = new WebSocket(`ws://${base}/ui`);
  const msgs = collect(ws);
  await waitFor(() => msgs.length >= 1);
  const snap = msgs[0]!;
  assert.equal(snap["type"], "snapshot");
  assert.equal((snap["meters"] as unknown[]).length, 480);
  assert.equal((snap["buildings"] as unknown[]).length, 6);
  assert.deepEqual(snap["crisis"], { active: false, area: null, startedAt: null, expiresAt: null });
  assert.deepEqual(snap["tasks"], []);

  const crisis = await post("/api/crisis", { area: "Osiedle Przykładowe", ttlHours: 72, pin: "1234" });
  assert.equal(crisis.status, 200);
  await waitFor(() => msgs.some((m) => m["type"] === "crisis"));
  assert.deepEqual(
    msgs.find((m) => m["type"] === "crisis"),
    { type: "crisis", active: true, area: "Osiedle Przykładowe", startedAt: "2026-12-06T08:00:00Z", expiresAt: "2026-12-09T08:00:00Z" },
  );

  rx.onPosition({ lat: 52.2201, lon: 21.0102 });
  await waitFor(() => msgs.some((m) => m["type"] === "pass"));
  // Północ 7.12 jest już po nakazie ewakuacji strefy (6.12 06:00), więc przyrost od niej dowodzi obecności.
  // Stan o północy sprzed nakazu nie wystarcza (zużycie mogło być przed wyjściem) — patrz analysis.test.ts.
  clock.set("2026-12-07T08:00:00Z");
  const frame = encodeFrame(
    { meterId: "25120042", acc: 1, totalL: 1000, midnightL: 990, midnightDate: new Date("2026-12-07T00:00:00Z"), flowLph: 0, meterTime: new Date(clock.ms) },
    DEMO_KEY,
  ).toString("hex");
  assert.equal(rx.ingestFrame(frame, -70, clock.nowIso()), "ok");
  rx.recompute();
  await waitFor(() => msgs.some((m) => m["type"] === "meterStatus" && m["meterId"] === "25120042"));
  const ms = msgs.find((m) => m["type"] === "meterStatus" && m["meterId"] === "25120042")!;
  assert.equal(ms["status"], "AKTYWNOSC");
  assert.equal(ms["buildingId"], "A");
  assert.equal(ms["apartment"], "5");
  assert.equal(ms["floor"], 1);
  assert.equal(ms["inEvacZone"], true);
  assert.equal(ms["deltaL"], 10);
  await waitFor(() => msgs.some((m) => m["type"] === "tasks"));
  const tasks = msgs.filter((m) => m["type"] === "tasks").at(-1)!["tasks"] as Record<string, unknown>[];
  assert.equal(tasks[0]!["reason"], "STREFA_AKTYWNOSC");
  assert.equal(tasks[0]!["taskId"], "T-0001");
  ws.close();
});

test("REST: błędy, CORS, sync, pass/start", async () => {
  assert.equal((await post("/api/crisis", { pin: "x" })).status, 403);
  assert.equal((await post("/api/crisis", "{nie json")).status, 400);
  assert.equal((await post("/api/nie-ma", {})).status, 404);
  assert.equal((await post("/api/vehicle/dispatch", {})).status, 409);

  const opt = await fetch(`http://${base}/api/sync`, { method: "OPTIONS" });
  assert.equal(opt.status, 204);
  assert.equal(opt.headers.get("access-control-allow-origin"), "*");

  const health = await fetch(`http://${base}/api/health`);
  assert.equal(((await health.json()) as { ok: boolean }).ok, true);

  assert.equal((await post("/api/sync", { cursor: 0 })).status, 400);
  const sync = await post("/api/sync", {
    deviceId: "EKIPA-2",
    cursor: 0,
    events: [
      { eventId: "7f6c1b1e-2c51-4a54-9d43-3b0f1c9a2e10", deviceId: "EKIPA-2", seq: 17, taskId: "T-0001", outcome: "KARETKA", note: "", deviceTime: "2026-12-06T10:21:40Z" },
    ],
  });
  assert.equal(sync.status, 200);
  assert.deepEqual(sync.json["accepted"], ["7f6c1b1e-2c51-4a54-9d43-3b0f1c9a2e10"]);
  const t = (sync.json["tasks"] as Record<string, unknown>[])[0]!;
  assert.equal(t["outcome"], "KARETKA");
  assert.equal(t["state"], "ZAMKNIETE");
  assert.equal(typeof sync.json["cursor"], "number");

  const pass = await post("/api/pass/start", {});
  assert.deepEqual(pass.json, { passId: 2, inPass: true });

  const snap = await fetch(`http://${base}/api/snapshot`);
  const body = (await snap.json()) as { type: string; passId: number; stats: { readings: number } };
  assert.equal(body.type, "snapshot");
  assert.equal(body.passId, 2);
  assert.equal(body.stats.readings, 1);
});
