#!/usr/bin/env python3
"""Mapa demo na prawdziwym fragmencie Warszawy (Saska Kępa) z OpenStreetMap.

Tworzy pliki z KONTRAKT §4.3 oraz podkład mapy:
  data/osiedle.geojson      6 prawdziwych bloków (obrysy z OSM) jako A–F
  data/strefa.geojson       strefa ewakuacji od Wisły do ul. Saskiej (A–C w środku)
  data/trasa.geojson        pętla patrolu wyznaczona po prawdziwych ulicach (Dijkstra)
  data/warszawa-osm.geojson podkład: ulice, budynki, Wisła, parki (offline, w paczce UI)

Dane: © OpenStreetMap contributors, licencja ODbL. Pobierane raz z Overpass API do
tools/.osm-cache/ (poza repozytorium); kolejne uruchomienia działają offline z pamięci podręcznej.

Użycie: python3 tools/gen_mapa_warszawa.py [--refresh]
Potem:  npm run gen:osiedle   (meters.json z nowych budynków; numeracja się nie zmienia)
"""

from __future__ import annotations

import heapq
import itertools
import json
import math
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CACHE = Path(__file__).resolve().parent / ".osm-cache"
MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

# Wycinek mapy (S, W, N, E): od Wisły na zachodzie po ul. Afrykańską na wschodzie.
BBOX = (52.2205, 21.0440, 52.2320, 21.0760)
RIVER_RELATION = 2147531  # koryto Wisły (multipolygon) w tym miejscu

# Bloki demo: identyfikatory budynków OSM (way) → oznaczenie w systemie.
BLOCKS = [
    ("A", 964346809),  # al. Stanów Zjednoczonych 16, 11 pięter
    ("B", 964346758),  # al. Stanów Zjednoczonych 20, 11 pięter
    ("C", 964346858),  # ul. Lotaryńska 48, 9 pięter
    ("D", 152340592),  # ul. Saska 10, 13 pięter
    ("E", 152340664),  # ul. Saska 6, 11 pięter
    ("F", 152340671),  # ul. Afrykańska 7, 12 pięter
]

# Pętla patrolu: punkty kontrolne (lat, lon, ulica); między nimi najkrótsza droga po ulicach.
# Ulica "" to wewnętrzna droga osiedlowa (living_street bez nazwy w OSM). Przy zasięgu 150 m
# (KONTRAKT §2.3) pętla wjeżdża na podwórka bloków E i F: z ulic dookoła byłyby w zasięgu za krótko.
WAYPOINTS = [
    (52.22880, 21.06500, "Aleja Stanów Zjednoczonych"),  # przy Saskiej/Lizbońskiej
    (52.22780, 21.06980, "Afrykańska"),  # północ
    (52.22540, 21.06980, "Egipska"),  # przy Afrykańskiej
    (52.22620, 21.06450, "Saska"),  # południe
    (52.227948, 21.067264, ""),  # podwórko bloku E, wjazd od północy
    (52.226629, 21.070244, ""),  # podwórko bloku F, wjazd z Afrykańskiej
    (52.225833, 21.070662, ""),  # podwórko bloku F, wyjazd na Afrykańską
    (52.226637, 21.067874, ""),  # podwórko bloku E, wyjazd na południe
    (52.22630, 21.06200, "Lotaryńska"),  # przy bloku C
    (52.22770, 21.06300, "Kanadyjska"),  # powrót pod blokami A i B
]
# Baza: al. Stanów Zjednoczonych przy Wale Miedzeszyńskim, ok. 0,4 km od osiedla.
DEPOT_NEAR = (52.22680, 21.05500)

EVACUATION_AT = "2026-12-06T06:00:00Z"
SCHEDULE = ["2026-12-06T08:00:00Z", "2026-12-06T10:00:00Z", "2026-12-06T12:00:00Z"]
SPEED_KMH = 20  # wolniej niż 30 km/h: przy zasięgu 150 m wóz musi dłużej być w zasięgu bloku

ROAD_CLASSES = {
    "primary",
    "primary_link",
    "secondary",
    "secondary_link",
    "tertiary",
    "tertiary_link",
    "residential",
    "living_street",
    "unclassified",
}
BASEMAP_ROADS = ROAD_CLASSES | {"service", "pedestrian"}


def r6(v: float) -> float:
    return round(v, 6)


