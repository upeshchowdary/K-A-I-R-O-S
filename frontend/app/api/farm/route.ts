import { consentSchema, sendSchema, type Item, type Sent, type ServerBook } from "@/lib/farmbook/contract";
import { ask, mayUse, site, steady, type Answer, type Site } from "./backend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
const YEAR = 365 * 86_400_000;

interface RawEntry { event_id: string; direction: "EXPENSE" | "SALE"; season_id: string; category: string; amount_paise: number; settlement: string; occurred_on: string; settles: string | null; quantity_kg: string | null }
interface RawSnapshot { revision: number; fields: Record<string, unknown> | null; seasons: Record<string, unknown> | null; money: { entries: RawEntry[]; corrected_event_ids: string[] } | null }
interface Money { amount_paise: number }
interface RawMargin { cash_net: Money; gross_receipts: Money; cash_outflows: Money; receivables: Money; payables: Money; gaps: string[] }

/** With no farm: is there a backend to keep the book? With a farm: the book as the backend has it. */
export async function GET(request: Request) {
  const s = mayUse(request) ? site() : null;
  const q = new URL(request.url).searchParams, name = q.get("farm");
  if (!s) return json({ here: false });
  if (!name) return json({ here: (await ask(s, "/health/ready")).status === 200 });
  const farm = s.farms[name], records = q.get("records") ?? "", money = q.get("money") ?? "";
  if (!farm || !/^[0-9a-f-]{36}$/.test(records) || !/^[0-9a-f-]{36}$/.test(money)) return json({ error: "Unknown farm" }, 404);
  const snap = await ask<RawSnapshot>(s, `/farms/${farm}/snapshot?consent_id=${money}`);
  if (!snap.data) return json({ error: snap.code, why: snap.status === 0 || snap.status >= 500 ? "away" : "asks" }, snap.status || 503);
  const known = new Map((q.get("seasons") ?? "").split(",").filter((x) => /^[\w-]{1,80}$/.test(x)).slice(0, 20).map((x) => [steady(s, `season/${x}`), x]));
  const back = new Set(snap.data.money?.corrected_event_ids ?? []);
  const book: ServerBook = {
    revision: snap.data.revision, fields: Object.keys(snap.data.fields ?? {}).length, seasons: {},
    entries: (snap.data.money?.entries ?? []).map((e) => ({ id: e.event_id, season: known.get(e.season_id) ?? null, sale: e.direction === "SALE", category: e.category, paise: e.amount_paise, day: e.occurred_on, pending: e.settlement === "PENDING", settles: e.settles, kg: e.quantity_kg === null ? null : Number(e.quantity_kg), takenBack: back.has(e.event_id) })),
  };
  await Promise.all([...known].filter(([id]) => snap.data!.seasons?.[id]).map(async ([id, local]) => {
    const m = (await ask<RawMargin>(s, `/seasons/${id}/margin?consent_id=${money}`)).data;
    if (m) book.seasons[local] = { net: m.cash_net.amount_paise, received: m.gross_receipts.amount_paise, spent: m.cash_outflows.amount_paise, toCome: m.receivables.amount_paise, toPay: m.payables.amount_paise, gaps: m.gaps };
  }));
  return json(book);
}

/** The farmer's yes, for a year, or its end. */
export async function PUT(request: Request) {
  const s = mayUse(request) ? site() : null, body = consentSchema.safeParse(await request.json().catch(() => null));
  if (!s) return json({ error: "No backend" }, 503);
  const farm = body.success ? s.farms[body.data.farm] : undefined;
  if (!body.success || !farm) return json({ error: "Invalid request" }, 400);
  if (!body.data.on) {
    const ends = await Promise.all(Object.values(body.data.consents).map((id) => ask(s, `/consents/${id}/revoke`, { method: "POST" })));
    return ends.every((e) => e.status === 200 || e.status === 404) ? json({ on: false }) : json({ error: "Not ended" }, 503);
  }
  const until = new Date(Date.now() + YEAR).toISOString();
  const yes = (purpose: string, fields: string[]) => ask<{ id: string }>(s, "/consents", { method: "POST", body: { farm_id: farm, purpose, fields, version: 1, expires_at: until } });
  const [records, money] = await Promise.all([yes("farm_records", ["area", "crop"]), yes("margin_analysis", ["area", "crop", "expenses", "sales"])]);
  if (records.data && money.data) return json({ consents: { records: records.data.id, money: money.data.id } });
  // never half a yes: what was granted is taken back
  await Promise.all([records, money].map((c) => c.data && ask(s, `/consents/${c.data.id}/revoke`, { method: "POST" })));
  return json({ error: records.code || money.code }, 503);
}

