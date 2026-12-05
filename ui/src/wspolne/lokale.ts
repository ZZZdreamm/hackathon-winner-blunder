/**
 * Numeracja lokali w bloku: ciągła przez wszystkie klatki, piętra od 0 (parter).
 *   numer = (klatka − 1) · piętra · lokaleNaPiętrze + piętro · lokaleNaPiętrze + pozycja
 * Zgodne z przykładem z KONTRAKT §4.1: blok A, klatka 1, piętro 1, lokal 5.
 * MeterStatus (§5.1) nie ma pola klatki, więc przekrój budynku wylicza ją z numeru lokalu.
 */

export interface UkladBudynku {
  staircases: number;
  floors: number;
  aptsPerFloor: number;
}

export interface PolozenieLokalu {
  staircase: number;
  floor: number;
  /** pozycja na piętrze w obrębie klatki, 1…aptsPerFloor */
  position: number;
}

export function liczbaLokali(u: UkladBudynku): number {
  return u.staircases * u.floors * u.aptsPerFloor;
}

export function numerLokalu(u: UkladBudynku, p: PolozenieLokalu): number {
  return (p.staircase - 1) * u.floors * u.aptsPerFloor + p.floor * u.aptsPerFloor + p.position;
}

/** Położenie lokalu z numeru; `null`, gdy numer nie jest liczbą z zakresu budynku. */
export function polozenieLokalu(u: UkladBudynku, apartment: string): PolozenieLokalu | null {
  if (!/^\d+$/.test(apartment)) return null;
  const n = Number(apartment);
  if (n < 1 || n > liczbaLokali(u)) return null;
  const naKlatke = u.floors * u.aptsPerFloor;
  const wKlatce = (n - 1) % naKlatke;
  return {
    staircase: Math.floor((n - 1) / naKlatke) + 1,
    floor: Math.floor(wKlatce / u.aptsPerFloor),
    position: (wKlatce % u.aptsPerFloor) + 1,
  };
}

export function nazwaPietra(floor: number): string {
  return floor === 0 ? "parter" : `piętro ${floor}`;
}
