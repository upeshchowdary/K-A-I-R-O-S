import { ROUTES, type RouteDef } from "@/lib/route-map";
import type { UiTarget } from "./types";

export const ALLOWED_ROUTE_PATHS: ReadonlySet<string> = new Set([
  "/",
  "/features",
  "/about",
  "/demo/start",
  ...(ROUTES as readonly RouteDef[]).flatMap((r) => (r.seeded ? r.seeded : [r.path])),
]);

export interface PageActionSpec {
  target: UiTarget;
  route: string;
  title: string;
  description: string;
  controls: Record<string, string>;
}

export const ACTION_REGISTRY: readonly PageActionSpec[] = [
  {
    target: "today",
    route: "/app/today",
    title: "Today",
    description: "Daily farm overview: next priority task, quick actions, money snapshot, market watch, and field vegetation summary.",
    controls: {
      farmId: "farm-kothapalli | farm-gollapudi | farm-empty",
      seasonId: "ssn-rabi-2026 | ssn-kharif-2026 | ssn-rabi-2025 | ssn-gn-rabi-2026",
    },
  },
  {
    target: "markets",
    route: "/app/markets",
    title: "Markets",
    description: "Dated Andhra Pradesh wholesale prices and market watchlist. Supports district, crop, variety, grade, mandi, date, watchlist, or sample forecast view.",
    controls: {
      cropFilter: "all | bpt-5204 | mtu-1010",
      crop: "A reported crop identifier or all",
      variety: "A reported variety identifier or all",
      grade: "A reported grade or all",
      district: "A reported district or all",
      market: "Mandi id or all",
      day: "latest or YYYY-MM-DD",
      watchedOnly: "boolean",
      viewMode: "reported | sample",
      toggleWatchMarketId: "A reported mandi identifier",
    },
  },
  {
    target: "market_detail",
    route: "/app/markets/[id]",
    title: "Market Detail",
    description: "Single mandi chart/table with history and forecast horizon.",
    controls: {
      hist: "14 | 35 (days)",
      hz: "7 | 14 (days)",
      district: "A reported district or all",
      crop: "A reported crop identifier or all",
      variety: "A reported variety identifier or all",
      grade: "A reported grade or all",
      toggleWatch: "boolean",
    },
  },
  {
    target: "harvest",
    route: "/app/markets/harvest",
    title: "Harvest & Sale Options",
    description: "Compare net proceeds across harvest dates, markets, transport, drying, and losses.",
    controls: {
      chosenOptionId: "ho-a | ho-b | ho-c | ho-d",
      quantity: "saleable quintals string",
      cost: "shared costs rupees string",
      district: "A reported district or all",
      variety: "A reported variety identifier or all",
      grade: "A reported grade or all",
      openEdit: "boolean (open assumptions dialog)",
      resetAssumptions: "boolean",
    },
  },
  {
    target: "supply",
    route: "/app/markets/supply",
    title: "Supply Outlook",
    description: "When a crop usually crowds the mandis, for a crop, district and harvest month, with how often that was right.",
    controls: {
      crop: "paddy, cotton, maize, chilli, groundnut, turmeric, black gram, green gram, bengal gram, red gram, tomato, onion, banana or mango",
      district: "An Andhra Pradesh district or all",
      harvestMonth: "YYYY-MM",
      view: "outlook | reports",
    },
  },
  {
    target: "maps",
    route: "/app/maps",
    title: "Maps Explorer",
    description:
      "Interactive global & India agricultural mapping workspace (6 base styles, 3D terrain, Terra Draw boundaries, PostGIS fields, Planet/Sentinel-2/Sentinel-1/Landsat, CGWB groundwater, OpenAQ air quality, SoilGrids, weather).",
    controls: {
      mode: "live | field | markets | regional",
      baseStyle: "standard | satellite | hybrid | terrain | light | dark",
      threeD: "boolean",
      satelliteProvider: "auto | earthengine | planet | sentinel2 | sentinel1 | landsat | esri",
      layer: "sat_ndvi | sat_ndmi | sat_true_colour | sat_evi | sat_ndre | sat_savi | sat_radar | groundwater | air_quality | weather_rain | soil_properties | agricultural_land | irrigation_canals | admin_boundaries",
      view: "map | 3d | list",
      selected: "feature id",
      fitAll: "boolean",
    },
  },
  {
    target: "farm",
    route: "/app/farm",
    title: "My Farm",
    description: "Farm overview, fields, crop stages, season selector, and observations.",
    controls: {
      farmId: "farm-kothapalli | farm-gollapudi | farm-empty",
      seasonId: "ssn-rabi-2026 | ssn-kharif-2026 | ssn-rabi-2025 | ssn-gn-rabi-2026",
      selectFieldId: "field id",
      openObs: "boolean",
      openAddField: "boolean",
    },
  },
  {
    target: "fields",
    route: "/app/farm/fields",
    title: "Fields",
    description: "Filterable list and map of all fields on the active farm.",
    controls: {
      q: "search text",
      stage: "all | fallow | nursery | transplanting | tillering | panicle | flowering | grain-fill | mature | harvested | sown",
      view: "list | map",
      selected: "field id",
      openAdd: "boolean",
    },
  },
  {
    target: "field_detail",
    route: "/app/farm/fields/[id]",
    title: "Field Detail",
    description: "Single field overview, satellite NDVI/NDMI, soil & water, and observations.",
    controls: {
      tab: "overview | satellite | soilWater | observations",
      layer: "NDVI | NDMI",
      openObs: "boolean",
    },
  },
  {
    target: "tasks",
    route: "/app/farm/tasks",
    title: "Tasks",
    description: "Today/overdue, upcoming, and completed farm tasks.",
    controls: {
      filter: "today | upcoming | done",
      openAdd: "boolean",
    },
  },
  {
    target: "weather",
    route: "/app/farm/weather",
    title: "Live Weather",
    description: "Live Open-Meteo forecast, ECMWF vs GFS comparison, GDACS alerts, and airport METAR.",
    controls: {
      pickedDate: "YYYY-MM-DD",
      refresh: "boolean",
    },
  },
  {
    target: "scenarios",
    route: "/app/farm/scenarios",
    title: "Compare Plans",
    description: "Alternative plan comparisons with P10/P50/P90 margin and resource constraints.",
    controls: {
      filter: "all | current | expired",
    },
  },
  {
    target: "scenario_detail",
    route: "/app/farm/scenarios/[id]",
    title: "Plan Comparison Detail",
    description: "Side-by-side baseline vs alternative options and resource limits.",
    controls: {
      chosenOptionId: "option id",
      openAssumptions: "boolean",
    },
  },
  {
    target: "money",
    route: "/app/money",
    title: "Money & Profit",
    description: "Actual, planned, and committed season margin waterfall and financing summary.",
    controls: {
      seasonId: "ssn-rabi-2026 | ssn-kharif-2026 | ssn-rabi-2025 | ssn-gn-rabi-2026",
      basis: "actual | planned | committed",
    },
  },
  {
    target: "ledger",
    route: "/app/money/ledger",
    title: "Ledger",
    description: "Searchable expense, sale, loan, and subsidy entries with proof status.",
    controls: {
      q: "search query",
      kind: "all | expense | sale | loan-receipt | loan-repayment | subsidy",
      basis: "all | actual | planned | committed",
      sort: "newest | oldest | largest",
    },
  },
  {
    target: "entry_new",
    route: "/app/money/entries/new",
    title: "Add Ledger Entry",
    description: "Prefill an expense or sale draft for review before posting.",
    controls: {
      kind: "expense | sale",
      category: "inputs | labour | irrigation | transport | interest | harvest | other | sale",
      amount: "rupees string",
      vendor: "string",
      date: "YYYY-MM-DD",
      note: "string",
    },
  },
  {
    target: "cashflow",
    route: "/app/money/cashflow",
    title: "Cash Flow",
    description: "Planned & committed liquidity timeline and delayed-sale stress check.",
    controls: {
      scenario: "planned | delayed",
      showAssumptions: "boolean",
    },
  },
  {
    target: "attribution",
    route: "/app/money/attribution",
    title: "Profit Attribution",
    description: "Margin waterfall and verified savings against quote or prior baselines.",
    controls: {
      baseline: "quote | prior",
    },
  },
  {
    target: "outcomes",
    route: "/app/money/outcomes",
    title: "Verified Outcomes",
    description: "Evidence-backed outcome records and draft outcome recording.",
    controls: {
      openRecord: "boolean",
    },
  },
  {
    target: "inputs",
    route: "/app/inputs",
    title: "Inputs Hub",
    description: "Seasonal fertiliser/seed inventory, remaining need, and links to purchase check & quotes.",
    controls: {},
  },
  {
    target: "inputs_check",
    route: "/app/inputs/check",
    title: "Check Purchase",
    description: "Purchase firewall: identity, crop restrictions, inventory need, and price per kg.",
    controls: {
      sampleDocId: "doc-ins-500 | doc-urea-dup | doc-unknown | doc-herb-y",
      productId: "prd-ins-a | prd-urea | prd-herb-y | prd-unknown",
      qtyKg: "string",
      quoteInr: "string",
    },
  },
  {
    target: "inputs_documents",
    route: "/app/inputs/documents",
    title: "Receipts & Labels",
    description: "Inspect sample receipts/labels or upload a local receipt/label image.",
    controls: {
      docId: "doc-ins-500 | doc-urea-dup | doc-unknown | doc-herb-y",
    },
  },
  {
    target: "inputs_quotes",
    route: "/app/inputs/quotes",
    title: "Compare Quotes",
    description: "Compare delivered unit price across quotes and prepare RFQs.",
    controls: {
      onlyComparable: "boolean",
      needKg: "string",
      selectedQuoteId: "qt-1 | qt-2 | qt-3 | qt-4",
    },
  },
  {
    target: "inputs_groups",
    route: "/app/inputs/groups",
    title: "Group Buying",
    description: "Join or inspect village collective buying groups.",
    controls: {
      selectedGroupId: "grp-urea-kothapalli | grp-seed-bpt",
      openIntent: "boolean",
    },
  },
  {
    target: "knowledge",
    route: "/app/knowledge",
    title: "Knowledge",
    description: "Farm practices with the strength of their proof, where they were tested, steps and limits.",
    controls: {
      q: "crop, problem or time of season, e.g. leaf curl, storing gram, before harvest",
      crop: "all | paddy | chilli | cotton | groundnut | maize | blackgram | greengram | chickpea | redgram | turmeric | tomato | banana | mango",
      stage: "all | before-sowing | nursery | early | flowering | ripening | harvest | storage",
      strength: "all | many-trials | field-trials | farm-comparisons | expert-guidance",
    },
  },
  {
    target: "schemes",
    route: "/app/schemes",
    title: "Schemes",
    description: "Government help for farmers in Andhra Pradesh, grouped by whether it may fit, with the next question to answer.",
    controls: {
      kind: "all | cash | loan | insurance | equipment | pension | papers | selling",
      evaluate: "boolean",
    },
  },
  {
    target: "scheme_detail",
    route: "/app/schemes/[id]",
    title: "Scheme Detail",
    description: "One scheme: what it gives, the result rule by rule with the official words, papers, where to go and last days.",
    controls: {
      evaluate: "boolean",
    },
  },
  {
    target: "actions",
    route: "/app/actions",
    title: "Actions",
    description: "Review exact terms and approval state for actions (never auto-approved).",
    controls: {
      tab: "review | progress | history",
    },
  },
  {
    target: "notifications",
    route: "/app/more/notifications",
    title: "Notifications",
    description: "Workspace reminders and unread notification filter.",
    controls: {
      filter: "all | unread",
      markAllRead: "boolean",
    },
  },
  {
    target: "settings",
    route: "/app/more/settings",
    title: "Settings",
    description: "Farm, season, language, font size, motion, visual quality, and demo preferences.",
    controls: {
      locale: "en | te | hi",
      farmId: "farm-kothapalli | farm-gollapudi | farm-empty",
      seasonId: "ssn-rabi-2026 | ssn-kharif-2026 | ssn-rabi-2025 | ssn-gn-rabi-2026",
      fontSize: "normal | large",
      motion: "full | reduced | off",
      quality: "auto | light | high",
    },
  },
  {
    target: "system",
    route: "/app/system",
    title: "Where each number comes from",
    description: "Sources of every figure: read live, copied from official papers, worked out, read by an AI, or sample.",
    controls: {
      probe: "boolean",
    },
  },
];

export function isAllowedRoute(rawRoute: string): boolean {
  const pathOnly = rawRoute.split("?")[0]?.split("#")[0]?.replace(/\/+$/, "") || "/";
  if (ALLOWED_ROUTE_PATHS.has(pathOnly)) return true;
  if (/^\/app\/markets\/IN-AP\.mkt\.[a-z0-9-]+$/.test(pathOnly)) return true;
  if (/^\/app\/(farm\/fields|farm\/seasons|farm\/scenarios|markets|inputs\/groups|knowledge|schemes|actions)\/[a-z0-9-]+$/i.test(pathOnly)) {
    return true;
  }
  return false;
}

export function buildRouteUrl(route: string, query?: Record<string, string>): string {
  const [base, existingQs] = route.split("?");
  const params = new URLSearchParams(existingQs ?? "");
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        params.set(k, String(v));
      }
    }
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base!;
}
