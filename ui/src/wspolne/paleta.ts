/**
 * System wizualny (zadanie C6): ciemne tło, kontrast ≥ 7:1 (WCAG AAA) dla wszystkich kolorów
 * używanych do tekstu i symboli. Sprawdza to test tests/paleta.test.ts.
 */

export const TLO = "#0b0f14";
export const TLO_PANELU = "#151b23";
export const TLO_KARTY = "#1d2530";

export const KOLOR = {
  tekst: "#ffffff",
  tekstDrugi: "#c4c9d1",
  czerwony: "#ff9999",
  zielony: "#5ee07a",
  zolty: "#ffd84d",
  fiolet: "#d6a6ff",
  szary: "#c4c9d1",
  bialy: "#ffffff",
  niebieski: "#7cc4ff",
  pomarancz: "#ffb36b",
} as const;

export type NazwaKoloru = keyof typeof KOLOR;

function kanal(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Względna luminancja koloru #rrggbb (WCAG 2.x). */
export function luminancja(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`Niepoprawny kolor: ${hex}`);
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((h) => kanal(parseInt(h, 16)));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function kontrast(a: string, b: string): number {
  const [j, c] = [luminancja(a), luminancja(b)].sort((x, y) => y - x);
  return (j! + 0.05) / (c! + 0.05);
}
