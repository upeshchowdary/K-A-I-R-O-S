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
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src ${connectSrc}`,
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1"],
  reactStrictMode: true,
  images: { unoptimized: true },
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "geolocation=(), camera=(), payment=(), microphone=(self)" },
        ],
      },
    ];
  },
};

export default nextConfig;
