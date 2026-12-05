import { WmbusError } from './errors';
import { decodeTypeF, decodeTypeG } from './primitives';

export type RecordFunction = 'inst' | 'max' | 'min' | 'error';

/** Jeden rekord danych EN 13757-3 (DIF, DIFE…, VIF, VIFE…, dane). */
export interface DataRecord {
  dif: number;
  dife: number[];
  vif: number;
  vife: number[];
  storage: number;
  tariff: number;
  subunit: number;
  func: RecordFunction;
  /** Surowe bajty pola danych. */
  raw: Buffer;
  /** Wartość liczbowa (int LE, real32 albo BCD); null dla pól zmiennej długości lub błędnego BCD. */
  value: number | null;
}

export interface ParsedRecords {
  records: DataRecord[];
  /** Dane producenta po DIF 0x0F/0x1F (jeśli są). */
  manufacturerData: Buffer | null;
}

// Długość pola danych w zależności od 4 młodszych bitów DIF.
const INT_SIZES: Record<number, number> = { 0x0: 0, 0x1: 1, 0x2: 2, 0x3: 3, 0x4: 4, 0x6: 6, 0x7: 8 };
const BCD_SIZES: Record<number, number> = { 0x9: 1, 0xa: 2, 0xb: 3, 0xc: 4, 0xe: 6 };
const FUNCS: RecordFunction[] = ['inst', 'max', 'min', 'error'];

function readUintLE(raw: Buffer): number {
  let v = 0;
  for (let i = raw.length - 1; i >= 0; i--) v = v * 256 + (raw[i] ?? 0);
  return v;
}

function readBcd(raw: Buffer): number | null {
  let v = 0;
  for (let i = raw.length - 1; i >= 0; i--) {
    const b = raw[i] ?? 0;
    const hi = b >> 4;
    const lo = b & 0x0f;
    if (hi > 9 || lo > 9) return null;
    v = v * 100 + hi * 10 + lo;
  }
  return v;
}

/**
 * Przegląda rekordy kolejno (nie ze stałych przesunięć), pomija wypełnienie 0x2F.
 * Rzuca BAD_RECORD przy uciętym lub nieobsługiwanym rekordzie.
 */
export function parseRecords(data: Uint8Array): ParsedRecords {
  const buf = Buffer.from(data);
  const records: DataRecord[] = [];
  let i = 0;
  const need = (n: number, what: string): void => {
    if (i + n > buf.length) {
      throw new WmbusError('BAD_RECORD', `ucięty rekord (${what}) na pozycji ${i}`);
    }
  };

  while (i < buf.length) {
    const dif = buf[i] as number;
    if (dif === 0x2f) {
      i++;
      continue;
    }
    if (dif === 0x0f || dif === 0x1f) {
      return { records, manufacturerData: buf.subarray(i + 1) };
    }
    i++;

    const dife: number[] = [];
    let ext = dif & 0x80;
    while (ext) {
      need(1, 'DIFE');
      const d = buf[i++] as number;
      dife.push(d);
      ext = d & 0x80;
    }

    need(1, 'VIF');
    const vif = buf[i++] as number;
    const vife: number[] = [];
    ext = vif & 0x80;
    while (ext) {
      need(1, 'VIFE');
      const v = buf[i++] as number;
      vife.push(v);
      ext = v & 0x80;
    }

    const code = dif & 0x0f;
    let size: number;
    let kind: 'int' | 'real' | 'bcd' | 'var';
    if (code in INT_SIZES) {
      size = INT_SIZES[code] as number;
      kind = 'int';
    } else if (code === 0x5) {
      size = 4;
      kind = 'real';
    } else if (code in BCD_SIZES) {
      size = BCD_SIZES[code] as number;
      kind = 'bcd';
    } else if (code === 0xd) {
      need(1, 'LVAR');
      const lvar = buf[i++] as number;
      if (lvar > 0xbf) {
        throw new WmbusError('BAD_RECORD', `nieobsługiwane LVAR 0x${lvar.toString(16)}`);
      }
      size = lvar;
      kind = 'var';
    } else {
      throw new WmbusError('BAD_RECORD', `nieobsługiwany kod danych DIF 0x${dif.toString(16)}`);
    }

    need(size, 'dane');
    const raw = buf.subarray(i, i + size);
    i += size;

    let value: number | null = null;
    if (kind === 'int') value = readUintLE(raw);
    else if (kind === 'real') value = raw.readFloatLE(0);
    else if (kind === 'bcd') value = readBcd(raw);

    let storage = (dif >> 6) & 1;
    let tariff = 0;
    let subunit = 0;
    dife.forEach((d, k) => {
      storage |= (d & 0x0f) << (1 + 4 * k);
      tariff |= ((d >> 4) & 0x03) << (2 * k);
      subunit |= ((d >> 6) & 0x01) << k;
    });

    records.push({
      dif,
      dife,
      vif,
      vife,
      storage,
      tariff,
      subunit,
      func: FUNCS[(dif >> 4) & 0x03] as RecordFunction,
      raw: Buffer.from(raw),
      value,
    });
  }
  return { records, manufacturerData: null };
}

/** Znaczenie rekordów potrzebne projektowi (jednostki sprowadzone do litrów i l/h). */
export interface RecordValues {
  meterTime: Date | null;
  totalL: number | null;
  dailyDate: string | null;
  dailyL: number | null;
  flowLph: number | null;
  flags: number | null;
}

/**
 * Interpretacja rekordów zgodna z EN 13757-3:
 * VIF 0x10–0x17 objętość 10^(n−6) m³, VIF 0x38–0x3F przepływ 10^(n−6) m³/h,
 * VIF 0x6D czas (typ F), 0x6C data (typ G), VIF 0xFD + VIFE 0x17 flagi błędów.
 * Pamięć 0 = stan bieżący, pamięć 1 = stan dobowy (o północy).
 */
export function interpretRecords(records: DataRecord[]): RecordValues {
  const out: RecordValues = {
    meterTime: null,
    totalL: null,
    dailyDate: null,
    dailyL: null,
    flowLph: null,
    flags: null,
  };
  for (const r of records) {
    if (r.func !== 'inst' || r.tariff !== 0 || r.subunit !== 0) continue;
    const vif = r.vif & 0x7f;
    const vife0 = r.vife.length > 0 ? (r.vife[0] as number) & 0x7f : null;

    if (vif >= 0x10 && vif <= 0x17 && r.value !== null) {
      const liters = Math.round(r.value * 10 ** ((vif & 0x07) - 3) * 1000) / 1000;
      if (r.storage === 0) out.totalL = liters;
      else if (r.storage === 1) out.dailyL = liters;
    } else if (vif >= 0x38 && vif <= 0x3f && r.value !== null && r.storage === 0) {
      out.flowLph = Math.round(r.value * 10 ** ((vif & 0x07) - 3) * 1000) / 1000;
    } else if (vif === 0x6d && r.raw.length === 4 && r.value !== null) {
      const d = decodeTypeF(r.value);
      if (r.storage === 0) out.meterTime = d;
    } else if (vif === 0x6c && r.raw.length === 2 && r.value !== null) {
      const d = decodeTypeG(r.value);
      if (r.storage === 1) out.dailyDate = d;
    } else if (r.vif === 0xfd && vife0 === 0x17 && r.value !== null && r.storage === 0) {
      out.flags = r.value;
    }
  }
  return out;
}
