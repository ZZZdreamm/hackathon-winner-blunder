import { WmbusError } from './errors';

/** Hex → bajty. Akceptuje wielkie/małe litery, prefiks 0x oraz separatory: spacje, `_`, `:`, `|`. */
export function hexToBytes(hex: string): Buffer {
  const clean = hex.trim().replace(/^0x/i, '').replace(/[\s_:|]/g, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new WmbusError('BAD_HEX', `niepoprawny zapis szesnastkowy: "${hex.slice(0, 40)}"`);
  }
  return Buffer.from(clean, 'hex');
}

/** Bajty → hex wielkimi literami, bez separatorów (format eteru i dziennika). */
export function bytesToHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex').toUpperCase();
}

/** Klucz AES-128 z hex (32 znaki). */
export function parseKey(hex: string): Buffer {
  const key = hexToBytes(hex);
  if (key.length !== 16) {
    throw new WmbusError('BAD_INPUT', `klucz AES-128 musi mieć 16 bajtów, ma ${key.length}`);
  }
  return key;
}

/** Kod producenta FLAG (3 wielkie litery) → 16 bitów: ((c1−64)<<10)|((c2−64)<<5)|(c3−64). */
export function encodeManufacturer(code: string): number {
  if (!/^[A-Z]{3}$/.test(code)) {
    throw new WmbusError('BAD_INPUT', `kod producenta musi mieć 3 wielkie litery, jest "${code}"`);
  }
  return (
    ((code.charCodeAt(0) - 64) << 10) |
    ((code.charCodeAt(1) - 64) << 5) |
    (code.charCodeAt(2) - 64)
  );
}

export function decodeManufacturer(value: number): string {
  return String.fromCharCode(
    ((value >> 10) & 0x1f) + 64,
    ((value >> 5) & 0x1f) + 64,
    (value & 0x1f) + 64,
  );
}

/** Numer licznika "25120042" → BCD little-endian 42 00 12 25. */
export function encodeMeterId(meterId: string): Buffer {
  if (!/^\d{8}$/.test(meterId)) {
    throw new WmbusError('BAD_INPUT', `numer licznika musi mieć 8 cyfr, jest "${meterId}"`);
  }
  const out = Buffer.alloc(4);
  for (let i = 0; i < 4; i++) {
    const pair = meterId.slice(6 - 2 * i, 8 - 2 * i);
    out[i] = parseInt(pair, 16); // cyfry dziesiętne zapisane jako nibble BCD
  }
  return out;
}

/** 4 bajty BCD LE → numer licznika (8 znaków; nie-BCD zostaje jako hex, jak w wmbusmeters). */
export function decodeMeterId(bytes: Uint8Array): string {
  if (bytes.length !== 4) {
    throw new WmbusError('BAD_INPUT', `pole ID musi mieć 4 bajty, ma ${bytes.length}`);
  }
  return bytesToHex(Uint8Array.from(bytes).reverse());
}

function checkUint(name: string, value: number, bits: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 2 ** bits - 1) {
    throw new WmbusError('BAD_INPUT', `${name} = ${value} poza zakresem uint${bits}`);
  }
}

export function assertUint(name: string, value: number, bits: number): void {
  checkUint(name, value, bits);
}

/**
 * Data i czas typu F (CP32, EN 13757-3), pola UTC.
 * bajt0: minuta (0–5), IV (7) · bajt1: godzina (0–4) · bajt2: dzień (0–4), rok bity 0–2 (5–7)
 * bajt3: miesiąc (0–3), rok bity 3–6 (4–7). Rok liczony od 2000.
 */
export function encodeTypeF(date: Date): number {
  const yy = date.getUTCFullYear() - 2000;
  if (!Number.isFinite(date.getTime()) || yy < 0 || yy > 127) {
    throw new WmbusError('BAD_INPUT', `data poza zakresem typu F: ${String(date)}`);
  }
  const v =
    (date.getUTCMinutes() & 0x3f) |
    ((date.getUTCHours() & 0x1f) << 8) |
    ((date.getUTCDate() & 0x1f) << 16) |
    ((yy & 0x07) << 21) |
    (((date.getUTCMonth() + 1) & 0x0f) << 24) |
    (((yy >> 3) & 0x0f) << 28);
  return v >>> 0;
}

/** Typ F → Date (UTC) albo null, gdy bit IV (czas nieważny) jest ustawiony lub pola są puste. */
export function decodeTypeF(value: number): Date | null {
  const v = value >>> 0;
  if (v & 0x80) return null;
  const minute = v & 0x3f;
  const hour = (v >>> 8) & 0x1f;
  const day = (v >>> 16) & 0x1f;
  const month = (v >>> 24) & 0x0f;
  const yy = ((v >>> 21) & 0x07) | (((v >>> 28) & 0x0f) << 3);
  if (day === 0 || month === 0 || month > 12 || hour > 23 || minute > 59) return null;
  return new Date(Date.UTC(2000 + yy, month - 1, day, hour, minute));
}

/** Data typu G (CP16) z "YYYY-MM-DD". */
export function encodeTypeG(isoDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) throw new WmbusError('BAD_INPUT', `data musi mieć postać YYYY-MM-DD, jest "${isoDate}"`);
  const yy = Number(m[1]) - 2000;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (yy < 0 || yy > 127 || month < 1 || month > 12 || day < 1 || day > 31) {
    throw new WmbusError('BAD_INPUT', `data poza zakresem typu G: ${isoDate}`);
  }
  return ((day & 0x1f) | ((yy & 0x07) << 5) | ((month & 0x0f) << 8) | (((yy >> 3) & 0x0f) << 12)) >>> 0;
}

/** Typ G → "YYYY-MM-DD" albo null, gdy pola są puste. */
export function decodeTypeG(value: number): string | null {
  const day = value & 0x1f;
  const month = (value >> 8) & 0x0f;
  const yy = ((value >> 5) & 0x07) | (((value >> 12) & 0x0f) << 3);
  if (day === 0 || month === 0 || month > 12) return null;
  return `${2000 + yy}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
