/** Stan widoku wozu i sztabu — czysty reducer nad zdarzeniami z ws://…/ui (KONTRAKT §5.1). */
import type { Kryzys, MeterStatus, Pojazd, Status, Zadanie, ZdarzenieUi } from "../wspolne/kontrakt";

export type StanPolaczenia = "laczenie" | "polaczono" | "rozlaczono";

export interface StanSztabu {
  polaczenie: StanPolaczenia;
  kryzys: Kryzys;
  pojazd: Pojazd | null;
  /** ostatni znany czas symulacji (KONTRAKT §2.2: jedyne źródło czasu w demo) */
  simTime: string | null;
  liczniki: Record<string, MeterStatus>;
  statusBudynkow: Record<string, Status | null>;
  zadania: Zadanie[];
}

export const STAN_POCZATKOWY: StanSztabu = {
  polaczenie: "laczenie",
  kryzys: { active: false },
  pojazd: null,
  simTime: null,
  liczniki: {},
  statusBudynkow: {},
  zadania: [],
};

export type Akcja = { type: "zdarzenie"; z: ZdarzenieUi } | { type: "polaczenie"; stan: StanPolaczenia };

export function reduktor(s: StanSztabu, a: Akcja): StanSztabu {
  if (a.type === "polaczenie") return { ...s, polaczenie: a.stan };
  const z = a.z;
  switch (z.type) {
    case "snapshot": {
      const liczniki: Record<string, MeterStatus> = {};
      for (const m of z.meters) liczniki[m.meterId] = m;
      const statusBudynkow: Record<string, Status | null> = {};
      for (const b of z.buildings) statusBudynkow[b.buildingId] = b.status;
      return {
        ...s,
        kryzys: z.crisis,
        pojazd: z.vehicle,
        simTime: z.vehicle?.simTime ?? s.simTime,
        liczniki,
        statusBudynkow,
        zadania: z.tasks,
      };
    }
    case "vehicle": {
      const { type: _t, ...pojazd } = z;
      return { ...s, pojazd, simTime: pojazd.simTime || s.simTime };
    }
    case "meterStatus": {
      const { type: _t, ...m } = z;
      return { ...s, liczniki: { ...s.liczniki, [m.meterId]: m } };
    }
    case "buildingStatus":
      return { ...s, statusBudynkow: { ...s.statusBudynkow, [z.buildingId]: z.status } };
    case "tasks":
      return { ...s, zadania: z.tasks };
    case "crisis": {
      const { type: _t, ...kryzys } = z;
      return { ...s, kryzys };
    }
  }
}

export interface OpisPrzejazdu {
  tekst: string;
  /** wóz jedzie do trasy albo po niej — nowego przejazdu nie da się teraz rozpocząć */
  wTrakcie: boolean;
}

/**
 * KONTRAKT §5.1 daje tylko passId i inPass. Przed wjazdem na trasę (dojazd z bazy) odbiornik ma już
 * nowy passId, ale inPass=false — tak samo jak po zakończeniu. Rozróżniamy to po danych: przejazd
 * jest zakończony, jeśli którykolwiek licznik ma go w `passes` (działa też po przeładowaniu strony).
 */
export function opisPrzejazdu(pojazd: Pojazd | null, liczniki: Record<string, MeterStatus>): OpisPrzejazdu {
  if (!pojazd || pojazd.passId <= 0) return { tekst: "Brak przejazdów", wTrakcie: false };
  const n = pojazd.passId;
  if (pojazd.inPass) return { tekst: `Przejazd ${n} · w trakcie`, wTrakcie: true };
  const odbyty = Object.values(liczniki).some((m) => m.passes.includes(n));
  return odbyty
    ? { tekst: `Przejazd ${n} · zakończony`, wTrakcie: false }
    : { tekst: `Przejazd ${n} · dojazd do trasy`, wTrakcie: true };
}

export function licznikiBudynku(liczniki: Record<string, MeterStatus>, buildingId: string): MeterStatus[] {
  return Object.values(liczniki).filter((m) => m.buildingId === buildingId);
}

const KOLEJNOSC_STANU: Record<Zadanie["state"], number> = { KONFLIKT: 0, OTWARTE: 1, ZAMKNIETE: 2 };

/**
 * Zadania pogrupowane P1/P2/P3. W grupie: najpierw konflikty, potem otwarte, na końcu zamknięte;
 * w obrębie tego samego stanu zachowujemy kolejność z serwera (to on liczy priorytety, §6 planu).
 */
export function zadaniaWgPriorytetu(zadania: Zadanie[]): Record<1 | 2 | 3, Zadanie[]> {
  const grupy: Record<1 | 2 | 3, Zadanie[]> = { 1: [], 2: [], 3: [] };
  const posortowane = zadania
    .map((z, i) => ({ z, i }))
    .sort((a, b) => KOLEJNOSC_STANU[a.z.state] - KOLEJNOSC_STANU[b.z.state] || a.i - b.i);
  for (const { z } of posortowane) {
    const p = z.priority === 1 || z.priority === 2 || z.priority === 3 ? z.priority : 3;
    grupy[p].push(z);
  }
  return grupy;
}
