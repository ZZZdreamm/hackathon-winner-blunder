set dotenv-load := true
# Windows: przepisy idą przez cmd.exe (bez basha; npm.cmd nie trafia na blokadę skryptów PowerShella); Linux/WSL/macOS: sh
set windows-shell := ["cmd.exe", "/c"]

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
    npm --prefix ui ci

# UI dev server (http://localhost:5173 sztab, /ekipa/ ekipa); proxies /ui and /api to $ODBIORNIK (default localhost:3000)
ui-dev:
    npm --prefix ui run dev

# mock receiver on :3000 (contract §5/§6) — stand-in for person B's backend; PIN 1234 (env prefix like PIN=0000 works in bash only)
ui-mock *env:
    cd ui && {{env}} npm run mock

# mock + UI together (Ctrl+C stops both)
ui-demo:
    node tools/uruchom.mjs ui-demo

# UI: typecheck + lint + tests + production build
ui-check:
    npm --prefix ui run check

# UI production build served for the demo (phones on LAN: http://<this-pc>:4173/ekipa/)
ui-preview:
    npm --prefix ui run build
    npm --prefix ui run preview

# regenerate data/*.geojson (map files, contract §4.3)
ui-gen-mapa:
    python3 tools/gen_mapa_warszawa.py
    npm run gen:osiedle

# ---------- Cały system: osiedle (A) + odbiornik (B) + UI (C), Node >= 20 ----------

# Harmonogram GPS odbiornika (osiedle i tak dokłada przejazdy co 2 h po 12:00).
# `export` przekazuje zmienną do każdego przepisu i działa także w Windowsie (cmd.exe nie zna składni VAR=x cmd).
# Nadpisanie w każdym systemie: just PASS_SCHEDULE=08:00,09:00,10:00 demo
export PASS_SCHEDULE := env_var_or_default("PASS_SCHEDULE", "08:00,10:00,12:00,14:00,16:00,18:00,20:00,22:00")

# install Node dependencies of A, B and C
install-all:
    npm install
    npm --prefix odbiornik install
    npm --prefix ui ci

# A: simulated estate + ether (panel http://localhost:8080/, ether ws://<IP>:8080/air)
osiedle:
    npm run osiedle

# B: receiver in the vehicle (API :3000); default ether ws://localhost:8080/air, e.g. just odbiornik --eter ws://192.168.1.10:8080/air
odbiornik *args:
    npm --prefix odbiornik start -- {{args}}

# A + B + C together (Ctrl+C stops all): panel :8080, sztab :5173, ekipa :5173/ekipa/
demo:
    node tools/uruchom.mjs demo

# tests of A, B and C
check-all:
    npm run typecheck
    npm test
    npm --prefix odbiornik run check
    npm --prefix ui run check
