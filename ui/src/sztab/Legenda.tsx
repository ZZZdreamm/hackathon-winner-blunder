import { WYGLADY } from "../wspolne/statusy";
import { Ikona } from "../wspolne/Ikona";

export function Legenda() {
  return (
    <details className="legenda" aria-label="Legenda">
      <summary>Legenda</summary>
      <ul>
        {Object.values(WYGLADY).map((w) => (
          <li key={w.klucz}>
            <Ikona wyglad={w} />
            <span>{w.etykieta}</span>
          </li>
        ))}
        <li>
          <span className="legenda-woz">WÓZ</span>
          <span>zasięg odbiornika 300 m</span>
        </li>
        <li>
          <span className="legenda-strefa" />
          <span>strefa ewakuacji</span>
        </li>
      </ul>
    </details>
  );
}
