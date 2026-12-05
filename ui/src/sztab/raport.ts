/**
 * Raport dla sztabu: plik zapisywany na laptopie w wozie po przejeździe i przekazywany w sztabie
 * po powrocie (pendrive albo sieć w bazie). W trasie nie ma połączenia ze sztabem ani internetu.
 */
import type { MeterStatus, Status, Zadanie } from "../wspolne/kontrakt";
import type { StanSztabu } from "./stan";
import { adresZadania } from "./ListaWizyt";
import { OPIS_POWODU } from "../wspolne/statusy";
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
  mieszkaniaZProblemami: Array<
    Pick<MeterStatus, "meterId" | "buildingId" | "apartment" | "floor" | "status" | "inEvacZone" | "deltaL" | "lastActivity" | "lastSeen">
  >;
  wizyty: Array<{
    taskId: string;
    adres: string;
    priorytet: number;
    powod: string;
    stan: Zadanie["state"];
    wynik: Zadanie["outcome"];
    historia: Array<{ czas: string; urzadzenie: string; wynik: string }>;
  }>;
}

/** Mieszkanie wymaga uwagi sztabu: ktoś w strefie, wyciek albo brak odczytu. */
export function maProblem(m: MeterStatus): boolean {
  return (m.status === "AKTYWNOSC" && m.inEvacZone) || m.status === "WYCIEK" || m.status === "BRAK_DANYCH";
}

export function raportDlaSztabu(stan: StanSztabu): RaportWozu {
  const liczniki = Object.values(stan.liczniki);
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
    mieszkaniaZProblemami: liczniki
      .filter(maProblem)
      .sort((a, b) => a.buildingId.localeCompare(b.buildingId) || Number(a.apartment) - Number(b.apartment))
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
    wizyty: stan.zadania.map((z) => ({
      taskId: z.taskId,
      adres: adresZadania(z).replace(/\u00a0/g, " "),
      priorytet: z.priority,
      powod: OPIS_POWODU[z.reason],
      stan: z.state,
      wynik: z.outcome,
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
