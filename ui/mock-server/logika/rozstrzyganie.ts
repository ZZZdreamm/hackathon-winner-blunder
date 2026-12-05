/**
 * Reguły rozstrzygania raportów ekip — KONTRAKT §6.3. Czysta funkcja (bez I/O), używana przez
 * makietę serwera; osoba B może ją przenieść do odbiornika 1:1.
 */
import { RANGA_WYNIKU, type StanZadania, type Wynik, type Zdarzenie } from "../../src/wspolne/kontrakt";

export interface WynikRozstrzygniecia {
  outcome: Wynik | null;
  state: StanZadania;
  conflict: boolean;
}

/** Porównanie wg reguł 1–2: ważniejszy wynik, potem późniejszy deviceTime, potem deviceId alfabetycznie. */
export function lepszeZdarzenie(a: Zdarzenie, b: Zdarzenie): Zdarzenie {
  const ranga = RANGA_WYNIKU[a.outcome] - RANGA_WYNIKU[b.outcome];
  if (ranga !== 0) return ranga > 0 ? a : b;
  const czas = Date.parse(a.deviceTime) - Date.parse(b.deviceTime);
  if (czas !== 0) return czas > 0 ? a : b;
  return a.deviceId.localeCompare(b.deviceId) <= 0 ? a : b;
}

export function rozstrzygnij(historia: readonly Zdarzenie[]): WynikRozstrzygniecia {
  const jestDecyzjaSztabu = (e: Zdarzenie): boolean => e.resolve === true && e.deviceId === "SZTAB";
  const raporty = historia.filter((e) => !jestDecyzjaSztabu(e));
  // Sprzeczność: różne wyniki od różnych urządzeń (reguła 3).
  const conflict = raporty.some((a, i) =>
    raporty.slice(i + 1).some((b) => a.deviceId !== b.deviceId && a.outcome !== b.outcome),
  );

  // Rozstrzygnięcie sztabu ma pierwszeństwo przed regułą 1 — wygrywa najnowsze (wg serverSeq).
  const decyzje = historia.filter(jestDecyzjaSztabu);
  if (decyzje.length > 0) {
    const ostatnia = decyzje.reduce((a, b) => ((b.serverSeq ?? 0) >= (a.serverSeq ?? 0) ? b : a));
    return { outcome: ostatnia.outcome, state: "ZAMKNIETE", conflict };
  }
  if (raporty.length === 0) return { outcome: null, state: "OTWARTE", conflict: false };
  const najlepsze = raporty.reduce(lepszeZdarzenie);
  return { outcome: najlepsze.outcome, state: conflict ? "KONFLIKT" : "ZAMKNIETE", conflict };
}
