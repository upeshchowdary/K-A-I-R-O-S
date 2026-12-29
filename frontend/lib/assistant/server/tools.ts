import { z } from "zod";
import { latestMarketReport, readMarketDay } from "@/lib/market-report-server";
import { canonicalDistrict, marketDay } from "@/lib/market-report";
import * as farm from "@/lib/demo/farm";
import * as money from "@/lib/demo/money";
import * as mk from "@/lib/demo/markets";
import * as inp from "@/lib/demo/inputs";
import * as dc from "@/lib/demo/decide";
import { lt } from "@/lib/demo/types";
import { formatMoney, parseRupees, type Paise } from "@/lib/format";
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
import { moneyAheadSaid } from "../day";
import { factKey } from "../key";
import { ACTION_REGISTRY, isAllowedRoute } from "../registry";
import type {
  AssistantCardLink,
  AssistantDataCard,
  AssistantTurnRequest,
  AssistantUiAction,
  CashView,
  ClientSnapshot,
  ConfirmationProposal,
  MemoryCategory,
  MemoryMutation,
  SessionContext,
  UiTarget,
} from "../types";
import { memoryCategorySchema, uiTargetSchema } from "../types";
import { getGroqRuntimeConfig } from "./env";
import type { GroqToolDefinition } from "./groq";
import { isOnMap, layerName } from "@/lib/maps/orders";
import { fetchAirQuality, fetchGroundwaterStations, fetchSoilProfile } from "@/lib/maps/server/environment";
import { searchLocations } from "@/lib/maps/server/geo";
import { getPlanetStatus } from "@/lib/maps/server/planet";
import { searchSatelliteCatalog } from "@/lib/maps/server/satellite";
import type { SatelliteProviderId } from "@/lib/maps/types";
import { CROPS } from "@/lib/grow/crops";
import { knowledgeFacts } from "@/lib/assistant/server/knowledge-facts";
import { schemeFacts } from "./scheme-facts";
import { supplyFacts } from "./supply-facts";
import { outlookFacts, type OutlookFacts } from "./forecast-facts";
import { ready as outlookReady } from "@/lib/forecast/server";
import { GROW_PAGE, besideCrop, cropIn, cropPairSummary, growOverview, growSummaryForField, resolveCrop, todayIST } from "./grow-facts";

export interface ToolRunContext {
  /** what was asked, word for word */
  message?: string;
  session: SessionContext;
  snapshot?: ClientSnapshot;
  memory?: AssistantTurnRequest["memory"];
  steps: string[];
  uiActions: AssistantUiAction[];
  cards: AssistantDataCard[];
  confirmation: ConfirmationProposal | null;
  confirmations?: ConfirmationProposal[];
  memoryMutations?: MemoryMutation[];
  contextPatch: Partial<SessionContext>;
}

const AP_PLACES: Record<string, { lat: number; lon: number; label: string }> = {
  vijayawada: { lat: 16.506, lon: 80.648, label: "Vijayawada" },
  guntur: { lat: 16.3067, lon: 80.4365, label: "Guntur" },
  tenali: { lat: 16.2428, lon: 80.64, label: "Tenali" },
  ponnur: { lat: 16.0667, lon: 80.5667, label: "Ponnur" },
  bapatla: { lat: 15.9044, lon: 80.4675, label: "Bapatla" },
  gollapudi: { lat: 16.544, lon: 80.585, label: "Gollapudi" },
  kurnool: { lat: 15.8281, lon: 78.0373, label: "Kurnool" },
  tirupati: { lat: 13.6288, lon: 79.4192, label: "Tirupati" },
  visakhapatnam: { lat: 17.6868, lon: 83.2185, label: "Visakhapatnam" },
  vizag: { lat: 17.6868, lon: 83.2185, label: "Visakhapatnam" },
  anakapalli: { lat: 17.6913, lon: 83.0039, label: "Anakapalli" },
  anakapally: { lat: 17.6913, lon: 83.0039, label: "Anakapalli" },
  rajahmundry: { lat: 17.0005, lon: 81.804, label: "Rajahmundry" },
  kakinada: { lat: 16.9891, lon: 82.2475, label: "Kakinada" },
  nellore: { lat: 14.4426, lon: 79.9865, label: "Nellore" },
  anantapur: { lat: 14.6819, lon: 77.6006, label: "Anantapur" },
  amaravati: { lat: 16.5131, lon: 80.5165, label: "Amaravati" },
  ongole: { lat: 15.5057, lon: 80.0499, label: "Ongole" },
  eluru: { lat: 16.7107, lon: 81.0952, label: "Eluru" },
  machilipatnam: { lat: 16.1875, lon: 81.1389, label: "Machilipatnam" },
  srikakulam: { lat: 18.2949, lon: 83.8938, label: "Srikakulam" },
  vizianagaram: { lat: 18.1067, lon: 83.3956, label: "Vizianagaram" },
  kadapa: { lat: 14.4673, lon: 78.8242, label: "Kadapa" },
  chittoor: { lat: 13.2172, lon: 79.1003, label: "Chittoor" },
  bhimavaram: { lat: 16.5449, lon: 81.5212, label: "Bhimavaram" },
  tadepalligudem: { lat: 16.8146, lon: 81.5271, label: "Tadepalligudem" },
  gudivada: { lat: 16.4344, lon: 80.9931, label: "Gudivada" },
  amalapuram: { lat: 16.5775, lon: 82.0031, label: "Amalapuram" },
  nandyal: { lat: 15.4786, lon: 78.4836, label: "Nandyal" },
  narasaraopet: { lat: 16.2347, lon: 80.054, label: "Narasaraopet" },
  chirala: { lat: 15.8238, lon: 80.3522, label: "Chirala" },
  madanapalle: { lat: 13.5503, lon: 78.5029, label: "Madanapalle" },
  adoni: { lat: 15.6281, lon: 77.275, label: "Adoni" },
  proddatur: { lat: 14.7502, lon: 78.5481, label: "Proddatur" },
  hindupur: { lat: 13.8281, lon: 77.4914, label: "Hindupur" },
};

const inr = (p: Paise | number | undefined) => (p === undefined ? "—" : formatMoney(p as Paise, "en", { exact: true }));

/** The sample farm was written on this day. On the pages it is always today, and so it is here (grain/app/data.ts). */
const SAMPLE_DAY = "2026-12-06";
const dayMs = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const moved = (iso: string) => new Date(dayMs(iso) + dayMs(todayIST()) - dayMs(SAMPLE_DAY)).toISOString().slice(0, 10);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.slice(0, 10) === v;

