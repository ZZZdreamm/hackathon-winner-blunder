/** Przekrój bloku (C3): siatka piętro × lokal, klatki obok siebie, szczegóły wybranego lokalu. */
import { useEffect } from "react";
import type { MeterStatus, Status } from "../wspolne/kontrakt";
import type { Budynek } from "../wspolne/mapa";
import { nazwaPietra, numerLokalu, polozenieLokalu } from "../wspolne/lokale";
import { WYNIK_UI, wygladStatusu } from "../wspolne/statusy";
import type { WynikWizyty } from "./raport";
import { Ikona } from "../wspolne/Ikona";
import { godzina, ileTemu } from "../wspolne/czas";

interface Props {
  budynek: Budynek;
  liczniki: MeterStatus[];
  /** mieszkania sprawdzone przez załogę (meterId → wynik wizyty) */
  wizyty: ReadonlyMap<string, WynikWizyty>;
  statusBudynku: Status | null;
  wybranyLokal: string | null;
  simTime: string | null;
  naWybierzLokal: (apartment: string) => void;
  naZamknij: () => void;
}

export function Przekroj({ budynek, liczniki, wizyty, statusBudynku, wybranyLokal, simTime, naWybierzLokal, naZamknij }: Props) {
  useEffect(() => {
    const naKlawisz = (e: KeyboardEvent): void => {
      if (e.key === "Escape") naZamknij();
    };
    window.addEventListener("keydown", naKlawisz);
    return () => window.removeEventListener("keydown", naKlawisz);
  }, [naZamknij]);

  // Jeden lokal może mieć kilka liczników (zimna/ciepła woda) — pokazujemy najważniejszy status.
  const wgLokalu = new Map<string, MeterStatus[]>();
  const pozaUkladem: MeterStatus[] = [];
  for (const m of liczniki) {
    if (polozenieLokalu(budynek, m.apartment)) {
      const lista = wgLokalu.get(m.apartment) ?? [];
      lista.push(m);
      wgLokalu.set(m.apartment, lista);
    } else pozaUkladem.push(m);
  }
  const najwazniejszy = (lista: MeterStatus[]): MeterStatus =>
    lista.reduce((a, b) => (priorytetStatusu(b) > priorytetStatusu(a) ? b : a));

  const pietra = Array.from({ length: budynek.floors }, (_, i) => budynek.floors - 1 - i);
  const klatki = Array.from({ length: budynek.staircases }, (_, i) => i + 1);
  const pozycje = Array.from({ length: budynek.aptsPerFloor }, (_, i) => i + 1);
  const wybrane = wybranyLokal ? (wgLokalu.get(wybranyLokal) ?? []) : [];

  return (
    <section className="przekroj" aria-label={`Przekrój: ${budynek.label}`}>
      <header className="przekroj-naglowek">
        <h2>
          {budynek.label}
          {statusBudynku === "BUDYNEK_BEZ_WODY" && <span className="plakietka plakietka-szara">BUDYNEK BEZ WODY</span>}
        </h2>
        <button type="button" className="przycisk-ikona" onClick={naZamknij} aria-label="Zamknij przekrój" title="Zamknij (Esc)">
          ✕
        </button>
      </header>
      <div
        className="przekroj-siatka"
        role="grid"
        aria-label="Lokale"
        style={{ ["--kolumny" as string]: String(budynek.staircases * budynek.aptsPerFloor) }}
      >
        <div className="przekroj-wiersz przekroj-klatki" role="row">
          <span className="przekroj-pietro" />
          {klatki.map((k) => (
            <span key={k} className="przekroj-klatka" style={{ gridColumn: `span ${budynek.aptsPerFloor}` }}>
              Klatka {k}
            </span>
          ))}
        </div>
        {pietra.map((p) => (
          <div key={p} className="przekroj-wiersz" role="row">
            <span className="przekroj-pietro">{p === 0 ? "P" : p}</span>
            {klatki.flatMap((k) =>
              pozycje.map((poz) => {
                const nr = String(numerLokalu(budynek, { staircase: k, floor: p, position: poz }));
                const lista = wgLokalu.get(nr);
                const m = lista ? najwazniejszy(lista) : null;
                const w = m ? wygladStatusu(m, wizyty.get(m.meterId)?.wynik ?? null) : null;
                const wybrany = nr === wybranyLokal;
                return (
                  <button
                    key={`${k}-${poz}`}
                    type="button"
                    role="gridcell"
                    className={`lokal${wybrany ? " wybrany" : ""}${w ? "" : " lokal-pusty"}`}
                    style={w ? { ["--kolor" as string]: w.kolor } : undefined}
                    onClick={() => naWybierzLokal(nr)}
                    aria-label={`Mieszkanie ${nr}, ${nazwaPietra(p)}: ${w ? w.etykieta : "brak odczytu"}`}
                    aria-pressed={wybrany}
                  >
                    <span className="lokal-numer">{nr}</span>
                    {w && <Ikona wyglad={w} rozmiar={18} />}
                  </button>
                );
              }),
            )}
          </div>
        ))}
      </div>
      {pozaUkladem.length > 0 && (
        <p className="przekroj-uwaga">
          Liczniki spoza układu budynku: {pozaUkladem.map((m) => `m. ${m.apartment}`).join(", ")}
        </p>
      )}
      <div className="przekroj-szczegoly" aria-live="polite">
        {wybranyLokal === null ? (
          <p className="przekroj-uwaga">Wybierz mieszkanie, aby zobaczyć szczegóły.</p>
        ) : wybrane.length === 0 ? (
          <p>
            <b>m. {wybranyLokal}</b> – brak odczytu z tego mieszkania.
          </p>
        ) : (
          wybrane.map((m) => <SzczegolyLicznika key={m.meterId} m={m} wizyta={wizyty.get(m.meterId) ?? null} simTime={simTime} />)
        )}
      </div>
    </section>
  );
}

