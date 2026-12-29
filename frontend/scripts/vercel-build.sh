#!/usr/bin/env bash
# Vercel build for the site (root directory: frontend). vercel.json runs it:  bash scripts/vercel-build.sh
# No Python here: the prices come from the backend on Render. Vercel has installed the packages already.
set -euo pipefail

# 1. The map's worker, served from this site.
node scripts/copy-vendor.mjs

# 2. Map layers into public/regional/, with CDSE_CLIENT_ID and CDSE_CLIENT_SECRET. Without them the map uses its base layers.
timeout 600 node scripts/refresh-satellite.mjs || echo "vercel-build: map layer refresh failed; continuing without regional layers"

# 3. The prices known now, for the first visitor. Never stops the build.
node scripts/price-snapshot.mjs || echo "vercel-build: no price snapshot"

# 4. The site.
pnpm exec next build
