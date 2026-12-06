/** Kształty statusów jako SVG (ten sam kod dla Reacta i dla ikon Leafleta). */
import type { Ksztalt } from "./statusy";

export const ID_KRESKOWANIA = "wzor-kreskowanie";

export function svgKsztaltu(ksztalt: Ksztalt, kolor: string, rozmiar = 20): string {
  const s = rozmiar;
  const k = 2.5; // grubość obrysu
  const wnetrze = (() => {
    switch (ksztalt) {
      case "kolo":
        return `<circle cx="10" cy="10" r="8" fill="${kolor}"/>`;
      case "obrys-kolo":
        return `<circle cx="10" cy="10" r="7.5" fill="none" stroke="${kolor}" stroke-width="${k}"/>`;
      case "trojkat":
        return `<polygon points="10,1.5 19,18 1,18" fill="${kolor}"/>`;
      case "kwadrat":
        return `<rect x="2" y="2" width="16" height="16" fill="${kolor}"/>`;
      case "obrys-kwadrat":
        return `<rect x="3" y="3" width="14" height="14" fill="none" stroke="${kolor}" stroke-width="${k}"/>`;
      case "krzyzyk":
        return `<path d="M3 3 L17 17 M17 3 L3 17" stroke="${kolor}" stroke-width="3" stroke-linecap="round"/>`;
      case "kreskowanie":
        return (
          `<rect x="2" y="2" width="16" height="16" fill="none" stroke="${kolor}" stroke-width="2"/>` +
          `<path d="M2 10 L10 2 M2 18 L18 2 M10 18 L18 10" stroke="${kolor}" stroke-width="2"/>`
        );
      case "ptaszek":
        return `<path d="M3 10.5 L8 15.5 L17 4.5" fill="none" stroke="${kolor}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`;
      case "ptaszek-kolo":
        return (
          `<circle cx="10" cy="10" r="8" fill="none" stroke="${kolor}" stroke-width="2"/>` +
          `<path d="M6 10.5 L9 13.5 L14.5 7" fill="none" stroke="${kolor}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
        );
    }
  })();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 20 20" aria-hidden="true" focusable="false">${wnetrze}</svg>`;
}
