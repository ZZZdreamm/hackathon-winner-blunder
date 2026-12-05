# hackathon-winner-blunder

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
