import assert from "node:assert/strict";
import { test } from "node:test";
import { analyze, DEFAULT_ANALYSIS, evaluateMeter, type PassState } from "../src/analysis.js";
import type { Reading } from "../src/types.js";
import { fixtureDb, reading } from "./helpers.js";

const afterPass2: PassState = { lastEndedPass: 2, currentPass: 2, inPass: false };
const afterPass1: PassState = { lastEndedPass: 1, currentPass: 1, inPass: false };
const cfg = DEFAULT_ANALYSIS;

test("AKTYWNOSC: przyrost między przejazdami, przepływ zmienny", () => {
  const rs = [
    reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1000, passId: 1 }),
    reading({ rxTime: "2026-12-06T10:05:00Z", totalL: 1038, flowLph: 360, passId: 2 }),
    reading({ rxTime: "2026-12-06T10:06:00Z", totalL: 1040, flowLph: 0, passId: 2 }),
  ];
  const e = evaluateMeter(rs, afterPass2, cfg);
  assert.equal(e.status, "AKTYWNOSC");
  assert.equal(e.confidence, "WYSOKA");
  assert.equal(e.deltaL, 40);
  assert.equal(e.deltaH, 2);
  assert.equal(e.lastActivity, "2026-12-06T10:05:00Z");
  assert.deepEqual(e.passes, [1, 2]);
});

test("WYCIEK z flagi licznika", () => {
  const rs = [
    reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1000, flowLph: 12, flags: ["WYCIEK"], passId: 1 }),
    reading({ rxTime: "2026-12-06T10:05:00Z", totalL: 1024, flowLph: 12, flags: ["WYCIEK"], passId: 2 }),
  ];
  assert.equal(evaluateMeter(rs, afterPass2, cfg).status, "WYCIEK");
});

test("WYCIEK bez flagi: stały przepływ zgodny z Δ/Δt (±30%)", () => {
  const rs = [
    reading({ rxTime: "2026-12-06T08:00:00Z", totalL: 1000, flowLph: 12, passId: 1 }),
    reading({ rxTime: "2026-12-06T10:00:00Z", totalL: 1026, flowLph: 12, passId: 2 }),
  ];
  const e = evaluateMeter(rs, afterPass2, cfg);
  assert.equal(e.status, "WYCIEK");
  assert.equal(e.confidence, "SREDNIA");
});

test("wyciek od niedawna (bez flagi, wcześniej mieszkanie nieużywane) to WYCIEK, nie „ktoś został”", () => {
  // pędzel „wyciek” o 09:15: licznik nie ma jeszcze flagi (dopiero po 60 min), przyrost 9 l
  const rs = [
    reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1000, flowLph: 0, passId: 1 }),
    reading({ rxTime: "2026-12-06T10:02:00Z", totalL: 1009.4, flowLph: 12, passId: 2 }),
    reading({ rxTime: "2026-12-06T10:02:48Z", totalL: 1009.56, flowLph: 12, passId: 2 }),
    reading({ rxTime: "2026-12-06T10:03:36Z", totalL: 1009.72, flowLph: 12, passId: 2 }),
  ];
  const e = evaluateMeter(rs, afterPass2, cfg);
  assert.equal(e.status, "WYCIEK");
  assert.equal(e.confidence, "SREDNIA");
  assert.match(e.note, /od niedawna/);
});

test("jedna ramka z małym przepływem to za mało na wyciek", () => {
  const rs = [
    reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1000, flowLph: 0, passId: 1 }),
    reading({ rxTime: "2026-12-06T10:02:00Z", totalL: 1009.4, flowLph: 12, passId: 2 }),
  ];
  assert.equal(evaluateMeter(rs, afterPass2, cfg).status, "AKTYWNOSC");
});

test("odkręcony kran (duży przepływ) w trakcie przejazdu to człowiek, nie wyciek", () => {
  const rs = [
    reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1000, flowLph: 0, passId: 1 }),
    reading({ rxTime: "2026-12-06T10:02:00Z", totalL: 1020, flowLph: 480, passId: 2 }),
    reading({ rxTime: "2026-12-06T10:02:48Z", totalL: 1026.4, flowLph: 480, passId: 2 }),
  ];
  assert.equal(evaluateMeter(rs, afterPass2, cfg).status, "AKTYWNOSC");
});