function priorytetStatusu(m: MeterStatus): number {
  const kolejnosc: Record<Status, number> = {
    AKTYWNOSC: m.inEvacZone ? 6 : 1,
    CISZA: 2,
    BRAK_DANYCH: 4,
    WYCIEK: 3,
    CZEKA: 2,
    BUDYNEK_BEZ_WODY: 1,
  };
  return kolejnosc[m.status];
}

function SzczegolyLicznika({ m, wizyta, simTime }: { m: MeterStatus; wizyta: WynikWizyty | null; simTime: string | null }) {
  const w = wygladStatusu(m, wizyta?.wynik ?? null);
  const odczyt = wygladStatusu(m);
  return (
    <div className="szczegoly-licznika">
      <p className="szczegoly-tytul">
        <Ikona wyglad={w} />
        <b>
          m. {m.apartment}, {nazwaPietra(m.floor)}
        </b>
        <span style={{ color: w.kolor }}>{w.etykieta}</span>
      </p>
      <dl>
        {wizyta && (
          <>
            <dt>Wizyta załogi</dt>
            <dd>
              {WYNIK_UI[wizyta.wynik].etykieta} · {godzina(wizyta.czasWizyty)} ({wizyta.taskId})
            </dd>
            <dt>Odczyt radiowy</dt>
            <dd>{odczyt.etykieta}</dd>
          </>
        )}
        <dt>Licznik</dt>
        <dd>{m.meterId}</dd>
        <dt>Pewność</dt>
        <dd>{m.confidence === "WYSOKA" ? "wysoka" : "średnia"}</dd>
        <dt>Przyrost</dt>
        <dd>{m.deltaL === null ? "–" : `${m.deltaL} l w ${m.deltaH ?? "?"} h`}</dd>
        <dt>Ostatnia aktywność</dt>
        <dd>{m.lastActivity ? `${godzina(m.lastActivity)} (${ileTemu(m.lastActivity, simTime)})` : "–"}</dd>
        <dt>Ostatni odbiór</dt>
        <dd>{godzina(m.lastSeen)}</dd>
        <dt>Przejazdy</dt>
        <dd>{m.passes.length ? m.passes.join(", ") : "–"}</dd>
        <dt>Strefa ewakuacji</dt>
        <dd>{m.inEvacZone ? "tak" : "nie"}</dd>
      </dl>
    </div>
  );
}
