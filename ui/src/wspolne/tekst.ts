/** Polska odmiana po liczebniku: 1 → jedna, 2–4 (poza 12–14) → kilka, reszta → wiele. */
export function odmiana(n: number, jedna: string, kilka: string, wiele: string): string {
  const abs = Math.abs(n);
  if (abs === 1) return jedna;
  const d = abs % 10;
  const s = abs % 100;
  return d >= 2 && d <= 4 && (s < 12 || s > 14) ? kilka : wiele;
}
