import assert from "node:assert/strict";
import { test } from "node:test";
import { crossesSchedule, parseSchedule, SimulatedGps } from "../src/gps.js";
import { PassTracker } from "../src/passes.js";
import type { PassLine } from "../src/types.js";
import { fixtureDb } from "./helpers.js";

const db = fixtureDb();
const T = (iso: string): number => Date.parse(iso);

test("harmonogram przejazdów", () => {
  const s = parseSchedule("10:00, 08:00,12:00");
  assert.deepEqual(s, [480, 600, 720]);
  assert.equal(crossesSchedule(T("2026-12-06T07:59:00Z"), T("2026-12-06T08:00:00Z"), s), true);
  assert.equal(crossesSchedule(T("2026-12-06T08:00:00Z"), T("2026-12-06T08:01:00Z"), s), false);
  assert.equal(crossesSchedule(T("2026-12-06T08:30:00Z"), T("2026-12-06T07:00:00Z"), s), false, "cofnięcie zegara");
  assert.equal(crossesSchedule(T("2026-12-06T23:00:00Z"), T("2026-12-07T08:30:00Z"), s), true, "przez północ");
  assert.throws(() => parseSchedule("8"));
});

test("wóz rusza o godzinie z harmonogramu, a przejazd 1/2/3 rozpoznaje się sam", () => {
  const gps = new SimulatedGps(db.route!, parseSchedule("08:00,10:00,12:00"), 20);
  const passes = new PassTracker([...db.buildings.values()].map((b) => b.center), 350);
  const lines: PassLine[] = [];
  let sim = T("2026-12-06T07:58:00Z");
  let real = 0;
  const speed = 5;
  const step = (): void => {
    const pos = gps.tick(sim, real, 1);
    lines.push(...passes.onPosition(pos, new Date(sim).toISOString()));
  };
  step();
  assert.equal(passes.isInArea(gps.position), false, "baza jest poza zasięgiem");

  for (const until of ["2026-12-06T09:59:00Z", "2026-12-06T11:59:00Z", "2026-12-06T13:00:00Z"]) {
    while (sim < T(until)) {
      real += 250;
      sim += 250 * (gps.onTrip ? speed : 600);
      step();
    }
  }
  assert.deepEqual(
    lines.map((l) => `${l.passId}:${l.event}`),
    ["1:start", "1:end", "2:start", "2:end", "3:start", "3:end"],
  );
  const durations = [0, 2, 4].map((i) => (Date.parse(lines[i + 1]!.simTime) - Date.parse(lines[i]!.simTime)) / 60_000);
  for (const d of durations) assert.ok(d > 2 && d < 15, `przejazd trwa ${d} min symulacji`);
});

test("przy zegarze ×600 wóz nie przeskakuje osiedla", () => {
  const gps = new SimulatedGps(db.route!, [], 20);
  gps.dispatch();
  gps.tick(0, 0, 1);
  let real = 0;
  let sim = 0;
  const positions = [];
  while (gps.onTrip && real < 600_000) {
    real += 250;
    sim += 250 * 600;
    positions.push(gps.tick(sim, real, 1));
  }
  const tripRealS = real / 1000;
  const expected = gps.lengthM / (20 / 3.6) / 20;
  assert.ok(Math.abs(tripRealS - expected) < 2, `${tripRealS} s ≈ ${expected} s`);
});
