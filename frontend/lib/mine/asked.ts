import { authFor } from "@/lib/auth/server";

const no = (status: number, why: string) => Response.json({ why }, { status, headers: { "cache-control": "no-store" } });
/** Who asks, by the session and nothing else. `x-kairos-owner` is whose things the page believes it holds: if somebody else has signed in meanwhile, nothing is given or taken. */
export async function asked(req: Request) {
  const from = req.headers.get("sec-fetch-site"); if (from && from !== "same-origin") return { refuse: no(403, "elsewhere") };
  const auth = await authFor(req.headers.get("host") ?? ""); if (!auth) return { refuse: no(503, "closed") };
  // only asked, not made longer: a longer sign-in comes with a new cookie, and this answer brings none. "Who am I", asked with every page, does both.
  const s = await auth.api.getSession({ headers: req.headers, query: { disableRefresh: true } }); if (!s) return { refuse: no(401, "signed-out") };
  if (req.headers.get("x-kairos-owner") !== s.user.id) return { refuse: no(403, "somebody-else") };
  return { db: (await auth.$context).adapter, user: s.user.id };
}
export const answer = (x: unknown, status = 200) => Response.json(x, { status, headers: { "cache-control": "no-store" } });
export { no };
