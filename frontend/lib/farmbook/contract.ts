/** What the site's pages and its own server say to each other about the farm's record. Ids here are the site's own; the server turns them into the backend's. */
import { z } from "zod";

const key = z.string().min(1).max(120), id = z.string().min(1).max(80), day = z.iso.date();
const money = z.object({
  season: id, paise: z.number().int().positive().max(1_000_000_000), category: z.string().regex(/^[A-Z_]{3,40}$/), pending: z.boolean().optional(),
  settles: key.optional(), quintal: z.string().regex(/^\d{1,7}(\.\d{1,4})?$/).optional(),
});
export const itemSchema = z.discriminatedUnion("kind", [
  z.object({ key, kind: z.literal("FIELD"), day, field: id, acres: z.string().regex(/^\d{1,5}(\.\d{1,4})?$/).optional(), ring: z.array(z.tuple([z.number(), z.number()])).min(3).max(400).optional() }),
  z.object({ key, kind: z.literal("SEASON"), day, season: id, field: id, crop: z.string().regex(/^[a-z0-9-]{2,60}$/), term: z.enum(["KHARIF", "RABI", "ZAID", "PERENNIAL"]), sown: day }),
  z.object({ key, kind: z.literal("EXPENSE"), day, money }),
  z.object({ key, kind: z.literal("SALE"), day, money }),
  z.object({ key, kind: z.literal("CORRECT"), day, target: key }),
]);
export type Item = z.infer<typeof itemSchema>;

export const consentsSchema = z.object({ records: z.uuid(), money: z.uuid() });
export type Consents = z.infer<typeof consentsSchema>;
export const sendSchema = z.object({ farm: id, consents: consentsSchema, items: z.array(itemSchema).min(1).max(120), refs: z.record(key, z.uuid()) });
export const consentSchema = z.discriminatedUnion("on", [z.object({ farm: id, on: z.literal(true) }), z.object({ farm: id, on: z.literal(false), consents: consentsSchema })]);

/** Why a record could not be kept. `asks`: the farmer's yes has ended. `away`: the backend does not answer. `refused`: the backend read it and said no. */
export type Why = "away" | "asks" | "refused";
export interface Sent { done: Record<string, string>; refused: Record<string, string>; why?: Why }
export interface ServerEntry { id: string; season: string | null; sale: boolean; category: string; paise: number; day: string; pending: boolean; settles: string | null; kg: number | null; takenBack: boolean }
export interface ServerSeason { net: number; received: number; spent: number; toCome: number; toPay: number; gaps: string[] }
export interface ServerBook { revision: number; entries: ServerEntry[]; seasons: Record<string, ServerSeason>; fields: number }
