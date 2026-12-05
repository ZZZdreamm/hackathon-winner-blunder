import { createCipheriv, createDecipheriv } from "node:crypto";
import type { Flag } from "./types.js";

/** KONTRAKT §1.5: numer bitu → nazwa flagi. */
export const FLAG_BITS: readonly Flag[] = [
  "WYCIEK",
  "PEKNIECIE",
  "PRZEPLYW_WSTECZNY",
  "MAGNES",
  "SUCHO",
];

export interface FrameHeader {
  length: number;
  c: number;
  manufacturer: string;
  meterId: string;
  version: number;
  deviceType: number;
  ci: number;
  acc: number;
  status: number;
  cfg: number;
  securityMode: number;
  encryptedBlocks: number;
}

export interface DecodedFrame extends FrameHeader {
  lowBattery: boolean;
  meterTime: string | null;
  totalL: number | null;
  midnightL: number | null;
  midnightDate: string | null;
  flowLph: number | null;
  flagsRaw: number;
  flags: Flag[];
}

export type DecodeResult =
  | { ok: true; frame: DecodedFrame }
  | { ok: false; reason: string; header: FrameHeader | null };

export function manufacturerCode(code: string): number {
  const c = code.toUpperCase();
  return ((c.charCodeAt(0) - 64) << 10) | ((c.charCodeAt(1) - 64) << 5) | (c.charCodeAt(2) - 64);
}

export function manufacturerName(value: number): string {
  return String.fromCharCode(
    ((value >> 10) & 0x1f) + 64,
    ((value >> 5) & 0x1f) + 64,
    (value & 0x1f) + 64,
  );
}

function bcdIdBytes(meterId: string): Buffer {
  if (!/^\d{8}$/.test(meterId)) throw new Error(`nieprawidłowy numer licznika: ${meterId}`);
  const out = Buffer.alloc(4);
  for (let i = 0; i < 4; i++) out[i] = parseInt(meterId.slice(6 - 2 * i, 8 - 2 * i), 16);
  return out;
}

