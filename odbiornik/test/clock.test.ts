import assert from "node:assert/strict";
import { test } from "node:test";
import { SimClock } from "../src/clock.js";

test("zegar: pauza eteru (speed 0) zatrzymuje czas, a nie ekstrapoluje ze starą prędkością", () => {
  let real = 1_000_000;
  const c = new SimClock(() => real);
  c.update("2026-12-06T10:00:00Z", 60);
  real += 1000;
  assert.equal(c.nowIso(), "2026-12-06T10:01:00Z");
  c.update("2026-12-06T07:55:00Z", 0);
  real += 5000;
  assert.equal(c.nowIso(), "2026-12-06T07:55:00Z");
  assert.equal(c.speed, 0);
  c.update("2026-12-06T07:55:00Z", 5);
  real += 2000;
  assert.equal(c.nowIso(), "2026-12-06T07:55:10Z");
});
