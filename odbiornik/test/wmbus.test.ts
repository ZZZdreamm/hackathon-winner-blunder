import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decodeFrame,
  decodeTypeF,
  decodeTypeG,
  encodeFrame,
  encodeTypeF,
  encodeTypeG,
  parseRecords,
} from "../src/wmbus.js";
import { DEMO_KEY, VECTOR_1, VECTOR_2 } from "./helpers.js";

const key = (): Buffer => DEMO_KEY;

test("koder daje dokładnie wektor testowy KONTRAKT §1.6", () => {
  const frame = encodeFrame(
    {
      meterId: "25120042",
      acc: 0x1c,
      totalL: 123456,
      midnightL: 123391,
      midnightDate: new Date("2026-12-05T00:00:00Z"),
      flowLph: 0,
      flags: 0,
      meterTime: new Date("2026-12-05T21:30:00Z"),
    },
    DEMO_KEY,
  );
  assert.equal(frame.toString("hex").toUpperCase(), VECTOR_1);
});

test("koder daje drugi wektor (wyciek)", () => {
  const frame = encodeFrame(
    {
      meterId: "25120043",
      acc: 0x2a,
      totalL: 88210,
      midnightL: 88210,
      midnightDate: new Date("2026-12-05T00:00:00Z"),
      flowLph: 12,
      flags: 0x01,
      meterTime: new Date("2026-12-05T21:30:00Z"),
    },
    DEMO_KEY,
  );
  assert.equal(frame.toString("hex").toUpperCase(), VECTOR_2);
});

test("dekoder odczytuje wektor 1", () => {
  const res = decodeFrame(VECTOR_1, key);
  assert.ok(res.ok);
  const f = res.frame;
  assert.equal(f.meterId, "25120042");
  assert.equal(f.manufacturer, "APA");
  assert.equal(f.version, 1);
  assert.equal(f.deviceType, 7);
  assert.equal(f.acc, 0x1c);
  assert.equal(f.securityMode, 5);
  assert.equal(f.encryptedBlocks, 3);
  assert.equal(f.meterTime, "2026-12-05T21:30:00Z");
  assert.equal(f.totalL, 123456);
  assert.equal(f.midnightL, 123391);
  assert.equal(f.midnightDate, "2026-12-05");
  assert.equal(f.flowLph, 0);
  assert.deepEqual(f.flags, []);
  assert.equal(f.lowBattery, false);
});

test("dekoder odczytuje wektor 2 z flagą WYCIEK", () => {
  const res = decodeFrame(VECTOR_2.toLowerCase(), key);
  assert.ok(res.ok);
  assert.equal(res.frame.meterId, "25120043");
  assert.equal(res.frame.flowLph, 12);
  assert.deepEqual(res.frame.flags, ["WYCIEK"]);
  assert.equal(res.frame.totalL, res.frame.midnightL);
});

test("zły klucz, brak klucza i uszkodzona ramka są odrzucane", () => {
  const wrong = decodeFrame(VECTOR_1, () => Buffer.alloc(16, 1));
  assert.equal(wrong.ok, false);
  assert.equal(!wrong.ok && wrong.reason, "zły klucz");
  assert.equal(!wrong.ok && wrong.header?.meterId, "25120042");

  const none = decodeFrame(VECTOR_1, () => undefined);
  assert.equal(!none.ok && none.reason, "brak klucza");

  assert.equal(decodeFrame(VECTOR_1.slice(0, -2), key).ok, false);
  assert.equal(decodeFrame("XYZ", key).ok, false);
  assert.equal(decodeFrame("", key).ok, false);
});

test("licznik bez historii: N = 2 bloki, parser idzie po rekordach", () => {
  const frame = encodeFrame(
    { meterId: "25120100", acc: 7, totalL: 5000, flowLph: 360, flags: 0x10, meterTime: new Date("2026-12-06T08:01:00Z"), status: 0x04 },
    DEMO_KEY,
  );
  const res = decodeFrame(frame, key);
  assert.ok(res.ok);
  assert.equal(res.frame.encryptedBlocks, 2);
  assert.equal(res.frame.totalL, 5000);
  assert.equal(res.frame.midnightL, null);
  assert.equal(res.frame.midnightDate, null);
  assert.equal(res.frame.flowLph, 360);
  assert.deepEqual(res.frame.flags, ["SUCHO"]);
  assert.equal(res.frame.lowBattery, true);
});

test("rekordy w innej kolejności i nieznane rekordy nie psują odczytu", () => {
  const plain = Buffer.from(
    "2F2F" + "023B0C00" + "0413E8030000" + "01FF2105" + "4413D0070000" + "02FD170100" + "2F2F2F",
    "hex",
  );
  const rec = parseRecords(plain);
  assert.equal(rec.flowLph, 12);
  assert.equal(rec.totalL, 1000);
  assert.equal(rec.midnightL, 2000);
  assert.equal(rec.flagsRaw, 1);
});

test("typy F i G w obie strony", () => {
  const d = new Date("2031-07-19T13:45:00Z");
  assert.equal(decodeTypeF(encodeTypeF(d)), "2031-07-19T13:45:00Z");
  assert.equal(decodeTypeG(encodeTypeG(d)), "2031-07-19");
});
