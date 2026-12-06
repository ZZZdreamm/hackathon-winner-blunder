#!/usr/bin/env python3
"""A7: grafiki na slajdy osoby A (protokół i sprzęt), PNG 1920x1080 i SVG.

Użycie: python3 tools/gen_slajdy_a.py
Wynik:  docs/slajdy/a-ramka-wmbus.{png,svg}, docs/slajdy/a-tor-odbiorczy.{png,svg}
Bajty ramki pochodzą z wektora testowego (tools/wmbus_test_vector.py),
więc slajd zgadza się z kodem.
Wymaga: Pillow, cryptography, fonty DejaVu.
"""

from __future__ import annotations

import sys
from dataclasses import dataclass
from html import escape
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
import wmbus_test_vector as tv

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "slajdy"
FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
W, H = 1920, 1080

BG = "#0b0f14"
TEXT = "#f2f5f8"
MUTED = "#a9b4c2"
HEADER = "#1f3b5c"
IDC = "#8a6d00"
ENC = "#7a1f24"
REC = "#1d4733"
KEY = "#2fbf71"
PAD = "#2b3440"
ACCENT = "#4cc2ff"


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT_DIR / name), size)


@dataclass
class Box:
    x: int
    y: int
    w: int
    h: int
    fill: str
    title: str
    hex: str
    meaning: str
    outline: str | None = None


class Canvas:
    """Rysuje równocześnie PNG (Pillow) i SVG, żeby oba pliki były identyczne."""

    def __init__(self) -> None:
        self.img = Image.new("RGB", (W, H), BG)
        self.draw = ImageDraw.Draw(self.img)
        self.svg: list[str] = [
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" '
            f'viewBox="0 0 {W} {H}">',
            f'<rect width="{W}" height="{H}" fill="{BG}"/>',
        ]

    def rect(self, x: int, y: int, w: int, h: int, fill: str, outline: str | None = None) -> None:
        self.draw.rounded_rectangle(
            (x, y, x + w, y + h), radius=12, fill=fill, outline=outline, width=4 if outline else 0
        )
        stroke = f' stroke="{outline}" stroke-width="4"' if outline else ""
        self.svg.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="{fill}"{stroke}/>'
        )

    def text(
        self,
        x: float,
        y: float,
        s: str,
        size: int,
        color: str = TEXT,
        bold: bool = False,
        mono: bool = False,
        anchor: str = "middle",
    ) -> None:
        name = (
            "DejaVuSansMono-Bold.ttf"
            if mono
            else ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf")
        )
        f = font(name, size)
        pil_anchor = {"middle": "mm", "start": "lm", "end": "rm"}[anchor]
        self.draw.text((x, y), s, font=f, fill=color, anchor=pil_anchor)
        family = "DejaVu Sans Mono, monospace" if mono else "DejaVu Sans, sans-serif"
        weight = ' font-weight="bold"' if bold or mono else ""
        self.svg.append(
            f'<text x="{x:.0f}" y="{y:.0f}" font-family="{family}" font-size="{size}"{weight} '
            f'fill="{color}" text-anchor="{anchor}" dominant-baseline="central">{escape(s)}</text>'
        )

    def arrow(self, x1: int, y1: int, x2: int, y2: int, color: str = ACCENT) -> None:
        self.draw.line((x1, y1, x2, y2), fill=color, width=5)
        if x1 == x2:  # w dół
            head = [(x2 - 14, y2 - 20), (x2 + 14, y2 - 20), (x2, y2)]
        else:  # w prawo
            head = [(x2 - 20, y2 - 14), (x2 - 20, y2 + 14), (x2, y2)]
        self.draw.polygon(head, fill=color)
        pts = " ".join(f"{a},{b}" for a, b in head)
        self.svg.append(
            f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="5"/>'
        )
        self.svg.append(f'<polygon points="{pts}" fill="{color}"/>')

    def box(self, b: Box, hex_size: int = 28) -> None:
        self.rect(b.x, b.y, b.w, b.h, b.fill, b.outline)
        cx = b.x + b.w / 2
        self.text(cx, b.y + 30, b.title, 20, MUTED if b.fill == PAD else TEXT, bold=True)
        self.text(cx, b.y + b.h / 2 + 2, b.hex, hex_size, mono=True)
        for i, line in enumerate(b.meaning.split("\n")):
            self.text(cx, b.y + b.h - 48 + i * 24, line, 18)

    def save(self, stem: str) -> None:
        OUT.mkdir(parents=True, exist_ok=True)
        self.img.save(OUT / f"{stem}.png", optimize=True)
        (OUT / f"{stem}.svg").write_text("\n".join([*self.svg, "</svg>"]) + "\n", encoding="utf-8")
        print(f"zapisano {OUT / stem}.png i .svg")


