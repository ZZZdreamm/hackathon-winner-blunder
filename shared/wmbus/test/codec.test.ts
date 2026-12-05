import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addCrcFormatA,
  bytesToHex,
  crc16En13757,
  decodeTelegram,
  decodeTypeF,
  decodeTypeG,
  encodeTelegram,
  encodeTypeF,
  encodeTypeG,
  FLAG,
  hexToBytes,
  normalizeFrame,
  parseHeader,
  parseKey,
  parseRecords,
  interpretRecords,
  stripCrcFormatA,
  toReadingFields,
  WmbusError,
  type TelegramInput,
} from '../src/index';

// Wektory z KONTRAKT §1.6, wygenerowane niezależnie przez tools/wmbus_test_vector.py (Python).
const KEY = parseKey('0123456789ABCDEF0123456789ABCDEF');
const VECTOR_1 =
  '3E4401064200122501077A1C0030055174DEE23D7C990841EC2AFFA4C1DD241D425BF571FDD6803AA84C14EC' +
  '02F4B87203899C8D69547F77F9F4D5600F223D';
const VECTOR_2 =
  '3E4401064300122501077A2A0030056B3310A467B60AF17260B44210DE50D41C3BBC1F504A27A20211B2E39F' +
  '64AED4AC087D89B1AA4D90309AA141C8469C22';

const base: TelegramInput = {
  meterId: '25120042',
  version: 0x01,
  deviceType: 0x07,
  acc: 0x1c,
  key: KEY,
  meterTime: new Date('2026-12-05T21:30:00Z'),
  totalL: 123456,
  daily: { date: '2026-12-05', liters: 123391 },
  flowLph: 0,
  flags: 0,
};

function expectCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (e: unknown) => e instanceof WmbusError && e.code === code);
}

describe('wektory testowe KONTRAKT §1.6', () => {
  it('wektor 1: koder daje dokładnie ten sam hex co implementacja w Pythonie', () => {
    assert.equal(bytesToHex(encodeTelegram(base)), VECTOR_1);
  });

  it('wektor 2 (wyciek): koder daje dokładnie ten sam hex', () => {
    const frame = encodeTelegram({
      ...base,
      meterId: '25120043',
      acc: 0x2a,
      totalL: 88210,
      daily: { date: '2026-12-05', liters: 88210 },
      flowLph: 12,
      flags: FLAG.WYCIEK,
    });
    assert.equal(bytesToHex(frame), VECTOR_2);
  });

  it('wektor 1: dekoder odczytuje wszystkie pola', () => {
    const d = decodeTelegram(VECTOR_1, KEY);
    assert.equal(d.header.length, 62);
    assert.equal(d.header.manufacturer, 'APA');
    assert.equal(d.header.meterId, '25120042');
    assert.equal(d.header.deviceType, 0x07);
    assert.equal(d.header.acc, 0x1c);
    assert.equal(d.header.securityMode, 5);
    assert.equal(d.header.encryptedBlocks, 3);
    assert.equal(d.meterTime?.toISOString(), '2026-12-05T21:30:00.000Z');
    assert.equal(d.totalL, 123456);
    assert.equal(d.dailyDate, '2026-12-05');
    assert.equal(d.dailyL, 123391);
    assert.equal(d.flowLph, 0);
    assert.deepEqual(d.flagNames, []);
    assert.equal(
      bytesToHex(d.plaintext),
      '2F2F046D1E15453C041340E20100426C453C4413FFE10100023B000002FD1700002F2F2F2F2F2F2F2F2F2F2F2F2F2F2F',
    );
  });

  it('wektor 2: flaga WYCIEK i przepływ 12 l/h', () => {
    const r = toReadingFields(decodeTelegram(VECTOR_2, KEY));
    assert.deepEqual(r, {
      meterId: '25120043',
      meterTime: '2026-12-05T21:30:00Z',
      totalL: 88210,
      midnightL: 88210,
      midnightDate: '2026-12-05',
      flowLph: 12,
      flags: ['WYCIEK'],
      lowBattery: false,
      acc: 0x2a,
    });
  });
});

