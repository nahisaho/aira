#!/usr/bin/env bash
# Regression checks for scripts/wslc.sh and Dockerfile.wslc (DES-002).
set -u
cd "$(dirname "${BASH_SOURCE[0]}")/.."
fail=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fail=1; fi; }

# WSLC-2: no network fetch from npm/PyPI inside the image build
check "WSLC-2 npm ci is offline" \
  '! grep -E "npm (ci|install)" Dockerfile.wslc | grep -v -- "--offline"'
check "WSLC-2 pip is no-index" \
  '! grep -E "pip install" Dockerfile.wslc | grep -v -- "--no-index"'

# WSLC-3: missing cache fails fast with a clear message
tmp="$(mktemp -d)"; cp -r scripts "$tmp/"; mkdir -p "$tmp/.github/skills/wslc-containers/scripts"
out="$(bash "$tmp/scripts/wslc.sh" build 2>&1)"; rc=$?
check "WSLC-3 build without cache exits 1" '[ "$rc" -eq 1 ] && echo "$out" | grep -q "scripts/wslc.sh prepare"'
rm -rf "$tmp"

# WSLC-4: run uses named volumes and publishes the port
run="$(bash scripts/wslc.sh run --dry-run)"
check "WSLC-4 named volumes" 'echo "$run" | grep -q -- "-v aira-data:/app/data" && echo "$run" | grep -q -- "-v aira-projects:/app/projects"'
check "WSLC-4 port 3000" 'echo "$run" | grep -q -- "-p 3000:3000"'
check "WSLC-4 no bind mount" '! echo "$run" | grep -q -- "-v /"'

# WSLC-6: JupyterLab must be reachable from the browser
check "WSLC-6 jupyter port 8888" 'echo "$run" | grep -q -- "-p 8888:8888"'
check "WSLC-6 jupyter bind 0.0.0.0" 'echo "$run" | grep -q -- "-e AIRA_JUPYTER_BIND=0.0.0.0"'

# WSLC-1: only cp311 / pure-python wheels (cache present only)
if [ -d .wslc-cache/wheels ]; then
  check "WSLC-1 no cp314/cp312 wheels" '! ls .wslc-cache/wheels | grep -E "cp31[2-9][0-9]*-cp31[2-9]"'
fi

exit $fail
