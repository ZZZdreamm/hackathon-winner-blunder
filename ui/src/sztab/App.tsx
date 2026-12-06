/**
 * Laptop w wozie (C2–C4): mapa znaków życia z lokalną bazą wszystkich mieszkań, przekrój bloku, lista
 * mieszkań do sprawdzenia z wpisywaniem wyniku wizyty i raport dla sztabu zapisywany po powrocie.
 * Działa w pełni offline — w trasie nie ma połączenia ze sztabem.
 */
import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import type { Mapa } from "../wspolne/mapa";
import type { Wynik, Zadanie } from "../wspolne/kontrakt";
import { podsumujBudynek, type PodsumowanieBudynku } from "../wspolne/statusy";
import { godzinaZSekundami } from "../wspolne/czas";
import { adresyOdbiornika } from "../wspolne/adresy";
import { DefinicjeSvg } from "../wspolne/Ikona";
import { licznikiBudynku, opisPrzejazdu, reduktor, STAN_POCZATKOWY } from "./stan";
import { polacz } from "./polaczenie";
import { rozpocznijPrzejazd, rozstrzygnij, wlaczKryzys, zakonczKryzys, zapiszWynik } from "./api";
import { pobierzRaport, raportDlaSztabu } from "./raport";
import { MapaOsiedla } from "./Mapa";
import { Przekroj } from "./Przekroj";
import { ListaWizyt } from "./ListaWizyt";
import { BanerKryzysu } from "./Baner";
import { Legenda } from "./Legenda";

const OBSZAR = "Osiedle Przykładowe";

const OPIS_POLACZENIA = {
  laczenie: "Łączenie…",
  polaczono: "Odbiornik",
  rozlaczono: "Brak odbiornika – ponawiam",
} as const;