describe('nagłówek i szyfrowanie', () => {
  it('nagłówek jest czytelny bez klucza', () => {
    const h = parseHeader(hexToBytes(VECTOR_1));
    assert.equal(h.meterId, '25120042');
    assert.equal(h.config, 0x0530);
  });

  it('zły klucz → DECRYPT_FAILED, brak klucza → MISSING_KEY', () => {
    expectCode(() => decodeTelegram(VECTOR_1, parseKey('00'.repeat(16))), 'DECRYPT_FAILED');
    expectCode(() => decodeTelegram(VECTOR_1, null), 'MISSING_KEY');
  });

  it('licznik bez historii: 2 bloki AES (CFG 0x0520), brak rekordu dobowego', () => {
    const frame = encodeTelegram({ ...base, daily: null });
    assert.equal(parseHeader(frame).config, 0x0520);
    assert.equal(frame.length, 15 + 32);
    const r = toReadingFields(decodeTelegram(frame, KEY));
    assert.equal(r.midnightL, null);
    assert.equal(r.midnightDate, null);
    assert.equal(r.totalL, 123456);
  });

  it('tryb 0 (bez szyfrowania) działa bez klucza', () => {
    const frame = encodeTelegram({ ...base, key: null, status: 0x04, flags: FLAG.SUCHO | FLAG.MAGNES });
    const d = decodeTelegram(frame, null);
    assert.equal(d.header.securityMode, 0);
    assert.equal(d.totalL, 123456);
    assert.equal(d.lowBattery, true);
    assert.deepEqual(d.flagNames, ['MAGNES', 'SUCHO']);
  });

  it('ACC zmienia IV, więc ta sama treść daje inny szyfrogram', () => {
    const a = encodeTelegram(base);
    const b = encodeTelegram({ ...base, acc: base.acc + 1 });
    assert.notEqual(bytesToHex(a.subarray(15)), bytesToHex(b.subarray(15)));
    assert.equal(decodeTelegram(b, KEY).totalL, 123456);
  });

  it('niezgodne pole L → BAD_LENGTH', () => {
    const f = hexToBytes(VECTOR_1);
    expectCode(() => parseHeader(f.subarray(0, f.length - 1)), 'BAD_LENGTH');
  });

  it('walidacja wejścia kodera', () => {
    expectCode(() => encodeTelegram({ ...base, meterId: '123' }), 'BAD_INPUT');
    expectCode(() => encodeTelegram({ ...base, acc: 256 }), 'BAD_INPUT');
    expectCode(() => encodeTelegram({ ...base, totalL: -1 }), 'BAD_INPUT');
    expectCode(() => encodeTelegram({ ...base, flowLph: 70000 }), 'BAD_INPUT');
  });
});

describe('CRC formatu A', () => {
  it('wartość kontrolna CRC-16/EN-13757 dla "123456789" to 0xC2B7', () => {
    assert.equal(crc16En13757(Buffer.from('123456789', 'ascii')), 0xc2b7);
  });

  it('dodanie i usunięcie CRC zwraca tę samą ramkę; normalizeFrame przyjmuje obie postacie', () => {
    const frame = hexToBytes(VECTOR_1);
    const withCrc = addCrcFormatA(frame);
    assert.equal(withCrc.length, frame.length + 2 * 5); // bloki: 10 + 16 + 16 + 16 + 5
    assert.deepEqual(stripCrcFormatA(withCrc), frame);
    assert.deepEqual(normalizeFrame(withCrc), frame);
    assert.deepEqual(normalizeFrame(frame), frame);
  });

  it('uszkodzony bajt → BAD_CRC', () => {
    const withCrc = addCrcFormatA(hexToBytes(VECTOR_1));
    withCrc[20] = (withCrc[20] as number) ^ 0x01;
    expectCode(() => normalizeFrame(withCrc), 'BAD_CRC');
  });
});

describe('rekordy i daty', () => {
  it('BCD i inne mnożniki objętości (VIF 0x14 = 10 l)', () => {
    const { records } = parseRecords(hexToBytes('2F2F 0C13 78563412 0C14 01000000 2F2F'));
    assert.equal(records.length, 2);
    const v = interpretRecords(records);
    // drugi rekord (pamięć 0) nadpisuje pierwszy: 1 × 10 l
    assert.equal(v.totalL, 10);
    assert.equal(records[0]?.value, 12345678);
  });

  it('rozszerzenia DIFE: numer pamięci 2', () => {
    const { records } = parseRecords(hexToBytes('8401 13 10000000'));
    assert.equal(records[0]?.storage, 2 | 0); // bit 6 DIF = 0, DIFE & 0x0F = 1 → 1 << 1
  });

  it('dane producenta po 0x0F są zwracane osobno', () => {
    const p = parseRecords(hexToBytes('0413 01000000 0F AABB'));
    assert.equal(p.records.length, 1);
    assert.equal(bytesToHex(p.manufacturerData ?? Buffer.alloc(0)), 'AABB');
  });

  it('ucięty rekord → BAD_RECORD', () => {
    expectCode(() => parseRecords(hexToBytes('0413 0100')), 'BAD_RECORD');
  });

  it('typ F i typ G w obie strony', () => {
    const d = new Date('2031-07-19T23:59:00Z');
    assert.equal(decodeTypeF(encodeTypeF(d))?.toISOString(), d.toISOString());
    assert.equal(decodeTypeG(encodeTypeG('2031-07-19')), '2031-07-19');
    assert.equal(decodeTypeF(encodeTypeF(d) | 0x80), null); // bit IV
    assert.equal(decodeTypeG(0), null);
  });

  it('hex z separatorami i prefiksem', () => {
    assert.equal(bytesToHex(hexToBytes('0x3e_44|01:06 aa')), '3E440106AA');
    expectCode(() => hexToBytes('3G'), 'BAD_HEX');
  });
});
