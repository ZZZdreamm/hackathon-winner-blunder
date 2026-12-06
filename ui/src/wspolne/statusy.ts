/**
 * Wygląd statusów (PLAN-PROJEKTU §6): każdy status ma kolor I kształt I etykietę,
 * więc nic nie zależy wyłącznie od koloru (C6).
 */
import type { MeterStatus, Powod, Status, Wynik } from "./kontrakt";
import { KOLOR } from "./paleta";

export type Ksztalt =
  | "kolo"
  | "trojkat"
  | "kwadrat"
  | "obrys-kwadrat"
  | "obrys-kolo"
  | "krzyzyk"
  | "kreskowanie"
  | "ptaszek"
  | "ptaszek-kolo";

export interface Wyglad {
  /** klucz używany w legendzie i w testach */
  klucz: string;
  kolor: string;
  ksztalt: Ksztalt;
  etykieta: string;
}

export const WYGLADY = {
  aktywnoscStrefa: {
    klucz: "aktywnoscStrefa",
    kolor: KOLOR.czerwony,
    ksztalt: "kolo",
    etykieta: "KTOŚ MÓGŁ ZOSTAĆ (strefa ewakuacji)",
  },
  aktywnosc: { klucz: "aktywnosc", kolor: KOLOR.zielony, ksztalt: "kolo", etykieta: "Poza strefą: zużycie wody (bez działań)" },
  wyciek: { klucz: "wyciek", kolor: KOLOR.zolty, ksztalt: "trojkat", etykieta: "Wyciek – nie człowiek" },
  cisza: { klucz: "cisza", kolor: KOLOR.szary, ksztalt: "obrys-kwadrat", etykieta: "Cisza (brak zużycia)" },
  bezWody: { klucz: "bezWody", kolor: KOLOR.szary, ksztalt: "kreskowanie", etykieta: "Budynek bez wody" },
  czeka: { klucz: "czeka", kolor: KOLOR.bialy, ksztalt: "obrys-kolo", etykieta: "Za mało danych – czeka na kolejny przejazd" },
  brakDanych: { klucz: "brakDanych", kolor: KOLOR.szary, ksztalt: "krzyzyk", etykieta: "Brak danych – przejedź bliżej" },
  sprawdzoneOsoba: {
    klucz: "sprawdzoneOsoba",
    kolor: KOLOR.pomarancz,
    ksztalt: "ptaszek",
    etykieta: "Sprawdzone: osoba była",
  },
  sprawdzonePuste: {
    klucz: "sprawdzonePuste",
    kolor: KOLOR.niebieski,
    ksztalt: "ptaszek-kolo",
    etykieta: "Sprawdzone: nikogo",
  },
} as const satisfies Record<string, Wyglad>;

/** Wynik zamkniętej wizyty → wygląd „sprawdzone”. Każdy wynik poza NIKOGO znaczy, że ktoś był. */
export function wygladWizyty(wynik: Wynik): Wyglad {
  return wynik === "NIKOGO" ? WYGLADY.sprawdzonePuste : WYGLADY.sprawdzoneOsoba;
}

/**
 * Wygląd mieszkania na mapie i w przekroju. Gdy załoga sprawdziła mieszkanie (zamknięta wizyta bez
 * nowego zadania), pokazujemy wynik wizyty zamiast odczytu radiowego, np. „Sprawdzone: osoba była”.
 */
export function wygladStatusu(m: Pick<MeterStatus, "status" | "inEvacZone">, wizyta: Wynik | null = null): Wyglad {
  if (wizyta) return wygladWizyty(wizyta);
  switch (m.status) {
    case "AKTYWNOSC":
      return m.inEvacZone ? WYGLADY.aktywnoscStrefa : WYGLADY.aktywnosc;
    case "WYCIEK":
      return WYGLADY.wyciek;
    case "CISZA":
      return WYGLADY.cisza;
    case "BUDYNEK_BEZ_WODY":
      return WYGLADY.bezWody;
    case "CZEKA":
      return WYGLADY.czeka;
    case "BRAK_DANYCH":
      return WYGLADY.brakDanych;
  }
}

/** Waga do wyboru „najważniejszego” statusu w budynku — wyższa = ważniejsza dla sztabu. */
export function wagaWygladu(w: Wyglad): number {
  const wagi: Record<string, number> = {
    aktywnoscStrefa: 100,
    brakDanych: 60,
    wyciek: 50,
    czeka: 40,
    bezWody: 30,
    cisza: 20,
    sprawdzoneOsoba: 15,
    sprawdzonePuste: 15,
    aktywnosc: 10,
  };
  return wagi[w.klucz] ?? 0;
}

export interface PodsumowanieBudynku {
  /** najważniejszy wygląd w budynku albo null, gdy brak odczytów */
  glowny: Wyglad | null;
  bezWody: boolean;
  /** liczba liczników w każdym wyglądzie, posortowana malejąco wg wagi */
  liczniki: { wyglad: Wyglad; liczba: number }[];
  razem: number;
}

export function podsumujBudynek(
  liczniki: (Pick<MeterStatus, "status" | "inEvacZone"> & { wizyta?: Wynik | null })[],
  statusBudynku: Status | null,
): PodsumowanieBudynku {
  const mapa = new Map<string, { wyglad: Wyglad; liczba: number }>();
  for (const m of liczniki) {
    const w = wygladStatusu(m, m.wizyta ?? null);
    const e = mapa.get(w.klucz);
    if (e) e.liczba += 1;
    else mapa.set(w.klucz, { wyglad: w, liczba: 1 });
  }
  const lista = [...mapa.values()].sort((a, b) => wagaWygladu(b.wyglad) - wagaWygladu(a.wyglad));
  const bezWody = statusBudynku === "BUDYNEK_BEZ_WODY";
  return {
    glowny: bezWody ? WYGLADY.bezWody : (lista[0]?.wyglad ?? null),
    bezWody,
    liczniki: lista,
    razem: liczniki.length,
  };
}

/** Nazwy priorytetów zadań – wspólne dla listy wizyt w sztabie i aplikacji ekipy. */
export const OPIS_PRIORYTETU: Record<1 | 2 | 3, string> = {
  1: "Natychmiast",
  2: "Pilne",
  3: "Informacja",
};

export const OPIS_POWODU: Record<Powod, string> = {
  STREFA_AKTYWNOSC: "Zużycie wody po nakazie ewakuacji – ktoś mógł zostać",
  WYCIEK: "Wyciek w strefie (informacja dla wodociągów)",
  AKTYWNOSC_PO_WIZYCIE: "Aktywność po wizycie „nikogo”",
};

export interface WygladWyniku {
  etykieta: string;
  opis: string;
  kolor: string;
  symbol: string;
}

export const WYNIK_UI: Record<Wynik, WygladWyniku> = {
  OK: { etykieta: "OK", opis: "Osoba bezpieczna", kolor: KOLOR.zielony, symbol: "✓" },
  POMOC: { etykieta: "OSOBA BYŁA", opis: "Ktoś był w mieszkaniu, zajęliśmy się nim", kolor: KOLOR.pomarancz, symbol: "●" },
  KARETKA: { etykieta: "KARETKA", opis: "Zagrożenie życia", kolor: KOLOR.czerwony, symbol: "✚" },
  NIKOGO: { etykieta: "NIKOGO", opis: "Mieszkanie puste albo nikt nie otworzył", kolor: KOLOR.szary, symbol: "∅" },
};