test("osoba w mieszkaniu z wyciekiem: nadwyżka ponad wyciek daje AKTYWNOSC", () => {
  // wyciek 12 l/h przez 2 h wyjaśnia ok. 24 l, a przyrost to 60 l
  const rs = [
    reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1000, flowLph: 12, flags: ["WYCIEK"], passId: 1 }),
    reading({ rxTime: "2026-12-06T10:05:00Z", totalL: 1060, flowLph: 12, flags: ["WYCIEK"], passId: 2 }),
  ];
  assert.equal(evaluateMeter(rs, afterPass2, cfg).status, "AKTYWNOSC");
});

test("prysznic w trakcie obu przejazdów to nie wyciek (Δ/Δt ≠ przepływ)", () => {
  const rs = [
    reading({ rxTime: "2026-12-06T08:00:00Z", totalL: 1000, flowLph: 360, passId: 1 }),
    reading({ rxTime: "2026-12-06T10:00:00Z", totalL: 1100, flowLph: 360, passId: 2 }),
  ];
  assert.equal(evaluateMeter(rs, afterPass2, cfg).status, "AKTYWNOSC");
});

test("rekord dobowy: status już po 1. przejeździe", () => {
  const active = [reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1020, midnightL: 1000, midnightDate: "2026-12-06" })];
  const ea = evaluateMeter(active, afterPass1, cfg);
  assert.equal(ea.status, "AKTYWNOSC");
  assert.equal(ea.deltaH, 8.1);

  const silent = [reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1000, midnightL: 1000, midnightDate: "2026-12-06" })];
  const es = evaluateMeter(silent, afterPass1, cfg);
  assert.equal(es.status, "CISZA");
  assert.equal(es.silentH, 8.1);
});

test("CZEKA: jeden przejazd bez rekordu dobowego", () => {
  const rs = [reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1000 })];
  const e = evaluateMeter(rs, afterPass1, cfg);
  assert.equal(e.status, "CZEKA");
  assert.equal(e.deltaL, null);
});

test("BRAK_DANYCH: licznik nieodebrany w ostatnim zakończonym przejeździe", () => {
  const rs = [reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1000, passId: 1 })];
  assert.equal(evaluateMeter(rs, afterPass2, cfg).status, "BRAK_DANYCH");
  assert.equal(evaluateMeter([], afterPass2, cfg).status, "BRAK_DANYCH");
  const during3: PassState = { lastEndedPass: 2, currentPass: 3, inPass: true };
  const seen2 = [...rs, reading({ rxTime: "2026-12-06T10:05:00Z", totalL: 1050, passId: 2 })];
  assert.equal(evaluateMeter(seen2, during3, cfg).status, "AKTYWNOSC", "w trakcie przejazdu 3 liczy się stan z 2");
});

test("cisza krótsza niż próg: CISZA ze średnią pewnością (CZEKA tylko bez punktu odniesienia)", () => {
  const rs = [
    reading({ rxTime: "2026-12-06T08:00:00Z", totalL: 1000, passId: 1 }),
    reading({ rxTime: "2026-12-06T10:00:00Z", totalL: 1001, passId: 2 }),
  ];
  const e = evaluateMeter(rs, afterPass2, cfg);
  assert.equal(e.status, "CISZA");
  assert.equal(e.confidence, "SREDNIA");
  assert.match(e.note, /brak zużycia od 2 h.*pewność od 6 h/);
  // jeden odczyt bez rekordu dobowego: nie ma z czym porównać
  assert.equal(evaluateMeter(rs.slice(0, 1), afterPass1, cfg).status, "CZEKA");
});

test("czas ciszy liczony z całej historii (także z rekordu dobowego)", () => {
  const rs = [
    reading({ rxTime: "2026-12-06T08:00:00Z", totalL: 500, midnightL: 500, midnightDate: "2026-12-06", passId: 1 }),
    reading({ rxTime: "2026-12-06T10:00:00Z", totalL: 500, midnightL: 500, midnightDate: "2026-12-06", passId: 2 }),
  ];
  const e = evaluateMeter(rs, afterPass2, cfg);
  assert.equal(e.status, "CISZA");
  assert.equal(e.confidence, "WYSOKA");
  assert.equal(e.silentH, 10);
  assert.equal(e.deltaL, 0);
});

