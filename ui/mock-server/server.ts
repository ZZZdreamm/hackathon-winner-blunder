/**
 * MAKIETA odbiornika (komputer B) dla frontendu — implementuje KONTRAKT §5 (ws /ui, REST)
 * i §6 (/api/sync). Pozwala rozwijać i pokazywać UI bez backendu osoby B; prawdziwy odbiornik
 * zastępuje ją 1:1 na tym samym porcie.
 *
 * Uruchomienie: npm run mock
 *   PORT=3000, PIN=1234, SPEED=12 (przyspieszenie czasu; pętla 3,3 km przy 20 km/h trwa ok. 50 s),
 *   PAUSE_MS=8000 (postój w bazie między przejazdami), AUTOSTART=1 (tryb kryzysowy włączony od razu)
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { parsujMape } from "../src/wspolne/mapa";
import { dlugoscM, odlegloscM, punktNaLinii, type LonLat } from "../src/wspolne/geo";
import { WYNIKI, type MeterStatus, type Pojazd, type Status, type Zadanie, type Zdarzenie, type ZdarzenieUi } from "../src/wspolne/kontrakt";
import {
  brakDanych,
  BUDYNEK_BEZ_WODY,
  czyOdbierany,
  generujLiczniki,
  noweZadania,
  statusPoOdbiorze,
} from "./logika/scenariusz";
import { rozstrzygnij } from "./logika/rozstrzyganie";

const PORT = Number(process.env.PORT ?? 3000);
const PIN = process.env.PIN ?? "1234";
const SPEED = Number(process.env.SPEED ?? 12);
const ZASIEG_M = 150;
const INTERWAL_NADAWANIA_S = 16;
const PAUZA_MS = Number(process.env.PAUSE_MS ?? 8000);
const TICK_MS = 500;
/** Czasy startu przejazdów: 08:00, 10:00, 12:00 czasu symulacji (UTC, jak osiedle i odbiornik; PLAN §5). */
const STARTY_PRZEJAZDOW = ["2026-12-06T08:00:00Z", "2026-12-06T10:00:00Z", "2026-12-06T12:00:00Z"];

