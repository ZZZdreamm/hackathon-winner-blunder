import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import type { ApiResult, Receiver, UiMessage } from "./receiver.js";

const MAX_BODY = 1_000_000;

export interface ServerHooks {
  /** POST /api/vehicle/dispatch: wysłanie symulowanego wozu w trasę (poza kontraktem, wygoda demo). */
  dispatchVehicle?: () => ApiResult;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
  });
  res.end(data);
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("za duże zapytanie"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) return resolve({});
      try {
        const parsed: unknown = JSON.parse(text);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) reject(new Error("treść musi być obiektem JSON"));
        else resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new Error("nieprawidłowy JSON"));
      }
    });
    req.on("error", reject);
  });
}

export function createApiServer(rx: Receiver, hooks: ServerHooks = {}): { server: Server; wss: WebSocketServer } {
  const wss = new WebSocketServer({ noServer: true });

  const broadcast = (msg: UiMessage): void => {
    const data = JSON.stringify(msg);
    for (const client of wss.clients) if (client.readyState === WebSocket.OPEN) client.send(data);
  };
  rx.on("ui", broadcast);

  wss.on("connection", (ws) => {
    ws.send(JSON.stringify({ type: "snapshot", ...rx.snapshot() }));
  });

  const routes: Record<string, (body: Record<string, unknown>) => ApiResult> = {
    "POST /api/crisis": (b) => rx.startCrisis(b),
    "POST /api/crisis/end": (b) => rx.endCrisis(b),
    "POST /api/pass/start": () => rx.startPassManually(),
    "POST /api/sync": (b) => rx.sync(b),
    "POST /api/vehicle/dispatch": () =>
      hooks.dispatchVehicle ? hooks.dispatchVehicle() : { status: 409, body: { error: "brak symulowanego GPS" } },
    "GET /api/snapshot": () => ({ status: 200, body: { type: "snapshot", ...rx.snapshot() } }),
    "GET /api/health": () => ({
      status: 200,
      body: { ok: true, simTime: rx.snapshot().simTime, crisis: rx.crisisState(), passId: rx.passes.passId, inPass: rx.passes.inPass },
    }),
  };

  const server = createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    const path = new URL(req.url ?? "/", "http://localhost").pathname.replace(/\/+$/, "") || "/";
    const handler = routes[`${req.method} ${path}`];
    if (!handler) {
      send(res, 404, { error: `nie ma ${req.method} ${path}` });
      return;
    }
    const run = req.method === "POST" ? readBody(req) : Promise.resolve({});
    run.then(
      (body) => {
        try {
          const result = handler(body);
          send(res, result.status, result.body);
        } catch (err) {
          console.error("[api]", err);
          send(res, 500, { error: (err as Error).message });
        }
      },
      (err: Error) => send(res, 400, { error: err.message }),
    );
  });

  server.on("upgrade", (req, socket, head) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path !== "/ui") {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });

  return { server, wss };
}
