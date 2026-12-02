#!/usr/bin/env bash
# Retry environment provisioning only; never retry failed application tests.
set -euo pipefail
browser="${1:?Specify chromium, firefox or webkit}"
case "$browser" in chromium|firefox|webkit) ;; *) exit 2 ;; esac
for attempt in 1 2 3; do
  log=$(mktemp)
  if npx playwright install --with-deps "$browser" 2>&1 | tee "$log"; then
    rm -f "$log"
    exit 0
  fi
  if ! grep -Eiq 'timed out|timeout|temporary failure|connection (reset|refused)|ECONNRESET|ETIMEDOUT|EAI_AGAIN|HTTP (502|503|504)|server returned code (502|503|504)' "$log" || [ "$attempt" -eq 3 ]; then
    rm -f "$log"
    exit 1
  fi
  rm -f "$log"
  echo "Temporary browser installation failure; retry $((attempt + 1))/3."
  sleep "$((attempt * 15))"
done
