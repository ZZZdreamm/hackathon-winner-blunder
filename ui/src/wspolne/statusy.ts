/**
 * Wygląd statusów (PLAN-PROJEKTU §6): każdy status ma kolor I kształt I etykietę,
 * więc nic nie zależy wyłącznie od koloru (C6).
 */
import type { KategoriaMops, MeterStatus, Powod, Status, Wynik } from "./kontrakt";
import { KOLOR } from "./paleta";

export type Ksztalt =
  | "kolo"
  | "trojkat"
  | "kwadrat"
  | "obrys-kwadrat"
  | "obrys-kolo"
  | "krzyzyk"
  | "kreskowanie";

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
    etykieta: "KTOŚ ZOSTAŁ (strefa ewakuacji)",
  },
  aktywnosc: { klucz: "aktywnosc", kolor: KOLOR.zielony, ksztalt: "kolo", etykieta: "Aktywność – ktoś jest" },
  wyciek: { klucz: "wyciek", kolor: KOLOR.zolty, ksztalt: "trojkat", etykieta: "Wyciek – nie człowiek" },
  ciszaMops: { klucz: "ciszaMops", kolor: KOLOR.fiolet, ksztalt: "kwadrat", etykieta: "Cisza – osoba z listy MOPS" },
  cisza: { klucz: "cisza", kolor: KOLOR.szary, ksztalt: "obrys-kwadrat", etykieta: "Cisza (brak zużycia)" },
  bezWody: { klucz: "bezWody", kolor: KOLOR.szary, ksztalt: "kreskowanie", etykieta: "Budynek bez wody" },
  czeka: { klucz: "czeka", kolor: KOLOR.bialy, ksztalt: "obrys-kolo", etykieta: "Czeka na 2. przejazd" },
  brakDanych: { klucz: "brakDanych", kolor: KOLOR.szary, ksztalt: "krzyzyk", etykieta: "Brak danych – przejedź bliżej" },
} as const satisfies Record<string, Wyglad>;

export function wygladStatusu(m: Pick<MeterStatus, "status" | "inEvacZone" | "mops">): Wyglad {
  switch (m.status) {
    case "AKTYWNOSC":
      return m.inEvacZone ? WYGLADY.aktywnoscStrefa : WYGLADY.aktywnosc;
    case "WYCIEK":
      return WYGLADY.wyciek;
    case "CISZA":
      return m.mops ? WYGLADY.ciszaMops : WYGLADY.cisza;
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
    ciszaMops: 90,
    brakDanych: 60,
    wyciek: 50,
    czeka: 40,
    bezWody: 30,
    cisza: 20,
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
  liczniki: Pick<MeterStatus, "status" | "inEvacZone" | "mops">[],
  statusBudynku: Status | null,
): PodsumowanieBudynku {
  const mapa = new Map<string, { wyglad: Wyglad; liczba: number }>();
  for (const m of liczniki) {
    const w = wygladStatusu(m);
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

export const OPIS_POWODU: Record<Powod, string> = {
  STREFA_AKTYWNOSC: "Ktoś został w strefie ewakuacji",
  MOPS_CISZA: "Osoba z listy MOPS – cisza",
  MOPS_BRAK_DANYCH: "Osoba z listy MOPS – brak danych",
  WYCIEK: "Wyciek w strefie (informacja dla wodociągów)",
  AKTYWNOSC_PO_WIZYCIE: "Aktywność po wizycie „nikogo”",
};

export const OPIS_MOPS: Record<KategoriaMops, string> = {
  SAMOTNY_SENIOR: "samotny senior",
  NIEPELNOSPRAWNOSC: "niepełnosprawność",
  OPIEKA_DOMOWA: "opieka domowa",
};

export interface WygladWyniku {
  etykieta: string;
  opis: string;
  kolor: string;
  symbol: string;
}

export const WYNIK_UI: Record<Wynik, WygladWyniku> = {
  OK: { etykieta: "OK", opis: "Osoba bezpieczna", kolor: KOLOR.zielony, symbol: "✓" },
  POMOC: { etykieta: "POMOC", opis: "Potrzebuje ewakuacji lub zaopatrzenia", kolor: KOLOR.pomarancz, symbol: "!" },
  KARETKA: { etykieta: "KARETKA", opis: "Zagrożenie życia", kolor: KOLOR.czerwony, symbol: "✚" },
  NIKOGO: { etykieta: "NIKOGO", opis: "Nikt nie otworzył", kolor: KOLOR.szary, symbol: "∅" },
};
