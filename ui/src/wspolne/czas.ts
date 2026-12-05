/**
 * Formatowanie czasu. Czas symulacji jest w UTC i wyświetlany bez przeliczania stref
 * (KONTRAKT §2.2), tak samo jak w panelu osiedla (A) — oba ekrany demo pokazują te same godziny.
 */

const fmtGodzina = new Intl.DateTimeFormat("pl-PL", {
  timeZone: "UTC",
  hour: "2-digit",
  minute: "2-digit",
});

const fmtGodzinaSek = new Intl.DateTimeFormat("pl-PL", {
  timeZone: "UTC",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function data(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function godzina(iso: string | null | undefined): string {
  const d = data(iso);
  return d ? fmtGodzina.format(d) : "–";
}

const fmtGodzinaLokalna = new Intl.DateTimeFormat("pl-PL", { hour: "2-digit", minute: "2-digit" });

/** Godzina z zegara urządzenia (czas rzeczywisty, strefa telefonu) — np. ostatnia synchronizacja. */
export function godzinaLokalna(iso: string | null | undefined): string {
  const d = data(iso);
  return d ? fmtGodzinaLokalna.format(d) : "–";
}

export function godzinaZSekundami(iso: string | null | undefined): string {
  const d = data(iso);
  return d ? fmtGodzinaSek.format(d) : "–";
}

/** „71:59” — godziny:minuty pozostałe do `doIso` liczone od `odIso`. Ujemne → „00:00”. */
export function pozostalo(odIso: string | null | undefined, doIso: string | null | undefined): string {
  const od = data(odIso);
  const doCzasu = data(doIso);
  if (!od || !doCzasu) return "–";
  const min = Math.max(0, Math.floor((doCzasu.getTime() - od.getTime()) / 60_000));
  const h = Math.floor(min / 60);
  return `${String(h).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** „2 h 05 min temu” albo „przed chwilą”. */
export function ileTemu(odIso: string | null | undefined, terazIso: string | null | undefined): string {
  const od = data(odIso);
  const teraz = data(terazIso);
  if (!od || !teraz) return "–";
  const min = Math.floor((teraz.getTime() - od.getTime()) / 60_000);
  if (min < 1) return "przed chwilą";
  if (min < 60) return `${min} min temu`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min temu`;
}
