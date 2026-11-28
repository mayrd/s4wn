#!/bin/bash
# S4WN Full Verification Pipeline (typecheck + asset validation + unit tests + build + Playwright E2E)
# Usage: ./tests/run_tests.sh [--headed]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR/.."

HEADED_FLAG=""
if [ "${1:-}" = "--headed" ]; then
    HEADED_FLAG="--headed"
fi

echo "🔍 Running unified check gate (typecheck + asset validation + Jest)..."
npm run check

echo "🏗️ Building production bundle..."
npm run build

echo "🧪 Starting Vite preview server for Playwright E2E..."
npm run preview > /tmp/s4wn-preview.log 2>&1 &
PREVIEW_PID=$!

cleanup() {
    kill "$PREVIEW_PID" 2>/dev/null || true
    wait "$PREVIEW_PID" 2>/dev/null || true
}
trap cleanup EXIT

for _ in $(seq 1 30); do
    if curl -sf http://127.0.0.1:8766/ > /dev/null 2>&1; then
        echo "✓ Preview server ready"
        break
    fi
    sleep 1
done

if ! curl -sf http://127.0.0.1:8766/ > /dev/null 2>&1; then
    echo "✗ Preview server failed to start"
    cat /tmp/s4wn-preview.log
    exit 1
fi

npx playwright test -c tests/playwright.config.ts ${HEADED_FLAG}