const wczytaj = (plik: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../data/${plik}`, import.meta.url)), "utf8"));
const mapa = parsujMape(wczytaj("osiedle.geojson"), wczytaj("strefa.geojson"), wczytaj("trasa.geojson"));
const liczniki = generujLiczniki(mapa);
const srodekBudynku = new Map(mapa.budynki.map((b) => [b.buildingId, b.srodek]));
const dlugoscTrasy = dlugoscM(mapa.trasa.linia);

// ---------- stan makiety ----------
type Faza = "baza" | "dojazd" | "przejazd" | "powrot";
const SIM_START_MS = Date.parse("2026-12-06T07:55:00Z");
let simMs = SIM_START_MS;
let kryzys: { active: boolean; area?: string; expiresAt?: string | null } = { active: false };
let faza: Faza = "baza";
let passId = 0;
let metryWFazie = 0;
let pozycja: LonLat = mapa.trasa.depot;
let pauzaDoMs = 0;
let odebraneWPrzejezdzie = new Set<string>();
let statusy = new Map<string, MeterStatus>();
let statusBudynkow = new Map<string, Status>();
let zadania: Zadanie[] = [];
let numerZadania = 0;
let serverSeq = 0;
const zdarzenia: Zdarzenie[] = [];
const seqZadania = new Map<string, number>();

const simIso = (): string => new Date(simMs).toISOString();

function pojazd(): Pojazd {
  return { lat: pozycja[1], lon: pozycja[0], passId, simTime: simIso(), inPass: faza === "przejazd" };
}

// ---------- WebSocket /ui ----------
const klienci = new Set<WebSocket>();

function rozeslij(z: ZdarzenieUi): void {
  const tekst = JSON.stringify(z);
  for (const k of klienci) if (k.readyState === WebSocket.OPEN) k.send(tekst);
}

function snapshot(): ZdarzenieUi {
  return {
    type: "snapshot",
    crisis: kryzys,
    vehicle: pojazd(),
    meters: [...statusy.values()],
    buildings: [...statusBudynkow].map(([buildingId, status]) => ({ buildingId, status })),
    tasks: zadania,
  };
}

// ---------- symulacja przejazdów ----------
function rozpocznijPrzejazd(): boolean {
  if (faza === "przejazd" || faza === "dojazd") return false;
  passId += 1;
  const start = STARTY_PRZEJAZDOW[passId - 1];
  if (start && Date.parse(start) > simMs) simMs = Date.parse(start);
  faza = "dojazd";
  metryWFazie = 0;
  odebraneWPrzejezdzie = new Set();
  console.log(`[makieta] przejazd ${passId} – start ${simIso()}`);
  return true;
}

function zakonczPrzejazd(): void {
  for (const l of liczniki) {
    if (!odebraneWPrzejezdzie.has(l.meterId)) {
      const m = brakDanych(l, statusy.get(l.meterId));
      statusy.set(l.meterId, m);
      rozeslij({ type: "meterStatus", ...m });
    }
  }
  const nowe = noweZadania(liczniki, statusy, zadania, simIso(), () => ++numerZadania);
  for (const z of nowe) seqZadania.set(z.taskId, ++serverSeq);
  if (nowe.length) {
    zadania = [...zadania, ...nowe];
    rozeslij({ type: "tasks", tasks: zadania });
  }
  console.log(`[makieta] przejazd ${passId} – koniec, nowych zadań: ${nowe.length}`);
}

function odbierzLiczniki(dtS: number): void {
  if (!kryzys.active) return; // bez trybu kryzysowego dekoder nie używa kluczy (KONTRAKT §5.2)
  for (const l of liczniki) {
    if (odebraneWPrzejezdzie.has(l.meterId) || !czyOdbierany(l, passId)) continue;
    const d = odlegloscM(pozycja, srodekBudynku.get(l.buildingId)!);
    if (d > ZASIEG_M) continue;
    // KONTRAKT §2.3: szansa odbioru pojedynczej ramki; licznik nadaje co ~INTERWAL_NADAWANIA_S
    // sekund symulacji, więc w jednym ticku (dt s) ma dt/INTERWAL_NADAWANIA_S okazji.
    const p0 = 0.95 - 0.6 * (d / ZASIEG_M) ** 2;
    const p = 1 - (1 - p0) ** (dtS / INTERWAL_NADAWANIA_S);
    if (Math.random() > p) continue;
    odebraneWPrzejezdzie.add(l.meterId);
    const m = statusPoOdbiorze(l, passId, simIso(), statusy.get(l.meterId));
    statusy.set(l.meterId, m);
    rozeslij({ type: "meterStatus", ...m });
    if (l.buildingId === BUDYNEK_BEZ_WODY && m.status === "BUDYNEK_BEZ_WODY" && !statusBudynkow.has(l.buildingId)) {
      statusBudynkow.set(l.buildingId, "BUDYNEK_BEZ_WODY");
      rozeslij({ type: "buildingStatus", buildingId: l.buildingId, status: "BUDYNEK_BEZ_WODY" });
    }
  }
}

function tick(): void {
  const dt = (TICK_MS / 1000) * SPEED;
  simMs += dt * 1000;
  const krok = (mapa.trasa.speedKmh / 3.6) * dt;
  const start = mapa.trasa.linia[0]!;
  switch (faza) {
    case "baza":
      if (kryzys.active && pauzaDoMs && Date.now() >= pauzaDoMs && passId < STARTY_PRZEJAZDOW.length) {
        pauzaDoMs = 0;
        rozpocznijPrzejazd();
      }
      break;
    case "dojazd": {
      metryWFazie += krok * 4; // dojazd z bazy szybciej, żeby demo nie czekało
      const odc = odlegloscM(mapa.trasa.depot, start);
      pozycja = punktNaLinii([mapa.trasa.depot, start], metryWFazie);
      if (metryWFazie >= odc) {
        faza = "przejazd";
        metryWFazie = 0;
      }
      break;
    }
    case "przejazd":
      metryWFazie += krok;
      pozycja = punktNaLinii(mapa.trasa.linia, metryWFazie);
      odbierzLiczniki(dt);
      if (metryWFazie >= dlugoscTrasy) {
        zakonczPrzejazd();
        faza = "powrot";
        metryWFazie = 0;
      }
      break;
    case "powrot": {
      metryWFazie += krok * 4;
      const odc = odlegloscM(start, mapa.trasa.depot);
      pozycja = punktNaLinii([start, mapa.trasa.depot], metryWFazie);
      if (metryWFazie >= odc) {
        faza = "baza";
        pauzaDoMs = Date.now() + PAUZA_MS; // „przewiń do następnego przejazdu”
      }
      break;
    }
  }
  rozeslij({ type: "vehicle", ...pojazd() });
}

// ---------- synchronizacja ekip (KONTRAKT §6) ----------
function poprawneZdarzenie(v: unknown): v is Zdarzenie {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.eventId === "string" &&
    typeof e.deviceId === "string" &&
    typeof e.taskId === "string" &&
    typeof e.seq === "number" &&
    typeof e.deviceTime === "string" &&
    !Number.isNaN(Date.parse(e.deviceTime)) &&
    typeof e.outcome === "string" &&
    (WYNIKI as readonly string[]).includes(e.outcome)
  );
}

function synchronizuj(cialo: unknown): { kod: number; odp: unknown } {
  if (typeof cialo !== "object" || cialo === null) return { kod: 400, odp: { error: "oczekiwano obiektu" } };
  const c = cialo as Record<string, unknown>;
  const cursor = typeof c.cursor === "number" ? c.cursor : 0;
  const wejscie = Array.isArray(c.events) ? c.events : [];
  const accepted: string[] = [];
  let zmiany = false;
  for (const e of wejscie) {
    if (!poprawneZdarzenie(e)) continue;
    accepted.push(e.eventId); // idempotentnie: powtórka też jest „przyjęta”
    if (zdarzenia.some((z) => z.eventId === e.eventId)) continue;
    const zapis: Zdarzenie = {
      eventId: e.eventId,
      deviceId: e.deviceId,
      seq: e.seq,
      taskId: e.taskId,
      outcome: e.outcome,
      note: typeof e.note === "string" ? e.note.slice(0, 500) : "",
      deviceTime: e.deviceTime,
      ...(e.resolve === true && e.deviceId === "SZTAB" ? { resolve: true } : {}),
      serverSeq: ++serverSeq,
    };
    zdarzenia.push(zapis);
    const i = zadania.findIndex((z) => z.taskId === zapis.taskId);
    if (i === -1) continue;
    const zad = zadania[i]!;
    const historia = [...zad.history, zapis];
    zadania[i] = { ...zad, history: historia, ...rozstrzygnij(historia) };
    seqZadania.set(zad.taskId, zapis.serverSeq!);
    zmiany = true;
  }
  if (zmiany) rozeslij({ type: "tasks", tasks: zadania });
  return {
    kod: 200,
    odp: {
      cursor: serverSeq,
      accepted,
      events: zdarzenia.filter((z) => (z.serverSeq ?? 0) > cursor),
      tasks: zadania.filter((z) => (seqZadania.get(z.taskId) ?? 0) > cursor),
    },
  };
}

// ---------- REST ----------
function wlaczKryzys(c: Record<string, unknown>): { kod: number; odp: unknown } {
  if (c.pin !== PIN) return { kod: 403, odp: { error: "zły PIN" } };
  const ttl = typeof c.ttlHours === "number" && c.ttlHours > 0 ? c.ttlHours : 72;
  kryzys = {
    active: true,
    area: typeof c.area === "string" && c.area ? c.area : "Osiedle Przykładowe",
    expiresAt: new Date(simMs + ttl * 3_600_000).toISOString(),
  };
  rozeslij({ type: "crisis", ...kryzys });
  if (passId === 0) pauzaDoMs = Date.now() + 2000;
  return { kod: 200, odp: kryzys };
}

function zakonczKryzys(c: Record<string, unknown>): { kod: number; odp: unknown } {
  if (c.pin !== PIN) return { kod: 403, odp: { error: "zły PIN" } };
  const raport = {
    liczniki: statusy.size,
    zadania: zadania.length,
    zamkniete: zadania.filter((z) => z.state === "ZAMKNIETE").length,
  };
  kryzys = { active: false };
  statusy = new Map();
  statusBudynkow = new Map();
  zadania = [];
  zdarzenia.length = 0;
  seqZadania.clear();
  passId = 0;
  faza = "baza";
  pauzaDoMs = 0;
  simMs = SIM_START_MS; // kolejne demo znów od 08:00
  pozycja = mapa.trasa.depot;
  rozeslij(snapshot());
  return { kod: 200, odp: { ended: true, raport } };
}

async function czytajCialo(req: IncomingMessage): Promise<unknown> {
  const czesci: Buffer[] = [];
  let rozmiar = 0;
  for await (const k of req) {
    const b = k as Buffer;
    rozmiar += b.length;
    if (rozmiar > 1_000_000) throw new Error("za duże żądanie");
    czesci.push(b);
  }
  const tekst = Buffer.concat(czesci).toString("utf8");
  return tekst ? (JSON.parse(tekst) as unknown) : {};
}

function wyslij(res: ServerResponse, kod: number, dane: unknown): void {
  res.writeHead(kod, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(JSON.stringify(dane));
}

const serwer = createServer((req, res) => {
  void (async () => {
    if (req.method === "OPTIONS") return wyslij(res, 204, {});
    const sciezka = new URL(req.url ?? "/", "http://localhost").pathname;
    if (req.method === "GET" && sciezka === "/api/health") return wyslij(res, 200, { ok: true, makieta: true });
    if (req.method !== "POST") return wyslij(res, 404, { error: "nie znaleziono" });
    let cialo: unknown;
    try {
      cialo = await czytajCialo(req);
    } catch {
      return wyslij(res, 400, { error: "niepoprawny JSON" });
    }
    const c = (typeof cialo === "object" && cialo !== null ? cialo : {}) as Record<string, unknown>;
    let wynik: { kod: number; odp: unknown };
    switch (sciezka) {
      case "/api/crisis":
        wynik = wlaczKryzys(c);
        break;
      case "/api/crisis/end":
        wynik = zakonczKryzys(c);
        break;
      case "/api/pass/start":
        wynik = kryzys.active
          ? rozpocznijPrzejazd()
            ? { kod: 200, odp: { passId } }
            : { kod: 409, odp: { error: "przejazd w toku" } }
          : { kod: 409, odp: { error: "tryb kryzysowy wyłączony" } };
        break;
      case "/api/sync":
        wynik = synchronizuj(cialo);
        break;
      default:
        wynik = { kod: 404, odp: { error: "nie znaleziono" } };
    }
    wyslij(res, wynik.kod, wynik.odp);
  })().catch((e: unknown) => {
    console.error(e);
    if (!res.headersSent) wyslij(res, 500, { error: "błąd makiety" });
  });
});

const wss = new WebSocketServer({ server: serwer, path: "/ui" });
wss.on("connection", (ws) => {
  klienci.add(ws);
  ws.send(JSON.stringify(snapshot()));
  ws.on("close", () => klienci.delete(ws));
  ws.on("error", () => klienci.delete(ws));
});

setInterval(tick, TICK_MS);
serwer.listen(PORT, () => {
  console.log(`[makieta] odbiornik na http://localhost:${PORT} (ws /ui, POST /api/*), PIN=${PIN}, ×${SPEED}`);
  if (process.env.AUTOSTART === "1") wlaczKryzys({ pin: PIN, area: "Osiedle Przykładowe" });
});
