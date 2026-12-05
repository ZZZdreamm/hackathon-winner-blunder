import type { Wyglad } from "./statusy";
import { ID_KRESKOWANIA, svgKsztaltu } from "./ksztalty";
import { KOLOR } from "./paleta";

export function Ikona({ wyglad, rozmiar = 22 }: { wyglad: Wyglad; rozmiar?: number }) {
  return (
    <span
      className="ikona"
      // SVG pochodzi wyłącznie z naszej funkcji i stałych kolorów — brak danych z zewnątrz.
      dangerouslySetInnerHTML={{ __html: svgKsztaltu(wyglad.ksztalt, wyglad.kolor, rozmiar) }}
    />
  );
}

/** Ukryte definicje SVG (wzór kreskowania budynku bez wody) — wstawiane raz na stronę. */
export function DefinicjeSvg() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
      <defs>
        <pattern id={ID_KRESKOWANIA} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="8" height="8" fill="#2a3038" />
          <line x1="0" y1="0" x2="0" y2="8" stroke={KOLOR.szary} strokeWidth="3" />
        </pattern>
      </defs>
    </svg>
  );
}
