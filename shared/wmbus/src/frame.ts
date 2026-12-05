import { createCipheriv, createDecipheriv } from 'node:crypto';
import { WmbusError } from './errors';
import {
  assertUint,
  decodeManufacturer,
  decodeMeterId,
  encodeManufacturer,
  encodeMeterId,
  encodeTypeF,
  encodeTypeG,
  hexToBytes,
} from './primitives';
import { interpretRecords, parseRecords, type DataRecord } from './records';

export const C_SND_NR = 0x44;
export const CI_SHORT_HEADER = 0x7a;
export const HEADER_LEN = 15; // L C M(2) ID(4) VER TYPE CI ACC STS CFG(2)

export const DEVICE_TYPE = {
  HEAT_COST_ALLOCATOR: 0x08,
  WARM_WATER: 0x06,
  WATER: 0x07,
} as const;

export const STATUS_LOW_BATTERY = 0x04;

/** Flagi alarmów (rekord 02 FD 17), definicja projektu: KONTRAKT §1.5. */
export const FLAG_NAMES = ['WYCIEK', 'PEKNIECIE', 'PRZEPLYW_WSTECZNY', 'MAGNES', 'SUCHO'] as const;
export type FlagName = (typeof FLAG_NAMES)[number];

export const FLAG = {
  WYCIEK: 1 << 0,
  PEKNIECIE: 1 << 1,
  PRZEPLYW_WSTECZNY: 1 << 2,
  MAGNES: 1 << 3,
  SUCHO: 1 << 4,
} as const satisfies Record<FlagName, number>;

export function flagsToNames(flags: number): FlagName[] {
  return FLAG_NAMES.filter((_, bit) => (flags >> bit) & 1);
}

export function namesToFlags(names: readonly string[]): number {
  let flags = 0;
  for (const name of names) {
    const bit = (FLAG_NAMES as readonly string[]).indexOf(name);
    if (bit >= 0) flags |= 1 << bit;
  }
  return flags;
}

export interface TelegramInput {
  /** Kod producenta, domyślnie "APA". */
  manufacturer?: string;
  meterId: string;
  version: number;
  deviceType: number;
  /** Licznik dostępu 0–255, rośnie o 1 przy każdej ramce. */
  acc: number;
  status?: number;
  /** Klucz AES-128 (tryb 5). null = ramka nieszyfrowana (tryb 0). */
  key: Uint8Array | null;
  meterTime: Date;
  totalL: number;
  /** Rekord dobowy (stan o północy); pomijany dla liczników bez historii. */
  daily?: { date: string; liters: number } | null;
  flowLph: number;
  flags: number;
}

function u16(v: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(v);
  return b;
}

function u32(v: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v >>> 0);
  return b;
}

/** Rekordy danych (jawne) w kolejności z KONTRAKT §1.4, bez dopełnienia. */
export function buildPlainRecords(input: TelegramInput): Buffer {
  assertUint('totalL', input.totalL, 32);
  assertUint('flowLph', input.flowLph, 16);
  assertUint('flags', input.flags, 16);
  const parts: Buffer[] = [
    Buffer.from([0x2f, 0x2f]),
    Buffer.from([0x04, 0x6d]),
    u32(encodeTypeF(input.meterTime)),
    Buffer.from([0x04, 0x13]),
    u32(input.totalL),
  ];
  if (input.daily) {
    assertUint('daily.liters', input.daily.liters, 32);
    parts.push(Buffer.from([0x42, 0x6c]), u16(encodeTypeG(input.daily.date)));
    parts.push(Buffer.from([0x44, 0x13]), u32(input.daily.liters));
  }
  parts.push(Buffer.from([0x02, 0x3b]), u16(input.flowLph));
  parts.push(Buffer.from([0x02, 0xfd, 0x17]), u16(input.flags));
  return Buffer.concat(parts);
}

function aes128cbc(encrypt: boolean, key: Uint8Array, iv: Buffer, data: Buffer): Buffer {
  if (key.length !== 16) {
    throw new WmbusError('BAD_INPUT', `klucz AES-128 musi mieć 16 bajtów, ma ${key.length}`);
  }
  const c = encrypt
    ? createCipheriv('aes-128-cbc', key, iv)
    : createDecipheriv('aes-128-cbc', key, iv);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(data), c.final()]);
}

/** IV trybu 5: M(2) ‖ ID(4) ‖ VER ‖ TYPE ‖ ACC×8. */
export function mode5Iv(frame: Uint8Array, acc: number): Buffer {
  return Buffer.concat([Buffer.from(frame.subarray(2, 10)), Buffer.alloc(8, acc)]);
}

