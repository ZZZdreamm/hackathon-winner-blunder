import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { Receiver } from "../src/receiver.js";
import type { LatLon, Task } from "../src/types.js";
import { Osiedle, rng } from "../tools/sim/osiedle.js";
import { FakeClock, fixtureDb, fixtureMeters, makeReceiver, tmpJournalPath } from "./helpers.js";

const db = fixtureDb();
const INSIDE: LatLon = { lat: 52.2201, lon: 21.0102 };
const DEPOT = db.route!.depot;
const SEED = Number(process.env["SCENARIO_SEED"] ?? 42);

interface World {
  clock: FakeClock;
  osiedle: Osiedle;
  rx: Receiver;
  journalPath: string;
}

function setup(): World {
  const clock = new FakeClock(Date.parse("2026-12-06T07:55:00Z"));
  const journalPath = tmpJournalPath();
  return { clock, osiedle: new Osiedle(fixtureMeters(), clock.ms, SEED), rx: makeReceiver(clock, journalPath), journalPath };
}

function idle(w: World, untilIso: string): void {
  const t = Date.parse(untilIso);
  w.osiedle.advanceTo(t);
  w.clock.ms = t;
}

/** Przejazd przez osiedle: 6 min, każdy nadający licznik co 20 s, ok. 10% ramek ginie. */
function drive(w: World, startIso: string, seed: number): void {
  const random = rng(seed * 1000 + SEED);
  const start = Date.parse(startIso);
  idle(w, startIso);
  w.rx.onPosition(INSIDE);
  for (let t = start; t <= start + 6 * 60_000; t += 20_000) {
    w.osiedle.advanceTo(t);
    w.clock.ms = t;
    for (const id of w.osiedle.meters.keys()) {
      if (!w.osiedle.transmitting(id) || random() < 0.1) continue;
      const hex = w.osiedle.frame(id);
      assert.equal(w.rx.ingestFrame(hex, -80, w.clock.nowIso()), "ok");
      if (random() < 0.02) assert.equal(w.rx.ingestFrame(hex, -85, w.clock.nowIso()), "duplicate");
    }
  }
  w.clock.ms = start + 6 * 60_000 + 20_000;
  w.rx.onPosition(DEPOT);
  w.rx.recompute();
}

const status = (w: World, b: string, apt: string) => {
  const id = w.osiedle.findMeter(b, apt);
  return w.rx.meterStatuses().get(id)!;
};
const taskFor = (tasks: Task[], w: World, b: string, apt: string) =>
  tasks.filter((t) => t.meterId === w.osiedle.findMeter(b, apt));

let eventNo = 0;
const event = (deviceId: string, taskId: string, outcome: string, seq: number, deviceTime: string) => ({
  eventId: `ev-${++eventNo}-${deviceId}`,
  deviceId,
  seq,
  taskId,
  outcome,
  note: "",
  deviceTime,
});

