import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_ANALYSIS } from "../src/analysis.js";
import { loadDatabase, type Database, type MeterConfig } from "../src/db.js";
import { Journal } from "../src/journal.js";
import { Receiver } from "../src/receiver.js";
import type { Reading } from "../src/types.js";

export const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), "fixtures", "data");
export const DEMO_KEY = Buffer.from("0123456789ABCDEF0123456789ABCDEF", "hex");
export const VECTOR_1 =
  "3E4401064200122501077A1C0030055174DEE23D7C990841EC2AFFA4C1DD241D425BF571FDD6803AA84C14EC02F4B87203899C8D69547F77F9F4D5600F223D";
export const VECTOR_2 =
  "3E4401064300122501077A2A0030056B3310A467B60AF17260B44210DE50D41C3BBC1F504A27A20211B2E39F64AED4AC087D89B1AA4D90309AA141C8469C22";

export function fixtureDb(): Database {
  return loadDatabase(FIXTURES);
}

export function fixtureMeters(): MeterConfig[] {
  return (JSON.parse(readFileSync(join(FIXTURES, "meters.json"), "utf8")) as { meters: MeterConfig[] }).meters;
}

export class FakeClock {
  constructor(public ms: number) {}
  nowMs(): number {
    return this.ms;
  }
  nowIso(): string {
    return new Date(this.ms).toISOString().replace(/\.000Z$/, "Z");
  }
  set(iso: string): void {
    this.ms = Date.parse(iso);
  }
}

export function tmpJournalPath(): string {
  return join(mkdtempSync(join(tmpdir(), "odbiornik-")), "dziennik.ndjson");
}

export function makeReceiver(clock: FakeClock, journalPath = tmpJournalPath(), db = fixtureDb()): Receiver {
  return new Receiver({
    db,
    journal: new Journal(journalPath, 0),
    clock,
    analysis: DEFAULT_ANALYSIS,
    crisisPin: "1234",
    passRadiusM: 350,
    reportDir: join(dirname(journalPath), "raporty"),
    recomputeDelayMs: 0,
  });
}

export function reading(partial: Partial<Reading> & Pick<Reading, "rxTime" | "totalL">): Reading {
  return {
    kind: "reading",
    meterId: "25120042",
    meterTime: null,
    midnightL: null,
    midnightDate: null,
    flowLph: 0,
    flags: [],
    lowBattery: false,
    rssi: -80,
    acc: null,
    passId: 1,
    pos: null,
    source: "eter",
    ...partial,
  };
}
