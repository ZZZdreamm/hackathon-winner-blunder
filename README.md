# HeartBeat Waterdown – Blunder Squad (BHL 2026)

Mapa znaków życia z radiowych wodomierzy dla sztabu kryzysowego, działająca bez internetu.
Opis pomysłu i podział pracy: [docs/PLAN-PROJEKTU.md](docs/PLAN-PROJEKTU.md) · formaty danych: [docs/KONTRAKT.md](docs/KONTRAKT.md) · tor radiowy: [docs/instrukcja-wmbusmeters-apator.md](docs/instrukcja-wmbusmeters-apator.md)

## Komponenty

[Diagramy architektury: urządzenia, moduły i protokoły](docs/ARCHITEKTURA.md) — demo, tor radiowy i przepływ danych w backendzie.

| Katalog | Co | Kto | Dokumentacja |
|---|---|---|---|
| `data/` | pliki mapy (GeoJSON) i baza wodociągów | C (mapa), A (`meters.json`) | KONTRAKT §4 |
| `ui/` | widok wozu i sztabu (React + Leaflet, offline), PWA ekipy, makieta odbiornika | C | [docs/UI.md](docs/UI.md) |
| `tools/` | wektor testowy ramki wM-Bus (Python) | A | KONTRAKT §1.6 |

## Szybki start UI (osoba C)

Wymagany Node ≥ 18.18 oraz [just](https://just.systems/).

```bash
just ui-install     # zależności ui/
just ui-demo        # makieta odbiornika :3000 + UI :5173
```

- sztab / wóz: http://localhost:5173/ (tryb kryzysowy: PIN `1234` w makiecie)
- ekipa (telefon w tej samej sieci): `http://<IP>:5173/ekipa/`
- `just ui-check`: typy, lint, testy (w tym end-to-end) i build

Szczegóły, scenariusz demo i praca offline: [docs/UI.md](docs/UI.md).
## Uruchomienie symulacji
```bash
just install-all     # zależności 
just demo        # localhost aplikacja sztabu :5173 oraz aplikacja symulacji :8080 
```


## Narzędzia Pythona (szkielet startowy)

**HeartBeat Waterdown** (Blunder Squad, BHL 2026): wodomierze radiowe jako znak życia w kryzysie.
Plan: [docs/PLAN-PROJEKTU.md](docs/PLAN-PROJEKTU.md) · kontrakty: [docs/KONTRAKT.md](docs/KONTRAKT.md)

## Część Node: osiedle, eter, kodek wM-Bus (osoba A)

Node.js ≥ 20 · TypeScript · `ws`. Szczegóły: [osiedle/README.md](osiedle/README.md).

```bash
npm install
npm run gen:osiedle   # dane w data/
npm run osiedle       # panel reżysera http://localhost:8080/, eter ws://<IP>:8080/air
npm run listen        # odbiornik testowy
npm test              # testy kodeka, symulatora i e2e
```

## Część Python (szkielet)

Python 3.12 · [uv](https://docs.astral.sh/uv/) · [just](https://just.systems/)

```bash
just install        # uv sync — tworzy .venv i instaluje zależności
cp .env.example .env
```

| Komenda             | Co robi                              |
|---------------------|--------------------------------------|
| `just`              | lista dostępnych komend              |
| `just test`         | testy (pytest)                       |
| `just fmt`          | autofix + formatowanie (ruff)        |
| `just lint`         | lint bez zmian (ruff)                |
| `just typecheck`    | mypy (strict)                        |
| `just check`        | lint + typecheck + test (jak w CI)   |
