#!/usr/bin/env python3
"""Wektor testowy ramki wM-Bus (EN 13757-4 T1, format A, bez CRC) dla HeartBeat Waterdown.

Koduje przykładowy odczyt wodomierza, szyfruje go (AES-128-CBC, tryb 5 / security mode 5),
a potem dekoduje z powrotem. Służy jako punkt odniesienia dla kodeka w symulatorze i odbiorniku:
oba muszą dać dokładnie ten sam hex.

Użycie: python3 tools/wmbus_test_vector.py
Wymaga: pip install cryptography
"""

import struct

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

KEY = bytes.fromhex(
    "0123456789ABCDEF0123456789ABCDEF"
)  # klucz DEMO, nie używać nigdzie poza testami


def mfct(code: str) -> bytes:
    v = ((ord(code[0]) - 64) << 10) | ((ord(code[1]) - 64) << 5) | (ord(code[2]) - 64)
    return struct.pack("<H", v)


def bcd_id(meter_id: str) -> bytes:  # "25120042" -> 42 00 12 25
    return bytes(int(meter_id[i : i + 2], 16) for i in range(6, -1, -2))


def type_f(y, mo, d, h, mi) -> bytes:  # CP32 data/czas
    yy = y - 2000
    v = (
        (mi & 0x3F)
        | ((h & 0x1F) << 8)
        | ((d & 0x1F) << 16)
        | ((yy & 0x07) << 21)
        | ((mo & 0x0F) << 24)
        | (((yy >> 3) & 0x0F) << 28)
    )
    return struct.pack("<I", v)


def type_g(y, mo, d) -> bytes:  # CP16 data
    yy = y - 2000
    v = (d & 0x1F) | ((yy & 0x07) << 5) | ((mo & 0x0F) << 8) | (((yy >> 3) & 0x0F) << 12)
    return struct.pack("<H", v)


def aes(key, iv, data, enc):
    c = Cipher(algorithms.AES(key), modes.CBC(iv))
    op = c.encryptor() if enc else c.decryptor()
    return op.update(data) + op.finalize()


def build(
    meter_id="25120042",
    acc=0x1C,
    total_l=123456,
    midnight_l=123391,
    flow_lph=0,
    flags=0x0000,
    now=(2026, 12, 5, 21, 30),
    day=(2026, 12, 5),
    version=0x01,
    dev_type=0x07,
):
    a_field = bcd_id(meter_id) + bytes([version, dev_type])
    plain = (
        b"\x2f\x2f"
        + b"\x04\x6d"
        + type_f(*now)  # czas licznika
        + b"\x04\x13"
        + struct.pack("<I", total_l)  # stan bieżący [l]
        + b"\x42\x6c"
        + type_g(*day)  # data stanu dobowego (storage 1)
        + b"\x44\x13"
        + struct.pack("<I", midnight_l)  # stan o północy [l] (storage 1)
        + b"\x02\x3b"
        + struct.pack("<H", flow_lph)  # przepływ chwilowy [l/h]
        + b"\x02\xfd\x17"
        + struct.pack("<H", flags)
    )  # flagi błędów/alarmów
    plain += b"\x2f" * (-len(plain) % 16)
    blocks = len(plain) // 16
    cfg = 0x0500 | (blocks << 4)  # tryb 5, N zaszyfrowanych bloków
    iv = mfct("APA") + a_field + bytes([acc]) * 8
    enc = aes(KEY, iv, plain, True)
    body = (
        b"\x44"
        + mfct("APA")
        + a_field
        + b"\x7a"
        + bytes([acc, 0x00])
        + struct.pack("<H", cfg)
        + enc
    )
    return bytes([len(body)]) + body, plain


def parse(frame: bytes):
    m, a = frame[2:4], frame[4:10]
    meter_id = "".join(f"{b:02X}" for b in reversed(a[:4]))
    acc, sts, cfg = frame[11], frame[12], struct.unpack("<H", frame[13:15])[0]
    n = (cfg >> 4) & 0x0F
    enc = frame[15 : 15 + 16 * n]
    plain = aes(KEY, m + a + bytes([acc]) * 8, enc, False)
    assert plain[:2] == b"\x2f\x2f", "zły klucz / zły IV"
    out = {"id": meter_id, "ver": a[4], "type": a[5], "acc": acc, "status": sts}
    i = 0
    while i < len(plain):  # przegląd rekordów DIF/VIF
        dif = plain[i]
        if dif == 0x2F:  # wypełnienie
            i += 1
            continue
        size = {0x2: 2, 0x4: 4}[dif & 0x0F]
        storage = (dif >> 6) & 1
        vif = plain[i + 1]
        i += 2
        if vif == 0xFD:  # rozszerzenie VIF
            vif = 0xFD00 | plain[i]
            i += 1
        raw = plain[i : i + size]
        i += size
        val = int.from_bytes(raw, "little")
        key = {
            (0x6D, 0): "time_raw",
            (0x13, 0): "total_l",
            (0x6C, 1): "day_raw",
            (0x13, 1): "midnight_l",
            (0x3B, 0): "flow_lph",
            (0xFD17, 0): "flags",
        }[(vif, storage)]
        out[key] = val
    return out


if __name__ == "__main__":
    frame, plain = build()
    print("plaintext :", plain.hex().upper())
    print("telegram  :", frame.hex().upper())
    print("dlugosc   :", len(frame), "B")
    print("dekodowane:", parse(frame))
