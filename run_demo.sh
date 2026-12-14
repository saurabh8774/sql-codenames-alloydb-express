#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT/backend"
exec "$ROOT/backend/.venv/bin/uvicorn" main:app --host 0.0.0.0 --port 8001
