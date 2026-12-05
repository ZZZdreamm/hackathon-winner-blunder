/** Wywołania REST odbiornika (KONTRAKT §5.2) oraz rozstrzyganie konfliktu przez sztab (§6.3 pkt 3). */
import type { OdpowiedzSync, Wynik, Zdarzenie } from "../wspolne/kontrakt";
import { noweId } from "../wspolne/id";

async function post<T>(api: string, sciezka: string, tresc: unknown): Promise<T> {
  const odp = await fetch(`${api}${sciezka}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(tresc),
  });
  if (!odp.ok) {
    const opis = await odp.text().catch(() => "");
    throw new Error(`${sciezka}: HTTP ${odp.status}${opis ? ` – ${opis.slice(0, 200)}` : ""}`);
  }
  const tekst = await odp.text();
  return (tekst ? JSON.parse(tekst) : {}) as T;
}

export function wlaczKryzys(api: string, area: string, pin: string, ttlHours = 72): Promise<unknown> {
  return post(api, "/crisis", { area, ttlHours, pin });
}

export function zakonczKryzys(api: string, pin: string): Promise<unknown> {
  return post(api, "/crisis/end", { pin, purge: true });
}

export function rozpocznijPrzejazd(api: string): Promise<unknown> {
  return post(api, "/pass/start", {});
}

/** Identyfikator laptopa w wozie jako „urządzenia” zgłaszającego wyniki wizyt (KONTRAKT §6). */
export const URZADZENIE_WOZU = "WOZ-LAPTOP";

/**
 * Wynik wizyty wpisany na laptopie w wozie (pracownik wraca do wozu i klika). Ponowne kliknięcie
 * innego wyniku poprawia poprzedni: dla jednego urządzenia liczy się ostatnie zgłoszenie (po seq).
 */
export function zapiszWynik(api: string, taskId: string, outcome: Wynik, deviceTime: string): Promise<OdpowiedzSync> {
  const zdarzenie: Zdarzenie = {
    eventId: noweId(),
    deviceId: URZADZENIE_WOZU,
    seq: Date.now(),
    taskId,
    outcome,
    note: "",
    deviceTime,
  };
  return post<OdpowiedzSync>(api, "/sync", { deviceId: URZADZENIE_WOZU, cursor: 0, events: [zdarzenie] });
}

/** Rozstrzygnięcie konfliktu: zdarzenie z deviceId "SZTAB" i resolve: true (KONTRAKT §6.3). */
export function rozstrzygnij(
  api: string,
  taskId: string,
  outcome: Wynik,
  deviceTime: string,
): Promise<OdpowiedzSync> {
  const zdarzenie: Zdarzenie = {
    eventId: noweId(),
    deviceId: "SZTAB",
    seq: Date.now(),
    taskId,
    outcome,
    note: "rozstrzygnięcie sztabu",
    deviceTime,
    resolve: true,
  };
  return post<OdpowiedzSync>(api, "/sync", { deviceId: "SZTAB", cursor: 0, events: [zdarzenie] });
}
