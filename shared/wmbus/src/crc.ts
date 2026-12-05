import { WmbusError } from './errors';

/** CRC-16 wg EN 13757-4: wielomian 0x3D65, start 0x0000, bez odbić, XOR końcowy 0xFFFF. */
export function crc16En13757(data: Uint8Array): number {
  let crc = 0x0000;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x3d65) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return (crc ^ 0xffff) & 0xffff;
}

/** Granice bloków formatu A: pierwszy blok 10 B (L…A), kolejne po 16 B, ostatni krótszy. */
function blocksFormatA(totalWithoutCrc: number): number[] {
  const sizes = [Math.min(10, totalWithoutCrc)];
  let left = totalWithoutCrc - 10;
  while (left > 0) {
    sizes.push(Math.min(16, left));
    left -= 16;
  }
  return sizes;
}

/** Długość ramki formatu A z CRC dla danej wartości pola L (L nie liczy bajtów CRC). */
export function lengthWithCrcFormatA(lField: number): number {
  const n = lField + 1;
  return n + 2 * blocksFormatA(n).length;
}

/** Dodaje CRC formatu A (np. dla nadajnika CC1101). Wejście: ramka bez CRC. */
export function addCrcFormatA(frame: Uint8Array): Buffer {
  const parts: Buffer[] = [];
  let pos = 0;
  for (const size of blocksFormatA(frame.length)) {
    const block = Buffer.from(frame.subarray(pos, pos + size));
    const crc = crc16En13757(block);
    parts.push(block, Buffer.from([crc >> 8, crc & 0xff]));
    pos += size;
  }
  return Buffer.concat(parts);
}

/** Usuwa i sprawdza CRC formatu A. Rzuca BAD_CRC, jeśli którykolwiek blok się nie zgadza. */
export function stripCrcFormatA(frameWithCrc: Uint8Array): Buffer {
  const lField = frameWithCrc[0];
  if (lField === undefined) throw new WmbusError('TOO_SHORT', 'pusta ramka');
  const n = lField + 1;
  if (frameWithCrc.length !== lengthWithCrcFormatA(lField)) {
    throw new WmbusError('BAD_LENGTH', `długość ${frameWithCrc.length} nie pasuje do formatu A z CRC`);
  }
  const parts: Buffer[] = [];
  let pos = 0;
  blocksFormatA(n).forEach((size, idx) => {
    const block = Buffer.from(frameWithCrc.subarray(pos, pos + size));
    const hi = frameWithCrc[pos + size] as number;
    const lo = frameWithCrc[pos + size + 1] as number;
    if (crc16En13757(block) !== ((hi << 8) | lo)) {
      throw new WmbusError('BAD_CRC', `zły CRC w bloku ${idx}`);
    }
    parts.push(block);
    pos += size + 2;
  });
  return Buffer.concat(parts);
}

/**
 * Normalizacja wejścia z różnych odbiorników: ramka bez CRC zostaje bez zmian,
 * ramka formatu A z CRC jest sprawdzana i oczyszczana.
 */
export function normalizeFrame(frame: Uint8Array): Buffer {
  const lField = frame[0];
  if (lField === undefined) throw new WmbusError('TOO_SHORT', 'pusta ramka');
  if (frame.length === lField + 1) return Buffer.from(frame);
  if (frame.length === lengthWithCrcFormatA(lField)) return stripCrcFormatA(frame);
  throw new WmbusError(
    'BAD_LENGTH',
    `pole L=${lField} nie pasuje do długości ${frame.length} (ani bez CRC, ani format A z CRC)`,
  );
}
