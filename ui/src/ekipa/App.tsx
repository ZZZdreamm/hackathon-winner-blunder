/**
 * PWA ekipy (C5): jedno zadanie na ekranie, adres i piętro, 4 duże przyciski,
 * licznik niewysłanych zgłoszeń. Jedno kliknięcie = raport; przez 5 s można go cofnąć.
 */
import { useEffect, useState } from "react";
import { WYNIKI_DO_WYBORU, type Wynik, type Zadanie } from "../wspolne/kontrakt";
import { OPIS_POWODU, WYNIK_UI } from "../wspolne/statusy";
import { nazwaPietra } from "../wspolne/lokale";
import { godzinaLokalna } from "../wspolne/czas";
import { OKNO_COFANIA_MS, type SilnikSynchronizacji, type Widok } from "./silnik";

interface Ostatnie {
  eventId: string;
  outcome: Wynik;
  zadanie: Zadanie;
  doMs: number;
}

export function App({ silnik }: { silnik: SilnikSynchronizacji }) {
  const [widok, setWidok] = useState<Widok>(() => silnik.widok());
  const [ostatnie, setOstatnie] = useState<Ostatnie | null>(null);
  const [teraz, setTeraz] = useState(() => Date.now());
  const [blad, setBlad] = useState<string | null>(null);

  useEffect(() => silnik.subskrybuj(setWidok), [silnik]);

  useEffect(() => {
    if (!ostatnie) return;
    const t = setInterval(() => {
      const n = Date.now();
      setTeraz(n);
      if (n >= ostatnie.doMs) setOstatnie(null);
    }, 250);
    return () => clearInterval(t);
  }, [ostatnie]);

  const zadanie = widok.doZrobienia[0] ?? null;
  const zgloszenieWOutboxie = ostatnie
    ? widok.outbox.some((w) => w.zdarzenie.eventId === ostatnie.eventId)
    : false;

  const zglos = async (z: Zadanie, w: Wynik): Promise<void> => {
    setBlad(null);
    try {
      const e = await silnik.zglos(z.taskId, w);
      const n = Date.now();
      setTeraz(n);
      setOstatnie({ eventId: e.eventId, outcome: w, zadanie: z, doMs: n + OKNO_COFANIA_MS });
    } catch (err) {
      setBlad(`Nie zapisano zgłoszenia: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const cofnij = async (): Promise<void> => {
    if (!ostatnie) return;
    const ok = await silnik.cofnij(ostatnie.eventId);
    setOstatnie(null);
    if (!ok) setBlad("Zgłoszenie zostało już wysłane – nie można go cofnąć.");
  };

  const niewyslane = widok.outbox.length;

  return (
    <div className="ekran-ekipy">
      <header className="ekipa-pasek">
        <span className="ekipa-urzadzenie">{widok.deviceId}</span>
        <span className={`ekipa-siec ${widok.online ? "siec-jest" : "siec-brak"}`}>
          {widok.online ? "● sieć" : "○ BEZ SIECI"}
        </span>
        <span className={`ekipa-niewyslane${niewyslane > 0 ? " sa-niewyslane" : ""}`} aria-live="polite">
          niewysłane: <b>{niewyslane}</b>
        </span>
      </header>
      <p className="ekipa-synchronizacja">
        {widok.wysylanie
          ? "synchronizuję…"
          : widok.ostatniaSynchronizacja
            ? `ostatnia synchronizacja: ${godzinaLokalna(widok.ostatniaSynchronizacja)}`
            : "jeszcze nie zsynchronizowano"}
        {widok.blad && widok.online ? ` · błąd: ${widok.blad} (ponowię)` : ""}
      </p>

      <main className="ekipa-tresc">
        {zadanie ? (
          <section className={`ekipa-zadanie priorytet-${zadanie.priority}`} aria-label="Bieżące zadanie">
            <p className="ekipa-zadanie-meta">
              <span className="plakietka">P{zadanie.priority}</span>
              <span>
                zadanie 1 z {widok.doZrobienia.length} · {zadanie.taskId}
              </span>
            </p>
            <h1 className="ekipa-adres">
              <span>Blok {zadanie.buildingId}</span>
              <span>
                klatka {zadanie.staircase} · {nazwaPietra(zadanie.floor)}
              </span>
              <span className="ekipa-lokal">m. {zadanie.apartment}</span>
            </h1>
            <p className="ekipa-powod">{OPIS_POWODU[zadanie.reason]}</p>
            <div className="ekipa-przyciski">
              {WYNIKI_DO_WYBORU.map((w) => (
                <button
                  key={w}
                  type="button"
                  className={`przycisk-wyniku wynik-${w.toLowerCase()}`}
                  onClick={() => void zglos(zadanie, w)}
                >
                  <span className="wynik-symbol" aria-hidden="true">
                    {WYNIK_UI[w].symbol}
                  </span>
                  <span className="wynik-etykieta">{WYNIK_UI[w].etykieta}</span>
                  <span className="wynik-opis">{WYNIK_UI[w].opis}</span>
                </button>
              ))}
            </div>
            {widok.doZrobienia.length > 1 && (
              <button type="button" className="przycisk przycisk-drugi ekipa-pomin" onClick={() => silnik.pomin(zadanie.taskId)}>
                Pomiń na razie ›
              </button>
            )}
          </section>
        ) : (
          <section className="ekipa-pusto" aria-label="Brak zadań">
            <h1>Brak zadań</h1>
            <p>Czekaj na sztab. Nowe zadania przyjdą przy następnej synchronizacji.</p>
            <button type="button" className="przycisk przycisk-glowny" onClick={() => void silnik.synchronizuj()}>
              Synchronizuj teraz
            </button>
          </section>
        )}
      </main>

      {ostatnie && zgloszenieWOutboxie && (
        <div className="ekipa-potwierdzenie" role="status">
          <span>
            Zapisano: <b>{WYNIK_UI[ostatnie.outcome].etykieta}</b> · m. {ostatnie.zadanie.apartment}
          </span>
          <button type="button" className="przycisk przycisk-drugi" onClick={() => void cofnij()}>
            Cofnij ({Math.max(0, Math.ceil((ostatnie.doMs - teraz) / 1000))} s)
          </button>
        </div>
      )}
      {blad && (
        <p className="blad ekipa-blad" role="alert">
          {blad}
        </p>
      )}
    </div>
  );
}
