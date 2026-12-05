import { bytesToHex, hexToBytes, namesToFlags, normalizeFrame, flagsToNames } from '@hb/wmbus';
import type { Reading } from './receiver';

/**
 * Rozpoznawanie linii z prawdziwego toru radiowego (instrukcja-wmbusmeters-apator.md):
 * - wmbusmeters --logtelegrams:  "... telegram=|3E4401...|"  (z separatorem "_" lub bez)
 * - rtl_wmbus:                   "T1;1;1;2026-12-06 08:00:00.000;97;148;25120042;0x3E4401..."
 * - wmbusmeters --format=json:   {"id":"25120042","total_m3":123.456,...}
 */
export type BridgeLine =
  | { kind: 'telegram'; hex: string; rssi: number | null }
  | { kind: 'reading'; reading: Reading }
  | { kind: 'error'; message: string }
  | null;

const TELEGRAM_RE = /telegram=\|([0-9A-Fa-f_]+)\|/;
const RTL_WMBUS_RE = /;(?:0x)?([0-9A-Fa-f]{30,})\s*$/;

function normalizedHex(raw: string): string {
  return bytesToHex(normalizeFrame(hexToBytes(raw)));
}

const STATUS_FLAGS: Array<[string, string]> = [
  ['LEAK', 'WYCIEK'],
  ['BURST', 'PEKNIECIE'],
  ['REVERSE', 'PRZEPLYW_WSTECZNY'],
  ['BACKFLOW', 'PRZEPLYW_WSTECZNY'],
  ['TAMPER', 'MAGNES'],
  ['MAGNET', 'MAGNES'],
  ['DRY', 'SUCHO'],
];

const liters = (m3: unknown): number | null =>
  typeof m3 === 'number' && Number.isFinite(m3) ? Math.round(m3 * 1000 * 1000) / 1000 : null;

/** KONTRAKT §3: mapowanie JSON wmbusmeters → Reading. */
export function readingFromWmbusmeters(j: Record<string, unknown>, now: Date = new Date()): Reading {
  const id = String(j.id ?? '');
  if (!/^[0-9A-Fa-f]{8}$/.test(id)) throw new Error(`JSON wmbusmeters bez poprawnego "id": ${id}`);
  const status = [j.current_status, j.status, j.current_alarms]
    .filter((v): v is string => typeof v === 'string')
    .join(' ')
    .toUpperCase();
  const flags = namesToFlags(STATUS_FLAGS.filter(([k]) => status.includes(k)).map(([, v]) => v));
  const ts = typeof j.timestamp === 'string' && Number.isFinite(Date.parse(j.timestamp)) ? j.timestamp : null;
  const flow = liters(j.flow_m3h ?? j.current_flow_m3h ?? j.volume_flow_m3h);
  return {
    kind: 'reading',
    meterId: id.toUpperCase(),
    rxTime: (ts ? new Date(ts) : now).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    meterTime: null,
    totalL: liters(j.total_m3),
    midnightL: liters(j.target_m3),
    midnightDate: typeof j.target_date === 'string' ? j.target_date.slice(0, 10) : null,
    flowLph: flow,
    flags: flagsToNames(flags),
    lowBattery: status.includes('BATTERY'),
    rssi: typeof j.rssi_dbm === 'number' ? j.rssi_dbm : null,
    acc: null,
    passId: null,
    pos: null,
    source: 'wmbusmeters',
  };
}

export function parseBridgeLine(line: string, now: Date = new Date()): BridgeLine {
  const s = line.trim();
  if (!s) return null;
  try {
    if (s.startsWith('{')) {
      const j = JSON.parse(s) as Record<string, unknown>;
      return { kind: 'reading', reading: readingFromWmbusmeters(j, now) };
    }
    const t = TELEGRAM_RE.exec(s);
    if (t?.[1]) return { kind: 'telegram', hex: normalizedHex(t[1]), rssi: null };
    const r = RTL_WMBUS_RE.exec(s);
    if (r?.[1] && /^[CTS]1;/.test(s)) {
      // rtl_wmbus: piąte pole to siła sygnału w jednostkach programu (nie dBm): pomijamy.
      return { kind: 'telegram', hex: normalizedHex(r[1]), rssi: null };
    }
    return null;
  } catch (e) {
    return { kind: 'error', message: (e as Error).message };
  }
}