test("scenariusz PLAN §5 od trybu kryzysowego do usunięcia danych", () => {
  const w = setup();

  assert.equal(w.rx.ingestFrame(w.osiedle.frame("25120042"), -80, w.clock.nowIso()), "locked", "bez trybu kryzysowego klucze są zablokowane");
  assert.equal(w.rx.startCrisis({ area: "Osiedle Przykładowe", pin: "0000" }).status, 403);
  idle(w, "2026-12-06T08:00:00Z");
  const crisis = w.rx.startCrisis({ area: "Osiedle Przykładowe", ttlHours: 72, pin: "1234" });
  assert.equal(crisis.status, 200);
  assert.deepEqual(crisis.body, {
    active: true,
    area: "Osiedle Przykładowe",
    startedAt: "2026-12-06T08:00:00Z",
    expiresAt: "2026-12-09T08:00:00Z",
  });

  // ---- przejazd 1 ----
  drive(w, "2026-12-06T08:00:00Z", 1);
  assert.equal(w.rx.passes.passId, 1);
  assert.equal(w.rx.passes.lastEnded, 1);
  assert.equal(status(w, "A", "5").meterId, "25120042");
  assert.equal(status(w, "A", "5").status, "CISZA", "A m. 5 ma rekord dobowy: od razu wiadomo, że cisza od północy");
  assert.equal(status(w, "C", "30").status, "CZEKA", "bez rekordu dobowego czeka na 2. przejazd");
  assert.equal(status(w, "E", "12").status, "CISZA");
  assert.equal(status(w, "D", "33").status, "BRAK_DANYCH");
  assert.equal(w.rx.buildingStatusMap().get("F")!.status, "BUDYNEK_BEZ_WODY");

  // ---- reżyser: „odkręć wodę: blok A, m. 5” ----
  idle(w, "2026-12-06T08:30:00Z");
  w.osiedle.setModel("25120042", "OSOBA_AKTYWNA");
  idle(w, "2026-12-06T10:00:00Z");

  // ---- przejazd 2 ----
  drive(w, "2026-12-06T10:00:00Z", 2);
  assert.equal(w.rx.passes.passId, 2);

  const a5 = status(w, "A", "5");
  assert.equal(a5.status, "AKTYWNOSC", "KTOŚ ZOSTAŁ w strefie");
  assert.equal(a5.inEvacZone, true);
  assert.deepEqual(a5.passes, [1, 2]);
  assert.equal(status(w, "B", "12").status, "AKTYWNOSC");
  assert.equal(status(w, "C", "30").status, "AKTYWNOSC");
  const leak = status(w, "B", "17");
  assert.equal(leak.status, "WYCIEK", "cieknąca spłuczka odsiana jako wyciek");
  const senior = status(w, "E", "12");
  assert.equal(senior.status, "CISZA");
  assert.equal(senior.confidence, "WYSOKA");
  assert.equal(senior.mops, "SAMOTNY_SENIOR");
  assert.ok(senior.silentH! >= 10);
  assert.equal(status(w, "D", "33").status, "BRAK_DANYCH");
  assert.equal(status(w, "F", "40").status, "BRAK_DANYCH");
  assert.equal(status(w, "D", "7").status, "AKTYWNOSC");
  assert.equal(w.rx.buildingStatusMap().get("F")!.status, "BUDYNEK_BEZ_WODY");
  assert.equal(status(w, "F", "1").status, "BUDYNEK_BEZ_WODY", "brak wody w budynku nie daje 80 alarmów CISZY");
  for (const b of ["A", "B", "C", "D", "E"]) assert.equal(w.rx.buildingStatusMap().get(b)!.status, "NORMALNY", b);

  const zoneActive = [...w.rx.meterStatuses().values()].filter((s) => s.inEvacZone && s.status === "AKTYWNOSC");
  assert.equal(zoneActive.length, 3, "3 mieszkania w strefie z przyrostem");

  let tasks = w.rx.taskList();
  const summary = tasks.map((t) => `P${t.priority} ${t.reason} ${t.buildingId}${t.apartment}`);
  assert.deepEqual(
    new Set(summary),
    new Set([
      "P1 MOPS_CISZA E12",
      "P1 STREFA_AKTYWNOSC A5",
      "P1 STREFA_AKTYWNOSC B12",
      "P1 STREFA_AKTYWNOSC C30",
      "P2 MOPS_BRAK_DANYCH F40",
      "P3 WYCIEK B17",
    ]),
  );
  assert.equal(summary.length, 6);
  assert.equal(tasks[0]!.reason, "MOPS_CISZA", "na górze kolejki osoba z listy MOPS");
  assert.deepEqual(new Set(tasks.slice(1, 4).map((t) => `${t.buildingId}${t.apartment}`)), new Set(["A5", "B12", "C30"]));
  assert.equal(tasks[4]!.reason, "MOPS_BRAK_DANYCH");
  assert.equal(tasks[5]!.reason, "WYCIEK");
  assert.ok(tasks.every((t) => t.state === "OTWARTE" && t.outcome === null));

  // ---- 10:15–10:20: ekipy ----
  idle(w, "2026-12-06T10:20:00Z");
  const taskA5 = taskFor(tasks, w, "A", "5")[0]!;
  const taskE12 = taskFor(tasks, w, "E", "12")[0]!;
  const taskB12 = taskFor(tasks, w, "B", "12")[0]!;

  const first = w.rx.sync({ deviceId: "EKIPA-1", cursor: 0, events: [] });
  const firstBody = first.body as { cursor: number; tasks: Task[]; events: unknown[] };
  assert.equal(firstBody.tasks.length, 6);
  assert.equal(firstBody.events.length, 0);

  const e1 = event("EKIPA-1", taskA5.taskId, "POMOC", 1, "2026-12-06T10:16:00Z");
  const e2 = event("EKIPA-1", taskE12.taskId, "NIKOGO", 2, "2026-12-06T10:22:00Z");
  const e3 = event("EKIPA-2", taskE12.taskId, "KARETKA", 1, "2026-12-06T10:21:40Z");
  const e4 = event("EKIPA-2", taskB12.taskId, "NIKOGO", 2, "2026-12-06T10:18:00Z");

  const s1 = w.rx.sync({ deviceId: "EKIPA-1", cursor: firstBody.cursor, events: [e1, e2, { eventId: "zly", outcome: "X" }] });
  const s1Body = s1.body as { cursor: number; accepted: string[]; rejected: unknown[]; tasks: Task[]; events: unknown[] };
  assert.deepEqual(s1Body.accepted, [e1.eventId, e2.eventId]);
  assert.equal(s1Body.rejected.length, 1);
  assert.equal(s1Body.events.length, 2);
  assert.deepEqual(new Set(s1Body.tasks.map((t) => t.taskId)), new Set([taskA5.taskId, taskE12.taskId]));

  // EKIPA-2 była offline i wysyła później; ponawia też to samo (idempotencja).
  const s2 = w.rx.sync({ deviceId: "EKIPA-2", cursor: firstBody.cursor, events: [e3, e4] });
  const s2Again = w.rx.sync({ deviceId: "EKIPA-2", cursor: firstBody.cursor, events: [e3, e4] });
  assert.deepEqual((s2Again.body as { accepted: string[] }).accepted, [e3.eventId, e4.eventId]);
  assert.equal((s2.body as { events: unknown[] }).events.length, 4, "EKIPA-2 dostaje też zdarzenia EKIPY-1");
  assert.equal(w.rx.tasks.eventCount, 4, "duplikaty nie są dopisywane");
  const s3 = w.rx.sync({ deviceId: "EKIPA-1", cursor: s1Body.cursor, events: [] });
  assert.equal((s3.body as { events: unknown[] }).events.length, 2, "tylko zmiany od kursora");

  tasks = w.rx.taskList();
  const conflict = tasks.find((t) => t.taskId === taskE12.taskId)!;
  assert.equal(conflict.state, "KONFLIKT");
  assert.equal(conflict.outcome, "KARETKA", "wygrywa ważniejsze zgłoszenie");
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.history.length, 2, "oba zgłoszenia zostają w historii");
  assert.equal(tasks.find((t) => t.taskId === taskA5.taskId)!.outcome, "POMOC");
  assert.equal(tasks[0]!.taskId, taskE12.taskId, "konflikt zostaje na górze listy sztabu");

  // A m. 5 zabrany przez ekipę
  w.osiedle.setModel("25120042", "PUSTE");

  // ---- przejazd 3 ----
  idle(w, "2026-12-06T12:00:00Z");
  drive(w, "2026-12-06T12:00:00Z", 3);
  assert.equal(w.rx.passes.passId, 3);
  tasks = w.rx.taskList();
  assert.equal(taskFor(tasks, w, "A", "5").length, 1, "zabrany: brak nowego zadania dla A m. 5");
  const a5after = status(w, "A", "5");
  assert.notEqual(a5after.status, "AKTYWNOSC", "zużycie sprzed wizyty nie zapala znowu czerwonej kropki");
  assert.equal(a5after.deltaL, 0);
  assert.deepEqual(a5after.visit, { taskId: taskA5.taskId, outcome: "POMOC", closedAt: "2026-12-06T10:20:00Z" });
  assert.equal(status(w, "E", "12").visit?.outcome, undefined, "zadanie w konflikcie nie jest zamkniętą wizytą");
  const reopened = taskFor(tasks, w, "B", "12").find((t) => t.reason === "AKTYWNOSC_PO_WIZYCIE");
  assert.ok(reopened, "NIKOGO, a potem aktywność → nowe zadanie");
  assert.equal(reopened.parentTaskId, taskB12.taskId);
  assert.equal(reopened.priority, 1);
  assert.equal(tasks.length, 7);

  // ---- restart procesu nie gubi danych ----
  const before = {
    statuses: JSON.stringify([...w.rx.meterStatuses().values()]),
    tasks: JSON.stringify(w.rx.taskList()),
    readings: w.rx.stats.readings,
    passes: [w.rx.passes.passId, w.rx.passes.lastEnded],
    crisis: w.rx.crisisState(),
  };
  w.rx.close();
  const rx2 = makeReceiver(w.clock, w.journalPath);
  assert.equal(rx2.stats.readings, before.readings);
  assert.deepEqual([rx2.passes.passId, rx2.passes.lastEnded], before.passes);
  assert.equal(JSON.stringify([...rx2.meterStatuses().values()]), before.statuses);
  assert.equal(JSON.stringify(rx2.taskList()), before.tasks);
  assert.deepEqual(rx2.crisisState(), before.crisis);
  const resync = rx2.sync({ deviceId: "EKIPA-1", cursor: s1Body.cursor, events: [e1] });
  assert.deepEqual((resync.body as { accepted: string[] }).accepted, [e1.eventId]);
  assert.equal(rx2.tasks.eventCount, 4, "po restarcie idempotencja dalej działa");

  // ---- koniec kryzysu, usunięcie danych ----
  assert.equal(rx2.endCrisis({ pin: "zly" }).status, 403);
  const end = rx2.endCrisis({ pin: "1234", purge: true });
  assert.equal(end.status, 200);
  const endBody = end.body as { purged: boolean; reportPath: string; report: Record<string, unknown> };
  assert.equal(endBody.purged, true);
  assert.equal(readFileSync(w.journalPath, "utf8"), "", "dziennik odczytów skasowany");
  assert.ok(existsSync(endBody.reportPath));
  assert.equal(readdirSync(join(dirname(w.journalPath), "raporty")).length, 1);
  const reportText = readFileSync(endBody.reportPath, "utf8");
  assert.ok(!/apartment|meterId|2512\d{4}/.test(reportText), "raport bez numerów lokali i liczników");
  const report = JSON.parse(reportText) as { passes: number; tasks: { total: number; conflicts: number } };
  assert.equal(report.passes, 3);
  assert.equal(report.tasks.total, 7);
  assert.equal(report.tasks.conflicts, 1);
  assert.equal(rx2.taskList().length, 0);
  assert.ok([...rx2.meterStatuses().values()].every((s) => s.status === "BRAK_DANYCH"));
  assert.equal(rx2.crisisState().active, false);
  assert.equal(rx2.ingestFrame(w.osiedle.frame("25120042"), -80, w.clock.nowIso()), "locked");
  rx2.close();
});