function bcdIdString(bytes: Buffer): string {
  let s = "";
  for (let i = 3; i >= 0; i--) s += bytes[i]!.toString(16).toUpperCase().padStart(2, "0");
  return s;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** Typ F (CP32) → ISO 8601 w UTC. Czas licznika w demo jest liczony w tej samej strefie co simTime. */
export function decodeTypeF(v: number): string | null {
  if (v & 0x80) return null;
  const minute = v & 0x3f;
  const hour = (v >> 8) & 0x1f;
  const day = (v >> 16) & 0x1f;
  const month = (v >>> 24) & 0x0f;
  const year = 2000 + (((v >>> 28) & 0x0f) << 3 | ((v >> 21) & 0x07));
  if (month < 1 || month > 12 || day < 1 || minute > 59 || hour > 23) return null;
  return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00Z`;
}

export function encodeTypeF(d: Date): number {
  const yy = d.getUTCFullYear() - 2000;
  return (
    ((d.getUTCMinutes() & 0x3f) |
      ((d.getUTCHours() & 0x1f) << 8) |
      ((d.getUTCDate() & 0x1f) << 16) |
      ((yy & 0x07) << 21) |
      (((d.getUTCMonth() + 1) & 0x0f) << 24) |
      (((yy >> 3) & 0x0f) << 28)) >>>
    0
  );
}

/** Typ G (CP16) → "RRRR-MM-DD". */
export function decodeTypeG(v: number): string | null {
  const day = v & 0x1f;
  const month = (v >> 8) & 0x0f;
  const year = 2000 + ((((v >> 12) & 0x0f) << 3) | ((v >> 5) & 0x07));
  if (month < 1 || month > 12 || day < 1) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function encodeTypeG(d: Date): number {
  const yy = d.getUTCFullYear() - 2000;
  return (
    (d.getUTCDate() & 0x1f) |
    ((yy & 0x07) << 5) |
    (((d.getUTCMonth() + 1) & 0x0f) << 8) |
    (((yy >> 3) & 0x0f) << 12)
  );
}

function buildIv(mfct: Buffer, aField: Buffer, acc: number): Buffer {
  return Buffer.concat([mfct, aField, Buffer.alloc(8, acc)]);
}

export function parseHeader(buf: Buffer): FrameHeader | string {
  if (buf.length < 15) return "ramka za krótka";
  if (buf[0] !== buf.length - 1) return `pole L=${buf[0]} nie pasuje do długości ${buf.length}`;
  const cfg = buf.readUInt16LE(13);
  return {
    length: buf[0]!,
    c: buf[1]!,
    manufacturer: manufacturerName(buf.readUInt16LE(2)),
    meterId: bcdIdString(buf.subarray(4, 8)),
    version: buf[8]!,
    deviceType: buf[9]!,
    ci: buf[10]!,
    acc: buf[11]!,
    status: buf[12]!,
    cfg,
    securityMode: (cfg >> 8) & 0x1f,
    encryptedBlocks: (cfg >> 4) & 0x0f,
  };
}

const DATA_SIZES: Record<number, number> = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 4, 6: 6, 7: 8 };

interface Records {
  meterTime: string | null;
  totalL: number | null;
  midnightL: number | null;
  midnightDate: string | null;
  flowLph: number | null;
  flagsRaw: number;
}

/** Kolejny przegląd rekordów DIF/VIF (EN 13757-3), bez stałych przesunięć. */
export function parseRecords(plain: Buffer): Records {
  const out: Records = {
    meterTime: null,
    totalL: null,
    midnightL: null,
    midnightDate: null,
    flowLph: null,
    flagsRaw: 0,
  };
  let i = 0;
  while (i < plain.length) {
    const dif = plain[i]!;
    if (dif === 0x2f) {
      i++;
      continue;
    }
    const size = DATA_SIZES[dif & 0x0f];
    if (size === undefined) break;
    let storage = (dif >> 6) & 1;
    i++;
    let ext = dif;
    let difeIndex = 0;
    while (ext & 0x80) {
      if (i >= plain.length) return out;
      ext = plain[i++]!;
      storage |= (ext & 0x0f) << (1 + 4 * difeIndex++);
    }
    if (i >= plain.length) break;
    let vif = plain[i++]!;
    if (vif === 0xfd || vif === 0xfb) {
      if (i >= plain.length) break;
      vif = (vif << 8) | (plain[i++]! & 0x7f);
      let last = plain[i - 1]!;
      while (last & 0x80 && i < plain.length) last = plain[i++]!;
    } else if (vif & 0x80) {
      vif &= 0x7f;
      let last = 0x80;
      while (last & 0x80 && i < plain.length) last = plain[i++]!;
    }
    if (i + size > plain.length) break;
    const raw = plain.subarray(i, i + size);
    i += size;
    const value = size === 0 ? 0 : raw.readUIntLE(0, Math.min(size, 6));

    if (vif === 0x6d && size === 4 && storage === 0) out.meterTime = decodeTypeF(value);
    else if (vif === 0x6c && size === 2 && storage === 1) out.midnightDate = decodeTypeG(value);
    else if (vif >= 0x10 && vif <= 0x17) {
      const litres = Math.round(value * 10 ** ((vif & 0x07) - 3) * 1000) / 1000;
      if (storage === 0) out.totalL = litres;
      else if (storage === 1) out.midnightL = litres;
    } else if (vif >= 0x38 && vif <= 0x3f && storage === 0) {
      out.flowLph = Math.round(value * 10 ** ((vif & 0x07) - 3) * 1000) / 1000;
    } else if (vif === 0xfd17 && storage === 0) out.flagsRaw = value;
  }
  return out;
}

export function flagsFromBits(bits: number): Flag[] {
  return FLAG_BITS.filter((_, bit) => (bits >> bit) & 1);
}

/**
 * Dekoduje ramkę §1 (hex bez CRC). `keyFor` zwraca klucz AES licznika albo undefined, gdy
 * licznik jest nieznany lub klucze są zablokowane (brak trybu kryzysowego).
 */
export function decodeFrame(
  input: string | Buffer,
  keyFor: (meterId: string) => Buffer | undefined,
): DecodeResult {
  let buf: Buffer;
  if (typeof input === "string") {
    const hex = input.trim();
    if (!/^([0-9a-fA-F]{2})+$/.test(hex)) return { ok: false, reason: "nieprawidłowy hex", header: null };
    buf = Buffer.from(hex, "hex");
  } else buf = input;

  const header = parseHeader(buf);
  if (typeof header === "string") return { ok: false, reason: header, header: null };
  if (header.ci !== 0x7a) return { ok: false, reason: `nieobsługiwane CI 0x${header.ci.toString(16)}`, header };

  let plain: Buffer;
  if (header.securityMode === 0) {
    plain = buf.subarray(15);
  } else if (header.securityMode === 5) {
    const n = header.encryptedBlocks;
    if (n === 0 || 15 + 16 * n > buf.length) return { ok: false, reason: "zła liczba bloków AES", header };
    const key = keyFor(header.meterId);
    if (!key) return { ok: false, reason: "brak klucza", header };
    const iv = buildIv(buf.subarray(2, 4), buf.subarray(4, 10), header.acc);
    const decipher = createDecipheriv("aes-128-cbc", key, iv).setAutoPadding(false);
    plain = Buffer.concat([decipher.update(buf.subarray(15, 15 + 16 * n)), decipher.final()]);
    if (plain[0] !== 0x2f || plain[1] !== 0x2f) return { ok: false, reason: "zły klucz", header };
    if (15 + 16 * n < buf.length) plain = Buffer.concat([plain, buf.subarray(15 + 16 * n)]);
  } else {
    return { ok: false, reason: `nieobsługiwany tryb szyfrowania ${header.securityMode}`, header };
  }

  const rec = parseRecords(plain);
  return {
    ok: true,
    frame: {
      ...header,
      ...rec,
      lowBattery: (header.status & 0x04) !== 0,
      flags: flagsFromBits(rec.flagsRaw),
    },
  };
}

export interface EncodeParams {
  meterId: string;
  acc: number;
  totalL: number;
  midnightL?: number | null;
  midnightDate?: Date | null;
  flowLph: number;
  flags?: number;
  meterTime: Date;
  version?: number;
  deviceType?: number;
  status?: number;
  manufacturer?: string;
}

/** Koder zgodny z tools/wmbus_test_vector.py. Używany w testach i w makiecie eteru. */
export function encodeFrame(p: EncodeParams, key: Buffer): Buffer {
  const mfct = Buffer.alloc(2);
  mfct.writeUInt16LE(manufacturerCode(p.manufacturer ?? "APA"));
  const aField = Buffer.concat([bcdIdBytes(p.meterId), Buffer.from([p.version ?? 0x01, p.deviceType ?? 0x07])]);

  const parts: Buffer[] = [Buffer.from([0x2f, 0x2f])];
  const u32 = (v: number): Buffer => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(v >>> 0);
    return b;
  };
  const u16 = (v: number): Buffer => {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(v & 0xffff);
    return b;
  };
  parts.push(Buffer.from([0x04, 0x6d]), u32(encodeTypeF(p.meterTime)));
  parts.push(Buffer.from([0x04, 0x13]), u32(Math.round(p.totalL)));
  if (p.midnightL != null && p.midnightDate) {
    parts.push(Buffer.from([0x42, 0x6c]), u16(encodeTypeG(p.midnightDate)));
    parts.push(Buffer.from([0x44, 0x13]), u32(Math.round(p.midnightL)));
  }
  parts.push(Buffer.from([0x02, 0x3b]), u16(Math.round(p.flowLph)));
  parts.push(Buffer.from([0x02, 0xfd, 0x17]), u16(p.flags ?? 0));
  let plain = Buffer.concat(parts);
  const padLen = (16 - (plain.length % 16)) % 16;
  plain = Buffer.concat([plain, Buffer.alloc(padLen, 0x2f)]);
  const blocks = plain.length / 16;

  const cipher = createCipheriv("aes-128-cbc", key, buildIv(mfct, aField, p.acc & 0xff)).setAutoPadding(false);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const cfg = u16(0x0500 | (blocks << 4));
  const body = Buffer.concat([
    Buffer.from([0x44]),
    mfct,
    aField,
    Buffer.from([0x7a, p.acc & 0xff, p.status ?? 0x00]),
    cfg,
    enc,
  ]);
  return Buffer.concat([Buffer.from([body.length]), body]);
}
