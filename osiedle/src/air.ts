import { bytesToHex, hexToBytes, normalizeFrame } from '@hb/wmbus';
import { isoSeconds } from './clock';
import { distanceM, type LatLon } from './geo';
import type { SimMeter } from './meter';

/**
 * Eter: symulowany kanał radiowy 868,95 MHz (KONTRAKT §2).
 * Do odbiornika trafiają wyłącznie surowe ramki hex, czyli to, co dałoby prawdziwe radio.
 */

export interface EterOptions {
  /** Zasięg licznika w metrach (teren otwarty). */
  rangeM: number;
  /** Czas trwania ramki w eterze (ms czasu rzeczywistego dla liczników, nie symulacji). */
  airtimeMs: number;
  rng: () => number;
  meters: () => readonly SimMeter[];
  simNow: () => number;
  realNow?: () => number;
}

export interface RxStats {
  delivered: number;
  outOfRange: number;
  lostSignal: number;
  lostCollision: number;
  injected: number;
}

export interface AirClient {
  send(msg: object): void;
  role: 'receiver' | 'bridge' | null;
  rxId: string | null;
  pos: LatLon | null;
  stats: RxStats;
  /** Obciążenie kanału w zasięgu: suma 1/txIntervalS nadających liczników [ramek/s]. */
  load: number;
  loadComputedAt: number;
}

export function newClient(send: (msg: object) => void): AirClient {
  return {
    send,
    role: null,
    rxId: null,
    pos: null,
    stats: { delivered: 0, outOfRange: 0, lostSignal: 0, lostCollision: 0, injected: 0 },
    load: 0,
    loadComputedAt: -Infinity,
  };
}

/** Prawdopodobieństwo odbioru z odległości (bez kolizji): 0,95 − 0,6·(d/R)², 0 poza zasięgiem. */
export function signalProbability(d: number, rangeM: number): number {
  if (d > rangeM) return 0;
  return 0.95 - 0.6 * (d / rangeM) ** 2;
}

/** ALOHA: szansa, że nikt inny w zasięgu nie nadaje w oknie podatności 2 × czas ramki. */
export function collisionFreeProbability(loadPerS: number, airtimeMs: number): number {
  return Math.exp((-2 * airtimeMs * loadPerS) / 1000);
}

export function rssiFor(d: number, noise: number): number {
  return Math.round(-40 - 25 * Math.log10(Math.max(d, 1)) + noise);
}

export class Eter {
  readonly clients = new Set<AirClient>();
  private readonly opts: EterOptions;
  private readonly realNow: () => number;

  constructor(opts: EterOptions) {
    this.opts = opts;
    this.realNow = opts.realNow ?? Date.now;
  }

  attach(client: AirClient): void {
    this.clients.add(client);
  }

  detach(client: AirClient): void {
    this.clients.delete(client);
  }

  receivers(): AirClient[] {
    return [...this.clients].filter((c) => c.role === 'receiver');
  }

  /** Obsługa wiadomości od klienta /air. Zwraca opis błędu albo null. */
  handleMessage(client: AirClient, raw: string): string | null {
    let msg: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('nie obiekt');
      msg = parsed as Record<string, unknown>;
    } catch {
      return this.reject(client, 'wiadomość musi być obiektem JSON');
    }
    switch (msg.type) {
      case 'hello': {
        if (msg.role !== 'receiver' && msg.role !== 'bridge') {
          return this.reject(client, 'hello.role musi być "receiver" albo "bridge"');
        }
        client.role = msg.role;
        client.rxId = typeof msg.rxId === 'string' && msg.rxId ? msg.rxId : `${msg.role}-${this.clients.size}`;
        return null;
      }
      case 'pos': {
        const lat = msg.lat;
        const lon = msg.lon;
        if (typeof lat !== 'number' || typeof lon !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          return this.reject(client, 'pos wymaga liczb lat i lon');
        }
        if (client.role === null) {
          client.role = 'receiver';
          client.rxId = typeof msg.rxId === 'string' && msg.rxId ? msg.rxId : `receiver-${this.clients.size}`;
        }
        client.pos = { lat, lon };
        client.loadComputedAt = -Infinity;
        return null;
      }
      case 'inject': {
        if (client.role !== 'bridge') return this.reject(client, 'inject wymaga hello z role "bridge"');
        if (typeof msg.hex !== 'string') return this.reject(client, 'inject.hex musi być tekstem');
        let hex: string;
        try {
          hex = bytesToHex(normalizeFrame(hexToBytes(msg.hex)));
        } catch (e) {
          return this.reject(client, `inject.hex: ${(e as Error).message}`);
        }
        const rssi = typeof msg.rssi === 'number' ? Math.round(msg.rssi) : -80;
        client.stats.injected++;
        for (const rx of this.receivers()) {
          rx.stats.delivered++;
          rx.send({ type: 'frame', simTime: isoSeconds(this.opts.simNow()), rssi, mode: 'T1', hex, source: 'radio' });
        }
        return null;
      }
      default:
        return this.reject(client, `nieznany typ wiadomości: ${String(msg.type)}`);
    }
  }

  private reject(client: AirClient, message: string): string {
    client.send({ type: 'error', message });
    return message;
  }

  private loadFor(client: AirClient, simT: number): number {
    const real = this.realNow();
    if (real - client.loadComputedAt < 1000 || !client.pos) return client.load;
    let load = 0;
    for (const m of this.opts.meters()) {
      if (distanceM(client.pos, m.pos) <= this.opts.rangeM && m.isTransmitting(simT)) {
        load += 1 / m.def.txIntervalS;
      }
    }
    client.load = load;
    client.loadComputedAt = real;
    return load;
  }

  /**
   * Licznik nadaje jedną ramkę w chwili simT. Ramka jest kodowana tylko wtedy, gdy ktoś ją odbierze,
   * ale ACC rośnie zawsze (tak jak w prawdziwym liczniku).
   */
  transmit(meter: SimMeter, simT: number): number {
    const targets: Array<{ rx: AirClient; d: number }> = [];
    for (const rx of this.clients) {
      if (rx.role !== 'receiver' || !rx.pos) continue;
      const d = distanceM(rx.pos, meter.pos);
      if (d > this.opts.rangeM) {
        rx.stats.outOfRange++;
        continue;
      }
      if (this.opts.rng() >= signalProbability(d, this.opts.rangeM)) {
        rx.stats.lostSignal++;
        continue;
      }
      if (this.opts.rng() >= collisionFreeProbability(this.loadFor(rx, simT), this.opts.airtimeMs)) {
        rx.stats.lostCollision++;
        continue;
      }
      targets.push({ rx, d });
    }
    const frame = meter.nextFrame(simT);
    if (targets.length === 0) return 0;
    const hex = bytesToHex(frame);
    const simTime = isoSeconds(simT);
    for (const { rx, d } of targets) {
      rx.stats.delivered++;
      rx.send({ type: 'frame', simTime, rssi: rssiFor(d, (this.opts.rng() - 0.5) * 6), mode: 'T1', hex });
    }
    return targets.length;
  }

  broadcastClock(simMs: number, speed: number): void {
    const msg = { type: 'clock', simTime: isoSeconds(simMs), speed };
    for (const c of this.clients) c.send(msg);
  }
}
