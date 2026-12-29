import { z } from "zod";
import { answer, asked, no } from "@/lib/mine/asked";
import { MOST, NAME, readAll, writeItem } from "@/lib/mine/server";

const body = z.object({ name: z.string().regex(NAME), value: z.string().nullable(), base: z.number().int().min(0) });
/** Everything the signed-in person has saved. */
export async function GET(req: Request) { const a = await asked(req); return a.refuse ?? answer(await readAll(a.db, a.user)); }
/** One changed thing. 409 hands back what another device saved first. */
export async function PUT(req: Request) {
  const a = await asked(req); if (a.refuse) return a.refuse; if (Number(req.headers.get("content-length") ?? 0) > MOST.items * 2) return no(413, "full"); const b = body.safeParse(await req.json().catch(() => null)); if (!b.success) return no(400, "unreadable");
  const r = await writeItem(a.db, a.user, b.data.name, b.data.value, b.data.base); return r.ok ? answer({ rev: r.rev }) : r.why === "full" ? no(413, "full") : answer(r.now, 409);
}
