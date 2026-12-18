#!/usr/bin/env bash
# Render build for the kairos-frontend service (rootDir: frontend). Set as the service's build command:
#   bash scripts/render-build.sh
# Everything it installs stays inside the checkout, because Render keeps only the checkout for the running service.
set -euo pipefail
ROOT="$(cd .. && pwd)"
# Render presets uv variables for its own Python; this build uses uv's managed 3.12 kept inside the checkout.
for v in $(env | grep -o "^UV_[A-Z_]*"); do unset "$v"; done
export UV_PYTHON_DOWNLOADS=automatic
export UV_INSTALL_DIR="$ROOT/.uv/bin" UV_PYTHON_INSTALL_DIR="$ROOT/.uv/python" UV_CACHE_DIR="$ROOT/.uv/cache" UV_NO_MODIFY_PATH=1

# 1. Python for the live market report: /api/markets runs scripts/market_report.py, which uses the backend's reviewed
#    OGD adapter (manifests, market aliases, batch validation). Same code as local, installed from uv.lock.
if ! "$UV_INSTALL_DIR/uv" --version >/dev/null 2>&1; then
  curl -LsSf https://astral.sh/uv/install.sh | sh
fi
(cd "$ROOT" && "$UV_INSTALL_DIR/uv" sync --frozen --no-dev --python 3.12 --python-preference only-managed)

# 2. Map layers (Sentinel-2, Copernicus DEM, OpenStreetMap) into public/regional/, using CDSE_CLIENT_ID/SECRET from the
#    service environment. If the providers are down the site still builds and the map falls back to its base layers.
node scripts/refresh-satellite.mjs || echo "render-build: map layer refresh failed; continuing without regional layers"

# 3. The site.
corepack enable
pnpm install --frozen-lockfile
pnpm build
