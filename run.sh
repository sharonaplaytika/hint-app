#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
echo "Hint is running at http://127.0.0.1:8765"
exec python3 server.py
