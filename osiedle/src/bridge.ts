/**
 * A6: most z prawdziwego radia do systemu.
 *
 * Surowe ramki (wmbusmeters --logtelegrams albo rtl_wmbus) trafiają do eteru jako
 * {"type":"inject"} i dochodzą do wszystkich odbiorników z source "radio".
 * Linie JSON z wmbusmeters (--format=json) są zamieniane na Reading (KONTRAKT §3) i wypisywane
 * na stdout, skąd ingest odbiornika (B1) czyta je z stdin.
 *
 *   rtl_sdr -f 868.95M -s 1.6e6 - | rtl_wmbus | npm run -s bridge -- --eter ws://localhost:8080/air
 *   wmbusmeters --logtelegrams --format=json rtlwmbus 2>&1 | npm run -s bridge -- --eter ws://A:8080/air
 *   wmbusmeters --format=json rtlwmbus Lipowa5 apatorna1 12345678 KLUCZ | npm run -s bridge > readings.ndjson
 */
import { createInterface } from 'node:readline';
import { WebSocket } from 'ws';
import { parseBridgeLine } from './bridge-parse';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const eterUrl = arg('eter');
const defaultRssi = Number(arg('rssi') ?? -80);
let ws: WebSocket | null = null;
const queue: string[] = [];
const stats = { telegrams: 0, readings: 0, errors: 0 };

function connect(): void {
  if (!eterUrl) return;
  ws = new WebSocket(eterUrl);
  ws.on('open', () => {
    ws?.send(JSON.stringify({ type: 'hello', role: 'bridge', rxId: 'MOST-RADIO' }));
    for (const m of queue.splice(0)) ws?.send(m);
    process.stderr.write(`most: połączono z eterem ${eterUrl}\n`);
  });
  ws.on('message', (raw) => {
    const msg = JSON.parse(String(raw)) as Record<string, unknown>;
    if (msg.type === 'error') process.stderr.write(`most: eter odrzucił ramkę: ${String(msg.message)}\n`);
  });
  ws.on('close', () => {
    process.stderr.write('most: eter rozłączony, ponawiam za 2 s\n');
    setTimeout(connect, 2000);
  });
  ws.on('error', () => undefined);
}

function inject(hex: string, rssi: number | null): void {
  const msg = JSON.stringify({ type: 'inject', hex, rssi: rssi ?? defaultRssi });
  if (ws?.readyState === WebSocket.OPEN) ws.send(msg);
  else if (queue.length < 1000) queue.push(msg);
}

connect();
const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const r = parseBridgeLine(line);
  if (!r) return;
  if (r.kind === 'error') {
    stats.errors++;
    process.stderr.write(`most: pominięto linię (${r.message})\n`);
  } else if (r.kind === 'telegram') {
    stats.telegrams++;
    if (eterUrl) inject(r.hex, r.rssi);
    else process.stdout.write(`${JSON.stringify({ kind: 'telegram', hex: r.hex })}\n`);
  } else {
    stats.readings++;
    process.stdout.write(`${JSON.stringify(r.reading)}\n`);
  }
});
rl.on('close', () => {
  process.stderr.write(`most: koniec wejścia: ramki ${stats.telegrams}, odczyty JSON ${stats.readings}, błędy ${stats.errors}\n`);
  setTimeout(() => process.exit(0), 300);
});
