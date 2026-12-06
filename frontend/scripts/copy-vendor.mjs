// Self-host third-party runtime assets (no CDN): MapLibre's worker module.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(import.meta.url);
const dist = path.dirname(require.resolve("maplibre-gl/package.json")) + "/dist";
fs.mkdirSync("public/vendor", { recursive: true });
fs.copyFileSync(path.join(dist, "maplibre-gl-worker.mjs"), "public/vendor/maplibre-gl-worker.mjs");
console.log("vendor: maplibre-gl-worker.mjs copied");