def spaced(b: bytes) -> str:
    return " ".join(f"{x:02X}" for x in b)


def row(
    y: int, h: int, specs: list[tuple[int, str, str, str, str]], outline_idx: set[int]
) -> list[Box]:
    x = 60
    boxes = []
    for i, (w, fill, title, hexs, meaning) in enumerate(specs):
        boxes.append(Box(x, y, w, h, fill, title, hexs, meaning, KEY if i in outline_idx else None))
        x += w + 10
    return boxes


def slide_frame() -> None:
    frame, plain = tv.build()
    c = Canvas()
    c.text(60, 60, "Co nadaje wodomierz: ramka Wireless M-Bus", 46, bold=True, anchor="start")
    c.text(
        60,
        112,
        "EN 13757-4 · tryb T1 · 868,95 MHz · jednokierunkowo · wektor testowy z repozytorium",
        24,
        MUTED,
        anchor="start",
    )

    c.text(
        60,
        190,
        "JAWNE: każdy odbiornik widzi, który licznik nadaje",
        26,
        ACCENT,
        bold=True,
        anchor="start",
    )
    top = row(
        220,
        180,
        [
            (90, HEADER, "L", spaced(frame[0:1]), "długość\n62 B"),
            (90, HEADER, "C", spaced(frame[1:2]), "nadaje\nsam"),
            (170, HEADER, "Producent", spaced(frame[2:4]), "APA\n(Apator)"),
            (260, IDC, "Numer licznika", spaced(frame[4:8]), "25120042\n→ adres z bazy"),
            (110, HEADER, "Wersja", spaced(frame[8:9]), "format\nramki"),
            (110, HEADER, "Typ", spaced(frame[9:10]), "07 =\nwoda"),
            (90, HEADER, "CI", spaced(frame[10:11]), "krótki\nnagłówek"),
            (100, HEADER, "ACC", spaced(frame[11:12]), "licznik\nramek"),
            (110, HEADER, "Status", spaced(frame[12:13]), "bateria\nOK"),
            (200, HEADER, "Konfiguracja", spaced(frame[13:15]), "AES tryb 5\n3 bloki × 16 B"),
            (
                370,
                ENC,
                "Dane zaszyfrowane (AES-128)",
                f"{spaced(frame[15:19])} … 48 B",
                "stan widzi tylko\nposiadacz klucza",
            ),
        ],
        set(),
    )
    for b in top:
        c.box(b, hex_size=24 if b.w < 150 else 26)

    enc = top[-1]
    c.arrow(enc.x + enc.w // 2, enc.y + enc.h + 8, enc.x + enc.w // 2, 520)
    c.text(
        enc.x + enc.w // 2 - 24,
        462,
        "klucz z bazy wodociągów, tylko w trybie kryzysowym",
        22,
        ACCENT,
        bold=True,
        anchor="end",
    )

    c.text(60, 500, "PO ODSZYFROWANIU: rekordy danych (litry)", 26, KEY, bold=True, anchor="start")
    bottom = row(
        530,
        200,
        [
            (130, PAD, "Start", spaced(plain[0:2]), "2F 2F =\nklucz OK"),
            (250, REC, "Czas licznika", spaced(plain[2:8]), "05.12.2026\n21:30"),
            (260, REC, "STAN BIEŻĄCY", spaced(plain[8:14]), "123 456 l"),
            (200, REC, "Data dobowa", spaced(plain[14:18]), "05.12.2026"),
            (280, REC, "STAN O PÓŁNOCY", spaced(plain[18:24]), "123 391 l\n(1 przejazd wystarcza)"),
            (200, REC, "Przepływ", spaced(plain[24:28]), "0 l/h"),
            (250, REC, "Alarmy", spaced(plain[28:33]), "wyciek, sucho,\nmagnes…"),
            (160, PAD, "Wypełnienie", "2F × 15", "do pełnych\nbloków AES"),
        ],
        {2, 4},
    )
    for b in bottom:
        c.box(b, hex_size=21)

    c.rect(60, 790, 1800, 230, "#151b23")
    facts = [
        ("63 bajty", "cała ramka"),
        ("ok. 8 ms", "w eterze"),
        ("co 10–120 s", "nadaje sam"),
        ("ok. 150 m", "zasięg w zabudowie"),
        ("10–12 lat", "na baterii"),
    ]
    for i, (big, small) in enumerate(facts):
        cx = 60 + 180 + i * 360
        c.text(cx, 850, big, 40, TEXT, bold=True)
        c.text(cx, 895, small, 22, MUTED)
    c.text(
        960,
        970,
        "Przyrost STANU między przejazdami = ktoś jest w mieszkaniu. "
        "Licznik nadaje też w blackoucie.",
        28,
        KEY,
        bold=True,
    )
    c.save("a-ramka-wmbus")


def slide_chain() -> None:
    c = Canvas()
    c.text(
        60,
        60,
        "Tor odbiorczy: sprzęt z półki i otwarte oprogramowanie",
        46,
        bold=True,
        anchor="start",
    )
    c.text(
        60,
        112,
        "Mieszkaniec nic nie robi. Wóz straży, patrol albo autobus miejski tylko przejeżdża.",
        24,
        MUTED,
        anchor="start",
    )
    stages = [
        (
            "W MIESZKANIU",
            "Wodomierz radiowy",
            [
                "Apator JS Smart+",
                "+ nakładka IN-WMBUS",
                "(APT-WMBUS-NA-1)",
                "lub moduł AT-WMBUS-04",
                "868,95 MHz · ok. 150 m",
                "bateria 10–12 lat",
            ],
            "już zamontowany",
        ),
        (
            "NA DACHU WOZU",
            "Antena 868 MHz",
            [
                "magnetyczna / dipol",
                "ramię λ/4 ≈ 8,6 cm",
                "",
                "",
                "odbiór pasywny:",
                "wóz nic nie nadaje",
            ],
            "30–80 zł",
        ),
        (
            "W WOZIE",
            "Odbiornik",
            [
                "RTL-SDR Blog V4",
                "(tuner R828D)",
                "",
                "wdrożenie: stick wM-Bus",
                "IMST iM871A-USB",
                "lub Amber AMB8465-M",
            ],
            "100–250 zł",
        ),
        (
            "W WOZIE",
            "Komputer + GPS",
            [
                "Raspberry Pi 5",
                "+ GPS u-blox NEO-M8N",
                "rtl_wmbus → wmbusmeters",
                "→ HeartBeat Waterdown",
                "ok. 5 W z gniazda 12 V",
                "dziennik odporny na zanik",
            ],
            "ok. 350 zł",
        ),
        (
            "W SZTABIE",
            "Mapa znaków życia",
            [
                "przyrost = ktoś jest",
                "brak danych ≠ OK",
                "wyciek ≠ człowiek",
                "kolejka wizyt",
                "offline, bez chmury",
                "dane kasowane po kryzysie",
            ],
            "nasz system",
        ),
    ]
    bw, gap, y, h = 320, 50, 200, 560
    for i, (where, title, lines, price) in enumerate(stages):
        x = 60 + i * (bw + gap)
        fill = REC if i == 4 else HEADER
        c.rect(x, y, bw, h, fill, KEY if i == 4 else None)
        c.text(x + bw / 2, y + 36, where, 20, MUTED, bold=True)
        c.text(x + bw / 2, y + 84, title, 28, bold=True)
        for k, line in enumerate(lines):
            c.text(x + bw / 2, y + 160 + k * 46, line, 22)
        c.rect(x + 30, y + h - 80, bw - 60, 56, BG)
        c.text(x + bw / 2, y + h - 52, price, 24, KEY, bold=True)
        if i < len(stages) - 1:
            c.arrow(x + bw + 4, y + h // 2, x + bw + gap - 4, y + h // 2)
    c.rect(60, 820, 1800, 200, "#151b23")
    c.text(960, 875, "Zestaw na jeden pojazd: poniżej ok. 700 zł", 40, TEXT, bold=True)
    c.text(
        960,
        940,
        "Odpowiednik używany dziś przez wodociągi: Apator APT-VERTI-1 + oprogramowanie Inkasent",
        26,
        MUTED,
    )
    c.text(
        960,
        985,
        "Bez sprzętu: symulator nadaje identyczne ramki, więc odbiornik działa bez zmian",
        24,
        ACCENT,
    )
    c.save("a-tor-odbiorczy")


if __name__ == "__main__":
    slide_frame()
    slide_chain()
