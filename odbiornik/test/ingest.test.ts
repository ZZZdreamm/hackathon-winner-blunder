import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeTime, readingFromFrame, readingFromWmbusmeters } from "../src/ingest.js";
import { decodeFrame } from "../src/wmbus.js";
import { DEMO_KEY, VECTOR_1, VECTOR_2 } from "./helpers.js";

const ctx = { passId: 2, pos: { lat: 52.2201, lon: 21.0102 } };

test("eter i wmbusmeters dają identyczny Reading (poza polem source)", () => {
  const res = decodeFrame(VECTOR_1, () => DEMO_KEY);
  assert.ok(res.ok);
  const fromEther = readingFromFrame(res.frame, { ...ctx, rxTime: "2026-12-05T21:30:05Z", rssi: -87, source: "eter" });

  const fromWmbus = readingFromWmbusmeters(
    {
      media: "water",
      meter: "apatorna1",
      name: "A5",
      id: "25120042",
      total_m3: 123.456,
      target_m3: 123.391,
      target_date: "2026-12-05",
      flow_m3h: 0,
      current_status: "OK",
      meter_datetime: "2026-12-05 21:30",
      access_counter: 28,
      rssi_dbm: -87,
      timestamp: "2026-12-05T21:30:05Z",
    },
    ctx,
    "2000-01-01T00:00:00Z",
  );

  assert.ok(fromEther && fromWmbus);
  assert.deepEqual(Object.keys(fromWmbus), Object.keys(fromEther));
  assert.deepEqual({ ...fromWmbus, source: "eter" }, fromEther);
  assert.equal(fromWmbus.source, "wmbusmeters");
  assert.deepEqual(fromEther, {
    kind: "reading",
    meterId: "25120042",
    rxTime: "2026-12-05T21:30:05Z",
    meterTime: "2026-12-05T21:30:00Z",
    totalL: 123456,
    midnightL: 123391,
    midnightDate: "2026-12-05",
    flowLph: 0,
    flags: [],
    lowBattery: false,
    rssi: -87,
    acc: 28,
    passId: 2,
    pos: { lat: 52.2201, lon: 21.0102 },
    source: "eter",
  });
});

test("flagi wmbusmeters mapują się na nazwy projektu", () => {
  const r = readingFromWmbusmeters(
    { id: "25120043", total_m3: 88.21, current_status: "LEAK BURST DRY", timestamp: "2026-12-06T10:00:00Z" },
    ctx,
    "x",
  );
  assert.deepEqual(r?.flags, ["WYCIEK", "PEKNIECIE", "SUCHO"]);
  assert.equal(r?.midnightL, null);
  assert.equal(r?.flowLph, null);
  assert.equal(r?.acc, null);
  assert.equal(r?.rssi, null);
});

test("ramka wycieku przez eter ma flagę i przepływ", () => {
  const res = decodeFrame(VECTOR_2, () => DEMO_KEY);
  assert.ok(res.ok);
  const r = readingFromFrame(res.frame, { ...ctx, rxTime: "2026-12-06T10:00:00Z", rssi: null, source: "eter" });
  assert.deepEqual(r?.flags, ["WYCIEK"]);
  assert.equal(r?.flowLph, 12);
});

test("linie, które nie są odczytem, są pomijane", () => {
  assert.equal(readingFromWmbusmeters({ id: "1" }, ctx, "x"), null);
  assert.equal(readingFromWmbusmeters({ total_m3: 1 }, ctx, "x"), null);
});

test("normalizacja czasu", () => {
  assert.equal(normalizeTime("2026-12-05 21:30"), "2026-12-05T21:30:00Z");
  assert.equal(normalizeTime("2026-12-05T21:30:07Z"), "2026-12-05T21:30:07Z");
  assert.equal(normalizeTime("bzdura"), null);
  assert.equal(normalizeTime(undefined), null);
});