function pushStep(ctx: ToolRunContext, label: string) {
  const said = label.slice(0, 110);
  if (!ctx.steps.includes(said)) ctx.steps.push(said);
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
      name: "reported_market_prices",
      description: "Read the same dated Andhra Pradesh wholesale price report as the Market page. Use for current observations and comparisons.",
      parameters: { type: "object", properties: {
        market: { type: "string" }, district: { type: "string" }, crop: { type: "string" },
        variety: { type: "string" }, grade: { type: "string" }, state: { type: "string" },
        day: { type: "string", description: "Only when they ask about a particular day: \"today\", \"yesterday\" or an IST date YYYY-MM-DD within the last 36 days. Omit for the latest report." },
      } },
    },
  },
  {
    type: "function",
    function: {
      name: "price_outlook",
      description: "Where a reported Andhra Pradesh mandi price may go in the next 1 to 14 days: a tested low-to-high range, or why there is none. Use for any question about a future price.",
      parameters: { type: "object", properties: {
        crop: { type: "string", description: "e.g. chilli, paddy, tomato" },
        place: { type: "string", description: "Mandi or district, e.g. Guntur" },
        variety: { type: "string" }, grade: { type: "string" },
      }, required: ["crop"] },
    },
  },
  {
    type: "function",
    function: {
      name: "supply_outlook",
      description: "Will too much of a crop reach the mandis at harvest (oversupply, glut, crowded market)? What past years show for that crop and harvest month, how often it was right, and safe steps. Not a price forecast.",
      parameters: { type: "object", properties: {
        crop: { type: "string", description: "e.g. chilli, paddy, tomato, red gram" },
        district: { type: "string", description: "e.g. Guntur" },
        harvest_month: { type: "string", description: "Month of harvest or sale, YYYY-MM or a name such as February" },
      }, required: ["crop"] },
    },
  },
  {
    type: "function",
    function: {
      name: "query_markets",
      description:
        "Only for explicitly requested illustrative demo scenarios. Returns synthetic prices, forecasts, bids and harvest scenarios.",
      parameters: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["prices", "harvest", "compare"] },
          crop: { type: "string", description: "Commodity requested by user, e.g. paddy, tomato, chilli" },
          variety: { type: "string", description: "Variety e.g. BPT 5204, MTU 1010, MTU 7029" },
          grade: { type: "string", description: "Grade e.g. FAQ, Grade A" },
          market: { type: "string", description: "Market name or id e.g. guntur, tenali, ponnur, bapatla" },
          district: { type: "string", description: "District filter e.g. Delta district, Coastal district" },
          state: { type: "string", description: "State requested by user e.g. Andhra Pradesh, Karnataka" },
          sort_by: { type: "string", enum: ["modal_desc", "modal_asc", "distance_asc"] },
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
        "Read the active farm, seasons, fields, crop stages, satellite NDVI/NDMI proxies, soil records, field observations, tasks (open or completed), season notes, and scenario comparisons.",
      parameters: {
        type: "object",
        properties: {
          farm_id: { type: "string" },
          field: { type: "string", description: "Field name or id e.g. East field, Canal-side field, North field, Palm-row field" },
          task_status: { type: "string", enum: ["todo", "done", "all"] },
          include_scenarios: { type: "boolean" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "grow_suggestions",
      description:
        "Suggest what to plant in an empty field, what to grow beside the crop already in a field (intercrops, relay, border and trap crops), and proven systems from India and abroad (fish or ducks in paddy, azolla, AWD, drip) checked against that field, with timing, reasons, evidence and what does not fit. Also reads the crop against its biology and the district's 30-year climate: cropNow (day, stage, next critical period, water still needed) and, per planting plan, irrigation mm in a normal and a dry year, how much rain covers, and daytime highs at flowering against the crop's heat limit. Omit field for a one-line overview of every field.",
      parameters: {
        type: "object",
        properties: {
          field: { type: "string", description: "Field name or id e.g. Canal-side field, East field, North field, Palm-row field" },
          about: { type: "string", description: "The crop to grow something beside (maize, paddy), or the practice asked about: fish, ducks, azolla, AWD, bees, drip" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "crop_pair_check",
      description: "Check whether two crops grow well together in one field (intercrop pair), with reasons and any tested system that joins them.",
      parameters: {
        type: "object",
        properties: {
          crop_a: { type: "string", description: "Crop name or id e.g. maize, black gram, paddy, red gram, groundnut" },
          crop_b: { type: "string" },
        },
        required: ["crop_a", "crop_b"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_money_and_profit",
      description:
        "Calculate farm profit/margin, compare two seasons, inspect ledger entries (actual, planned, committed kept strictly separate), check cash flow balance/breach scenarios, profit attribution, and verified outcomes.",
      parameters: {
        type: "object",
        properties: {
          season_id: { type: "string", description: "e.g. ssn-kharif-2026 or ssn-rabi-2026" },
          compare_season_id: { type: "string", description: "Optional second season id to compare side by side" },
          basis: { type: "string", enum: ["actual", "planned", "committed", "all"] },
          search: { type: "string" },
          category: { type: "string" },
          include_cashflow: { type: "boolean", description: "Include planned & delayed-sale cash balance projection" },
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
        "Farm practices (F06): does it work, how strong is the proof, where it was tested, steps, limits and sources (paddy, chilli, cotton, groundnut, maize, pulses, turmeric, tomato, banana, mango, soil, storage, spraying safely; never pesticide names or amounts), OR real government schemes for Andhra Pradesh farmers (F11): what they give, the result of the rules for this farmer, papers, where to go, and what is not known.",
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["knowledge", "schemes", "both"] },
          topic: { type: "string", description: "In English. For practices: the crop and the problem or time of season, e.g. chilli leaf curl, storing gram, paddy zinc, before harvest. For schemes: pm kisan, crop insurance, tenant card, loan, pension, drip, tractor" },
          practice_id: { type: "string", description: "One practice id from an earlier result or the open page, e.g. kn-awd-irrigation" },
          scheme_id: { type: "string", description: "One scheme id from an earlier result, e.g. pm-kisan, crop-insurance, cultivator-card, kisan-credit-card" },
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
      description: "Inspect metadata and purpose of the user's current KAIROS page or another named page.",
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
        "Move the map AND read measured land data. The map shows: the latest satellite picture with its day (sat_true_colour), a sharper older photo, crops (greenness), water and canals, roads, the land in 3D, any place, where the farmer stands, and fields the farmer has marked on it. It does NOT draw groundwater, air quality, soil, rain or radar: for those ask query_data and answer in words. Use this for any map, district, satellite, NDVI, groundwater, air pollution, soil, 3D, location or field marking request.",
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
                "sat_true_colour",
                "sat_ndvi",
                "surface_water",
                "irrigation_canals",
                "terrain_3d",
                "roads",
                // not drawn here, but people ask for them: without the names the service refuses the whole question
                "groundwater",
                "air_quality",
                "soil_properties",
                "weather_rain",
                "sat_radar",
                "buildings",
                "my_fields",
                "admin_boundaries",
              ],
            },
          },
          disable_layers: { type: "array", items: { type: "string" } },
          reset_layers: { type: "boolean", description: "Reset environmental layers & return to standard 2D view" },
          satellite_provider: { type: "string", enum: ["auto", "earthengine", "planet", "sentinel2", "sentinel1", "landsat", "esri"] },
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
        "Navigate the user to a KAIROS page AND/OR apply validated UI filters, tabs, selections, or map focus on that page. Always use this when the user wants to open a page, view data on screen, switch tabs/views, filter markets/ledger/fields, change settings, focus the map, or open a form/scanner.",
      parameters: {
        type: "object",
        properties: {
          route: {
            type: "string",
            description: "Target route path e.g. /app/today, /app/markets, /app/markets/mkt-guntur, /app/markets/harvest, /app/markets/supply, /app/maps, /app/farm, /app/farm/fields, /app/farm/fields/fld-east, /app/farm/grow, /app/farm/tasks, /app/farm/weather, /app/farm/scenarios, /app/farm/scenarios/scn-dsr-vs-transplant, /app/money, /app/money/ledger, /app/money/entries/new, /app/money/cashflow, /app/money/attribution, /app/money/outcomes, /app/inputs, /app/inputs/check, /app/inputs/documents, /app/inputs/quotes, /app/inputs/groups, /app/knowledge, /app/schemes, /app/actions, /app/system, /app/more/notifications, /app/more/settings",
          },
          query: {
            type: "object",
            description: "Optional URL query parameters (e.g. layer=ndvi, lat=16.3, lon=80.4).",
            additionalProperties: { type: "string" },
          },
          ui_target: {
            type: "string",
            description: "Optional UI target name from action registry (e.g. today, markets, market_detail, supply, harvest, maps, farm, fields, field_detail, tasks, weather, scenarios, scenario_detail, money, ledger, entry_new, cashflow, attribution, outcomes, inputs, inputs_check, inputs_documents, inputs_quotes, inputs_groups, knowledge, schemes, scheme_detail, actions, notifications, settings, system).",
          },
          patch: {
            type: "object",
            description: "Validated control patch for ui_target (e.g. variety, grade, district, crop, cropFilter, market, day, watchedOnly, viewMode, basis, kind, sort, q, stage, tab, layer, mode, view, selected, filter, seasonId, farmId, locale, needKg, baseline, scenario, chosenOptionId).",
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
        "Propose one or more consequential state changes (adding/reversing a ledger entry, adding/completing a farm task, recording a field observation, creating a local field draft, joining/updating group buying intent, updating scheme facts, or resetting demo data) so the user can review and Confirm before saving. For multiple writes in one command, pass an `actions` array or call this tool once per write.",
      parameters: {
        type: "object",
        properties: {
          operation: {
            type: "string",
            enum: [
              "add_ledger_entry",
              "reverse_ledger_entry",
              "add_farm_task",
              "complete_farm_task",
              "add_observation",
              "create_field_draft",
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
              "For add_ledger_entry: {kind:'expense'|'sale', category:'inputs'|'labour'|'irrigation'|'transport'|'interest'|'harvest'|'other'|'sale', amountRupees, description, date, vendor?}. For reverse_ledger_entry: {entryId, reason?}. For add_farm_task: {fieldId, title, due}. For complete_farm_task: {taskId, status:'done'|'todo'}. For add_observation: {fieldId, type, value, unit, date, note?}. For create_field_draft: {name, areaAcres, crop?, stage?, irrigation?, soilType?, seasonId?}. For set_group_intent: {groupId, joined, qty}. For update_scheme_fact: {factKey, value} with the factKey from a scheme result's stillToAsk; never for tax, government job, pension or caste. For reset_demo_data: {}.",
          },
          actions: {
            type: "array",
            description: "Optional batch of {operation, payload} items when proposing multiple writes in one turn.",
            items: {
              type: "object",
              properties: {
                operation: {
                  type: "string",
                  enum: [
                    "add_ledger_entry",
                    "reverse_ledger_entry",
                    "add_farm_task",
                    "complete_farm_task",
                    "add_observation",
                    "create_field_draft",
                    "set_group_intent",
                    "update_scheme_fact",
                    "reset_demo_data",
                  ],
                },
                payload: { type: "object" },
              },
              required: ["operation", "payload"],
            },
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "manage_memory",
      description:
        "Save, update, forget, or recall persistent long-term farm & user memory (preferences, buyer/vendor contacts, farm facts, goals, or key decisions) across conversations and reloads.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["save", "forget", "list"] },
          key: { type: "string", description: "Short snake_case memory key e.g. preferred_variety, target_urea_budget, primary_buyer" },
          category: { type: "string", enum: ["preference", "farm_fact", "goal", "contact", "decision"] },
          text: { type: "string", description: "Concise fact to remember (max 240 chars)" },
        },
        required: ["action"],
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
    ...(snapshot?.own ? [] : farm.FIELDS).map((f) => ({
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
  const names = (f: (typeof all)[number]) => [f.nameEn, f.nameTe, f.nameHi].map((x) => x.trim().toLowerCase()).filter(Boolean);
  const exact = all.find((f) => f.id.toLowerCase() === q || names(f).includes(q));
  if (exact) return { all, match: exact };
  // "my field" says nothing about which one, unless there is only one
  const words = (x: string) => x.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w && !/^(?:field|fields|plot|farm|land|default|first|పొలం|పొలంలో|खेत)$/u.test(w));
  const said = words(q), within = (few: string[], many: string[]) => few.length > 0 && few.every((w) => many.some((m) => m === w || (w.length > 3 && (m.startsWith(w) || (m.length > 3 && w.startsWith(m))))));
  if (!said.length) return { all, match: all.length === 1 ? all[0]! : null };
  const near = all.filter((f) => names(f).some((n) => within(said, words(n)) || within(words(n), said)));
  return { all, match: near.length === 1 ? near[0]! : null };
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

  if (mode === "harvest" && ctx.snapshot?.own) return { supported: false, mode: "harvest", note: "This is the farmer's own farm. No harvest, offers or lorry prices are known for it. Ask how many bags there are, or open /app/markets/harvest where they write their own costs. Invent nothing." };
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
  const placeSaid = typeof args.place === "string" ? args.place.trim().toLowerCase().slice(0, 80) : "";
  // "Andhra Pradesh" or "my village" is no place to ask the weather for: a search for it finds any hamlet
  const placeRaw = /^(?:(?:in|at|near|the|my|our|your|this|current|home|own|whole)\s+)*(?:andhra(?: pradesh)?|ap|india|here|farm|farms|fields?|village|town|place|area|location|home|house|state|district|mandal|plot)?(?:,?\s*(?:andhra pradesh|india))*$/.test(placeSaid) ? "" : placeSaid;
  const matchedPlace = Object.entries(AP_PLACES).find(([k]) => new RegExp(`\\b${k}\\b`).test(placeRaw))?.[1];
  let lat = typeof args.lat === "number" ? args.lat : matchedPlace?.lat;
  let lon = typeof args.lon === "number" ? args.lon : matchedPlace?.lon;
  let label = matchedPlace?.label, nearest: string | undefined;

  if (lat === undefined || lon === undefined) {
    if (placeRaw) {
      try {
        const hits = await searchLocations(`${placeRaw}, Andhra Pradesh`);
        // the search always finds something: only a place that begins like the one asked for is that place
        const starts = placeRaw.split(/[^\p{L}\p{M}]+/u).filter((w) => w.length > 2 && !/^(?:near|the|village|mandal|district|town|andhra|pradesh)$/.test(w)).map((w) => w.slice(0, 3)), latin = /[a-z]/.test(placeRaw);
        const hit = hits.find((h) => !latin || h.label.toLowerCase().split(/[^\p{L}\p{M}]+/u).some((w) => starts.some((x) => w.startsWith(x))));
        if (hit) {
          lon = hit.center[0];
          lat = hit.center[1];
          label = hit.label.split(",")[0]?.trim() || placeRaw;
        }
      } catch {
        // Fallback below if geocoding is unavailable
      }
    }
    if ((lat === undefined || lon === undefined) && placeRaw) return { supported: true, available: false, mustSay: `No place called "${placeRaw}" was found in Andhra Pradesh, so there is no forecast. Say so and ask which town or mandal.` };
    // no place said: the one spoken of before, then the farmer's own fields as on the pages, then the town the pages start from
    const last = ctx.session.lastWeatherPoint, home = ctx.snapshot?.here;
    if (lat === undefined || lon === undefined) {
      ({ lat, lon } = last ?? home ?? DEFAULT_POINT);
      label = last?.label ?? (home ? home.name ?? "your fields" : "Vijayawada");
      if (!last && !home && ctx.snapshot?.own) nearest = "They have not marked a field yet, so this is for Vijayawada. Say that, and ask for their town or mandal.";
    }
  }
  label = label ?? (placeRaw || "Vijayawada");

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
  const ahead = base.days.filter((d) => d.date >= base.today).slice(0, 7);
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
    ...(nearest ? { note: nearest } : {}),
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
  const own = !!ctx.snapshot?.own, today = todayIST();
  // on their own farm no other farm is ever read, whatever id the model writes
  const farmId = own ? "farm-empty" : typeof args.farm_id === "string" && farm.FARMS.some((f) => f.id === args.farm_id) ? args.farm_id : ctx.session.farmId;
  const activeFarm = farm.FARMS.find((f) => f.id === farmId) ?? farm.FARMS[own ? 2 : 0]!;
  const fieldQuery = typeof args.field === "string" ? args.field : undefined;
  const { all, match } = resolveFieldMatch(fieldQuery, ctx.snapshot);
  const farmFields = all.filter((f) => activeFarm.fieldIds.includes(f.id) || f.farmId === "custom");

  if (own && !farmFields.length) return { ownFarm: true, fields: [], note: "They have not marked or added a field yet. Say so and offer to open /app/maps, where they can mark one. Invent nothing." };
  if (fieldQuery && !match && farmFields.length > 1) {
    return {
      found: false,
      requestedField: fieldQuery,
      availableFields: farmFields.slice(0, 25).map((f) => ({ id: f.id, name: f.nameEn })),
      note: "Ask which of these fields they mean.",
    };
  }

  if (match) ctx.contextPatch.lastFieldId = match.id;

  const taskStatusFilter = args.task_status === "done" || args.task_status === "all" ? args.task_status : "todo";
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
        due: ctx.snapshot?.movedJobs?.[t.id] ?? moved(t.due),
        priority: t.priority,
        status: ctx.snapshot?.taskStatus[t.id] ?? t.status,
      })),
      ...(ctx.snapshot?.localTasks ?? [])
        .filter((t) => t.fieldId === f.id)
        .map((t) => ({ ...t, priority: "normal" })),
    ];
    const observations = [
      // a corrected reading steps aside for its correction, as on the field's page
      ...farm.OBSERVATIONS.filter((o) => o.fieldId === f.id && !farm.OBSERVATIONS.some((x) => x.correctionOf === o.id)).map((o) => ({
        date: moved(o.date),
        type: lt(o.type, "en"),
        value: `${o.value} ${o.unit ?? ""}`.trim(),
      })),
      ...(ctx.snapshot?.observations ?? [])
        .filter((o) => o.fieldId === f.id)
        .map((o) => ({ date: o.date, type: o.type.slice(0, 160), value: `${o.value} ${o.unit}`.trim() })),
    ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, match ? 8 : 3);
    return {
      ...f,
      latestNdvi: ndvi ? { date: moved(ndvi.date), value: ndvi.value, quality: ndvi.quality, coveragePct: ndvi.coveragePct } : null,
      latestNdmi: ndmi ? { date: moved(ndmi.date), value: ndmi.value, quality: ndmi.quality } : null,
      soil,
      openTasks: taskStatusFilter === "done" ? [] : tasks.filter((t) => t.status !== "done").sort((a, b) => a.due.localeCompare(b.due)).slice(0, match ? 12 : 5).map((t) => ({ ...t, ...(t.due < today ? { late: true } : {}) })),
      ...(taskStatusFilter !== "todo" ? { completedTasks: tasks.filter((t) => t.status === "done").slice(-8) } : {}),
      observations,
    };
  });

  const seasons = farm.SEASONS.filter((s) => s.farmId === activeFarm.id).map((s) => ({
    id: s.id,
    name: lt(s.name, "en"),
    status: s.status,
    crop: lt(s.crop, "en"),
    note: ctx.snapshot?.seasonNotes?.[s.id] ?? null,
  }));

  const scenarios = args.include_scenarios && !own
    ? dc.SCENARIOS.map((s) => ({
        id: s.id,
        title: lt(s.title, "en"),
        expires: moved(s.expires),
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
    subtitle: `${enriched.length} field(s) · ${own ? "Your own farm" : "Sample farm"}`,
    items: enriched.slice(0, 4).map((f) => ({
      label: `${f.nameEn} (${f.areaAcres} ac)`,
      value: [f.crop ?? (f.stage === "not recorded" ? "Crop not recorded" : "No crop now"), f.crop ? f.stage : "", f.latestNdvi ? `NDVI ${f.latestNdvi.value ?? f.latestNdvi.quality}` : ""].filter(Boolean).join(" · "),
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
    today,
    farm: own ? { ownFarm: true } : { sampleFarm: true, id: activeFarm.id, name: lt(activeFarm.name, "en"), village: lt(activeFarm.village, "en") },
    seasons,
    fields: enriched,
    scenarios,
    note: "Satellite NDVI/NDMI values are coarse proxies, not crop diagnoses.",
  };
}

function execGrowSuggestions(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Checked what this field can grow");
  const today = todayIST();
  const activeFarm = farm.FARMS.find((f) => f.id === ctx.session.farmId) ?? farm.FARMS[0]!;
  const fieldQuery = typeof args.field === "string" && args.field.trim() ? args.field.trim() : undefined;
  const about = typeof args.about === "string" && args.about.trim() ? args.about.trim().slice(0, 60) : undefined;
  const { all, match } = resolveFieldMatch(fieldQuery, ctx.snapshot);
  const sampleIds = new Set(farm.FIELDS.map((f) => f.id));

  if (fieldQuery && !match) {
    return {
      found: false,
      requestedField: fieldQuery,
      availableFields: all.filter((f) => ctx.snapshot?.own || sampleIds.has(f.id)).map((f) => ({ id: f.id, name: f.nameEn })),
      page: GROW_PAGE,
    };
  }
  if (match && !sampleIds.has(match.id)) {
    return {
      found: true,
      supported: false,
      field: match.nameEn,
      reason: "The Grow more page works this field out from its soil, water and crop. That is not done here in the chat: say so, offer to open the page, and name no crop of your own.",
      page: GROW_PAGE,
    };
  }

  const link: AssistantCardLink = { label: "Open Grow", href: GROW_PAGE, variant: "primary" };
  if (!match && ctx.snapshot?.own) {
    const crop = about ? cropIn(about) : null;
    return { today, ownFarm: true, ...(crop ? { beside: besideCrop(crop) } : {}), page: GROW_PAGE, note: "What fits their own fields stands on the Grow more page: offer to open it. Name only crops and systems from this result." };
  }
  if (!match) {
    const overview = growOverview(activeFarm.fieldIds, today);
    addCard(ctx, {
      title: "Grow more",
      subtitle: `${overview.length} field(s) · ${today}`,
      items: overview.slice(0, 4).map((o) => ({ label: o.name, value: o.topNow ?? o.topPlant ?? o.nextPlan ?? "Nothing new fits now" })),
      links: [link],
    });
    const crop = about ? cropIn(about) : null;
    return { today, ...(crop ? { beside: besideCrop(crop) } : {}), farm: lt(activeFarm.name, "en"), fields: overview, page: GROW_PAGE, note: "Name only crops and systems from this result. Name a field for its full suggestions." };
  }

  ctx.contextPatch.lastFieldId = match.id;
  const summary = growSummaryForField(match.id, today, about)!;
  addCard(ctx, {
    title: `Grow more: ${match.nameEn}`,
    subtitle: `${summary.field.crop ?? "Empty field"} · ${today}`,
    items: [
      ...summary.now.map((s) => ({ label: s.title, value: s.when })),
      ...summary.plantPlans.map((p) => ({ label: `Plant ${p.crop}`, value: p.testedPartner ? `with ${p.testedPartner}` : p.sowWindow })),
      ...summary.planAhead.map((s) => ({ label: s.title, value: s.when })),
    ].slice(0, 4),
    links: [link],
  });
  return { today, ...summary };
}

function execCropPairCheck(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Checked the crop pair");
  const a = resolveCrop(args.crop_a);
  const b = resolveCrop(args.crop_b);
  if (!a || !b) {
    return {
      found: false,
      unknownCrops: [!a ? String(args.crop_a ?? "") : null, !b ? String(args.crop_b ?? "") : null].filter((x) => x !== null),
      knownCrops: Object.keys(CROPS),
    };
  }
  const out = cropPairSummary(a, b);
  addCard(ctx, {
    title: `${out.a} + ${out.b}`,
    subtitle: `Pair check: ${out.verdict}`,
    items: out.reasons.slice(0, 3).map((r) => ({ label: r.tone === "plus" ? "For" : r.tone === "stop" ? "Stop" : "Against", value: r.text })),
    links: [{ label: "Open Grow", href: GROW_PAGE, variant: "primary" }],
  });
  return out;
}

/** The two seasons of the money book, as on the Money page. */
const BOOK: Record<string, string> = { "ssn-kharif-2026": "Kharif 2026", "ssn-rabi-2026": "Rabi 2026–27" };

function execQueryMoney(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Counted the money book");
  const own = !!ctx.snapshot?.own;
  const ledger =
    ctx.snapshot?.localLedger && (own || ctx.snapshot.localLedger.length > 0)
      ? ctx.snapshot.localLedger.map((x) => ({
          id: x.id,
          seasonId: x.seasonId,
          date: x.date,
          kind: x.kind as "expense" | "sale" | "loan-receipt" | "loan-repayment" | "subsidy",
          basis: x.basis as "actual" | "planned" | "committed",
          category: x.category,
          amount: x.amount as Paise,
          proof: (x.proof === "verified-receipt" ? "verified-receipt" : "reported") as "verified-receipt" | "reported",
          status: x.status as "posted" | "draft" | "reversed" | "reversal",
          description: { en: x.description },
        }))
      : own ? [] : money.LEDGER_SEED.map((x) => ({ ...x, date: moved(x.date) }));

  // their own farm's season has a name of its own; in the book it is simply this Rabi
  const named = (v: unknown) => { const id = v === "ssn-own-rabi-2026" ? "ssn-rabi-2026" : v; return typeof id === "string" && id in BOOK ? id : null; };
  const has = (id: string) => ledger.some((x) => x.seasonId === id);
  const seasonId = named(args.season_id) ?? (own && (has("ssn-rabi-2026") || !has("ssn-kharif-2026")) ? "ssn-rabi-2026" : "ssn-kharif-2026");
  const sums = (id: string) => {
    const actual = money.margin(ledger, id, "actual"), planned = money.margin(ledger, id, "planned"), committed = money.margin(ledger, id, "committed");
    return {
      seasonId: id, seasonName: BOOK[id]!,
      actual: { revenueInr: inr(actual.revenue), totalCostInr: inr(actual.totalCost), netMarginInr: inr(actual.net) },
      planned: { revenueInr: inr(planned.revenue), totalCostInr: inr(planned.totalCost) }, committed: { totalCostInr: inr(committed.totalCost) },
    };
  };
  const actual = money.margin(ledger, seasonId, "actual"), main = sums(seasonId), otherId = Object.keys(BOOK).find((x) => x !== seasonId)!;
  const compareSeasonId = named(args.compare_season_id);

  const search = typeof args.search === "string" ? args.search.trim().toLowerCase() : "";
  const category = typeof args.category === "string" ? args.category.trim().toLowerCase() : "";
  const basisFilter = typeof args.basis === "string" ? args.basis : "all";
  const inSeason = named(args.season_id);
  const found = ledger
    .filter((x) => (!inSeason || x.seasonId === inSeason) && (basisFilter === "all" || x.basis === basisFilter) && (!category || x.category.toLowerCase() === category) && (!search || lt(x.description, "en").toLowerCase().includes(search)))
    .sort((a, b) => b.date.localeCompare(a.date));
  const real = found.filter((x) => x.basis === "actual" && x.status === "posted"), total = (kind: string) => inr(real.filter((x) => x.kind === kind).reduce((a, x) => a + x.amount, 0));

  const cash = ctx.snapshot?.cash, seen = (v: CashView) => ({ endBalanceInr: inr(v.end), lowestBalanceInr: inr(v.low), lowestOn: v.lowDay, runsOutOn: v.outDay });
  const cashflow = !args.include_cashflow ? undefined
    : cash ? cash.inHand === null ? { unknown: "They have not counted their cash yet, so nothing can be said about it. The Cash flow page asks for it." } : { today: todayIST(), openingInr: inr(cash.inHand), planned: seen(cash.plan), ...(cash.late ? { delayedSale: { largestSalePaidDaysLate: 35, ...seen(cash.late) } } : {}) }
      : own ? undefined : { today: todayIST(), openingInr: inr(money.CASH_OPENING.amount), planned: seen(sampleCash(ledger, 0)), delayedSale: { largestSalePaidDaysLate: 35, ...seen(sampleCash(ledger, 35)) } };

  const empty = own && !ledger.length;
  if (!empty) addCard(ctx, {
    title: `Money · ${BOOK[seasonId]}`,
    subtitle: own ? "What was really paid and received" : "Sample farm. What was really paid and received",
    items: [
      { label: "Sold", value: formatMoney(actual.revenue) },
      { label: "Spent", value: formatMoney(actual.totalCost) },
      { label: actual.net < 0 ? "Not earned back yet" : "Left over", value: formatMoney(Math.abs(actual.net) as Paise) },
      { label: "With a bill", value: `${actual.verifiedShare.verified} of ${actual.verifiedShare.total}` },
    ],
    links: [
      { label: "Open Money", href: "/app/money", variant: "primary" },
      { label: "Open the money book", href: "/app/money/ledger", variant: "secondary" },
    ],
  });

  return {
    ...(own ? { ownFarm: true } : { sampleFarm: true }),
    ...(empty ? { nothingWritten: "They have not written down any money yet. Say so; do not speak of ₹0 profit." } : {}),
    ...main,
    actual: {
      ...main.actual,
      costsByCategoryInr: Object.fromEntries(Object.entries(actual.costs).filter(([, v]) => v !== 0).map(([k, v]) => [k, inr(v)])),
      entriesWithABill: actual.verifiedShare,
    },
    comparison: compareSeasonId ? sums(compareSeasonId) : null,
    ...(!compareSeasonId && has(otherId) ? { otherSeason: sums(otherId) } : {}),
    ...(cashflow ? { cashflow } : {}),
    matching: { count: found.length, reallySpentInr: total("expense"), reallySoldInr: total("sale") },
    matchingEntries: found.slice(0, 15).map((x) => ({ id: x.id, season: BOOK[x.seasonId] ?? x.seasonId, date: x.date, kind: x.kind, basis: x.basis, category: x.category, amountInr: inr(x.amount), status: x.status, description: lt(x.description, "en") })),
    ...(search || category || inSeason || own ? {} : { attribution: money.ATTRIBUTION.map((a) => ({ kind: a.kind, label: lt(a.label, "en"), note: lt(a.note, "en") })) }),
    note: "To take an entry back, propose reverse_ledger_entry with its id from here; never ask them for an id, and status reversed means it was taken back already. Take totals from here and never add entries up yourself. Actual, planned and committed figures are never added together. Loan principal is not income.",
  };
}

/** The sample farm's cash from today on, for a question that came without the pages' own sums. */
function sampleCash(ledger: { date: string; basis: string; kind: string; amount: number }[], late: number): CashView {
  const today = todayIST(), plus = (d: string, n: number) => new Date(dayMs(d) + n * 864e5).toISOString().slice(0, 10);
  const ahead = ledger.filter((x) => x.basis !== "actual" && x.kind !== "subsidy" && x.date >= today), sale = ahead.filter((x) => x.kind === "sale").sort((a, b) => b.amount - a.amount)[0];
  const moves = ahead.map((x) => ({ day: x === sale ? plus(x.date, late) : x.date, paise: x.kind === "sale" || x.kind === "loan-receipt" ? x.amount : -x.amount })).sort((a, b) => a.day.localeCompare(b.day) || a.paise - b.paise);
  let left: number = money.CASH_OPENING.amount;
  const out: CashView = { end: left, low: left, lowDay: today, outDay: null };
  for (const m of moves) { left += m.paise; out.end = left; if (left < out.low) { out.low = left; out.lowDay = m.day; } if (left < 0) out.outDay ??= m.day; }
  return out;
}

/** What stands in the shed and what is still short. */
function shedOf(ctx: ToolRunContext) {
  const rows: NonNullable<ClientSnapshot["shed"]> = ctx.snapshot?.shed ?? (ctx.snapshot?.own ? [] : inp.INVENTORY.filter((i) => i.requiredG > 0).map((i) => ({ id: i.productId, name: lt(inp.PRODUCTS.find((x) => x.id === i.productId)?.name, "en") || i.productId, haveKg: i.onHandG / 1000, needKg: i.requiredG / 1000, comingKg: i.committedG / 1000 })));
  return rows.map((x) => ({ ...x, stillNeededKg: Math.max(0, Math.round((x.needKg - x.haveKg - (x.comingKg ?? 0)) * 1000) / 1000) }));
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
  if (matchedProduct && !ctx.snapshot?.own && typeof args.pack_g === "number" && typeof args.price_inr === "number") {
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
    // the shed as the Inputs page counts it has the last word on what is still needed
    const shelf = shedOf(ctx).find((x) => x.id === matchedProduct.id);
    if (shelf) { purchaseVerdict.remainingNeedG = shelf.stillNeededKg * 1000; if (shelf.stillNeededKg > 0) purchaseVerdict.verdicts = res.verdicts.filter((v) => v !== "NOT_NEEDED"); }
  }

  if (ctx.snapshot?.own) { const shed = shedOf(ctx); return { ownFarm: true, shed, quotes: [], groups: [], note: shed.length ? "This is what the farmer wrote down in the shed. No shop prices or buying groups are known." : "The farmer has not written anything down in the shed yet. Say so, and offer to open /app/inputs. Invent nothing.", safetyRule: "KAIROS never recommends pesticide dosages, chemical treatments, or mixing rates." }; }
  const inventory = shedOf(ctx).map((x) => ({ ...x, restriction: inp.PRODUCTS.find((p) => p.id === x.id)?.restriction ?? "UNKNOWN" }));

  const quotes = inp.QUOTES.map((q) => ({
    id: q.id,
    seller: lt(q.seller, "en"),
    packG: q.packG,
    packs: q.packs,
    totalInr: inr((q.price + q.delivery) as Paise),
    deliveredPerKgInr: inr(inp.deliveredPerKg(q)),
    comparable: q.comparable,
    validTo: moved(q.validTo),
    expired: moved(q.validTo) < todayIST(),
  }));

  // as the Groups page counts them; a total that would tell what one neighbour uses is never given
  const groups = dc.GROUPS.map((g) => {
    const now = ctx.snapshot?.groups?.find((x) => x.id === g.id);
    return { id: g.id, title: lt(g.title, "en"), unit: g.unit, deadline: moved(g.deadline), minOrder: now?.least ?? g.minOrder, joined: now?.joined ?? false, myQty: now?.mine ?? 0, groupQty: now?.total ?? "hidden: too few farmers", enough: now?.ready ?? null, myTotalInr: now?.costPaise == null ? null : inr(now.costPaise) };
  });

  addCard(ctx, {
    title: "What is in the shed",
    subtitle: "Sample farm",
    items: inventory.map((i) => ({
      label: i.name,
      value: i.stillNeededKg > 0 ? `${i.stillNeededKg} kg short` : "Enough",
    })),
    links: [
      { label: "Check purchase", href: "/app/inputs/check", variant: "primary" },
      { label: "Receipts & labels", href: "/app/inputs/documents", variant: "secondary" },
    ],
  });

  return {
    sampleFarm: true,
    inventory,
    purchaseVerdict,
    quotes,
    groups,
    sampleDocuments: inp.SAMPLE_DOCS.map((d) => ({ id: d.id, kind: d.kind, title: lt(d.title, "en") })),
    safetyRule: "KAIROS never recommends pesticide dosages, chemical treatments, or mixing rates.",
  };
}

function execQueryKnowledgeAndSchemes(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Farm guidance and scheme rules");
  const kind = typeof args.kind === "string" ? args.kind : "both";
  const topic = typeof args.topic === "string" ? args.topic.trim().toLowerCase() : "";

  const knowledge = kind === "schemes" ? null : knowledgeFacts({ topic, id: typeof args.practice_id === "string" ? args.practice_id : undefined });
  if (knowledge?.best) addCard(ctx, {
    title: knowledge.best.title,
    subtitle: "Collected from its sources, not yet checked by an agronomist",
    items: [
      { label: "Does it work", value: knowledge.best.verdict },
      { label: "Proof", value: knowledge.best.proof },
      { label: "Tested", value: knowledge.best.tested },
    ],
    links: [{ label: "Open the practice", href: knowledge.best.page, variant: "primary" }],
  });

  return {
    ...(knowledge ? { knowledge } : {}),
    ...(kind === "knowledge"
      ? {}
      : schemeFacts({ schemeId: typeof args.scheme_id === "string" ? args.scheme_id : undefined, topic }, ctx.snapshot?.schemeFacts)),
  };
}

function execQueryActions(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Checked approval & action inbox");
  const rows = (ctx.snapshot?.own ? [] : dc.ACTIONS).map((a) => {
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
      expires: moved(a.terms.expires),
      termsFingerprint: dc.termsHash(a.terms),
      origin: a.origin.href,
    };
  });
  return {
    ...(ctx.snapshot?.own ? { ownFarm: true } : { sampleFarm: true }),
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
    title: regSpec?.title ?? i18nEntry?.title ?? "KAIROS",
    intro: regSpec?.description ?? i18nEntry?.intro ?? "",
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
      for (const key of ["layer", "view"]) if (key in src) out[key] = src[key]!;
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

  const resolveTargetFromRoute = (r?: string): UiTarget | undefined => {
    if (!r) return undefined;
    const pathOnly = r.split("?")[0]?.split("#")[0]?.replace(/\/+$/, "") || "/";
    const exact = ACTION_REGISTRY.find((x) => x.route === pathOnly)?.target;
    if (exact) return exact;
    if (pathOnly.startsWith("/app/farm/fields/")) return "field_detail";
    if (pathOnly.startsWith("/app/farm/scenarios/") && pathOnly !== "/app/farm/scenarios/new") return "scenario_detail";
    if (pathOnly.startsWith("/app/markets/") && !["/app/markets/harvest", "/app/markets/supply"].includes(pathOnly)) return "market_detail";
    if (pathOnly.startsWith("/app/schemes/")) return "scheme_detail";
    return undefined;
  };

  const target = ui_target ?? resolveTargetFromRoute(route);
  if (target === "cashflow" && patch) {
    const normalizedPatch = { ...patch };
    if (typeof normalizedPatch.scenario === "string") {
      const sc = normalizedPatch.scenario.toLowerCase();
      if (sc.includes("delay")) normalizedPatch.scenario = "delayed";
      else if (sc.includes("plan")) normalizedPatch.scenario = "planned";
    } else if (normalizedPatch.delayed === true) {
      normalizedPatch.scenario = "delayed";
    }
    patch = normalizedPatch;
  }
  if (patch?.seasonId === "ssn-own-rabi-2026") patch = { ...patch, seasonId: "ssn-rabi-2026" }; // the name the pages know it by
  if (query) query = keepAllowed(query, target);
  if (patch) patch = keepAllowed(patch, target);

  if (route) {
    if (!isAllowedRoute(route)) {
      return { applied: false, error: `Route "${route}" is not a page of KAIROS.` };
    }
    const label = step_label?.slice(0, 110) || `Opened ${ACTION_REGISTRY.find((r) => r.route === route.split("?")[0])?.title ?? "the page"}`;
    ctx.uiActions.push({ type: "navigate", route, query, label });
    pushStep(ctx, label);
    appliedActions.push(label);
    ctx.contextPatch.currentRoute = route;
  }

  if (target && patch && Object.keys(patch).length > 0) {
    const label = !route && step_label ? step_label.slice(0, 110) : `Updated ${target} controls`;
    ctx.uiActions.push({ type: "set_ui_control", target, patch, label });
    pushStep(ctx, label);
    appliedActions.push(label);

    if (typeof patch.variety === "string") ctx.contextPatch.lastVariety = patch.variety;
    if (typeof patch.grade === "string") ctx.contextPatch.lastGrade = patch.grade;
    if (typeof patch.district === "string") ctx.contextPatch.lastDistrict = patch.district;
    if (typeof patch.crop === "string") ctx.contextPatch.lastCrop = patch.crop;
    if (typeof patch.farmId === "string") ctx.contextPatch.farmId = patch.farmId;
    if (typeof patch.seasonId === "string") ctx.contextPatch.seasonId = patch.seasonId;
    if (typeof patch.locale === "string" && (patch.locale === "en" || patch.locale === "te" || patch.locale === "hi")) {
      ctx.contextPatch.locale = patch.locale;
    }
  }

  return { applied: appliedActions.length > 0, actions: appliedActions, ...(mapNote ? { note: mapNote } : {}) };
}

const confirmOpEnum = z.enum([
  "add_ledger_entry",
  "reverse_ledger_entry",
  "add_farm_task",
  "complete_farm_task",
  "add_observation",
  "create_field_draft",
  "set_group_intent",
  "update_scheme_fact",
  "reset_demo_data",
]);

const confirmItemSchema = z.object({
  operation: confirmOpEnum,
  title: z.string().min(1).max(140).optional(),
  summary: z.string().min(1).max(400).optional(),
  details: z.array(z.object({ label: z.string().min(1).max(80), value: z.string().max(180) })).max(8).optional(),
  payload: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
});

const confirmSchema = z.union([
  z.object({
    actions: z.array(confirmItemSchema).min(1).max(5),
  }),
  confirmItemSchema,
]);

/** What each change writes. Anything else the model adds is left out. */
const WRITES: Record<z.infer<typeof confirmOpEnum>, readonly string[]> = {
  add_ledger_entry: ["kind", "category", "amountRupees", "description", "date", "vendor"],
  reverse_ledger_entry: ["entryId", "reason"],
  add_farm_task: ["title", "fieldId", "due"],
  complete_farm_task: ["taskId", "status"],
  add_observation: ["fieldId", "type", "value", "unit", "date", "note"],
  create_field_draft: ["name", "areaAcres", "crop", "variety", "stage", "irrigation", "soilType", "seasonId"],
  set_group_intent: ["groupId", "joined", "qty"],
  update_scheme_fact: ["factKey", "value"],
  reset_demo_data: [],
};

const PROPOSAL_TITLES: Record<z.infer<typeof confirmOpEnum>, string> = {
  add_ledger_entry: "Add ledger entry",
  reverse_ledger_entry: "Reverse ledger entry",
  add_farm_task: "Add farm task",
  complete_farm_task: "Change task status",
  add_observation: "Record field observation",
  create_field_draft: "Create local field",
  set_group_intent: "Change group buying intent",
  update_scheme_fact: "Update scheme fact",
  reset_demo_data: "Reset the whole demo workspace",
};

/** The card is built from the operation and payload that will run, never from model-written text. */
function describeProposal({ operation, payload }: z.infer<typeof confirmItemSchema>, snapshot?: ClientSnapshot) {
  let details =
    operation === "reset_demo_data"
      ? []
      : Object.entries(payload)
          .filter(([, v]) => v !== null && v !== "")
          .slice(0, 8)
          .map(([key, v]) => ({
            label: (key === "amountRupees" ? "amount (₹)" : key.replace(/([A-Z])/g, " $1").toLowerCase()).slice(0, 80),
            value: String(v).slice(0, 180),
          }));

  if (operation === "reverse_ledger_entry" && typeof payload.entryId === "string") {
    const ledger = (snapshot?.own || snapshot?.localLedger?.length)
      ? snapshot.localLedger
      : money.LEDGER_SEED.map((x) => ({
          id: x.id,
          date: x.date,
          kind: x.kind,
          basis: x.basis,
          amount: x.amount,
          status: x.status,
          description: lt(x.description, "en"),
        }));
    const entry = ledger.find((x) => x.id === payload.entryId);
    if (entry) {
      details = [
        { label: "entry id", value: entry.id },
        { label: "description", value: entry.description.slice(0, 120) },
        { label: "amount", value: inr(entry.amount) },
        { label: "date", value: entry.date },
        ...(typeof payload.reason === "string" && payload.reason.trim()
          ? [{ label: "reason", value: payload.reason.trim().slice(0, 120) }]
          : []),
      ];
    }
  }

  return {
    title: PROPOSAL_TITLES[operation],
    summary:
      operation === "reset_demo_data"
        ? "Everything they wrote down is erased. This cannot be undone."
        : operation === "reverse_ledger_entry"
          ? "A compensating reversal entry will be posted (original audit history is preserved) when you confirm."
          : "These exact values will be saved when you confirm.",
    details,
  };
}

function queueSingleProposal(item: z.infer<typeof confirmItemSchema>, ctx: ToolRunContext): { proposed: boolean; confirmationId?: string; status?: string; error?: string; note?: string } {
  ctx.confirmations ??= [];
  if (ctx.confirmations.length >= 5) {
    return { proposed: false, error: "Maximum of 5 pending confirmations reached for a single turn." };
  }

  const own = !!ctx.snapshot?.own, today = todayIST(), said: Record<string, string | number | boolean | null> = { ...item.payload };
  const no = (error: string) => ({ proposed: false, error });
  if ((item.operation === "add_farm_task" || item.operation === "add_observation")) {
    const hint = [said.fieldId, said.field].find((x): x is string => typeof x === "string" && !!x.trim());
    const { all, match } = resolveFieldMatch(hint, ctx.snapshot), open = own ? all : all.filter((f) => f.farmId === "custom" || f.farmId === (ctx.session.farmId || "farm-kothapalli"));
    if (!open.length) return no("They have no field yet, and a job or a reading belongs to a field. Nothing is on the screen. Say so and offer to open /app/maps, where they can mark one.");
    // a job without a named field goes to the first one, as in the form on the Jobs page, and the slip shows which; a reading of the wrong field would be a false record
    const field = match && open.some((f) => f.id === match.id) ? match : open.length === 1 || (!hint && item.operation === "add_farm_task") ? open[0]! : null;
    if (!field) return no(`Which field? Nothing is on the screen yet. Ask them; their fields: ${open.slice(0, 12).map((f) => f.nameEn).join(", ")}.`);
    said.fieldId = field.id;
  }
  if (said.amountRupees === undefined && said.amount !== undefined) said.amountRupees = said.amount;
  if (said.description === undefined && said.note !== undefined && item.operation === "add_ledger_entry") said.description = said.note;
  // the slip shows exactly what a yes will write, so what would not be written does not stand on it
  const normalizedPayload = Object.fromEntries(Object.entries(said).filter(([k, v]) => v !== null && v !== "" && WRITES[item.operation].includes(k)));
  const day = item.operation === "add_farm_task" ? "due" : item.operation === "add_ledger_entry" || item.operation === "add_observation" ? "date" : null;
  if (day) {
    if (normalizedPayload[day] === undefined) normalizedPayload[day] = today;
    // the day of the job in the same sentence, set beside the money by mistake
    if (item.operation === "add_ledger_entry" && String(normalizedPayload.date) > today && ctx.message && !moneyAheadSaid(ctx.message, today)) normalizedPayload.date = today;
    const v = normalizedPayload[day];
    if (!isDay(v)) return no(`"${String(v)}" is not a day. Write it as YYYY-MM-DD; today is ${today}.`);
    if (day === "due" ? v < today : v > today) return no(day === "due" ? `${v} has passed; today is ${today}. Use the coming day they meant.` : `${v} has not come yet; today is ${today}. Only what has happened is written down. Money still to be paid can be a job for that day.`);
  }
  if (item.operation === "complete_farm_task") {
    const jobs = [...(own ? [] : farm.TASKS.map((t) => ({ id: t.id, title: lt(t.title, "en") }))), ...(ctx.snapshot?.localTasks ?? [])], want = String(said.taskId ?? said.title ?? "").trim().toLowerCase();
    const hits = jobs.filter((t) => t.id.toLowerCase() === want), near = hits.length ? hits : jobs.filter((t) => want.length > 2 && t.title.toLowerCase().includes(want));
    if (near.length !== 1) return no(jobs.length ? `Which job? Nothing is on the screen yet. Their jobs: ${jobs.slice(-12).map((t) => `${t.id}=${t.title.slice(0, 60)}`).join("; ")}.` : "They have no jobs written down.");
    normalizedPayload.taskId = near[0]!.id;
    normalizedPayload.status = said.status === "todo" ? "todo" : "done";
  }
  if (item.operation === "add_observation" && !String(normalizedPayload.value ?? "").trim()) return no("The reading itself is missing. Ask for it.");
  if (item.operation === "add_farm_task" && !String(normalizedPayload.title ?? "").trim()) return no("The job has no name. Ask what is to be done.");
  if (item.operation === "set_group_intent") {
    if (own) return no("No buying groups are known for their own farm.");
    if (!dc.GROUPS.some((g) => g.id === normalizedPayload.groupId)) return no(`Which group? ${dc.GROUPS.map((g) => `${g.id}=${lt(g.title, "en")} (in ${g.unit})`).join("; ")}.`);
    if (normalizedPayload.joined !== false && !(Number(normalizedPayload.qty) > 0)) return no("How much do they want to buy in the group? Ask.");
  }

  if (item.operation === "reverse_ledger_entry") {
    const entryId = String(normalizedPayload.entryId ?? "").trim();
    const ledger = (ctx.snapshot?.own || ctx.snapshot?.localLedger?.length)
      ? ctx.snapshot.localLedger
      : money.LEDGER_SEED.map((x) => ({ id: x.id, basis: x.basis, status: x.status }));
    const found = ledger.find((x) => x.id === entryId);
    if (!found) {
      return { proposed: false, error: `Ledger entry "${entryId}" was not found.` };
    }
    if (found.basis !== "actual" || found.status !== "posted") {
      return { proposed: false, error: `Only posted actual ledger entries can be reversed (entry is ${found.basis}/${found.status}).` };
    }
  }
  // "I sold ten bags" names no money. A slip for ₹0 looks like a record of a gift: ask for the price instead.
  if (item.operation === "add_ledger_entry") {
    const paise = parseRupees(String(normalizedPayload.amountRupees ?? "").replace(/^\s*(?:rs\.?|inr)\s*/i, "").replace(/(\.\d\d)\d+$/, "$1"));
    if (paise) normalizedPayload.amountRupees = paise / 100;
    else {
      return { proposed: false, error: "The farmer has not said the amount. Nothing is on the screen. Ask only for the missing price or total in rupees; never guess it and never use 0." };
    }
  }
  if (item.operation === "create_field_draft") {
    const name = String(normalizedPayload.name ?? "").trim();
    const acres = Number(normalizedPayload.areaAcres);
    if (!name || !Number.isFinite(acres) || acres <= 0) {
      return { proposed: false, error: "Field name and positive areaAcres are required." };
    }
  }

  const fingerprint = `${item.operation}:${JSON.stringify(normalizedPayload)}`;
  const duplicate = ctx.confirmations.find((c) => `${c.operation}:${JSON.stringify(c.payload)}` === fingerprint);
  if (duplicate) {
    return {
      proposed: true,
      confirmationId: duplicate.id,
      status: "AWAITING_USER_CONFIRMATION",
      note: "Already queued for confirmation in this turn.",
    };
  }

  const normalizedItem = { ...item, payload: normalizedPayload };
  const proposal: ConfirmationProposal = {
    id: `cfm-${Date.now().toString(36)}-${ctx.confirmations.length + 1}`,
    operation: item.operation,
    payload: normalizedPayload,
    ...describeProposal(normalizedItem, ctx.snapshot),
  };
  ctx.confirmations.push(proposal);
  ctx.confirmation = ctx.confirmations[0] ?? null;
  pushStep(ctx, `Prepared confirmation: ${proposal.title}`);
  return {
    proposed: true,
    confirmationId: proposal.id,
    status: "AWAITING_USER_CONFIRMATION",
    note: "Do NOT claim the change is saved yet; tell the user to review and click Confirm.",
  };
}

function execProposeConfirmation(args: Record<string, unknown>, ctx: ToolRunContext) {
  const parsed = confirmSchema.safeParse(args);
  if (!parsed.success) {
    return { proposed: false, error: `Invalid confirmation proposal payload: ${parsed.error.issues[0]?.message ?? "check fields"}` };
  }
  if ("actions" in parsed.data) {
    const results = parsed.data.actions.map((a) => queueSingleProposal(a, ctx));
    return {
      proposed: results.some((r) => r.proposed),
      totalPendingConfirmations: ctx.confirmations?.length ?? 0,
      results,
      note: "Do NOT claim any change is saved yet; tell the user to review and click Confirm.",
    };
  }
  const single = queueSingleProposal(parsed.data, ctx);
  return {
    ...single,
    totalPendingConfirmations: ctx.confirmations?.length ?? 0,
  };
}

function execManageMemory(args: Record<string, unknown>, ctx: ToolRunContext) {
  ctx.memoryMutations ??= [];
  const action = args.action === "forget" || args.action === "list" ? args.action : "save";
  const currentFacts = ctx.memory?.facts ?? [];
  if (action === "list") {
    pushStep(ctx, "Checked saved farm memory");
    return {
      ok: true,
      count: currentFacts.length,
      facts: currentFacts,
      recentEpisodes: ctx.memory?.episodes ?? [],
    };
  }

  const rawKey = typeof args.key === "string" ? args.key.trim() : "";
  if (action === "forget") {
    if (!rawKey) return { ok: false, error: "Memory key is required to forget a fact." };
    ctx.memoryMutations.push({ action: "forget", key: rawKey });
    pushStep(ctx, `Forgot memory: ${rawKey}`);
    return { ok: true, action: "forget", key: rawKey };
  }

  const text = typeof args.text === "string" ? args.text.trim().slice(0, 240) : "";
  if (!text) return { ok: false, error: "Memory text is required to save a fact." };
  const key = factKey(rawKey || text);
  const catParsed = memoryCategorySchema.safeParse(args.category);
  const category: MemoryCategory = catParsed.success ? catParsed.data : "farm_fact";

  ctx.memoryMutations.push({ action: "save", key, category, text, source: "user" });
  pushStep(ctx, `Saved to memory: ${text.slice(0, 60)}`);
  return { ok: true, action: "save", key, category, text };
}

async function execOperateMapWorkspace(args: Record<string, unknown>, ctx: ToolRunContext) {
  const summary = typeof args.action_summary === "string" && args.action_summary.trim() ? args.action_summary.trim().slice(0, 110) : "Updated live map";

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
    const hits = await searchLocations(cmd.searchQuery).catch(() => []);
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
    const hasLiveOverlay =
      Array.isArray(args.enable_layers) &&
      args.enable_layers.some((l) => !["my_fields", "admin_boundaries", "sat_true_colour", "stage"].includes(String(l)));
    const hasCustomBaseStyle =
      typeof args.base_style === "string" && args.base_style !== "standard" && args.base_style !== "satellite";
    if (
      sm &&
      sm.id.startsWith("fld-") &&
      !hasLiveOverlay &&
      !hasCustomBaseStyle &&
      args.three_d === undefined &&
      !ctx.snapshot?.mapTelemetry?.selectedField
    ) {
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

  // What this map cannot draw is taken out of the order and said plainly; the readings below still answer it in words.
  const notOnMap = (cmd.enableLayers ?? []).filter((l) => !isOnMap(l));
  const asked = new Set(cmd.enableLayers);
  if (cmd.enableLayers) cmd.enableLayers = cmd.enableLayers.filter(isOnMap);
  if (!cmd.enableLayers?.length) delete cmd.enableLayers;
  const moves = Object.entries(cmd).some(([k, v]) => k !== "satelliteProvider" && v !== undefined && v !== false);
  pushStep(ctx, moves && !notOnMap.length ? summary : moves ? "Moved the map" : "Read the land data");

  if (!moves) {
    // nothing for the map to do: stay on this page and answer
  } else if (sampleFieldId) {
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
  if (asked.has("groundwater")) requestedData.add("groundwater");
  if (asked.has("air_quality")) requestedData.add("air_quality");
  if (asked.has("soil_properties")) requestedData.add("soil");
  if ([...asked].some((l) => l.startsWith("sat_")) || cmd.satelliteProvider) requestedData.add("satellite");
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

  // one source that does not answer takes nothing from the others
  if ((await Promise.allSettled(tasks)).some((x) => x.status === "rejected")) dataReport.unreachable = "Some readings could not be fetched now. Say so and invent none.";

  const notes = [
    notOnMap.length ? `The map cannot draw ${notOnMap.map(layerName).join(", ")}. Say so plainly and give the figures from dataReport in words, or say there are none.` : "",
    cmd.searchQuery && !searchMatches.length && !cmd.focusFieldQuery ? `No place called "${cmd.searchQuery}" was found, so the map did not move there. Say so and ask which mandal or district.` : "",
    cmd.focusFieldQuery ? "The map opens this field only if the farmer has marked its corners there; otherwise it asks them to mark it. Do not claim that the field is shown." : "",
  ].filter(Boolean);

  return {
    executed: moves,
    ...(notes.length ? { mustSay: notes } : {}),
    summary,
    focusCenter: [focusLon, focusLat],
    searchMatches,
    selectedField: ctx.snapshot?.mapTelemetry?.selectedField ?? null,
    dataReport,
  };
}

async function execPriceOutlook(args: Record<string, unknown>, ctx: ToolRunContext) {
  pushStep(ctx, "Looked at the price outlook");
  try {
    await outlookReady();
    const facts = outlookFacts({ ...args, place: args.place || ctx.session.lastDistrict });
    addCard(ctx, outlookCard(facts));
    return facts;
  } catch {
    return { available: false, reason: "The price outlook could not be read." };
  }
}

export const outlookCard = (facts: OutlookFacts): AssistantDataCard => ({
  title: "Price outlook",
  subtitle: facts.found ? "A tested range, not an offer" : "No outlook",
  items: [{ label: "What we can say", value: facts.say }],
  links: [{ label: facts.found ? "Open the mandi" : "Open Markets", href: facts.page, variant: "primary" }],
});

/** One card line for a reported price, worded like the Market page: "₹1,152.95 · tomato (local)". */
export function reportedPriceLine(r: { modal: string | null; crop: string | null; variety: string | null }): string {
  const name = (id: string | null) => id?.split(".").at(-1)?.replaceAll("-", " ") ?? "";
  const v = Number(r.modal);
  const price = r.modal !== null && Number.isFinite(v)
    ? `₹${v.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`
    : "₹—";
  const crop = name(r.crop) || "—";
  const variety = name(r.variety);
  return `${price} · ${crop}${variety && variety.toLowerCase() !== crop.toLowerCase() ? ` (${variety})` : ""}`;
}

export async function executeTool(
  name: string,
  rawArgs: string,
  ctx: ToolRunContext,
): Promise<string> {
  let args: Record<string, unknown> = {};
  try {
    const read: unknown = rawArgs ? JSON.parse(rawArgs) : {};
    if (read && typeof read === "object" && !Array.isArray(read)) args = read as Record<string, unknown>;
  } catch {
    return JSON.stringify({ error: "Invalid JSON arguments" });
  }
  // a tool that breaks is a gap in one answer, never the end of the whole question
  try { return await runTool(name, args, ctx); } catch { return JSON.stringify({ error: "This could not be looked up now. Say so and invent nothing." }); }
}

async function runTool(name: string, args: Record<string, unknown>, ctx: ToolRunContext): Promise<string> {
  let result: unknown;
  switch (name) {
    case "reported_market_prices": {
      if (args.state && !["ap", "in-ap", "andhra pradesh"].includes(String(args.state).trim().toLowerCase())) {
        result = { available: false, coverage: "Andhra Pradesh" };
        break;
      }
      // A named day reads that day's report only, so "yesterday" is never answered with today's prices.
      const rawDay = typeof args.day === "string" ? args.day.trim().toLowerCase() : "";
      const day = !rawDay || rawDay === "latest" ? undefined : rawDay === "today" ? marketDay() : rawDay === "yesterday" ? marketDay(1) : rawDay;
      if (day !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < marketDay(35) || day > marketDay())) {
        result = { available: false, reason: `Ask for a report date between ${marketDay(35)} and ${marketDay()} (IST).` };
        break;
      }
      pushStep(ctx, "Checked reported Andhra Pradesh mandi prices");
      try {
        const report = day ? await readMarketDay(day) : await latestMarketReport();
        const normalize = (value: unknown) => String(value ?? "").toLowerCase().replace(/[\s.-]+/g, " ").trim();
        const fields = ["market", "district", "crop", "variety", "grade"] as const;
        const matches = report.rows.filter(row => fields.every(field =>
          !args[field] || normalize(row[field]).includes(normalize(field === "district" ? canonicalDistrict(String(args[field])) : args[field]))));
        if (typeof args.district === "string" && args.district.trim()) {
          ctx.contextPatch.lastDistrict = canonicalDistrict(args.district.trim());
        }
        if (typeof args.crop === "string" && args.crop.trim()) ctx.contextPatch.lastCrop = args.crop.trim();
        if (typeof args.variety === "string" && args.variety.trim()) ctx.contextPatch.lastVariety = args.variety.trim();
        if (typeof args.grade === "string" && args.grade.trim()) ctx.contextPatch.lastGrade = args.grade.trim();

        const sortedByModal = [...matches]
          .filter((r) => r.modal !== null && Number.isFinite(Number(r.modal)))
          .sort((a, b) => Number(b.modal) - Number(a.modal));
        const highestModal = sortedByModal[0] ?? null;
        const lowestModal = sortedByModal.at(-1) ?? null;

        if (matches.length > 0) {
          addCard(ctx, {
            title: day ? `AP prices on ${day}` : `Reported AP prices (${report.day})`,
            subtitle: `${matches.length} observations · ₹ per quintal (AGMARKNET/DMI)`,
            items: (sortedByModal.length ? sortedByModal : matches).slice(0, 4).map((r) => ({
              label: `${r.market} (${r.district})`,
              value: `${reportedPriceLine(r)}${r.reportedDay && r.reportedDay !== report.day ? ` · ${r.reportedDay}` : ""}`,
            })),
            links: [{ label: "Open Markets", href: "/app/markets", variant: "primary" }],
          });
        }

        result = {
          source: "AGMARKNET / DMI via data.gov.in",
          ...(day ? { requestedDay: day } : {}),
          latestReportedDay: report.day,
          coverage: report.coverage,
          retrieved: report.checked,
          ...(report.older ? { newerReport: "Still loading. Say which day these prices are from." } : {}),
          unit: "INR per quintal",
          totalMatches: matches.length,
          highestModal: highestModal
            ? { market: highestModal.market, district: highestModal.district, crop: highestModal.crop, variety: highestModal.variety, grade: highestModal.grade, modalInr: highestModal.modal, reportedDay: highestModal.reportedDay ?? report.day }
            : null,
          lowestModal: lowestModal
            ? { market: lowestModal.market, district: lowestModal.district, crop: lowestModal.crop, variety: lowestModal.variety, grade: lowestModal.grade, modalInr: lowestModal.modal, reportedDay: lowestModal.reportedDay ?? report.day }
            : null,
          observations: matches.slice(0, 30),
          disagreementsWithheld: report.disagreements,
          licence: "https://data.gov.in/Godl",
          note: "Each row has its own reportedDay: say that day, and call a price today's only when it is today. Daily wholesale observations. No buyer bids, forecasts or arrival quantities in this feed.",
        };
      } catch {
        result = { available: false, reason: "The official daily price report could not be retrieved." };
      }
      break;
    }
    case "price_outlook":
      result = await execPriceOutlook(args, ctx);
      break;
    case "supply_outlook": {
      pushStep(ctx, "Supply outlook from past years");
      const f = supplyFacts(args);
      result = f;
      if (f.known) addCard(ctx, {
        title: `${f.crop} in ${f.harvestMonth}`, subtitle: "From past years at the mandis named below",
        items: [{ label: "Crowding", value: f.why[0]! }, { label: "Price then", value: f.priceProof === "usual" ? "Usually lower" : "A fall is not proven" }],
        links: [{ label: "Open the supply outlook", href: f.page, variant: "primary" }],
      });
      break;
    }
    case "query_markets":
      result = await execQueryMarkets(args, ctx);
      break;
    case "get_weather_forecast":
      result = await execGetWeather(args, ctx);
      break;
    case "query_farm_status":
      result = execQueryFarm(args, ctx);
      break;
    case "grow_suggestions":
      result = execGrowSuggestions(args, ctx);
      break;
    case "crop_pair_check":
      result = execCropPairCheck(args, ctx);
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
    case "manage_memory":
      result = execManageMemory(args, ctx);
      break;
    default:
      result = { error: `Unknown tool: ${name}` };
  }

  return JSON.stringify(result);
}
