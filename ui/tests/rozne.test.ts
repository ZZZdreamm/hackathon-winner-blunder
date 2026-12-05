import { describe, expect, it } from "vitest";
import { adresyOdbiornika } from "../src/wspolne/adresy";
import { godzina, ileTemu, pozostalo } from "../src/wspolne/czas";
import { noweId } from "../src/wspolne/id";
import { czyWygasl } from "../src/sztab/Baner";
import { adresZadania } from "../src/sztab/ListaWizyt";
import { odmiana } from "../src/wspolne/tekst";

describe("adresy odbiornika", () => {
  it("domyślnie ta sama domena (proxy Vite)", () => {
    expect(adresyOdbiornika({ protocol: "http:", host: "192.168.1.20:5173", search: "" })).toEqual({
      ws: "ws://192.168.1.20:5173/ui",
      api: "http://192.168.1.20:5173/api",
    });
  });
  it("HTTPS → wss", () => {
    expect(adresyOdbiornika({ protocol: "https:", host: "a.lan", search: "" }).ws).toBe("wss://a.lan/ui");
  });
  it("parametr ?odbiornik= i odrzucenie niebezpiecznej wartości", () => {
    expect(adresyOdbiornika({ protocol: "http:", host: "x:5173", search: "?odbiornik=10.0.0.2:3000" }).api).toBe("http://10.0.0.2:3000/api");
    expect(adresyOdbiornika({ protocol: "http:", host: "x:5173", search: "?odbiornik=evil.com/@x" }).api).toBe("http://x:5173/api");
  });
});

describe("czas symulacji (UTC, KONTRAKT §2.2)", () => {
  it("formatuje godzinę bez przeliczania stref", () => {
    expect(godzina("2026-12-06T08:00:00Z")).toBe("08:00");
    expect(godzina("2026-12-06T23:30:00Z")).toBe("23:30");
    expect(godzina(null)).toBe("–");
    expect(godzina("zła data")).toBe("–");
  });
  it("odliczanie do wygaśnięcia", () => {
    expect(pozostalo("2026-12-06T07:00:00Z", "2026-12-09T07:00:00Z")).toBe("72:00");
    expect(pozostalo("2026-12-06T07:00:30Z", "2026-12-06T08:00:00Z")).toBe("00:59");
    expect(pozostalo("2026-12-10T00:00:00Z", "2026-12-09T07:00:00Z")).toBe("00:00");
  });
  it("ile temu", () => {
    expect(ileTemu("2026-12-06T07:00:00Z", "2026-12-06T07:00:30Z")).toBe("przed chwilą");
    expect(ileTemu("2026-12-06T07:00:00Z", "2026-12-06T07:45:00Z")).toBe("45 min temu");
    expect(ileTemu("2026-12-05T17:00:00Z", "2026-12-06T07:05:00Z")).toBe("14 h 05 min temu");
  });
});

describe("drobne funkcje", () => {
  it("noweId daje UUID v4", () => {
    const id = noweId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(noweId()).not.toBe(id);
  });
  it("wygaśnięcie trybu kryzysowego liczone z czasu symulacji", () => {
    const k = { active: true, expiresAt: "2026-12-09T07:00:00Z" };
    expect(czyWygasl(k, "2026-12-09T06:59:59Z")).toBe(false);
    expect(czyWygasl(k, "2026-12-09T07:00:00Z")).toBe(true);
    expect(czyWygasl({ active: false }, "2030-01-01T00:00:00Z")).toBe(false);
  });
  it("adres zadania", () => {
    expect(adresZadania({ buildingId: "A", staircase: 1, floor: 1, apartment: "5" })).toBe("Blok A, kl.\u00a01, piętro 1, m.\u00a05");
    expect(adresZadania({ buildingId: "E", staircase: 1, floor: 0, apartment: "2" })).toBe("Blok E, kl.\u00a01, parter, m.\u00a02");
  });
});

describe("odmiana po liczebniku", () => {
  it.each([
    [0, "otwartych"],
    [1, "otwarte"],
    [2, "otwarte"],
    [4, "otwarte"],
    [5, "otwartych"],
    [12, "otwartych"],
    [14, "otwartych"],
    [22, "otwarte"],
    [25, "otwartych"],
    [112, "otwartych"],
    [124, "otwarte"],
  ])("%i → %s", (n, oczekiwane) => {
    expect(odmiana(n, "otwarte", "otwarte", "otwartych")).toBe(oczekiwane);
  });
  it("trzy formy", () => {
    expect([1, 3, 7].map((n) => odmiana(n, "zadanie", "zadania", "zadań"))).toEqual(["zadanie", "zadania", "zadań"]);
  });
});