/** Buduje ramkę T1 formatu A bez CRC (tak jak w eterze i w logach wmbusmeters). */
export function encodeTelegram(input: TelegramInput): Buffer {
  assertUint('acc', input.acc, 8);
  assertUint('version', input.version, 8);
  assertUint('deviceType', input.deviceType, 8);
  const status = input.status ?? 0;
  assertUint('status', status, 8);

  let payload = buildPlainRecords(input);
  let cfg = 0x0000;
  if (input.key) {
    const pad = (16 - (payload.length % 16)) % 16;
    payload = Buffer.concat([payload, Buffer.alloc(pad, 0x2f)]);
    const blocks = payload.length / 16;
    if (blocks > 15) throw new WmbusError('BAD_INPUT', 'za dużo danych na jedną ramkę');
    cfg = 0x0500 | (blocks << 4);
  }

  const header = Buffer.concat([
    Buffer.from([0x00, C_SND_NR]),
    u16(encodeManufacturer(input.manufacturer ?? 'APA')),
    encodeMeterId(input.meterId),
    Buffer.from([input.version, input.deviceType, CI_SHORT_HEADER, input.acc, status]),
    u16(cfg),
  ]);
  if (input.key) payload = aes128cbc(true, input.key, mode5Iv(header, input.acc), payload);

  const frame = Buffer.concat([header, payload]);
  if (frame.length - 1 > 255) throw new WmbusError('BAD_INPUT', 'ramka dłuższa niż 255 B');
  frame[0] = frame.length - 1;
  return frame;
}

export interface TelegramHeader {
  length: number;
  c: number;
  manufacturer: string;
  meterId: string;
  version: number;
  deviceType: number;
  ci: number;
  acc: number;
  status: number;
  config: number;
  /** Tryb bezpieczeństwa: 0 = brak, 5 = AES-128-CBC. */
  securityMode: number;
  encryptedBlocks: number;
}

function toBuffer(frame: Uint8Array | string): Buffer {
  return typeof frame === 'string' ? hexToBytes(frame) : Buffer.from(frame);
}

/** Czyta jawny nagłówek. Nie wymaga klucza (wystarcza do statystyk pokrycia). */
export function parseHeader(frameIn: Uint8Array | string): TelegramHeader {
  const frame = toBuffer(frameIn);
  if (frame.length < HEADER_LEN) {
    throw new WmbusError('TOO_SHORT', `ramka ma ${frame.length} B, minimum ${HEADER_LEN}`);
  }
  const length = frame[0] as number;
  if (length !== frame.length - 1) {
    throw new WmbusError(
      'BAD_LENGTH',
      `L=${length}, a ramka ma ${frame.length} B (czy ramka zawiera CRC? użyj normalizeFrame)`,
    );
  }
  const ci = frame[10] as number;
  if (ci !== CI_SHORT_HEADER) {
    throw new WmbusError('UNSUPPORTED_CI', `CI=0x${ci.toString(16)}, obsługiwany tylko 0x7A`);
  }
  const config = frame.readUInt16LE(13);
  return {
    length,
    c: frame[1] as number,
    manufacturer: decodeManufacturer(frame.readUInt16LE(2)),
    meterId: decodeMeterId(frame.subarray(4, 8)),
    version: frame[8] as number,
    deviceType: frame[9] as number,
    ci,
    acc: frame[11] as number,
    status: frame[12] as number,
    config,
    securityMode: (config >> 8) & 0x1f,
    encryptedBlocks: (config >> 4) & 0x0f,
  };
}

/** Odszyfrowuje część danych. Tryb 0 zwraca dane bez zmian, tryb 5 wymaga klucza. */
export function decryptPayload(
  frameIn: Uint8Array | string,
  header: TelegramHeader,
  key: Uint8Array | null | undefined,
): Buffer {
  const frame = toBuffer(frameIn);
  const payload = frame.subarray(HEADER_LEN);
  if (header.securityMode === 0) return Buffer.from(payload);
  if (header.securityMode !== 5) {
    throw new WmbusError('UNSUPPORTED_MODE', `tryb bezpieczeństwa ${header.securityMode}`);
  }
  if (!key) throw new WmbusError('MISSING_KEY', `brak klucza dla licznika ${header.meterId}`);
  const encLen = header.encryptedBlocks * 16;
  if (encLen === 0 || encLen > payload.length) {
    throw new WmbusError('BAD_LENGTH', `CFG wskazuje ${encLen} B szyfrogramu, dostępne ${payload.length}`);
  }
  const plain = aes128cbc(false, key, mode5Iv(frame, header.acc), Buffer.from(payload.subarray(0, encLen)));
  if (plain[0] !== 0x2f || plain[1] !== 0x2f) {
    throw new WmbusError('DECRYPT_FAILED', `zły klucz dla licznika ${header.meterId} (brak 2F 2F)`);
  }
  return Buffer.concat([plain, payload.subarray(encLen)]);
}

export interface DecodedTelegram {
  header: TelegramHeader;
  plaintext: Buffer;
  records: DataRecord[];
  meterTime: Date | null;
  totalL: number | null;
  dailyDate: string | null;
  dailyL: number | null;
  flowLph: number | null;
  flags: number;
  flagNames: FlagName[];
  lowBattery: boolean;
}

/** Pełne dekodowanie: nagłówek → odszyfrowanie → rekordy → wartości w litrach. */
export function decodeTelegram(
  frameIn: Uint8Array | string,
  key: Uint8Array | null | undefined,
): DecodedTelegram {
  const frame = toBuffer(frameIn);
  const header = parseHeader(frame);
  const plaintext = decryptPayload(frame, header, key);
  const { records } = parseRecords(plaintext);
  const v = interpretRecords(records);
  const flags = v.flags ?? 0;
  return {
    header,
    plaintext,
    records,
    meterTime: v.meterTime,
    totalL: v.totalL,
    dailyDate: v.dailyDate,
    dailyL: v.dailyL,
    flowLph: v.flowLph,
    flags,
    flagNames: flagsToNames(flags),
    lowBattery: (header.status & STATUS_LOW_BATTERY) !== 0,
  };
}
