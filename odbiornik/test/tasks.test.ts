import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveTask, validateEvent } from "../src/tasks.js";
import type { StoredEvent } from "../src/types.js";

let serverSeq = 0;
const ev = (p: Partial<StoredEvent> & Pick<StoredEvent, "deviceId" | "outcome">): StoredEvent => ({
  eventId: `e-${++serverSeq}`,
  seq: 1,
  taskId: "T-0001",
  note: "",
  deviceTime: "2026-12-06T10:20:00Z",
  serverSeq,
  serverTime: "2026-12-06T10:30:00Z",
  ...p,
});

test("bez zdarzeń zadanie jest otwarte", () => {
  assert.deepEqual(resolveTask([]), { state: "OTWARTE", outcome: null, conflict: false });
});

test("jedno zgłoszenie zamyka zadanie", () => {
  assert.deepEqual(resolveTask([ev({ deviceId: "EKIPA-1", outcome: "POMOC" })]), {
    state: "ZAMKNIETE",
    outcome: "POMOC",
    conflict: false,
  });
});

test("konflikt §5: NIKOGO i KARETKA z dwóch ekip → KARETKA, sprzeczne raporty", () => {
  const events = [
    ev({ deviceId: "EKIPA-1", outcome: "NIKOGO", deviceTime: "2026-12-06T10:22:00Z" }),
    ev({ deviceId: "EKIPA-2", outcome: "KARETKA", deviceTime: "2026-12-06T10:21:40Z" }),
  ];
  assert.deepEqual(resolveTask(events), { state: "KONFLIKT", outcome: "KARETKA", conflict: true });
  assert.deepEqual(resolveTask([...events].reverse()), { state: "KONFLIKT", outcome: "KARETKA", conflict: true });
});

test("rozstrzygnięcie sztabu ma pierwszeństwo przed regułą ważności", () => {
  const events = [
    ev({ deviceId: "EKIPA-1", outcome: "NIKOGO" }),
    ev({ deviceId: "EKIPA-2", outcome: "KARETKA" }),
    ev({ deviceId: "SZTAB", outcome: "OK", resolve: true }),
  ];
  assert.deepEqual(resolveTask(events), { state: "ZAMKNIETE", outcome: "OK", conflict: true });
});

test("zgodne zgłoszenia dwóch ekip nie są konfliktem", () => {
  const events = [ev({ deviceId: "EKIPA-1", outcome: "OK" }), ev({ deviceId: "EKIPA-2", outcome: "OK" })];
  assert.deepEqual(resolveTask(events), { state: "ZAMKNIETE", outcome: "OK", conflict: false });
});

test("liczy się ostatnie zgłoszenie urządzenia (po seq)", () => {
  const events = [
    ev({ deviceId: "EKIPA-1", outcome: "NIKOGO", seq: 1 }),
    ev({ deviceId: "EKIPA-1", outcome: "POMOC", seq: 2 }),
    ev({ deviceId: "EKIPA-2", outcome: "POMOC", seq: 9 }),
  ];
  assert.deepEqual(resolveTask(events), { state: "ZAMKNIETE", outcome: "POMOC", conflict: false });
});

test("walidacja zdarzeń", () => {
  const ok = {
    eventId: "7f6c1b1e",
    deviceId: "EKIPA-2",
    seq: 17,
    taskId: "T-0007",
    outcome: "KARETKA",
    note: "",
    deviceTime: "2026-12-06T10:21:40Z",
  };
  assert.deepEqual(validateEvent(ok), ok);
  assert.equal(typeof validateEvent({ ...ok, outcome: "COS" }), "string");
  assert.equal(typeof validateEvent({ ...ok, eventId: "" }), "string");
  assert.equal(typeof validateEvent(null), "string");
  const resolveByCrew = validateEvent({ ...ok, resolve: true });
  assert.ok(typeof resolveByCrew !== "string" && resolveByCrew.resolve === undefined, "tylko SZTAB może rozstrzygać");
  const resolveByStaff = validateEvent({ ...ok, deviceId: "SZTAB", resolve: true });
  assert.ok(typeof resolveByStaff !== "string" && resolveByStaff.resolve === true);
});