def dist_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Odległość w metrach; punkty (lat, lon)."""
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = (
        math.sin((la2 - la1) / 2) ** 2
        + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    )
    return 2 * 6_371_000 * math.asin(min(1.0, math.sqrt(h)))


def overpass(name: str, query: str, refresh: bool) -> dict:
    CACHE.mkdir(exist_ok=True)
    path = CACHE / f"{name}.json"
    if path.exists() and not refresh:
        return json.loads(path.read_text(encoding="utf-8"))
    for attempt in range(7):
        for url in MIRRORS:
            out = subprocess.run(
                [
                    "curl",
                    "-sS",
                    "--max-time",
                    "180",
                    "-A",
                    "hackathon-demo-map/1.0",
                    "--data-urlencode",
                    f"data={query}",
                    url,
                ],
                capture_output=True,
                check=False,
            )
            try:
                data = json.loads(out.stdout)
            except ValueError:
                continue
            if "elements" in data:
                path.write_text(json.dumps(data), encoding="utf-8")
                print(f"pobrano {name} z {url}")
                return data
        wait = 10 * 2**attempt
        print(f"Overpass zajęty, ponawiam za {wait} s…", file=sys.stderr)
        time.sleep(wait)
    raise SystemExit(f"nie udało się pobrać {name} z Overpass API")


def pts(geometry: list) -> list[tuple[float, float]]:
    return [(p["lat"], p["lon"]) for p in geometry if p]


def lonlat(ring: list[tuple[float, float]]) -> list[list[float]]:
    return [[r6(lon), r6(lat)] for lat, lon in ring]


def closed(ring: list[tuple[float, float]]) -> list[tuple[float, float]]:
    return ring if ring and ring[0] == ring[-1] else [*ring, ring[0]]


def clip_ring(ring: list[tuple[float, float]], bbox: tuple[float, float, float, float]) -> list:
    """Sutherland–Hodgman: przycięcie wielokąta do prostokąta (lat, lon)."""
    s, w, n, e = bbox
    edges = [
        (lambda p: p[1] >= w, lambda a, b: inter_lon(a, b, w)),
        (lambda p: p[1] <= e, lambda a, b: inter_lon(a, b, e)),
        (lambda p: p[0] >= s, lambda a, b: inter_lat(a, b, s)),
        (lambda p: p[0] <= n, lambda a, b: inter_lat(a, b, n)),
    ]
    out = ring[:-1] if ring[0] == ring[-1] else ring[:]
    for inside, cut in edges:
        if not out:
            break
        src, out = out, []
        for i, cur in enumerate(src):
            prev = src[i - 1]
            if inside(cur):
                if not inside(prev):
                    out.append(cut(prev, cur))
                out.append(cur)
            elif inside(prev):
                out.append(cut(prev, cur))
    return closed(out) if len(out) >= 3 else []


def inter_lon(a: tuple[float, float], b: tuple[float, float], lon: float) -> tuple[float, float]:
    t = (lon - a[1]) / (b[1] - a[1])
    return (a[0] + t * (b[0] - a[0]), lon)


def inter_lat(a: tuple[float, float], b: tuple[float, float], lat: float) -> tuple[float, float]:
    t = (lat - a[0]) / (b[0] - a[0])
    return (lat, a[1] + t * (b[1] - a[1]))


def assemble_rings(ways: list[list[tuple[float, float]]]) -> list[list[tuple[float, float]]]:
    """Łączy odcinki relacji multipolygon w zamknięte pierścienie."""
    pending = [w[:] for w in ways if len(w) >= 2]
    rings = []
    while pending:
        ring = pending.pop(0)
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for i, w in enumerate(pending):
                if w[0] == ring[-1]:
                    ring += w[1:]
                elif w[-1] == ring[-1]:
                    ring += w[-2::-1]
                elif w[-1] == ring[0]:
                    ring = w[:-1] + ring
                elif w[0] == ring[0]:
                    ring = w[:0:-1] + ring
                else:
                    continue
                pending.pop(i)
                changed = True
                break
        if ring[0] == ring[-1] and len(ring) >= 4:
            rings.append(ring)
    return rings


def build_graph(elements: list) -> tuple[dict, dict, dict]:
    nodes: dict[int, tuple[float, float]] = {}
    adj: dict[int, list[tuple[int, float]]] = {}
    street: dict[int, set[str]] = {}
    for el in elements:
        if el["type"] != "way" or el.get("tags", {}).get("highway") not in ROAD_CLASSES:
            continue
        ids, geom = el.get("nodes", []), el.get("geometry", [])
        if len(ids) != len(geom):
            continue
        name = el["tags"].get("name", "")
        for nid, p in zip(ids, geom, strict=True):
            if p:
                nodes[nid] = (p["lat"], p["lon"])
                street.setdefault(nid, set()).add(name)
        for a, b in itertools.pairwise(ids):
            if a in nodes and b in nodes:
                d = dist_m(nodes[a], nodes[b])
                adj.setdefault(a, []).append((b, d))
                adj.setdefault(b, []).append((a, d))
    return nodes, adj, street


def nearest(
    nodes: dict,
    adj: dict,
    p: tuple[float, float],
    street: dict | None = None,
    name: str | None = None,
) -> int:
    cand = [nid for nid in adj if name is None or (street and name in street.get(nid, ()))]
    if not cand:
        raise SystemExit(f"brak ulicy {name!r} w grafie")
    return min(cand, key=lambda nid: dist_m(nodes[nid], p))


def shortest(adj: dict, src: int, dst: int) -> list[int]:
    best = {src: 0.0}
    prev: dict[int, int] = {}
    heap = [(0.0, src)]
    while heap:
        d, u = heapq.heappop(heap)
        if u == dst:
            break
        if d > best.get(u, math.inf):
            continue
        for v, w in adj.get(u, []):
            nd = d + w
            if nd < best.get(v, math.inf):
                best[v], prev[v] = nd, u
                heapq.heappush(heap, (nd, v))
    if dst not in best:
        raise SystemExit(f"brak drogi między węzłami {src} i {dst}")
    path = [dst]
    while path[-1] != src:
        path.append(prev[path[-1]])
    return path[::-1]


def feature(geom_type: str, coords: object, props: dict) -> dict:
    return {
        "type": "Feature",
        "geometry": {"type": geom_type, "coordinates": coords},
        "properties": props,
    }


def write(name: str, value: object) -> None:
    text = json.dumps(
        value, ensure_ascii=False, indent=2 if name != "warszawa-osm.geojson" else None
    )
    (DATA / name).write_text(text + "\n", encoding="utf-8")
    print(f"zapisano data/{name} ({len(text) // 1024} KB)")


def main() -> None:
    refresh = "--refresh" in sys.argv
    s, w, n, e = BBOX
    bb = f"{s},{w},{n},{e}"
    area = overpass(
        "saska-kepa",
        f'[out:json][timeout:120];(way["building"]({bb});way["highway"]({bb});'
        f'way["natural"="water"]({bb});way["leisure"="park"]({bb}););out geom;',
        refresh,
    )["elements"]
    river_query = f"[out:json][timeout:120];relation({RIVER_RELATION});out geom;"
    river = overpass("wisla", river_query, refresh)["elements"]

    by_id = {el["id"]: el for el in area if el["type"] == "way"}

    # --- bloki A–F ---
    block_ids = {osm_id for _, osm_id in BLOCKS}
    centers: dict[str, tuple[float, float]] = {}
    osiedle_features = []
    for letter, osm_id in BLOCKS:
        el = by_id.get(osm_id)
        if not el:
            raise SystemExit(f"brak budynku OSM {osm_id} ({letter}) w pobranych danych")
        ring = closed(pts(el["geometry"]))
        t = el.get("tags", {})
        centers[letter] = (
            sum(p[0] for p in ring[:-1]) / (len(ring) - 1),
            sum(p[1] for p in ring[:-1]) / (len(ring) - 1),
        )
        address = f"{t.get('addr:street', '')} {t.get('addr:housenumber', '')}".strip()
        osiedle_features.append(
            feature(
                "Polygon",
                [lonlat(ring)],
                {
                    "buildingId": letter,
                    "label": f"Blok {letter}",
                    "staircases": 2,
                    "floors": 10,
                    "aptsPerFloor": 4,
                    "address": address,
                    "osmId": osm_id,
                },
            )
        )

    # --- strefa: od Wisły do ul. Saskiej, granica wschodnia między C a D ---
    lon_split = (centers["C"][1] + centers["D"][1]) / 2
    zone_ring = closed(
        [(52.2235, w + 0.0005), (52.2235, lon_split), (52.2300, lon_split), (52.2300, w + 0.0005)]
    )
    strefa = {
        "type": "FeatureCollection",
        "features": [
            feature(
                "Polygon",
                [lonlat(zone_ring)],
                {
                    "zoneId": "Z1",
                    "name": "Strefa ewakuacji – zalew",
                    "evacuationOrderedAt": EVACUATION_AT,
                    "description": "Polder Saskiej Kępy od Wisły do ul. Saskiej",
                },
            )
        ],
    }

    # --- trasa po ulicach ---
    nodes, adj, street = build_graph(area)
    wp = [nearest(nodes, adj, (lat, lon), street, name) for lat, lon, name in WAYPOINTS]
    loop_ids: list[int] = []
    for a, b in zip(wp, wp[1:] + wp[:1], strict=True):
        seg = shortest(adj, a, b)
        loop_ids += seg if not loop_ids else seg[1:]
    loop = [nodes[i] for i in loop_ids]
    depot = nodes[nearest(nodes, adj, DEPOT_NEAR)]
    # Pętla zaczyna się w punkcie najbliższym bazy: krótszy dojazd i powrót (baza → pętla → baza).
    start = min(range(len(loop) - 1), key=lambda i: dist_m(loop[i], depot))
    loop = loop[start:-1] + loop[:start] + [loop[start]]
    length = sum(dist_m(a, b) for a, b in itertools.pairwise(loop))
    trasa = {
        "type": "FeatureCollection",
        "features": [
            feature(
                "LineString",
                lonlat(loop),
                {
                    "name": "Pętla patrolu – Saska Kępa",
                    "speedKmh": SPEED_KMH,
                    "depot": [r6(depot[1]), r6(depot[0])],
                    "schedule": SCHEDULE,
                    "repeatEveryMin": 120,
                },
            )
        ],
    }

    # --- podkład ---
    base = []
    for el in area:
        if el["type"] != "way" or el["id"] in block_ids:
            continue
        t = el.get("tags", {})
        g = pts(el.get("geometry", []))
        if len(g) < 2:
            continue
        if t.get("highway") in BASEMAP_ROADS:
            props = {"kind": "road", "class": t["highway"]}
            if t.get("name") and t["highway"] in ROAD_CLASSES:
                props["name"] = t["name"]
            base.append(feature("LineString", lonlat(g), props))
        elif "building" in t and len(g) >= 4:
            base.append(feature("Polygon", [lonlat(closed(g))], {"kind": "building"}))
        elif (t.get("natural") == "water" or t.get("leisure") == "park") and len(g) >= 4:
            kind = "water" if t.get("natural") == "water" else "park"
            ring = clip_ring(closed(g), BBOX)
            if ring:
                base.append(feature("Polygon", [lonlat(ring)], {"kind": kind}))
    rel = next(el for el in river if el["type"] == "relation")
    outer = assemble_rings([pts(m["geometry"]) for m in rel["members"] if m.get("role") == "outer"])
    inner = assemble_rings([pts(m["geometry"]) for m in rel["members"] if m.get("role") == "inner"])
    for ring in outer:
        clipped = clip_ring(ring, BBOX)
        if clipped:
            holes = [lonlat(c) for c in (clip_ring(i, BBOX) for i in inner) if c]
            base.append(
                feature("Polygon", [lonlat(clipped), *holes], {"kind": "water", "name": "Wisła"})
            )
    basemap = {
        "type": "FeatureCollection",
        "attribution": "© OpenStreetMap contributors (ODbL)",
        "bbox": [w, s, e, n],
        "features": base,
    }

    write("osiedle.geojson", {"type": "FeatureCollection", "features": osiedle_features})
    write("strefa.geojson", strefa)
    write("trasa.geojson", trasa)
    write("warszawa-osm.geojson", basemap)

    legs = dist_m(depot, loop[0]) * 2
    print(f"pętla: {len(loop)} punktów, {length:.0f} m; baza {depot}; dojazd+powrót {legs:.0f} m")
    duration_s = (length + legs) / (SPEED_KMH / 3.6)
    print(f"  przejazd (baza → pętla → baza): {duration_s:.0f} s symulacji")
    for letter, c in centers.items():
        d_route = min(dist_m(c, p) for p in loop)
        print(f"  {letter}: do trasy {d_route:.0f} m, do bazy {dist_m(c, depot):.0f} m")
    kinds: dict[str, int] = {}
    for f in base:
        kinds[f["properties"]["kind"]] = kinds.get(f["properties"]["kind"], 0) + 1
    print(f"podkład: {kinds}; Wisła: {len(outer)} pierścieni zewn.")


if __name__ == "__main__":
    main()
