/**
 * Mieszkania do sprawdzenia (C4) na laptopie w wozie: P1/P3 z analizy odczytów. Pracownik po powrocie
 * do wozu wpisuje wynik wizyty (OK / POMOC / KARETKA / NIKOGO) bezpośrednio tutaj — bez telefonów.
 * Konflikty (KONTRAKT §6.3) zostają obsłużone, gdyby zgłoszenia przyszły z kilku urządzeń.
 */
import { useState } from "react";
import { WYNIKI, type Wynik, type Zadanie } from "../wspolne/kontrakt";
import { OPIS_POWODU, WYNIK_UI } from "../wspolne/statusy";
import { nazwaPietra } from "../wspolne/lokale";
import { godzina } from "../wspolne/czas";
import { zadaniaWgPriorytetu } from "./stan";
import { odmiana } from "../wspolne/tekst";

interface Props {
  zadania: Zadanie[];
  wybraneZadanie: string | null;
  naWybierz: (z: Zadanie) => void;
  naRozstrzygnij: (z: Zadanie, wynik: Wynik) => Promise<void>;
  naZapiszWynik: (z: Zadanie, wynik: Wynik) => Promise<void>;
}

const OPIS_PRIORYTETU: Record<1 | 2 | 3, string> = {
  1: "P1 – natychmiast",
  2: "P2 – pilne",
  3: "P3 – informacja",
};

export function adresZadania(z: Pick<Zadanie, "buildingId" | "staircase" | "floor" | "apartment">): string {
  // Twarde spacje: „m. 22” i „kl. 1” nie rozrywają się na końcu linii w wąskiej kolumnie.
  return `Blok ${z.buildingId}, kl.\u00a0${z.staircase}, ${nazwaPietra(z.floor)}, m.\u00a0${z.apartment}`;
}

export function ListaWizyt({ zadania, wybraneZadanie, naWybierz, naRozstrzygnij, naZapiszWynik }: Props) {
  const grupy = zadaniaWgPriorytetu(zadania);
  const otwarte = zadania.filter((z) => z.state !== "ZAMKNIETE").length;
  return (
    <section className="lista-wizyt" aria-label="Mieszkania do sprawdzenia">
      <h2>
        Mieszkania do sprawdzenia{" "}
        <span className="licznik-wizyt">{otwarte} {odmiana(otwarte, "otwarte", "otwarte", "otwartych")}</span>
      </h2>
      {zadania.length === 0 && <p className="pusto">Brak mieszkań do sprawdzenia. Pojawią się po analizie przejazdu.</p>}
      {([1, 2, 3] as const).map((p) =>
        grupy[p].length === 0 ? null : (
          <div key={p} className={`grupa-wizyt grupa-p${p}`}>
            <h3>{OPIS_PRIORYTETU[p]}</h3>
            <ol>
              {grupy[p].map((z) => (
                <li key={z.taskId}>
                  <KartaZadania
                    z={z}
                    wybrane={z.taskId === wybraneZadanie}
                    naWybierz={naWybierz}
                    naRozstrzygnij={naRozstrzygnij}
                    naZapiszWynik={naZapiszWynik}
                  />
                </li>
              ))}
            </ol>
          </div>
        ),
      )}
    </section>
  );
}

function KartaZadania({
  z,
  wybrane,
  naWybierz,
  naRozstrzygnij,
  naZapiszWynik,
}: {
  z: Zadanie;
  wybrane: boolean;
  naWybierz: (z: Zadanie) => void;
  naRozstrzygnij: (z: Zadanie, wynik: Wynik) => Promise<void>;
  naZapiszWynik: (z: Zadanie, wynik: Wynik) => Promise<void>;
}) {
  const [blad, setBlad] = useState<string | null>(null);
  const [wysylanie, setWysylanie] = useState(false);
  const wynik = z.outcome ? WYNIK_UI[z.outcome] : null;
  const wyslij = async (w: Wynik, akcja: (z: Zadanie, w: Wynik) => Promise<void>): Promise<void> => {
    setWysylanie(true);
    setBlad(null);
    try {
      await akcja(z, w);
    } catch (e) {
      setBlad(e instanceof Error ? e.message : String(e));
    } finally {
      setWysylanie(false);
    }
  };
  return (
    <div className={`karta-zadania stan-${z.state.toLowerCase()}${wybrane ? " wybrana" : ""}`}>
      <button type="button" className="karta-zadania-glowna" onClick={() => naWybierz(z)} aria-pressed={wybrane}>
        <span className="karta-adres">{adresZadania(z)}</span>
        <span className="karta-powod">{OPIS_POWODU[z.reason]}</span>
        <span className="karta-stan">
          {z.state === "OTWARTE" && <span className="plakietka plakietka-otwarte">OTWARTE · od {godzina(z.createdAt)}</span>}
          {z.state === "ZAMKNIETE" && wynik && (
            <span className="plakietka" style={{ borderColor: wynik.kolor, color: wynik.kolor }}>
              {wynik.symbol} {wynik.etykieta} – {wynik.opis}
            </span>
          )}
          {z.state === "ZAMKNIETE" && !wynik && <span className="plakietka plakietka-szara">ZAMKNIĘTE</span>}
          {z.state === "KONFLIKT" && <span className="plakietka plakietka-konflikt">⚠ SPRZECZNE RAPORTY</span>}
          {z.conflict && z.state !== "KONFLIKT" && <span className="plakietka plakietka-szara">były sprzeczne raporty</span>}
        </span>
      </button>
      {z.history.length > 0 && (
        <ul className="historia" aria-label="Historia raportów">
          {z.history.map((e) => (
            <li key={e.eventId}>
              {godzina(e.deviceTime)} · {e.deviceId}: <b style={{ color: WYNIK_UI[e.outcome].kolor }}>{e.outcome}</b>
              {e.resolve ? " (rozstrzygnięcie)" : ""}
            </li>
          ))}
        </ul>
      )}
      {z.state === "KONFLIKT" && (
        <div className="rozstrzygniecie">
          <p>Rozstrzygnij jako szef sztabu:</p>
          <div className="rozstrzygniecie-przyciski">
            {WYNIKI.map((w) => (
              <button
                key={w}
                type="button"
                className="przycisk"
                style={{ borderColor: WYNIK_UI[w].kolor }}
                disabled={wysylanie}
                onClick={() => void wyslij(w, naRozstrzygnij)}
              >
                {WYNIK_UI[w].symbol} {WYNIK_UI[w].etykieta}
              </button>
            ))}
          </div>
        </div>
      )}
      {z.state !== "KONFLIKT" && (z.state === "OTWARTE" || wybrane) && (
        <div className="wynik-wizyty">
          <p>{z.state === "OTWARTE" ? "Wynik wizyty:" : "Popraw wynik wizyty:"}</p>
          <div className="wynik-wizyty-przyciski">
            {WYNIKI.map((w) => (
              <button
                key={w}
                type="button"
                className={`przycisk wynik-przycisk${z.outcome === w ? " aktywny" : ""}`}
                style={{ borderColor: WYNIK_UI[w].kolor }}
                title={WYNIK_UI[w].opis}
                disabled={wysylanie}
                onClick={() => void wyslij(w, naZapiszWynik)}
              >
                <span aria-hidden="true" style={{ color: WYNIK_UI[w].kolor }}>
                  {WYNIK_UI[w].symbol}
                </span>{" "}
                {WYNIK_UI[w].etykieta}
              </button>
            ))}
          </div>
        </div>
      )}
      {blad && (
        <p className="blad" role="alert">
          Nie udało się zapisać: {blad}
        </p>
      )}
    </div>
  );
}
