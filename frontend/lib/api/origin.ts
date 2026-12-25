/**
 * Strict validation of the FarmMargin API origin (`NEXT_PUBLIC_API_BASE_URL`).
 * Pure and dependency-free so `next.config.ts` (build time), the client (run time) and the tests share one rule.
 *
 * Accepted: an exact origin, `https://host[:port]`. Plain `http://` only for loopback AND outside production.
 * Rejected: wildcards, credentials in the URL, any path other than `/`, query strings, fragments, other schemes.
 */
export type ApiOrigin =
  | { status: "ok"; origin: string }
  | { status: "not_configured" }
  | { status: "invalid"; reason: string };

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function parseApiOrigin(raw: string | undefined | null, production: boolean): ApiOrigin {
  const text = (raw ?? "").trim();
  if (!text) return { status: "not_configured" };
  if (/[\s*]/.test(text)) return { status: "invalid", reason: "no whitespace or wildcard" };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { status: "invalid", reason: "not a valid URL" };
  }
  if (url.username || url.password) return { status: "invalid", reason: "no credentials in the URL" };
  if (url.search || url.hash || text.includes("?") || text.includes("#")) {
    return { status: "invalid", reason: "no query string or fragment" };
  }
  if (url.pathname !== "/") return { status: "invalid", reason: "no path (an origin only)" };
  if (!url.hostname) return { status: "invalid", reason: "missing host" };
  if (url.protocol === "https:") return { status: "ok", origin: url.origin };
  if (url.protocol === "http:") {
    if (production) return { status: "invalid", reason: "plain http is not allowed in production" };
    if (!LOOPBACK.has(url.hostname)) return { status: "invalid", reason: "plain http only for localhost" };
    return { status: "ok", origin: url.origin };
  }
  return { status: "invalid", reason: "only https is allowed" };
}

/** Resolves the configured origin. Development falls back to the local API; production never does. */
export function resolveApiOrigin(raw: string | undefined | null, production: boolean): ApiOrigin {
  const parsed = parseApiOrigin(raw, production);
  if (parsed.status === "not_configured" && !production) return { status: "ok", origin: "http://127.0.0.1:8000" };
  return parsed;
}

/** The CSP `connect-src` value: same-origin, data:/blob:, and at most the one validated API origin. */
export function connectSrcFor(api: ApiOrigin): string {
  return ["'self'", "data:", "blob:", ...(api.status === "ok" ? [api.origin] : [])].join(" ");
}
