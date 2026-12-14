import { z } from "zod";

export const uiTargetSchema = z.enum([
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
  "inputs_check",
  "inputs_documents",
  "inputs_quotes",
  "inputs_groups",
  "knowledge",
  "schemes",
  "actions",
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
    satelliteProvider: z.enum(["auto", "planet", "sentinel2", "sentinel1", "landsat", "esri"]).optional(),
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
  "add_farm_task",
  "complete_farm_task",
  "add_observation",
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

export interface ClientSnapshot {
  ledgerCount: number;
  customFields: { id: string; name: string; areaAcres: number; crop: string | null; stage: string; seasonId: string }[];
  localTasks: { id: string; fieldId: string; title: string; due: string; status: string }[];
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
  }[];
  schemeFacts: Record<string, string | boolean>;
  groupMember: Record<string, { joined: boolean; qtyKg: number; revision: number }>;
  bookmarks: string[];
  actionStates: Record<string, string>;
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
  history: { role: "user" | "assistant"; content: string }[];
  context: SessionContext;
  snapshot?: ClientSnapshot;
  attachment?: { kind: "photo" | "document"; name: string };
}

export interface AssistantTurnResponse {
  ok: boolean;
  reply: string;
  language: "en" | "te" | "hi" | "other";
  steps: string[];
  uiActions: AssistantUiAction[];
  cards: AssistantDataCard[];
  confirmation: ConfirmationProposal | null;
  contextPatch: Partial<SessionContext>;
  errorCode?: string;
  emergency?: boolean;
  meta?: {
    model: string | null;
    keySlot: number | null;
    fallbackUsed: boolean;
    durationMs: number;
  };
}
