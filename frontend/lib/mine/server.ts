import type { Auth } from "@/lib/auth/server";

/** Reads and writes of one person's own things. Every call names the person, and that name comes from the session, never from the request. */
type Db = Pick<Awaited<Auth["$context"]>["adapter"], "findMany" | "findOne" | "create" | "updateMany" | "deleteMany">;
interface Row { id: string; userId: string; name: string; value: string | null; rev: number; size: number }
interface Shot { id: string; userId: string; name: string; type: string; data: string; size: number }

/** One thing may hold a megabyte, all of them two; a photo two, all photos forty. More than a farmer writes, less than would hurt the free database.
 *  Two, because a browser keeps about five million letters for a site and holds everything twice, as it is and as the server had it: past that a farm
 *  could no longer be opened on any device (measured 2026-12-29). The host also sends no answer above 4.5 megabytes. */
export const MOST = { item: 1_000_000, items: 2_000_000, names: 60, photo: 2_000_000, photos: 40_000_000, shots: 1000 };
export const NAME = /^kairos[-.][a-z0-9.-]{1,60}$/;
export const PHOTO = /^(kairos-bills|kairos-photos)\/[\w.:-]{1,80}$/;
export const TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const key = (user: string, name: string) => `${user}/${name}`;
const own = (user: string) => [{ field: "userId", value: user }];

export interface Item { value: string | null; rev: number }
export interface All { items: Record<string, Item>; photos: string[] }
export async function readAll(db: Db, user: string): Promise<All> {
  const [items, photos] = await Promise.all([db.findMany<Row>({ model: "keptItem", where: own(user), limit: 500 }), db.findMany<Shot>({ model: "keptPhoto", where: own(user), limit: 2000, select: ["name"] })]);
  return { items: Object.fromEntries(items.map((r) => [r.name, { value: r.value ?? null, rev: r.rev }])), photos: photos.map((p) => p.name) };
}

export type Wrote = { ok: true; rev: number } | { ok: false; why: "conflict"; now: Item } | { ok: false; why: "full" };
/** Saves only over the copy the device had seen (`base`, 0 for none). If another device was faster, its copy comes back to be joined with this one. */
export async function writeItem(db: Db, user: string, name: string, value: string | null, base: number): Promise<Wrote> {
  const id = key(user, name), size = value === null ? 0 : Buffer.byteLength(value), updatedAt = new Date(); if (size > MOST.item) return { ok: false, why: "full" };
  const rows = await db.findMany<Row>({ model: "keptItem", where: own(user), limit: 500, select: ["name", "size"] }), others = rows.filter((r) => r.name !== name), grows = size > (rows.find((r) => r.name === name)?.size ?? 0);
  if ((base === 0 && others.length >= MOST.names) || (grows && others.reduce((a, r) => a + r.size, size) > MOST.items)) return { ok: false, why: "full" }; // what makes room is always taken
  if (base === 0) { try { await db.create({ model: "keptItem", data: { id, userId: user, name, value, rev: 1, size, updatedAt }, forceAllowId: true }); return { ok: true, rev: 1 }; } catch (e) { if (!(await db.findOne<Row>({ model: "keptItem", where: [{ field: "id", value: id }] }))) throw e; } }
  else if ((await db.updateMany({ model: "keptItem", where: [{ field: "id", value: id }, { field: "rev", value: base }], update: { value, rev: base + 1, size, updatedAt } })) > 0) return { ok: true, rev: base + 1 };
  const now = await db.findOne<Row>({ model: "keptItem", where: [{ field: "id", value: id }] }); return { ok: false, why: "conflict", now: now ? { value: now.value ?? null, rev: now.rev } : { value: null, rev: 0 } };
}

export async function readPhoto(db: Db, user: string, name: string) { const p = await db.findOne<Shot>({ model: "keptPhoto", where: [{ field: "id", value: key(user, name) }] }); return p && p.userId === user ? { type: p.type, bytes: Buffer.from(p.data, "base64") } : null; }
export async function writePhoto(db: Db, user: string, name: string, type: string, bytes: Buffer): Promise<boolean> {
  const id = key(user, name), others = (await db.findMany<Shot>({ model: "keptPhoto", where: own(user), limit: 2000, select: ["name", "size"] })).filter((p) => p.name !== name);
  if (bytes.length === 0 || bytes.length > MOST.photo || others.length >= MOST.shots || others.reduce((a, p) => a + p.size, bytes.length) > MOST.photos) return false;
  // written over in one step: a photo taken away first would be lost if the second step failed
  const now = { type, data: bytes.toString("base64"), size: bytes.length, updatedAt: new Date() }, over = () => db.updateMany({ model: "keptPhoto", where: [{ field: "id", value: id }], update: now });
  if ((await over()) > 0) return true;
  try { await db.create({ model: "keptPhoto", data: { id, userId: user, name, ...now }, forceAllowId: true }); } catch (e) { if ((await over()) === 0) throw e; } return true;
}
export const dropPhoto = (db: Db, user: string, name: string) => db.deleteMany({ model: "keptPhoto", where: [{ field: "id", value: key(user, name) }] });
