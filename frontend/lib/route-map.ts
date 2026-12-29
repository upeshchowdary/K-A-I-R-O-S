/**
 * Typed central route map — single source of truth for routing, top navigation,
 * active state, search index, breadcrumbs and the ROUTES_AND_ACTIONS manifest.
 * 38 templates: 3 public + 35 workspace (M§3).
 */

export type NavGroup = "today" | "farm" | "maps" | "markets" | "money" | "inputs" | "eye" | "ask" | "more" | "public";
export type FeatureId = "F01" | "F02" | "F03" | "F04" | "F05" | "F06" | "F07" | "F08" | "F09" | "F10" | "F11" | "MAPS";

export interface RouteDef {
  /** stable id, also the i18n key under `routes.<id>` (title + intro) */
  id: string;
  /** template path; `:id` / `:section` segments are filled from seeded ids */
  path: string;
  group: NavGroup;
  features: FeatureId[];
  /** concrete seeded paths to crawl/test for dynamic templates */
  seeded?: string[];
  /** parent route id for breadcrumbs */
  parent?: string;
  /** extra search synonyms (English; locale synonyms live in dictionaries) */
  keywords?: string[];
}

export const ROUTES = [
  // ---------------- public (3)
  { id: "overview", path: "/", group: "public", features: [] },
  { id: "features", path: "/features", group: "public", features: [], parent: "overview" },
  { id: "about", path: "/about", group: "public", features: [], parent: "overview" },
  // ---------------- workspace (35)
  { id: "today", path: "/app/today", group: "today", features: ["F01", "F07", "F04"], keywords: ["home", "dashboard", "tasks"] },
  { id: "farm", path: "/app/farm", group: "farm", features: ["F01"], keywords: ["digital twin", "fields", "crop stage"] },
  { id: "fields", path: "/app/farm/fields", group: "farm", features: ["F01"], parent: "farm", keywords: ["plots", "acre"] },
  { id: "fieldDetail", path: "/app/farm/fields/:id", group: "farm", features: ["F01"], parent: "fields", seeded: ["/app/farm/fields/fld-east", "/app/farm/fields/fld-canal", "/app/farm/fields/fld-north", "/app/farm/fields/fld-palm"], keywords: ["satellite", "ndvi", "soil", "observation"] },
  { id: "seasonDetail", path: "/app/farm/seasons/:id", group: "farm", features: ["F01"], parent: "farm", seeded: ["/app/farm/seasons/ssn-rabi-2026", "/app/farm/seasons/ssn-kharif-2026", "/app/farm/seasons/ssn-rabi-2025"], keywords: ["calendar", "kharif", "rabi"] },
  { id: "tasks", path: "/app/farm/tasks", group: "farm", features: ["F01"], parent: "farm", keywords: ["to do", "reminders", "schedule"] },
  { id: "weather", path: "/app/farm/weather", group: "farm", features: ["F01"], parent: "farm", keywords: ["rain", "forecast", "warning"] },
  { id: "grow", path: "/app/farm/grow", group: "farm", features: ["F01", "F02"], parent: "farm", keywords: ["intercrop", "what to grow", "what to plant", "crop suggestion", "companion", "rice fish", "duck", "polyculture", "awd", "drip", "drone", "parallel farming", "high tech"] },
  { id: "scenarios", path: "/app/farm/scenarios", group: "farm", features: ["F02"], parent: "farm", keywords: ["compare plans", "simulation", "what if"] },
  { id: "scenarioNew", path: "/app/farm/scenarios/new", group: "farm", features: ["F02"], parent: "scenarios", keywords: ["new comparison"] },
  { id: "scenarioDetail", path: "/app/farm/scenarios/:id", group: "farm", features: ["F02"], parent: "scenarios", seeded: ["/app/farm/scenarios/scn-dsr-vs-transplant", "/app/farm/scenarios/scn-pulses-rabi"], keywords: ["p10", "p50", "p90", "risk"] },
  { id: "markets", path: "/app/markets", group: "markets", features: ["F04"], keywords: ["mandi", "price", "sell"] },
  { id: "marketDetail", path: "/app/markets/:id", group: "markets", features: ["F04"], parent: "markets", seeded: ["/app/markets/mkt-guntur", "/app/markets/mkt-tenali", "/app/markets/mkt-ponnur", "/app/markets/mkt-bapatla"], keywords: ["modal price", "forecast"] },
  { id: "harvest", path: "/app/markets/harvest", group: "markets", features: ["F04"], parent: "markets", keywords: ["harvest timing", "net proceeds", "storage", "transport"] },
  { id: "supply", path: "/app/markets/supply", group: "markets", features: ["F08"], parent: "markets", keywords: ["oversupply", "regional", "arrivals", "pressure"] },
  { id: "money", path: "/app/money", group: "money", features: ["F07"], keywords: ["profit", "margin", "expenses"] },
  { id: "ledger", path: "/app/money/ledger", group: "money", features: ["F07"], parent: "money", keywords: ["entries", "reverse", "csv"] },
  { id: "entryNew", path: "/app/money/entries/new", group: "money", features: ["F07"], parent: "money", keywords: ["add expense", "add sale"] },
  { id: "cashflow", path: "/app/money/cashflow", group: "money", features: ["F07"], parent: "money", keywords: ["liquidity", "loan", "commitments"] },
  { id: "attribution", path: "/app/money/attribution", group: "money", features: ["F07"], parent: "money", keywords: ["waterfall", "savings", "baseline"] },
  { id: "outcomes", path: "/app/money/outcomes", group: "money", features: ["F07"], parent: "money", keywords: ["verified", "receipts", "results"] },
  { id: "inputs", path: "/app/inputs", group: "inputs", features: ["F03", "F05"], keywords: ["fertiliser", "seed", "inventory", "purchase"] },
  { id: "check", path: "/app/inputs/check", group: "inputs", features: ["F03"], parent: "inputs", keywords: ["check purchase", "receipt", "unit price"] },
  { id: "documents", path: "/app/inputs/documents", group: "inputs", features: ["F03"], parent: "inputs", keywords: ["scan receipt", "ocr", "bill"] },
  { id: "quotes", path: "/app/inputs/quotes", group: "inputs", features: ["F03"], parent: "inputs", keywords: ["compare quotes", "offers", "delivered price"] },
  { id: "groups", path: "/app/inputs/groups", group: "inputs", features: ["F05"], parent: "inputs", keywords: ["group buying", "collective", "bulk"] },
  { id: "groupDetail", path: "/app/inputs/groups/:id", group: "inputs", features: ["F05"], parent: "groups", seeded: ["/app/inputs/groups/grp-urea-kothapalli", "/app/inputs/groups/grp-seed-bpt"], keywords: ["allocation", "withdraw"] },
  { id: "knowledge", path: "/app/knowledge", group: "more", features: ["F06"], keywords: ["guidance", "evidence", "advice", "practice", "proof"] },
  { id: "knowledgeDetail", path: "/app/knowledge/:id", group: "more", features: ["F06"], parent: "knowledge", seeded: ["/app/knowledge/kn-awd-irrigation", "/app/knowledge/kn-split-nitrogen", "/app/knowledge/kn-chilli-thrips", "/app/knowledge/kn-nano-urea"], keywords: ["study", "trial", "how to"] },
  { id: "eye", path: "/app/eye", group: "eye", features: ["F03", "F06"], keywords: ["photo", "camera", "leaf", "disease", "pest", "pesticide", "fertilizer", "fertiliser", "label", "scan"] },
  { id: "ask", path: "/app/ask", group: "ask", features: ["F09"], keywords: ["assistant", "voice", "chat", "photo"] },
  { id: "schemes", path: "/app/schemes", group: "more", features: ["F11"], keywords: ["subsidy", "government", "help", "pm kisan", "insurance", "loan", "pension"] },
  { id: "schemeDetail", path: "/app/schemes/:id", group: "more", features: ["F11"], parent: "schemes", seeded: ["/app/schemes/pm-kisan", "/app/schemes/crop-insurance", "/app/schemes/cultivator-card"], keywords: ["rule", "papers", "pm kisan", "insurance", "tenant card"] },
  { id: "actions", path: "/app/actions", group: "more", features: ["F10"], keywords: ["approvals", "inbox", "status"] },
  { id: "actionDetail", path: "/app/actions/:id", group: "more", features: ["F10"], parent: "actions", seeded: ["/app/actions/act-urea-rfq", "/app/actions/act-harvest-transport", "/app/actions/act-input-order", "/app/actions/act-expense-record", "/app/actions/act-group-allocation"], keywords: ["approve", "reconcile", "receipt"] },
  { id: "moreSection", path: "/app/more/:section", group: "more", features: [], seeded: ["/app/more/home", "/app/more/notifications", "/app/more/settings", "/app/more/data", "/app/more/help"], keywords: ["all features", "settings", "help", "notifications"] },
  { id: "system", path: "/app/system", group: "more", features: ["F07", "F10"], parent: "today", keywords: ["backend", "api", "health", "consents", "jobs", "vault", "evidence", "sse"] },
  { id: "maps", path: "/app/maps", group: "maps", features: ["MAPS", "F01", "F04", "F08"], keywords: ["map", "boundaries", "layers", "satellite", "3d"] },
] as const satisfies readonly RouteDef[];

