import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parsujMape, type Mapa } from "../src/wspolne/mapa";
import type { MeterStatus, Zadanie, Zdarzenie } from "../src/wspolne/kontrakt";
import { domyslneMeta, type Magazyn, type Meta, type WpisOutboxu } from "../src/ekipa/magazyn";

export function czytajJson(sciezkaWzgledemUi: string): unknown {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`../${sciezkaWzgledemUi}`, import.meta.url)), "utf8"));
}

export function czytajTekst(sciezkaWzgledemUi: string): string {
  return readFileSync(fileURLToPath(new URL(`../${sciezkaWzgledemUi}`, import.meta.url)), "utf8");
}

export function mapaZDanych(): Mapa {
  return parsujMape(
    czytajJson("../data/osiedle.geojson"),
    czytajJson("../data/strefa.geojson"),
    czytajJson("../data/trasa.geojson"),
  );
}

export function licznik(nad: Partial<MeterStatus> = {}): MeterStatus {
  return {
    meterId: "25120042",
    buildingId: "A",
    apartment: "5",
    floor: 1,
    status: "AKTYWNOSC",
    confidence: "WYSOKA",
    inEvacZone: true,
    mops: null,
    deltaL: 38,
    deltaH: 2,
    lastActivity: "2026-12-06T09:41:00Z",
    lastSeen: "2026-12-06T10:04:12Z",
    passes: [1, 2],
    ...nad,
  };
}

export function zadanie(nad: Partial<Zadanie> = {}): Zadanie {
  return {
    taskId: "T-0007",
    meterId: "25120042",
    buildingId: "A",
    staircase: 1,
    floor: 1,
    apartment: "5",
    priority: 1,
    reason: "STREFA_AKTYWNOSC",
    createdAt: "2026-12-06T10:15:00Z",
    state: "OTWARTE",
    outcome: null,
    conflict: false,
    history: [],
    ...nad,
  };
}

export function zdarzenie(nad: Partial<Zdarzenie> = {}): Zdarzenie {
  return {
    eventId: "e-1",
    deviceId: "EKIPA-1",
    seq: 1,
    taskId: "T-0007",
    outcome: "OK",
    note: "",
    deviceTime: "2026-12-06T10:20:00Z",
    ...nad,
  };
}

/** Magazyn w pamięci — do testów harmonogramu (sztuczne zegary) i integracji. */
export class MagazynPamiec implements Magazyn {
  m: Meta;
  o: WpisOutboxu[] = [];
  z: Zadanie[] = [];
  constructor(deviceId = "EKIPA-P") {
    this.m = domyslneMeta(deviceId);
  }
  async meta(): Promise<Meta> {
    return this.m;
  }
  async zapiszMeta(m: Meta): Promise<void> {
    this.m = m;
  }
  async outbox(): Promise<WpisOutboxu[]> {
    return [...this.o];
  }
  async dodajDoOutboxu(w: WpisOutboxu): Promise<void> {
    this.o.push(w);
  }
  async usunZOutboxu(ids: string[]): Promise<void> {
    this.o = this.o.filter((w) => !ids.includes(w.zdarzenie.eventId));
  }
  async zadania(): Promise<Zadanie[]> {
    return [...this.z];
  }
  async zapiszZadania(z: Zadanie[]): Promise<void> {
    const wgId = new Map(this.z.map((x) => [x.taskId, x]));
    for (const x of z) wgId.set(x.taskId, x);
    this.z = [...wgId.values()];
  }
}
