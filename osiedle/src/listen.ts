/**
 * Odbiornik testowy: podłącza się do eteru jak wóz ratowniczy, jedzie po trasie z data/trasa.geojson
 * zgodnie z zegarem symulacji, dekoduje ramki i po każdym przejeździe drukuje podsumowanie.
 *
 *   npm run listen                                   # ws://localhost:8080/air, jazda po trasie
 *   npm run listen -- --url ws://192.168.1.10:8080/air
 *   npm run listen -- --pos 52.2214,21.0062          # stoi w miejscu (np. pod blokiem A)
 *   npm run listen -- --ndjson > dziennik.ndjson     # Reading (KONTRAKT §3) na stdout
 *   npm run listen -- --passes 3                     # kończy po 3 przejazdach
 */
import { WebSocket } from 'ws';
import { DEFAULT_DATA_DIR, loadData } from './data';
import type { LatLon } from './geo';
import { TestReceiver, type FrameMessage } from './receiver';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const url = arg('url') ?? 'ws://localhost:8080/air';
const rxId = arg('rx') ?? 'WOZ-TEST';
const fixed = arg('pos');
const ndjson = process.argv.includes('--ndjson');
const maxPasses = Number(arg('passes') ?? 0);
const data = loadData(arg('data') ?? process.env.DATA_DIR ?? DEFAULT_DATA_DIR);
const receiver = new TestReceiver(data);
const log = (s: string): void => {
  (ndjson ? process.stderr : process.stdout).write(`${s}\n`);
};

let fixedPos: LatLon | null = null;
if (fixed) {
  const [lat, lon] = fixed.split(',').map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('--pos oczekuje "lat,lon"');
  fixedPos = { lat: lat as number, lon: lon as number };
}

// Zegar symulacji odtwarzany z wiadomości "clock" (między nimi ekstrapolacja z prędkością).
let clockSim = NaN;
let clockReal = 0;
let speed = 0;
const simNow = (): number => clockSim + (Date.now() - clockReal) * speed;

let lastPass: number | null = null;
let finished = 0;

function position(): { pos: LatLon; passId: number | null } {
  if (fixedPos) return { pos: fixedPos, passId: null };
  const p = data.route.positionAt(simNow());
  return { pos: { lat: p.lat, lon: p.lon }, passId: p.passId };
}

const ws = new WebSocket(url);
ws.on('open', () => {
  ws.send(JSON.stringify({ type: 'hello', role: 'receiver', rxId }));
  log(`połączono z ${url} jako ${rxId} (${fixedPos ? 'pozycja stała' : `trasa: ${data.route.name}`})`);
});
ws.on('error', (e) => {
  log(`błąd połączenia: ${e.message}`);
  process.exit(1);
});
ws.on('close', () => {
  log('eter zamknął połączenie');
  process.exit(finished > 0 ? 0 : 1);
});
ws.on('message', (raw) => {
  const msg = JSON.parse(String(raw)) as { type: string } & Record<string, unknown>;
  if (msg.type === 'clock') {
    clockSim = Date.parse(String(msg.simTime));
    clockReal = Date.now();
    speed = Number(msg.speed);
  } else if (msg.type === 'frame') {
    const f = msg as unknown as FrameMessage;
    const { pos } = position();
    // Numer przejazdu z czasu nadania ramki (a nie z chwili jej dotarcia).
    const passId = fixedPos ? null : data.route.positionAt(Date.parse(f.simTime)).passId;
    const r = receiver.ingest(f, passId, pos);
    if (r && ndjson) process.stdout.write(`${JSON.stringify(r)}\n`);
  } else if (msg.type === 'error') {
    log(`eter zgłasza błąd: ${String(msg.message)}`);
  }
});

setInterval(() => {
  if (ws.readyState !== WebSocket.OPEN || Number.isNaN(clockSim)) return;
  const { pos, passId } = position();
  ws.send(JSON.stringify({ type: 'pos', rxId, lat: pos.lat, lon: pos.lon }));
  if (passId !== lastPass) {
    if (lastPass !== null) {
      log(receiver.summary(lastPass));
      finished++;
      if (maxPasses > 0 && finished >= maxPasses) {
        ws.close();
        setTimeout(() => process.exit(0), 100);
      }
    }
    if (passId !== null) log(`--- start przejazdu ${passId} (${new Date(simNow()).toISOString().slice(11, 19)} czasu symulacji)`);
    lastPass = passId;
  }
}, 250);
