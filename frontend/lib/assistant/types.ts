import { z } from "zod";

/** Longest history message the assistant route accepts; the client clips to it so one long reply cannot block the chat. */
export const HISTORY_CONTENT_MAX = 2500;

export const uiTargetSchema = z.enum([
  "today",
  "markets",
  "market_detail",
  "supply",
  "harvest",
  "maps",
  "farm",
  "fields",
  "field_detail",
  "tasks",
  "weather",
  "scenarios",
  "scenario_detail",
  "money",
  "ledger",
  "entry_new",
  "cashflow",
  "attribution",
  "outcomes",
  "inputs",
  "inputs_check",
  "inputs_documents",
  "inputs_quotes",
  "inputs_groups",
  "knowledge",
  "schemes",
  "scheme_detail",
  "actions",
  "notifications",
  "settings",
  "system",
]);

export type UiTarget = z.infer<typeof uiTargetSchema>;

export const navigateActionSchema = z.object({
  type: z.literal("navigate"),
  route: z.string().min(1).max(160),
  query: z.record(z.string(), z.string()).optional(),
  label: z.string().min(1).max(120),
});

export const uiControlActionSchema = z.object({
  type: z.literal("set_ui_control"),
  target: uiTargetSchema,
  patch: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  label: z.string().min(1).max(120),
});

export const mapCommandActionSchema = z.object({
  type: z.literal("map_command"),
  command: z.object({
    searchQuery: z.string().optional(),
    focusCoords: z.tuple([z.number(), z.number(), z.number().optional()]).optional(),
    focusFieldQuery: z.string().optional(),
    baseStyle: z.enum(["standard", "satellite", "hybrid", "terrain", "light", "dark"]).optional(),
    enableLayers: z.array(z.string()).optional(),
    disableLayers: z.array(z.string()).optional(),
    resetLayers: z.boolean().optional(),
    layerOpacity: z.object({ layer: z.string(), opacity: z.number() }).optional(),
    satelliteProvider: z.enum(["auto", "earthengine", "planet", "sentinel2", "sentinel1", "landsat", "esri"]).optional(),
    satelliteDate: z.string().optional(),
    compareDates: z.boolean().optional(),
    threeD: z.boolean().optional(),
    triggerLocate: z.boolean().optional(),
    drawMode: z.enum(["select", "polygon", "rectangle", "edit", "measure", "idle"]).optional(),
    fitSavedFields: z.boolean().optional(),
  }),
  label: z.string().min(1).max(120),
});

export const uiActionSchema = z.discriminatedUnion("type", [
  navigateActionSchema,
  uiControlActionSchema,
  mapCommandActionSchema,
]);

export type AssistantUiAction = z.infer<typeof uiActionSchema>;

