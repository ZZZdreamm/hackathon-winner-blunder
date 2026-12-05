/** Proste obliczenia geograficzne (WGS84) — bez zależności, działa offline. */

export type LonLat = [number, number];

const R_ZIEMI_M = 6_371_000;
const rad = (st: number): number => (st * Math.PI) / 180;

/** Odległość po kole wielkim w metrach. */
export function odlegloscM(a: LonLat, b: LonLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R_ZIEMI_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Czy punkt leży wewnątrz pierścienia (ray casting). Pierścień może, ale nie musi być domknięty. */
export function punktWWielokacie(p: LonLat, pierscien: LonLat[]): boolean {
  let wewnatrz = false;
  for (let i = 0, j = pierscien.length - 1; i < pierscien.length; j = i++) {
    const [xi, yi] = pierscien[i]!;
    const [xj, yj] = pierscien[j]!;
    const przecina = yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi;
    if (przecina) wewnatrz = !wewnatrz;
  }
  return wewnatrz;
}

/** Środek ciężkości wierzchołków pierścienia (bez powtórzonego punktu domykającego). */
export function srodek(pierscien: LonLat[]): LonLat {
  const pkt = domkniety(pierscien) ? pierscien.slice(0, -1) : pierscien;
  if (pkt.length === 0) throw new Error("Pusty pierścień");
  const suma = pkt.reduce<LonLat>((acc, [x, y]) => [acc[0] + x, acc[1] + y], [0, 0]);
  return [suma[0] / pkt.length, suma[1] / pkt.length];
}

export function domkniety(linia: LonLat[]): boolean {
  if (linia.length < 2) return false;
  const a = linia[0]!;
  const b = linia[linia.length - 1]!;
  return a[0] === b[0] && a[1] === b[1];
}

/** Długość łamanej w metrach. */
export function dlugoscM(linia: LonLat[]): number {
  let suma = 0;
  for (let i = 1; i < linia.length; i++) suma += odlegloscM(linia[i - 1]!, linia[i]!);
  return suma;
}

/** Punkt na łamanej po przejechaniu `metry` od początku (obcięty do końca łamanej). */
export function punktNaLinii(linia: LonLat[], metry: number): LonLat {
  if (linia.length === 0) throw new Error("Pusta linia");
  let pozostalo = Math.max(0, metry);
  for (let i = 1; i < linia.length; i++) {
    const a = linia[i - 1]!;
    const b = linia[i]!;
    const odc = odlegloscM(a, b);
    if (pozostalo <= odc && odc > 0) {
      const t = pozostalo / odc;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    pozostalo -= odc;
  }
  return linia[linia.length - 1]!;
}

/** Najmniejsza odległość punktu od łamanej (próbkowanie co ~5 m — wystarczy na skalę osiedla). */
export function odlegloscOdLiniiM(p: LonLat, linia: LonLat[]): number {
  let min = Infinity;
  const dl = dlugoscM(linia);
  for (let m = 0; m <= dl; m += 5) min = Math.min(min, odlegloscM(p, punktNaLinii(linia, m)));
  return Math.min(min, odlegloscM(p, linia[linia.length - 1]!));
}
