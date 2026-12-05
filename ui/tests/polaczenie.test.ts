import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { polacz } from "../src/sztab/polaczenie";
import type { StanPolaczenia } from "../src/sztab/stan";
import type { ZdarzenieUi } from "../src/wspolne/kontrakt";

/** Minimalna atrapa WebSocket — tyle, ile używa klient. */
class GniazdoTestowe {
  readyState = 0;
  zamknieteRecznie = 0;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {}
  otworz(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  wiadomosc(data: unknown): void {
    this.onmessage?.({ data });
  }
  close(): void {
    this.zamknieteRecznie++;
    this.readyState = 3;
    this.onclose?.();
  }
  zerwij(): void {
    this.readyState = 3;
    this.onclose?.();
  }
}

function uruchom() {
  const gniazda: GniazdoTestowe[] = [];
  const stany: StanPolaczenia[] = [];
  const zdarzenia: ZdarzenieUi[] = [];
  const zamknij = polacz({
    url: "ws://x/ui",
    naZdarzenie: (z) => zdarzenia.push(z),
    naStan: (s) => stany.push(s),
    utworzGniazdo: (url) => {
      const g = new GniazdoTestowe(url);
      gniazda.push(g);
      return g as unknown as WebSocket;
    },
  });
  return { gniazda, stany, zdarzenia, zamknij };
}

describe("klient ws /ui", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("łączy się, przekazuje poprawne zdarzenia i pomija śmieci", () => {
    const t = uruchom();
    expect(t.gniazda[0]!.url).toBe("ws://x/ui");
    t.gniazda[0]!.otworz();
    t.gniazda[0]!.wiadomosc(JSON.stringify({ type: "crisis", active: true }));
    t.gniazda[0]!.wiadomosc("{nie json");
    t.gniazda[0]!.wiadomosc(JSON.stringify({ type: "nieznany" }));
    expect(t.stany).toEqual(["laczenie", "polaczono"]);
    expect(t.zdarzenia).toEqual([{ type: "crisis", active: true }]);
  });

  it("po zerwaniu łączy się ponownie z rosnącą przerwą (1 s, 2 s, … do 5 s)", () => {
    const t = uruchom();
    t.gniazda[0]!.zerwij();
    expect(t.stany.at(-1)).toBe("rozlaczono");
    vi.advanceTimersByTime(999);
    expect(t.gniazda).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(t.gniazda).toHaveLength(2);
    t.gniazda[1]!.zerwij();
    vi.advanceTimersByTime(2000);
    expect(t.gniazda).toHaveLength(3);
    t.gniazda[2]!.otworz(); // udane połączenie zeruje przerwę
    t.gniazda[2]!.zerwij();
    vi.advanceTimersByTime(1000);
    expect(t.gniazda).toHaveLength(4);
  });

  it("zamknięcie w trakcie łączenia odkłada close() do otwarcia i nie łączy ponownie", () => {
    const t = uruchom();
    t.zamknij();
    expect(t.gniazda[0]!.zamknieteRecznie).toBe(0);
    t.gniazda[0]!.otworz();
    expect(t.gniazda[0]!.zamknieteRecznie).toBe(1);
    vi.advanceTimersByTime(60_000);
    expect(t.gniazda).toHaveLength(1);
    expect(t.stany).not.toContain("polaczono");
  });

  it("zamknięcie otwartego połączenia zamyka je od razu", () => {
    const t = uruchom();
    t.gniazda[0]!.otworz();
    t.zamknij();
    expect(t.gniazda[0]!.zamknieteRecznie).toBe(1);
    vi.advanceTimersByTime(60_000);
    expect(t.gniazda).toHaveLength(1);
  });
});
