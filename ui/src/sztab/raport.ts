/**
 * Raport dla sztabu: plik zapisywany na laptopie w wozie po przejeździe i przekazywany w sztabie
 * po powrocie (pendrive albo sieć w bazie). W trasie nie ma połączenia ze sztabem ani internetu.
 */
import type { MeterStatus, Status, Wynik, Zadanie } from "../wspolne/kontrakt";
import type { StanSztabu } from "./stan";
import { adresZadania } from "./ListaWizyt";
import { OPIS_POWODU, WYNIK_UI } from "../wspolne/statusy";
import { URZADZENIE_WOZU } from "./api";

export interface RaportWozu {
  rodzaj: "raport-wozu";
  wersja: 1;
  urzadzenie: string;
  obszar: string | null;
  /** czas symulacji w chwili zapisu */
  wygenerowano: string | null;
  przejazd: number | null;
  podsumowanie: Record<Status, number>;
  budynkiBezWody: string[];
  /** Mieszkania wymagające uwagi, których ekipa jeszcze nie sprawdziła (albo po wizycie jest nowe zadanie). */
  mieszkaniaZProblemami: Array<
    Pick<MeterStatus, "meterId" | "buildingId" | "apartment" | "floor" | "status" | "inEvacZone" | "deltaL" | "lastActivity" | "lastSeen">
  >;
  /** Mieszkania sprawdzone na miejscu: wynik ostatniej zamkniętej wizyty i brak otwartego zadania. */
  mieszkaniaSprawdzone: Array<
    Pick<MeterStatus, "meterId" | "buildingId" | "apartment" | "floor" | "status" | "inEvacZone"> & WynikWizyty
  >;
  wizyty: Array<{
    taskId: string;
    adres: string;
    priorytet: number;
    powod: string;
    stan: Zadanie["state"];
    wynik: Zadanie["outcome"];
    /** np. „Ktoś był w mieszkaniu, zajęliśmy się nim” */
    opisWyniku: string | null;
    historia: Array<{ czas: string; urzadzenie: string; wynik: string }>;
  }>;
}

export interface WynikWizyty {
  taskId: string;
  wynik: Wynik;
  /** np. „Osoba bezpieczna”, „Zagrożenie życia” */
  opisWyniku: string;
  /** czas ostatniego zgłoszenia w tej wizycie (zegar urządzenia ekipy) */
  czasWizyty: string | null;
}

/**
 * Wynik wizyty w mieszkaniu, jeśli jest już sprawdzone: ostatnie zamknięte zadanie dla licznika
 * i żadnego zadania otwartego ani w konflikcie (np. „aktywność po wizycie” znów wymaga uwagi).
 */
export function wizytaWMieszkaniu(meterId: string, zadania: readonly Zadanie[]): WynikWizyty | null {
  const dlaLicznika = zadania.filter((z) => z.meterId === meterId);
  if (dlaLicznika.some((z) => z.state !== "ZAMKNIETE")) return null;
  const zamkniete = dlaLicznika.filter((z): z is Zadanie & { outcome: Wynik } => z.outcome !== null);
  const czas = (z: Zadanie): string | null => z.history.at(-1)?.deviceTime ?? null;
  const ostatnie = zamkniete
    .slice()
    .sort((a, b) => (czas(a) ?? a.createdAt).localeCompare(czas(b) ?? b.createdAt) || a.taskId.localeCompare(b.taskId))
    .at(-1);
  if (!ostatnie) return null;
  return {
    taskId: ostatnie.taskId,
    wynik: ostatnie.outcome,
    opisWyniku: WYNIK_UI[ostatnie.outcome].opis,
    czasWizyty: czas(ostatnie),
  };
}

/** Wyniki wizyt dla wszystkich sprawdzonych mieszkań: meterId → wynik (mapa, przekrój, raport). */
export function wizytyWgLicznika(zadania: readonly Zadanie[]): Map<string, WynikWizyty> {
  const wynik = new Map<string, WynikWizyty>();
  for (const meterId of new Set(zadania.map((z) => z.meterId))) {
    const w = wizytaWMieszkaniu(meterId, zadania);
    if (w) wynik.set(meterId, w);
  }
  return wynik;
}

/** Mieszkanie wymaga uwagi sztabu: ktoś w strefie, wyciek albo brak odczytu. */
export function maProblem(m: MeterStatus): boolean {
  return (m.status === "AKTYWNOSC" && m.inEvacZone) || m.status === "WYCIEK" || m.status === "BRAK_DANYCH";
}

export function raportDlaSztabu(stan: StanSztabu): RaportWozu {
  const liczniki = Object.values(stan.liczniki);
  const posortowane = liczniki
    .slice()
    .sort((a, b) => a.buildingId.localeCompare(b.buildingId) || Number(a.apartment) - Number(b.apartment));
  const wizyty = wizytyWgLicznika(stan.zadania);
  const podsumowanie: Record<Status, number> = {
    AKTYWNOSC: 0,
    WYCIEK: 0,
    CISZA: 0,
    BUDYNEK_BEZ_WODY: 0,
    CZEKA: 0,
    BRAK_DANYCH: 0,
  };
  for (const m of liczniki) podsumowanie[m.status] += 1;
  return {
    rodzaj: "raport-wozu",
    wersja: 1,
    urzadzenie: URZADZENIE_WOZU,
    obszar: stan.kryzys.area ?? null,
    wygenerowano: stan.simTime,
    przejazd: stan.pojazd?.passId ?? null,
    podsumowanie,
    budynkiBezWody: Object.entries(stan.statusBudynkow)
      .filter(([, s]) => s === "BUDYNEK_BEZ_WODY")
      .map(([b]) => b)
      .sort(),
    mieszkaniaZProblemami: posortowane
      .filter((m) => maProblem(m) && !wizyty.has(m.meterId))
      .map(({ meterId, buildingId, apartment, floor, status, inEvacZone, deltaL, lastActivity, lastSeen }) => ({
        meterId,
        buildingId,
        apartment,
        floor,
        status,
        inEvacZone,
        deltaL,
        lastActivity,
        lastSeen,
      })),
    mieszkaniaSprawdzone: posortowane
      .filter((m) => wizyty.has(m.meterId))
      .map(({ meterId, buildingId, apartment, floor, status, inEvacZone }) => ({
        meterId,
        buildingId,
        apartment,
        floor,
        status,
        inEvacZone,
        ...wizyty.get(meterId)!,
      })),
    wizyty: stan.zadania.map((z) => ({
      taskId: z.taskId,
      adres: adresZadania(z).replace(/\u00a0/g, " "),
      priorytet: z.priority,
      powod: OPIS_POWODU[z.reason],
      stan: z.state,
      wynik: z.outcome,
      opisWyniku: z.outcome ? WYNIK_UI[z.outcome].opis : null,
      historia: z.history.map((e) => ({ czas: e.deviceTime, urzadzenie: e.deviceId, wynik: e.outcome })),
    })),
  };
}

/** Zapis pliku JSON z raportem (pobranie w przeglądarce laptopa). */
export function pobierzRaport(raport: RaportWozu): void {
  const nazwa = `raport-wozu-${(raport.wygenerowano ?? "brak-czasu").replace(/[:]/g, "-")}.json`;
  const url = URL.createObjectURL(new Blob([JSON.stringify(raport, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nazwa;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