export type RouteId = (typeof ROUTES)[number]["id"];

export const ROUTE_BY_ID: Record<RouteId, RouteDef> = Object.fromEntries(ROUTES.map((r) => [r.id, r])) as unknown as Record<RouteId, RouteDef>;

/** Concrete crawlable paths (templates + seeded dynamic routes). */
export const CONCRETE_PATHS: string[] = ROUTES.flatMap((r: RouteDef) => r.seeded ?? [r.path]);

const compiled = ROUTES.map((r) => ({
  def: r as RouteDef,
  re: new RegExp("^" + r.path.replace(/:[a-z]+/gi, "([^/]+)") + "/?$"),
  specificity: r.path.split("/").length * 10 - (r.path.match(/:/g)?.length ?? 0),
})).sort((a, b) => b.specificity - a.specificity);

/** Resolve a pathname to its route definition (static segments beat params: /scenarios/new ≠ /scenarios/:id). */
export function matchRoute(pathname: string): { def: RouteDef; params: string[] } | null {
  for (const c of compiled) {
    const m = c.re.exec(pathname);
    if (m) return { def: c.def, params: m.slice(1) };
  }
  return null;
}

/** Primary navigation: six named destinations + More. Ask KAIROS is a header button that opens the assistant drawer. */
export const PRIMARY_NAV = [
  { group: "today", href: "/app/today", icon: "Sun" },
  { group: "farm", href: "/app/farm", icon: "Sprout" },
  { group: "maps", href: "/app/maps", icon: "Map" },
  { group: "markets", href: "/app/markets", icon: "LineChart" },
  { group: "money", href: "/app/money", icon: "Wallet" },
  { group: "inputs", href: "/app/inputs", icon: "ShoppingBasket" },
  { group: "eye", href: "/app/eye", icon: "ScanEye" },
] as const satisfies readonly { group: NavGroup; href: string; icon: string }[];

