export interface LatLon {
  lat: number;
  lon: number;
}

export type Flag = "WYCIEK" | "PEKNIECIE" | "PRZEPLYW_WSTECZNY" | "MAGNES" | "SUCHO";

export type ReadingSource = "eter" | "wmbusmeters";

/** KONTRAKT §3 */
export interface Reading {
  kind: "reading";
  meterId: string;
  rxTime: string;
  meterTime: string | null;
  totalL: number;
  midnightL: number | null;
  midnightDate: string | null;
  flowLph: number | null;
  flags: Flag[];
  lowBattery: boolean;
  rssi: number | null;
  acc: number | null;
  passId: number;
  pos: LatLon | null;
  source: ReadingSource;
}

export interface UnknownLine {
  kind: "unknown";
  hex: string;
  rssi: number | null;
  rxTime: string;
  reason: string;
  meterId?: string;
}

export interface PassLine {
  kind: "pass";
  passId: number;
  event: "start" | "end";
  simTime: string;
  manual?: boolean;
}

export interface CrisisLine {
  kind: "crisis";
  event: "start" | "end";
  simTime: string;
  area?: string;
  expiresAt?: string;
}

export type Outcome = "OK" | "POMOC" | "KARETKA" | "NIKOGO";

/** KONTRAKT §6.1 */
export interface CrewEvent {
  eventId: string;
  deviceId: string;
  seq: number;
  taskId: string;
  outcome: Outcome;
  note: string;
  deviceTime: string;
  resolve?: boolean;
}

export interface StoredEvent extends CrewEvent {
  serverSeq: number;
  serverTime: string;
}

export interface EventLine {
  kind: "event";
  event: StoredEvent;
}

export type MeterStatusName =
  | "AKTYWNOSC"
  | "WYCIEK"
  | "CISZA"
  | "BUDYNEK_BEZ_WODY"
  | "CZEKA"
  | "BRAK_DANYCH";

export type Confidence = "WYSOKA" | "SREDNIA";

export type MopsCategory = "SAMOTNY_SENIOR" | "NIEPELNOSPRAWNOSC" | "OPIEKA_DOMOWA";

/** KONTRAKT §5.1 (z polami dodatkowymi: staircase, riserId, silentH, flowLph, note, visit) */
export interface MeterStatus {
  meterId: string;
  buildingId: string;
  apartment: string;
  floor: number;
  staircase: number;
  riserId: string;
  status: MeterStatusName;
  confidence: Confidence;
  inEvacZone: boolean;
  mops: MopsCategory | null;
  deltaL: number | null;
  deltaH: number | null;
  lastActivity: string | null;
  lastSeen: string | null;
  passes: number[];
  silentH: number | null;
  flowLph: number | null;
  note: string;
  /** Ostatnia zamknięta wizyta ekipy w lokalu, np. POMOC = osoba zabrana. */
  visit: { taskId: string; outcome: Outcome; closedAt: string } | null;
}

export type TaskReason =
  | "STREFA_AKTYWNOSC"
  | "MOPS_CISZA"
  | "MOPS_BRAK_DANYCH"
  | "WYCIEK"
  | "AKTYWNOSC_PO_WIZYCIE";

export type TaskState = "OTWARTE" | "ZAMKNIETE" | "KONFLIKT";

/** Zadanie bez historii i wyniku: to, co sztab zapisuje w dzienniku. Wynik liczy się ze zdarzeń. */
export interface TaskRecord {
  taskId: string;
  meterId: string;
  buildingId: string;
  staircase: number;
  floor: number;
  apartment: string;
  priority: 1 | 2 | 3;
  reason: TaskReason;
  createdAt: string;
  parentTaskId: string | null;
}

export interface TaskLine {
  kind: "task";
  /** Pozycja w wspólnym liczniku zmian (kursor synchronizacji, KONTRAKT §6.2). */
  seq: number;
  task: TaskRecord;
}

/** KONTRAKT §5.1 */
export interface Task extends TaskRecord {
  state: TaskState;
  outcome: Outcome | null;
  conflict: boolean;
  history: StoredEvent[];
  mops: MopsCategory | null;
  inEvacZone: boolean;
}

export type JournalLine =
  | Reading
  | UnknownLine
  | PassLine
  | CrisisLine
  | EventLine
  | TaskLine;
