#!/usr/bin/env node
/**
 * Uruchamia kilka procesów demo naraz, na Windowsie, Linuksie/WSL i macOS (zamiast skryptu w bashu).
 * Każda linia wyjścia ma przedrostek [nazwa]. Ctrl+C albo zakończenie jednego procesu
 * (np. zajęty port) zatrzymuje wszystkie.
 *
 * Użycie: node tools/uruchom.mjs demo      (A osiedle + B odbiornik + C UI)
 *         node tools/uruchom.mjs ui-demo   (makieta odbiornika + UI)
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const KORZEN = join(dirname(fileURLToPath(import.meta.url)), "..");

const ZESTAWY = {
  demo: {
    minNode: 20,
    procesy: [
      { nazwa: "osiedle", katalog: ".", polecenie: "npm run osiedle", poMs: 0 },
      { nazwa: "odbiornik", katalog: "odbiornik", polecenie: "npm start", poMs: 2000 },
      { nazwa: "ui", katalog: "ui", polecenie: "npm run dev", poMs: 4000 },
    ],
    adresy: ["panel osiedla: http://localhost:8080/", "sztab: http://localhost:5173/", "ekipa: http://<IP>:5173/ekipa/"],
  },
  "ui-demo": {
    minNode: 18,
    procesy: [
      { nazwa: "makieta", katalog: "ui", polecenie: "npm run mock", poMs: 0 },
      { nazwa: "ui", katalog: "ui", polecenie: "npm run dev", poMs: 1000 },
    ],
    adresy: ["sztab: http://localhost:5173/ (PIN 1234)", "ekipa: http://<IP>:5173/ekipa/"],
  },
};

const nazwaZestawu = process.argv[2] ?? "";
const zestaw = ZESTAWY[nazwaZestawu];
if (!zestaw) {
  console.error(`Użycie: node tools/uruchom.mjs <${Object.keys(ZESTAWY).join("|")}>`);
  process.exit(2);
}

const wersja = Number(process.versions.node.split(".")[0]);
if (wersja < zestaw.minNode) {
  console.error(`Potrzebny Node >= ${zestaw.minNode}, a jest ${process.version}.`);
  process.exit(1);
}

const WINDOWS = process.platform === "win32";
const dzieci = [];
let konczenie = false;

function zatrzymaj(dziecko) {
  if (dziecko.exitCode !== null || dziecko.signalCode !== null || dziecko.pid === undefined) return;
  if (WINDOWS) {
    // shell: true uruchamia cmd.exe; /T zamyka też npm i node pod nim.
    spawn("taskkill", ["/pid", String(dziecko.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      process.kill(-dziecko.pid, "SIGTERM"); // cała grupa procesów (detached)
    } catch {
      /* już nie żyje */
    }
  }
}

function zakoncz(kod) {
  if (konczenie) return;
  konczenie = true;
  for (const d of dzieci) zatrzymaj(d);
  setTimeout(() => process.exit(kod), 500);
}

function przekaz(strumien, cel, przedrostek) {
  createInterface({ input: strumien }).on("line", (linia) => cel.write(`${przedrostek} ${linia}\n`));
}

function uruchom({ nazwa, katalog, polecenie }) {
  if (konczenie) return;
  const dziecko = spawn(polecenie, {
    cwd: join(KORZEN, katalog),
    shell: true,
    detached: !WINDOWS,
    stdio: ["ignore", "pipe", "pipe"],
  });
  dzieci.push(dziecko);
  const przedrostek = `[${nazwa}]`.padEnd(12);
  przekaz(dziecko.stdout, process.stdout, przedrostek);
  przekaz(dziecko.stderr, process.stderr, przedrostek);
  dziecko.on("error", (e) => {
    console.error(`${przedrostek} nie uruchomiono: ${e.message}`);
    zakoncz(1);
  });
  dziecko.on("exit", (kod, sygnal) => {
    if (konczenie) return;
    console.error(`${przedrostek} zakończył się (${sygnal ?? `kod ${kod}`}), zatrzymuję resztę.`);
    zakoncz(kod || 1);
  });
}

process.on("SIGINT", () => zakoncz(0));
process.on("SIGTERM", () => zakoncz(0));

for (const p of zestaw.procesy) setTimeout(() => uruchom(p), p.poMs);
console.log(`Uruchamiam: ${zestaw.procesy.map((p) => p.nazwa).join(" + ")}. Ctrl+C zatrzymuje wszystko.`);
for (const a of zestaw.adresy) console.log(`  ${a}`);
