/**
 * Scenariusz makiety (PLAN-PROJEKTU §5): deterministyczne statusy liczników w kolejnych przejazdach
 * i generowanie zadań (§6). To MAKIETA dla frontendu — prawdziwą analizę robi odbiornik osoby B.
 */
import type { KategoriaMops, MeterStatus, Powod, Status, Zadanie } from "../../src/wspolne/kontrakt";
import { budynekWStrefie, type Mapa } from "../../src/wspolne/mapa";
import { liczbaLokali, polozenieLokalu } from "../../src/wspolne/lokale";

export interface LicznikMakiety {
  meterId: string;
  buildingId: string;
  staircase: number;
  floor: number;
  apartment: string;
  inEvacZone: boolean;
  mops: KategoriaMops | null;
  hasDailyHistory: boolean;
}

/** Osoby z listy MOPS (KONTRAKT §4.2) w makiecie. */
export const MOPS: Record<string, KategoriaMops> = {
  "E-12": "SAMOTNY_SENIOR",
  "F-79": "OPIEKA_DOMOWA",
};

/** Mieszkania w strefie, w których ktoś został (od przejazdu 2). */
export const ZOSTALI = ["A-5", "B-23", "C-61"];
/** Mieszkanie zabrane przez ekipę przed przejazdem 3. */
export const ZABRANI_PRZED_3 = ["A-5"];
export const WYCIEKI = ["B-17"];
/** Liczniki, których wóz nie odbiera od przejazdu 2 (np. piwnica, zbrojenie). */
export const NIEODBIERANE = ["F-79", "F-80"];
export const BUDYNEK_BEZ_WODY = "D";

const klucz = (b: string, apt: string): string => `${b}-${apt}`;

export function generujLiczniki(mapa: Mapa): LicznikMakiety[] {
  const wynik: LicznikMakiety[] = [];
  mapa.budynki.forEach((b, i) => {
    const wStrefie = budynekWStrefie(b, mapa.strefy);
    for (let n = 1; n <= liczbaLokali(b); n++) {
      const apt = String(n);
      const p = polozenieLokalu(b, apt);
      if (!p) continue;
      wynik.push({
        meterId: `25${i + 1}0${String(n).padStart(4, "0")}`,
        buildingId: b.buildingId,
        staircase: p.staircase,
        floor: p.floor,
        apartment: apt,
        inEvacZone: wStrefie,
        mops: MOPS[klucz(b.buildingId, apt)] ?? null,
        hasDailyHistory: n % 2 === 0,
      });
    }
  });
  return wynik;
}

export function czyOdbierany(l: LicznikMakiety, passId: number): boolean {
  return !(passId >= 2 && NIEODBIERANE.includes(klucz(l.buildingId, l.apartment)));
}

const minus = (iso: string, minuty: number): string => new Date(Date.parse(iso) - minuty * 60_000).toISOString();

/** Status licznika po odebraniu go w przejeździe `passId` o czasie `simTime`. */
export function statusPoOdbiorze(
  l: LicznikMakiety,
  passId: number,
  simTime: string,
  poprzedni: MeterStatus | undefined,
): MeterStatus {
  const k = klucz(l.buildingId, l.apartment);
  const n = Number(l.apartment);
  const passes = [...new Set([...(poprzedni?.passes ?? []), passId])].sort((a, b) => a - b);
  const baza = {
    meterId: l.meterId,
    buildingId: l.buildingId,
    apartment: l.apartment,
    floor: l.floor,
    inEvacZone: l.inEvacZone,
    mops: l.mops,
    lastSeen: simTime,
    passes,
  };
  const ustaw = (
    status: Status,
    confidence: MeterStatus["confidence"],
    deltaL: number | null,
    lastActivity: string | null,
  ): MeterStatus => ({
    ...baza,
    status,
    confidence,
    deltaL,
    deltaH: deltaL === null ? null : passId === 1 ? godzinOdPolnocy(simTime) : 2,
    lastActivity,
  });

  // Przejazd 1 bez rekordu dobowego — potrzebny drugi odczyt.
  if (passId === 1 && !l.hasDailyHistory) return ustaw("CZEKA", "SREDNIA", null, null);
  if (l.buildingId === BUDYNEK_BEZ_WODY) return ustaw("BUDYNEK_BEZ_WODY", "WYSOKA", 0, null);
  if (WYCIEKI.includes(k)) return ustaw("WYCIEK", "WYSOKA", 24, simTime);
  const zostal = ZOSTALI.includes(k) && passId >= 2 && !(passId >= 3 && ZABRANI_PRZED_3.includes(k));
  if (zostal) return ustaw("AKTYWNOSC", "WYSOKA", 10 + ((n * 7) % 50), minus(simTime, 5 + (n % 40)));
  if (l.mops) return ustaw("CISZA", "WYSOKA", 0, minus(simTime, 14 * 60));
  if (l.inEvacZone) return ustaw("CISZA", "SREDNIA", 0, poprzedni?.lastActivity ?? null);
  if (n % 7 === 0) return ustaw("CISZA", "SREDNIA", 0, null);
  return ustaw("AKTYWNOSC", "WYSOKA", 5 + ((n * 13) % 80), minus(simTime, n % 90));
}

