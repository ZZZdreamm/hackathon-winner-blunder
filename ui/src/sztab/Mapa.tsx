/**
 * Mapa offline (C2): Leaflet bez kafelków — tylko lokalne warstwy GeoJSON z data/.
 * Pod spodem podkład z OpenStreetMap (Saska Kępa: ulice, budynki, Wisła), też wkompilowany w paczkę.
 * Budynki kolorowane wg najważniejszego statusu, etykiety z liczbą liczników w każdym statusie,
 * pozycja wozu z okręgiem zasięgu 300 m.
 */
import { useEffect, useRef } from "react";
import L from "leaflet";
import type { Mapa as DaneMapy } from "../wspolne/mapa";
import type { Pojazd } from "../wspolne/kontrakt";
import type { PodsumowanieBudynku } from "../wspolne/statusy";
import { ID_KRESKOWANIA, svgKsztaltu } from "../wspolne/ksztalty";
import { KOLOR } from "../wspolne/paleta";
import { ograniczPodpisy, podpisyUlic, wczytajPodklad, wybierzPodpisy, type ObiektPodkladu, type Podklad } from "../wspolne/podklad";

export const ZASIEG_M = 300;

interface Props {
  mapa: DaneMapy;
  podsumowania: Record<string, PodsumowanieBudynku>;
  pojazd: Pojazd | null;
  wybranyBudynek: string | null;
  naWybierzBudynek: (buildingId: string) => void;
}

interface Warstwy {
  mapa: L.Map;
  budynki: Map<string, L.Polygon>;
  etykiety: Map<string, L.Marker>;
  woz: L.Marker;
  zasieg: L.Circle;
}

const ll = ([lon, lat]: [number, number]): L.LatLngTuple => [lat, lon];

let podkladPamiec: Podklad | null = null;
function podklad(): Podklad {
  podkladPamiec ??= wczytajPodklad();
  return podkladPamiec;
}

function stylPodkladu(o: ObiektPodkladu): L.PathOptions {
  switch (o.rodzaj) {
    case "water":
      return { stroke: false, fillColor: "#173a5e", fillOpacity: 1 };
    case "park":
      return { stroke: false, fillColor: "#16261c", fillOpacity: 1 };
    case "building":
      return { color: "#2f3946", weight: 1, fillColor: "#1d242d", fillOpacity: 1 };
    case "road": {
      const k = o.klasa ?? "";
      const szer = k.startsWith("primary") ? 7 : k.startsWith("secondary") ? 6 : k.startsWith("tertiary") ? 5 : k === "service" ? 1.5 : 3;
      return { color: k === "service" ? "#2a323d" : "#3d4756", weight: szer, lineCap: "round", lineJoin: "round" };
    }
  }
}

function dodajPodklad(m: L.Map, granice: L.LatLngBounds, bloki: [number, number][]): void {
  const p = podklad();
  m.createPane("podklad");
  m.getPane("podklad")!.style.zIndex = "250"; // pod strefą, trasą i blokami (overlayPane = 400)
  const renderer = L.canvas({ pane: "podklad", padding: 0.5 });
  const kolejnosc: ObiektPodkladu["rodzaj"][] = ["water", "park", "building", "road"];
  for (const rodzaj of kolejnosc) {
    for (const o of p.obiekty) {
      if (o.rodzaj !== rodzaj) continue;
      const opcje = { ...stylPodkladu(o), renderer, interactive: false, pane: "podklad" };
      if (rodzaj === "road") L.polyline(o.wspolrzedne[0]!.map(ll), opcje).addTo(m);
      else L.polygon(o.wspolrzedne.map((r) => r.map(ll)), opcje).addTo(m);
      if (rodzaj === "water" && o.nazwa) {
        const srodek = L.latLngBounds(o.wspolrzedne[0]!.map(ll)).getCenter();
        L.tooltip({ permanent: true, direction: "center", className: "podpis-wody" }).setLatLng(srodek).setContent(o.nazwa).addTo(m);
      }
    }
  }
  const zasiegPodpisow = granice.pad(-0.03); // podpisy w całości w kadrze, bez ucinania przy krawędzi
  const wWidoku = ograniczPodpisy(podpisyUlic(p), (pt) => zasiegPodpisow.contains(ll(pt)));
  for (const { nazwa, punkt } of wybierzPodpisy(wWidoku, bloki)) {
    L.tooltip({ permanent: true, direction: "center", className: "podpis-ulicy" }).setLatLng(ll(punkt)).setContent(nazwa).addTo(m);
  }
  L.control.attribution({ prefix: false, position: "bottomright" }).addAttribution(p.atrybucja).addTo(m);
}

function htmlEtykiety(label: string, p: PodsumowanieBudynku | undefined, wybrany: boolean): string {
  const litera = label.replace(/^Blok\s+/i, "");
  const liczniki =
    p && p.liczniki.length > 0
      ? p.liczniki
          .slice(0, 4)
          .map(
            ({ wyglad, liczba }) =>
              `<span class="etykieta-licznik">${svgKsztaltu(wyglad.ksztalt, wyglad.kolor, 18)}${liczba}</span>`,
          )
          .join("")
      : `<span class="etykieta-brak">brak odczytów</span>`;
  const bezWody = p?.bezWody ? `<span class="etykieta-bez-wody">BEZ WODY</span>` : "";
  const naglowek = `<span class="etykieta-naglowek"><b>${litera}</b>${bezWody}</span>`;
  // Blok bez wody: liczniki nic nie mówią (wszystkie „bez wody”), wystarczy nagłówek.
  const tresc = p?.bezWody ? "" : `<span class="etykieta-liczniki">${liczniki}</span>`;
  return `<div class="etykieta-bloku${wybrany ? " wybrana" : ""}">${naglowek}${tresc}</div>`;
}

