set dotenv-load := true

pkg := "hackathon_winner_blunder"

# list available recipes
default:
    @just --list

# install/sync all dependencies (incl. dev)
install:
    uv sync

# run the app
run *args:
    uv run python -m {{pkg}} {{args}}

# run tests
test *args:
    uv run pytest {{args}}

# run tests with coverage
cov:
    uv run pytest --cov={{pkg}} --cov-report=term-missing

# lint (no changes)
lint:
    uv run ruff check .
    uv run ruff format --check .

# auto-fix lint issues and format code
fmt:
    uv run ruff check --fix .
    uv run ruff format .

# static type checking
typecheck:
    uv run mypy

# everything CI would run
check: lint typecheck test

# add a runtime dependency: just add requests
add +pkgs:
    uv add {{pkgs}}

# add a dev dependency: just add-dev ipython
add-dev +pkgs:
    uv add --dev {{pkgs}}

# remove caches and build artifacts
clean:
    rm -rf .pytest_cache .mypy_cache .ruff_cache .coverage htmlcov dist build
    find . -type d -name __pycache__ -prune -exec rm -rf {} +

# ---------- UI: wóz/sztab + PWA ekipy (osoba C), katalog ui/ ----------

# install UI dependencies
ui-install:
    cd ui && npm ci

# UI dev server (http://localhost:5173 sztab, /ekipa/ ekipa); proxies /ui and /api to $ODBIORNIK (default localhost:3000)
ui-dev:
    cd ui && npm run dev

# mock receiver on :3000 (contract §5/§6) — stand-in for person B's backend; PIN 1234
ui-mock *env:
    cd ui && {{env}} npm run mock

# mock + UI together (Ctrl+C stops both)
ui-demo:
    #!/usr/bin/env bash
    set -euo pipefail
    cd ui
    trap 'kill 0' EXIT
    npm run mock &
    npm run dev

# UI: typecheck + lint + tests + production build
ui-check:
    cd ui && npm run check

# UI production build served for the demo (phones on LAN: http://<this-pc>:4173/ekipa/)
ui-preview:
    cd ui && npm run build && npm run preview

# regenerate data/*.geojson (map files, contract §4.3)
ui-gen-mapa:
    python3 tools/gen_mapa_warszawa.py && npm run gen:osiedle
