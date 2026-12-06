import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { WebSocket } from 'ws';
import { decodeTelegram, parseKey } from '@hb/wmbus';
import { loadData } from '../src/data';
import { distanceM } from '../src/geo';
import { startServer, type RunningServer } from '../src/server';
import { DEFAULT_WORLD_OPTIONS } from '../src/world';

const data = loadData();
const keys = new Map(data.meters.map((m) => [m.meterId, parseKey(m.aesKey)]));
const building = new Map(data.meters.map((m) => [m.meterId, m.buildingId]));

function open(url: string): Promise<{ ws: WebSocket; messages: Array<Record<string, unknown>> }> {
  return new Promise((ok, fail) => {
    const ws = new WebSocket(url);
    const messages: Array<Record<string, unknown>> = [];
    ws.on('message', (raw) => messages.push(JSON.parse(String(raw)) as Record<string, unknown>));
    ws.once('open', () => ok({ ws, messages }));
    ws.once('error', fail);
  });
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function until<T>(fn: () => T | undefined, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error('przekroczono czas oczekiwania');
    await wait(20);
  }
}

describe('serwer osiedla przez prawdziwy WebSocket', () => {
  let server: RunningServer;

  before(async () => {
    server = await startServer({ port: 0, host: '127.0.0.1', txMinMs: 100, txMaxMs: 200, startSpeed: 1 });
  });
  after(async () => {
    await server.close();
  });

  it('odbiornik pod blokiem A dostaje zegar i ramki tylko z bloków w zasięgu 150 m', async () => {
    const { ws, messages } = await open(`ws://127.0.0.1:${server.port}/air`);
    const clock = await until(() => messages.find((m) => m.type === 'clock'));
    assert.equal(clock.simTime, '2026-12-06T07:55:00Z');
    const a = data.buildings.get('A')!.center;
    ws.send(JSON.stringify({ type: 'hello', role: 'receiver', rxId: 'E2E' }));
    ws.send(JSON.stringify({ type: 'pos', rxId: 'E2E', lat: a.lat, lon: a.lon }));
    await wait(1200);
    ws.close();
    const frames = messages.filter((m) => m.type === 'frame');
    assert.ok(frames.length > 100, `za mało ramek: ${frames.length}`);
    const seen = new Set<string>();
    for (const f of frames) {
      const hex = String(f.hex);
      const id = hex.slice(14, 16) + hex.slice(12, 14) + hex.slice(10, 12) + hex.slice(8, 10);
      const d = decodeTelegram(hex, keys.get(id));
      assert.equal(d.header.meterId, id);
      seen.add(building.get(id) ?? '?');
      assert.ok(typeof f.rssi === 'number' && f.rssi <= -36 && f.rssi >= -106);
    }
    const inRange = [...data.buildings.values()]
      .filter((b) => distanceM(b.center, a) <= DEFAULT_WORLD_OPTIONS.rangeM)
      .map((b) => b.buildingId)
      .sort();
    assert.ok(inRange.length >= 2, 'w zasięgu powinien być co najmniej jeden sąsiedni blok');
    assert.deepEqual([...seen].sort(), inRange);
  });

  it('panel: init, state, polecenia i błędy', async () => {
    const { ws, messages } = await open(`ws://127.0.0.1:${server.port}/panel`);
    const init = await until(() => messages.find((m) => m.type === 'init'));
    assert.equal((init.meters as unknown[]).length, 480);
    const state = await until(() => messages.find((m) => m.type === 'state'));
    assert.equal(String(state.models).length, 480);

    ws.send(JSON.stringify({ type: 'ctl', cmd: 'nieznane' }));
    const bad = await until(() => messages.find((m) => m.type === 'ack'));
    assert.equal(bad.ok, false);

    messages.length = 0;
    ws.send(JSON.stringify({ type: 'ctl', cmd: 'jump' }));
    const ok = await until(() => messages.find((m) => m.type === 'ack'));
    assert.equal(ok.ok, true);
    assert.equal(server.world.clock.speed, server.world.passSpeed);

    const meters = init.meters as Array<{ meterId: string; buildingId: string; apartment: string }>;
    const a5 = meters.findIndex((m) => m.buildingId === 'A' && m.apartment === '5');
    messages.length = 0;
    ws.send(JSON.stringify({ type: 'ctl', cmd: 'setModel', meterIds: [meters[a5]!.meterId], model: 'OSOBA' }));
    await until(() => messages.find((m) => m.type === 'ack' && m.ok === true));
    const ackAt = messages.findIndex((m) => m.type === 'ack');
    const st = await until(() => messages.find((m, i) => i > ackAt && m.type === 'state'));
    assert.equal(String(st.models)[a5], 'O');
    ws.close();
  });

  it('HTTP: panel i /api/state, nieznana ścieżka WebSocket odrzucona', async () => {
    const html = await fetch(`http://127.0.0.1:${server.port}/`);
    assert.equal(html.status, 200);
    assert.match(await html.text(), /panel reżysera/);
    const js = await fetch(`http://127.0.0.1:${server.port}/panel.js`);
    assert.equal(js.headers.get('content-type'), 'text/javascript; charset=utf-8');
    const api = (await (await fetch(`http://127.0.0.1:${server.port}/api/state`)).json()) as { type: string };
    assert.equal(api.type, 'state');
    assert.equal((await fetch(`http://127.0.0.1:${server.port}/nie-ma`)).status, 404);
    await assert.rejects(open(`ws://127.0.0.1:${server.port}/zla-sciezka`));
  });
});
