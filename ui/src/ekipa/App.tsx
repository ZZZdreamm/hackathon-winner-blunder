/**
 * PWA ekipy (C5): jedno zadanie na ekranie, adres i piętro, 2 duże przyciski wyniku,
 * licznik niewysłanych zgłoszeń. Jedno kliknięcie = raport; przez 5 s można go cofnąć.
 */
import { useEffect, useState } from "react";
import { WYNIKI_DO_WYBORU, type Wynik, type Zadanie } from "../wspolne/kontrakt";
import { OPIS_POWODU, OPIS_PRIORYTETU, WYNIK_UI } from "../wspolne/statusy";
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
  const kolejne = widok.doZrobienia.slice(1, 3);

  return (
    <div className="ekran-ekipy">
      <header className="ekipa-pasek">
        <span className="ekipa-urzadzenie">{widok.deviceId}</span>
        <span className={`ekipa-pigulka ekipa-siec ${widok.online ? "siec-jest" : "siec-brak"}`}>
          <span className="kropka" aria-hidden="true" />
          {widok.online ? "sieć" : "BEZ SIECI"}
        </span>
        <p className="ekipa-synchronizacja">
          {widok.wysylanie
            ? "synchronizuję…"
            : widok.ostatniaSynchronizacja
              ? `synchronizacja ${godzinaLokalna(widok.ostatniaSynchronizacja)}`
              : "jeszcze nie zsynchronizowano"}
          {widok.blad && widok.online ? ` · błąd: ${widok.blad} (ponowię)` : ""}
        </p>
        <span
          className={`ekipa-pigulka ekipa-niewyslane${niewyslane > 0 ? " sa-niewyslane" : ""}`}
          aria-live="polite"
        >
          niewysłane <b>{niewyslane}</b>
        </span>
      </header>

      <main className="ekipa-tresc">
        {zadanie ? (
          <>
            <section className={`ekipa-karta priorytet-${zadanie.priority}`} aria-label="Bieżące zadanie">
              <div className="ekipa-karta-gora">
                <span className="ekipa-priorytet">
                  P{zadanie.priority} · {OPIS_PRIORYTETU[zadanie.priority]}
                </span>
                <span className="ekipa-postep">
                  {zadanie.taskId} · 1/{widok.doZrobienia.length}
                </span>
              </div>
              <div className="ekipa-adres-wiersz">
                <h1 className="ekipa-adres">
                <span className="ekipa-blok" aria-label={`Blok ${zadanie.buildingId}`}>
                  <span className="ekipa-etykieta">blok</span>
                  <span className="ekipa-blok-litera">{zadanie.buildingId}</span>
                </span>
                <span className="ekipa-lokal">
                  <span className="ekipa-etykieta">lokal</span>
                  <span className="ekipa-lokal-numer">{zadanie.apartment}</span>
                </span>
                </h1>
                <p className="ekipa-chipy">
                  <span className="ekipa-chip">klatka {zadanie.staircase}</span>
                  <span className="ekipa-chip">{nazwaPietra(zadanie.floor)}</span>
                </p>
              </div>
              <p className="ekipa-powod">
                <span className="ekipa-powod-ikona" aria-hidden="true">
                  !
                </span>
                {OPIS_POWODU[zadanie.reason]}
              </p>
            </section>

            {kolejne.length > 0 && (
              <section className="ekipa-kolejka" aria-label="Następne zadania">
                <h2>Następne ({widok.doZrobienia.length - 1})</h2>
                <ol>
                  {kolejne.map((z) => (
                    <li key={z.taskId} className={`priorytet-${z.priority}`}>
                      <span className="ekipa-kolejka-p">P{z.priority}</span>
                      <span>
                        Blok {z.buildingId} · m.&nbsp;{z.apartment}
                      </span>
                      <span className="ekipa-kolejka-pietro">{nazwaPietra(z.floor)}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <div className="ekipa-przyciski">
              <p className="ekipa-pytanie">Co zastaliście w mieszkaniu?</p>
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
                  <span className="wynik-teksty">
                    <span className="wynik-etykieta">{WYNIK_UI[w].etykieta}</span>
                    <span className="wynik-opis">{WYNIK_UI[w].opis}</span>
                  </span>
                </button>
              ))}
              {widok.doZrobienia.length > 1 && (
                <button type="button" className="przycisk przycisk-tekstowy ekipa-pomin" onClick={() => silnik.pomin(zadanie.taskId)}>
                  Pomiń na razie ›
                </button>
              )}
            </div>
          </>
        ) : (
          <section className="ekipa-pusto" aria-label="Brak zadań">
            <span className="ekipa-pusto-ikona" aria-hidden="true">
              ✓
            </span>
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