test("po wizycie POMOC/KARETKA liczy się tylko zużycie po wizycie", () => {
  const visitAt = Date.parse("2026-12-06T10:20:00Z");
  const before = [
    reading({ rxTime: "2026-12-06T10:05:00Z", totalL: 1000, passId: 2 }),
    reading({ rxTime: "2026-12-06T12:01:00Z", totalL: 1030, passId: 3 }),
    reading({ rxTime: "2026-12-06T12:05:00Z", totalL: 1030, passId: 3 }),
  ];
  assert.equal(evaluateMeter(before, afterPass2, cfg).status, "AKTYWNOSC", "bez wizyty: przyrost między przejazdami");
  const ps3: PassState = { lastEndedPass: 3, currentPass: 3, inPass: false };
  const e = evaluateMeter(before, ps3, cfg, visitAt);
  assert.equal(e.status, "CISZA");
  assert.equal(e.deltaL, 0);
  assert.match(e.note, /po wizycie brak zużycia/);

  const stillThere = [...before, reading({ rxTime: "2026-12-06T12:06:00Z", totalL: 1045, flowLph: 360, passId: 3 })];
  assert.equal(evaluateMeter(stillThere, ps3, cfg, visitAt).status, "AKTYWNOSC", "ktoś dalej jest w lokalu");
});

function readingsFor(ids: string[], make: (id: string) => Reading[]): Map<string, Reading[]> {
  return new Map(ids.map((id) => [id, make(id)]));
}

test("BUDYNEK_BEZ_WODY: wszystkie liczniki w budynku bez przyrostu, bez CISZY", () => {
  const db = fixtureDb();
  const ids = db.buildings.get("F")!.meterIds;
  const rs = readingsFor(ids, (meterId) => [
    reading({ meterId, rxTime: "2026-12-06T08:00:00Z", totalL: 100, passId: 1 }),
    reading({ meterId, rxTime: "2026-12-06T16:00:00Z", totalL: 100, passId: 2 }),
  ]);
  const { meters, buildings } = analyze(db, rs, afterPass2);
  assert.equal(buildings.get("F")!.status, "BUDYNEK_BEZ_WODY");
  for (const id of ids) assert.equal(meters.get(id)!.status, "BUDYNEK_BEZ_WODY");
  assert.equal(buildings.get("E")!.status, "NORMALNY");
});

test("jeden aktywny lokal wystarczy, żeby budynek miał wodę", () => {
  const db = fixtureDb();
  const ids = db.buildings.get("F")!.meterIds;
  const rs = readingsFor(ids, (meterId) => [
    reading({ meterId, rxTime: "2026-12-06T08:00:00Z", totalL: 100, passId: 1 }),
    reading({ meterId, rxTime: "2026-12-06T16:00:00Z", totalL: meterId === ids[3] ? 140 : 100, passId: 2 }),
  ]);
  const { meters, buildings } = analyze(db, rs, afterPass2);
  assert.equal(buildings.get("F")!.status, "NORMALNY");
  assert.equal(meters.get(ids[3]!)!.status, "AKTYWNOSC");
  assert.equal(meters.get(ids[0]!)!.status, "CISZA");
});

test("cały pion w CISZY obniża pewność do SREDNIA", () => {
  const db = fixtureDb();
  const riser = db.risers.get("E-1-P1")!;
  const others = db.buildings.get("E")!.meterIds.filter((id) => !riser.includes(id));
  const rs = new Map<string, Reading[]>();
  for (const id of riser) {
    rs.set(id, [
      reading({ meterId: id, rxTime: "2026-12-06T08:00:00Z", totalL: 100, passId: 1 }),
      reading({ meterId: id, rxTime: "2026-12-06T16:00:00Z", totalL: 100, passId: 2 }),
    ]);
  }
  for (const id of others) {
    rs.set(id, [
      reading({ meterId: id, rxTime: "2026-12-06T08:00:00Z", totalL: 100, passId: 1 }),
      reading({ meterId: id, rxTime: "2026-12-06T16:00:00Z", totalL: 150, passId: 2 }),
    ]);
  }
  const { meters } = analyze(db, rs, afterPass2);
  for (const id of riser) {
    assert.equal(meters.get(id)!.status, "CISZA");
    assert.equal(meters.get(id)!.confidence, "SREDNIA");
  }
});

