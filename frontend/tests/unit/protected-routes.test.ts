// OV-00 regression guard (Overview v3 brief §00/§01): overview work must never drop or rename
// an existing route, page file or primary destination. Changing this list requires a DECISIONS.md entry.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ROUTES, PRIMARY_NAV, FEATURE_ENTRY, hrefFor } from "@/lib/route-map";

const APP_DIR = path.resolve(__dirname, "../../app");

const PROTECTED_PATHS = [
  "/", "/features", "/about", "/demo/start",
  "/app/today", "/app/farm", "/app/farm/weather", "/app/farm/scenarios", "/app/maps",
  "/app/markets", "/app/markets/supply", "/app/money", "/app/money/outcomes",
  "/app/inputs/check", "/app/inputs/documents", "/app/inputs/quotes", "/app/inputs/groups",
  "/app/knowledge", "/app/ask", "/app/schemes", "/app/actions",
] as const;

function pageFileFor(routePath: string): string {
  const segs = routePath.split("/").filter(Boolean).map((s) => (s.startsWith(":") ? `[${s.slice(1)}]` : s));
  return path.join(APP_DIR, ...segs, "page.tsx");
}

describe("protected routes (OV-00)", () => {
  it.each(PROTECTED_PATHS)("%s is still declared in the route map", (p) => {
    expect(ROUTES.some((r) => r.path === p)).toBe(true);
  });

  it.each(ROUTES.map((r) => [r.id, r.path] as const))("%s (%s) has a page file", (_id, p) => {
    expect(fs.existsSync(pageFileFor(p))).toBe(true);
  });

  it("Maps stays in the primary navigation", () => {
    expect(JSON.stringify(PRIMARY_NAV)).toContain("maps");
  });

  it("every feature F01–F11 still resolves to a workspace route", () => {
    for (const routeId of Object.values(FEATURE_ENTRY)) expect(hrefFor(routeId)).toMatch(/^\/app\//);
  });
});