test("tryb kryzysowy wygasa sam po ttlHours", () => {
  const w = setup();
  w.rx.startCrisis({ area: "X", ttlHours: 1, pin: "1234" });
  assert.equal(w.rx.crisisActive(), true);
  const messages: unknown[] = [];
  w.rx.on("ui", (m) => messages.push(m));
  w.clock.ms += 3_600_000;
  w.rx.tick();
  assert.equal(w.rx.crisisActive(), false);
  assert.deepEqual(messages, [{ type: "crisis", active: false, area: "X", startedAt: "2026-12-06T07:55:00Z", expiresAt: "2026-12-06T08:55:00Z" }]);
  assert.equal(w.rx.ingestFrame(w.osiedle.frame("25120042"), -80, w.clock.nowIso()), "locked");
  w.rx.close();
});

test("ręczny przejazd i stdin z wmbusmeters", () => {
  const w = setup();
  w.rx.startCrisis({ pin: "1234" });
  const r = w.rx.startPassManually();
  assert.deepEqual(r.body, { passId: 1, inPass: true });
  w.rx.onPosition(DEPOT);
  assert.equal(w.rx.passes.inPass, true, "ręczny przejazd nie kończy się, dopóki wóz nie wjedzie i nie wyjedzie");
  assert.equal(
    w.rx.ingestLine(JSON.stringify({ id: "25120042", total_m3: 123.456, timestamp: "2026-12-06T07:56:00Z", access_counter: 3 })),
    "ok",
  );
  assert.equal(w.rx.ingestLine(JSON.stringify({ id: "99999999", total_m3: 1 })), "unknown");
  assert.equal(w.rx.ingestLine(`telegram=|${w.osiedle.frame("25120043")}|+12`), "ok");
  assert.equal(w.rx.ingestLine(w.osiedle.frame("25120044")), "ok");
  assert.equal(w.rx.ingestLine("cokolwiek innego"), "ignored");
  const rs = w.rx.readingsOf("25120042");
  assert.equal(rs.length, 1);
  assert.equal(rs[0]!.source, "wmbusmeters");
  assert.equal(rs[0]!.passId, 1);
  assert.equal(rs[0]!.totalL, 123456);
  w.rx.startPassManually();
  assert.equal(w.rx.passes.passId, 2);
  assert.equal(w.rx.passes.lastEnded, 1);
  w.rx.close();
});