test("strefa ewakuacji: zużycie sprzed nakazu nie daje fałszywego „KTOŚ ZOSTAŁ”", () => {
  const evac = Date.parse("2026-12-06T06:00:00Z");
  // Rekord dobowy z północy jest sprzed ewakuacji: 50 l zużyte o świcie, przed wyjściem.
  const pass1 = [reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1050, midnightL: 1000, midnightDate: "2026-12-06", passId: 1 })];
  assert.equal(evaluateMeter(pass1, afterPass1, cfg).status, "AKTYWNOSC", "poza strefą bez zmian");
  const zone1 = evaluateMeter(pass1, afterPass1, cfg, null, evac);
  assert.equal(zone1.status, "CZEKA");
  assert.match(zone1.note, /po nakazie ewakuacji/);

  // Ewakuowany: brak przyrostu po nakazie → nie AKTYWNOSC.
  const evacuated = [...pass1, reading({ rxTime: "2026-12-06T10:05:00Z", totalL: 1050, midnightL: 1000, midnightDate: "2026-12-06", passId: 2 })];
  assert.notEqual(evaluateMeter(evacuated, afterPass2, cfg, null, evac).status, "AKTYWNOSC");

  // Został: przyrost między przejazdami po nakazie → AKTYWNOSC.
  const stayed = [...pass1, reading({ rxTime: "2026-12-06T10:05:00Z", totalL: 1080, midnightL: 1000, midnightDate: "2026-12-06", passId: 2 })];
  const e = evaluateMeter(stayed, afterPass2, cfg, null, evac);
  assert.equal(e.status, "AKTYWNOSC");
  assert.equal(e.deltaL, 30);

  // Odczyty wyłącznie sprzed nakazu: czekamy.
  const early = [reading({ rxTime: "2026-12-06T05:30:00Z", totalL: 1040, passId: 1 })];
  assert.equal(evaluateMeter(early, afterPass1, cfg, null, evac).status, "CZEKA");
});

test("strefa po 1. przejeździe: flaga wycieku nie daje jeszcze statusu, wyciek ocenia dopiero 2. przejazd", () => {
  const evac = Date.parse("2026-12-06T06:00:00Z");
  const pass1 = [
    reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1100, midnightL: 1000, midnightDate: "2026-12-06", flowLph: 12, flags: ["WYCIEK"], passId: 1 }),
  ];
  const e1 = evaluateMeter(pass1, afterPass1, cfg, null, evac);
  assert.equal(e1.status, "CZEKA");
  assert.match(e1.note, /po nakazie ewakuacji/);

  // 2. przejazd: licznik nadal zgłasza wyciek (stały przepływ 12 l/h przez 2 h = 24 l).
  const pass2 = [
    ...pass1,
    reading({ rxTime: "2026-12-06T10:05:00Z", totalL: 1124, midnightL: 1000, midnightDate: "2026-12-06", flowLph: 12, flags: ["WYCIEK"], passId: 2 }),
  ];
  const e2 = evaluateMeter(pass2, afterPass2, cfg, null, evac);
  assert.equal(e2.status, "WYCIEK");
  assert.match(e2.note, /12 l\/h/);
});

test("strefa ewakuacji: brak zużycia od północy (sprzed nakazu) to od razu CISZA", () => {
  const evac = Date.parse("2026-12-06T06:00:00Z");
  const rs = [reading({ rxTime: "2026-12-06T08:05:00Z", totalL: 1000, midnightL: 1000, midnightDate: "2026-12-06", passId: 1 })];
  assert.equal(evaluateMeter(rs, afterPass1, cfg, null, evac).status, "CISZA");
});
