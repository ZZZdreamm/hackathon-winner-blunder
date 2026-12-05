# hackathon-winner-blunder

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

## Setup

```bash
just install        # uv sync — tworzy .venv i instaluje zależności
cp .env.example .env
```

## Komendy

| Komenda             | Co robi                              |
|---------------------|--------------------------------------|
| `just`              | lista dostępnych komend              |
| `just run`          | uruchamia aplikację                  |
| `just test`         | testy (pytest)                       |
| `just cov`          | testy + coverage                     |
| `just fmt`          | autofix + formatowanie (ruff)        |
| `just lint`         | lint bez zmian (ruff)                |
| `just typecheck`    | mypy (strict)                        |
| `just check`        | lint + typecheck + test (jak w CI)   |
| `just add <pkg>`    | dodaje zależność                     |
| `just add-dev <pkg>`| dodaje zależność deweloperską        |

## Struktura

```
src/hackathon_winner_blunder/   # kod aplikacji
tests/                          # testy
```
