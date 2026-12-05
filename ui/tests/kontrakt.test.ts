import { describe, expect, it } from "vitest";
import { parsujZdarzenieUi } from "../src/wspolne/kontrakt";
import { licznik } from "./pomocnicze";

describe("parsowanie wiadomości z ws /ui", () => {
  it("przyjmuje poprawne zdarzenia z KONTRAKT §5.1", () => {
    expect(parsujZdarzenieUi(JSON.stringify({ type: "vehicle", lat: 52.2201, lon: 21.0102, passId: 2, simTime: "x", inPass: true }))?.type).toBe("vehicle");
    expect(parsujZdarzenieUi(JSON.stringify({ type: "meterStatus", ...licznik() }))?.type).toBe("meterStatus");
    expect(parsujZdarzenieUi(JSON.stringify({ type: "buildingStatus", buildingId: "C", status: "BUDYNEK_BEZ_WODY" }))?.type).toBe("buildingStatus");
    expect(parsujZdarzenieUi(JSON.stringify({ type: "tasks", tasks: [] }))?.type).toBe("tasks");
    expect(parsujZdarzenieUi(JSON.stringify({ type: "crisis", active: true, area: "X", expiresAt: "y" }))?.type).toBe("crisis");
  });

  it("uzupełnia brakujące pola snapshotu", () => {
    const s = parsujZdarzenieUi(JSON.stringify({ type: "snapshot", meters: [], tasks: [] }));
    expect(s).toEqual({ type: "snapshot", crisis: { active: false }, vehicle: null, meters: [], buildings: [], tasks: [] });
  });

  it("odrzuca śmieci zamiast rzucać wyjątkiem", () => {
    for (const zle of ["", "nie json", "[]", "null", '{"type":"nieznany"}', '{"type":"vehicle"}', '{"type":"tasks","tasks":{}}', '{"type":"snapshot"}']) {
      expect(parsujZdarzenieUi(zle)).toBeNull();
    }
  });
});
