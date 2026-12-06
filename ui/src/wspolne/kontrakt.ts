/**
 * Typy zgodne z docs/KONTRAKT.md §5 (odbiornik → UI) i §6 (synchronizacja ekip).
 * Właściciel kontraktu: osoba B. Ten plik jest lustrzanym odbiciem — przy zmianie kontraktu
 * zaktualizuj go razem z KONTRAKT.md.
 */

export const STATUSY = [
  "AKTYWNOSC",
  "WYCIEK",
  "CISZA",
  "BUDYNEK_BEZ_WODY",
  "CZEKA",
  "BRAK_DANYCH",
] as const;
export type Status = (typeof STATUSY)[number];

export type Pewnosc = "WYSOKA" | "SREDNIA";

/** KONTRAKT §5.1 MeterStatus */
export interface MeterStatus {
  meterId: string;
  buildingId: string;
  apartment: string;
  floor: number;
  status: Status;
  confidence: Pewnosc;
  inEvacZone: boolean;
  deltaL: number | null;
  deltaH: number | null;
  lastActivity: string | null;
  lastSeen: string | null;
  passes: number[];
}

export const POWODY = [
  "STREFA_AKTYWNOSC",
  "WYCIEK",
  "AKTYWNOSC_PO_WIZYCIE",
] as const;
export type Powod = (typeof POWODY)[number];

export type StanZadania = "OTWARTE" | "ZAMKNIETE" | "KONFLIKT";

export const WYNIKI = ["OK", "POMOC", "KARETKA", "NIKOGO"] as const;
export type Wynik = (typeof WYNIKI)[number];

/**
 * Wyniki, które UI pokazuje załodze: tylko „czy ktoś był w mieszkaniu”. Szczegóły (karetka, odmowa)
 * idą radiem służbowym. Kody w kontrakcie bez zmian: POMOC = „osoba była” (odbiornik traktuje lokal
 * jako opuszczony), NIKOGO = „puste / nikt nie otworzył” (późniejsze zużycie wody daje nowe zadanie).
 * OK i KARETKA zostają w kontrakcie dla zgodności i historii, ale nie są do wyboru.
 */
export const WYNIKI_DO_WYBORU = ["POMOC", "NIKOGO"] as const satisfies readonly Wynik[];

/** KONTRAKT §6.1 zdarzenie ekipy (+ pola sztabu z §6.3 pkt 3). */
export interface Zdarzenie {
  eventId: string;
  deviceId: string;
  seq: number;
  taskId: string;
  outcome: Wynik;
  note: string;
  deviceTime: string;
  resolve?: boolean;
  serverSeq?: number;
}

/** KONTRAKT §5.1 Task */
export interface Zadanie {
  taskId: string;
  meterId: string;
  buildingId: string;
  staircase: number;
  floor: number;
  apartment: string;
  priority: 1 | 2 | 3;
  reason: Powod;
  createdAt: string;
  state: StanZadania;
  outcome: Wynik | null;
  conflict: boolean;
  history: Zdarzenie[];
}

export interface Kryzys {
  active: boolean;
  area?: string;
  expiresAt?: string | null;
}

export interface Pojazd {
  lat: number;
  lon: number;
  passId: number;
  simTime: string;
  inPass: boolean;
}

/** KONTRAKT §5.1 zdarzenia serwer → UI */
export type ZdarzenieUi =
  | {
      type: "snapshot";
      crisis: Kryzys;
      vehicle: Pojazd | null;
      meters: MeterStatus[];
      buildings: { buildingId: string; status: Status }[];
      tasks: Zadanie[];
    }
  | ({ type: "vehicle" } & Pojazd)
  | ({ type: "meterStatus" } & MeterStatus)
  | { type: "buildingStatus"; buildingId: string; status: Status | null }
  | { type: "tasks"; tasks: Zadanie[] }
  | ({ type: "crisis" } & Kryzys);

/** KONTRAKT §6.2 */
export interface ZadanieSync {
  deviceId: string;
  cursor: number;
  events: Zdarzenie[];
}

export interface OdpowiedzSync {
  cursor: number;
  accepted: string[];
  events: Zdarzenie[];
  tasks: Zadanie[];
}

/** Ranga wyniku z KONTRAKT §6.3 reguła 1. */
export const RANGA_WYNIKU: Record<Wynik, number> = { KARETKA: 4, POMOC: 3, NIKOGO: 2, OK: 1 };

function jestObiektem(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Minimalna walidacja wiadomości z WebSocketu — odrzuca śmieci zamiast wysypywać UI. */
export function parsujZdarzenieUi(surowe: string): ZdarzenieUi | null {
  let dane: unknown;
  try {
    dane = JSON.parse(surowe);
  } catch {
    return null;
  }
  if (!jestObiektem(dane) || typeof dane.type !== "string") return null;
  switch (dane.type) {
    case "snapshot":
      if (!Array.isArray(dane.meters) || !Array.isArray(dane.tasks)) return null;
      return {
        type: "snapshot",
        crisis: jestObiektem(dane.crisis) ? (dane.crisis as unknown as Kryzys) : { active: false },
        vehicle: jestObiektem(dane.vehicle) ? (dane.vehicle as unknown as Pojazd) : null,
        meters: dane.meters as MeterStatus[],
        buildings: Array.isArray(dane.buildings)
          ? (dane.buildings as { buildingId: string; status: Status }[])
          : [],
        tasks: dane.tasks as Zadanie[],
      };
    case "vehicle":
      if (typeof dane.lat !== "number" || typeof dane.lon !== "number") return null;
      return dane as unknown as ZdarzenieUi;
    case "meterStatus":
      if (typeof dane.meterId !== "string" || typeof dane.buildingId !== "string") return null;
      return dane as unknown as ZdarzenieUi;
    case "buildingStatus":
      if (typeof dane.buildingId !== "string") return null;
      return dane as unknown as ZdarzenieUi;
    case "tasks":
      if (!Array.isArray(dane.tasks)) return null;
      return dane as unknown as ZdarzenieUi;
    case "crisis":
      if (typeof dane.active !== "boolean") return null;
      return dane as unknown as ZdarzenieUi;
    default:
      return null;
  }
}
