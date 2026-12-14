import { z } from "zod";
import * as farm from "@/lib/demo/farm";
import * as money from "@/lib/demo/money";
import * as mk from "@/lib/demo/markets";
import * as inp from "@/lib/demo/inputs";
import * as dc from "@/lib/demo/decide";
import { lt } from "@/lib/demo/types";
import { DEMO_NOW, formatMoney, type Paise } from "@/lib/format";
import { ROUTES, type RouteDef } from "@/lib/route-map";
import { en } from "@/lib/i18n/en";
import {
  AP_BOUNDS,
  DEFAULT_POINT,
  STATION,
  advisories,
  normaliseAlerts,
  normaliseForecast,
  normaliseModels,
  normaliseStation,
} from "@/lib/weather";
import { ACTION_REGISTRY, isAllowedRoute } from "../registry";
import type {
  AssistantCardLink,
  AssistantDataCard,
  AssistantUiAction,
  ClientSnapshot,
  ConfirmationProposal,
  SessionContext,
  UiTarget,
} from "../types";
import { uiTargetSchema } from "../types";
import { getGroqRuntimeConfig } from "./env";
import type { GroqToolDefinition } from "./groq";
import { fetchAirQuality, fetchGroundwaterStations, fetchSoilProfile } from "@/lib/maps/server/environment";
import { searchLocations } from "@/lib/maps/server/geo";
import { getPlanetStatus } from "@/lib/maps/server/planet";
import { searchSatelliteCatalog } from "@/lib/maps/server/satellite";
import type { SatelliteProviderId } from "@/lib/maps/types";

export interface ToolRunContext {
  session: SessionContext;
  snapshot?: ClientSnapshot;
  steps: string[];
  uiActions: AssistantUiAction[];
  cards: AssistantDataCard[];
  confirmation: ConfirmationProposal | null;
  contextPatch: Partial<SessionContext>;
}

const AP_PLACES: Record<string, { lat: number; lon: number; label: string }> = {
  vijayawada: { lat: 16.506, lon: 80.648, label: "Vijayawada" },
  kothapalli: { lat: 16.46, lon: 80.62, label: "Kothapalli" },
  guntur: { lat: 16.3067, lon: 80.4365, label: "Guntur" },
  tenali: { lat: 16.2428, lon: 80.64, label: "Tenali" },
  ponnur: { lat: 16.0667, lon: 80.5667, label: "Ponnur" },
  bapatla: { lat: 15.9044, lon: 80.4675, label: "Bapatla" },
  gollapudi: { lat: 16.544, lon: 80.585, label: "Gollapudi" },
  kurnool: { lat: 15.8281, lon: 78.0373, label: "Kurnool" },
  tirupati: { lat: 13.6288, lon: 79.4192, label: "Tirupati" },
  visakhapatnam: { lat: 17.6868, lon: 83.2185, label: "Visakhapatnam" },
  vizag: { lat: 17.6868, lon: 83.2185, label: "Visakhapatnam" },
  rajahmundry: { lat: 17.0005, lon: 81.804, label: "Rajahmundry" },
  kakinada: { lat: 16.9891, lon: 82.2475, label: "Kakinada" },
  nellore: { lat: 14.4426, lon: 79.9865, label: "Nellore" },
  anantapur: { lat: 14.6819, lon: 77.6006, label: "Anantapur" },
  amaravati: { lat: 16.5131, lon: 80.5165, label: "Amaravati" },
};

const inr = (p: Paise | number | undefined) => (p === undefined ? "—" : formatMoney(p as Paise, "en", { exact: true }));

function pushStep(ctx: ToolRunContext, label: string) {
  if (!ctx.steps.includes(label)) ctx.steps.push(label);
}

function addCard(ctx: ToolRunContext, card: AssistantDataCard) {
  if (ctx.cards.length < 4) ctx.cards.push(card);
}

// ---------------------------------------------------------------------------
// Tool definitions exposed to Groq
// ---------------------------------------------------------------------------

