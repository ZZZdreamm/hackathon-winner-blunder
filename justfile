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