const KIND = { FIELD: "FIELD_GEOMETRY_VERSIONED", SEASON: "SEASON_STARTED", EXPENSE: "EXPENSE_POSTED", SALE: "SALE_POSTED", CORRECT: "EVENT_CORRECTED" } as const;
/** The backend's own words for one record; null when it points at something that has not been kept. */
function payloadOf(s: Site, x: Item, ids: Record<string, string>): Record<string, unknown> | null {
  if (x.kind === "FIELD") {
    const field_id = steady(s, `field/${x.field}`);
    if (!x.ring) return x.acres ? { field_id, manual_area: x.acres, manual_unit: "acre" } : null;
    // no fractions as numbers in the farm log: corners travel as text
    const ring = [...x.ring, x.ring[0]!].map(([lon, lat]) => [lon.toFixed(7), lat.toFixed(7)]);
    return { field_id, polygon_geojson: { type: "Polygon", coordinates: [ring] }, ...(x.acres ? { manual_area: x.acres, manual_unit: "acre" } : {}) };
  }
  if (x.kind === "SEASON") return { season_id: steady(s, `season/${x.season}`), field_id: steady(s, `field/${x.field}`), crop_id: x.crop, region_id: "IN-AP", season: x.term, sowing_date: x.sown, geometry_version: 1 };
  if (x.kind === "CORRECT") return ids[x.target] ? { target_event_id: ids[x.target] } : null;
  const m = x.money, settles = m.settles ? ids[m.settles] : undefined;
  if (m.settles && !settles) return null;
  return { season_id: steady(s, `season/${m.season}`), amount_paise: m.paise, category: m.category, occurred_on: x.day, settlement: m.pending ? "PENDING" : "SETTLED", ...(settles ? { settles } : {}), ...(m.quintal ? { quantity: m.quintal, quantity_unit: "quintal" } : {}) };
}

/** Writes records one after another, in the order given. The same record sent twice is kept once. */
export async function POST(request: Request) {
  const s = mayUse(request) ? site() : null;
  if (!s) return json({ error: "No backend" }, 503);
  const body = sendSchema.safeParse(await request.json().catch(() => null)), farm = body.success ? s.farms[body.data.farm] : undefined;
  if (!body.success || !farm) return json({ error: "Invalid request" }, 400);
  const { items, consents } = body.data, ids = { ...body.data.refs }, out: Sent = { done: {}, refused: {} };
  let revision: number | null = null;
  for (const x of items) {
    const payload = payloadOf(s, x, ids), shape = x.kind === "FIELD" || x.kind === "SEASON";
    if (!payload) { out.refused[x.key] = "MISSING_PART"; continue; }
    for (let turn = 0; turn < 3; turn++) {
      if (shape && revision === null) {
        const snap = await ask<RawSnapshot>(s, `/farms/${farm}/snapshot?consent_id=${consents.money}`);
        if (!snap.data) { out.why = snap.status === 0 || snap.status >= 500 ? "away" : "asks"; return json(out); }
        revision = snap.data.revision;
      }
      const r: Answer<{ event_id: string; revision: number }> = await ask<{ event_id: string; revision: number }>(s, `/farms/${farm}/events`, {
        method: "POST", key: steady(s, `${body.data.farm}/${x.key}`),
        // midnight in India on the day itself: never in the future, and the same on every retry
        body: { consent_id: shape ? consents.records : consents.money, kind: KIND[x.kind], effective_at: `${x.day}T00:00:00+05:30`, payload, ...(shape ? { expected_revision: revision } : {}) },
      });
      if (r.data) { ids[x.key] = out.done[x.key] = r.data.event_id; revision = r.data.revision; break; }
      if (r.status === 0 || r.status >= 500 || r.status === 429) { out.why = "away"; return json(out); }
      if (r.code === "CONSENT_REQUIRED" || r.status === 401) { out.why = "asks"; return json(out); }
      if (r.code === "REVISION_CONFLICT" && turn < 2) { revision = null; continue; }
      out.refused[x.key] = r.code; break;
    }
  }
  return json(out);
}
