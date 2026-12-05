import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { newClient } from './air';
import { isoSeconds } from './clock';
import { aptKey, loadData, DEFAULT_DATA_DIR } from './data';
import { MODEL_CODE, MODEL_NAMES, type ModelName } from './models';
import { QUICK_ACTIONS } from './scenario-config';
import { DEFAULT_WORLD_OPTIONS, World, type WorldOptions } from './world';

const PANEL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../panel');
const STATIC: Record<string, { file: string; type: string }> = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/panel.js': { file: 'panel.js', type: 'text/javascript; charset=utf-8' },
  '/panel.css': { file: 'panel.css', type: 'text/css; charset=utf-8' },
};

export interface ServerOptions extends Partial<Omit<WorldOptions, 'data'>> {
  port?: number;
  host?: string;
  dataDir?: string;
  tickMs?: number;
}

export interface RunningServer {
  port: number;
  world: World;
  close(): Promise<void>;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function wsSend(ws: WebSocket, msg: object): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

/** Uruchamia komputer A: eter (ws /air), panel reżysera (http / i ws /panel). */
export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const data = loadData(options.dataDir ?? DEFAULT_DATA_DIR);
  const world = new World({ ...DEFAULT_WORLD_OPTIONS, ...options, data });
  const panels = new Set<WebSocket>();

  const initMessage = (): object => ({
    type: 'init',
    buildings: [...data.buildings.values()].map((b) => ({
      buildingId: b.buildingId,
      label: b.label,
      staircases: b.staircases,
      floors: b.floors,
      aptsPerFloor: b.aptsPerFloor,
      inZone: b.inZone,
      center: b.center,
    })),
    meters: world.meters.map((m) => ({
      meterId: m.meterId,
      buildingId: m.def.buildingId,
      staircase: m.def.staircase,
      floor: m.def.floor,
      apartment: m.def.apartment,
      riserId: m.def.riserId,
      hasDailyHistory: m.def.hasDailyHistory,
      mops: data.mops.find((x) => aptKey(x.buildingId, x.apartment) === aptKey(m.def.buildingId, m.def.apartment))
        ?.category ?? null,
      role: m.role,
    })),
    quickActions: QUICK_ACTIONS.map((a) => ({ id: a.id, label: a.label })),
    models: MODEL_NAMES,
    geo: data.geo,
    config: { rangeM: world.opts.rangeM, passSpeed: world.opts.passSpeed, afterPassSpeed: world.opts.afterPassSpeed },
  });

  const stateMessage = (): object => {
    const t = world.clock.now();
    const pass = world.passInfo(t);
    return {
      type: 'state',
      clock: { simTime: isoSeconds(t), speed: world.clock.speed },
      pass: {
        current: pass.current
          ? { passId: pass.current.passId, progress: pass.current.progress, endsAt: isoSeconds(pass.current.endsAt) }
          : null,
        next: { passId: pass.next.passId, startsAt: isoSeconds(pass.next.startsAt) },
      },
      vehicle: data.route.positionAt(t),
      models: world.meters.map((m) => MODEL_CODE[m.modelAt(t)]).join(''),
      flowing: world.meters.map((m) => (m.flowAt(t) > 0 ? '1' : '0')).join(''),
      silent: world.meters.map((m) => (m.isTransmitting(t) ? '0' : '1')).join(''),
      waterOff: [...world.waterOff.keys()],
      tx: { total: world.txTotal },
      receivers: [...world.eter.clients].map((c) => ({
        role: c.role,
        rxId: c.rxId,
        pos: c.pos,
        stats: c.stats,
        load: Math.round(c.load * 10) / 10,
      })),
    };
  };

