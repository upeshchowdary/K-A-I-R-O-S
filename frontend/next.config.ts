import type { NextConfig } from "next";
import { connectSrcFor, parseApiOrigin } from "./lib/api/origin";

// Production CSP enforces the frontend-only contract at the browser level:
// every fetch, font, image, tile and worker must be same-origin (or data:/blob:), plus the one validated API origin.
const production = process.env.NODE_ENV === "production";
const api = parseApiOrigin(process.env.NEXT_PUBLIC_API_BASE_URL, production);
// Fail closed: a value that is set but unsafe stops the build instead of widening the policy.
if (api.status === "invalid") {
  throw new Error(`NEXT_PUBLIC_API_BASE_URL rejected: ${api.reason}`);
}
// The only cross-origin destination the browser may reach is the one configured API origin (no wildcard).
const connectSrc = connectSrcFor(api);

const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://a.tile.openstreetmap.org https://b.tile.openstreetmap.org https://c.tile.openstreetmap.org https://a.basemaps.cartocdn.com https://b.basemaps.cartocdn.com https://c.basemaps.cartocdn.com https://d.basemaps.cartocdn.com https://a.tile.opentopomap.org https://b.tile.opentopomap.org https://c.tile.opentopomap.org https://server.arcgisonline.com https://services.arcgisonline.com https://s3.amazonaws.com https://gibs.earthdata.nasa.gov https://tiles.openfreemap.org https://tiles.maps.eox.at https://tiles.mapterhorn.com",
  "font-src 'self' https://tiles.openfreemap.org",
  // Open-Meteo: the visitor's own browser asks for the weather when this server's shared address is refused
  `connect-src ${connectSrc} https://api.open-meteo.com https://tiles.openfreemap.org https://tile.openstreetmap.org https://a.tile.openstreetmap.org https://b.tile.openstreetmap.org https://c.tile.openstreetmap.org https://a.basemaps.cartocdn.com https://b.basemaps.cartocdn.com https://c.basemaps.cartocdn.com https://d.basemaps.cartocdn.com https://a.tile.opentopomap.org https://b.tile.opentopomap.org https://c.tile.opentopomap.org https://server.arcgisonline.com https://services.arcgisonline.com https://s3.amazonaws.com https://gibs.earthdata.nasa.gov https://tiles.maps.eox.at https://tiles.mapterhorn.com`,
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const FORECAST = "./data/forecast/*.json", PRICES = "./data/prices/*.json", WRIS = "./lib/maps/server/sectigo-r36.pem";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Earth Engine's client is a large Closure-compiled bundle: load it from node_modules at runtime instead of bundling.
  serverExternalPackages: ["@google/earthengine"],
  // A Vercel function holds only the files the build traces, and these are opened by path, out of its sight.
  outputFileTracingIncludes: {
    "/api/forecast": [FORECAST, PRICES],
    "/api/assistant": [FORECAST, PRICES, WRIS],
    "/api/markets": [PRICES],
    "/api/voice/command": [PRICES],
    "/api/maps/groundwater": [WRIS],
  },
  // 294 MB for a leaf model that is not in Git; lib/eye/server/m04.ts does without it.
  outputFileTracingExcludes: { "/*": ["**/onnxruntime-node*", "**/onnxruntime-node*/**/*", "./models/**/*"] },
  allowedDevOrigins: ["127.0.0.1"],
  reactStrictMode: true,
  devIndicators: false,
  images: { unoptimized: true },
  experimental: { globalNotFound: true, staleTimes: { dynamic: 60, static: 300 } }, // app/global-not-found.tsx: our own page for an address that does not exist
  // the farm chooser was removed (owner, 2026-12-16): Open demo goes straight to the dashboard; old links still work
  async redirects() {
    return [{ source: "/demo/start", destination: "/app/today", permanent: false }, { source: "/app", destination: "/app/today", permanent: false }];
  },
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "geolocation=(self), camera=(self), payment=(), microphone=(self)" },
        ],
      },
      // public/ is served with max-age=0, so every visit re-fetched the film, the pictures and the map
      // layers from the free-tier host. They change only with a deploy: keep them a day, refresh in the background.
      ...["/fonts/:path*", "/day/:path*", "/eye/:path*", "/grain/:path*", "/story/:path*", "/brand/:path*", "/knowledge/:path*", "/regional/:path*"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      })),
    ];
  },
};

export default nextConfig;
