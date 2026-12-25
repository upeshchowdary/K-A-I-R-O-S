/**
 * For routes that spend the owner's allowance at a service (assistant, Eye, satellite). A browser says where a request comes
 * from, so another website cannot use its visitors to spend it. A script can leave that out: the firewall rule on the host
 * (docs/DEPLOY.md) and the small count below are for those. The count lives in one process only and is a help, not a wall.
 */
const seen = new Map<string, number[]>();

export function refused(req: Request, name: string, most: number, windowMs = 60_000, now = Date.now()): Response | null {
  const from = req.headers.get("sec-fetch-site");
  if (from && from !== "same-origin" && from !== "none") return Response.json({ error: "Only this site's own pages can ask." }, { status: 403 });
  const who = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (!who) return null; // on the owner's own computer
  const key = `${name} ${who}`, recent = (seen.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= most) return Response.json({ ok: false, error: "busy", errorCode: "GROQ_RATE_LIMITED", reply: "Too many questions at once. Try again in a minute." }, { status: 429, headers: { "retry-after": String(Math.ceil((recent[0]! + windowMs - now) / 1000)) } });
  if (seen.size > 5000) seen.clear();
  seen.set(key, [...recent, now]);
  return null;
}
