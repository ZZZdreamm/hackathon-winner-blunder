import { WYGLADY } from "../wspolne/statusy";
import { Ikona } from "../wspolne/Ikona";

export function Legenda() {
  return (
    <section className="legenda" aria-label="Legenda">
      <h2>Legenda</h2>
      <ul>
        {Object.values(WYGLADY).map((w) => (
          <li key={w.klucz}>
            <Ikona wyglad={w} />
            <span>{w.etykieta}</span>
          </li>
        ))}
        <li>
          <span className="legenda-woz">WÓZ</span>
          <span>wóz z odbiornikiem, okrąg = zasięg 300 m</span>
        </li>
        <li>
          <span className="legenda-strefa" />
          <span>strefa ewakuacji</span>
        </li>
      </ul>
    </section>
  );
}