  const handlePanel = (ws: WebSocket, raw: string): void => {
    const ack = (ok: boolean, message: string): void => wsSend(ws, { type: 'ack', ok, message });
    try {
      const msg = JSON.parse(raw) as Record<string, unknown>;
      if (msg.type !== 'ctl') throw new Error('oczekiwano {"type":"ctl", ...}');
      switch (msg.cmd) {
        case 'speed':
          if (typeof msg.speed !== 'number') throw new Error('speed musi być liczbą');
          {
            const set = world.setSpeed(msg.speed);
            if (set !== msg.speed) {
              ack(true, `W trakcie przejazdu zegar najwyżej ×${set}: inaczej liczniki nie zdążą nadać`);
            } else {
              ack(true, set === 0 ? 'Pauza' : `Prędkość ×${set}`);
            }
          }
          break;
        case 'jump':
          ack(true, `Przewinięto do przejazdu ${world.jumpToNextPass()}`);
          break;
        case 'reset':
          world.reset();
          for (const p of panels) wsSend(p, initMessage());
          ack(true, 'Scenariusz zresetowany');
          break;
        case 'setModel': {
          const ids = msg.meterIds;
          if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) {
            throw new Error('meterIds musi być listą tekstów');
          }
          const n = world.setModel(ids as string[], msg.model as ModelName);
          ack(true, `Model ${String(msg.model)}: ${n} mieszk.`);
          break;
        }
        case 'water':
          if (typeof msg.buildingId !== 'string' || typeof msg.on !== 'boolean') {
            throw new Error('water wymaga buildingId i on');
          }
          world.setBuildingWater(msg.buildingId, msg.on);
          ack(true, `${msg.on ? 'Przywrócono' : 'Odcięto'} wodę: ${msg.buildingId}`);
          break;
        case 'action':
          if (typeof msg.id !== 'string') throw new Error('action wymaga id');
          ack(true, world.runAction(msg.id));
          break;
        default:
          throw new Error(`nieznane polecenie: ${String(msg.cmd)}`);
      }
      for (const p of panels) wsSend(p, stateMessage());
    } catch (e) {
      ack(false, (e as Error).message);
    }
  };

  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'tylko GET' });
      if (url.pathname === '/api/state') return sendJson(res, 200, stateMessage());
      if (url.pathname === '/api/init') return sendJson(res, 200, initMessage());
      if (url.pathname === '/data/warszawa-osm.geojson') {
        // Podkład mapy z OpenStreetMap (opcjonalny): ulice, budynki, Wisła.
        try {
          const body = await readFile(join(data.dir, 'warszawa-osm.geojson'));
          res.writeHead(200, { 'content-type': 'application/geo+json; charset=utf-8', 'cache-control': 'max-age=3600' });
          res.end(body);
        } catch {
          sendJson(res, 404, { error: 'brak data/warszawa-osm.geojson' });
        }
        return;
      }
      const st = STATIC[url.pathname];
      if (!st) return sendJson(res, 404, { error: 'nie ma takiej ścieżki' });
      try {
        const body = await readFile(join(PANEL_DIR, st.file));
        res.writeHead(200, { 'content-type': st.type, 'cache-control': 'no-store' });
        res.end(body);
      } catch {
        sendJson(res, 500, { error: `brak pliku panelu ${st.file}` });
      }
    })();
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  http.on('upgrade', (req, socket, head) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (path !== '/air' && path !== '/panel') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (path === '/air') {
        const client = newClient((msg) => wsSend(ws, msg));
        world.eter.attach(client);
        wsSend(ws, { type: 'clock', simTime: isoSeconds(world.clock.now()), speed: world.clock.speed });
        ws.on('message', (raw) => world.eter.handleMessage(client, String(raw)));
        ws.on('close', () => world.eter.detach(client));
      } else {
        panels.add(ws);
        wsSend(ws, initMessage());
        wsSend(ws, stateMessage());
        ws.on('message', (raw) => handlePanel(ws, String(raw)));
        ws.on('close', () => panels.delete(ws));
      }
      ws.on('error', () => ws.terminate());
    });
  });

  const tickTimer = setInterval(() => world.tick(), options.tickMs ?? 50);
  const clockTimer = setInterval(() => world.eter.broadcastClock(world.clock.now(), world.clock.speed), 1000);
  const panelTimer = setInterval(() => {
    if (panels.size === 0) return;
    const s = stateMessage();
    for (const p of panels) wsSend(p, s);
  }, 500);
  const unsubscribe = world.clock.onChange(() =>
    world.eter.broadcastClock(world.clock.now(), world.clock.speed),
  );

  await new Promise<void>((ok, fail) => {
    http.once('error', fail);
    http.listen(options.port ?? 8080, options.host ?? '0.0.0.0', () => ok());
  });

  return {
    port: (http.address() as AddressInfo).port,
    world,
    close: async () => {
      clearInterval(tickTimer);
      clearInterval(clockTimer);
      clearInterval(panelTimer);
      unsubscribe();
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((ok) => wss.close(() => ok()));
      await new Promise<void>((ok) => http.close(() => ok()));
    },
  };
}
