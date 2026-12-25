#!/usr/bin/env bash
# One-command deploy: pull, install, migrate, build web, restart PM2.
# Usage (from anywhere on the server):  bash deploy/deploy.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="web"; [ -f "$ROOT/web/package.json" ] || WEB_DIR="html"
cd "$ROOT"

echo "==> git pull"
git pull --ff-only

echo "==> api: install + migrate"
(cd api && npm install --omit=dev && npm run migrate)

echo "==> web: install + build"
(cd "$WEB_DIR" && npm install && rm -rf .next && npm run build)

echo "==> pm2 restart"
pm2 startOrRestart deploy/ecosystem.config.cjs --update-env
pm2 save

echo "==> deploy done"