/** Licznik nieodebrany w zakończonym przejeździe → BRAK_DANYCH (zachowujemy ostatnie wartości). */
export function brakDanych(l: LicznikMakiety, poprzedni: MeterStatus | undefined): MeterStatus {
  return {
    meterId: l.meterId,
    buildingId: l.buildingId,
    apartment: l.apartment,
    floor: l.floor,
    inEvacZone: l.inEvacZone,
    mops: l.mops,
    status: "BRAK_DANYCH",
    confidence: "SREDNIA",
    deltaL: poprzedni?.deltaL ?? null,
    deltaH: poprzedni?.deltaH ?? null,
    lastActivity: poprzedni?.lastActivity ?? null,
    lastSeen: poprzedni?.lastSeen ?? null,
    passes: poprzedni?.passes ?? [],
  };
}

function godzinOdPolnocy(iso: string): number {
  const d = new Date(iso);
  const polnoc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round(((d.getTime() - polnoc) / 3_600_000) * 10) / 10;
}

interface Regula {
  priority: 1 | 2 | 3;
  reason: Powod;
}

/** Reguły priorytetów z PLAN-PROJEKTU §6. */
export function regulaZadania(m: MeterStatus): Regula | null {
  if (m.status === "AKTYWNOSC" && m.inEvacZone) return { priority: 1, reason: "STREFA_AKTYWNOSC" };
  if (m.mops && m.status === "CISZA") {
    return m.confidence === "WYSOKA" ? { priority: 1, reason: "MOPS_CISZA" } : { priority: 2, reason: "MOPS_CISZA" };
  }
  if (m.mops && m.status === "BRAK_DANYCH") return { priority: 2, reason: "MOPS_BRAK_DANYCH" };
  if (m.status === "WYCIEK" && m.inEvacZone) return { priority: 3, reason: "WYCIEK" };
  return null;
}

/**
 * Nowe zadania na podstawie statusów (po zakończeniu przejazdu). Nie duplikuje zadań:
 * jedno otwarte zadanie na licznik. Reguła 4 (§6.3): NIKOGO + późniejsza AKTYWNOSC → nowe zadanie.
 */
export function noweZadania(
  liczniki: readonly LicznikMakiety[],
  statusy: ReadonlyMap<string, MeterStatus>,
  istniejace: readonly Zadanie[],
  simTime: string,
  kolejnyNumer: () => number,
): Zadanie[] {
  const wynik: Zadanie[] = [];
  for (const l of liczniki) {
    const m = statusy.get(l.meterId);
    if (!m) continue;
    const zadaniaLicznika = istniejace.filter((z) => z.meterId === l.meterId);
    const otwarte = zadaniaLicznika.some((z) => z.state !== "ZAMKNIETE");
    if (otwarte) continue;
    let regula = regulaZadania(m);
    if (zadaniaLicznika.length > 0) {
      const ostatnie = zadaniaLicznika[zadaniaLicznika.length - 1]!;
      const ostatniRaport = ostatnie.history[ostatnie.history.length - 1];
      const poWizycie =
        ostatnie.outcome === "NIKOGO" &&
        m.status === "AKTYWNOSC" &&
        ostatniRaport !== undefined &&
        m.lastSeen !== null &&
        Date.parse(m.lastSeen) > Date.parse(ostatniRaport.deviceTime);
      regula = poWizycie ? { priority: 1, reason: "AKTYWNOSC_PO_WIZYCIE" } : null;
    }
    if (!regula) continue;
    wynik.push({
      taskId: `T-${String(kolejnyNumer()).padStart(4, "0")}`,
      meterId: l.meterId,
      buildingId: l.buildingId,
      staircase: l.staircase,
      floor: l.floor,
      apartment: l.apartment,
      priority: regula.priority,
      reason: regula.reason,
      createdAt: simTime,
      state: "OTWARTE",
      outcome: null,
      conflict: false,
      history: [],
    });
  }
  // Kolejność w grupie (§6): najpierw lista MOPS, potem najdłuższy czas od ostatniej aktywności.
  const ostatniaAktywnosc = (z: Zadanie): number => {
    const la = statusy.get(z.meterId)?.lastActivity;
    return la ? Date.parse(la) : -Infinity;
  };
  const mops = (z: Zadanie): number => (statusy.get(z.meterId)?.mops ? 0 : 1);
  return wynik.sort(
    (a, b) => a.priority - b.priority || mops(a) - mops(b) || ostatniaAktywnosc(a) - ostatniaAktywnosc(b),
  );
}
