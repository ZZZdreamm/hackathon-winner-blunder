export type ModelName = "PUSTE" | "OSOBA" | "OSOBA_AKTYWNA" | "SENIOR_CISZA" | "WYCIEK" | "BUDYNEK_BEZ_WODY";

export interface SpecialApartment {
  buildingId: string;
  apartment: string;
  model?: ModelName;
  hasDailyHistory?: boolean;
  txWindow?: { days: string; from: string; to: string };
  /** Czego oczekujemy po 2. przejeździe (test integracyjny). */
  role: string;
}

/** Scenariusz z PLAN §5 w wersji makiety odbiornika. Pełny scenariusz demo prowadzi symulator A. */
export const SCENARIO: SpecialApartment[] = [
  { buildingId: "A", apartment: "5", model: "PUSTE", role: "odkręca wodę po 1. przejeździe → KTOŚ ZOSTAŁ" },
  { buildingId: "B", apartment: "12", model: "OSOBA", role: "został w strefie" },
  { buildingId: "C", apartment: "30", model: "OSOBA", hasDailyHistory: false, role: "został w strefie" },
  { buildingId: "B", apartment: "17", model: "WYCIEK", role: "cieknąca spłuczka → WYCIEK" },
  {
    buildingId: "E",
    apartment: "12",
    model: "SENIOR_CISZA",
    hasDailyHistory: true,
    role: "brak zużycia od wieczora → CISZA (bez zadania)",
  },
  { buildingId: "D", apartment: "7", model: "OSOBA", role: "aktywny → bez zadania" },
  {
    buildingId: "F",
    apartment: "40",
    txWindow: { days: "1-7", from: "20:00", to: "22:00" },
    role: "licznik nadaje tylko 20–22 → BRAK_DANYCH",
  },
  {
    buildingId: "D",
    apartment: "33",
    txWindow: { days: "1-7", from: "20:00", to: "22:00" },
    role: "nadaje tylko 20–22 → BRAK_DANYCH",
  },
];

export const ZONE_BUILDINGS = new Set(["A", "B", "C"]);
export const NO_WATER_BUILDINGS = new Set(["F"]);

/** Model zużycia mieszkania na starcie scenariusza. */
export function initialModel(buildingId: string, apartment: string): ModelName {
  const special = SCENARIO.find((s) => s.buildingId === buildingId && s.apartment === apartment);
  if (special?.model) return special.model;
  if (NO_WATER_BUILDINGS.has(buildingId)) return "BUDYNEK_BEZ_WODY";
  if (ZONE_BUILDINGS.has(buildingId)) return "PUSTE";
  return Number(apartment) % 7 === 0 ? "PUSTE" : "OSOBA";
}
