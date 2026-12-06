import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Journal } from "../src/journal.js";
import { reading, tmpJournalPath } from "./helpers.js";

test("ucięta ostatnia linia (zanik zasilania) jest pomijana, a kolejne zapisy są poprawne", () => {
  const path = tmpJournalPath();
  const j1 = new Journal(path, 0);
  j1.append(reading({ rxTime: "2026-12-06T08:00:00Z", totalL: 1 }));
  j1.close();
  appendFileSync(path, '{"kind":"reading","meterId":"251');

  const j2 = new Journal(path, 0);
  j2.append(reading({ rxTime: "2026-12-06T08:01:00Z", totalL: 2 }));
  const { lines, corrupt } = j2.readAll();
  assert.equal(corrupt, 1);
  assert.equal(lines.length, 2);
  assert.deepEqual(
    lines.map((l) => (l.kind === "reading" ? l.totalL : null)),
    [1, 2],
  );
  j2.close();
});

test("purge kasuje dziennik, a dopisywanie działa dalej", () => {
  const path = tmpJournalPath();
  const j = new Journal(path, 0);
  j.append(reading({ rxTime: "2026-12-06T08:00:00Z", totalL: 1 }));
  j.purge();
  assert.equal(readFileSync(path, "utf8"), "");
  j.append(reading({ rxTime: "2026-12-06T08:00:00Z", totalL: 5 }));
  assert.equal(j.readAll().lines.length, 1);
  j.close();
});

test("purge można powtarzać, a po nim flush i close działają (nowy deskryptor)", () => {
  const path = tmpJournalPath();
  const j = new Journal(path, 0);
  for (let i = 0; i < 3; i++) {
    j.append(reading({ rxTime: "2026-12-06T08:00:00Z", totalL: i }));
    j.flush();
    j.purge();
    assert.equal(readFileSync(path, "utf8"), "");
  }
  j.append(reading({ rxTime: "2026-12-06T08:00:00Z", totalL: 9 }));
  j.close();
  const j2 = new Journal(path, 0);
  assert.deepEqual(
    j2.readAll().lines.map((l) => (l.kind === "reading" ? l.totalL : null)),
    [9],
  );
  j2.close();
});
