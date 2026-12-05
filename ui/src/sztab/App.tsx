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
  laczenie: "łączenie z odbiornikiem…",
  polaczono: "odbiornik połączony",
  rozlaczono: "brak połączenia z odbiornikiem – ponawiam",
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
      <div className="pasek-stanu">
        <span className="pasek-woz">Wóz · laptop</span>
        <span className="pasek-zegar" aria-label="Czas symulacji">
          {godzinaZSekundami(stan.simTime)}
        </span>
        <span className="pasek-przejazd">
          {przejazd.tekst}
        </span>
        <span className={`pasek-polaczenie polaczenie-${stan.polaczenie}`}>
          <span aria-hidden="true">{stan.polaczenie === "polaczono" ? "●" : "○"}</span> {OPIS_POLACZENIA[stan.polaczenie]}
        </span>
        <button
          type="button"
          className="przycisk przycisk-drugi"
          disabled={przejazd.wTrakcie}
          onClick={() => {
            rozpocznijPrzejazd(adresy.api)
              .then(() => setKomunikat("Rozpoczęto przejazd."))
              .catch((e: unknown) => setKomunikat(`Nie udało się: ${e instanceof Error ? e.message : String(e)}`));
          }}
        >
          Rozpocznij przejazd
        </button>
        <button
          type="button"
          className="przycisk przycisk-glowny"
          title="Zapisz plik z wynikami do przekazania w sztabie po powrocie (w trasie nie ma połączenia)"
          disabled={stan.zadania.length === 0 && Object.keys(stan.liczniki).length === 0}
          onClick={() => {
            pobierzRaport(raportDlaSztabu(stan));
            setKomunikat("Zapisano raport dla sztabu. Przekaż plik po powrocie do bazy.");
          }}
        >
          Raport dla sztabu
        </button>
      </div>
      <main className="uklad">
        <div className="obszar-mapy">
          <MapaOsiedla
            mapa={mapa}
            podsumowania={podsumowania}
            pojazd={pojazd}
            wybranyBudynek={wybranyBudynek}
            naWybierzBudynek={wybierzBudynek}
          />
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
          <Legenda />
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
