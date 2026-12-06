import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
// leaflet.css najpierw — nasze style (ciemne tło mapy, kontrolki) muszą go nadpisać
import "leaflet/dist/leaflet.css";
import "../wspolne/style.css";
import "./sztab.css";
import { App } from "./App";
import { wczytajMape } from "../wspolne/daneMapy";

const korzen = document.getElementById("app");
if (!korzen) throw new Error("Brak elementu #app");

try {
  const mapa = wczytajMape();
  createRoot(korzen).render(
    <StrictMode>
      <App mapa={mapa} />
    </StrictMode>,
  );
} catch (e) {
  korzen.textContent = `Błąd danych mapy: ${e instanceof Error ? e.message : String(e)}`;
  korzen.className = "blad-krytyczny";
}
