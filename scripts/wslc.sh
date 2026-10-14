#!/usr/bin/env bash
# AIRA on wslc: offline-capable build/run helper.
# Usage: scripts/wslc.sh {prepare|build|run|stop|smoke} [--dry-run]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CACHE="$ROOT/.wslc-cache"
IMAGE="${AIRA_IMAGE:-aira:wslc}"
NAME="${AIRA_CONTAINER:-aira}"
PORT="${AIRA_PORT:-3000}"
WSLC_WRAPPER="$ROOT/.github/skills/wslc-containers/scripts/wslc.sh"
PY_VERSION="3.11"
PY_TARGET="3.11.2" # node:22-slim (Debian bookworm) python3

PY_PACKAGES=(
  tooluniverse
  jupyter-server jupyterlab ipykernel jupyter-mcp-server
  numpy pandas scipy scikit-learn
  matplotlib seaborn sympy
)

DRY=0
[[ "${2:-}" == "--dry-run" ]] && DRY=1

wslc() {
  if [[ $DRY -eq 1 ]]; then echo "wslc $*"; else bash "$WSLC_WRAPPER" "$@"; fi
}

prepare() {
  rm -rf "$CACHE"
  mkdir -p "$CACHE/wheels"
  local tmp
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  echo "[prepare] npm cache (lockfile + @github/copilot)"
  # Run in a scratch copy so the repo's node_modules is left untouched.
  mkdir -p "$tmp/app/frontend" "$tmp/app/backend"
  cp "$ROOT/package.json" "$ROOT/package-lock.json" "$tmp/app/"
  cp "$ROOT/frontend/package.json" "$tmp/app/frontend/"
  cp "$ROOT/backend/package.json" "$tmp/app/backend/"
  (cd "$tmp/app" && npm ci --ignore-scripts --cache "$CACHE/npm" >/dev/null)
  npm install -g --prefix "$tmp/global" --cache "$CACHE/npm" @github/copilot >/dev/null
  echo "[prepare] pip wheels for CPython $PY_VERSION (linux x86_64)"
  local plat=()
  for p in manylinux2014_x86_64 manylinux_2_17_x86_64 manylinux_2_24_x86_64 manylinux_2_27_x86_64 manylinux_2_28_x86_64 manylinux_2_5_x86_64 manylinux1_x86_64 linux_x86_64; do
    plat+=(--platform "$p")
  done
  # Resolve under a real CPython 3.11 so environment markers match the image.
  uv venv --quiet --python "$PY_VERSION" "$tmp/venv"
  uv pip install --quiet --python "$tmp/venv/bin/python" pip
  "$tmp/venv/bin/python" -m pip download --dest "$CACHE/wheels" --only-binary=:all: \
    --python-version "$PY_TARGET" --implementation cp "${plat[@]}" "${PY_PACKAGES[@]}" pip setuptools wheel
  echo "[prepare] done: $(du -sh "$CACHE" | cut -f1)"
}

need_cache() {
  if [[ ! -d "$CACHE/npm" || ! -d "$CACHE/wheels" ]]; then
    echo "ERROR: $CACHE not found. Run: scripts/wslc.sh prepare" >&2
    exit 1
  fi
}

case "${1:-}" in
  prepare) prepare ;;
  build)
    [[ $DRY -eq 1 ]] || need_cache
    wslc build -f "$ROOT/Dockerfile.wslc" -t "$IMAGE" "$ROOT"
    ;;
  run)
    wslc run -d --name "$NAME" -p "$PORT:3000" \
      -p 8888:8888 -e AIRA_JUPYTER_BIND=0.0.0.0 \
      -v aira-data:/app/data -v aira-projects:/app/projects "$IMAGE"
    ;;
  stop)
    wslc stop "$NAME" || true
    wslc remove "$NAME" || true
    ;;
  smoke)
    for _ in $(seq 1 30); do
      if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
        echo "OK: /api/health"; exit 0
      fi
      sleep 2
    done
    echo "FAIL: /api/health not reachable" >&2; exit 1
    ;;
  *) echo "Usage: $0 {prepare|build|run|stop|smoke} [--dry-run]" >&2; exit 2 ;;
esac