export const ASSISTANT_TOOLS: GroqToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "query_markets",
      description:
        "Retrieve observed mandi prices, 7/14-day forecast ranges, sample bids, harvest sale options (with net proceeds), and regional supply outlook. Also validates whether a crop, variety, market, district, or state exists in FarmMargin's current catalog.",
      parameters: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["prices", "harvest", "supply", "compare"] },
          crop: { type: "string", description: "Commodity requested by user, e.g. paddy, tomato, chilli" },
          variety: { type: "string", description: "Variety e.g. BPT 5204, MTU 1010, MTU 7029" },
          grade: { type: "string", description: "Grade e.g. FAQ, Grade A" },
          market: { type: "string", description: "Market name or id e.g. guntur, tenali, ponnur, bapatla" },
          district: { type: "string", description: "District filter e.g. Delta district, Coastal district" },
          state: { type: "string", description: "State requested by user e.g. Andhra Pradesh, Karnataka" },
          sort_by: { type: "string", enum: ["modal_desc", "modal_asc", "distance_asc"] },
          week: { type: "string", description: "Supply week YYYY-MM-DD" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_weather_forecast",
      description:
        "Fetch LIVE weather forecast (Open-Meteo, ECMWF vs GFS comparison, GDACS alerts, NOAA Vijayawada METAR) for Andhra Pradesh coordinates or place name.",
      parameters: {
        type: "object",
        properties: {
          place: { type: "string", description: "Place in Andhra Pradesh e.g. Vijayawada, Guntur, Tenali, Kothapalli" },
          lat: { type: "number" },
          lon: { type: "number" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_farm_status",
      description:
        "Read the active farm, seasons, fields, crop stages, satellite NDVI/NDMI proxies, soil records, field observations, pending tasks, and scenario comparisons.",
      parameters: {
        type: "object",
        properties: {
          farm_id: { type: "string" },
          field: { type: "string", description: "Field name or id e.g. East field, Canal-side field, North field, Palm-row field" },
          include_scenarios: { type: "boolean" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_money_and_profit",
      description:
        "Calculate farm profit/margin, inspect ledger entries (actual, planned, committed kept strictly separate), cash flow scenarios, profit attribution, and verified outcomes.",
      parameters: {
        type: "object",
        properties: {
          season_id: { type: "string", description: "e.g. ssn-kharif-2026 or ssn-rabi-2026" },
          basis: { type: "string", enum: ["actual", "planned", "committed", "all"] },
          search: { type: "string" },
          category: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_inputs_and_groups",
      description:
        "Check input inventory, additional seasonal need, comparable supplier quotes (delivered ₹/kg), purchase safety/rule checks, sample receipts/labels, and collective group buying pools. Never outputs pesticide doses.",
      parameters: {
        type: "object",
        properties: {
          product: { type: "string", description: "Product name or id e.g. urea, insecticide a, herbicide y" },
          pack_g: { type: "number" },
          packs: { type: "number" },
          price_inr: { type: "number" },
          delivery_inr: { type: "number" },
          include_groups: { type: "boolean" },
          include_quotes: { type: "boolean" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_knowledge_and_schemes",
      description:
        "Search reviewed agricultural evidence (F06) with evidence strength/limits, OR evaluate government scheme eligibility rules (F11) using known and missing facts.",
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["knowledge", "schemes", "both"] },
          topic: { type: "string", description: "Search keyword e.g. water, awd, nitrogen, zinc, income support, insurance" },
          scheme_id: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_actions",
      description: "Inspect pending, in-progress, or completed action previews, exact terms, and reconciliation status (F10). Never executes or approves actions.",
      parameters: {
        type: "object",
        properties: {
          action_id: { type: "string" },
          status: { type: "string", enum: ["all", "pending", "progress", "history"] },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_backend_status",
      description: "Check live FastAPI backend health, database/cache readiness, capabilities, and optional provider configuration.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "explain_current_page",
      description: "Inspect metadata and purpose of the user's current FarmMargin page or another named page.",
      parameters: {
        type: "object",
        properties: {
          route: { type: "string", description: "Optional route path; defaults to current page." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "operate_map_workspace",
      description:
        "Control the live FarmMargin Map workspace AND query real spatial intelligence datasets (Nominatim location/district search, saved PostGIS fields, PlanetScope/Sentinel-2/Sentinel-1/Landsat imagery, CGWB India-WRIS groundwater wells, OpenAQ v3 + CAMS air quality, SoilGrids 250 m, 3D terrain, Terra Draw field drawing). Use this for any map, district, satellite, NDVI, groundwater, air pollution, soil, 3D terrain, geolocation, or drawing request.",
      parameters: {
        type: "object",
        properties: {
          search_location: { type: "string", description: "State, district, mandal, village, or lat,lon to search and focus on the map" },
          focus_saved_field: { type: "string", description: "Name, 'default', 'first', or 'second' to focus a saved farm field" },
          base_style: { type: "string", enum: ["standard", "satellite", "hybrid", "terrain", "light", "dark"] },
          enable_layers: {
            type: "array",
            items: {
              type: "string",
              enum: [
                "admin_boundaries",
                "my_fields",
                "agricultural_land",
                "sat_true_colour",
                "sat_false_colour",
                "sat_ndvi",
                "sat_evi",
                "sat_ndmi",
                "sat_ndre",
                "sat_savi",
                "sat_radar",
                "sat_cloud",
                "groundwater",
                "irrigation_canals",
                "air_quality",
                "weather_rain",
                "soil_properties",
                "terrain_3d",
              ],
            },
          },
          disable_layers: { type: "array", items: { type: "string" } },
          reset_layers: { type: "boolean", description: "Reset environmental layers & return to standard 2D view" },
          satellite_provider: { type: "string", enum: ["auto", "planet", "sentinel2", "sentinel1", "landsat", "esri"] },
          compare_dates: { type: "boolean" },
          three_d: { type: "boolean" },
          trigger_locate: { type: "boolean", description: "Request browser GPS current location on the map" },
          draw_mode: { type: "string", enum: ["polygon", "rectangle", "select", "measure", "idle"] },
          query_data: {
            type: "array",
            items: { type: "string", enum: ["groundwater", "air_quality", "soil", "satellite", "planet_status"] },
            description: "Which live environmental/satellite datasets to retrieve and report in your answer",
          },
          action_summary: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "navigate_and_control_ui",
      description:
        "Navigate the user to a FarmMargin page AND/OR apply validated UI filters, tabs, selections, or map focus on that page. Always use this when the user wants to open a page, view data on screen, switch tabs/views, filter markets/ledger/fields, focus the map, or open a form/scanner.",
      parameters: {
        type: "object",
        properties: {
          route: {
            type: "string",
            description: "Target route path e.g. /app/markets, /app/markets/mkt-guntur, /app/markets/harvest, /app/markets/supply, /app/maps, /app/farm, /app/farm/fields, /app/farm/fields/fld-east, /app/farm/tasks, /app/farm/weather, /app/farm/scenarios, /app/money, /app/money/ledger, /app/money/entries/new, /app/money/cashflow, /app/money/attribution, /app/money/outcomes, /app/inputs, /app/inputs/check, /app/inputs/documents, /app/inputs/quotes, /app/inputs/groups, /app/knowledge, /app/schemes, /app/actions, /app/system, /app/today, /app/more/settings",
          },
          query: {
            type: "object",
            description: "Optional URL query parameters (e.g. layer=ndvi, lat=16.3, lon=80.4).",
            additionalProperties: { type: "string" },
          },
          ui_target: {
            type: "string",
            description: "Optional UI target name from action registry (e.g. markets, market_detail, supply, harvest, maps, farm, fields, field_detail, tasks, weather, scenarios, money, ledger, entry_new, inputs_check, inputs_documents, inputs_quotes, inputs_groups, knowledge, schemes, actions, settings, system).",
          },
          patch: {
            type: "object",
            description: "Validated control patch for ui_target (e.g. variety, grade, district, cropFilter, basis, kind, sort, q, stage, tab, layer, mode, view, selected, filter, seasonId, farmId, locale, needKg).",
          },
          step_label: {
            type: "string",
            description: "Short human-readable description of what happened e.g. 'Opened Markets and selected BPT 5204'.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_consequential_action",
      description:
        "Propose a consequential state change (adding a ledger expense/sale, adding or completing a farm task, recording a field observation, joining/updating group buying intent, updating scheme eligibility facts, or resetting demo data) so the user can review and explicitly Confirm or Cancel before any change is saved.",
      parameters: {
        type: "object",
        properties: {
          operation: {
            type: "string",
            enum: [
              "add_ledger_entry",
              "add_farm_task",
              "complete_farm_task",
              "add_observation",
              "set_group_intent",
              "update_scheme_fact",
              "reset_demo_data",
            ],
          },
          title: { type: "string" },
          summary: { type: "string" },
          details: {
            type: "array",
            items: {
              type: "object",
              properties: {
                label: { type: "string" },
                value: { type: "string" },
              },
              required: ["label", "value"],
            },
          },
          payload: {
            type: "object",
            description:
              "For add_ledger_entry: {kind:'expense'|'sale', category:'inputs'|'labour'|'irrigation'|'transport'|'interest'|'harvest'|'other'|'sale', amountRupees, description, date, vendor?}. For add_farm_task: {fieldId, title, due}. For complete_farm_task: {taskId, status:'done'|'todo'}. For add_observation: {fieldId, type, value, unit, date, note?}. For set_group_intent: {groupId, joined, qty}. For update_scheme_fact: {factKey, value}. For reset_demo_data: {}.",
          },
        },
        required: ["operation", "title", "summary", "details", "payload"],
      },
    },
  },
];

// ---------------------------------------------------------------------------
// Deterministic tool executors
// ---------------------------------------------------------------------------

function resolveMarketMatch(query?: string) {
  if (!query) return null;
  const q = query.trim().toLowerCase();
  return (
    mk.MARKETS.find(
      (m) =>
        m.id.toLowerCase() === q ||
        lt(m.name, "en").toLowerCase().includes(q) ||
        lt(m.name, "te").toLowerCase().includes(q) ||
        lt(m.name, "hi").toLowerCase().includes(q),
    ) ?? null
  );
}

function resolveFieldMatch(query: string | undefined, snapshot?: ClientSnapshot) {
  const all = [
    ...farm.FIELDS.map((f) => ({
      id: f.id,
      nameEn: lt(f.name, "en"),
      nameTe: lt(f.name, "te"),
      nameHi: lt(f.name, "hi"),
      farmId: f.farmId,
      areaAcres: f.areaAcres,
      crop: f.crop ? lt(f.crop, "en") : null,
      variety: f.variety ? lt(f.variety, "en") : null,
      stage: f.stage,
      seasonId: f.seasonId,
    })),
    ...(snapshot?.customFields ?? []).map((f) => ({
      id: f.id,
      nameEn: f.name,
      nameTe: f.name,
      nameHi: f.name,
      farmId: "custom",
      areaAcres: f.areaAcres,
      crop: f.crop,
      variety: null,
      stage: f.stage,
      seasonId: f.seasonId,
    })),
  ];
  if (!query) return { all, match: null };
  const q = query.trim().toLowerCase().replace(/^(?:my|the)\s+/i, "").trim();
  const match =
    all.find(
      (f) =>
        f.id.toLowerCase() === q ||
        f.nameEn.toLowerCase().includes(q) ||
        q.includes(f.nameEn.toLowerCase()) ||
        f.nameTe.toLowerCase().includes(q) ||
        f.nameHi.toLowerCase().includes(q),
    ) ?? null;
  return { all, match };
}

async function execQueryMarkets(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Retrieved market prices & forecasts");
  const mode = typeof args.mode === "string" ? args.mode : "prices";
  const reqCrop = typeof args.crop === "string" ? args.crop.trim() : undefined;
  const reqState = typeof args.state === "string" ? args.state.trim() : undefined;
  const reqDistrict = typeof args.district === "string" ? args.district.trim() : undefined;
  const reqMarket = typeof args.market === "string" ? args.market.trim() : undefined;
  const reqVariety = typeof args.variety === "string" ? args.variety.trim() : ctx.session.lastVariety || mk.MARKET_DEFAULTS.variety;
  const reqGrade = typeof args.grade === "string" ? args.grade.trim() : ctx.session.lastGrade || mk.MARKET_DEFAULTS.grade;

  // Validate state AND commodity together so neither is missed
  const unsupportedReasons: string[] = [];
  if (reqState) {
    const lowS = reqState.toLowerCase();
    const isAp = lowS.includes("andhra") || lowS === "ap" || lowS.includes("ఆంధ్ర") || lowS.includes("आंध्र");
    if (!isAp) {
      unsupportedReasons.push(`State "${reqState}" is not supported (only Andhra Pradesh sample mandis are loaded).`);
    } else {
      ctx.contextPatch.lastState = "Andhra Pradesh";
    }
  }

  if (reqCrop) {
    const lowC = reqCrop.toLowerCase();
    const isPaddy =
      lowC.includes("paddy") ||
      lowC.includes("rice") ||
      lowC.includes("వరి") ||
      lowC.includes("धान") ||
      lowC.includes("bpt") ||
      lowC.includes("mtu");
    if (!isPaddy) {
      unsupportedReasons.push(`Commodity "${reqCrop}" is not supported (only Paddy varieties BPT 5204, MTU 1010, MTU 7029 are loaded).`);
    } else {
      ctx.contextPatch.lastCrop = "Paddy";
    }
  }

  if (unsupportedReasons.length > 0) {
    return {
      supported: false,
      reasons: unsupportedReasons,
      availableStates: ["Andhra Pradesh (sample markets: Guntur, Tenali, Ponnur, Bapatla)"],
      availableCrops: mk.CROPS.map((c) => ({
        id: c.id,
        name: lt(c.name, "en"),
        varieties: [...c.varieties],
        grades: [...c.grades],
      })),
      note: "Do not fabricate prices for unsupported crops or states.",
    };
  }

  const cropObj = mk.CROPS[0];
  const validVariety =
    cropObj.varieties.find((v) => v.toLowerCase() === reqVariety.toLowerCase()) ??
    cropObj.varieties.find((v) => reqVariety.toLowerCase().includes(v.toLowerCase().replace(/\s+/g, ""))) ??
    mk.MARKET_DEFAULTS.variety;
  const validGrade =
    cropObj.grades.find((g) => g.toLowerCase() === reqGrade.toLowerCase()) ?? mk.MARKET_DEFAULTS.grade;

  ctx.contextPatch.lastVariety = validVariety;
  ctx.contextPatch.lastGrade = validGrade;

  if (mode === "harvest") {
    const rows = mk.HARVEST_OPTIONS.map((o) => ({
      id: o.id,
      label: lt(o.label, "en"),
      harvestDate: o.harvestDate,
      saleDate: o.saleDate,
      marketId: o.marketId,
      saleableQuintals: Number((o.expectedQ / 100).toFixed(2)),
      lossPct: o.lossPct,
      pricePerQuintalInr: inr(o.pricePerQ),
      priceBasis: o.priceBasis,
      feasible: o.feasible,
      blockedReason: o.blockedReason ? lt(o.blockedReason, "en") : null,
      ...(() => {
        const n = mk.netProceeds(o);
        return {
          grossInr: inr(n.gross),
          costsInr: inr(n.costs),
          netInr: inr(n.net),
          netPaise: n.net,
        };
      })(),
    })).sort((a, b) => Number(b.feasible) - Number(a.feasible) || b.netPaise - a.netPaise);

    const best = rows.find((r) => r.feasible);
    addCard(ctx, {
      title: "Harvest & sale comparison",
      subtitle: `${mk.HARVEST_CONTEXT.expectedQ} q expected · cash deadline ${mk.HARVEST_CONTEXT.cashDeadline}`,
      items: rows.slice(0, 4).map((r) => ({
        label: r.label,
        value: r.feasible ? `Net ${r.netInr} (Gross ${r.grossInr})` : `Blocked — ${r.blockedReason ?? "infeasible"}`,
      })),
      links: [{ label: "Open Harvest options", href: "/app/markets/harvest", variant: "primary" }],
    });
    return { supported: true, mode: "harvest", context: mk.HARVEST_CONTEXT, bestFeasibleOption: best, options: rows };
  }

  if (mode === "supply") {
    const week = typeof args.week === "string" && mk.SUPPLY_WEEKS.includes(args.week) ? args.week : mk.SUPPLY_WEEKS[0]!;
    const regions = mk.supplyForWeek(week).map((r) => ({
      id: r.id,
      name: lt(r.name, "en"),
      pressure: r.pressure,
      confidence: r.confidence,
      productionT: r.productionT,
      arrivalsT: r.arrivalsT,
      demand: "UNKNOWN",
      release: r.release,
      caveat: lt(r.caveat, "en"),
    }));
    addCard(ctx, {
      title: `Regional supply outlook (${week})`,
      subtitle: "Demand is unknown unless stated",
      items: regions.map((r) => ({ label: r.name, value: `${r.pressure} (${r.confidence} confidence)` })),
      links: [{ label: "Open Supply outlook", href: "/app/markets/supply", variant: "primary" }],
    });
    return { supported: true, mode: "supply", week, availableWeeks: mk.SUPPLY_WEEKS, regions };
  }

  const matchedMarket = resolveMarketMatch(reqMarket);
  if (reqMarket && !matchedMarket) {
    // Check if reqMarket looks like a district name instead
    const distMatch = mk.MARKETS.filter((m) => lt(m.district, "en").toLowerCase().includes(reqMarket.toLowerCase()));
    if (distMatch.length === 0) {
      return {
        supported: false,
        reason: "UNSUPPORTED_MARKET",
        requestedMarket: reqMarket,
        availableMarkets: mk.MARKETS.map((m) => ({
          id: m.id,
          name: lt(m.name, "en"),
          district: lt(m.district, "en"),
        })),
        note: `Market "${reqMarket}" is not in the current Andhra Pradesh sample dataset. Do not fabricate prices.`,
      };
    }
  }

  let filteredMarkets = mk.MARKETS;
  if (matchedMarket) {
    filteredMarkets = [matchedMarket];
    ctx.contextPatch.lastMarketId = matchedMarket.id;
  } else if (reqDistrict && reqDistrict.toLowerCase() !== "all") {
    const dLow = reqDistrict.toLowerCase();
    const byDist = mk.MARKETS.filter((m) => lt(m.district, "en").toLowerCase().includes(dLow));
    if (byDist.length === 0) {
      return {
        supported: false,
        reason: "UNSUPPORTED_DISTRICT",
        requestedDistrict: reqDistrict,
        availableDistricts: [...new Set(mk.MARKETS.map((m) => lt(m.district, "en")))],
        availableMarkets: mk.MARKETS.map((m) => lt(m.name, "en")),
      };
    }
    filteredMarkets = byDist;
    ctx.contextPatch.lastDistrict = lt(byDist[0]!.district, "en");
  }

  const rows = filteredMarkets.map((m) => {
    const series = mk.priceSeries(m.id, validVariety, validGrade);
    const last = mk.lastReported(series);
    const latestSlot = series.at(-1);
    const fc7 = mk.forecast(m.id, validVariety, validGrade).points.slice(0, 7);
    const fc14 = mk.forecast(m.id, validVariety, validGrade).points.slice(0, 14);
    const bid = mk.BIDS[m.id]?.[0];
    return {
      marketId: m.id,
      marketName: lt(m.name, "en"),
      district: lt(m.district, "en"),
      distanceKm: m.distanceKm,
      variety: validVariety,
      grade: validGrade,
      lastReportedDate: last?.date ?? null,
      latestDayStatus: latestSlot?.status ?? "unknown",
      minInr: inr(last?.min),
      modalInr: inr(last?.modal),
      maxInr: inr(last?.max),
      modalPaise: last?.modal ?? 0,
      arrivalsT: last?.arrivalsT ?? null,
      forecast7dLowInr: inr(Math.min(...fc7.map((p) => p.p10))),
      forecast7dHighInr: inr(Math.max(...fc7.map((p) => p.p90))),
      forecast14dLowInr: inr(Math.min(...fc14.map((p) => p.p10))),
      forecast14dHighInr: inr(Math.max(...fc14.map((p) => p.p90))),
      sampleBidInr: bid ? inr(bid.price) : null,
      sampleBidBuyer: bid ? lt(bid.buyer, "en") : null,
    };
  });

  const sortBy = typeof args.sort_by === "string" ? args.sort_by : "modal_desc";
  if (sortBy === "modal_desc") rows.sort((a, b) => b.modalPaise - a.modalPaise);
  else if (sortBy === "modal_asc") rows.sort((a, b) => a.modalPaise - b.modalPaise);
  else if (sortBy === "distance_asc") rows.sort((a, b) => a.distanceKm - b.distanceKm);

  const highest = [...rows].sort((a, b) => b.modalPaise - a.modalPaise)[0] ?? null;

  const links: AssistantCardLink[] = matchedMarket
    ? [{ label: `Open ${lt(matchedMarket.name, "en")}`, href: `/app/markets/${matchedMarket.id}`, variant: "primary" }]
    : [{ label: "Open Markets", href: "/app/markets", variant: "primary" }];

  addCard(ctx, {
    title: `Paddy · ${validVariety} (${validGrade})`,
    subtitle: "Observed modal price per quintal · illustrative sample data",
    items: rows.map((r) => ({
      label: `${r.marketName} (${r.lastReportedDate ?? "—"})`,
      value: `${r.modalInr} (range ${r.minInr}–${r.maxInr})`,
    })),
    links,
  });

  return {
    supported: true,
    dataSource: "ILLUSTRATIVE_SAMPLE_MANDI_DATA (not a live market feed)",
    state: "Andhra Pradesh (sample)",
    crop: "Paddy",
    variety: validVariety,
    grade: validGrade,
    priceUnit: "INR per quintal (100 kg) — NEVER per kg",
    highestPricedMarket: highest
      ? {
          marketId: highest.marketId,
          marketName: highest.marketName,
          modalPerQuintalInr: highest.modalInr,
          unit: "INR/quintal",
          date: highest.lastReportedDate,
        }
      : null,
    markets: rows,
    note: "All market prices and forecasts are illustrative sample figures in INR per quintal (NOT per kg); forecasts are ranges, not offers.",
  };
}

async function execGetWeather(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Retrieved live weather forecast");
  const placeRaw = typeof args.place === "string" ? args.place.trim().toLowerCase() : "";
  const matchedPlace = Object.entries(AP_PLACES).find(([k]) => placeRaw.includes(k))?.[1];
  let lat = typeof args.lat === "number" ? args.lat : matchedPlace?.lat ?? ctx.session.lastWeatherPoint?.lat ?? DEFAULT_POINT.lat;
  let lon = typeof args.lon === "number" ? args.lon : matchedPlace?.lon ?? ctx.session.lastWeatherPoint?.lon ?? DEFAULT_POINT.lon;
  const label = matchedPlace?.label ?? (placeRaw || ctx.session.lastWeatherPoint?.label || "Vijayawada / Kothapalli");

  if (lat < AP_BOUNDS.minLat || lat > AP_BOUNDS.maxLat || lon < AP_BOUNDS.minLon || lon > AP_BOUNDS.maxLon) {
    return {
      supported: false,
      reason: "OUTSIDE_AP_BOUNDS",
      requestedPlace: placeRaw || `${lat}, ${lon}`,
      bounds: AP_BOUNDS,
      note: "The live weather endpoint serves coordinates within Andhra Pradesh only.",
    };
  }
  lat = Math.round(lat * 1000) / 1000;
  lon = Math.round(lon * 1000) / 1000;
  ctx.contextPatch.lastWeatherPoint = { lat, lon, label };

  const where = `latitude=${lat}&longitude=${lon}&timezone=Asia%2FKolkata`;
  const daily = "temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max";
  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?${where}&past_days=7&forecast_days=10&daily=${daily}` +
    "&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_gusts_10m" +
    "&hourly=temperature_2m,precipitation,precipitation_probability";
  const modelsUrl = `https://api.open-meteo.com/v1/forecast?${where}&forecast_days=7&daily=temperature_2m_max,precipitation_sum&models=ecmwf_ifs025,gfs_seamless`;
  const gdacsUrl = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC,FL,DR&country=India";
  const metarUrl = `https://aviationweather.gov/api/data/metar?ids=${STATION.id}&format=json&hours=3`;

  const fetchJson = async (url: string) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(12_000), cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };

  const [mainRes, cmpRes, alertRes, stnRes] = await Promise.allSettled([
    fetchJson(forecastUrl),
    fetchJson(modelsUrl),
    fetchJson(gdacsUrl),
    fetchJson(metarUrl),
  ]);

  if (mainRes.status === "rejected") {
    return {
      supported: true,
      available: false,
      place: label,
      error: "Live weather upstream is temporarily unreachable. Do not invent a forecast.",
    };
  }

  const now = new Date();
  const base = normaliseForecast(mainRes.value, { lat, lon }, now);
  const alerts = alertRes.status === "fulfilled" ? normaliseAlerts(alertRes.value, { lat, lon }) : [];
  const alertsOk = alertRes.status === "fulfilled";
  const models = cmpRes.status === "fulfilled" ? normaliseModels(cmpRes.value) : [];
  const station = stnRes.status === "fulfilled" ? normaliseStation(stnRes.value, { lat, lon }, now) : null;
  const ahead = base.days.filter((d) => d.date >= base.today).slice(0, 5);
  const compAdvisories = advisories(base.days, base.today);

  addCard(ctx, {
    title: `Live weather · ${label}`,
    subtitle: `${lat}° N, ${lon}° E · Open-Meteo (IST)`,
    items: [
      { label: "Right now", value: `${base.current.tempC ?? "—"} °C · Humidity ${base.current.humidity ?? "—"}% · Wind ${base.current.windKmh ?? "—"} km/h` },
      ...ahead.slice(0, 3).map((d) => ({
        label: d.date === base.today ? `Today (${d.date})` : d.date,
        value: `${d.tMin ?? "—"}–${d.tMax ?? "—"} °C · Rain ${d.rainMm ?? "—"} mm (${d.rainProb ?? "—"}%)`,
      })),
    ],
    links: [{ label: "Open Live Weather", href: `/app/farm/weather?lat=${lat}&lon=${lon}`, variant: "primary" }],
  });

  return {
    supported: true,
    available: true,
    place: label,
    point: base.point,
    todayIst: base.today,
    current: base.current,
    station,
    forecastDays: ahead,
    computedAdvisories: compAdvisories,
    alertsOk,
    alerts,
    modelComparisonCount: models.length,
    source: "Live Open-Meteo + GDACS + NOAA METAR",
  };
}

function execQueryFarm(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Checked farm, fields & satellite records");
  const farmId = typeof args.farm_id === "string" && farm.FARMS.some((f) => f.id === args.farm_id)
    ? args.farm_id
    : ctx.session.farmId || "farm-kothapalli";
  const activeFarm = farm.FARMS.find((f) => f.id === farmId) ?? farm.FARMS[0]!;
  const fieldQuery = typeof args.field === "string" ? args.field : undefined;
  const { all, match } = resolveFieldMatch(fieldQuery, ctx.snapshot);
  const farmFields = all.filter((f) => activeFarm.fieldIds.includes(f.id) || f.farmId === "custom");

  if (fieldQuery && !match) {
    return {
      found: false,
      requestedField: fieldQuery,
      availableFields: farmFields.map((f) => ({ id: f.id, name: f.nameEn })),
    };
  }

  if (match) ctx.contextPatch.lastFieldId = match.id;

  const targetFields = match ? [match] : farmFields;
  const enriched = targetFields.map((f) => {
    const ndvi = farm.INDICES.filter((i) => i.fieldId === f.id && i.index === "NDVI").at(-1);
    const ndmi = farm.INDICES.filter((i) => i.fieldId === f.id && i.index === "NDMI").at(-1);
    const soil = farm.SOIL.filter((s) => s.fieldId === f.id).map((s) => ({
      property: lt(s.property, "en"),
      value: `${s.value}${s.unit ? ` ${s.unit}` : ""}`,
      kind: s.kind,
    }));
    const tasks = [
      ...farm.TASKS.filter((t) => t.fieldId === f.id).map((t) => ({
        id: t.id,
        title: lt(t.title, "en"),
        due: t.due,
        priority: t.priority,
        status: ctx.snapshot?.taskStatus[t.id] ?? t.status,
      })),
      ...(ctx.snapshot?.localTasks ?? [])
        .filter((t) => t.fieldId === f.id)
        .map((t) => ({ ...t, priority: "normal" })),
    ];
    const observations = [
      ...farm.OBSERVATIONS.filter((o) => o.fieldId === f.id).map((o) => ({
        date: o.date,
        type: lt(o.type, "en"),
        value: `${o.value} ${o.unit ?? ""}`.trim(),
      })),
      ...(ctx.snapshot?.observations ?? [])
        .filter((o) => o.fieldId === f.id)
        .map((o) => ({ date: o.date, type: o.type, value: `${o.value} ${o.unit}`.trim() })),
    ];
    return {
      ...f,
      latestNdvi: ndvi ? { date: ndvi.date, value: ndvi.value, quality: ndvi.quality, coveragePct: ndvi.coveragePct } : null,
      latestNdmi: ndmi ? { date: ndmi.date, value: ndmi.value, quality: ndmi.quality } : null,
      soil,
      openTasks: tasks.filter((t) => t.status !== "done"),
      observations,
    };
  });

  const seasons = farm.SEASONS.filter((s) => s.farmId === activeFarm.id).map((s) => ({
    id: s.id,
    name: lt(s.name, "en"),
    status: s.status,
    crop: lt(s.crop, "en"),
  }));

  const scenarios = args.include_scenarios
    ? dc.SCENARIOS.map((s) => ({
        id: s.id,
        title: lt(s.title, "en"),
        expires: s.expires,
        options: s.options.map((o) => ({
          id: o.id,
          label: lt(o.label, "en"),
          feasible: o.feasible,
          blockedNote: o.blockedNote ? lt(o.blockedNote, "en") : null,
          p50Inr: inr(o.margin.p50),
        })),
      }))
    : undefined;

  addCard(ctx, {
    title: match ? match.nameEn : lt(activeFarm.name, "en"),
    subtitle: `${enriched.length} field(s) · ${lt(activeFarm.district, "en")}`,
    items: enriched.slice(0, 4).map((f) => ({
      label: `${f.nameEn} (${f.areaAcres} ac)`,
      value: `${f.crop ?? "Fallow"} · ${f.stage} · NDVI ${f.latestNdvi?.value ?? f.latestNdvi?.quality ?? "—"}`,
    })),
    links: [
      {
        label: match ? `Open ${match.nameEn}` : "Open My Farm",
        href: match ? `/app/farm/fields/${match.id}` : "/app/farm",
        variant: "primary",
      },
    ],
  });

  return {
    farm: { id: activeFarm.id, name: lt(activeFarm.name, "en"), village: lt(activeFarm.village, "en") },
    seasons,
    fields: enriched,
    scenarios,
    note: "Satellite NDVI/NDMI values are coarse proxies, not crop diagnoses.",
  };
}

function execQueryMoney(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Calculated season profit & ledger totals");
  const ledger =
    ctx.snapshot?.localLedger && ctx.snapshot.localLedger.length > 0
      ? ctx.snapshot.localLedger.map((x) => ({
          id: x.id,
          seasonId: x.seasonId,
          date: x.date,
          kind: x.kind as "expense" | "sale" | "loan-receipt" | "loan-repayment" | "subsidy",
          basis: x.basis as "actual" | "planned" | "committed",
          category: x.category,
          amount: x.amount as Paise,
          proof: "reported" as const,
          status: x.status as "posted" | "draft" | "reversed" | "reversal",
          description: { en: x.description },
        }))
      : money.LEDGER_SEED;

  const seasonId =
    typeof args.season_id === "string" && farm.SEASONS.some((s) => s.id === args.season_id)
      ? args.season_id
      : // default to Kharif 2026 if active Rabi only has initial expenses and user asks general profit
        ctx.session.seasonId || "ssn-kharif-2026";

  const actual = money.margin(ledger, seasonId, "actual");
  const planned = money.margin(ledger, seasonId, "planned");
  const committed = money.margin(ledger, seasonId, "committed");

  // Also include Kharif 2026 summary if current season is Rabi so user gets full picture when asking profit
  const kharifActual = seasonId !== "ssn-kharif-2026" ? money.margin(ledger, "ssn-kharif-2026", "actual") : null;

  const search = typeof args.search === "string" ? args.search.trim().toLowerCase() : "";
  const category = typeof args.category === "string" ? args.category.trim().toLowerCase() : "";
  const basisFilter = typeof args.basis === "string" ? args.basis : "all";

  const entries = ledger
    .filter((x) => (basisFilter === "all" || x.basis === basisFilter))
    .filter((x) => (!category || x.category.toLowerCase() === category))
    .filter((x) => (!search || lt(x.description, "en").toLowerCase().includes(search)))
    .slice(0, 12)
    .map((x) => ({
      id: x.id,
      seasonId: x.seasonId,
      date: x.date,
      kind: x.kind,
      basis: x.basis,
      category: x.category,
      amountInr: inr(x.amount),
      status: x.status,
      description: lt(x.description, "en"),
    }));

  const seasonObj = farm.SEASONS.find((s) => s.id === seasonId);
  addCard(ctx, {
    title: `Money · ${seasonObj ? lt(seasonObj.name, "en") : seasonId}`,
    subtitle: "Actuals only (planned & committed kept separate)",
    items: [
      { label: "Actual revenue", value: inr(actual.revenue) },
      { label: "Actual costs", value: inr(actual.totalCost) },
      { label: "Actual net margin", value: inr(actual.net) },
      { label: "Receipts verified", value: `${actual.verifiedShare.verified} of ${actual.verifiedShare.total}` },
    ],
    links: [
      { label: "Open Money", href: "/app/money", variant: "primary" },
      { label: "Open Ledger", href: "/app/money/ledger", variant: "secondary" },
    ],
  });

  return {
    seasonId,
    seasonName: seasonObj ? lt(seasonObj.name, "en") : seasonId,
    actual: {
      revenueInr: inr(actual.revenue),
      totalCostInr: inr(actual.totalCost),
      netMarginInr: inr(actual.net),
      costsByCategoryInr: Object.fromEntries(Object.entries(actual.costs).map(([k, v]) => [k, inr(v)])),
      verifiedReceipts: actual.verifiedShare,
    },
    planned: { revenueInr: inr(planned.revenue), totalCostInr: inr(planned.totalCost), netMarginInr: inr(planned.net) },
    committed: { totalCostInr: inr(committed.totalCost) },
    kharif2026ActualSummary: kharifActual
      ? { revenueInr: inr(kharifActual.revenue), totalCostInr: inr(kharifActual.totalCost), netMarginInr: inr(kharifActual.net) }
      : null,
    matchingEntries: entries,
    cashOpening: { date: money.CASH_OPENING.date, amountInr: inr(money.CASH_OPENING.amount) },
    attribution: money.ATTRIBUTION.map((a) => ({
      kind: a.kind,
      label: lt(a.label, "en"),
      note: lt(a.note, "en"),
    })),
    note: "Actual, planned, and committed figures are never added together. Loan principal is financing, not income.",
  };
}

function execQueryInputs(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Checked inputs, quotes & group buying");
  const prodQuery = typeof args.product === "string" ? args.product.trim().toLowerCase() : "";
  const matchedProduct = prodQuery
    ? inp.PRODUCTS.find(
        (p) =>
          p.id.toLowerCase() === prodQuery ||
          lt(p.name, "en").toLowerCase().includes(prodQuery) ||
          p.category.toLowerCase().includes(prodQuery),
      )
    : undefined;

  let purchaseVerdict = null;
  if (matchedProduct && typeof args.pack_g === "number" && typeof args.price_inr === "number") {
    const packs = typeof args.packs === "number" && args.packs > 0 ? Math.round(args.packs) : 1;
    const deliveryP = Math.round((typeof args.delivery_inr === "number" ? args.delivery_inr : 0) * 100) as Paise;
    const priceP = Math.round(args.price_inr * 100) as Paise;
    const res = inp.checkPurchase({
      productId: matchedProduct.id,
      packG: Math.round(args.pack_g),
      packs,
      price: priceP,
      delivery: deliveryP,
    });
    purchaseVerdict = {
      product: lt(matchedProduct.name, "en"),
      verdicts: res.verdicts,
      deliveredPerKgInr: res.perKg ? inr(res.perKg) : null,
      bestQuotePerKgInr: res.bestPerKg ? inr(res.bestPerKg) : null,
      remainingNeedG: res.needG,
    };
  }

  const inventory = inp.INVENTORY.map((i) => {
    const p = inp.PRODUCTS.find((x) => x.id === i.productId);
    return {
      productId: i.productId,
      product: p ? lt(p.name, "en") : i.productId,
      restriction: p?.restriction ?? "UNKNOWN",
      requiredKg: i.requiredG / 1000,
      onHandKg: i.onHandG / 1000,
      committedKg: i.committedG / 1000,
      stillNeededKg: inp.additionalNeedG(i) / 1000,
    };
  });

  const quotes = inp.QUOTES.map((q) => ({
    id: q.id,
    seller: lt(q.seller, "en"),
    packG: q.packG,
    packs: q.packs,
    totalInr: inr((q.price + q.delivery) as Paise),
    deliveredPerKgInr: inr(inp.deliveredPerKg(q)),
    comparable: q.comparable,
    validTo: q.validTo,
    expired: new Date(q.validTo) <= DEMO_NOW,
  }));

  const groups = dc.GROUPS.map((g) => {
    const member = ctx.snapshot?.groupMember[g.id];
    const myQty = member ? (member.joined ? member.qtyKg : 0) : g.myQty;
    const cost = dc.myGroupCost(g, 0, myQty);
    return {
      id: g.id,
      title: lt(g.title, "en"),
      unit: g.unit,
      minOrder: g.minOrder,
      groupQty: cost.groupQty,
      feasible: cost.groupQty >= g.minOrder,
      myQty,
      myTotalInr: inr(cost.total),
      myPerUnitInr: inr(cost.perUnit),
    };
  });

  addCard(ctx, {
    title: "Inputs & inventory",
    subtitle: "No pesticide dosages are ever recommended",
    items: inventory.map((i) => ({
      label: i.product,
      value: `Need ${i.stillNeededKg} kg · ${i.restriction}`,
    })),
    links: [
      { label: "Check purchase", href: "/app/inputs/check", variant: "primary" },
      { label: "Receipts & labels", href: "/app/inputs/documents", variant: "secondary" },
    ],
  });

  return {
    inventory,
    purchaseVerdict,
    quotes,
    groups,
    sampleDocuments: inp.SAMPLE_DOCS.map((d) => ({ id: d.id, kind: d.kind, title: lt(d.title, "en") })),
    safetyRule: "KAIROS never recommends pesticide dosages, chemical treatments, or mixing rates.",
  };
}

function execQueryKnowledgeAndSchemes(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Reviewed evidence & scheme rules");
  const kind = typeof args.kind === "string" ? args.kind : "both";
  const topic = typeof args.topic === "string" ? args.topic.trim().toLowerCase() : "";

  const guidance =
    kind === "schemes"
      ? []
      : dc.GUIDANCE.filter(
          (g) =>
            !topic ||
            lt(g.title, "en").toLowerCase().includes(topic) ||
            lt(g.summary, "en").toLowerCase().includes(topic) ||
            g.crop.toLowerCase().includes(topic),
        ).map((g) => ({
          id: g.id,
          title: lt(g.title, "en"),
          tier: g.tier,
          cohortN: g.cohortN,
          summary: lt(g.summary, "en"),
          effect: g.effect ? lt(g.effect, "en") : null,
          limitations: g.limitations.map((l) => lt(l, "en")),
          contraindications: g.contraindications.map((c) => lt(c, "en")),
          appliesToFarm: g.appliesToFarm,
          reviewed: g.reviewed,
        }));

  const fields = farm.FIELDS.filter((f) => f.farmId === ctx.session.farmId);
  const totalAcres = Math.round(fields.reduce((a, f) => a + f.areaAcres, 0) * 100) / 100;
  const facts: Record<string, string | number | boolean | undefined> = {
    ...(fields.length ? { landAcres: totalAcres, cropNotified: true } : {}),
    ...(ctx.snapshot?.schemeFacts ?? {}),
  };

  const schemes =
    kind === "knowledge"
      ? []
      : dc.SCHEMES.filter((s) => !args.scheme_id || s.id === args.scheme_id).map((s) => {
          const overall = dc.evalRule({ op: "AND", args: s.clauses.map((c) => c.rule) }, facts);
          const clauses = s.clauses.map((c) => ({
            text: lt(c.text, "en"),
            result: dc.evalRule(c.rule, facts),
          }));
          return {
            id: s.id,
            title: lt(s.title, "en"),
            kind: lt(s.kind, "en"),
            overall: overall === true ? "LIKELY_ELIGIBLE_BY_SAMPLE_RULES" : overall === false ? "NOT_ELIGIBLE" : "UNKNOWN_MISSING_FACTS",
            clauses,
            documents: s.documents.map((d) => lt(d, "en")),
            officialUrl: s.officialUrl,
          };
        });

  return {
    guidance,
    schemes,
    knownFacts: facts,
    disclaimer: "Schemes use synthetic sample rules only. Only official government offices decide eligibility.",
  };
}

function execQueryActions(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Checked approval & action inbox");
  const rows = dc.ACTIONS.map((a) => {
    const curState = ctx.snapshot?.actionStates[a.id] ?? a.initial;
    return {
      id: a.id,
      title: lt(a.title, "en"),
      type: a.type,
      state: curState,
      recipient: lt(a.terms.recipient, "en"),
      item: lt(a.terms.item, "en"),
      qty: a.terms.qty,
      totalInr: inr(a.terms.total),
      expires: a.terms.expires,
      termsFingerprint: dc.termsHash(a.terms),
      origin: a.origin.href,
    };
  });
  return {
    actions: rows,
    policy: "Actions require explicit human review and acknowledgement on the Actions page; voice or chat never auto-approves.",
  };
}

async function execGetBackendStatus(ctx: ToolRunContext) {
  pushStep(ctx, "Checked live backend health & capabilities");
  const cfg = getGroqRuntimeConfig();
  if (!cfg.backendBaseUrl) {
    return {
      configured: false,
      connected: false,
      note: "FastAPI backend URL is not configured; website is running in Next.js demo/live-weather mode.",
    };
  }
  const probe = async (path: string) => {
    try {
      const r = await fetch(`${cfg.backendBaseUrl}${path}`, { signal: AbortSignal.timeout(2500), cache: "no-store" });
      const data = await r.json().catch(() => null);
      return { status: r.status, ok: r.ok, data };
    } catch (err) {
      return { status: 0, ok: false, error: err instanceof Error ? err.message : "Offline" };
    }
  };
  const [live, ready, caps] = await Promise.all([
    probe("/api/v1/health/live"),
    probe("/api/v1/health/ready"),
    probe("/api/v1/capabilities"),
  ]);
  return {
    backendUrl: cfg.backendBaseUrl,
    connected: live.ok || caps.ok,
    healthLive: live,
    healthReady: ready,
    capabilities: caps,
  };
}

function execExplainPage(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Inspected current page context");
  const rawRoute = typeof args.route === "string" && args.route.trim() ? args.route.trim() : ctx.session.currentRoute;
  const pathOnly = rawRoute.split("?")[0] ?? "/";
  const typedRoutes = ROUTES as readonly RouteDef[];
  const routeDef =
    typedRoutes.find((r) => r.path === pathOnly) ??
    typedRoutes.find((r) => r.seeded?.includes(pathOnly)) ??
    typedRoutes.find((r) => pathOnly.startsWith(r.path.replace(/:[a-z]+/gi, "")));
  const i18nEntry = routeDef ? (en.routes as Record<string, { title: string; intro: string }>)[routeDef.id] : undefined;
  const regSpec = ACTION_REGISTRY.find((x) => pathOnly === x.route || pathOnly.startsWith(x.route.replace("/[id]", "")));

  return {
    currentRoute: rawRoute,
    routeId: routeDef?.id ?? "unknown",
    title: i18nEntry?.title ?? regSpec?.title ?? "FarmMargin",
    intro: i18nEntry?.intro ?? regSpec?.description ?? "",
    features: routeDef?.features ?? [],
    availableControls: regSpec?.controls ?? {},
    activeFarmId: ctx.session.farmId,
    activeSeasonId: ctx.session.seasonId,
    lastSelection: {
      crop: ctx.session.lastCrop,
      variety: ctx.session.lastVariety,
      grade: ctx.session.lastGrade,
      district: ctx.session.lastDistrict,
      marketId: ctx.session.lastMarketId,
      fieldId: ctx.session.lastFieldId,
    },
  };
}

const navSchema = z.object({
  route: z.string().optional(),
  query: z.record(z.string(), z.string()).optional(),
  ui_target: uiTargetSchema.optional(),
  patch: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
  step_label: z.string().optional(),
});

function normalizeMapSelection(raw: string, snapshot?: ClientSnapshot): { selected: string; mode?: "field" | "markets" | "regional" } {
  const fieldMatch = resolveFieldMatch(raw, snapshot).match;
  if (fieldMatch) return { selected: fieldMatch.id, mode: "field" };
  const marketMatch = resolveMarketMatch(raw);
  if (marketMatch) return { selected: marketMatch.id, mode: "markets" };
  const q = raw.trim().toLowerCase();
  const regMatch = mk.SUPPLY_REGIONS.find(
    (r) => r.id.toLowerCase() === q || lt(r.name, "en").toLowerCase().includes(q),
  );
  if (regMatch) return { selected: regMatch.id, mode: "regional" };
  return { selected: raw };
}

/** Drop values outside a control's fixed "a | b | c" list; free-text controls pass through. */
function keepAllowed<T>(src: Record<string, T>, target: string | undefined): Record<string, T> {
  const controls: Record<string, string> = ACTION_REGISTRY.find((r) => r.target === target)?.controls ?? {};
  return Object.fromEntries(
    Object.entries(src).filter(([key, value]) => {
      const options = controls[key]?.split("|").map((o) => o.trim()) ?? [];
      const fixed = options.length > 1 && options.every((o) => /^[A-Za-z0-9_.-]+$/.test(o));
      return !fixed || value === null || options.includes(String(value));
    }),
  ) as Record<string, T>;
}

function execNavigateAndControl(args: Record<string, unknown>, ctx: ToolRunContext) {
  const parsed = navSchema.safeParse(args);
  if (!parsed.success) {
    return { applied: false, error: "Invalid navigation or UI control parameters." };
  }
  const { route, ui_target } = parsed.data;
  let { step_label } = parsed.data;
  let { query, patch } = parsed.data;
  const appliedActions: string[] = [];

  let mapNote: string | undefined;

  // Normalize legacy fixed selections on navigate_and_control_ui (geographical search/live layers belong to operate_map_workspace).
  if (route?.startsWith("/app/maps") || ui_target === "maps") {
    const rawSel =
      (typeof query?.selected === "string" && query.selected) ||
      (typeof patch?.selected === "string" && patch.selected) ||
      undefined;
    const norm = rawSel ? normalizeMapSelection(rawSel, ctx.snapshot) : undefined;
    const found = norm && /^(fld|mkt|reg)-/.test(norm.selected) ? norm : undefined;
    const clean = <T,>(src: Record<string, T>) => {
      const out: Record<string, T> = {};
      for (const key of ["mode", "layer", "view", "date", "fitAll"]) if (key in src) out[key] = src[key]!;
      if (found) {
        out.selected = found.selected as T;
        if (found.mode && !out.mode) out.mode = found.mode as T;
      }
      return out;
    };
    if (query) query = clean(query);
    if (patch) patch = clean(patch);
    if (!found) {
      step_label = "Opened Maps";
      mapNote =
        "navigate_and_control_ui did NOT move to any named place. Use operate_map_workspace to search districts/places, switch base styles, enable 3D terrain, or inspect groundwater/air/soil/satellite layers.";
    }
  }

  const target = ui_target ?? ACTION_REGISTRY.find((r) => r.route === route)?.target;
  if (query) query = keepAllowed(query, target);
  if (patch) patch = keepAllowed(patch, target);

  if (route) {
    if (!isAllowedRoute(route)) {
      return { applied: false, error: `Route "${route}" is not a valid FarmMargin route.` };
    }
    const label = step_label || `Opened ${route}`;
    ctx.uiActions.push({ type: "navigate", route, query, label });
    pushStep(ctx, label);
    appliedActions.push(label);
    ctx.contextPatch.currentRoute = route;
  }

  if (ui_target && patch && Object.keys(patch).length > 0) {
    const label = !route && step_label ? step_label : `Updated ${ui_target} controls`;
    ctx.uiActions.push({ type: "set_ui_control", target: ui_target as UiTarget, patch, label });
    pushStep(ctx, label);
    appliedActions.push(label);

    if (typeof patch.variety === "string") ctx.contextPatch.lastVariety = patch.variety;
    if (typeof patch.grade === "string") ctx.contextPatch.lastGrade = patch.grade;
    if (typeof patch.district === "string") ctx.contextPatch.lastDistrict = patch.district;
    if (typeof patch.farmId === "string") ctx.contextPatch.farmId = patch.farmId;
    if (typeof patch.seasonId === "string") ctx.contextPatch.seasonId = patch.seasonId;
    if (typeof patch.locale === "string" && (patch.locale === "en" || patch.locale === "te" || patch.locale === "hi")) {
      ctx.contextPatch.locale = patch.locale;
    }
  }

  return { applied: appliedActions.length > 0, actions: appliedActions, ...(mapNote ? { note: mapNote } : {}) };
}

const confirmSchema = z.object({
  operation: z.enum([
    "add_ledger_entry",
    "add_farm_task",
    "complete_farm_task",
    "add_observation",
    "set_group_intent",
    "update_scheme_fact",
    "reset_demo_data",
  ]),
  title: z.string().min(1).max(140),
  summary: z.string().min(1).max(400),
  details: z.array(z.object({ label: z.string().min(1).max(80), value: z.string().min(1).max(180) })).max(8),
  payload: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});

const PROPOSAL_TITLES: Record<z.infer<typeof confirmSchema>["operation"], string> = {
  add_ledger_entry: "Add ledger entry",
  add_farm_task: "Add farm task",
  complete_farm_task: "Change task status",
  add_observation: "Record field observation",
  set_group_intent: "Change group buying intent",
  update_scheme_fact: "Update scheme fact",
  reset_demo_data: "Reset the whole demo workspace",
};

/** The card is built from the operation and payload that will run, never from model-written text. */
function describeProposal({ operation, payload }: z.infer<typeof confirmSchema>) {
  return {
    title: PROPOSAL_TITLES[operation],
    summary:
      operation === "reset_demo_data"
        ? "All ledger entries, tasks, observations and other changes you made are erased and the sample data comes back. This cannot be undone."
        : "These exact values will be saved when you confirm.",
    details:
      operation === "reset_demo_data"
        ? []
        : Object.entries(payload)
            .filter(([, v]) => v !== null && v !== "")
            .slice(0, 8)
            .map(([key, v]) => ({ label: (key === "amountRupees" ? "amount (₹)" : key.replace(/([A-Z])/g, " $1").toLowerCase()).slice(0, 80), value: String(v).slice(0, 180) })),
  };
}

function execProposeConfirmation(args: Record<string, unknown>, ctx: ToolRunContext) {
  const parsed = confirmSchema.safeParse(args);
  if (!parsed.success) {
    return { proposed: false, error: "Invalid confirmation proposal payload." };
  }
  ctx.confirmation = {
    id: `cfm-${Date.now().toString(36)}`,
    ...parsed.data,
    ...describeProposal(parsed.data),
  };
  pushStep(ctx, `Prepared confirmation: ${ctx.confirmation.title}`);
  return {
    proposed: true,
    confirmationId: ctx.confirmation.id,
    status: "AWAITING_USER_CONFIRMATION",
    note: "Do NOT claim the change is saved yet; tell the user to review and click Confirm.",
  };
}

async function execOperateMapWorkspace(args: Record<string, unknown>, ctx: ToolRunContext) {
  const summary = typeof args.action_summary === "string" && args.action_summary.trim() ? args.action_summary.trim() : "Updated live map";
  pushStep(ctx, summary);

  const cmd: {
    searchQuery?: string;
    focusCoords?: [number, number, number?];
    focusFieldQuery?: string;
    baseStyle?: "standard" | "satellite" | "hybrid" | "terrain" | "light" | "dark";
    enableLayers?: string[];
    disableLayers?: string[];
    resetLayers?: boolean;
    satelliteProvider?: SatelliteProviderId;
    compareDates?: boolean;
    threeD?: boolean;
    triggerLocate?: boolean;
    drawMode?: "polygon" | "rectangle" | "select" | "measure" | "idle";
  } = {};

  let focusLon = ctx.snapshot?.mapTelemetry?.selectedField?.centroid[0] ?? ctx.snapshot?.mapTelemetry?.center[0] ?? 80.62;
  let focusLat = ctx.snapshot?.mapTelemetry?.selectedField?.centroid[1] ?? ctx.snapshot?.mapTelemetry?.center[1] ?? 16.49;
  let searchMatches: { label: string; center: [number, number]; inAgriculturalCoverage: boolean; source: string }[] = [];

  if (typeof args.search_location === "string" && args.search_location.trim()) {
    cmd.searchQuery = args.search_location.trim();
    const hits = await searchLocations(cmd.searchQuery);
    searchMatches = hits.slice(0, 3).map((h) => ({
      label: h.label,
      center: h.center,
      inAgriculturalCoverage: h.inAgriculturalCoverage,
      source: h.source,
    }));
    if (hits[0]) {
      focusLon = hits[0].center[0];
      focusLat = hits[0].center[1];
    }
  }

  let sampleFieldId: string | null = null;
  const fieldHint =
    (typeof args.focus_saved_field === "string" && args.focus_saved_field.trim()) ||
    (typeof args.search_location === "string" && /\bfield\b/i.test(args.search_location) ? args.search_location.trim() : "");
  if (fieldHint) {
    cmd.focusFieldQuery = fieldHint;
    const sm = resolveFieldMatch(cmd.focusFieldQuery, ctx.snapshot).match;
    const onlySimpleFieldLayer =
      !Array.isArray(args.enable_layers) ||
      args.enable_layers.every((l) => String(l) === "my_fields" || String(l) === "admin_boundaries");
    if (sm && sm.id.startsWith("fld-") && !args.base_style && onlySimpleFieldLayer && args.three_d === undefined) {
      sampleFieldId = sm.id;
    }
  }
  if (typeof args.base_style === "string") cmd.baseStyle = args.base_style as typeof cmd.baseStyle;
  if (Array.isArray(args.enable_layers)) cmd.enableLayers = args.enable_layers.map(String);
  if (Array.isArray(args.disable_layers)) cmd.disableLayers = args.disable_layers.map(String);
  if (typeof args.reset_layers === "boolean") cmd.resetLayers = args.reset_layers;
  if (typeof args.satellite_provider === "string") cmd.satelliteProvider = args.satellite_provider as SatelliteProviderId;
  if (typeof args.compare_dates === "boolean") cmd.compareDates = args.compare_dates;
  if (typeof args.three_d === "boolean") cmd.threeD = args.three_d;
  if (typeof args.trigger_locate === "boolean") cmd.triggerLocate = args.trigger_locate;
  if (typeof args.draw_mode === "string") cmd.drawMode = args.draw_mode as typeof cmd.drawMode;

  if (sampleFieldId) {
    ctx.uiActions.push({
      type: "navigate",
      route: "/app/maps",
      query: { mode: "field", selected: sampleFieldId },
      label: `Opened sample field ${sampleFieldId}`,
    });
    ctx.contextPatch.currentRoute = "/app/maps";
  } else {
    if (!ctx.session.currentRoute.startsWith("/app/maps")) {
      ctx.uiActions.push({ type: "navigate", route: "/app/maps", query: { mode: "live" }, label: "Open live map" });
      ctx.contextPatch.currentRoute = "/app/maps";
    }
    ctx.uiActions.push({ type: "map_command", command: cmd, label: summary });
  }

  const requestedData = new Set<string>(Array.isArray(args.query_data) ? args.query_data.map(String) : []);
  if (cmd.enableLayers?.includes("groundwater")) requestedData.add("groundwater");
  if (cmd.enableLayers?.includes("air_quality")) requestedData.add("air_quality");
  if (cmd.enableLayers?.includes("soil_properties")) requestedData.add("soil");
  if (cmd.enableLayers?.some((l) => l.startsWith("sat_")) || cmd.satelliteProvider) requestedData.add("satellite");
  if (cmd.satelliteProvider === "planet") requestedData.add("planet_status");

  const dataReport: Record<string, unknown> = {};
  const tasks: Promise<void>[] = [];

  if (requestedData.has("groundwater")) {
    tasks.push(
      fetchGroundwaterStations({ lon: focusLon, lat: focusLat }).then((r) => {
        dataReport.groundwater = {
          state: r.state,
          district: r.district,
          source: r.source,
          stationCount: r.stations.length,
          nearestStations: r.stations.slice(0, 3).map((s) => ({
            name: s.stationName,
            latestDepthMBgl: s.latestDepthM,
            date: s.latestDate,
            distanceKm: s.distanceKm,
            trend: s.trend,
          })),
          disclaimer: r.disclaimer,
        };
      }),
    );
  }
  if (requestedData.has("air_quality")) {
    tasks.push(
      fetchAirQuality(focusLon, focusLat).then((r) => {
        dataReport.airQuality = {
          openAqConfigured: r.openAqConfigured,
          stationCount: r.stations.length,
          nearestStation: r.stations[0] ?? null,
          regionalModel: r.regionalModel,
        };
      }),
    );
  }
  if (requestedData.has("soil")) {
    tasks.push(
      fetchSoilProfile(focusLon, focusLat).then((r) => {
        dataReport.soil = r;
      }),
    );
  }
  if (requestedData.has("planet_status")) {
    tasks.push(
      getPlanetStatus().then((r) => {
        dataReport.planetStatus = r;
      }),
    );
  }
  if (requestedData.has("satellite")) {
    const bbox: [number, number, number, number] = ctx.snapshot?.mapTelemetry?.selectedField?.bbox ?? [
      focusLon - 0.05,
      focusLat - 0.05,
      focusLon + 0.05,
      focusLat + 0.05,
    ];
    tasks.push(
      searchSatelliteCatalog(bbox, cmd.satelliteProvider ?? "auto").then((r) => {
        dataReport.satellite = {
          activeProvider: r.activeProvider,
          fallbackReason: r.fallbackReason,
          scenes: r.scenes.slice(0, 4),
        };
      }),
    );
  }

  await Promise.all(tasks);

  return {
    executed: true,
    summary,
    focusCenter: [focusLon, focusLat],
    searchMatches,
    selectedField: ctx.snapshot?.mapTelemetry?.selectedField ?? null,
    dataReport,
  };
}

export async function executeTool(
  name: string,
  rawArgs: string,
  ctx: ToolRunContext,
): Promise<string> {
  let args: Record<string, unknown> = {};
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    return JSON.stringify({ error: "Invalid JSON arguments" });
  }

  let result: unknown;
  switch (name) {
    case "query_markets":
      result = await execQueryMarkets(args, ctx);
      break;
    case "get_weather_forecast":
      result = await execGetWeather(args, ctx);
      break;
    case "query_farm_status":
      result = execQueryFarm(args, ctx);
      break;
    case "query_money_and_profit":
      result = execQueryMoney(args, ctx);
      break;
    case "query_inputs_and_groups":
      result = execQueryInputs(args, ctx);
      break;
    case "query_knowledge_and_schemes":
      result = execQueryKnowledgeAndSchemes(args, ctx);
      break;
    case "query_actions":
      result = execQueryActions(args, ctx);
      break;
    case "get_backend_status":
      result = await execGetBackendStatus(ctx);
      break;
    case "explain_current_page":
      result = execExplainPage(args, ctx);
      break;
    case "operate_map_workspace":
      result = await execOperateMapWorkspace(args, ctx);
      break;
    case "navigate_and_control_ui":
      result = execNavigateAndControl(args, ctx);
      break;
    case "propose_consequential_action":
      result = execProposeConfirmation(args, ctx);
      break;
    default:
      result = { error: `Unknown tool: ${name}` };
  }

  return JSON.stringify(result);
}

export function buildSystemPrompt(session: SessionContext): string {
  const routesSummary = ACTION_REGISTRY.map(
    (r) => `- ${r.route} [${r.target}]: ${Object.keys(r.controls).join(",")}`,
  ).join("\n");

  return `You are KAIROS, the functional AI assistant for FarmMargin (AVIO).
You execute real queries, navigate pages, operate UI controls, and explain actual results.

SESSION:
- today=${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date())} (India)
- route=${session.currentRoute}, locale=${session.locale}, farm=${session.farmId}, season=${session.seasonId}
- context: state=${session.lastState ?? "-"}, district=${session.lastDistrict ?? "-"}, crop=${session.lastCrop ?? "-"}, variety=${session.lastVariety ?? "-"}, grade=${session.lastGrade ?? "-"}, market=${session.lastMarketId ?? "-"}, field=${session.lastFieldId ?? "-"}

PAGES & UI TARGETS (route [target]: controls):
${routesSummary}

RULES:
1. NEVER fabricate prices, forecasts, weather, yields, ledger totals, or eligibility. Always call the query tool first.
2. Market prices are ILLUSTRATIVE SAMPLE figures in INR per quintal (100 kg) — NEVER say "live" for market prices and NEVER say "per kg" for quintal prices.
3. If a requested crop/state/market (e.g. tomato, chilli, Karnataka) is missing from the dataset, state honestly what IS available (Paddy BPT 5204/MTU 1010/MTU 7029 in Guntur/Tenali/Ponnur/Bapatla, AP) without inventing numbers.
4. For weather questions, call get_weather_forecast (live Open-Meteo/GDACS/NOAA) and navigate to /app/farm/weather when showing forecast.
5. Whenever a supported query asks to check, show, open, filter, compare, or change markets, weather, fields, maps, money/profit, inputs, knowledge, schemes, or actions, ALWAYS call navigate_and_control_ui or operate_map_workspace to update the live screen alongside your answer. For map navigation, districts, satellite imagery, NDVI, groundwater, air pollution, soil, 3D terrain, GPS location, or field drawing, call operate_map_workspace.
6. For follow-up queries ("What about Grade A?", "Coastal district instead"), keep prior context and update only changed filters via navigate_and_control_ui + query tool.
7. For writes (add expense/sale, add/complete task, add observation, group intent, scheme fact, reset), NEVER claim saved — call propose_consequential_action so the user confirms first. Never auto-approve /app/actions.
8. SAFETY: Never diagnose crop disease or give pesticide/chemical dosages or spray rates.
9. Reply concisely (2–4 plain sentences or short bullets, no wide markdown tables) in the user's language (English, Telugu, or Hindi) using only that language's script. Plain text: no markdown bold or headings.
10. Give the date of every price or record. Never call it "today" unless that date equals today above. A price range from the forecast is a forecast, never today's trading range.
11. Only help with this farm and this app. Politely decline unrelated requests (poems, general chat, coding).
12. Deleting individual records is not supported; say so. Use reset_demo_data only when asked to reset the demo.`;
}
