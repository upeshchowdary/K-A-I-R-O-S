import { answer, asked, no } from "@/lib/mine/asked";
import { dropPhoto, MOST, PHOTO, readPhoto, TYPES, writePhoto } from "@/lib/mine/server";

const nameOf = (req: Request) => { const n = new URL(req.url).searchParams.get("name") ?? ""; return PHOTO.test(n) ? n : null; };
/** One photo of a bill or a label, only ever to its owner. */
export async function GET(req: Request) {
  const a = await asked(req); if (a.refuse) return a.refuse; const name = nameOf(req), p = name && (await readPhoto(a.db, a.user, name)); if (!p) return no(404, "none");
  return new Response(new Uint8Array(p.bytes), { headers: { "content-type": TYPES.includes(p.type) ? p.type : "application/octet-stream", "content-disposition": "attachment", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
export async function PUT(req: Request) {
  const a = await asked(req); if (a.refuse) return a.refuse; const name = nameOf(req), type = req.headers.get("content-type") ?? ""; if (!name || !TYPES.includes(type)) return no(400, "unreadable");
  if (Number(req.headers.get("content-length") ?? 0) > MOST.photo) return no(413, "full"); return (await writePhoto(a.db, a.user, name, type, Buffer.from(await req.arrayBuffer()))) ? answer({ ok: true }) : no(413, "full");
}
export async function DELETE(req: Request) { const a = await asked(req); if (a.refuse) return a.refuse; const name = nameOf(req); if (!name) return no(400, "unreadable"); await dropPhoto(a.db, a.user, name); return answer({ ok: true }); }