export const confirmableOpSchema = z.enum([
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

export type ConfirmableOp = z.infer<typeof confirmableOpSchema>;

export const confirmationProposalSchema = z.object({
  id: z.string().min(1).max(80),
  operation: confirmableOpSchema,
  title: z.string().min(1).max(140),
  summary: z.string().min(1).max(400),
  details: z.array(z.object({ label: z.string().min(1).max(80), value: z.string().min(1).max(180) })).max(8),
  payload: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});

export type ConfirmationProposal = z.infer<typeof confirmationProposalSchema>;

export const memoryCategorySchema = z.enum([
  "preference",
  "farm_fact",
  "goal",
  "contact",
  "decision",
]);

export type MemoryCategory = z.infer<typeof memoryCategorySchema>;

export interface MemoryFact {
  id: string;
  key: string;
  category: MemoryCategory;
  text: string;
  createdAt: string;
  updatedAt: string;
  source: "user" | "auto";
}

export interface EpisodeSummary {
  id: string;
  summary: string;
  operations: string[];
  route: string;
  createdAt: string;
}

export interface MemoryMutation {
  action: "save" | "forget";
  key: string;
  category?: MemoryCategory;
  text?: string;
  source?: "user" | "auto";
}

export interface TaskPlanItem {
  label: string;
  status: "done" | "needs_confirmation" | "blocked" | "pending";
}

export interface AssistantCardLink {
  label: string;
  href: string;
  variant?: "primary" | "secondary";
}

export interface AssistantDataCard {
  title: string;
  subtitle?: string;
  items: { label: string; value: string }[];
  links?: AssistantCardLink[];
}

export interface SessionContext {
  currentRoute: string;
  locale: "en" | "te" | "hi";
  farmId: string;
  seasonId: string;
  lastState?: string;
  lastDistrict?: string;
  lastMarketId?: string;
  lastCrop?: string;
  lastVariety?: string;
  lastGrade?: string;
  lastFieldId?: string;
  lastWeatherPoint?: { lat: number; lon: number; label: string };
  lastOperation?: string;
  lastResultSummary?: string;
}

/** Paise. `late`: the largest planned sale is paid 35 days after its day. */
export interface CashView { end: number; low: number; lowDay: string; outDay: string | null }

export interface ClientSnapshot {
  /** the farm is the visitor's own: nothing of the sample farm may be told as theirs */
  own?: boolean;
  /** what stands in the shed, as the Inputs page counts it */
  shed?: { id?: string; name: string; haveKg: number; needKg: number; comingKg?: number }[];
  /** the sample farm's part in the buying groups, as the Groups page counts it */
  groups?: { id: string; joined: boolean; mine: number; total: number | null; least: number; ready: boolean | null; costPaise: number | null }[];
  /** the cash of the coming weeks, as the Cash flow page counts it; `inHand` is null where nobody has counted the cash */
  cash?: { inHand: number | null; plan: CashView; late: CashView | null };
  /** where the weather on their pages is for: about a kilometre around their fields, and the name of the place */
  here?: { lat: number; lon: number; name: string | null };
  ledgerCount: number;
  customFields: { id: string; name: string; areaAcres: number; crop: string | null; stage: string; seasonId: string }[];
  localTasks: { id: string; fieldId: string; title: string; due: string; status: string }[];
  /** jobs that were put off, with the day each now stands on */
  movedJobs?: Record<string, string>;
  taskStatus: Record<string, "todo" | "done" | "snoozed">;
  observations: { id: string; fieldId: string; date: string; type: string; value: string; unit: string; note?: string }[];
  localLedger: {
    id: string;
    seasonId: string;
    date: string;
    kind: string;
    basis: string;
    category: string;
    amount: number;
    status: string;
    description: string;
    proof?: string;
  }[];
  schemeFacts: Record<string, string | boolean>;
  groupMember: Record<string, { joined: boolean; qtyKg: number; revision: number }>;
  bookmarks: string[];
  actionStates: Record<string, string>;
  seasonNotes?: Record<string, { sowDate?: string; targetMoisture?: string; note?: string }>;
  customScenariosCount?: number;
  mapTelemetry?: {
    center: [number, number];
    zoom: number;
    baseStyle: string;
    activeLayers: string[];
    satelliteProvider: string;
    selectedField?: {
      id: string;
      name: string;
      centroid: [number, number];
      bbox: [number, number, number, number];
      areaAcres: number;
      crop: string | null;
    } | null;
  };
}

export interface AssistantTurnRequest {
  message: string;
  /** Spoken turn: the reply is phrased for reading aloud. */
  voice?: boolean;
  history: { role: "user" | "assistant"; content: string; meta?: string }[];
  context: SessionContext;
  snapshot?: ClientSnapshot;
  memory?: {
    facts: { key: string; category: MemoryCategory; text: string }[];
    episodes: { summary: string; createdAt: string }[];
  };
  attachment?: { kind: "photo" | "document"; name: string };
}

export interface AssistantTurnResponse {
  ok: boolean;
  reply: string;
  language: "en" | "te" | "hi" | "other";
  steps: string[];
  plan?: TaskPlanItem[];
  uiActions: AssistantUiAction[];
  cards: AssistantDataCard[];
  confirmation: ConfirmationProposal | null;
  confirmations?: ConfirmationProposal[];
  memoryMutations?: MemoryMutation[];
  contextPatch: Partial<SessionContext>;
  errorCode?: string;
  emergency?: boolean;
  meta?: {
    model: string | null;
    keySlot: number | null;
    fallbackUsed: boolean;
    durationMs: number;
    /** Tool names the model called, in order (for evals and debugging). */
    tools?: string[];
    /** Prompt tokens across the turn's model calls (each Groq key allows ~8k a minute). */
    promptTokens?: number;
    /** Time in model calls and per tool, for finding slow turns. */
    llmMs?: number;
    toolMs?: Record<string, number>;
  };
}