/** Section tabs under the page title. The first tab is the section's overview. Detail pages keep breadcrumbs instead. */
export const SECTION_TABS: Partial<Record<NavGroup, readonly RouteId[]>> = {
  farm: ["farm", "fields", "grow", "tasks", "weather", "scenarios"],
  markets: ["markets", "harvest", "supply"],
  money: ["money", "ledger", "cashflow", "attribution", "outcomes"],
  inputs: ["inputs", "check", "quotes", "groups", "documents"],
};

/** Mobile (<768) second row: Today, Farm, Eye (the camera), Maps + More. */
export const COMPACT_NAV_GROUPS: NavGroup[] = ["today", "farm", "eye", "maps"];

/** More panel content (M§2.2 "More menu"). Each item: route id + icon + group label key. */
export const MORE_MENU = {
  quick: [
    { route: "markets", icon: "LineChart" },
    { route: "money", icon: "Wallet" },
    { route: "inputs", icon: "ShoppingBasket" },
    { route: "ask", icon: "MessageCircle" },
  ],
  features: [
    { route: "scenarios", icon: "GitCompareArrows" },
    { route: "check", icon: "ShieldCheck" },
    { route: "groups", icon: "Users" },
    { route: "supply", icon: "Layers" },
    { route: "knowledge", icon: "BookOpen" },
    { route: "schemes", icon: "Landmark" },
    { route: "actions", icon: "ClipboardCheck" },
  ],
  account: [
    { route: "system", icon: "ShieldCheck" },
    { route: "more:notifications", icon: "Bell" },
    { route: "more:settings", icon: "Settings" },
    { route: "more:help", icon: "LifeBuoy" },
    { route: "overview", icon: "Undo2" },
  ],
} as const;

export const FEATURE_ENTRY: Record<Exclude<FeatureId, "MAPS">, RouteId> = {
  F01: "farm", F02: "scenarios", F03: "check", F04: "markets", F05: "groups", F06: "knowledge",
  F07: "money", F08: "supply", F09: "ask", F10: "actions", F11: "schemes",
};

/** Feature grouping for /features and the More directory (Observe / Decide / Act / Verify). */
export const FEATURE_GROUPS: Record<"observe" | "decide" | "act" | "verify", Exclude<FeatureId, "MAPS">[]> = {
  observe: ["F01", "F08", "F06"],
  decide: ["F02", "F04", "F03", "F11"],
  act: ["F09", "F05", "F10"],
  verify: ["F07"],
};

export function hrefFor(id: string): string {
  if (id.startsWith("more:")) return `/app/more/${id.slice(5)}`;
  return ROUTE_BY_ID[id as RouteId]?.path ?? "/app/today";
}
