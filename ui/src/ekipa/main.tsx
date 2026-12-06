import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
import "../wspolne/style.css";
import "./ekipa.css";
import { App } from "./App";
import { MagazynIdb, losoweIdUrzadzenia } from "./magazyn";
import { SilnikSynchronizacji } from "./silnik";
import { adresyOdbiornika } from "../wspolne/adresy";

const korzen = document.getElementById("app");
if (!korzen) throw new Error("Brak elementu #app");

/** ?urzadzenie=EKIPA-2 ustala nazwę urządzenia przy pierwszym uruchomieniu (np. na demo). */
function idUrzadzenia(): string {
  const p = new URLSearchParams(window.location.search).get("urzadzenie");
  return p && /^[A-Za-z0-9_-]{1,32}$/.test(p) ? p.toUpperCase() : losoweIdUrzadzenia();
}

async function start(): Promise<void> {
  const magazyn = await MagazynIdb.otworz(idUrzadzenia);
  const silnik = await SilnikSynchronizacji.utworz({
    magazyn,
    urlSync: `${adresyOdbiornika(window.location).api}/sync`,
  });
  silnik.start();
  createRoot(korzen!).render(
    <StrictMode>
      <App silnik={silnik} />
    </StrictMode>,
  );
}

// Service worker działa tylko w bezpiecznym kontekście (HTTPS albo localhost) — patrz docs/UI.md.
if (import.meta.env.PROD && "serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/ekipa/sw.js", { scope: "/ekipa/" }).catch((e: unknown) => {
      console.warn("Nie zarejestrowano service workera", e);
    });
  });
}

start().catch((e: unknown) => {
  korzen.textContent = `Nie udało się uruchomić aplikacji: ${e instanceof Error ? e.message : String(e)}`;
  korzen.className = "blad-krytyczny";
});
