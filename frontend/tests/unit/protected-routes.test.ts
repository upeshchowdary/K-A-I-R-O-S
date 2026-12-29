// OV-00 regression guard (Overview v3 brief §00/§01): overview work must never drop or rename
// an existing route, page file or primary destination. Changing this list requires a DECISIONS.md entry.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ROUTES, type RouteDef, PRIMARY_NAV, FEATURE_ENTRY, hrefFor } from "@/lib/route-map";

const APP_DIR = path.resolve(__dirname, "../../app");

const PROTECTED_PATHS = [
  "/", "/features", "/about",
  "/app/today", "/app/farm", "/app/farm/weather", "/app/farm/scenarios", "/app/maps",
  "/app/markets", "/app/markets/supply", "/app/money", "/app/money/outcomes",
  "/app/inputs/check", "/app/inputs/documents", "/app/inputs/quotes", "/app/inputs/groups",
  "/app/knowledge", "/app/ask", "/app/schemes", "/app/actions",
] as const;

/** Route groups, "(name)", are folders that do not show in the address. Each route must have exactly one page file across them. */
const groupsIn = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && /^\(.+\)$/.test(d.name)).flatMap((d) => [path.join(dir, d.name), ...groupsIn(path.join(dir, d.name))]);
const ROOTS = [APP_DIR, ...groupsIn(APP_DIR)];
function pageFilesFor(routePath: string): string[] {
  const segs = routePath.split("/").filter(Boolean).map((s) => (s.startsWith(":") ? `[${s.slice(1)}]` : s));
  return ROOTS.map((root) => path.join(root, ...segs, "page.tsx")).filter((file) => fs.existsSync(file));
}

describe("protected routes (OV-00)", () => {
  it.each(PROTECTED_PATHS)("%s is still declared in the route map", (p) => {
    expect(ROUTES.some((r) => r.path === p)).toBe(true);
  });

  // the pages under More have a folder each instead of one template, so that each brings only its own code
  it.each((ROUTES as readonly RouteDef[]).flatMap((r) => (r.id === "moreSection" ? r.seeded! : [r.path])))("%s has a page file", (p) => {
    expect(pageFilesFor(p)).toHaveLength(1);
  });

  it("Maps stays in the primary navigation", () => {
    expect(JSON.stringify(PRIMARY_NAV)).toContain("maps");
  });

  it("every feature F01–F11 still resolves to a workspace route", () => {
    for (const routeId of Object.values(FEATURE_ENTRY)) expect(hrefFor(routeId)).toMatch(/^\/app\//);
  });
});