function stylBudynku(p: PodsumowanieBudynku | undefined, wybrany: boolean): L.PathOptions {
  const glowny = p?.glowny ?? null;
  if (p?.bezWody) {
    return {
      color: wybrany ? KOLOR.bialy : KOLOR.szary,
      weight: wybrany ? 5 : 3,
      fillColor: `url(#${ID_KRESKOWANIA})`,
      fillOpacity: 1,
    };
  }
  return {
    color: wybrany ? KOLOR.bialy : (glowny?.kolor ?? "#6b7480"),
    weight: wybrany ? 5 : glowny ? 3 : 2,
    fillColor: glowny?.kolor ?? "#2a3038",
    fillOpacity: glowny ? 0.45 : 0.6,
  };
}

export function MapaOsiedla({ mapa, podsumowania, pojazd, wybranyBudynek, naWybierzBudynek }: Props) {
  const kontener = useRef<HTMLDivElement | null>(null);
  const warstwy = useRef<Warstwy | null>(null);
  const naWybierz = useRef(naWybierzBudynek);
  naWybierz.current = naWybierzBudynek;

  // Budowa mapy — raz na montowanie komponentu.
  useEffect(() => {
    const el = kontener.current;
    if (!el) return;
    const m = L.map(el, {
      attributionControl: false,
      zoomSnap: 0.25,
      zoomControl: true,
      preferCanvas: false,
    });

    const granice = L.latLngBounds([...mapa.trasa.linia.map(ll), ll(mapa.trasa.depot)]);
    dodajPodklad(m, granice, mapa.budynki.map((b) => b.srodek));

    for (const s of mapa.strefy) {
      L.polygon(s.obrys.map(ll), {
        color: KOLOR.pomarancz,
        weight: 3,
        dashArray: "10 8",
        fillColor: KOLOR.pomarancz,
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(m);
      // Podpis nad najdalej wysuniętym na północ wierzchołkiem — nad strefą, a nie na etykietach bloków.
      const polnoc = s.obrys.reduce((a, b) => (b[1] > a[1] ? b : a));
      L.tooltip({ permanent: true, direction: "top", className: "podpis-strefy", offset: [0, -6] })
        .setLatLng(ll(polnoc))
        .setContent(s.name)
        .addTo(m);
    }

    L.polyline(mapa.trasa.linia.map(ll), {
      color: KOLOR.niebieski,
      weight: 4,
      dashArray: "2 10",
      lineCap: "round",
      interactive: false,
    }).addTo(m);

    L.marker(ll(mapa.trasa.depot), {
      interactive: false,
      keyboard: false,
      icon: L.divIcon({ className: "", html: `<div class="znacznik-baza">BAZA</div>`, iconSize: [80, 36], iconAnchor: [40, 18] }),
    }).addTo(m);

    const budynki = new Map<string, L.Polygon>();
    const etykiety = new Map<string, L.Marker>();
    for (const b of mapa.budynki) {
      const poly = L.polygon(b.obrys.map(ll), stylBudynku(undefined, false)).addTo(m);
      poly.on("click", () => naWybierz.current(b.buildingId));
      budynki.set(b.buildingId, poly);
      const etykieta = L.marker(ll(b.srodek), {
        title: b.label,
        alt: b.label,
        icon: L.divIcon({ className: "", html: htmlEtykiety(b.label, undefined, false), iconSize: undefined }),
      }).addTo(m);
      etykieta.on("click", () => naWybierz.current(b.buildingId));
      etykiety.set(b.buildingId, etykieta);
    }

    const start = ll(mapa.trasa.depot);
    const zasieg = L.circle(start, {
      radius: ZASIEG_M,
      color: KOLOR.niebieski,
      weight: 2,
      fillColor: KOLOR.niebieski,
      fillOpacity: 0.06,
      interactive: false,
    }).addTo(m);
    const woz = L.marker(start, {
      interactive: false,
      keyboard: false,
      zIndexOffset: 1000,
      icon: L.divIcon({ className: "", html: `<div class="znacznik-woz" title="Wóz">WÓZ</div>`, iconSize: [64, 32], iconAnchor: [32, 16] }),
    }).addTo(m);

    m.fitBounds(granice, { padding: [40, 40] });

    warstwy.current = { mapa: m, budynki, etykiety, woz, zasieg };
    const obserwator = new ResizeObserver(() => m.invalidateSize());
    obserwator.observe(el);
    return () => {
      obserwator.disconnect();
      m.remove();
      warstwy.current = null;
    };
  }, [mapa]);

  // Aktualizacja statusów budynków i etykiet.
  useEffect(() => {
    const w = warstwy.current;
    if (!w) return;
    for (const b of mapa.budynki) {
      const p = podsumowania[b.buildingId];
      const wybrany = b.buildingId === wybranyBudynek;
      w.budynki.get(b.buildingId)?.setStyle(stylBudynku(p, wybrany));
      w.etykiety.get(b.buildingId)?.setIcon(
        L.divIcon({ className: "", html: htmlEtykiety(b.label, p, wybrany), iconSize: undefined }),
      );
    }
  }, [mapa, podsumowania, wybranyBudynek]);

  // Pozycja wozu.
  useEffect(() => {
    const w = warstwy.current;
    if (!w || !pojazd) return;
    const poz: L.LatLngTuple = [pojazd.lat, pojazd.lon];
    w.woz.setLatLng(poz);
    w.zasieg.setLatLng(poz);
    w.zasieg.setStyle({ opacity: pojazd.inPass ? 1 : 0.4, fillOpacity: pojazd.inPass ? 0.08 : 0.02 });
  }, [pojazd]);

  return <div ref={kontener} className="mapa" role="region" aria-label="Mapa osiedla" />;
}
