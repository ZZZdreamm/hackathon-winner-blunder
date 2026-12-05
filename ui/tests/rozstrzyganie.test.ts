import { describe, expect, it } from "vitest";
import { lepszeZdarzenie, rozstrzygnij } from "../mock-server/logika/rozstrzyganie";
import { zdarzenie } from "./pomocnicze";

describe("reguły rozstrzygania (KONTRAKT §6.3)", () => {
  it("brak raportów → otwarte", () => {
    expect(rozstrzygnij([])).toEqual({ outcome: null, state: "OTWARTE", conflict: false });
  });

  it("jeden raport zamyka zadanie", () => {
    expect(rozstrzygnij([zdarzenie({ outcome: "OK" })])).toEqual({ outcome: "OK", state: "ZAMKNIETE", conflict: false });
  });

  it("scenariusz demo: NIKOGO i KARETKA od dwóch ekip → KARETKA, konflikt", () => {
    const w = rozstrzygnij([
      zdarzenie({ eventId: "1", deviceId: "EKIPA-1", outcome: "NIKOGO", deviceTime: "2026-12-06T10:21:00Z" }),
      zdarzenie({ eventId: "2", deviceId: "EKIPA-2", outcome: "KARETKA", deviceTime: "2026-12-06T10:20:00Z" }),
    ]);
    expect(w).toEqual({ outcome: "KARETKA", state: "KONFLIKT", conflict: true });
  });

  it("te same wyniki od różnych ekip to nie konflikt", () => {
    const w = rozstrzygnij([zdarzenie({ eventId: "1", deviceId: "A" }), zdarzenie({ eventId: "2", deviceId: "B" })]);
    expect(w.conflict).toBe(false);
    expect(w.state).toBe("ZAMKNIETE");
  });

  it("korekta tej samej ekipy to nie konflikt, ale wygrywa ważniejszy wynik", () => {
    const w = rozstrzygnij([zdarzenie({ eventId: "1", outcome: "POMOC" }), zdarzenie({ eventId: "2", outcome: "OK" })]);
    expect(w).toEqual({ outcome: "POMOC", state: "ZAMKNIETE", conflict: false });
  });

  it("remis: późniejszy deviceTime, potem deviceId alfabetycznie", () => {
    const a = zdarzenie({ eventId: "1", deviceId: "B", outcome: "OK", deviceTime: "2026-12-06T10:00:00Z" });
    const b = zdarzenie({ eventId: "2", deviceId: "A", outcome: "OK", deviceTime: "2026-12-06T10:05:00Z" });
    expect(lepszeZdarzenie(a, b)).toBe(b);
    const c = zdarzenie({ eventId: "3", deviceId: "C", outcome: "OK", deviceTime: "2026-12-06T10:05:00Z" });
    expect(lepszeZdarzenie(b, c)).toBe(b);
    expect(lepszeZdarzenie(c, b)).toBe(b);
  });

  it("rozstrzygnięcie sztabu ma pierwszeństwo przed regułą 1 i zamyka konflikt", () => {
    const w = rozstrzygnij([
      zdarzenie({ eventId: "1", deviceId: "EKIPA-1", outcome: "NIKOGO", serverSeq: 1 }),
      zdarzenie({ eventId: "2", deviceId: "EKIPA-2", outcome: "KARETKA", serverSeq: 2 }),
      zdarzenie({ eventId: "3", deviceId: "SZTAB", outcome: "POMOC", resolve: true, serverSeq: 3 }),
    ]);
    expect(w).toEqual({ outcome: "POMOC", state: "ZAMKNIETE", conflict: true });
  });

  it("resolve od urządzenia innego niż SZTAB liczy się jak zwykły raport", () => {
    const w = rozstrzygnij([zdarzenie({ eventId: "1", deviceId: "EKIPA-1", outcome: "OK", resolve: true })]);
    expect(w).toEqual({ outcome: "OK", state: "ZAMKNIETE", conflict: false });
  });
});