export function App({ mapa }: { mapa: Mapa }) {
  const [stan, wyslij] = useReducer(reduktor, STAN_POCZATKOWY);
  const [wybranyBudynek, setWybranyBudynek] = useState<string | null>(null);
  const [wybranyLokal, setWybranyLokal] = useState<string | null>(null);
  const [wybraneZadanie, setWybraneZadanie] = useState<string | null>(null);
  const [komunikat, setKomunikat] = useState<string | null>(null);
  const adresy = useMemo(() => adresyOdbiornika(window.location), []);

  useEffect(
    () =>
      polacz({
        url: adresy.ws,
        naZdarzenie: (z) => wyslij({ type: "zdarzenie", z }),
        naStan: (s) => wyslij({ type: "polaczenie", stan: s }),
      }),
    [adresy.ws],
  );

  useEffect(() => {
    if (!komunikat) return;
    const t = setTimeout(() => setKomunikat(null), 6000);
    return () => clearTimeout(t);
  }, [komunikat]);

  const podsumowania = useMemo(() => {
    const wynik: Record<string, PodsumowanieBudynku> = {};
    for (const b of mapa.budynki) {
      wynik[b.buildingId] = podsumujBudynek(
        licznikiBudynku(stan.liczniki, b.buildingId),
        stan.statusBudynkow[b.buildingId] ?? null,
      );
    }
    return wynik;
  }, [mapa, stan.liczniki, stan.statusBudynkow]);

  const wybierzBudynek = useCallback((id: string) => {
    setWybranyBudynek(id);
    setWybranyLokal(null);
    setWybraneZadanie(null);
  }, []);
  const zamknijPrzekroj = useCallback(() => {
    setWybranyBudynek(null);
    setWybranyLokal(null);
    setWybraneZadanie(null);
  }, []);
  const wybierzZadanie = useCallback((z: Zadanie) => {
    setWybranyBudynek(z.buildingId);
    setWybranyLokal(z.apartment);
    setWybraneZadanie(z.taskId);
  }, []);

  const czasAkcji = stan.simTime ?? new Date().toISOString();
  const naRozstrzygnij = useCallback(
    async (z: Zadanie, w: Wynik) => {
      await rozstrzygnij(adresy.api, z.taskId, w, czasAkcji);
      setKomunikat(`Rozstrzygnięto: ${w}`);
    },
    [adresy.api, czasAkcji],
  );
  const naZapiszWynik = useCallback(
    async (z: Zadanie, w: Wynik) => {
      await zapiszWynik(adresy.api, z.taskId, w, czasAkcji);
      setKomunikat(`Zapisano wynik wizyty: ${w}`);
    },
    [adresy.api, czasAkcji],
  );

  const budynek = mapa.budynki.find((b) => b.buildingId === wybranyBudynek) ?? null;
  const pojazd = stan.pojazd;
  const przejazd = useMemo(() => opisPrzejazdu(pojazd, stan.liczniki), [pojazd, stan.liczniki]);

  return (
    <div className="ekran-sztabu ekran-wozu">
      <DefinicjeSvg />
      <header className="pasek-gorny">
        <div className="marka">
          <span className="marka-znak" aria-hidden="true">
            HB
          </span>
          <div className="marka-tekst">
            <span className="marka-nazwa">HeartBeat</span>
            <span className="marka-urzadzenie">Wóz</span>
          </div>
        </div>
        <div className="pasek-czas">
          <span className="pasek-zegar" aria-label="Czas symulacji">
            {godzinaZSekundami(stan.simTime)}
          </span>
          <span className={`pasek-przejazd${przejazd.wTrakcie ? " w-trakcie" : ""}`}>{przejazd.tekst}</span>
        </div>
        <div className="pasek-akcje">
          <button
            type="button"
            className="przycisk przycisk-drugi przycisk-maly"
            disabled={przejazd.wTrakcie}
            title="Wyślij wóz w trasę poza harmonogramem"
            onClick={() => {
              rozpocznijPrzejazd(adresy.api)
                .then(() => setKomunikat("Rozpoczęto przejazd."))
                .catch((e: unknown) => setKomunikat(`Nie udało się: ${e instanceof Error ? e.message : String(e)}`));
            }}
          >
            Nowy przejazd
          </button>
          <span
            className={`pasek-polaczenie polaczenie-${stan.polaczenie}`}
            title={stan.polaczenie === "polaczono" ? "Odbiornik połączony" : OPIS_POLACZENIA[stan.polaczenie]}
          >
            <span className="kropka" aria-hidden="true" />
            <span className="pasek-polaczenie-tekst">{OPIS_POLACZENIA[stan.polaczenie]}</span>
          </span>
          <BanerKryzysu
            kryzys={stan.kryzys}
            simTime={stan.simTime}
            domyslnyObszar={OBSZAR}
            naWlacz={async (obszar, pin) => {
              await wlaczKryzys(adresy.api, obszar, pin);
            }}
            naZakoncz={async (pin) => {
              await zakonczKryzys(adresy.api, pin);
              zamknijPrzekroj();
              setKomunikat("Kryzys zakończony, dziennik odczytów usunięty.");
            }}
          />
        </div>
      </header>
      <main className="uklad">
        <div className="obszar-mapy">
          <MapaOsiedla
            mapa={mapa}
            podsumowania={podsumowania}
            pojazd={pojazd}
            wybranyBudynek={wybranyBudynek}
            naWybierzBudynek={wybierzBudynek}
          />
          <Legenda />
          {budynek && (
            <Przekroj
              budynek={budynek}
              liczniki={licznikiBudynku(stan.liczniki, budynek.buildingId)}
              statusBudynku={stan.statusBudynkow[budynek.buildingId] ?? null}
              wybranyLokal={wybranyLokal}
              simTime={stan.simTime}
              naWybierzLokal={setWybranyLokal}
              naZamknij={zamknijPrzekroj}
            />
          )}
        </div>
        <aside className="panel-boczny">
          <ListaWizyt
            zadania={stan.zadania}
            wybraneZadanie={wybraneZadanie}
            naWybierz={wybierzZadanie}
            naRozstrzygnij={naRozstrzygnij}
            naZapiszWynik={naZapiszWynik}
          />
          <div className="panel-stopka">
            <button
              type="button"
              className="przycisk przycisk-tonalny"
              disabled={stan.zadania.length === 0 && Object.keys(stan.liczniki).length === 0}
              title="Plik przekazuje się w bazie – w trasie nie ma połączenia"
              onClick={() => {
                pobierzRaport(raportDlaSztabu(stan));
                setKomunikat("Zapisano raport dla sztabu. Przekaż plik po powrocie do bazy.");
              }}
            >
              Raport dla sztabu
            </button>
          </div>
        </aside>
      </main>
      {komunikat && (
        <div className="komunikat" role="status">
          {komunikat}
        </div>
      )}
    </div>
  );
}
