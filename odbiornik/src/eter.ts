import WebSocket from "ws";
import type { LatLon } from "./types.js";

export interface EtherHandlers {
  onClock(simTime: string, speed: number | undefined): void;
  onFrame(hex: string, rssi: number | null, simTime: string | null): void;
  onStatus?(connected: boolean): void;
}

/** Klient eteru `ws://A:8080/air` (KONTRAKT §2). Wznawia połączenie z wydłużającą się przerwą. */
export class EtherClient {
  private ws: WebSocket | null = null;
  private pos: LatLon | null = null;
  private retryMs = 500;
  private stopped = false;
  private retryTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly url: string,
    private readonly rxId: string,
    private readonly handlers: EtherHandlers,
  ) {}

  start(): void {
    this.stopped = false;
    this.connect();
  }

  private connect(): void {
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.on("open", () => {
      this.retryMs = 500;
      console.log(`[eter] połączono z ${this.url}`);
      this.handlers.onStatus?.(true);
      ws.send(JSON.stringify({ type: "hello", role: "receiver", rxId: this.rxId }));
      if (this.pos) this.sendPos(this.pos);
    });
    ws.on("message", (data) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(data.toString()) as Record<string, unknown>;
      } catch {
        return;
      }
      if (msg["type"] === "clock" && typeof msg["simTime"] === "string") {
        this.handlers.onClock(msg["simTime"], typeof msg["speed"] === "number" ? msg["speed"] : undefined);
      } else if (msg["type"] === "frame" && typeof msg["hex"] === "string") {
        const simTime = typeof msg["simTime"] === "string" ? msg["simTime"] : null;
        if (simTime) this.handlers.onClock(simTime, undefined);
        this.handlers.onFrame(msg["hex"], typeof msg["rssi"] === "number" ? msg["rssi"] : null, simTime);
      }
    });
    ws.on("close", () => {
      this.handlers.onStatus?.(false);
      if (this.ws === ws) this.ws = null;
      this.scheduleReconnect();
    });
    ws.on("error", (err) => {
      if (this.retryMs <= 500) console.warn(`[eter] ${this.url}: ${err.message}`);
    });
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, 5000);
  }

  sendPos(pos: LatLon): void {
    this.pos = pos;
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: "pos", rxId: this.rxId, lat: round6(pos.lat), lon: round6(pos.lon) }));
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.ws?.close();
  }
}

const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;
