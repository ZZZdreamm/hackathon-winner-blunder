import { decodeTelegram, parseHeader, parseKey, toReadingFields, WmbusError } from '@hb/wmbus';
import { aptKey, type OsiedleData } from './data';
import type { LatLon } from './geo';
import type { MeterDef } from './types';

/** KONTRAKT §3: znormalizowany odczyt. */
export interface Reading {
  kind: 'reading';
  meterId: string;
  rxTime: string;
  meterTime: string | null;
  totalL: number | null;
  midnightL: number | null;
  midnightDate: string | null;
  flowLph: number | null;
  flags: string[];
  lowBattery: boolean;
  rssi: number | null;
  /** Licznik dostępu z ramki; null, gdy źródło go nie podaje (JSON wmbusmeters). */
  acc: number | null;
  passId: number | null;
  pos: LatLon | null;
  source: 'eter' | 'radio' | 'wmbusmeters';
}

export interface UnknownFrame {
  kind: 'unknown';
  hex: string;
  rssi: number | null;
  reason: string;
  meterId: string | null;
  rxTime: string;
}

export interface FrameMessage {
  type: 'frame';
  simTime: string;
  rssi: number;
  mode: string;
  hex: string;
  source?: string;
}

/**
 * Rdzeń odbiornika testowego (wzorzec dla B1/B2): dekodowanie kluczami z bazy wodociągów,
 * odrzucanie duplikatów (meterId, acc, passId) i zbieranie ostatniego odczytu z każdego przejazdu.
 */
export class TestReceiver {
  readonly data: OsiedleData;
  readonly keys = new Map<string, Buffer>();
  readonly defs = new Map<string, MeterDef>();
  /** passId (0 = poza przejazdem) → meterId → ostatni odczyt. */
  readonly passes = new Map<number, Map<string, Reading>>();
  readonly unknown: UnknownFrame[] = [];
  private readonly seen = new Set<string>();
  duplicates = 0;

  constructor(data: OsiedleData) {
    this.data = data;
    for (const m of data.meters) {
      this.keys.set(m.meterId, parseKey(m.aesKey));
      this.defs.set(m.meterId, m);
    }
  }

  /** Zwraca Reading, UnknownFrame albo null dla duplikatu. */
  ingest(msg: FrameMessage, passId: number | null, pos: LatLon | null): Reading | UnknownFrame | null {
    let meterId: string | null = null;
    try {
      meterId = parseHeader(msg.hex).meterId;
      const d = decodeTelegram(msg.hex, this.keys.get(meterId));
      const dedupKey = `${meterId}:${d.header.acc}:${passId ?? 0}`;
      if (this.seen.has(dedupKey)) {
        this.duplicates++;
        return null;
      }
      this.seen.add(dedupKey);
      const reading: Reading = {
        kind: 'reading',
        ...toReadingFields(d),
        rxTime: msg.simTime,
        rssi: msg.rssi,
        passId,
        pos,
        source: msg.source === 'radio' ? 'radio' : 'eter',
      };
      const key = passId ?? 0;
      let bucket = this.passes.get(key);
      if (!bucket) {
        bucket = new Map();
        this.passes.set(key, bucket);
      }
      bucket.set(meterId, reading);
      return reading;
    } catch (e) {
      const u: UnknownFrame = {
        kind: 'unknown',
        hex: msg.hex,
        rssi: msg.rssi,
        reason: e instanceof WmbusError ? e.code : (e as Error).message,
        meterId,
        rxTime: msg.simTime,
      };
      this.unknown.push(u);
      return u;
    }
  }

  label(meterId: string): string {
    const d = this.defs.get(meterId);
    return d ? `${d.buildingId} m.${d.apartment}` : meterId;
  }

  /** Podsumowanie przejazdu: tekst dla człowieka (to NIE jest analiza B4, tylko podgląd). */
  summary(passId: number): string {
    const now = this.passes.get(passId) ?? new Map<string, Reading>();
    const prev = this.passes.get(passId - 1);
    const lines: string[] = [];
    const total = this.data.meters.length;
    lines.push(`=== Przejazd ${passId}: odebrano ${now.size}/${total} liczników, duplikaty ${this.duplicates}, nieznane ${this.unknown.length}`);

    const perBuilding = new Map<string, number>();
    for (const r of now.values()) {
      const b = this.defs.get(r.meterId)?.buildingId ?? '?';
      perBuilding.set(b, (perBuilding.get(b) ?? 0) + 1);
    }
    lines.push(`  budynki: ${[...this.data.buildings.keys()].map((b) => `${b}=${perBuilding.get(b) ?? 0}`).join(' ')}`);

    const delta = (r: Reading): { d: number; since: string } | null => {
      const p = prev?.get(r.meterId);
      if (p && p.totalL !== null && r.totalL !== null) return { d: r.totalL - p.totalL, since: `przejazd ${passId - 1}` };
      if (r.midnightL !== null && r.totalL !== null) return { d: r.totalL - r.midnightL, since: 'północ' };
      return null;
    };

    const zoneActive: string[] = [];
    const leaks: string[] = [];
    const dry = new Map<string, number>();
    for (const r of now.values()) {
      const def = this.defs.get(r.meterId);
      if (!def) continue;
      const inZone = this.data.buildings.get(def.buildingId)?.inZone ?? false;
      const dl = delta(r);
      if (r.flags.includes('WYCIEK')) leaks.push(`${this.label(r.meterId)} (${r.flowLph} l/h)`);
      if (r.flags.includes('SUCHO')) dry.set(def.buildingId, (dry.get(def.buildingId) ?? 0) + 1);
      if (inZone && dl && dl.since !== 'północ' && dl.d >= 3 && !r.flags.includes('WYCIEK')) {
        zoneActive.push(`${this.label(r.meterId)} +${dl.d} l`);
      }
    }
    lines.push(`  strefa: przyrost ≥ 3 l od poprzedniego przejazdu: ${zoneActive.length ? zoneActive.join(', ') : '—'}`);
    lines.push(`  flaga WYCIEK: ${leaks.length ? leaks.join(', ') : '—'}`);
    lines.push(`  flaga SUCHO: ${dry.size ? [...dry].map(([b, n]) => `${b}:${n}`).join(' ') : '—'}`);

    const mops = this.data.mops.map((m) => {
      const def = this.data.meters.find((x) => aptKey(x.buildingId, x.apartment) === aptKey(m.buildingId, m.apartment));
      const r = def ? now.get(def.meterId) : undefined;
      const dl = r ? delta(r) : null;
      const what = !r ? 'BRAK ODBIORU' : dl ? `Δ=${dl.d} l od: ${dl.since}` : 'czeka na 2. przejazd';
      return `${m.buildingId} m.${m.apartment} (${m.category}): ${what}`;
    });
    lines.push(`  MOPS: ${mops.join(' | ')}`);

    const missing = this.data.meters.filter((m) => !now.has(m.meterId)).map((m) => this.label(m.meterId));
    lines.push(`  bez odbioru (${missing.length}): ${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ', …' : ''}`);
    return lines.join('\n');
  }
}
